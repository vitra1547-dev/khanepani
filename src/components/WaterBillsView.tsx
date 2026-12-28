import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Download,
  Droplets,
  FileDown,
  FilePlus2,
  IndianRupee,
  Landmark,
  Lock,
  Mail,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AdjustmentType,
  BillPdfDocumentKind,
  BillRecord,
  ConsumerRecord,
  EmailDeliveryStatus,
  MonthlyCap,
  PaymentMethod,
  Ward,
} from '../types/water';
import { downloadBillOrReceiptPdf } from '../utils/billPdfExport';
import { useAutoNepalDate } from '../utils/useAutoDate';
import {
  WATER_ORG_ADDRESS,
  WATER_ORG_NAME,
  buildBillPdfData,
  computeEffectiveBillTotals,
  computeMonthlyBillPaymentSummary,
  computeReadingMonthStats,
  computeTenderChangeBreakdown,
  findSettlingParentBill,
  formatBillingMonthLabel,
  formatDualNepaliDate,
  formatNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  getConsumerPayableBills,
  searchConsumersForReading,
  toNepaliDigits,
} from '../utils/waterBilling';
import { ConfirmActionModal } from './ConfirmActionModal';
import { DailyActivitySummaryPanel } from './DailyActivitySummaryPanel';
import { PaymentModal } from './PaymentModal';
import { useWater } from './WaterContext';

interface WaterBillsViewProps {
  onOpenReceipt: (bill: BillRecord) => void;
}

const PAYMENT_METHOD_ITEMS: { id: PaymentMethod; label: string; icon: React.ReactNode }[] = [
  { id: 'नगद', label: 'नगद', icon: <Banknote className="h-4 w-4 shrink-0" /> },
  { id: 'QR', label: 'QR', icon: <QrCode className="h-4 w-4 shrink-0" /> },
  { id: 'ई-सेवा', label: 'ई-सेवा', icon: <Smartphone className="h-4 w-4 shrink-0" /> },
  { id: 'खल्ती', label: 'खल्ती', icon: <Wallet className="h-4 w-4 shrink-0" /> },
  { id: 'बैंक', label: 'बैंक', icon: <Landmark className="h-4 w-4 shrink-0" /> },
];

function renderEmailStatusLabel(
  prefix: string,
  status: EmailDeliveryStatus | undefined,
  error?: string,
  sentAt?: string,
) {
  if (status === 'SENT') {
    return (
      <div
        className="text-xs sm:text-sm font-semibold text-positive whitespace-nowrap"
        title={sentAt ? `पठाइएको समय: ${sentAt}` : 'इमेल पठाइयो'}
      >
        {prefix}: पठाइयो
      </div>
    );
  }
  if (status === 'FAILED') {
    return (
      <div
        className="text-xs sm:text-sm font-semibold text-danger whitespace-nowrap"
        title={error || 'इमेल पठाउन असफल'}
      >
        {prefix}: असफल
      </div>
    );
  }
  if (status === 'NO_EMAIL') {
    return (
      <div className="text-xs sm:text-sm font-semibold text-caution whitespace-nowrap" title={error || 'इमेल दर्ता छैन'}>
        {prefix}: इमेल छैन
      </div>
    );
  }
  return <div className="text-xs sm:text-sm text-ink-muted whitespace-nowrap">{prefix}: बाँकी</div>;
}

export const WaterBillsView: React.FC<WaterBillsViewProps> = ({ onOpenReceipt }) => {
  const {
    consumers,
    readings,
    bills,
    adjustments,
    settings,
    todayIsoDate,
    bsMonthOptions,
    activeMonth,
    setActiveMonth,
    isStaff,
    isGmailConnected,
    gmailConnectedEmail,
    gmailRememberedEmail,
    connectGmail,
    payBill,
    sendBillPdfEmail,
    submitAdjustmentRequest,
    notify,
  } = useWater();

  // Workspace payment state
  const [wardFilter, setWardFilter] = useState<'all' | Ward>('all');
  const [onlyUnpaidConsumers, setOnlyUnpaidConsumers] = useState<boolean>(false);
  const [paySearchQuery, setPaySearchQuery] = useState<string>('');
  const [payDropdownOpen, setPayDropdownOpen] = useState<boolean>(false);
  const [payHighlightedIndex, setPayHighlightedIndex] = useState<number>(0);
  const [selectedConsumerId, setSelectedConsumerId] = useState<string>('');
  const [selectedPayBillId, setSelectedPayBillId] = useState<string>('');
  const [tenderedInput, setTenderedInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('नगद');
  const { date: paymentDate, setDate: setPaymentDate } = useAutoNepalDate(todayIsoDate);
  const [confirmWorkspacePayOpen, setConfirmWorkspacePayOpen] = useState<boolean>(false);
  const [workspacePayBusy, setWorkspacePayBusy] = useState<boolean>(false);
  const [lastPaidReceiptBill, setLastPaidReceiptBill] = useState<BillRecord | null>(null);

  // Bottom collapsible summary & table state
  const [showSummaryAndTable, setShowSummaryAndTable] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'बाँकी' | 'बुझाइएको' | 'रद्द'>('all');
  const [search, setSearch] = useState('');
  const {
    date: selectedDate,
    isManual: isSelectedDateManual,
    setDate: setSelectedDate,
    resetToToday: resetSelectedDateToToday,
  } = useAutoNepalDate(todayIsoDate);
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
  const [gmailConnectBusy, setGmailConnectBusy] = useState(false);

  // Adjustment Request Modal
  const [adjustingBill, setAdjustingBill] = useState<BillRecord | null>(null);
  const [adjType, setAdjType] = useState<AdjustmentType>('CREDIT_NOTE');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjBusy, setAdjBusy] = useState(false);

  const searchWrapperRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tenderInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onPointerDown = (ev: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(ev.target as Node)) {
        setPayDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const consumerEmailMap = useMemo(
    () => new Map(consumers.map((c) => [c.id, c.email || ''])),
    [consumers],
  );

  // Pre-compute payable bills per consumer so combobox renders instantly with zero lag
  const payableBillsByConsumer = useMemo(() => {
    const map = new Map<string, BillRecord[]>();
    for (const c of consumers) {
      if (c.isVoided || !c.active) continue;
      const list = getConsumerPayableBills(bills, c.id);
      if (list.length > 0) {
        map.set(c.id, list);
      }
    }
    return map;
  }, [consumers, bills]);

  const selectedConsumer = useMemo(
    () => consumers.find((c) => c.id === selectedConsumerId && !c.isVoided) ?? null,
    [consumers, selectedConsumerId],
  );

  const effectivePaySearch = useMemo(() => {
    if (selectedConsumer) {
      const formattedSelected = `${selectedConsumer.consumerCode} — ${selectedConsumer.name} (${selectedConsumer.meterNumber})`;
      if (paySearchQuery === formattedSelected) return '';
    }
    return paySearchQuery;
  }, [paySearchQuery, selectedConsumer]);

  const matchingPayConsumers = useMemo(() => {
    const base = searchConsumersForReading(consumers, effectivePaySearch, wardFilter);
    const filtered = onlyUnpaidConsumers
      ? base.filter((c) => (payableBillsByConsumer.get(c.id)?.length ?? 0) > 0)
      : base;
    return [...filtered].sort((a, b) => {
      const aUnpaid = payableBillsByConsumer.get(a.id)?.length ?? 0;
      const bUnpaid = payableBillsByConsumer.get(b.id)?.length ?? 0;
      if (aUnpaid > 0 && bUnpaid === 0) return -1;
      if (aUnpaid === 0 && bUnpaid > 0) return 1;
      return 0;
    });
  }, [consumers, effectivePaySearch, wardFilter, onlyUnpaidConsumers, payableBillsByConsumer]);

  const visiblePaySuggestions = useMemo(
    () => matchingPayConsumers.slice(0, 40),
    [matchingPayConsumers],
  );

  const consumerPayableBills = useMemo(() => {
    if (!selectedConsumer) return [];
    return payableBillsByConsumer.get(selectedConsumer.id) ?? [];
  }, [selectedConsumer, payableBillsByConsumer]);

  const selectedPayBill = useMemo(() => {
    if (!selectedConsumer || consumerPayableBills.length === 0) return null;
    return (
      consumerPayableBills.find((b) => b.billId === selectedPayBillId) ?? consumerPayableBills[0]
    );
  }, [selectedConsumer, consumerPayableBills, selectedPayBillId]);

  const selectedBillEff = useMemo(
    () => (selectedPayBill ? computeEffectiveBillTotals(selectedPayBill, adjustments) : null),
    [selectedPayBill, adjustments],
  );

  const numericTendered =
    tenderedInput.trim() === '' ? NaN : Number(tenderedInput);

  const tenderBreakdown = useMemo(() => {
    const payable = selectedBillEff?.effectivePayable ?? 0;
    return computeTenderChangeBreakdown(
      payable,
      Number.isNaN(numericTendered) ? 0 : numericTendered,
    );
  }, [selectedBillEff, numericTendered]);

  const selectedConsumerLatestPaidBill = useMemo(() => {
    if (!selectedConsumer || consumerPayableBills.length > 0) return null;
    const paid = bills
      .filter((b) => b.consumerId === selectedConsumer.id && !b.isVoided && b.status === 'बुझाइएको')
      .sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
    return paid[0] ?? null;
  }, [selectedConsumer, consumerPayableBills.length, bills]);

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

  const handleActivateGmail = async () => {
    setGmailConnectBusy(true);
    try {
      await connectGmail();
    } finally {
      setGmailConnectBusy(false);
    }
  };

  const handleSelectPayConsumer = (c: ConsumerRecord) => {
    setSelectedConsumerId(c.id);
    setPaySearchQuery(`${c.consumerCode} — ${c.name} (${c.meterNumber})`);
    setPayDropdownOpen(false);
    setPayHighlightedIndex(0);
    setLastPaidReceiptBill(null);

    const list = payableBillsByConsumer.get(c.id) ?? [];
    if (list.length > 0) {
      const target = list[0];
      setSelectedPayBillId(target.billId);
      const eff = computeEffectiveBillTotals(target, adjustments);
      setTenderedInput(String(eff.effectivePayable));
      window.setTimeout(() => {
        tenderInputRef.current?.focus();
        tenderInputRef.current?.select();
      }, 0);
    } else {
      setSelectedPayBillId('');
      setTenderedInput('');
    }
  };

  const handleClearPaySelection = () => {
    setSelectedConsumerId('');
    setSelectedPayBillId('');
    setPaySearchQuery('');
    setTenderedInput('');
    setPayHighlightedIndex(0);
    setPayDropdownOpen(true);
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const handleSelectSpecificBill = (bill: BillRecord) => {
    setSelectedPayBillId(bill.billId);
    const eff = computeEffectiveBillTotals(bill, adjustments);
    setTenderedInput(String(eff.effectivePayable));
    window.setTimeout(() => {
      tenderInputRef.current?.focus();
      tenderInputRef.current?.select();
    }, 0);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!payDropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setPayDropdownOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPayHighlightedIndex((prev) => Math.min(visiblePaySuggestions.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPayHighlightedIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && payDropdownOpen && visiblePaySuggestions.length > 0) {
      e.preventDefault();
      const target = visiblePaySuggestions[payHighlightedIndex] ?? visiblePaySuggestions[0];
      if (target) handleSelectPayConsumer(target);
    } else if (e.key === 'Escape') {
      setPayDropdownOpen(false);
    }
  };

  const handleWorkspaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGmailConnected) {
      notify(
        'error',
        'बिल भुक्तानी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले Gmail सक्रिय गर्नुहोस्।',
      );
      return;
    }
    if (!isStaff) {
      notify('error', 'तपाईंलाई भुक्तानी दर्ता गर्ने अनुमति छैन।');
      return;
    }
    if (!selectedPayBill || !selectedBillEff) {
      notify('error', 'कृपया पहिले बाँकी बिल भएको उपभोक्ता चयन गर्नुहोस्।');
      return;
    }
    const settledParent = findSettlingParentBill(selectedPayBill, bills);
    if (settledParent) {
      notify(
        'error',
        `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानमा पहिले नै फरछ्यौट भइसकेको छ।`,
      );
      return;
    }
    if (!paymentDate.trim()) {
      notify('error', 'भुक्तानी मिति अनिवार्य छ।');
      return;
    }
    if (!tenderBreakdown.isSufficient) {
      notify(
        'error',
        `तिरेको रकम कम्तीमा ${formatRupees(selectedBillEff.effectivePayable)} हुनुपर्छ (अझै ${formatRupees(tenderBreakdown.remainingDueAmount)} बाँकी)।`,
      );
      return;
    }

    setConfirmWorkspacePayOpen(true);
  };

  const handleConfirmWorkspacePay = async () => {
    if (!selectedPayBill || !selectedBillEff) {
      setConfirmWorkspacePayOpen(false);
      return;
    }
    if (!isGmailConnected) {
      setConfirmWorkspacePayOpen(false);
      notify(
        'error',
        'स्वचालित Gmail सेवा सक्रिय नभएकाले भुक्तानी पूरा गर्न सकिँदैन। कृपया पहिले Gmail सक्रिय गर्नुहोस्।',
      );
      return;
    }
    const settledParent = findSettlingParentBill(selectedPayBill, bills);
    if (settledParent) {
      setConfirmWorkspacePayOpen(false);
      notify(
        'error',
        `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानमा पहिले नै फरछ्यौट भइसकेको छ।`,
      );
      return;
    }
    if (!isStaff || selectedPayBill.status !== 'बाँकी' || selectedPayBill.isVoided) {
      setConfirmWorkspacePayOpen(false);
      return;
    }

    setWorkspacePayBusy(true);
    try {
      const updated = await payBill({
        bill: selectedPayBill,
        paymentDate: paymentDate.trim(),
        paidAt: new Date().toISOString(),
        paymentMethod,
      });
      setConfirmWorkspacePayOpen(false);
      setLastPaidReceiptBill(updated);
      setSelectedConsumerId('');
      setSelectedPayBillId('');
      setPaySearchQuery('');
      setTenderedInput('');
      setPayDropdownOpen(false);
      window.setTimeout(() => searchInputRef.current?.focus(), 0);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'भुक्तानी सेभ गर्न असफल भयो।');
    } finally {
      setWorkspacePayBusy(false);
    }
  };

  const handleOpenPaymentModal = (bill: BillRecord) => {
    if (!isGmailConnected) {
      notify(
        'error',
        'बिल भुक्तानी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले माथिबाट Gmail जडान वा सक्रिय गर्नुहोस्।',
      );
      return;
    }
    setPayingBill(bill);
  };

  const handleQuickPayBill = (bill: BillRecord) => {
    if (!isGmailConnected) {
      notify(
        'error',
        'बिल भुक्तानी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले माथिबाट Gmail जडान वा सक्रिय गर्नुहोस्।',
      );
      return;
    }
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
    if (!isGmailConnected) {
      setConfirmQuickPayBill(null);
      notify(
        'error',
        'स्वचालित Gmail सेवा सक्रिय नभएकाले भुक्तानी पूरा गर्न सकिँदैन। कृपया पहिले Gmail सक्रिय गर्नुहोस्।',
      );
      return;
    }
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

    const today = todayIsoDate;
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
      setLastPaidReceiptBill(updated);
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

  const isWorkspacePayDisabled =
    !isStaff ||
    !isGmailConnected ||
    workspacePayBusy ||
    !selectedPayBill ||
    !selectedBillEff ||
    !paymentDate.trim() ||
    !tenderBreakdown.isSufficient;

  const totalUnpaidHouseholdsCount = payableBillsByConsumer.size;

  return (
    <div className="flex-1 flex flex-col gap-5">
      {/* Full-Screen Focus Split Workspace: Left Payment Form (7 cols) + Right Sticky Live Receipt Preview (5 cols) */}
      <div className="flex-1 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        <form
          onSubmit={handleWorkspaceSubmit}
          className="md:col-span-7 rounded-2xl border border-line bg-surface-elevated p-4 sm:p-6 space-y-5 shadow-xs"
        >
          {/* Compact Payment Workspace Header */}
          <div className="flex flex-col gap-3 border-b border-line pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2.5">
                <ReceiptText className="h-6 w-6 text-primary shrink-0" />
                बिल तथा भुक्तानी
              </h1>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="बिल महिना"
                  value={activeMonth}
                  onChange={(e) => setActiveMonth(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-line bg-surface px-3 py-2 text-sm font-bold text-ink focus:border-primary focus:outline-none"
                >
                  {bsMonthOptions.map((m) => (
                    <option key={m.code} value={m.code}>
                      {m.label}
                    </option>
                  ))}
                </select>

                <input
                  id="workspace-payment-date"
                  aria-label="भुक्तानी मिति"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                  className="min-h-[44px] rounded-xl border border-line bg-surface px-3 py-2 text-sm font-semibold text-ink focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            {/* Ward Segmented Control */}
            <div
              role="group"
              aria-label="वडा छनोट"
              className="grid grid-cols-3 gap-1.5 rounded-xl border border-line bg-surface p-1"
            >
              <button
                type="button"
                onClick={() => setWardFilter('all')}
                className={`min-h-[44px] rounded-lg px-2.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  wardFilter === 'all'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                सबै वडा · बाँकी {toNepaliDigits(totalUnpaidHouseholdsCount)}
              </button>
              <button
                type="button"
                onClick={() => setWardFilter('10')}
                className={`min-h-[44px] rounded-lg px-2.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  wardFilter === '10'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                वडा १०
              </button>
              <button
                type="button"
                onClick={() => setWardFilter('11')}
                className={`min-h-[44px] rounded-lg px-2.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition ${
                  wardFilter === '11'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                वडा ११
              </button>
            </div>
          </div>

          {/* Mandatory Active Gmail Blocking Banner */}
          {isStaff && !isGmailConnected && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-danger/45 bg-danger/10 p-4 text-sm"
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <ShieldAlert className="h-5 w-5 text-danger shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-danger">
                    स्वचालित Gmail सेवा सक्रिय नभईकन बिल भुक्तानी (नगद / अन्य माध्यम) गर्न मिल्दैन
                  </p>
                  <p className="mt-0.5 text-xs text-ink">
                    {gmailRememberedEmail
                      ? `समितिको खाता (${gmailRememberedEmail}) सुरक्षित छ — भुक्तानी दर्ता र रसिद इमेलका लागि पहिले १-क्लिकमा सक्रिय गर्नुहोस्।`
                      : 'भुक्तानी प्रक्रिया अगाडि बढाउन पहिले समितिको Gmail खाता जडान गर्नुहोस्।'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={gmailConnectBusy}
                onClick={handleActivateGmail}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-ink hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-4 w-4 ${gmailConnectBusy ? 'animate-spin' : ''}`} />
                {gmailConnectBusy
                  ? 'सक्रिय हुँदै...'
                  : gmailRememberedEmail
                    ? '१-क्लिक Gmail सक्रिय गर्नुहोस्'
                    : 'Gmail जडान गर्नुहोस्'}
              </button>
            </div>
          )}

          {/* Consumer / Unpaid Bill Search Combobox */}
          <div ref={searchWrapperRef} className="relative">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <label
                htmlFor="payment-consumer-search"
                className="text-base sm:text-lg font-bold text-ink"
              >
                उपभोक्ता / बिल खोज्नुहोस् *
              </label>
              <button
                type="button"
                onClick={() => {
                  setOnlyUnpaidConsumers((v) => !v);
                  setPayHighlightedIndex(0);
                  setPayDropdownOpen(true);
                }}
                className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs sm:text-sm font-bold transition whitespace-nowrap shrink-0 ${
                  onlyUnpaidConsumers
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-line bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {onlyUnpaidConsumers ? 'बाँकी बिल मात्र देखाइएको' : 'बाँकी बिल मात्र छान्नुहोस्'}
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-ink-muted" />
              <input
                ref={searchInputRef}
                id="payment-consumer-search"
                type="text"
                role="combobox"
                aria-expanded={payDropdownOpen}
                aria-controls="payment-consumer-listbox"
                aria-autocomplete="list"
                placeholder="नेपाली नाम, ग्राहक नं. (SK-0001), वा मिटर नं. लेख्नुहोस्..."
                value={paySearchQuery}
                onFocus={() => setPayDropdownOpen(true)}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setPaySearchQuery(nextVal);
                  setPayDropdownOpen(true);
                  setPayHighlightedIndex(0);
                  if (selectedConsumerId) {
                    setSelectedConsumerId('');
                    setSelectedPayBillId('');
                    setTenderedInput('');
                  }
                }}
                onKeyDown={handleSearchKeyDown}
                className="w-full min-h-[56px] rounded-xl border-2 border-ink/70 bg-surface-elevated pl-11 pr-20 py-3 text-base sm:text-lg font-bold text-ink focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
              />
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {(paySearchQuery || selectedConsumerId) && (
                  <button
                    type="button"
                    aria-label="खोजी खाली गर्नुहोस्"
                    onClick={handleClearPaySelection}
                    className="rounded-lg p-2 text-ink-muted hover:bg-surface hover:text-ink"
                  >
                    <X className="h-5 w-5" />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="उपभोक्ता सूची खोल्नुहोस्"
                  onClick={() => setPayDropdownOpen((o) => !o)}
                  className="rounded-lg p-2 text-ink-muted hover:bg-surface hover:text-ink"
                >
                  <ChevronDown className={`h-5 w-5 transition-transform ${payDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </div>

            {payDropdownOpen && (
              <div
                id="payment-consumer-listbox"
                role="listbox"
                className="absolute z-30 mt-1.5 w-full rounded-xl border border-line bg-surface-elevated shadow-xl max-h-72 overflow-y-auto divide-y divide-line"
              >
                {visiblePaySuggestions.length === 0 ? (
                  <div className="p-5 text-center text-sm text-ink-muted">
                    मिलेको उपभोक्ता वा बाँकी बिल फेला परेन।
                  </div>
                ) : (
                  visiblePaySuggestions.map((c, idx) => {
                    const unpaidList = payableBillsByConsumer.get(c.id) ?? [];
                    const latestUnpaid = unpaidList[0] ?? null;
                    const latestEff = latestUnpaid
                      ? computeEffectiveBillTotals(latestUnpaid, adjustments)
                      : null;
                    const isHighlighted = idx === payHighlightedIndex;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="option"
                        aria-selected={c.id === selectedConsumerId}
                        onMouseEnter={() => setPayHighlightedIndex(idx)}
                        onClick={() => handleSelectPayConsumer(c)}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 text-sm transition ${
                          isHighlighted ? 'bg-primary/10' : 'hover:bg-surface'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-ink truncate text-base">
                            <span className="font-mono text-primary mr-2">{c.consumerCode}</span>
                            {c.name}
                          </div>
                          <div className="text-xs sm:text-sm text-ink-muted truncate">
                            {formatWardLabel(c.ward)} · मिटर: <span className="font-mono">{c.meterNumber}</span>
                            {latestUnpaid ? ` · बिल: ${formatBillingMonthLabel(latestUnpaid.billingMonth)}` : ''}
                          </div>
                        </div>
                        <span
                          className={`text-xs sm:text-sm font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
                            latestEff ? 'text-danger' : 'text-positive'
                          }`}
                        >
                          {latestEff ? `बाँकी ${formatRupees(latestEff.effectivePayable)}` : 'सबै चुक्ता'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Selected Consumer with Zero Unpaid Bills */}
          {selectedConsumer && consumerPayableBills.length === 0 && (
            <div className="rounded-xl border border-positive/40 bg-positive/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-base font-bold text-positive">
                  {selectedConsumer.name} ({selectedConsumer.consumerCode}) को हाल कुनै तिर्न बाँकी बिल छैन।
                </p>
                <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
                  अर्को उपभोक्ता छान्नुहोस् वा भर्खरको रसिद प्रिन्ट गर्नुहोस्।
                </p>
              </div>
              {selectedConsumerLatestPaidBill && (
                <button
                  type="button"
                  onClick={() => onOpenReceipt(selectedConsumerLatestPaidBill)}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-positive bg-surface px-4 py-2 text-sm font-bold text-positive hover:bg-positive hover:text-white transition whitespace-nowrap shrink-0"
                >
                  <Printer className="h-4 w-4" />
                  अन्तिम रसिद हेर्नुहोस्
                </button>
              )}
            </div>
          )}

          {/* Switch between multiple payable bills if consumer has >1 unpaid bill */}
          {selectedConsumer && consumerPayableBills.length > 1 && (
            <div className="space-y-1.5">
              <span className="block text-xs sm:text-sm font-bold text-ink-muted">
                उपलब्ध बाँकी बिलहरू ({toNepaliDigits(consumerPayableBills.length)} वटा):
              </span>
              <div className="flex flex-wrap gap-2">
                {consumerPayableBills.map((b) => {
                  const active = selectedPayBill?.billId === b.billId;
                  const eff = computeEffectiveBillTotals(b, adjustments);
                  return (
                    <button
                      key={b.billId}
                      type="button"
                      onClick={() => handleSelectSpecificBill(b)}
                      className={`min-h-[44px] rounded-xl border-2 px-3.5 py-2 text-xs sm:text-sm font-bold transition whitespace-nowrap ${
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-line bg-surface text-ink-muted hover:text-ink'
                      }`}
                    >
                      {formatBillingMonthLabel(b.billingMonth)} · {formatRupees(eff.effectivePayable)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3 Large, Bold Payment Cards: Due/Arrears, Tendered Amount, Remaining/Change */}
          {selectedPayBill && selectedBillEff && (
            <>
              <div className="rounded-xl border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-lg sm:text-xl font-bold text-ink">
                    {selectedConsumer?.name || selectedPayBill.consumerName}
                  </div>
                  <div className="text-xs sm:text-sm text-ink-muted">
                    <span className="font-mono font-bold text-primary">{selectedPayBill.billId}</span> · {formatWardLabel(selectedPayBill.ward)} · {formatBillingMonthLabel(selectedPayBill.billingMonth)} · खपत: <strong className="text-ink tabular-nums">{formatUnits(selectedPayBill.consumedUnits)}</strong>
                  </div>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-ink-muted tabular-nums">
                  चालु: {formatRupees(selectedBillEff.estimatedAmount)} · अघिल्लो बक्यौता:{' '}
                  <strong className={selectedBillEff.arrears > 0 ? 'text-caution' : 'text-ink'}>
                    {formatRupees(selectedBillEff.arrears)}
                  </strong>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                {/* Card 1: Total Payable / Arrears */}
                <div className="rounded-2xl border-2 border-primary bg-primary/5 p-4 flex flex-col justify-between">
                  <span className="text-sm font-bold text-primary">तिर्नुपर्ने जम्मा रकम</span>
                  <div className="mt-1 text-2xl sm:text-3xl font-extrabold text-primary tabular-nums leading-tight">
                    {formatRupees(selectedBillEff.effectivePayable)}
                  </div>
                  <span className="mt-1 text-xs font-semibold text-ink-muted tabular-nums">
                    बक्यौता: {formatRupees(selectedBillEff.arrears)}
                  </span>
                </div>

                {/* Card 2: Tendered Amount Input (Large, Bold, Numpad-Ready, Wheel-Locked) */}
                <div className="rounded-2xl border-2 border-primary/50 bg-surface p-4 flex flex-col justify-between">
                  <label
                    htmlFor="workspace-tendered-input"
                    className="text-sm sm:text-base font-extrabold text-ink"
                  >
                    तिरेको रकम (रु.) *
                  </label>
                  <input
                    ref={tenderInputRef}
                    id="workspace-tendered-input"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="०.००"
                    value={tenderedInput}
                    onChange={(e) => setTenderedInput(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    className="mt-2 w-full min-h-[68px] rounded-xl border-2 border-ink/80 bg-surface-elevated px-4 py-3 text-3xl sm:text-4xl font-extrabold text-ink tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
                  />
                  <span className="mt-1.5 text-xs font-semibold text-ink-muted">
                    अङ्क किप्याडबाट रकम लेख्नुहोस्
                  </span>
                </div>

                {/* Card 3: Change Return / Remaining Amount */}
                <div
                  className={`rounded-2xl border p-4 flex flex-col justify-between ${
                    tenderBreakdown.isSufficient
                      ? 'border-positive/40 bg-positive/10'
                      : 'border-danger/45 bg-danger/10'
                  }`}
                >
                  <span
                    className={`text-sm font-bold ${
                      tenderBreakdown.isSufficient ? 'text-positive' : 'text-danger'
                    }`}
                  >
                    {tenderBreakdown.isSufficient ? 'फिर्ता रकम (Change)' : 'तिर्न बाँकी रकम'}
                  </span>
                  <div
                    className={`mt-1 text-2xl sm:text-3xl font-extrabold tabular-nums leading-tight ${
                      tenderBreakdown.isSufficient ? 'text-positive' : 'text-danger'
                    }`}
                  >
                    {tenderBreakdown.isSufficient
                      ? formatRupees(tenderBreakdown.changeReturnAmount)
                      : formatRupees(tenderBreakdown.remainingDueAmount)}
                  </div>
                  <span className="mt-1 text-xs font-semibold text-ink-muted">
                    {tenderBreakdown.isSufficient
                      ? 'भुक्तानीका लागि पर्याप्त रकम'
                      : 'पूरा बिल रकम आवश्यक छ'}
                  </span>
                </div>
              </div>
            </>
          )}

          {/* Large Touch Payment Method Buttons */}
          <div className="space-y-2.5">
            <span className="block text-sm sm:text-base font-bold text-ink">
              भुक्तानी माध्यम छान्नुहोस् *
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {PAYMENT_METHOD_ITEMS.map((item) => {
                const active = paymentMethod === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPaymentMethod(item.id)}
                    className={`min-h-[56px] inline-flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm sm:text-base font-bold transition whitespace-nowrap ${
                      active
                        ? 'border-primary bg-primary text-primary-ink shadow-xs'
                        : 'border-line bg-surface text-ink-muted hover:text-ink hover:border-ink/35'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Save CTA (Sticky Bottom Bar on Mobile, Normal Full-Width on Desktop) */}
          <div className="sticky bottom-0 z-20 -mx-4 px-4 py-2 bg-surface-elevated/95 backdrop-blur border-t border-line md:static md:mx-0 md:px-0 md:py-0 md:bg-transparent md:border-t-0 md:pt-2 space-y-2">
            {isStaff && !isGmailConnected && (
              <div className="hidden md:flex items-center gap-1.5 text-xs font-bold text-danger">
                <Mail className="h-4 w-4 shrink-0" />
                अगाडि बढ्न पहिले स्वचालित Gmail सेवा सक्रिय गर्नुहोस्।
              </div>
            )}
            <button
              type="submit"
              disabled={isWorkspacePayDisabled}
              title={!isGmailConnected ? 'पहिले स्वचालित Gmail सेवा सक्रिय गर्नुहोस्' : undefined}
              className="w-full min-h-[58px] rounded-xl bg-positive px-6 py-3.5 text-base sm:text-lg font-extrabold text-white shadow-sm hover:opacity-90 transition disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {workspacePayBusy ? 'भुक्तानी सेभ हुँदैछ...' : 'भुक्तानी सेभ गर्नुहोस्'}
            </button>
          </div>
        </form>

        {/* Right Side: Live Receipt Preview (Tablet/Laptop Sticky) */}
        <aside className="md:col-span-5 md:sticky md:top-18 space-y-4">
          {!selectedPayBill && lastPaidReceiptBill ? (
            <div className="rounded-2xl border-2 border-positive/45 bg-surface-elevated p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-ink flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-positive shrink-0" />
                  भर्खरै भुक्तानी भएको रसिद
                </h2>
                <button
                  type="button"
                  aria-label="बन्द गर्नुहोस्"
                  onClick={() => setLastPaidReceiptBill(null)}
                  className="rounded-lg p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <dl className="space-y-2.5 text-sm sm:text-base border-t border-line pt-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">रसिद / बिल नं.:</dt>
                  <dd className="font-mono font-bold text-ink">{lastPaidReceiptBill.billId}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">उपभोक्ता:</dt>
                  <dd className="font-bold text-ink text-right">{lastPaidReceiptBill.consumerName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">माध्यम / मिति:</dt>
                  <dd className="font-bold text-ink">
                    {lastPaidReceiptBill.paymentMethod || 'नगद'} · {formatNepaliDate(lastPaidReceiptBill.paymentDate)}
                  </dd>
                </div>
                <div className="flex justify-between items-baseline border-t border-line pt-3 text-lg sm:text-xl font-extrabold">
                  <dt className="text-ink">भुक्तानी रकम:</dt>
                  <dd className="tabular-nums text-positive">
                    {formatRupees(lastPaidReceiptBill.settledAmount || lastPaidReceiptBill.paidAmount || lastPaidReceiptBill.totalPayable)}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => onOpenReceipt(lastPaidReceiptBill)}
                className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-xl border-2 border-primary bg-secondary px-4 py-2.5 text-sm sm:text-base font-bold text-primary hover:bg-primary hover:text-primary-ink transition"
              >
                <Printer className="h-5 w-5" />
                प्रिन्ट / रसिद हेर्नुहोस्
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-line bg-surface-elevated p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="border-b border-line pb-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-bold text-ink flex items-center gap-2">
                    <ReceiptText className="h-5 w-5 text-primary shrink-0" />
                    लाइभ रसिद प्रिभ्यु
                  </h2>
                  <span className="text-xs sm:text-sm font-bold text-primary">
                    {paymentMethod}
                  </span>
                </div>
                <p className="mt-1 text-xs font-semibold text-ink-muted truncate">
                  {settings.organizationName || WATER_ORG_NAME} · {settings.address || WATER_ORG_ADDRESS}
                </p>
              </div>

              {selectedPayBill && selectedBillEff ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-line bg-surface p-3.5 text-sm space-y-1">
                    <div className="font-bold text-ink text-base">
                      {selectedConsumer?.name || selectedPayBill.consumerName}
                    </div>
                    <div className="text-xs sm:text-sm text-ink-muted">
                      <span className="font-mono font-bold text-primary">{selectedPayBill.billId}</span> · {formatWardLabel(selectedPayBill.ward)} · मिटर: {selectedPayBill.meterNumber}
                    </div>
                    <div className="text-xs text-ink-muted truncate">
                      इमेल: {consumerEmailMap.get(selectedPayBill.consumerId) || 'दर्ता छैन'}
                    </div>
                  </div>

                  <dl className="space-y-2.5 text-sm sm:text-base">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">बिल महिना:</dt>
                      <dd className="font-bold text-ink">{formatBillingMonthLabel(selectedPayBill.billingMonth)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">खपत युनिट:</dt>
                      <dd className="font-bold text-ink tabular-nums">{formatUnits(selectedPayBill.consumedUnits)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">चालु शुल्क:</dt>
                      <dd className="font-bold text-ink tabular-nums">{formatRupees(selectedBillEff.estimatedAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">अघिल्लो बक्यौता:</dt>
                      <dd className="font-bold text-caution tabular-nums">{formatRupees(selectedBillEff.arrears)}</dd>
                    </div>
                    {selectedBillEff.approvedCredit > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-ink-muted">क्रेडिट नोट:</dt>
                        <dd className="font-bold text-positive tabular-nums">−{formatRupees(selectedBillEff.approvedCredit)}</dd>
                      </div>
                    )}
                    {selectedBillEff.approvedDebit > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-ink-muted">डेबिट समायोजन:</dt>
                        <dd className="font-bold text-danger tabular-nums">+{formatRupees(selectedBillEff.approvedDebit)}</dd>
                      </div>
                    )}
                    <div className="flex justify-between items-baseline border-t border-line pt-3 text-lg sm:text-xl font-extrabold">
                      <dt className="text-ink">तिर्नुपर्ने जम्मा:</dt>
                      <dd className="tabular-nums text-primary">{formatRupees(selectedBillEff.effectivePayable)}</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-t border-line pt-2.5">
                      <dt className="text-ink-muted">तिरेको रकम ({paymentMethod}):</dt>
                      <dd className="font-extrabold text-ink tabular-nums">{formatRupees(tenderBreakdown.tenderedAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-2 font-extrabold">
                      <dt className={tenderBreakdown.isSufficient ? 'text-positive' : 'text-danger'}>
                        {tenderBreakdown.isSufficient ? 'फिर्ता रकम:' : 'तिर्न बाँकी रकम:'}
                      </dt>
                      <dd className={`tabular-nums ${tenderBreakdown.isSufficient ? 'text-positive' : 'text-danger'}`}>
                        {tenderBreakdown.isSufficient
                          ? formatRupees(tenderBreakdown.changeReturnAmount)
                          : formatRupees(tenderBreakdown.remainingDueAmount)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 text-xs sm:text-sm">
                      <dt className="text-ink-muted">भुक्तानी मिति:</dt>
                      <dd className="font-semibold text-ink">{formatDualNepaliDate(paymentDate)}</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-line bg-surface p-6 text-center space-y-2">
                  <p className="text-sm sm:text-base font-semibold text-ink-muted">
                    बायाँबाट उपभोक्ता छान्नुहोस् — रसिदको लाइभ विवरण यहाँ देखिनेछ।
                  </p>
                  <p className="text-xs text-ink-muted">
                    भुक्तानी सेभ भएपछि Single Payment Lock लागी उपभोक्ताको इमेलमा रसिद PDF स्वतः जानेछ।
                  </p>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Collapsible Bottom Accordion: Daily Summary, Monthly Summary & Full Bills Table */}
      <section className="rounded-2xl border border-line bg-surface-elevated overflow-hidden">
        <button
          type="button"
          aria-expanded={showSummaryAndTable}
          onClick={() => setShowSummaryAndTable((prev) => !prev)}
          className="w-full min-h-[56px] px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-surface/70 transition"
        >
          <div className="min-w-0">
            <div className="text-base sm:text-lg font-bold text-ink">
              दैनिक/मासिक सारांश तथा सम्पूर्ण बिल तालिका हेर्नुहोस्
            </div>
            <div className="text-xs sm:text-sm text-ink-muted tabular-nums">
              {formatBillingMonthLabel(activeMonth)} · असुली: {formatRupees(monthlySummary.collectedAmount)} · बाँकी बिल: {toNepaliDigits(monthlySummary.unpaidBillsCount)} वटा ({formatRupees(monthlySummary.pendingAmount)})
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-primary whitespace-nowrap shrink-0">
            {showSummaryAndTable ? 'बन्द गर्नुहोस्' : 'खोल्नुहोस्'}
            <ChevronDown className={`h-5 w-5 transition-transform ${showSummaryAndTable ? 'rotate-180' : ''}`} />
          </span>
        </button>

        {showSummaryAndTable && (
          <div className="border-t border-line p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-ink">बिल तथा भुक्तानी व्यवस्थापन</h3>
                <p className="text-xs sm:text-sm text-ink-muted">
                  लक भइसकेका बिल सिधै सम्पादन हुँदैनन्; संशोधनका लागि Credit Note / Debit Adjustment / Reversal प्रयोग गर्नुहोस्।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="bills-daily-date" className="text-sm font-medium text-ink-muted">दैनिक मिति:</label>
                <input
                  id="bills-daily-date"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm text-ink"
                />
                {isSelectedDateManual && (
                  <button
                    type="button"
                    onClick={resetSelectedDateToToday}
                    className="min-h-[44px] rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs sm:text-sm font-bold text-primary hover:bg-primary/15 transition"
                  >
                    आज
                  </button>
                )}
              </div>
            </div>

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

            <div className="rounded-xl border border-line bg-surface-elevated p-4 sm:p-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <CalendarRange className="w-5 h-5 text-primary" />
                  <h4 className="text-base sm:text-lg font-bold text-ink">बिल तथा भुक्तानी मासिक सारांश</h4>
                  <span className="text-xs sm:text-sm text-ink-muted">
                    ({formatBillingMonthLabel(activeMonth)}
                    {wardFilter !== 'all' ? ` • ${formatWardLabel(wardFilter)}` : ' • सबै वडा'})
                  </span>
                </div>
                <span className="text-sm font-semibold text-ink-muted tabular-nums">
                  असुली दर: <strong className="text-primary">{toNepaliDigits(monthlySummary.collectionRatePercent)}%</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
                    <span>मासिक बिल तथा घरधुरी</span>
                    <Droplets className="w-4 h-4 text-accent" />
                  </div>
                  <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
                    {toNepaliDigits(monthlySummary.billedHouseholds)} / {toNepaliDigits(monthlySummary.totalHouseholds)} घर
                  </div>
                  <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
                    खपत: {formatUnits(monthlySummary.consumedUnits)} • भुक्तानी: {toNepaliDigits(monthlySummary.paidBillsCount)} / बाँकी: {toNepaliDigits(monthlySummary.unpaidBillsCount)}
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
                    <span>मासिक जम्मा बिल (कुल असुलनीय)</span>
                    <IndianRupee className="w-4 h-4 text-primary" />
                  </div>
                  <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
                    {formatRupees(monthlySummary.totalCollectibleAmount)}
                  </div>
                  <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
                    चालु शुल्क: {formatRupees(monthlySummary.currentMonthCharge)} • बक्यौता: {formatRupees(monthlySummary.previousArrearsAmount)}
                  </div>
                  {(monthlySummary.totalDiscount > 0 || monthlySummary.approvedCreditNotes > 0 || monthlySummary.approvedDebitAdjustments > 0) && (
                    <div className="mt-1 text-xs text-ink-muted tabular-nums">
                      छुट: −{formatRupees(monthlySummary.totalDiscount)} • समायोजन: −{formatRupees(monthlySummary.approvedCreditNotes)} / +{formatRupees(monthlySummary.approvedDebitAdjustments)}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
                    <span>महिनामा असुली भएको रकम</span>
                    <ShieldCheck className="w-4 h-4 text-positive" />
                  </div>
                  <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-positive tabular-nums">
                    {formatRupees(monthlySummary.collectedAmount)}
                  </div>
                  <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
                    चालु असुली: {formatRupees(monthlySummary.currentMonthCollected)} • बक्यौता: {formatRupees(monthlySummary.collectedArrearsAmount)}
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-surface p-4">
                  <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
                    <span>महिनामा उठ्न बाँकी रकम</span>
                    <Wallet className="w-4 h-4 text-danger" />
                  </div>
                  <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-danger tabular-nums">
                    {formatRupees(monthlySummary.pendingAmount)}
                  </div>
                  <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
                    बाँकी बिल: {toNepaliDigits(monthlySummary.unpaidBillsCount)} वटा • रिडिङ बाँकी: {toNepaliDigits(monthlySummary.remainingHouseholds)} घर
                  </div>
                </div>
              </div>
            </div>

            {/* Table Filters */}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="नाम, बिल नं. वा मिटर नं. खोज्नुहोस्..."
                  className="w-full min-h-[46px] rounded-xl border border-line bg-surface-elevated pl-10 pr-4 py-2 text-sm sm:text-base text-ink focus:border-primary focus:outline-none"
                />
              </div>
              <select
                value={activeMonth}
                onChange={(e) => setActiveMonth(e.target.value)}
                className="min-h-[46px] rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm sm:text-base font-semibold text-ink"
              >
                {bsMonthOptions.map((m) => (
                  <option key={m.code} value={m.code}>{m.label}</option>
                ))}
              </select>
              <select
                value={wardFilter}
                onChange={(e) => setWardFilter(e.target.value as 'all' | Ward)}
                className="min-h-[46px] rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm sm:text-base text-ink"
              >
                <option value="all">सबै वडा (१० र ११)</option>
                <option value="10">वडा नं. १०</option>
                <option value="11">वडा नं. ११</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="min-h-[46px] rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm sm:text-base text-ink"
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
                <table className="w-full text-left text-sm sm:text-base border-collapse">
                  <thead className="bg-surface border-b border-line text-ink-muted">
                    <tr>
                      <th className="py-3.5 px-4 font-semibold">बिल नं. / उपभोक्ता</th>
                      <th className="py-3.5 px-3 font-semibold">वडा</th>
                      <th className="py-3.5 px-3 font-semibold">खपत</th>
                      <th className="py-3.5 px-3 font-semibold text-right">चालु शुल्क</th>
                      <th className="py-3.5 px-3 font-semibold text-right">बक्यौता</th>
                      <th className="py-3.5 px-3 font-semibold text-right">समायोजन</th>
                      <th className="py-3.5 px-3 font-semibold text-right">कुल तिर्नुपर्ने</th>
                      <th className="py-3.5 px-3 font-semibold text-right">बुझाएको</th>
                      <th className="py-3.5 px-3 font-semibold">स्थिति</th>
                      <th className="py-3.5 px-3 font-semibold">इमेल स्थिति</th>
                      <th className="py-3.5 px-4 font-semibold text-right">कार्य</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBills.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-10 text-center text-ink-muted">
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
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-ink flex items-center gap-1.5">
                                {b.consumerName}
                                <Lock className="h-3.5 w-3.5 text-ink-muted" />
                                {b.isSeed && (
                                  <span className="text-xs font-medium text-primary">· नमुना</span>
                                )}
                              </div>
                              <div className="font-mono text-xs text-ink-muted">{b.billId}</div>
                            </td>
                            <td className="py-3.5 px-3 whitespace-nowrap">{formatWardLabel(b.ward)}</td>
                            <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">{formatUnits(b.consumedUnits)}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums">{formatRupees(eff.estimatedAmount)}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums text-caution">{formatRupees(eff.arrears)}</td>
                            <td className="py-3.5 px-3 text-right tabular-nums">
                              {adjNet === 0 ? '—' : adjNet > 0 ? `+${formatRupees(adjNet)}` : `−${formatRupees(Math.abs(adjNet))}`}
                            </td>
                            <td className="py-3.5 px-3 text-right tabular-nums font-extrabold text-primary">
                              {formatRupees(eff.effectivePayable)}
                            </td>
                            <td className="py-3.5 px-3 text-right tabular-nums text-positive font-bold">
                              {formatRupees(eff.paidAmount)}
                              {(b.settledByBillId || settledParent) && (
                                <div className="text-xs text-primary font-normal">
                                  FIFO मिलान: {b.settledByBillId || settledParent?.billId}
                                </div>
                              )}
                              {b.paymentDate && (
                                <div className="text-xs text-ink-muted font-normal">{formatNepaliDate(b.paymentDate)}</div>
                              )}
                            </td>
                            <td className="py-3.5 px-3">
                              <span
                                className={`text-xs sm:text-sm font-bold whitespace-nowrap ${
                                  isSettledOrPaid
                                    ? 'text-positive'
                                    : b.status === 'रद्द'
                                    ? 'text-danger'
                                    : 'text-caution'
                                }`}
                              >
                                {settledParent && b.status === 'बाँकी' ? 'FIFO मिलान' : b.status}
                              </span>
                            </td>
                            <td className="py-3.5 px-3">
                              {b.isVoided || b.status === 'रद्द' ? (
                                <span className="text-xs text-ink-muted">—</span>
                              ) : (
                                <div className="space-y-1 text-xs">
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
                            <td className="py-3.5 px-4">
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => onOpenReceipt(b)}
                                  title="रसिद/बिल हेर्नुहोस् र प्रिन्ट"
                                  className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink hover:bg-secondary"
                                >
                                  <Printer className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={pdfBusyKey === `${b.billId}_BILL`}
                                  onClick={() => handleDownloadPdf(b, 'BILL', settledParent)}
                                  title="भुक्तानी हुनुअगाडिको बिल PDF डाउनलोड"
                                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-secondary disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  <FileDown className="h-3.5 w-3.5 text-primary" />
                                  बिल PDF
                                </button>
                                {isSettledOrPaid && (
                                  <button
                                    type="button"
                                    disabled={pdfBusyKey === `${b.billId}_RECEIPT`}
                                    onClick={() => handleDownloadPdf(b, 'RECEIPT', settledParent)}
                                    title="भुक्तानी भइसकेपछिको रसिद PDF डाउनलोड"
                                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-positive/40 bg-positive/10 px-2.5 py-1.5 text-xs font-bold text-positive hover:bg-positive/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                                  >
                                    <Download className="h-3.5 w-3.5" />
                                    रसिद PDF
                                  </button>
                                )}
                                {canSendBillEmail && (
                                  <button
                                    type="button"
                                    disabled={emailBusyKey === `${b.billId}_BILL`}
                                    onClick={() => setConfirmEmailTask({ bill: b, kind: 'BILL', settledParent })}
                                    title="बिल PDF इमेल पठाउनुहोस् (दोहोरिएर जाँदैन)"
                                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-secondary px-2.5 py-1.5 text-xs font-bold text-primary hover:bg-primary/15 disabled:opacity-50 whitespace-nowrap shrink-0"
                                  >
                                    <Mail className="h-3.5 w-3.5" />
                                    {b.billEmailStatus === 'FAILED' ? 'पुनः बिल इमेल' : 'बिल इमेल'}
                                  </button>
                                )}
                                {canSendReceiptEmail && (
                                  <button
                                    type="button"
                                    disabled={emailBusyKey === `${b.billId}_RECEIPT`}
                                    onClick={() => setConfirmEmailTask({ bill: b, kind: 'RECEIPT', settledParent })}
                                    title="रसिद PDF इमेल पठाउनुहोस् (दोहोरिएर जाँदैन)"
                                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-xs font-bold text-accent hover:bg-accent/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                    {b.receiptEmailStatus === 'FAILED' ? 'पुनः रसिद इमेल' : 'रसिद इमेल'}
                                  </button>
                                )}
                                {canPay && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={!isGmailConnected || quickPayBusyId === b.billId}
                                      onClick={() => handleQuickPayBill(b)}
                                      title={
                                        isGmailConnected
                                          ? 'तत्काल नगद भुक्तानी'
                                          : 'भुक्तानीका लागि पहिले स्वचालित Gmail सेवा सक्रिय गर्नुहोस्'
                                      }
                                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-positive px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      नगद
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!isGmailConnected}
                                      onClick={() => handleOpenPaymentModal(b)}
                                      title={
                                        isGmailConnected
                                          ? 'भुक्तानी माध्यम छानेर दर्ता'
                                          : 'भुक्तानीका लागि पहिले स्वचालित Gmail सेवा सक्रिय गर्नुहोस्'
                                      }
                                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-ink hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                                    >
                                      <Wallet className="h-3.5 w-3.5" />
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
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-caution hover:bg-secondary"
                                  >
                                    <FilePlus2 className="h-4 w-4" />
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
          </div>
        )}
      </section>

      {/* Payment Modal (from table action) */}
      {payingBill && (
        <PaymentModal
          bill={payingBill}
          onClose={() => setPayingBill(null)}
          onPaid={(updated) => {
            setPayingBill(null);
            setLastPaidReceiptBill(updated);
            onOpenReceipt(updated);
          }}
        />
      )}

      {/* Adjustment Request Modal (Maker-Checker workflow) */}
      {adjustingBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6">
          <div className="w-full max-w-[96vw] lg:max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-line bg-surface-elevated shadow-xl">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 sm:px-7 py-4">
              <h3 className="text-base sm:text-xl font-bold text-ink">बिल समायोजन / Credit Note अनुरोध</h3>
              <button
                type="button"
                onClick={() => setAdjustingBill(null)}
                aria-label="बन्द गर्नुहोस्"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg p-1.5 text-ink-muted hover:bg-secondary hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitAdjustment} className="p-5 sm:p-7 space-y-4 text-sm sm:text-base">
              <p className="text-ink-muted leading-relaxed">
                बिल <strong className="font-mono text-ink">{adjustingBill.billId}</strong> ({adjustingBill.consumerName}) को लागि Maker-Checker प्रक्रियाबाट अनुरोध पठाउनुहोस्।
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-ink mb-1.5">समायोजन प्रकार *</label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as AdjustmentType)}
                    className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-sm sm:text-base text-ink"
                  >
                    <option value="CREDIT_NOTE">क्रेडिट नोट (रकम घटाउने)</option>
                    <option value="DEBIT_ADJUSTMENT">डेबिट समायोजन (रकम थप्ने)</option>
                    <option value="REVERSAL">बिल रिभर्सल (रद्द)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-ink mb-1.5">रकम (रु.) *</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    inputMode="decimal"
                    required
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    className="w-full min-h-[46px] rounded-xl border border-line bg-surface px-3.5 py-2 text-base font-bold text-ink tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-ink mb-1.5">कारण / कैफियत *</label>
                <textarea
                  required
                  rows={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="समायोजनको स्पष्ट कारण लेख्नुहोस्..."
                  className="w-full rounded-xl border border-line bg-surface p-3.5 text-sm sm:text-base text-ink"
                />
              </div>
              <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-line">
                <button
                  type="button"
                  onClick={() => setAdjustingBill(null)}
                  className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 text-sm sm:text-base font-semibold text-ink hover:bg-secondary"
                >
                  रद्द
                </button>
                <button
                  type="submit"
                  disabled={adjBusy}
                  className="min-h-[48px] rounded-xl bg-primary px-6 py-2.5 text-sm sm:text-base font-extrabold text-primary-ink disabled:opacity-50"
                >
                  {adjBusy ? 'पठाइँदैछ...' : 'एडमिन स्वीकृतिका लागि पठाउनुहोस्'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Focus Workspace Payment Confirmation Modal (Full-Screen) */}
      {confirmWorkspacePayOpen && selectedPayBill && selectedBillEff && (
        <ConfirmActionModal
          open
          fullScreen
          title="बिल भुक्तानी कन्फर्मेसन"
          instruction="भुक्तानी पक्का गर्नुअघि कृपया उपभोक्ता, बिल नं., माध्यम र रकम यकिन गर्नुहोस्।"
          rows={[
            { label: 'उपभोक्ता', value: selectedPayBill.consumerName },
            { label: 'बिल नं.', value: selectedPayBill.billId, emphasis: 'mono' },
            {
              label: 'इमेल प्रापक',
              value: consumerEmailMap.get(selectedPayBill.consumerId) || 'दर्ता छैन',
            },
            {
              label: 'वडा / महिना',
              value: `${formatWardLabel(selectedPayBill.ward)} · ${formatBillingMonthLabel(selectedPayBill.billingMonth)}`,
            },
            { label: 'भुक्तानी मिति / माध्यम', value: `${formatDualNepaliDate(paymentDate)} · ${paymentMethod}` },
            { label: 'चालु शुल्क / बक्यौता', value: `${formatRupees(selectedBillEff.estimatedAmount)} + ${formatRupees(selectedBillEff.arrears)}` },
            { label: 'तिरेको रकम', value: formatRupees(tenderBreakdown.tenderedAmount) },
            ...(tenderBreakdown.changeReturnAmount > 0
              ? [
                  {
                    label: 'फिर्ता रकम (Change)',
                    value: formatRupees(tenderBreakdown.changeReturnAmount),
                    emphasis: 'positive' as const,
                  },
                ]
              : []),
          ]}
          totalLabel="भुक्तानी हुने रकम"
          totalValue={formatRupees(selectedBillEff.effectivePayable)}
          confirmLabel="हो, भुक्तानी पक्का गर्नुहोस्"
          cancelLabel="सच्याउनुहोस् / फर्कनुहोस्"
          busy={workspacePayBusy}
          tone="positive"
          onConfirm={handleConfirmWorkspacePay}
          onCancel={() => setConfirmWorkspacePayOpen(false)}
        />
      )}

      {/* Quick Cash Payment Confirmation Modal (Full-Screen, from table action) */}
      {confirmQuickPayBill && (() => {
        const eff = computeEffectiveBillTotals(confirmQuickPayBill, adjustments);
        const recipientEmail = consumerEmailMap.get(confirmQuickPayBill.consumerId) || 'दर्ता छैन';
        return (
          <ConfirmActionModal
            open
            fullScreen
            title="नगद भुक्तानी कन्फर्मेसन"
            instruction="कृपया उपभोक्ता, बिल नम्बर र रकम यकिन गरी कन्फर्म गर्नुहोस्।"
            rows={[
              { label: 'उपभोक्ता', value: confirmQuickPayBill.consumerName },
              { label: 'बिल नं.', value: confirmQuickPayBill.billId, emphasis: 'mono' },
              { label: 'इमेल प्रापक', value: recipientEmail },
              {
                label: 'वडा / महिना',
                value: `${formatWardLabel(confirmQuickPayBill.ward)} · ${formatBillingMonthLabel(confirmQuickPayBill.billingMonth)}`,
              },
              { label: 'भुक्तानी मिति / माध्यम', value: `${formatDualNepaliDate(todayIsoDate)} · नगद` },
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
