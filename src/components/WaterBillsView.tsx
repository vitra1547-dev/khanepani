import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  CheckCircle2,
  Download,
  Droplets,
  FileDown,
  FilePlus2,
  IndianRupee,
  Lock,
  Mail,
  Printer,
  Search,
  Send,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AdjustmentType,
  BillPdfDocumentKind,
  BillRecord,
  EmailDeliveryStatus,
  MonthlyCap,
  Ward,
} from '../types/water';
import { downloadBillOrReceiptPdf } from '../utils/billPdfExport';
import {
  BS_MONTH_OPTIONS,
  buildBillPdfData,
  computeEffectiveBillTotals,
  computeMonthlyBillPaymentSummary,
  computeReadingMonthStats,
  findSettlingParentBill,
  formatBillingMonthLabel,
  formatNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  getTodayIsoDate,
  toNepaliDigits,
} from '../utils/waterBilling';
import { ConfirmActionModal } from './ConfirmActionModal';
import { DailyActivitySummaryPanel } from './DailyActivitySummaryPanel';
import { GmailConnectionBar } from './GmailConnectionBar';
import { PaymentModal } from './PaymentModal';
import { useWater } from './WaterContext';

interface WaterBillsViewProps {
  onOpenReceipt: (bill: BillRecord) => void;
}

function renderEmailStatusLabel(
  prefix: string,
  status: EmailDeliveryStatus | undefined,
  error?: string,
  sentAt?: string,
) {
  if (status === 'SENT') {
    return (
      <div
        className="text-[11px] font-semibold text-positive whitespace-nowrap"
        title={sentAt ? `पठाइएको समय: ${sentAt}` : 'इमेल पठाइयो'}
      >
        {prefix}: पठाइयो
      </div>
    );
  }
  if (status === 'FAILED') {
    return (
      <div
        className="text-[11px] font-semibold text-danger whitespace-nowrap"
        title={error || 'इमेल पठाउन असफल'}
      >
        {prefix}: असफल
      </div>
    );
  }
  if (status === 'NO_EMAIL') {
    return (
      <div className="text-[11px] font-semibold text-caution whitespace-nowrap" title={error || 'इमेल दर्ता छैन'}>
        {prefix}: इमेल छैन
      </div>
    );
  }
  return <div className="text-[11px] text-ink-muted whitespace-nowrap">{prefix}: बाँकी</div>;
}

export const WaterBillsView: React.FC<WaterBillsViewProps> = ({ onOpenReceipt }) => {
  const {
    consumers,
    readings,
    bills,
    adjustments,
    settings,
    activeMonth,
    setActiveMonth,
    isStaff,
    isGmailConnected,
    gmailConnectedEmail,
    payBill,
    sendBillPdfEmail,
    submitAdjustmentRequest,
    notify,
  } = useWater();

  const [wardFilter, setWardFilter] = useState<'all' | Ward>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'बाँकी' | 'बुझाइएको' | 'रद्द'>('all');
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate());
  const [payingBill, setPayingBill] = useState<BillRecord | null>(null);
  const [confirmQuickPayBill, setConfirmQuickPayBill] = useState<BillRecord | null>(null);
  const [quickPayBusyId, setQuickPayBusyId] = useState<string | null>(null);
  const [pdfBusyKey, setPdfBusyKey] = useState<string | null>(null);
  const [confirmEmailTask, setConfirmEmailTask] = useState<{
    bill: BillRecord;
    kind: BillPdfDocumentKind;
    settledParent?: BillRecord | null;
  } | null>(null);
  const [emailBusyKey, setEmailBusyKey] = useState<string | null>(null);

  // Adjustment Request Modal (no direct editing of locked bills!)
  const [adjustingBill, setAdjustingBill] = useState<BillRecord | null>(null);
  const [adjType, setAdjType] = useState<AdjustmentType>('CREDIT_NOTE');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjBusy, setAdjBusy] = useState(false);

  const consumerEmailMap = useMemo(
    () => new Map(consumers.map((c) => [c.id, c.email || ''])),
    [consumers],
  );

  const monthlySummary = useMemo(
    () =>
      computeMonthlyBillPaymentSummary(
        consumers,
        readings,
        bills,
        adjustments,
        activeMonth,
        wardFilter === 'all' ? undefined : wardFilter,
      ),
    [consumers, readings, bills, adjustments, activeMonth, wardFilter],
  );

  const monthStats = useMemo(
    () =>
      computeReadingMonthStats(
        consumers,
        readings,
        bills,
        adjustments,
        activeMonth,
        wardFilter === 'all' ? undefined : wardFilter,
      ),
    [consumers, readings, bills, adjustments, activeMonth, wardFilter],
  );

  // Guardrail: monthlyCap.collectedAmount never reduced by laterCollectedBills
  const monthlyCap: MonthlyCap = useMemo(
    () => ({
      billingMonth: activeMonth,
      consumedUnits: monthStats.totalConsumedUnits,
      billedAmount: monthStats.currentMonthCharge,
      arrearsAmount: monthStats.previousArrearsAmount,
      collectibleAmount: monthStats.totalCollectibleAmount,
      collectedAmount: monthStats.collectedAmount,
      currentMonthCollected: monthStats.currentMonthCollected,
    }),
    [activeMonth, monthStats],
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (b.billingMonth !== activeMonth) return false;
      if (wardFilter !== 'all' && b.ward !== wardFilter) return false;
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (
        q &&
        !b.consumerName.toLowerCase().includes(q) &&
        !b.billId.toLowerCase().includes(q) &&
        !b.meterNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [bills, activeMonth, wardFilter, statusFilter, search]);

  // Require explicit confirmation before quick cash pay (never commit on a single click)
  const handleQuickPayBill = (bill: BillRecord) => {
    const settledParent = findSettlingParentBill(bill, bills);
    if (settledParent) {
      notify(
        'error',
        `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानमा पहिले नै फरछ्यौट भइसकेको छ। दोहोरो भुक्तानी गर्न मिल्दैन।`,
      );
      return;
    }
    if (!isStaff || bill.status !== 'बाँकी' || bill.isVoided) return;
    setConfirmQuickPayBill(bill);
  };

  const handleConfirmQuickPay = async () => {
    const bill = confirmQuickPayBill;
    if (!bill) return;
    const settledParent = findSettlingParentBill(bill, bills);
    if (settledParent) {
      setConfirmQuickPayBill(null);
      notify(
        'error',
        `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानमा पहिले नै फरछ्यौट भइसकेको छ। दोहोरो भुक्तानी गर्न मिल्दैन।`,
      );
      return;
    }
    if (!isStaff || bill.status !== 'बाँकी' || bill.isVoided) {
      setConfirmQuickPayBill(null);
      return;
    }

    const today = getTodayIsoDate();
    const nowIso = new Date().toISOString();
    setQuickPayBusyId(bill.billId);
    try {
      const updated = await payBill({
        bill,
        paymentDate: today,
        paidAt: nowIso,
        paymentMethod: 'नगद',
      });
      setConfirmQuickPayBill(null);
      onOpenReceipt(updated);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'तत्काल भुक्तानी असफल भयो।');
    } finally {
      setQuickPayBusyId(null);
    }
  };

  const handleDownloadPdf = async (
    bill: BillRecord,
    kind: BillPdfDocumentKind,
    settledParent?: BillRecord | null,
  ) => {
    const busyKey = `${bill.billId}_${kind}`;
    setPdfBusyKey(busyKey);
    try {
      const pdfData = buildBillPdfData({
        bill,
        adjustments,
        kind,
        organizationName: settings.organizationName,
        organizationAddress: settings.address,
        settlingParent: settledParent,
      });
      await downloadBillOrReceiptPdf(pdfData);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'PDF डाउनलोड गर्न असफल भयो।');
    } finally {
      setPdfBusyKey(null);
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingBill) return;
    setAdjBusy(true);
    try {
      await submitAdjustmentRequest({
        bill: adjustingBill,
        type: adjType,
        amount: Number(adjAmount),
        reason: adjReason,
      });
      setAdjustingBill(null);
      setAdjAmount('');
      setAdjReason('');
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'समायोजन अनुरोध असफल भयो।');
    } finally {
      setAdjBusy(false);
    }
  };

  const handleConfirmSendEmail = async () => {
    if (!confirmEmailTask) return;
    const { bill, kind, settledParent } = confirmEmailTask;
    const key = `${bill.billId}_${kind}`;
    setEmailBusyKey(key);
    try {
      await sendBillPdfEmail({
        bill,
        kind,
        settlingParent: settledParent ?? null,
        silentIfDisconnected: false,
      });
      setConfirmEmailTask(null);
    } finally {
      setEmailBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-elevated p-4">
        <div>
          <h2 className="text-lg font-bold text-ink">बिल तथा भुक्तानी व्यवस्थापन</h2>
          <p className="text-xs text-ink-muted">
            लक भइसकेका बिल सिधै सम्पादन हुँदैनन्; संशोधनका लागि Credit Note / Debit Adjustment / Reversal प्रयोग गर्नुहोस्।
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="bills-daily-date" className="text-xs text-ink-muted">दैनिक मिति:</label>
          <input
            id="bills-daily-date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
          />
        </div>
      </div>

      <GmailConnectionBar />

      {/* BillsTableView DailyActivitySummaryPanel with monthlyCap & wardFilter */}
      <DailyActivitySummaryPanel
        title="बिल तथा भुक्तानी दैनिक सारांश"
        date={selectedDate}
        readings={readings}
        bills={bills}
        adjustments={adjustments}
        monthlyCap={monthlyCap}
        wardFilter={wardFilter}
        compact
      />

      {/* Related Monthly Summary Panel (matching Daily Summary layout) */}
      <div className="rounded-xl border border-line bg-surface-elevated p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="w-4 h-4 text-primary" />
            <h4 className="text-sm font-semibold text-ink">बिल तथा भुक्तानी मासिक सारांश</h4>
            <span className="text-xs text-ink-muted">
              ({formatBillingMonthLabel(activeMonth)}
              {wardFilter !== 'all' ? ` • ${formatWardLabel(wardFilter)}` : ' • सबै वडा'})
            </span>
          </div>
          <span className="text-xs font-semibold text-ink-muted tabular-nums">
            असुली दर: <strong className="text-primary">{toNepaliDigits(monthlySummary.collectionRatePercent)}%</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>मासिक बिल तथा घरधुरी</span>
              <Droplets className="w-3.5 h-3.5 text-accent" />
            </div>
            <div className="mt-1 text-lg font-bold text-ink tabular-nums">
              {toNepaliDigits(monthlySummary.billedHouseholds)} / {toNepaliDigits(monthlySummary.totalHouseholds)} घर
            </div>
            <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
              खपत: {formatUnits(monthlySummary.consumedUnits)} • भुक्तानी: {toNepaliDigits(monthlySummary.paidBillsCount)} / बाँकी: {toNepaliDigits(monthlySummary.unpaidBillsCount)}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>मासिक जम्मा बिल (कुल असुलनीय)</span>
              <IndianRupee className="w-3.5 h-3.5 text-primary" />
            </div>
            <div className="mt-1 text-lg font-bold text-ink tabular-nums">
              {formatRupees(monthlySummary.totalCollectibleAmount)}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
              चालु शुल्क: {formatRupees(monthlySummary.currentMonthCharge)} • बक्यौता: {formatRupees(monthlySummary.previousArrearsAmount)}
            </div>
            {(monthlySummary.totalDiscount > 0 || monthlySummary.approvedCreditNotes > 0 || monthlySummary.approvedDebitAdjustments > 0) && (
              <div className="mt-0.5 text-[10px] text-ink-muted tabular-nums">
                छुट: −{formatRupees(monthlySummary.totalDiscount)} • समायोजन: −{formatRupees(monthlySummary.approvedCreditNotes)} / +{formatRupees(monthlySummary.approvedDebitAdjustments)}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>महिनामा असुली भएको रकम</span>
              <ShieldCheck className="w-3.5 h-3.5 text-positive" />
            </div>
            <div className="mt-1 text-lg font-bold text-positive tabular-nums">
              {formatRupees(monthlySummary.collectedAmount)}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
              चालु असुली: {formatRupees(monthlySummary.currentMonthCollected)} • बक्यौता: {formatRupees(monthlySummary.collectedArrearsAmount)}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>महिनामा उठ्न बाँकी रकम</span>
              <Wallet className="w-3.5 h-3.5 text-danger" />
            </div>
            <div className="mt-1 text-lg font-bold text-danger tabular-nums">
              {formatRupees(monthlySummary.pendingAmount)}
            </div>
            <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
              बाँकी बिल: {toNepaliDigits(monthlySummary.unpaidBillsCount)} वटा • रिडिङ बाँकी: {toNepaliDigits(monthlySummary.remainingHouseholds)} घर
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-elevated p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="नाम, बिल नं. वा मिटर नं. खोज्नुहोस्..."
            className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-xs text-ink focus:border-primary focus:outline-none"
          />
        </div>
        <select
          value={activeMonth}
          onChange={(e) => setActiveMonth(e.target.value)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
        >
          {BS_MONTH_OPTIONS.map((m) => (
            <option key={m.code} value={m.code}>{m.label}</option>
          ))}
        </select>
        <select
          value={wardFilter}
          onChange={(e) => setWardFilter(e.target.value as 'all' | Ward)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
        >
          <option value="all">सबै वडा (१० र ११)</option>
          <option value="10">वडा नं. १०</option>
          <option value="11">वडा नं. ११</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
        >
          <option value="all">सबै स्थिति</option>
          <option value="बाँकी">बाँकी</option>
          <option value="बुझाइएको">बुझाइएको</option>
          <option value="रद्द">रद्द</option>
        </select>
      </div>

      {/* Bills Table */}
      <div className="rounded-xl border border-line bg-surface-elevated overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-surface border-b border-line text-ink-muted">
              <tr>
                <th className="py-3 px-3 font-medium">बिल नं. / उपभोक्ता</th>
                <th className="py-3 px-2 font-medium">वडा</th>
                <th className="py-3 px-2 font-medium">खपत</th>
                <th className="py-3 px-2 font-medium text-right">चालु शुल्क</th>
                <th className="py-3 px-2 font-medium text-right">बक्यौता</th>
                <th className="py-3 px-2 font-medium text-right">समायोजन</th>
                <th className="py-3 px-2 font-medium text-right">कुल तिर्नुपर्ने</th>
                <th className="py-3 px-2 font-medium text-right">बुझाएको</th>
                <th className="py-3 px-2 font-medium">स्थिति</th>
                <th className="py-3 px-2 font-medium">इमेल स्थिति</th>
                <th className="py-3 px-3 font-medium text-right">कार्य</th>
              </tr>
            </thead>
            <tbody>
              {filteredBills.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-ink-muted">
                    {formatBillingMonthLabel(activeMonth)} मा चयनित फिल्टर अनुसार कुनै बिल छैन।
                  </td>
                </tr>
              ) : (
                filteredBills.map((b) => {
                  const eff = computeEffectiveBillTotals(b, adjustments);
                  const adjNet = eff.approvedDebit - eff.approvedCredit;
                  const settledParent = findSettlingParentBill(b, bills);
                  const isSettledOrPaid = b.status === 'बुझाइएको' || Boolean(settledParent);
                  const canPay = isStaff && b.status === 'बाँकी' && !b.isVoided && !b.settledByBillId && !settledParent;
                  const canSendBillEmail =
                    isStaff && !b.isVoided && b.status !== 'रद्द' && b.billEmailStatus !== 'SENT';
                  const canSendReceiptEmail =
                    isStaff && !b.isVoided && b.status === 'बुझाइएको' && b.receiptEmailStatus !== 'SENT';
                  return (
                    <tr key={b.billId} className="border-b border-line last:border-b-0 hover:bg-surface/50">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-ink flex items-center gap-1.5">
                          {b.consumerName}
                          <Lock className="h-3 w-3 text-ink-muted" />
                          {b.isSeed && (
                            <span className="rounded bg-secondary px-1.5 py-0.5 text-[9px] text-primary">नमुना</span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-ink-muted">{b.billId}</div>
                      </td>
                      <td className="py-3 px-2 whitespace-nowrap">{formatWardLabel(b.ward)}</td>
                      <td className="py-3 px-2 tabular-nums whitespace-nowrap">{formatUnits(b.consumedUnits)}</td>
                      <td className="py-3 px-2 text-right tabular-nums">{formatRupees(eff.estimatedAmount)}</td>
                      <td className="py-3 px-2 text-right tabular-nums text-caution">{formatRupees(eff.arrears)}</td>
                      <td className="py-3 px-2 text-right tabular-nums">
                        {adjNet === 0 ? '—' : adjNet > 0 ? `+${formatRupees(adjNet)}` : `−${formatRupees(Math.abs(adjNet))}`}
                      </td>
                      <td className="py-3 px-2 text-right tabular-nums font-bold text-primary">
                        {formatRupees(eff.effectivePayable)}
                      </td>
                      <td className="py-3 px-2 text-right tabular-nums text-positive font-semibold">
                        {formatRupees(eff.paidAmount)}
                        {(b.settledByBillId || settledParent) && (
                          <div className="text-[10px] text-primary font-normal">
                            FIFO मिलान: {b.settledByBillId || settledParent?.billId}
                          </div>
                        )}
                        {b.paymentDate && (
                          <div className="text-[10px] text-ink-muted font-normal">{formatNepaliDate(b.paymentDate)}</div>
                        )}
                      </td>
                      <td className="py-3 px-2">
                        <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          isSettledOrPaid
                            ? 'bg-positive/15 text-positive'
                            : b.status === 'रद्द'
                            ? 'bg-danger/15 text-danger'
                            : 'bg-caution/15 text-caution'
                        }`}>
                          {settledParent && b.status === 'बाँकी' ? 'FIFO मिलान' : b.status}
                        </span>
                      </td>
                      <td className="py-3 px-2">
                        {b.isVoided || b.status === 'रद्द' ? (
                          <span className="text-[11px] text-ink-muted">—</span>
                        ) : (
                          <div className="space-y-0.5">
                            {renderEmailStatusLabel('बिल', b.billEmailStatus, b.billEmailError, b.billEmailSentAt)}
                            {isSettledOrPaid &&
                              renderEmailStatusLabel(
                                'रसिद',
                                b.receiptEmailStatus,
                                b.receiptEmailError,
                                b.receiptEmailSentAt,
                              )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenReceipt(b)}
                            title="रसिद/बिल हेर्नुहोस् र प्रिन्ट"
                            className="rounded-md border border-line bg-surface p-1.5 text-ink hover:bg-secondary"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={pdfBusyKey === `${b.billId}_BILL`}
                            onClick={() => handleDownloadPdf(b, 'BILL', settledParent)}
                            title="भुक्तानी हुनुअगाडिको बिल PDF डाउनलोड"
                            className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-ink hover:bg-secondary disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <FileDown className="h-3 w-3 text-primary" />
                            बिल PDF
                          </button>
                          {isSettledOrPaid && (
                            <button
                              type="button"
                              disabled={pdfBusyKey === `${b.billId}_RECEIPT`}
                              onClick={() => handleDownloadPdf(b, 'RECEIPT', settledParent)}
                              title="भुक्तानी भइसकेपछिको रसिद PDF डाउनलोड"
                              className="inline-flex items-center gap-1 rounded-md border border-positive/40 bg-positive/10 px-2 py-1 text-[11px] font-semibold text-positive hover:bg-positive/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Download className="h-3 w-3" />
                              रसिद PDF
                            </button>
                          )}
                          {canSendBillEmail && (
                            <button
                              type="button"
                              disabled={emailBusyKey === `${b.billId}_BILL`}
                              onClick={() => setConfirmEmailTask({ bill: b, kind: 'BILL', settledParent })}
                              title="बिल PDF इमेल पठाउनुहोस् (दोहोरिएर जाँदैन)"
                              className="inline-flex items-center gap-1 rounded-md border border-primary/35 bg-secondary px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Mail className="h-3 w-3" />
                              {b.billEmailStatus === 'FAILED' ? 'पुनः बिल इमेल' : 'बिल इमेल'}
                            </button>
                          )}
                          {canSendReceiptEmail && (
                            <button
                              type="button"
                              disabled={emailBusyKey === `${b.billId}_RECEIPT`}
                              onClick={() => setConfirmEmailTask({ bill: b, kind: 'RECEIPT', settledParent })}
                              title="रसिद PDF इमेल पठाउनुहोस् (दोहोरिएर जाँदैन)"
                              className="inline-flex items-center gap-1 rounded-md border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] font-semibold text-accent hover:bg-accent/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Send className="h-3 w-3" />
                              {b.receiptEmailStatus === 'FAILED' ? 'पुनः रसिद इमेल' : 'रसिद इमेल'}
                            </button>
                          )}
                          {canPay && (
                            <>
                              <button
                                type="button"
                                disabled={quickPayBusyId === b.billId}
                                onClick={() => handleQuickPayBill(b)}
                                title="तत्काल नगद भुक्तानी"
                                className="inline-flex items-center gap-1 rounded-md bg-positive px-2 py-1 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                नगद
                              </button>
                              <button
                                type="button"
                                onClick={() => setPayingBill(b)}
                                title="भुक्तानी माध्यम छानेर दर्ता"
                                className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-ink hover:opacity-90 whitespace-nowrap shrink-0"
                              >
                                <Wallet className="h-3 w-3" />
                                तिर्नुहोस्
                              </button>
                            </>
                          )}
                          {isStaff && !b.isVoided && (
                            <button
                              type="button"
                              onClick={() => {
                                setAdjustingBill(b);
                                setAdjType('CREDIT_NOTE');
                                setAdjAmount('');
                                setAdjReason('');
                              }}
                              title="Credit Note / समायोजन अनुरोध"
                              className="rounded-md border border-line bg-surface p-1.5 text-caution hover:bg-secondary"
                            >
                              <FilePlus2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Modal (Pay Later with mandatory paymentDate/paidAt) */}
      {payingBill && (
        <PaymentModal
          bill={payingBill}
          onClose={() => setPayingBill(null)}
          onPaid={(updated) => {
            setPayingBill(null);
            onOpenReceipt(updated);
          }}
        />
      )}

      {/* Adjustment Request Modal (Maker-Checker workflow — NO direct bill edits) */}
      {adjustingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
              <h3 className="text-sm font-bold text-ink">बिल समायोजन / Credit Note अनुरोध</h3>
              <button type="button" onClick={() => setAdjustingBill(null)} className="rounded-lg p-1 text-ink-muted">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitAdjustment} className="p-5 space-y-4 text-xs">
              <p className="text-ink-muted">
                बिल <strong className="font-mono text-ink">{adjustingBill.billId}</strong> ({adjustingBill.consumerName}) को लागि Maker-Checker प्रक्रियाबाट अनुरोध पठाउनुहोस्।
              </p>
              <div>
                <label className="block font-semibold text-ink mb-1">समायोजन प्रकार *</label>
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as AdjustmentType)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                >
                  <option value="CREDIT_NOTE">क्रेडिट नोट (रकम घटाउने)</option>
                  <option value="DEBIT_ADJUSTMENT">डेबिट समायोजन (रकम थप्ने)</option>
                  <option value="REVERSAL">बिल रिभर्सल (रद्द)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">रकम (रु.) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={adjAmount}
                  onChange={(e) => setAdjAmount(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink tabular-nums"
                />
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">कारण / कैफियत *</label>
                <textarea
                  required
                  rows={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="समायोजनको स्पष्ट कारण लेख्नुहोस्..."
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setAdjustingBill(null)}
                  className="rounded-lg border border-line bg-surface px-4 py-2 font-medium text-ink"
                >
                  रद्द
                </button>
                <button
                  type="submit"
                  disabled={adjBusy}
                  className="rounded-lg bg-primary px-4 py-2 font-bold text-primary-ink disabled:opacity-50"
                >
                  {adjBusy ? 'पठाइँदैछ...' : 'एडमिन स्वीकृतिका लागि पठाउनुहोस्'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Quick Cash Payment Confirmation Modal */}
      {confirmQuickPayBill && (() => {
        const eff = computeEffectiveBillTotals(confirmQuickPayBill, adjustments);
        const recipientEmail = consumerEmailMap.get(confirmQuickPayBill.consumerId) || 'दर्ता छैन';
        return (
          <ConfirmActionModal
            open
            title="नगद भुक्तानी कन्फर्मेसन"
            instruction="यो बिल एकै क्लिकमा भुक्तानी दर्ता हुँदैन। कृपया उपभोक्ता, बिल नम्बर र रकम यकिन गरी कन्फर्म गर्नुहोस्।"
            warningNote={
              isGmailConnected
                ? `भुक्तानी पक्का भएपछि Single Payment Lock लाग्नेछ र ${gmailConnectedEmail} बाट रसिद PDF स्वतः इमेल हुनेछ।`
                : 'भुक्तानी पक्का भएपछि यस बिलमा Single Payment Lock लाग्नेछ र अघिल्ला बाँकी बिलहरू (भएमा) FIFO अनुसार स्वतः मिलान हुनेछन्।'
            }
            rows={[
              { label: 'उपभोक्ता', value: confirmQuickPayBill.consumerName },
              { label: 'बिल नं.', value: confirmQuickPayBill.billId, emphasis: 'mono' },
              { label: 'इमेल प्रापक', value: recipientEmail },
              {
                label: 'वडा / महिना',
                value: `${formatWardLabel(confirmQuickPayBill.ward)} · ${formatBillingMonthLabel(confirmQuickPayBill.billingMonth)}`,
              },
              { label: 'भुक्तानी मिति / माध्यम', value: `${formatNepaliDate(getTodayIsoDate())} · नगद` },
              { label: 'चालु शुल्क', value: formatRupees(eff.estimatedAmount) },
              {
                label: 'अघिल्लो बक्यौता',
                value: formatRupees(eff.arrears),
                emphasis: eff.arrears > 0 ? 'caution' : 'default',
              },
              ...(eff.approvedCredit > 0
                ? [{ label: 'स्वीकृत क्रेडिट नोट', value: `−${formatRupees(eff.approvedCredit)}`, emphasis: 'positive' as const }]
                : []),
              ...(eff.approvedDebit > 0
                ? [{ label: 'स्वीकृत डेबिट समायोजन', value: `+${formatRupees(eff.approvedDebit)}`, emphasis: 'danger' as const }]
                : []),
            ]}
            totalLabel="भुक्तानी हुने रकम"
            totalValue={formatRupees(eff.effectivePayable)}
            confirmLabel="हो, नगद भुक्तानी पक्का गर्नुहोस्"
            cancelLabel="रद्द / फर्कनुहोस्"
            busy={quickPayBusyId === confirmQuickPayBill.billId}
            tone="positive"
            onConfirm={handleConfirmQuickPay}
            onCancel={() => setConfirmQuickPayBill(null)}
          />
        );
      })()}

      {/* Explicit Manual/Retry PDF Email Confirmation Modal */}
      {confirmEmailTask && (() => {
        const { bill, kind } = confirmEmailTask;
        const eff = computeEffectiveBillTotals(bill, adjustments);
        const recipientEmail = consumerEmailMap.get(bill.consumerId) || 'दर्ता छैन';
        const kindLabel = kind === 'RECEIPT' ? 'भुक्तानी रसिद PDF' : 'खानेपानी महसुल बिल PDF';
        return (
          <ConfirmActionModal
            open
            title={`${kindLabel} इमेल कन्फर्मेसन`}
            instruction="यो PDF इमेल पठाउन कृपया प्रापक र बिल विवरण यकिन गर्नुहोस्। एकपटक 'पठाइयो' भएपछि यही बिल/रसिद दोहोरिएर पठाइँदैन।"
            warningNote={
              isGmailConnected
                ? `प्रेषक Gmail खाता: ${gmailConnectedEmail}`
                : 'समितिको Gmail जडान गरिएको छैन — पठाउनु अघि माथि "Gmail जडान गर्नुहोस्" थिच्नुहोस्।'
            }
            rows={[
              { label: 'कागजात प्रकार', value: kindLabel, emphasis: 'primary' },
              { label: 'उपभोक्ता', value: bill.consumerName },
              { label: 'बिल नं.', value: bill.billId, emphasis: 'mono' },
              { label: 'प्रापक इमेलहरू', value: recipientEmail },
              {
                label: 'रकम',
                value: formatRupees(kind === 'RECEIPT' ? eff.paidAmount || eff.effectivePayable : eff.effectivePayable),
              },
            ]}
            confirmLabel={emailBusyKey ? 'इमेल पठाइँदैछ...' : `हो, ${kind === 'RECEIPT' ? 'रसिद' : 'बिल'} इमेल पठाउनुहोस्`}
            cancelLabel="रद्द गर्नुहोस्"
            busy={emailBusyKey === `${bill.billId}_${kind}`}
            tone={kind === 'RECEIPT' ? 'positive' : 'primary'}
            onConfirm={handleConfirmSendEmail}
            onCancel={() => setConfirmEmailTask(null)}
          />
        );
      })()}
    </div>
  );
};
