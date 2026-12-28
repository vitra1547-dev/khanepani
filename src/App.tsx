import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Droplets,
  FileSpreadsheet,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { BillRecord } from './types/water';
import { WATER_ORG_ADDRESS, WATER_ORG_NAME } from './utils/waterBilling';
import { BillReceiptModal } from './components/BillReceiptModal';
import { WaterAccountingView } from './components/WaterAccountingView';
import { WaterBillsView } from './components/WaterBillsView';
import { WaterProvider, useWater } from './components/WaterContext';
import { WaterCustomersView } from './components/WaterCustomersView';
import { WaterDashboardView } from './components/WaterDashboardView';
import { WaterReadingsView } from './components/WaterReadingsView';
import { WaterReportsView } from './components/WaterReportsView';
import { WaterSettingsView } from './components/WaterSettingsView';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMsg: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
          <div className="max-w-xl w-full rounded-2xl border border-danger/30 bg-surface-elevated p-7 text-center space-y-4">
            <AlertTriangle className="h-11 w-11 text-danger mx-auto" />
            <h1 className="text-xl font-bold text-ink">प्रणालीमा प्राविधिक त्रुटि आयो</h1>
            <p className="text-sm text-ink-muted break-words">{this.state.errorMsg}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[46px] rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-ink"
            >
              पृष्ठ रिफ्रेस गर्नुहोस्
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type NavTab = 'dashboard' | 'customers' | 'readings' | 'bills' | 'accounting' | 'reports' | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'ड्यासबोर्ड', icon: LayoutDashboard },
  { id: 'customers', label: 'उपभोक्ताहरू', icon: Users },
  { id: 'readings', label: 'मिटर रिडिङ', icon: Gauge },
  { id: 'bills', label: 'बिल तथा भुक्तानी', icon: ReceiptText },
  { id: 'accounting', label: 'लेखा / कोष', icon: BookOpen },
  { id: 'reports', label: 'प्रतिवेदन', icon: FileSpreadsheet },
  { id: 'settings', label: 'सेटिङहरू', icon: Settings2 },
];

const AppShell: React.FC = () => {
  const {
    user,
    isAuthReady,
    isOffline,
    hasAccess,
    role,
    isStaff,
    isGmailConnected,
    gmailConnectedEmail,
    connectGmail,
    authError,
    signInWithGoogle,
    signOutUser,
    theme,
    toggleTheme,
    settings,
    toasts,
    dismissToast,
  } = useWater();

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [receiptBill, setReceiptBill] = useState<BillRecord | null>(null);
  const [focusGmailBusy, setFocusGmailBusy] = useState(false);

  const isFocusMode = activeTab === 'readings' || activeTab === 'bills';

  const handleFocusConnectGmail = async () => {
    setFocusGmailBusy(true);
    try {
      await connectGmail();
    } finally {
      setFocusGmailBusy(false);
    }
  };

  useEffect(() => {
    if (!sidebarOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    const handleGlobalNumberWheel = (ev: WheelEvent) => {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.type === 'number') {
        active.blur();
      }
      if (ev.target instanceof HTMLInputElement && ev.target.type === 'number') {
        ev.target.blur();
      }
    };
    window.addEventListener('wheel', handleGlobalNumberWheel, { capture: true, passive: true });
    return () => window.removeEventListener('wheel', handleGlobalNumberWheel, { capture: true });
  }, []);

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-canvas text-ink gap-3">
        <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
          <Droplets className="h-6 w-6 animate-pulse" />
        </div>
        <p className="text-sm font-medium text-ink-muted">प्रणाली सुरु हुँदैछ...</p>
      </div>
    );
  }

  // Cloud-First Google Sign-In Gate (Calm Water-Utility Palette)
  if (!user || !hasAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas p-4 sm:p-6">
        <div className="w-full max-w-xl rounded-2xl border border-line bg-surface-elevated p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-3">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-primary-ink shadow-xs">
              <Droplets className="h-8 w-8" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-ink leading-snug">
                {settings.organizationName || WATER_ORG_NAME}
              </h1>
              <p className="mt-1 text-sm sm:text-base text-ink-muted">
                {settings.address || WATER_ORG_ADDRESS}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 sm:p-5 text-sm text-ink-muted space-y-2 leading-relaxed">
            <p className="font-bold text-ink flex items-center gap-2 text-base">
              <ShieldCheck className="h-5 w-5 text-primary shrink-0" />
              सुरक्षित क्लाउड-फर्स्ट खानेपानी बिलिङ प्रणाली
            </p>
            <p>वडा नं. १० र ११ • एकल दर (०–६ युनिट = रु. १५०, माथि रु. २५/युनिट) • अडिट-रेडी Double-Entry लेखा।</p>
          </div>

          {authError && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 p-3.5 text-sm font-semibold text-danger">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            {!user ? (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full min-h-[52px] rounded-xl bg-primary px-5 py-3 text-base font-bold text-primary-ink shadow-xs hover:opacity-90 transition flex items-center justify-center gap-2"
              >
                Google खाताबाट लगइन गर्नुहोस्
              </button>
            ) : (
              <button
                type="button"
                onClick={signOutUser}
                className="w-full min-h-[52px] rounded-xl border border-line bg-surface px-5 py-3 text-base font-semibold text-ink hover:bg-secondary transition"
              >
                अर्को खाता प्रयोग गर्नुहोस् (लगआउट)
              </button>
            )}
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-line text-xs sm:text-sm text-ink-muted">
            <span>आ.व. {settings.fiscalYear}</span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 font-medium hover:text-ink"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              {theme === 'light' ? 'डार्क मोड' : 'लाइट मोड'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={`min-h-screen flex bg-canvas text-ink overflow-x-hidden ${receiptBill ? 'print:hidden' : ''}`}>
      {/* Drawer Backdrop Overlay (all screen sizes; hidden in Full-Screen Focus Mode) */}
      {!isFocusMode && sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px]"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Collapsible Top-Menu Drawer Navigation (opened from top-left 3-bar icon on all viewports) */}
      {!isFocusMode && (
        <aside
          aria-label="मुख्य मेनु"
          aria-hidden={!sidebarOpen}
          className={`fixed inset-y-0 left-0 z-40 w-72 sm:w-80 border-r border-line bg-sidebar shadow-2xl flex flex-col transition-transform duration-200 ${
            sidebarOpen ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
          }`}
        >
          <div className="p-4 border-b border-line flex items-start justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-ink">
                <Droplets className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-extrabold text-ink leading-tight truncate">
                  चुथाई सालबारी खानेपानी
                </h1>
                <p className="text-xs sm:text-sm text-ink-muted truncate">अर्जुनधारा १० र ११, झापा</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="मेनु बन्द गर्नुहोस्"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg p-1.5 text-ink-muted hover:bg-secondary hover:text-ink transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full min-h-[46px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-base font-semibold transition ${
                    active
                      ? 'bg-primary text-primary-ink shadow-xs'
                      : 'text-ink-muted hover:bg-secondary hover:text-ink'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-3.5 border-t border-line space-y-2.5 text-sm">
            <div className="rounded-xl bg-surface-elevated border border-line p-3">
              <div className="font-bold text-ink truncate">{user.displayName || user.email}</div>
              <div className="text-xs text-ink-muted flex items-center justify-between gap-2 mt-1">
                <span className="truncate">{user.email}</span>
                <span className="font-mono font-bold text-primary uppercase shrink-0">{role}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={signOutUser}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm font-bold text-ink hover:bg-danger/10 hover:text-danger transition"
            >
              <LogOut className="h-4 w-4" />
              लगआउट
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {isFocusMode ? (
          <header className="sticky top-0 z-30 h-12 sm:h-14 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-3 sm:px-6 no-print">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-secondary transition whitespace-nowrap shrink-0 min-h-[40px]"
            >
              ← ड्यासबोर्ड
            </button>

            <div className="flex items-center shrink-0">
              {isGmailConnected ? (
                <span
                  title={gmailConnectedEmail || 'स्वचालित Gmail सक्रिय'}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-positive whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Gmail सक्रिय
                </span>
              ) : isStaff ? (
                <button
                  type="button"
                  disabled={focusGmailBusy}
                  onClick={handleFocusConnectGmail}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-danger/45 bg-danger/10 px-3 py-1.5 text-xs sm:text-sm font-bold text-danger hover:bg-danger/15 transition disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  {focusGmailBusy ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                  )}
                  {focusGmailBusy ? 'सक्रिय हुँदै...' : 'Gmail सक्रिय'}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-caution whitespace-nowrap shrink-0">
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  Gmail निष्क्रिय
                </span>
              )}
            </div>
          </header>
        ) : (
          <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-4 sm:px-6 lg:px-8 py-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-expanded={sidebarOpen}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-line bg-surface p-2 text-ink hover:bg-secondary transition cursor-pointer shrink-0"
                aria-label="मेनु खोल्नुहोस्"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <h2 className="text-base sm:text-xl font-extrabold text-ink truncate">
                  {settings.organizationName || WATER_ORG_NAME}
                </h2>
                <p className="text-xs sm:text-sm text-ink-muted truncate">
                  {settings.address || WATER_ORG_ADDRESS}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {isOffline && (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-danger/15 px-3 py-1.5 text-xs sm:text-sm font-bold text-danger">
                  <WifiOff className="h-4 w-4" />
                  अफलाइन
                </span>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink hover:bg-secondary"
                aria-label="थिम बदल्नुहोस्"
              >
                {theme === 'light' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
              </button>
            </div>
          </header>
        )}

        <main
          className={
            isFocusMode
              ? 'flex-1 w-full max-w-none px-3 sm:px-6 lg:px-8 py-4 sm:py-6 flex flex-col'
              : 'flex-1 w-full max-w-none px-3 sm:px-6 lg:px-8 py-4 sm:py-6'
          }
        >
          {activeTab === 'dashboard' && (
            <WaterDashboardView onNavigate={(t) => setActiveTab(t as NavTab)} />
          )}
          {activeTab === 'customers' && <WaterCustomersView />}
          {activeTab === 'readings' && (
            <WaterReadingsView onOpenReceipt={(b) => setReceiptBill(b)} />
          )}
          {activeTab === 'bills' && (
            <WaterBillsView onOpenReceipt={(b) => setReceiptBill(b)} />
          )}
          {activeTab === 'accounting' && <WaterAccountingView />}
          {activeTab === 'reports' && <WaterReportsView />}
          {activeTab === 'settings' && <WaterSettingsView />}
        </main>

        {!isFocusMode && (
          <footer className="border-t border-line bg-surface px-4 sm:px-6 lg:px-8 py-3.5 text-center text-xs sm:text-sm text-ink-muted">
            © {settings.organizationName || WATER_ORG_NAME} • {settings.address || WATER_ORG_ADDRESS}
          </footer>
        )}
      </div>

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md w-[calc(100vw-2rem)] sm:w-full pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-2.5 rounded-xl border px-4 py-3.5 text-sm font-semibold shadow-lg ${
              t.kind === 'success'
                ? 'border-positive/40 bg-surface-elevated text-positive'
                : t.kind === 'error'
                ? 'border-danger/40 bg-surface-elevated text-danger'
                : t.kind === 'warning'
                ? 'border-caution/40 bg-surface-elevated text-caution'
                : 'border-primary/40 bg-surface-elevated text-primary'
            }`}
          >
            <span>{t.text}</span>
            <button type="button" onClick={() => dismissToast(t.id)} className="opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
      </div>

      {/* Full-Screen Printable Receipt Modal */}
      {receiptBill && (
        <BillReceiptModal bill={receiptBill} onClose={() => setReceiptBill(null)} />
      )}
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <WaterProvider>
        <AppShell />
      </WaterProvider>
    </ErrorBoundary>
  );
}
