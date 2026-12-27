import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Database,
  Moon,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAILS } from '../lib/firebase';
import type { UserRole } from '../types/water';
import {
  WATER_MINIMUM_AMOUNT,
  WATER_MINIMUM_UNITS,
  WATER_RATE_PER_UNIT,
  calculateWaterBill,
  formatRupees,
  migrateRecordsToArjundharaWards,
  toNepaliDigits,
  validateBackupPayload,
} from '../utils/waterBilling';
import { GmailConnectionBar } from './GmailConnectionBar';
import { useWater } from './WaterContext';

export const WaterSettingsView: React.FC = () => {
  const {
    settings,
    consumers,
    readings,
    rawBills,
    bills,
    adjustments,
    journals,
    admins,
    isAdmin,
    theme,
    toggleTheme,
    updateSettings,
    saveStaffRole,
    loadSeedSamplesExplicit,
    resetAllBills,
    notify,
  } = useWater();

  const [orgName, setOrgName] = useState(settings.organizationName);
  const [address, setAddress] = useState(settings.address);
  const [fiscalYear, setFiscalYear] = useState(settings.fiscalYear);
  const [savingOrg, setSavingOrg] = useState(false);

  const [calcUnits, setCalcUnits] = useState('10');
  const calcResult = useMemo(() => calculateWaterBill(Math.max(0, Number(calcUnits) || 0)), [calcUnits]);

  // Backup Validator (preserves raw paidAmount)
  const [backupJson, setBackupJson] = useState('');
  const [backupReport, setBackupReport] = useState<{ ok: boolean; errors: string[]; summary?: string } | null>(null);

  // Staff RBAC form
  const [staffUid, setStaffUid] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('operator');
  const [staffBusy, setStaffBusy] = useState(false);

  const [seedBusy, setSeedBusy] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const billCycleJournalCount = useMemo(
    () =>
      journals.filter((j) =>
        j.sourceType === 'BILL_GENERATION' ||
        j.sourceType === 'PAYMENT' ||
        j.sourceType === 'ADJUSTMENT' ||
        j.sourceType === 'REVERSAL',
      ).length,
    [journals],
  );

  const migrationPreview = useMemo(
    () => migrateRecordsToArjundharaWards(consumers, bills),
    [consumers, bills],
  );

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    try {
      await updateSettings({
        organizationName: orgName,
        address,
        fiscalYear,
        lockedMonths: settings.lockedMonths,
      });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'सेटिङ सुरक्षित गर्न असफल।');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleValidateBackup = () => {
    try {
      const parsed = JSON.parse(backupJson);
      const res = validateBackupPayload(parsed);
      setBackupReport({
        ok: res.ok,
        errors: res.errors,
        summary: res.summary
          ? `उपभोक्ता: ${res.summary.consumers}, रिडिङ: ${res.summary.readings}, बिल: ${res.summary.bills}, समायोजन: ${res.summary.adjustments}`
          : undefined,
      });
    } catch {
      setBackupReport({ ok: false, errors: ['अमान्य JSON ढाँचा।'] });
    }
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffBusy(true);
    try {
      await saveStaffRole({
        uid: staffUid,
        email: staffEmail,
        displayName: staffName,
        role: staffRole,
        active: true,
      });
      setStaffUid('');
      setStaffEmail('');
      setStaffName('');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'कर्मचारी थप्न असफल।');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleExplicitSeed = async () => {
    setSeedBusy(true);
    try {
      await loadSeedSamplesExplicit();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'नमुना डेटा लोड असफल।');
    } finally {
      setSeedBusy(false);
    }
  };

  const handleConfirmResetBills = async () => {
    setResetBusy(true);
    try {
      await resetAllBills();
      setShowResetConfirm(false);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'बिल रिसेट गर्न असफल।');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-elevated p-4">
        <div>
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-primary" />
            प्रणाली सेटिङ तथा महसुल नियम
          </h2>
          <p className="text-xs text-ink-muted">ट्यारिफ श्रेणी प्रणाली हटाइएको छ — एकल फ्ल्याट दर मात्र लागू।</p>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-secondary"
        >
          {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          {theme === 'light' ? 'डार्क मोड' : 'लाइट मोड'}
        </button>
      </div>

      <GmailConnectionBar />

      {/* Exact Fixed Tariff Rule & Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink">लागू खानेपानी महसुल नियम (स्थिर)</h3>
          <div className="rounded-lg border border-primary/25 bg-secondary p-4 text-xs space-y-2 text-ink">
            <p className="font-bold text-primary">अनिवार्य न्यूनतम तथा एकल दर:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>० देखि {toNepaliDigits(WATER_MINIMUM_UNITS)} युनिटसम्म (उपभोग भए पनि नभए पनि): <strong>{formatRupees(WATER_MINIMUM_AMOUNT)}</strong> अनिवार्य न्यूनतम।</li>
              <li>{toNepaliDigits(WATER_MINIMUM_UNITS)} युनिटभन्दा माथि: अतिरिक्त प्रत्येक युनिटको <strong>{formatRupees(WATER_RATE_PER_UNIT)}</strong>।</li>
              <li>वडा सीमा: <strong>वडा नं. १० र ११ मात्र</strong>।</li>
            </ul>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Calculator className="h-4 w-4 text-accent" />
            महसुल क्यालकुलेटर
          </h3>
          <div className="flex items-center gap-3">
            <label htmlFor="calc-units" className="text-xs font-medium text-ink-muted shrink-0">खपत युनिट:</label>
            <input
              id="calc-units"
              type="number"
              min="0"
              step="0.01"
              value={calcUnits}
              onChange={(e) => setCalcUnits(e.target.value)}
              className="w-36 rounded-lg border border-line bg-surface px-3 py-2 text-sm font-bold text-ink tabular-nums"
            />
          </div>
          <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-ink-muted">न्यूनतम शुल्क (०–६ युनिट):</span>
              <span className="tabular-nums font-medium">{formatRupees(calcResult.minCharge)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">अतिरिक्त ({toNepaliDigits(calcResult.extraUnits)} × रु. २५):</span>
              <span className="tabular-nums font-medium">{formatRupees(calcResult.extraCharge)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 font-bold text-sm text-primary">
              <span>जम्मा बिल रकम:</span>
              <span className="tabular-nums">{formatRupees(calcResult.estimatedAmount)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Organization Settings (Admin) */}
      <form onSubmit={handleSaveOrg} className="rounded-xl border border-line bg-surface-elevated p-5 space-y-3 text-xs">
        <h3 className="text-sm font-bold text-ink">संस्था विवरण (Firestore settings/main)</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold mb-1">संस्थाको नाम</label>
            <input required value={orgName} onChange={(e) => setOrgName(e.target.value)} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
          </div>
          <div>
            <label className="block font-semibold mb-1">ठेगाना</label>
            <input required value={address} onChange={(e) => setAddress(e.target.value)} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
          </div>
          <div>
            <label className="block font-semibold mb-1">आर्थिक वर्ष</label>
            <input required value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
          </div>
        </div>
        {isAdmin && (
          <button
            type="submit"
            disabled={savingOrg}
            className="rounded-lg bg-primary px-4 py-2 font-bold text-primary-ink disabled:opacity-50"
          >
            {savingOrg ? 'सुरक्षित हुँदैछ...' : 'सेटिङ सुरक्षित गर्नुहोस्'}
          </button>
        )}
      </form>

      {/* Ward Migration Check & Backup Payload Validator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            अर्जुनधारा वडा (१०/११) र नमुना डेटा स्थिति
          </h3>
          <p className="text-ink-muted">
            माइग्रेसन जाँच: <strong className="text-ink">{toNepaliDigits(migrationPreview.migratedCount)}</strong> वटा अभिलेख वडा १०/११ बाहिर छन् (paidAmount अपरिवर्तित राखिन्छ)।
          </p>
          {isAdmin && (
            <div className="pt-2 border-t border-line space-y-2">
              <p className="text-[11px] text-ink-muted">
                स्वचालित सीड कहिल्यै चल्दैन। परीक्षणका लागि मात्र एडमिनले ६ वटा <code className="font-mono">isSeed: true</code> नमुना उपभोक्ता राख्न सक्नुहुन्छ:
              </p>
              <button
                type="button"
                disabled={seedBusy}
                onClick={handleExplicitSeed}
                className="rounded-lg border border-primary bg-secondary px-3 py-2 font-bold text-primary hover:bg-primary hover:text-primary-ink transition disabled:opacity-50"
              >
                {seedBusy ? 'लोड हुँदैछ...' : 'नमुना डेटा (isSeed: true) राख्नुहोस्'}
              </button>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-positive" />
            ब्याकअप JSON सत्यापनकर्ता (validateBackupPayload)
          </h3>
          <textarea
            rows={4}
            value={backupJson}
            onChange={(e) => setBackupJson(e.target.value)}
            placeholder='{"consumers": [], "readings": [], "bills": []}'
            className="w-full rounded-lg border border-line bg-surface p-2.5 font-mono text-[11px] text-ink"
          />
          <button
            type="button"
            onClick={handleValidateBackup}
            className="rounded-lg bg-accent px-3 py-2 font-bold text-accent-ink"
          >
            ब्याकअप जाँच गर्नुहोस्
          </button>
          {backupReport && (
            <div className={`rounded-lg p-3 ${backupReport.ok ? 'bg-positive/10 text-positive' : 'bg-danger/10 text-danger'}`}>
              <p className="font-bold">{backupReport.ok ? 'ब्याकअप मान्य छ।' : 'ब्याकअपमा त्रुटि फेला पर्‍यो:'}</p>
              {backupReport.summary && <p className="mt-1">{backupReport.summary}</p>}
              {backupReport.errors.map((err, i) => (
                <p key={i} className="mt-1">• {err}</p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Staff RBAC Management (Admin Only) */}
      {isAdmin && (
        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4 text-xs">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            कर्मचारी पहुँच व्यवस्थापन (RBAC: admin / operator / auditor)
          </h3>
          <p className="rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-ink">
            स्थायी प्रमुख एडमिन (Firebase Admin):{' '}
            <strong className="font-mono">{BOOTSTRAP_ADMIN_EMAILS.join(' , ')}</strong>
          </p>
          <form onSubmit={handleSaveStaff} className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <input required placeholder="Firebase UID" value={staffUid} onChange={(e) => setStaffUid(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
            <input required type="email" placeholder="Google इमेल" value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
            <input placeholder="नाम" value={staffName} onChange={(e) => setStaffName(e.target.value)} className="rounded-lg border border-line bg-surface px-3 py-2 text-ink" />
            <select value={staffRole} onChange={(e) => setStaffRole(e.target.value as UserRole)} className="rounded-lg border border-line bg-surface px-3 py-2 text-ink">
              <option value="operator">operator</option>
              <option value="auditor">auditor</option>
              <option value="admin">admin</option>
            </select>
            <button type="submit" disabled={staffBusy} className="rounded-lg bg-primary px-3 py-2 font-bold text-primary-ink disabled:opacity-50">
              {staffBusy ? 'सेभ हुँदैछ...' : 'थप्नुहोस् / अपडेट'}
            </button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface border-b border-line text-ink-muted">
                <tr>
                  <th className="py-2 px-3">इमेल</th>
                  <th className="py-2 px-3">नाम</th>
                  <th className="py-2 px-3">भूमिका</th>
                  <th className="py-2 px-3">स्थिति</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((a) => (
                  <tr key={a.uid} className="border-b border-line last:border-b-0">
                    <td className="py-2 px-3 font-medium text-ink">{a.email}</td>
                    <td className="py-2 px-3 text-ink-muted">{a.displayName || '—'}</td>
                    <td className="py-2 px-3 font-mono font-bold text-primary">{a.role}</td>
                    <td className="py-2 px-3">{a.active ? 'सक्रिय' : 'निष्क्रिय'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Testing-Phase Reset Bills Panel (Admin Only) */}
      {isAdmin && (
        <div className="rounded-xl border border-danger/35 bg-surface-elevated p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-danger flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                परीक्षण चरण: सम्पूर्ण महसुल बिल रिसेट
              </h3>
              <p className="text-ink-muted leading-relaxed">
                परीक्षणका क्रममा सिर्जना गरिएका सबै महसुल बिल, सोसँग जोडिएका मिटर रिडिङ, समायोजन र बिल/भुक्तानी जर्नलहरू खाली गर्नुहोस्।
                <strong className="text-ink"> सबै ग्राहकको विवरण र अघिल्लो महिनाको रिडिङ युनिट उही सुरक्षित रहनेछन्।</strong>
              </p>
            </div>
            <button
              type="button"
              disabled={resetBusy || (rawBills.length === 0 && readings.length === 0 && adjustments.length === 0 && billCycleJournalCount === 0)}
              onClick={() => setShowResetConfirm(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-danger px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:opacity-90 transition disabled:opacity-45 shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              सम्पूर्ण महसुल बिलहरू रिसेट गर्नुहोस्
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg border border-danger/25 bg-danger/5 p-3 space-y-1">
              <p className="font-bold text-danger">रिसेट (खाली) हुने विवरण:</p>
              <p className="text-ink-muted tabular-nums">
                बिल: <strong className="text-ink">{toNepaliDigits(rawBills.length)}</strong> ·
                रिडिङ: <strong className="text-ink">{toNepaliDigits(readings.length)}</strong> ·
                समायोजन: <strong className="text-ink">{toNepaliDigits(adjustments.length)}</strong> ·
                बिल जर्नल: <strong className="text-ink">{toNepaliDigits(billCycleJournalCount)}</strong>
              </p>
            </div>
            <div className="rounded-lg border border-positive/25 bg-positive/5 p-3 space-y-1">
              <p className="font-bold text-positive">जस्ताको तस्तै सुरक्षित रहने विवरण:</p>
              <p className="text-ink-muted tabular-nums">
                दर्ता भएका उपभोक्ता: <strong className="text-ink">{toNepaliDigits(consumers.length)} घरधुरी</strong> · प्रत्येक ग्राहकको अघिल्लो रिडिङ युनिट
              </p>
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Testing Bill Reset */}
      {showResetConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-bills-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-line bg-surface-elevated p-5 shadow-xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-danger/10 p-2 text-danger shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 id="reset-bills-modal-title" className="text-sm font-bold text-ink">
                  सबै महसुल बिलहरू रिसेट गर्ने हो?
                </h4>
                <p className="text-ink-muted leading-relaxed">
                  यस कार्यले हालसम्मका <strong>{toNepaliDigits(rawBills.length)} बिल</strong>,{' '}
                  <strong>{toNepaliDigits(readings.length)} रिडिङ</strong>,{' '}
                  <strong>{toNepaliDigits(adjustments.length)} समायोजन</strong> र{' '}
                  <strong>{toNepaliDigits(billCycleJournalCount)} बिल/भुक्तानी जर्नल</strong> हटाउनेछ।
                </p>
                <p className="text-positive font-semibold">
                  सबै {toNepaliDigits(consumers.length)} ग्राहकको विवरण र अघिल्लो महिनाको रिडिङ युनिट सुरक्षित रहनेछन्।
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
              <button
                type="button"
                disabled={resetBusy}
                onClick={() => setShowResetConfirm(false)}
                className="rounded-lg border border-line bg-surface px-4 py-2 font-semibold text-ink hover:bg-secondary disabled:opacity-50"
              >
                रद्द गर्नुहोस्
              </button>
              <button
                type="button"
                disabled={resetBusy}
                onClick={handleConfirmResetBills}
                className="inline-flex items-center gap-1.5 rounded-lg bg-danger px-4 py-2 font-bold text-white hover:opacity-90 disabled:opacity-50"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resetBusy ? 'animate-spin' : ''}`} />
                {resetBusy ? 'रिसेट हुँदैछ...' : 'हो, सबै बिल रिसेट गर्नुहोस्'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
