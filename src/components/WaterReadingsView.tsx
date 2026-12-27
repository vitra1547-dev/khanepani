import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Droplets,
  Lock,
  Printer,
  Search,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import type { BillRecord, ConsumerRecord, MeterCondition, Ward } from '../types/water';
import { isPeriodLocked } from '../utils/accounting';
import {
  ALREADY_GENERATED_MESSAGE,
  BS_MONTH_OPTIONS,
  METER_CONDITION_OPTIONS,
  WATER_MINIMUM_AMOUNT,
  WATER_MINIMUM_UNITS,
  WATER_RATE_PER_UNIT,
  buildDeterministicBillId,
  calculateWaterBill,
  computeEffectiveBillTotals,
  computeReadingMonthStats,
  computeWardPendingSummary,
  formatBillingMonthLabel,
  formatNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  getPreviousWaterReading,
  getPriorArrearsForConsumer,
  getTodayIsoDate,
  searchConsumersForReading,
  toNepaliDigits,
  validateMeterReading,
} from '../utils/waterBilling';
import { ConfirmActionModal } from './ConfirmActionModal';
import { GmailConnectionBar } from './GmailConnectionBar';
import { useWater } from './WaterContext';

interface WaterReadingsViewProps {
  onOpenReceipt: (bill: BillRecord) => void;
}

const CONDITION_ICONS: Record<MeterCondition, React.ReactNode> = {
  'सामान्य': <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
  'घर बन्द/ताला लागेको': <Lock className="h-3.5 w-3.5 shrink-0" />,
  'कुकुर छोडिएको': <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
  'मिटर बिग्रिएको': <Wrench className="h-3.5 w-3.5 shrink-0" />,
};

export const WaterReadingsView: React.FC<WaterReadingsViewProps> = ({ onOpenReceipt }) => {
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
    submitReadingAndGenerateBill,
    notify,
  } = useWater();

  // Default strictly to today's date automatically
  const [readingDate, setReadingDate] = useState<string>(getTodayIsoDate());
  const [wardFilter, setWardFilter] = useState<'all' | Ward>('all');
  const [onlyPending, setOnlyPending] = useState<boolean>(false);

  // Consumer autocomplete / search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [selectedConsumerId, setSelectedConsumerId] = useState<string>('');

  // Meter reading, condition & remarks state
  const [currentReadingInput, setCurrentReadingInput] = useState<string>('');
  const [autoFilledFromCondition, setAutoFilledFromCondition] = useState<boolean>(false);
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [meterCondition, setMeterCondition] = useState<MeterCondition>('सामान्य');
  const [remarksInput, setRemarksInput] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmBillOpen, setConfirmBillOpen] = useState(false);
  const [alreadyGeneratedBill, setAlreadyGeneratedBill] = useState<BillRecord | null>(null);
  const [alreadyGeneratedMessage, setAlreadyGeneratedMessage] = useState<string | null>(null);
  const [lastCreatedBill, setLastCreatedBill] = useState<BillRecord | null>(null);

  const searchWrapperRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const currentInputRef = useRef<HTMLInputElement | null>(null);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onPointerDown = (ev: MouseEvent) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const wardPending = useMemo(
    () => computeWardPendingSummary(consumers, readings, bills, activeMonth),
    [consumers, readings, bills, activeMonth],
  );

  const selectedConsumer = useMemo(
    () => consumers.find((c) => c.id === selectedConsumerId && !c.isVoided) ?? null,
    [consumers, selectedConsumerId],
  );

  const effectiveSearchTerm = useMemo(() => {
    if (selectedConsumer) {
      const formattedSelected = `${selectedConsumer.consumerCode} — ${selectedConsumer.name} (${selectedConsumer.meterNumber})`;
      if (searchQuery === formattedSelected) return '';
    }
    return searchQuery;
  }, [searchQuery, selectedConsumer]);

  const matchingConsumers = useMemo(
    () =>
      searchConsumersForReading(consumers, effectiveSearchTerm, wardFilter, {
        onlyPending,
        billedConsumerIds: wardPending.billedConsumerIds,
      }),
    [consumers, effectiveSearchTerm, wardFilter, onlyPending, wardPending.billedConsumerIds],
  );

  const visibleSuggestions = useMemo(() => matchingConsumers.slice(0, 40), [matchingConsumers]);

  const monthLocked = isPeriodLocked(activeMonth, settings.lockedMonths);

  // Check deterministic Bill ID preemptively
  const existingBillForSelection = useMemo(() => {
    if (!selectedConsumer) return null;
    const detId = buildDeterministicBillId(selectedConsumer.id, activeMonth);
    return bills.find((b) => b.billId === detId) ?? null;
  }, [selectedConsumer, activeMonth, bills]);

  const displayedLockedBill = alreadyGeneratedBill ?? existingBillForSelection;

  const previousReading = useMemo(
    () =>
      selectedConsumer
        ? getPreviousWaterReading(readings, selectedConsumer.id, selectedConsumer.initialReading ?? 0)
        : 0,
    [readings, selectedConsumer],
  );

  const priorArrears = useMemo(
    () =>
      selectedConsumer
        ? getPriorArrearsForConsumer(bills, adjustments, selectedConsumer.id, activeMonth)
        : { arrearsAmount: 0, arrearsUnits: 0, unpaidBills: [] },
    [bills, adjustments, selectedConsumer, activeMonth],
  );

  const numericCurrent = currentReadingInput.trim() === '' ? NaN : Number(currentReadingInput);
  const readingError = useMemo(() => {
    if (!selectedConsumer || currentReadingInput.trim() === '') return null;
    return validateMeterReading(previousReading, numericCurrent);
  }, [selectedConsumer, currentReadingInput, previousReading, numericCurrent]);

  const previewCalc = useMemo(() => {
    if (!selectedConsumer || readingError || Number.isNaN(numericCurrent)) return null;
    const consumed = Math.round((numericCurrent - previousReading) * 100) / 100;
    return calculateWaterBill(consumed);
  }, [selectedConsumer, readingError, numericCurrent, previousReading]);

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

  const handleSelectConsumer = (c: ConsumerRecord) => {
    setSelectedConsumerId(c.id);
    setSearchQuery(`${c.consumerCode} — ${c.name} (${c.meterNumber})`);
    setDropdownOpen(false);
    setHighlightedIndex(0);
    setAlreadyGeneratedBill(null);
    setAlreadyGeneratedMessage(null);
    setLastCreatedBill(null);
    setCurrentReadingInput('');
    setAutoFilledFromCondition(false);
    setDiscountInput('0');
    setMeterCondition('सामान्य');
    setRemarksInput('');
    window.setTimeout(() => currentInputRef.current?.focus(), 0);
  };

  const handleClearSelection = () => {
    setSelectedConsumerId('');
    setSearchQuery('');
    setHighlightedIndex(0);
    setDropdownOpen(true);
    setAlreadyGeneratedBill(null);
    setAlreadyGeneratedMessage(null);
    setLastCreatedBill(null);
    setCurrentReadingInput('');
    setAutoFilledFromCondition(false);
    setDiscountInput('0');
    setMeterCondition('सामान्य');
    setRemarksInput('');
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  };

  const handleWardSelect = (nextWard: 'all' | Ward) => {
    setWardFilter(nextWard);
    setHighlightedIndex(0);
    if (selectedConsumer && nextWard !== 'all' && selectedConsumer.ward !== nextWard) {
      setSelectedConsumerId('');
      setSearchQuery('');
      setAlreadyGeneratedBill(null);
      setAlreadyGeneratedMessage(null);
      setCurrentReadingInput('');
      setAutoFilledFromCondition(false);
    }
  };

  const handleMonthChange = (month: string) => {
    setActiveMonth(month);
    setAlreadyGeneratedBill(null);
    setAlreadyGeneratedMessage(null);
  };

  const handleMeterConditionTap = (nextCondition: MeterCondition) => {
    setMeterCondition(nextCondition);
    if (!selectedConsumer || displayedLockedBill) return;

    if (nextCondition !== 'सामान्य') {
      if (currentReadingInput.trim() === '') {
        setCurrentReadingInput(String(previousReading));
        setAutoFilledFromCondition(true);
      }
    } else if (autoFilledFromCondition) {
      setCurrentReadingInput('');
      setAutoFilledFromCondition(false);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      setDropdownOpen(true);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.min(visibleSuggestions.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && dropdownOpen && visibleSuggestions.length > 0) {
      e.preventDefault();
      const target = visibleSuggestions[highlightedIndex] ?? visibleSuggestions[0];
      if (target) handleSelectConsumer(target);
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConsumer) {
      notify('error', 'कृपया उपभोक्ताको नाम, ग्राहक नं. वा मिटर नं. बाट चयन गर्नुहोस्।');
      return;
    }
    if (displayedLockedBill) {
      setAlreadyGeneratedMessage(ALREADY_GENERATED_MESSAGE);
      return;
    }
    if (monthLocked) {
      notify('error', 'चयन गरिएको महिना लेखा अवधि लक भइसकेको छ।');
      return;
    }
    const err = validateMeterReading(previousReading, numericCurrent);
    if (err) {
      notify('error', err);
      return;
    }
    if (!isStaff) {
      notify('error', 'तपाईंलाई बिल जारी गर्ने अनुमति छैन।');
      return;
    }

    setConfirmBillOpen(true);
  };

  const handleConfirmGenerateBill = async () => {
    if (!selectedConsumer || displayedLockedBill || monthLocked || !isStaff) {
      setConfirmBillOpen(false);
      return;
    }
    const err = validateMeterReading(previousReading, numericCurrent);
    if (err) {
      setConfirmBillOpen(false);
      notify('error', err);
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitReadingAndGenerateBill({
        consumer: selectedConsumer,
        billingMonth: activeMonth,
        readingDate,
        previousReading,
        currentReading: numericCurrent,
        discount: Math.max(0, Number(discountInput) || 0),
        meterCondition,
        remarks: remarksInput.trim() || undefined,
      });

      setConfirmBillOpen(false);
      if (result.status === 'ALREADY_GENERATED') {
        setAlreadyGeneratedBill(result.bill);
        setAlreadyGeneratedMessage(result.message);
      } else {
        setSelectedConsumerId('');
        setSearchQuery('');
        setDropdownOpen(false);
        setHighlightedIndex(0);
        setCurrentReadingInput('');
        setAutoFilledFromCondition(false);
        setDiscountInput('0');
        setMeterCondition('सामान्य');
        setRemarksInput('');
        setAlreadyGeneratedBill(null);
        setAlreadyGeneratedMessage(null);
        setLastCreatedBill(result.bill);
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'बिल जारी गर्न असफल भयो।');
    } finally {
      setSubmitting(false);
    }
  };

  const effectiveLockedTotals = displayedLockedBill
    ? computeEffectiveBillTotals(displayedLockedBill, adjustments)
    : null;

  const isGenerateDisabled =
    !isStaff ||
    monthLocked ||
    submitting ||
    !selectedConsumer ||
    Boolean(displayedLockedBill) ||
    currentReadingInput.trim() === '' ||
    Boolean(readingError);

  return (
    <div className="space-y-6">
      <GmailConnectionBar compact />

      {/* Separated Monthly Stats Summary + Ward Pending Selector */}
      <div className="rounded-xl border border-line bg-surface-elevated p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">मिटर रिडिङ तथा मासिक सारांश</h2>
            <p className="text-xs text-ink-muted">
              एकल दर नियम: ०–{toNepaliDigits(WATER_MINIMUM_UNITS)} युनिट = {formatRupees(WATER_MINIMUM_AMOUNT)} (अनिवार्य न्यूनतम), माथि प्रत्येक युनिट {formatRupees(WATER_RATE_PER_UNIT)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Ward Filter Segmented Control with Live Remaining Counts */}
            <div
              role="group"
              aria-label="वडा छनोट र बाँकी सङ्ख्या"
              className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-surface p-1 text-xs"
            >
              <button
                type="button"
                onClick={() => handleWardSelect('all')}
                className={`rounded-md px-3 py-1.5 font-semibold whitespace-nowrap shrink-0 transition ${
                  wardFilter === 'all'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                सबै वडा · बाँकी {toNepaliDigits(wardPending.all.remaining)}
              </button>
              <button
                type="button"
                onClick={() => handleWardSelect('10')}
                className={`rounded-md px-3 py-1.5 font-semibold whitespace-nowrap shrink-0 transition ${
                  wardFilter === '10'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                वडा १० · बाँकी {toNepaliDigits(wardPending.ward10.remaining)}
              </button>
              <button
                type="button"
                onClick={() => handleWardSelect('11')}
                className={`rounded-md px-3 py-1.5 font-semibold whitespace-nowrap shrink-0 transition ${
                  wardFilter === '11'
                    ? 'bg-primary text-primary-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                वडा ११ · बाँकी {toNepaliDigits(wardPending.ward11.remaining)}
              </button>
            </div>

            <select
              aria-label="बिल महिना छान्नुहोस्"
              value={activeMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink"
            >
              {BS_MONTH_OPTIONS.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">कुल घरधुरी</div>
            <div className="mt-1 text-lg font-bold text-ink tabular-nums">
              {toNepaliDigits(monthStats.totalHouseholds)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">रिडिङ/बिल भएका र बाँकी</div>
            <div className="mt-1 text-lg font-bold text-ink tabular-nums">
              {toNepaliDigits(monthStats.readOrBilledHouseholds)} /{' '}
              <span className="text-caution">{toNepaliDigits(monthStats.remainingHouseholds)}</span>
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">कुल मासिक खपत</div>
            <div className="mt-1 text-lg font-bold text-accent tabular-nums">
              {formatUnits(monthStats.totalConsumedUnits)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">यो महिनाको शुल्क</div>
            <div className="mt-1 text-lg font-bold text-ink tabular-nums">
              {formatRupees(monthStats.currentMonthCharge)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">अघिल्लो महिनाको बाँकी</div>
            <div className="mt-1 text-base font-bold text-caution tabular-nums">
              {formatRupees(monthStats.previousArrearsAmount)}
            </div>
            <div className="text-[11px] text-ink-muted tabular-nums">
              {formatUnits(monthStats.previousArrearsUnits)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">स्वीकृत समायोजन (Credit/Debit)</div>
            <div className="mt-1 text-sm font-bold text-ink tabular-nums">
              −{formatRupees(monthStats.approvedCreditNotes)} / +{formatRupees(monthStats.approvedDebitAdjustments)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">कुल असुल गर्नुपर्ने रकम</div>
            <div className="mt-1 text-lg font-bold text-primary tabular-nums">
              {formatRupees(monthStats.totalCollectibleAmount)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3">
            <div className="text-ink-muted">भुक्तानी भइसकेको रकम</div>
            <div className="mt-1 text-lg font-bold text-positive tabular-nums">
              {formatRupees(monthStats.collectedAmount)}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface p-3 col-span-2 sm:col-span-1">
            <div className="text-ink-muted">तिर्न बाँकी रकम</div>
            <div className="mt-1 text-lg font-bold text-danger tabular-nums">
              {formatRupees(monthStats.pendingAmount)}
            </div>
          </div>
        </div>
      </div>

      {/* Period Lock Warning */}
      {monthLocked && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm font-medium text-danger">
          <Lock className="h-5 w-5 shrink-0" />
          महिना {formatBillingMonthLabel(activeMonth)} लेखा अवधि लक (Period Lock) भइसकेको छ। नयाँ रिडिङ वा बिल प्रविष्ट गर्न मिल्दैन।
        </div>
      )}

      {/* Main Entry Form + Live Breakdown / Read-Only Original Bill Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-2 rounded-2xl border border-line bg-surface-elevated p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-bold text-ink flex items-center gap-2">
              <Droplets className="h-5 w-5 text-primary" />
              मिटर रिडिङ
            </h3>
            <div className="flex items-center gap-2">
              <label htmlFor="reading-date" className="text-xs font-medium text-ink-muted">
                मिति:
              </label>
              <input
                id="reading-date"
                type="date"
                value={readingDate}
                onChange={(e) => setReadingDate(e.target.value)}
                required
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {/* ALREADY_GENERATED Warning Banner */}
          {displayedLockedBill && (
            <div className="rounded-xl border-2 border-caution/50 bg-caution/10 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-caution shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-ink">
                      {alreadyGeneratedMessage || ALREADY_GENERATED_MESSAGE}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      बिल नं.: <span className="font-mono font-semibold text-ink">{displayedLockedBill.billId}</span> • एकै महिनाको दोस्रो बिल बनाउन मिल्दैन।
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-secondary whitespace-nowrap shrink-0"
                  >
                    अर्को उपभोक्ता रिडिङ
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenReceipt(displayedLockedBill)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 whitespace-nowrap shrink-0"
                  >
                    <Printer className="h-4 w-4" />
                    रसिद हेर्नुहोस् / प्रिन्ट
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Smart Consumer Search Combobox + Auto-filled Previous Unit */}
          <div className="space-y-4">
            <div ref={searchWrapperRef} className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="reading-consumer-search"
                  className="text-sm font-bold text-ink"
                >
                  स्वतः उपभोक्ता खोजी *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setOnlyPending((v) => !v);
                    setHighlightedIndex(0);
                    setDropdownOpen(true);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                    onlyPending
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-line bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  {onlyPending ? 'बाँकी मात्र देखाइएको छ' : 'बाँकी मात्र छान्नुहोस्'}
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
                <input
                  ref={searchInputRef}
                  id="reading-consumer-search"
                  type="text"
                  role="combobox"
                  aria-expanded={dropdownOpen}
                  aria-controls="reading-consumer-listbox"
                  aria-autocomplete="list"
                  placeholder="नेपाली नाम, ग्राहक नं. (SK-0001), वा मिटर नं. (M-2001) टाइप गर्नुहोस्..."
                  value={searchQuery}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setSearchQuery(nextVal);
                    setDropdownOpen(true);
                    setHighlightedIndex(0);
                    if (selectedConsumerId) {
                      setSelectedConsumerId('');
                      setAlreadyGeneratedBill(null);
                      setAlreadyGeneratedMessage(null);
                      setCurrentReadingInput('');
                      setAutoFilledFromCondition(false);
                    }
                  }}
                  onKeyDown={handleSearchKeyDown}
                  className="w-full rounded-xl border-2 border-ink/70 bg-surface-elevated pl-10 pr-16 py-3.5 text-sm sm:text-base font-bold text-ink focus:border-primary focus:ring-2 focus:ring-primary/25 focus:outline-none"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {(searchQuery || selectedConsumerId) && (
                    <button
                      type="button"
                      aria-label="खोजी खाली गर्नुहोस्"
                      onClick={handleClearSelection}
                      className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="उपभोक्ता सूची खोल्नुहोस्"
                    onClick={() => setDropdownOpen((o) => !o)}
                    className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {dropdownOpen && (
                <div
                  id="reading-consumer-listbox"
                  role="listbox"
                  className="absolute z-30 mt-1.5 w-full rounded-xl border border-line bg-surface-elevated shadow-xl max-h-72 overflow-y-auto divide-y divide-line"
                >
                  {visibleSuggestions.length === 0 ? (
                    <div className="p-4 text-center text-xs text-ink-muted">
                      मिलेको उपभोक्ता फेला परेन।
                    </div>
                  ) : (
                    <>
                      {visibleSuggestions.map((c, idx) => {
                        const isBilled = wardPending.billedConsumerIds.has(c.id);
                        const prevVal = getPreviousWaterReading(readings, c.id, c.initialReading ?? 0);
                        const isHighlighted = idx === highlightedIndex;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            role="option"
                            aria-selected={c.id === selectedConsumerId}
                            onMouseEnter={() => setHighlightedIndex(idx)}
                            onClick={() => handleSelectConsumer(c)}
                            className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition ${
                              isHighlighted ? 'bg-primary/10' : 'hover:bg-surface'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-ink truncate">
                                <span className="font-mono text-primary mr-1.5">{c.consumerCode}</span>
                                {c.name}
                              </div>
                              <div className="text-[11px] text-ink-muted truncate">
                                {formatWardLabel(c.ward)} · मिटर: <span className="font-mono">{c.meterNumber}</span> · अघिल्लो: <span className="tabular-nums font-semibold text-ink">{toNepaliDigits(prevVal)} युनिट</span>
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${
                                isBilled ? 'text-positive' : 'text-caution'
                              }`}
                            >
                              {isBilled ? 'बिल सम्पन्न' : 'रिडिङ बाँकी'}
                            </span>
                          </button>
                        );
                      })}
                      {matchingConsumers.length > visibleSuggestions.length && (
                        <div className="px-3.5 py-2 text-[11px] text-ink-muted bg-surface text-center">
                          कुल {toNepaliDigits(matchingConsumers.length)} मध्ये पहिलो {toNepaliDigits(visibleSuggestions.length)} देखाइयो — नाम, कोड वा मिटर नं. टाइप गरी छिटो खोज्नुहोस्।
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {selectedConsumer && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-line bg-surface p-3.5 text-xs">
                <div>
                  <span className="text-ink-muted block">अघिल्लो मिटर अङ्क (स्वतः भरिएको)</span>
                  <span className="text-lg font-bold text-ink tabular-nums">
                    {toNepaliDigits(previousReading)} युनिट
                  </span>
                </div>
                <div>
                  <span className="text-ink-muted block">वडा / मिटर नं.</span>
                  <span className="text-sm font-semibold text-ink">
                    {formatWardLabel(selectedConsumer.ward)} · {selectedConsumer.meterNumber}
                  </span>
                </div>
                <div>
                  <span className="text-ink-muted block">अघिल्लो महिनाको बाँकी बक्यौता</span>
                  <span className={`text-sm font-bold tabular-nums ${priorArrears.arrearsAmount > 0 ? 'text-danger' : 'text-positive'}`}>
                    {formatRupees(priorArrears.arrearsAmount)} ({formatUnits(priorArrears.arrearsUnits)})
                  </span>
                </div>
              </div>
            )}

            {/* Side-by-side Previous Reading (auto-filled) & Current Meter Reading Input */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="reading-previous-autofill"
                  className="block text-sm font-bold text-ink mb-2"
                >
                  अघिल्लो युनिट (स्वतः)
                </label>
                <input
                  id="reading-previous-autofill"
                  type="text"
                  readOnly
                  value={selectedConsumer ? `${toNepaliDigits(previousReading)} युनिट` : '—'}
                  className="w-full rounded-xl border border-line bg-surface px-4 py-3.5 text-lg font-bold text-ink-muted tabular-nums cursor-default focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="reading-current-input"
                  className="block text-sm font-bold text-ink mb-2"
                >
                  हालको मिटर अङ्क (युनिट) *
                </label>
                <input
                  ref={currentInputRef}
                  id="reading-current-input"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  placeholder={selectedConsumer ? 'हालको मिटर अङ्क (युनिट) लेख्नुहोस्' : 'पहिले उपभोक्ता छान्नुहोस्'}
                  value={currentReadingInput}
                  onChange={(e) => {
                    setCurrentReadingInput(e.target.value);
                    setAutoFilledFromCondition(false);
                  }}
                  required
                  className={`w-full rounded-xl border-2 px-4 py-3.5 text-lg font-bold text-ink tabular-nums bg-surface-elevated focus:outline-none focus:ring-2 ${
                    readingError
                      ? 'border-danger focus:ring-danger/25'
                      : 'border-ink/70 focus:border-primary focus:ring-primary/25'
                  }`}
                />
                {readingError && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-danger">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    {readingError}
                  </p>
                )}
              </div>
            </div>

            {/* 1-Tap Meter Condition Selector */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-ink">
                मिटर अवस्था (१-ट्यापमा छान्नुहोस्)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {METER_CONDITION_OPTIONS.map((cond) => {
                  const active = meterCondition === cond;
                  const activeClass =
                    cond === 'सामान्य'
                      ? 'border-positive bg-positive/10 text-positive'
                      : cond === 'मिटर बिग्रिएको'
                        ? 'border-danger bg-danger/10 text-danger'
                        : 'border-caution bg-caution/15 text-ink';
                  return (
                    <button
                      key={cond}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleMeterConditionTap(cond)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold whitespace-nowrap transition ${
                        active
                          ? `${activeClass} ring-1 ring-current`
                          : 'border-line bg-surface text-ink-muted hover:text-ink hover:border-ink/35'
                      }`}
                    >
                      {CONDITION_ICONS[cond]}
                      <span className="truncate">{cond}</span>
                    </button>
                  );
                })}
              </div>
              {meterCondition !== 'सामान्य' && (
                <p className="text-[11px] text-ink-muted">
                  अवस्था "{meterCondition}" छानिएको छ — रिडिङ लिन नसकेमा अघिल्लो अङ्क बराबर (० युनिट, न्यूनतम {formatRupees(WATER_MINIMUM_AMOUNT)}) राखेर बिल जारी गर्न सकिन्छ।
                </p>
              )}
            </div>

            {/* Optional Remarks + Optional Discount */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="reading-remarks" className="block text-xs font-medium text-ink-muted mb-1">
                  कैफियत / टिप्पणी (Remarks, ऐच्छिक)
                </label>
                <input
                  id="reading-remarks"
                  type="text"
                  maxLength={200}
                  placeholder="जस्तै: घरमा ताला लागेको, मिटर बक्समा कुकुर नजिकै भएको..."
                  value={remarksInput}
                  onChange={(e) => setRemarksInput(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="reading-discount" className="block text-xs font-medium text-ink-muted mb-1">
                  छुट रकम (रु., ऐच्छिक)
                </label>
                <input
                  id="reading-discount"
                  type="number"
                  min="0"
                  step="1"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink tabular-nums focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
            <span className="text-xs text-ink-muted">
              बिल ID (Deterministic):{' '}
              <span className="font-mono font-semibold text-ink">
                {selectedConsumer ? buildDeterministicBillId(selectedConsumer.id, activeMonth) : '—'}
              </span>
            </span>
            <button
              type="submit"
              disabled={isGenerateDisabled}
              className="rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-ink shadow-xs hover:opacity-90 transition disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {submitting ? 'सेभ हुँदैछ...' : 'रिडिङ सेभ गरी बिल जारी गर्नुहोस्'}
            </button>
          </div>
        </form>

        {/* Right Side: Read-only Original Bill Card (unaffected by new inputs) OR Live Preview */}
        <div className="space-y-4">
          {displayedLockedBill && effectiveLockedTotals ? (
            <div className="rounded-2xl border-2 border-primary/40 bg-surface-elevated p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <Lock className="h-4 w-4 text-primary" />
                  मूल बिल (Read-Only)
                </h4>
                <span className={`text-[11px] font-bold ${
                  displayedLockedBill.status === 'बुझाइएको'
                    ? 'text-positive'
                    : displayedLockedBill.status === 'रद्द'
                    ? 'text-danger'
                    : 'text-caution'
                }`}>
                  {displayedLockedBill.status}
                </span>
              </div>
              <p className="text-[11px] text-ink-muted">
                तलका विवरण सुरक्षित मूल बिलबाट लिइएका हुन्; नयाँ इनपुटले यसलाई परिवर्तन गर्दैन।
              </p>
              <dl className="space-y-2 text-xs border-t border-line pt-3">
                <div className="flex justify-between">
                  <dt className="text-ink-muted">बिल नं.:</dt>
                  <dd className="font-mono font-semibold text-ink">{displayedLockedBill.billId}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">उपभोक्ता:</dt>
                  <dd className="font-semibold text-ink">{displayedLockedBill.consumerName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">जारी मिति:</dt>
                  <dd className="text-ink">{formatNepaliDate(displayedLockedBill.issueDate)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">मिटर अङ्क:</dt>
                  <dd className="tabular-nums text-ink">
                    {toNepaliDigits(displayedLockedBill.previousReading)} → {toNepaliDigits(displayedLockedBill.currentReading)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">खपत युनिट:</dt>
                  <dd className="tabular-nums font-semibold text-ink">{formatUnits(displayedLockedBill.consumedUnits)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">न्यूनतम शुल्क (६ युनिट):</dt>
                  <dd className="tabular-nums text-ink">{formatRupees(displayedLockedBill.minCharge)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">अतिरिक्त शुल्क:</dt>
                  <dd className="tabular-nums text-ink">{formatRupees(displayedLockedBill.extraCharge)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">चालु महिनाको शुल्क:</dt>
                  <dd className="tabular-nums font-semibold text-ink">{formatRupees(displayedLockedBill.estimatedAmount)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">अघिल्लो बाँकी ({formatUnits(displayedLockedBill.arrearsUnits)}):</dt>
                  <dd className="tabular-nums text-caution">{formatRupees(displayedLockedBill.arrears)}</dd>
                </div>
                <div className="flex justify-between border-t border-line pt-2 text-sm font-bold">
                  <dt className="text-ink">कुल तिर्नुपर्ने (Effective):</dt>
                  <dd className="tabular-nums text-primary">{formatRupees(effectiveLockedTotals.effectivePayable)}</dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => onOpenReceipt(displayedLockedBill)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-primary bg-secondary py-2 text-xs font-bold text-primary hover:bg-primary hover:text-primary-ink transition"
              >
                <Printer className="h-4 w-4" />
                प्रिन्ट / रसिद हेर्नुहोस्
              </button>
            </div>
          ) : !selectedConsumer && lastCreatedBill ? (
            <div className="rounded-2xl border-2 border-positive/40 bg-surface-elevated p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-ink flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-positive" />
                  भर्खरै जारी भएको बिल
                </h4>
                <button
                  type="button"
                  aria-label="बन्द गर्नुहोस्"
                  onClick={() => setLastCreatedBill(null)}
                  className="rounded p-1 text-ink-muted hover:bg-surface hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <dl className="space-y-2 text-xs border-t border-line pt-3">
                <div className="flex justify-between">
                  <dt className="text-ink-muted">बिल नं.:</dt>
                  <dd className="font-mono font-semibold text-ink">{lastCreatedBill.billId}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">उपभोक्ता:</dt>
                  <dd className="font-semibold text-ink">{lastCreatedBill.consumerName}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">खपत युनिट:</dt>
                  <dd className="tabular-nums font-semibold text-ink">{formatUnits(lastCreatedBill.consumedUnits)}</dd>
                </div>
                <div className="flex justify-between border-t border-line pt-2 text-sm font-bold">
                  <dt className="text-ink">जम्मा तिर्नुपर्ने:</dt>
                  <dd className="tabular-nums text-primary">{formatRupees(lastCreatedBill.totalPayable)}</dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => onOpenReceipt(lastCreatedBill)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-primary bg-secondary py-2 text-xs font-bold text-primary hover:bg-primary hover:text-primary-ink transition"
              >
                <Printer className="h-4 w-4" />
                प्रिन्ट / रसिद हेर्नुहोस्
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-line bg-surface-elevated p-5 space-y-3">
              <h4 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-positive" />
                लाइभ बिल
              </h4>
              {previewCalc ? (
                <dl className="space-y-2 text-xs border-t border-line pt-3">
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">मिटर अवस्था:</dt>
                    <dd className="font-semibold text-ink">{meterCondition}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">खपत युनिट:</dt>
                    <dd className="font-bold text-ink tabular-nums">{formatUnits(previewCalc.consumedUnits)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">अनिवार्य न्यूनतम (०–६ युनिट):</dt>
                    <dd className="tabular-nums text-ink">{formatRupees(previewCalc.minCharge)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">अतिरिक्त ({toNepaliDigits(previewCalc.extraUnits)} × रु. २५):</dt>
                    <dd className="tabular-nums text-ink">{formatRupees(previewCalc.extraCharge)}</dd>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <dt className="text-ink-muted">चालु महिनाको शुल्क:</dt>
                    <dd className="tabular-nums text-ink">{formatRupees(previewCalc.estimatedAmount)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">अघिल्लो बाँकी ({formatUnits(priorArrears.arrearsUnits)}):</dt>
                    <dd className="tabular-nums text-caution">{formatRupees(priorArrears.arrearsAmount)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-muted">छुट:</dt>
                    <dd className="tabular-nums text-ink">−{formatRupees(Math.max(0, Number(discountInput) || 0))}</dd>
                  </div>
                  <div className="flex justify-between border-t border-line pt-2 text-sm font-bold">
                    <dt className="text-ink">जम्मा तिर्नुपर्ने:</dt>
                    <dd className="tabular-nums text-primary">
                      {formatRupees(
                        Math.max(
                          0,
                          previewCalc.estimatedAmount +
                            priorArrears.arrearsAmount -
                            Math.max(0, Number(discountInput) || 0),
                        ),
                      )}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-ink-muted py-6 text-center">
                  उपभोक्ता छान्नुहोस् र हालको मिटर अङ्क प्रविष्ट गर्नुहोस् — बिल स्वतः गणना हुनेछ।
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Recent Meter Readings Table */}
      <div className="rounded-xl border border-line bg-surface-elevated p-4">
        <h3 className="text-sm font-bold text-ink mb-3">
          {formatBillingMonthLabel(activeMonth)} का मिटर रिडिङहरू
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th className="py-2 pr-3 font-medium">मिति</th>
                <th className="py-2 px-3 font-medium">उपभोक्ता</th>
                <th className="py-2 px-3 font-medium">वडा</th>
                <th className="py-2 px-3 font-medium">अघिल्लो → हालको</th>
                <th className="py-2 px-3 font-medium">खपत</th>
                <th className="py-2 px-3 font-medium">मिटर अवस्था / कैफियत</th>
                <th className="py-2 pl-3 font-medium">बिल नं.</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                const filteredMonthReadings = readings.filter(
                  (r) =>
                    !r.isVoided &&
                    r.billingMonth === activeMonth &&
                    (wardFilter === 'all' || r.ward === wardFilter),
                );
                if (filteredMonthReadings.length === 0) {
                  return (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-ink-muted">
                        यो महिना र वडामा कुनै रिडिङ दर्ता भएको छैन।
                      </td>
                    </tr>
                  );
                }
                return filteredMonthReadings.map((r) => (
                  <tr key={r.readingId} className="border-b border-line last:border-b-0">
                    <td className="py-2.5 pr-3 whitespace-nowrap">{formatNepaliDate(r.readingDate)}</td>
                    <td className="py-2.5 px-3 font-semibold text-ink">
                      {r.consumerName}
                      {r.isSeed && (
                        <span className="ml-1.5 text-[10px] font-medium text-primary">
                          · नमुना
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">{formatWardLabel(r.ward)}</td>
                    <td className="py-2.5 px-3 tabular-nums">
                      {toNepaliDigits(r.previousReading)} → {toNepaliDigits(r.currentReading)}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums font-semibold">{formatUnits(r.consumedUnits)}</td>
                    <td className="py-2.5 px-3">
                      <div className={`font-semibold ${
                        r.meterCondition && r.meterCondition !== 'सामान्य' ? 'text-caution' : 'text-ink'
                      }`}>
                        {r.meterCondition || 'सामान्य'}
                      </div>
                      {r.remarks && (
                        <div className="text-[11px] text-ink-muted truncate max-w-xs" title={r.remarks}>
                          {r.remarks}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 font-mono text-ink-muted">{r.linkedBillNo}</td>
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      </div>
      {/* Pre-Issue Bill Confirmation Modal */}
      {selectedConsumer && previewCalc && (
        <ConfirmActionModal
          open={confirmBillOpen}
          title="मिटर रिडिङ तथा बिल जारी कन्फर्मेसन"
          instruction="एकै क्लिकमा बिल जारी हुँदैन। कृपया तलको उपभोक्ता, मिटर अङ्क र रकम यकिन गरी कन्फर्म गर्नुहोस्।"
          warningNote={
            selectedConsumer.email
              ? isGmailConnected
                ? `एकपटक बिल जारी भएपछि सिधै सच्याउन मिल्दैन। बिल जारी भएलगत्तै ${gmailConnectedEmail} बाट उपभोक्ताको इमेलमा PDF बिल स्वतः पठाइनेछ।`
                : 'एकपटक बिल जारी भएपछि सिधै सच्याउन मिल्दैन। (Gmail जडान नभएकोले PDF पछि बिल तालिकाबाट इमेल पठाउन सकिनेछ।)'
              : 'एकपटक बिल जारी भएपछि सिधै सच्याउन मिल्दैन; सुनिश्चित भएपछि मात्र "हो, बिल जारी गर्नुहोस्" थिच्नुहोस्।'
          }
          rows={[
            { label: 'उपभोक्ता', value: `${selectedConsumer.consumerCode} — ${selectedConsumer.name}` },
            { label: 'वडा / मिटर नं.', value: `${formatWardLabel(selectedConsumer.ward)} · ${selectedConsumer.meterNumber}` },
            { label: 'इमेल प्रापक', value: selectedConsumer.email || 'दर्ता छैन' },
            { label: 'बिल महिना / मिति', value: `${formatBillingMonthLabel(activeMonth)} · ${formatNepaliDate(readingDate)}` },
            {
              label: 'मिटर अङ्क (अघिल्लो → हालको)',
              value: `${toNepaliDigits(previousReading)} → ${toNepaliDigits(numericCurrent)}`,
            },
            { label: 'खपत युनिट', value: formatUnits(previewCalc.consumedUnits), emphasis: 'primary' },
            { label: 'मिटर अवस्था', value: meterCondition },
            ...(remarksInput.trim() ? [{ label: 'कैफियत', value: remarksInput.trim() }] : []),
            { label: 'चालु महिनाको शुल्क', value: formatRupees(previewCalc.estimatedAmount) },
            {
              label: 'अघिल्लो बक्यौता',
              value: formatRupees(priorArrears.arrearsAmount),
              emphasis: priorArrears.arrearsAmount > 0 ? 'caution' : 'default',
            },
            ...(Math.max(0, Number(discountInput) || 0) > 0
              ? [{ label: 'छुट रकम', value: `−${formatRupees(Math.max(0, Number(discountInput) || 0))}`, emphasis: 'positive' as const }]
              : []),
          ]}
          totalLabel="जम्मा तिर्नुपर्ने रकम"
          totalValue={formatRupees(
            Math.max(
              0,
              previewCalc.estimatedAmount +
                priorArrears.arrearsAmount -
                Math.max(0, Number(discountInput) || 0),
            ),
          )}
          confirmLabel="हो, बिल जारी गर्नुहोस्"
          cancelLabel="सच्याउनुहोस् / फर्कनुहोस्"
          busy={submitting}
          tone="primary"
          onConfirm={handleConfirmGenerateBill}
          onCancel={() => setConfirmBillOpen(false)}
        />
      )}
    </div>
  );
};
