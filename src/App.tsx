import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Droplets,
  FileSpreadsheet,
  Gauge,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  ReceiptText,
  Settings2,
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
          <div className="max-w-md w-full rounded-2xl border border-danger/30 bg-surface-elevated p-6 text-center space-y-3">
            <AlertTriangle className="h-10 w-10 text-danger mx-auto" />
            <h1 className="text-lg font-bold text-ink">प्रणालीमा प्राविधिक त्रुटि आयो</h1>
            <p className="text-xs text-ink-muted break-words">{this.state.errorMsg}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-ink"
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
      <div className="min-h-screen flex items-center justify-center bg-canvas p-4">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated p-8 shadow-sm space-y-6">
          <div className="text-center space-y-3">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-ink shadow-xs">
              <Droplets className="h-7 w-7" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink leading-snug">
                {settings.organizationName || WATER_ORG_NAME}
              </h1>
              <p className="mt-1 text-sm text-ink-muted">
                {settings.address || WATER_ORG_ADDRESS}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 text-xs text-ink-muted space-y-1.5">
            <p className="font-semibold text-ink flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-primary" />
              सुरक्षित क्लाउड-फर्स्ट खानेपानी बिलिङ प्रणाली
            </p>
            <p>वडा नं. १० र ११ • एकल दर (०–६ युनिट = रु. १५०, माथि रु. २५/युनिट) • अडिट-रेडी Double-Entry लेखा।</p>
          </div>

          {authError && (
            <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs font-medium text-danger">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            {!user ? (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-ink shadow-xs hover:opacity-90 transition flex items-center justify-center gap-2"
              >
                Google खाताबाट लगइन गर्नुहोस्
              </button>
            ) : (
              <button
                type="button"
                onClick={signOutUser}
                className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold text-ink hover:bg-secondary transition"
              >
                अर्को खाता प्रयोग गर्नुहोस् (लगआउट)
              </button>
            )}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-line text-[11px] text-ink-muted">
            <span>आ.व. {settings.fiscalYear}</span>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1 hover:text-ink"
            >
              {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {theme === 'light' ? 'डार्क मोड' : 'लाइट मोड'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-canvas text-ink overflow-x-hidden">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-line bg-sidebar flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b border-line flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-ink">
              <Droplets className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-ink leading-tight truncate">
                चुथाई सालबारी खानेपानी
              </h1>
              <p className="text-[11px] text-ink-muted truncate">अर्जुनधारा १० र ११, झापा</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden rounded p-1 text-ink-muted"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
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
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:bg-secondary hover:text-ink'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-line space-y-2 text-xs">
          <div className="rounded-lg bg-surface-elevated border border-line p-2.5">
            <div className="font-semibold text-ink truncate">{user.displayName || user.email}</div>
            <div className="text-[10px] text-ink-muted flex items-center justify-between mt-0.5">
              <span className="truncate">{user.email}</span>
              <span className="ml-1 font-mono font-bold text-primary uppercase">{role}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={signOutUser}
            className="w-full flex items-center justify-center gap-2 rounded-lg border border-line bg-surface-elevated px-3 py-2 text-xs font-semibold text-ink hover:bg-danger/10 hover:text-danger transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            लगआउट
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg border border-line p-2 text-ink"
              aria-label="मेनु खोल्नुहोस्"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-ink truncate">
                {settings.organizationName || WATER_ORG_NAME}
              </h2>
              <p className="text-[11px] text-ink-muted truncate">
                {settings.address || WATER_ORG_ADDRESS}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isOffline && (
              <span className="inline-flex items-center gap-1 rounded-md bg-danger/15 px-2.5 py-1 text-[11px] font-bold text-danger">
                <WifiOff className="h-3.5 w-3.5" />
                अफलाइन
              </span>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg border border-line bg-surface p-2 text-ink hover:bg-secondary"
              aria-label="थिम बदल्नुहोस्"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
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

        <footer className="border-t border-line bg-surface px-4 py-3 text-center text-[11px] text-ink-muted">
          © {settings.organizationName || WATER_ORG_NAME} • {settings.address || WATER_ORG_ADDRESS}
        </footer>
      </div>

      {/* Receipt Modal */}
      {receiptBill && (
        <BillReceiptModal bill={receiptBill} onClose={() => setReceiptBill(null)} />
      )}

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-2 rounded-xl border px-4 py-3 text-xs font-semibold shadow-lg ${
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
