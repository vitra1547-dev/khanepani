import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Landmark,
  Lock,
  Scale,
  ShieldAlert,
  Unlock,
  XCircle,
} from 'lucide-react';
import type { BillAdjustmentRecord } from '../types/water';
import {
  CHART_OF_ACCOUNTS,
  computeTrialBalance,
  isPeriodLocked,
} from '../utils/accounting';
import { useAutoNepalDate } from '../utils/useAutoDate';
import {
  formatBillingMonthLabel,
  formatNepaliDate,
  formatRupees,
  formatWardLabel,
  toNepaliDigits,
} from '../utils/waterBilling';
import { useWater } from './WaterContext';

type AccTab = 'journals' | 'coa' | 'trial' | 'adjustments' | 'expense' | 'audit' | 'locks';

const EXPENSE_ACCOUNTS = CHART_OF_ACCOUNTS.filter((a) => a.category === 'EXPENSE');

export const WaterAccountingView: React.FC = () => {
  const {
    journals,
    adjustments,
    auditLogs,
    settings,
    todayIsoDate,
    bsMonthOptions,
    activeMonth,
    user,
    isAdmin,
    isStaff,
    reviewAdjustment,
    recordExpense,
    recordBankDeposit,
    updateSettings,
    notify,
  } = useWater();

  const [tab, setTab] = useState<AccTab>('journals');

  // Expense/TDS form
  const { date: expDate, setDate: setExpDate } = useAutoNepalDate(todayIsoDate);
  const [expCode, setExpCode] = useState('5110');
  const [expGross, setExpGross] = useState('');
  const [expTds, setExpTds] = useState('0');
  const [expSettle, setExpSettle] = useState<'1110' | '1120' | '2210'>('1110');
  const [expDesc, setExpDesc] = useState('');
  const [expBusy, setExpBusy] = useState(false);

  // Bank Deposit form
  const { date: depDate, setDate: setDepDate } = useAutoNepalDate(todayIsoDate);
  const [depAmount, setDepAmount] = useState('');
  const [depDesc, setDepDesc] = useState('नगद संकलन बैंक जम्मा');
  const [depBusy, setDepBusy] = useState(false);

  // Maker-Checker note
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [adjBusyId, setAdjBusyId] = useState<string | null>(null);
  const [lockBusy, setLockBusy] = useState(false);

  const trialBalance = useMemo(() => computeTrialBalance(journals), [journals]);
  const pendingAdjustments = adjustments.filter((a) => a.status === 'PENDING_ADMIN');

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpBusy(true);
    try {
      await recordExpense({
        entryDate: expDate,
        billingMonth: activeMonth,
        expenseAccountCode: expCode,
        grossAmount: Number(expGross),
        tdsAmount: Number(expTds) || 0,
        settlementAccountCode: expSettle,
        description: expDesc,
      });
      setExpGross('');
      setExpTds('0');
      setExpDesc('');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'खर्च भौचर सेभ असफल।');
    } finally {
      setExpBusy(false);
    }
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepBusy(true);
    try {
      await recordBankDeposit({
        entryDate: depDate,
        billingMonth: activeMonth,
        amount: Number(depAmount),
        description: depDesc,
      });
      setDepAmount('');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'बैंक जम्मा असफल।');
    } finally {
      setDepBusy(false);
    }
  };

  const handleDecision = async (adj: BillAdjustmentRecord, decision: 'APPROVED' | 'REJECTED') => {
    setAdjBusyId(adj.id);
    try {
      await reviewAdjustment({
        adjustment: adj,
        decision,
        decisionNote: decisionNotes[adj.id] || '',
      });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'निर्णय सेभ गर्न असफल।');
    } finally {
      setAdjBusyId(null);
    }
  };

  const toggleMonthLock = async (monthCode: string) => {
    if (!isAdmin) return;
    setLockBusy(true);
    try {
      const exists = settings.lockedMonths.includes(monthCode);
      const nextLocked = exists
        ? settings.lockedMonths.filter((m) => m !== monthCode)
        : [...settings.lockedMonths, monthCode];
      await updateSettings({
        organizationName: settings.organizationName,
        address: settings.address,
        fiscalYear: settings.fiscalYear,
        lockedMonths: nextLocked,
      });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'अवधि लक अद्यावधिक असफल।');
    } finally {
      setLockBusy(false);
    }
  };

  const tabs: { id: AccTab; label: string; badge?: number }[] = [
    { id: 'journals', label: 'जर्नल भौचर' },
    { id: 'coa', label: 'लेखा शीर्षक (1110–5410)' },
    { id: 'trial', label: 'सन्तुलन परीक्षण (Trial Balance)' },
    { id: 'adjustments', label: 'समायोजन स्वीकृति', badge: pendingAdjustments.length },
    { id: 'expense', label: 'खर्च / TDS र बैंक जम्मा' },
    { id: 'locks', label: 'अवधि लक (साउन–असार)' },
    { id: 'audit', label: 'अडिट लग (Append-Only)' },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-line bg-surface-elevated p-4 sm:p-5">
        <h2 className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2.5">
          <BookOpen className="h-6 w-6 text-primary" />
          लेखा, कोष र अडिट व्यवस्थापन
        </h2>
        <p className="text-sm text-ink-muted mt-1">
          Double-Entry प्रणाली • आ.व. {settings.fiscalYear} • Trial Balance स्थिति:{' '}
          <strong className={trialBalance.balanced ? 'text-positive' : 'text-danger'}>
            {trialBalance.balanced ? 'सन्तुलित (Dr = Cr)' : 'असन्तुलित!'}
          </strong>
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[46px] shrink-0 inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
              tab === t.id
                ? 'border-primary bg-primary text-primary-ink'
                : 'border-line bg-surface-elevated text-ink-muted hover:text-ink hover:bg-secondary'
            }`}
          >
            {t.label}
            {t.badge !== undefined && t.badge > 0 && (
              <span className="rounded bg-danger px-2 py-0.5 text-xs font-bold text-white">
                {toNepaliDigits(t.badge)}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Journals */}
      {tab === 'journals' && (
        <div className="space-y-4">
          {journals.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface-elevated p-8 text-center text-sm sm:text-base text-ink-muted">
              कुनै जर्नल भौचर प्रविष्ट भएको छैन।
            </div>
          ) : (
            journals.map((j) => (
              <div key={j.id} className="rounded-xl border border-line bg-surface-elevated p-4 sm:p-5 text-sm sm:text-base">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-3 border-b border-line">
                  <div>
                    <span className="font-mono font-bold text-primary mr-2">{j.id}</span>
                    <span className="rounded bg-secondary px-2 py-0.5 text-xs font-bold text-primary">
                      {j.sourceType}
                    </span>
                    <p className="mt-1.5 font-bold text-ink">{j.description}</p>
                  </div>
                  <div className="text-right text-ink-muted">
                    <div className="text-sm">{formatNepaliDate(j.entryDate)}</div>
                    <div className="font-bold text-ink tabular-nums">
                      Dr/Cr: {formatRupees(j.totalDebit)}
                    </div>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <tbody>
                      {j.lines.map((l, idx) => (
                        <tr key={idx} className="border-b border-line/60 last:border-b-0">
                          <td className="py-2 font-mono text-ink-muted w-20">{l.accountCode}</td>
                          <td className="py-2 text-ink">
                            {l.accountName}
                            {l.memo && <span className="ml-2 text-xs sm:text-sm text-ink-muted">— {l.memo}</span>}
                          </td>
                          <td className="py-2 text-right tabular-nums w-32 font-semibold">
                            {l.debit > 0 ? formatRupees(l.debit) : '—'}
                          </td>
                          <td className="py-2 text-right tabular-nums w-32 font-semibold">
                            {l.credit > 0 ? formatRupees(l.credit) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Chart of Accounts */}
      {tab === 'coa' && (
        <div className="rounded-xl border border-line bg-surface-elevated overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead className="bg-surface border-b border-line text-ink-muted">
                <tr>
                  <th className="py-3.5 px-4 font-semibold">कोड</th>
                  <th className="py-3.5 px-4 font-semibold">लेखा शीर्षक (नेपाली)</th>
                  <th className="py-3.5 px-4 font-semibold">प्रकार</th>
                  <th className="py-3.5 px-4 font-semibold">सामान्य सन्तुलन</th>
                </tr>
              </thead>
              <tbody>
                {CHART_OF_ACCOUNTS.map((a) => (
                  <tr key={a.code} className="border-b border-line last:border-b-0">
                    <td className="py-3 px-4 font-mono font-bold text-primary">{a.code}</td>
                    <td className="py-3 px-4 font-semibold text-ink">{a.nameNe}</td>
                    <td className="py-3 px-4 text-ink-muted">{a.category}</td>
                    <td className="py-3 px-4 font-semibold">{a.normalBalance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trial Balance */}
      {tab === 'trial' && (
        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
              <Scale className="h-5 w-5 text-primary" />
              सन्तुलन परीक्षण (Trial Balance)
            </h3>
            <span className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${
              trialBalance.balanced ? 'bg-positive/15 text-positive' : 'bg-danger/15 text-danger'
            }`}>
              <CheckCircle2 className="h-4 w-4" />
              {trialBalance.balanced ? 'Dr == Cr सन्तुलित' : 'असन्तुलित'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead className="bg-surface border-b border-line text-ink-muted">
                <tr>
                  <th className="py-3 px-4 font-semibold">कोड</th>
                  <th className="py-3 px-4 font-semibold">खाता नाम</th>
                  <th className="py-3 px-4 font-semibold text-right">डेबिट (Dr)</th>
                  <th className="py-3 px-4 font-semibold text-right">क्रेडिट (Cr)</th>
                </tr>
              </thead>
              <tbody>
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-ink-muted">जर्नल प्रविष्टि छैन।</td>
                  </tr>
                ) : (
                  trialBalance.rows.map((r) => (
                    <tr key={r.code} className="border-b border-line">
                      <td className="py-3 px-4 font-mono font-bold text-primary">{r.code}</td>
                      <td className="py-3 px-4 text-ink">{r.nameNe}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{r.netDebit > 0 ? formatRupees(r.netDebit) : '—'}</td>
                      <td className="py-3 px-4 text-right tabular-nums">{r.netCredit > 0 ? formatRupees(r.netCredit) : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-surface font-extrabold text-ink border-t-2 border-line">
                <tr>
                  <td colSpan={2} className="py-3.5 px-4">जम्मा</td>
                  <td className="py-3.5 px-4 text-right tabular-nums">{formatRupees(trialBalance.totalDebit)}</td>
                  <td className="py-3.5 px-4 text-right tabular-nums">{formatRupees(trialBalance.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Adjustments Maker-Checker Queue */}
      {tab === 'adjustments' && (
        <div className="space-y-4">
          {adjustments.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface-elevated p-8 text-center text-sm sm:text-base text-ink-muted">
              कुनै बिल समायोजन / Credit Note अनुरोध छैन।
            </div>
          ) : (
            adjustments.map((adj) => {
              const isSelfRequest = user?.uid === adj.requestedByUid;
              return (
                <div key={adj.id} className="rounded-xl border border-line bg-surface-elevated p-5 text-sm sm:text-base space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className="font-bold text-ink text-base sm:text-lg">{adj.consumerName}</span>
                      <span className="ml-2 text-ink-muted">
                        ({formatWardLabel(adj.ward)} • बिल: <span className="font-mono">{adj.billId}</span>)
                      </span>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <span className="rounded bg-secondary px-2.5 py-0.5 text-xs font-bold text-primary">
                          {adj.type}
                        </span>
                        <span className="font-extrabold text-ink tabular-nums text-base">{formatRupees(adj.amount)}</span>
                      </div>
                      <p className="mt-1.5 text-ink-muted">कारण: {adj.reason}</p>
                      <p className="text-xs sm:text-sm text-ink-muted">अनुरोधकर्ता: {adj.requestedByEmail}</p>
                    </div>
                    <span className={`rounded-lg px-3 py-1 text-xs font-bold ${
                      adj.status === 'APPROVED'
                        ? 'bg-positive/15 text-positive'
                        : adj.status === 'REJECTED'
                        ? 'bg-danger/15 text-danger'
                        : 'bg-caution/15 text-caution'
                    }`}>
                      {adj.status}
                    </span>
                  </div>

                  {adj.status === 'PENDING_ADMIN' && isAdmin && (
                    <div className="border-t border-line pt-3 space-y-2.5">
                      {isSelfRequest ? (
                        <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-caution">
                          <ShieldAlert className="h-4 w-4 shrink-0" />
                          Maker-Checker नियम: अनुरोधकर्ताले आफैं स्वीकृत/अस्वीकृत गर्न मिल्दैन। अर्को एडमिन आवश्यक छ।
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2.5">
                          <input
                            type="text"
                            placeholder="निर्णय कैफियत..."
                            value={decisionNotes[adj.id] || ''}
                            onChange={(e) => setDecisionNotes((p) => ({ ...p, [adj.id]: e.target.value }))}
                            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-line bg-surface px-3.5 py-2 text-sm text-ink"
                          />
                          <button
                            type="button"
                            disabled={adjBusyId === adj.id}
                            onClick={() => handleDecision(adj, 'APPROVED')}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-positive px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            स्वीकृत
                          </button>
                          <button
                            type="button"
                            disabled={adjBusyId === adj.id}
                            onClick={() => handleDecision(adj, 'REJECTED')}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                          >
                            <XCircle className="h-4 w-4" />
                            अस्वीकृत
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Expense/TDS & Bank Deposit */}
      {tab === 'expense' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleExpenseSubmit} className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4 text-sm sm:text-base">
            <h3 className="text-base sm:text-lg font-bold text-ink">खर्च र TDS भौचर (Dr 5xxx / Cr 2310 / Cr 1110·2210)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-semibold mb-1.5">मिति *</label>
                <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink" />
              </div>
              <div>
                <label className="block font-semibold mb-1.5">खर्च शीर्षक *</label>
                <select value={expCode} onChange={(e) => setExpCode(e.target.value)} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink">
                  {EXPENSE_ACCOUNTS.map((a) => (
                    <option key={a.code} value={a.code}>{a.code} — {a.nameNe}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block font-semibold mb-1.5">कुल रकम (रु.) *</label>
                <input type="number" min="1" step="0.01" inputMode="decimal" required value={expGross} onChange={(e) => setExpGross(e.target.value)} onWheel={(e) => e.currentTarget.blur()} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold mb-1.5">TDS कट्टी (रु.)</label>
                <input type="number" min="0" step="0.01" inputMode="decimal" value={expTds} onChange={(e) => setExpTds(e.target.value)} onWheel={(e) => e.currentTarget.blur()} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink tabular-nums" />
              </div>
              <div>
                <label className="block font-semibold mb-1.5">भुक्तानी स्रोत</label>
                <select value={expSettle} onChange={(e) => setExpSettle(e.target.value as typeof expSettle)} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink">
                  <option value="1110">1110 नगद</option>
                  <option value="1120">1120 बैंक</option>
                  <option value="2210">2210 तिर्न बाँकी</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1.5">विवरण *</label>
              <input required value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="उदा: पम्प बिजुली महसुल भुक्तानी" className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink" />
            </div>
            <button
              type="submit"
              disabled={!isStaff || expBusy}
              className="min-h-[48px] rounded-xl bg-primary px-5 py-2.5 text-sm sm:text-base font-bold text-primary-ink disabled:opacity-50"
            >
              {expBusy ? 'प्रविष्ट हुँदैछ...' : 'खर्च भौचर सेभ गर्नुहोस्'}
            </button>
          </form>

          <form onSubmit={handleDepositSubmit} className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4 text-sm sm:text-base">
            <h3 className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
              <Landmark className="h-5 w-5 text-primary" />
              बैंक जम्मा भौचर (Dr 1120 / Cr 1110)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-semibold mb-1.5">मिति *</label>
                <input type="date" required value={depDate} onChange={(e) => setDepDate(e.target.value)} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink" />
              </div>
              <div>
                <label className="block font-semibold mb-1.5">रकम (रु.) *</label>
                <input type="number" min="1" step="0.01" inputMode="decimal" required value={depAmount} onChange={(e) => setDepAmount(e.target.value)} onWheel={(e) => e.currentTarget.blur()} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink tabular-nums" />
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1.5">विवरण *</label>
              <input required value={depDesc} onChange={(e) => setDepDesc(e.target.value)} className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-ink" />
            </div>
            <button
              type="submit"
              disabled={!isStaff || depBusy}
              className="min-h-[48px] rounded-xl bg-accent px-5 py-2.5 text-sm sm:text-base font-bold text-accent-ink disabled:opacity-50"
            >
              {depBusy ? 'प्रविष्ट हुँदैछ...' : 'बैंक जम्मा सेभ गर्नुहोस्'}
            </button>
          </form>
        </div>
      )}

      {/* Period Lock (साउन–असार) */}
      {tab === 'locks' && (
        <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-ink">अवधि लक (Period Lock — साउन–असार)</h3>
            <p className="text-sm text-ink-muted">लक गरिएका महिनामा नयाँ बिल, भुक्तानी वा खर्च भौचर प्रविष्ट गर्न मिल्दैन।</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
            {bsMonthOptions.map((m) => {
              const locked = isPeriodLocked(m.code, settings.lockedMonths);
              return (
                <button
                  key={m.code}
                  type="button"
                  disabled={!isAdmin || lockBusy}
                  onClick={() => toggleMonthLock(m.code)}
                  className={`min-h-[54px] flex items-center justify-between rounded-xl border p-4 text-sm sm:text-base font-bold transition disabled:opacity-60 ${
                    locked
                      ? 'border-danger/50 bg-danger/10 text-danger'
                      : 'border-line bg-surface text-ink hover:bg-secondary'
                  }`}
                >
                  <span>{formatBillingMonthLabel(m.code)}</span>
                  {locked ? <Lock className="h-5 w-5" /> : <Unlock className="h-5 w-5 text-ink-muted" />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Append-Only Audit Log */}
      {tab === 'audit' && (
        <div className="rounded-xl border border-line bg-surface-elevated overflow-hidden">
          <div className="p-5 border-b border-line flex items-center gap-2.5">
            <ClipboardList className="h-5 w-5 text-primary" />
            <h3 className="text-base sm:text-lg font-bold text-ink">अपरिवर्तनीय अडिट लग (Append-Only Audit Log)</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead className="bg-surface border-b border-line text-ink-muted">
                <tr>
                  <th className="py-3 px-4 font-semibold">समय</th>
                  <th className="py-3 px-4 font-semibold">कार्य</th>
                  <th className="py-3 px-4 font-semibold">विवरण</th>
                  <th className="py-3 px-4 font-semibold">प्रयोगकर्ता</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-ink-muted">अडिट लग खाली छ।</td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="border-b border-line last:border-b-0">
                      <td className="py-3 px-4 whitespace-nowrap text-ink-muted">{formatNepaliDate(log.createdAt)}</td>
                      <td className="py-3 px-4 font-mono font-bold text-primary">{log.action}</td>
                      <td className="py-3 px-4 text-ink">{log.summary}</td>
                      <td className="py-3 px-4 text-ink-muted">{log.actorEmail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
