import type {
  AgingBucketRow,
  BillAdjustmentRecord,
  BillPdfDocumentData,
  BillPdfDocumentKind,
  BillPdfFeeRow,
  BillRecord,
  ConsumerRecord,
  DailyActivitySummary,
  DuplicateRecordGroup,
  EffectiveBillTotals,
  MeterCondition,
  MeterReadingRecord,
  MismatchedLinkDetail,
  MonthlyBillPaymentSummary,
  MonthlyCap,
  OrphanAndSeedReport,
  PaymentMethod,
  ReadingMonthStats,
  Ward,
} from '../types/water';
import { DEFAULT_TESTING_EMAILS_STRING, formatConsumerEmailString } from './gmailMime';
import {
  adIsoToBsDate,
  buildFiscalBsMonthOptions,
  extractNepalAdCalendarDate,
  formatBsMonthCodeLabel,
  getCurrentNepalBsMonthCode,
  getFiscalYearLabelForBsMonth,
  getNepalTodayIsoDate,
  type BsMonthOption,
} from './nepalTime';

export const WATER_ORG_NAME = 'चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति';
export const WATER_ORG_ADDRESS = 'अर्जुनधारा न.पा-१० र ११, (झापा)';
export const DEFAULT_FISCAL_YEAR = getFiscalYearLabelForBsMonth(getCurrentNepalBsMonthCode());

export const ALLOWED_WARDS: readonly Ward[] = ['10', '11'];
export const WATER_RATE_PER_UNIT = 25;
export const WATER_MINIMUM_UNITS = 6;
export const WATER_MINIMUM_AMOUNT = 150;

export const ALREADY_GENERATED_MESSAGE = 'यो महिनाको महसुल बिल पहिले नै सम्पन्न भइसकेको छ।';

export const METER_CONDITION_OPTIONS: readonly MeterCondition[] = [
  'सामान्य',
  'घर बन्द/ताला लागेको',
  'कुकुर छोडिएको',
  'मिटर बिग्रिएको',
];

export interface WaterBillBreakdown {
  consumedUnits: number;
  minimumUnits: number;
  minCharge: number;
  extraUnits: number;
  extraCharge: number;
  estimatedAmount: number;
}

/**
 * Exact water billing rule (single flat rate + mandatory minimum):
 * - 0..6 units -> रु. 150 mandatory minimum
 * - >6 units   -> रु. 150 + (consumedUnits - 6) * रु. 25
 */
export function calculateWaterBill(consumedUnits: number): WaterBillBreakdown {
  const safeUnits = Math.max(0, Math.round(consumedUnits * 100) / 100);
  if (safeUnits <= WATER_MINIMUM_UNITS) {
    return {
      consumedUnits: safeUnits,
      minimumUnits: WATER_MINIMUM_UNITS,
      minCharge: WATER_MINIMUM_AMOUNT,
      extraUnits: 0,
      extraCharge: 0,
      estimatedAmount: WATER_MINIMUM_AMOUNT,
    };
  }
  const extraUnits = Math.round((safeUnits - WATER_MINIMUM_UNITS) * 100) / 100;
  const extraCharge = Math.round(extraUnits * WATER_RATE_PER_UNIT * 100) / 100;
  const estimatedAmount = Math.round((WATER_MINIMUM_AMOUNT + extraCharge) * 100) / 100;
  return {
    consumedUnits: safeUnits,
    minimumUnits: WATER_MINIMUM_UNITS,
    minCharge: WATER_MINIMUM_AMOUNT,
    extraUnits,
    extraCharge,
    estimatedAmount,
  };
}

export function buildDeterministicBillId(consumerId: string, billingMonth: string): string {
  const [year, month] = billingMonth.split('-');
  const safeYear = (year || '').replace(/[^0-9]/g, '').padStart(4, '0').slice(0, 4);
  const safeMonth = (month || '').replace(/[^0-9]/g, '').padStart(2, '0').slice(0, 2);
  return `${consumerId}_${safeYear}_${safeMonth}`;
}

export function parseBillingMonthParts(billingMonth: string): { year: string; monthNum: string } {
  const [y = '2083', m = '01'] = billingMonth.split('-');
  return {
    year: y.padStart(4, '0').slice(0, 4),
    monthNum: m.padStart(2, '0').slice(0, 2),
  };
}

export function validateMeterReading(previousReading: number, currentReading: number): string | null {
  if (Number.isNaN(currentReading) || !Number.isFinite(currentReading)) {
    return 'कृपया सही हालको मिटर अङ्क (युनिट) प्रविष्ट गर्नुहोस्।';
  }
  if (currentReading < 0) {
    return 'मिटर अङ्क ऋणात्मक हुन सक्दैन।';
  }
  if (currentReading < previousReading) {
    return `हालको अङ्क (${toNepaliDigits(currentReading)}) अघिल्लो अङ्क (${toNepaliDigits(previousReading)}) भन्दा कम हुन सक्दैन। बिल जेनेरेट गरिएन।`;
  }
  return null;
}

export function getPreviousWaterReading(
  readings: MeterReadingRecord[],
  consumerId: string,
  initialReading = 0,
): number {
  const valid = readings
    .filter((r) => r.consumerId === consumerId && !r.isVoided)
    .sort((a, b) => {
      if (a.billingMonth !== b.billingMonth) return b.billingMonth.localeCompare(a.billingMonth);
      return b.readingDate.localeCompare(a.readingDate);
    });
  if (valid.length > 0) return valid[0].currentReading;
  return Math.max(0, Number.isFinite(initialReading) ? initialReading : 0);
}

/**
 * Finds whether a bill has already been settled by a newer paid bill via FIFO arrears
 * (either explicitly via `settledByBillId` or implicitly via a newer paid bill carrying arrears).
 */
export function findSettlingParentBill(
  bill: BillRecord,
  allBills: BillRecord[],
): BillRecord | null {
  if (bill.settledByBillId) {
    return allBills.find((b) => b.billId === bill.settledByBillId) ?? { ...bill, billId: bill.settledByBillId };
  }
  if (bill.isVoided || bill.status !== 'बाँकी') return null;
  const newerPaid = allBills
    .filter(
      (b) =>
        b.billId !== bill.billId &&
        b.consumerId === bill.consumerId &&
        !b.isVoided &&
        b.status === 'बुझाइएको' &&
        b.billingMonth > bill.billingMonth &&
        b.arrears > 0,
    )
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));
  return newerPaid.length > 0 ? newerPaid[0] : null;
}

export function getPriorArrearsForConsumer(
  bills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  consumerId: string,
  excludeBillingMonth?: string,
): { arrearsAmount: number; arrearsUnits: number; unpaidBills: BillRecord[] } {
  const unpaidBills = bills
    .filter(
      (b) =>
        b.consumerId === consumerId &&
        !b.isVoided &&
        b.status === 'बाँकी' &&
        !b.settledByBillId &&
        (!excludeBillingMonth || b.billingMonth < excludeBillingMonth) &&
        !findSettlingParentBill(b, bills),
    )
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));

  let arrearsAmount = 0;
  let arrearsUnits = 0;
  for (const b of unpaidBills) {
    const eff = computeEffectiveBillTotals(b, adjustments);
    arrearsAmount += eff.remainingDue;
    arrearsUnits += b.consumedUnits;
  }

  return {
    arrearsAmount: Math.round(arrearsAmount * 100) / 100,
    arrearsUnits: Math.round(arrearsUnits * 100) / 100,
    unpaidBills,
  };
}

/**
 * Single unified formula across KPIs, monthly/ward summaries, receipts, and exports.
 * Approved CREDIT_NOTE subtracts; approved DEBIT_ADJUSTMENT adds; REVERSAL voids payable.
 */
export function computeEffectiveBillTotals(
  bill: BillRecord,
  adjustments: BillAdjustmentRecord[],
): EffectiveBillTotals {
  const approved = adjustments.filter((a) => a.billId === bill.billId && a.status === 'APPROVED');
  let approvedCredit = 0;
  let approvedDebit = 0;
  let hasReversal = false;

  for (const adj of approved) {
    if (adj.type === 'CREDIT_NOTE') approvedCredit += adj.amount;
    else if (adj.type === 'DEBIT_ADJUSTMENT') approvedDebit += adj.amount;
    else if (adj.type === 'REVERSAL') hasReversal = true;
  }

  const base = bill.estimatedAmount + bill.arrears - bill.discount;
  const effectivePayable =
    bill.isVoided || bill.status === 'रद्द' || hasReversal
      ? 0
      : Math.max(0, Math.round((base - approvedCredit + approvedDebit) * 100) / 100);

  const paidAmount = bill.paidAmount || 0;
  const isSettledViaParent = Boolean(bill.settledByBillId);
  const remainingDue =
    bill.status === 'बुझाइएको' || isSettledViaParent || bill.isVoided || bill.status === 'रद्द' || hasReversal
      ? 0
      : Math.max(0, Math.round((effectivePayable - paidAmount) * 100) / 100);

  return {
    estimatedAmount: bill.estimatedAmount,
    arrears: bill.arrears,
    discount: bill.discount,
    approvedCredit: Math.round(approvedCredit * 100) / 100,
    approvedDebit: Math.round(approvedDebit * 100) / 100,
    effectivePayable,
    paidAmount,
    remainingDue,
  };
}

/**
 * Strict 1-to-1 filter: only bills linked to an existing non-voided MeterReadingRecord
 * with reciprocal linkedBillNo === bill.billId and matching consumerId, billingMonth, consumedUnits, and ward are accepted.
 */
export function filterValidLinkedBills(
  bills: BillRecord[],
  readings: MeterReadingRecord[],
): BillRecord[] {
  const readingMap = new Map(readings.map((r) => [r.readingId, r]));
  return bills.filter((b) => {
    const rid = b.linkedReadingId || b.readingId;
    if (!rid) return false;
    const reading = readingMap.get(rid);
    if (!reading || reading.isVoided) return false;
    return (
      reading.linkedBillNo === b.billId &&
      reading.consumerId === b.consumerId &&
      reading.billingMonth === b.billingMonth &&
      reading.consumedUnits === b.consumedUnits &&
      ALLOWED_WARDS.includes(b.ward)
    );
  });
}

/**
 * Single Payment Lock: marks an unpaid bill as 'बुझाइएको'.
 * - Blocks bills already settled via FIFO (`settledByBillId`).
 * - Never overwrites `estimatedAmount` with `totalPayable`.
 * - Sets `paidAmount` to `settledAmount` (`effectivePayable` incl. approved adjustments).
 * - Mandates non-empty `paymentDate` and `paidAt`.
 */
export function applyLaterPayment(
  bill: BillRecord,
  adjustments: BillAdjustmentRecord[],
  paymentDate: string,
  paidAt: string,
  paymentMethod: PaymentMethod,
  receiptNo: string,
): { ok: boolean; error?: string; updatedBill?: BillRecord } {
  if (bill.isVoided || bill.status === 'रद्द') {
    return { ok: false, error: 'रद्द गरिएको बिल भुक्तानी गर्न मिल्दैन।' };
  }
  if (bill.settledByBillId) {
    return {
      ok: false,
      error: `यो बिल अर्को बिल (${bill.settledByBillId}) को FIFO बक्यौता मिलानबाट पहिले नै फरछ्यौट भइसकेको छ। दोहोरो भुक्तानी गर्न मिल्दैन।`,
    };
  }
  if (bill.status === 'बुझाइएको') {
    return { ok: false, error: 'यो बिल पहिले नै भुक्तानी भइसकेको छ (Single Payment Lock)।' };
  }
  if (!paymentDate || paymentDate.trim().length < 8) {
    return { ok: false, error: 'भुक्तानी मिति (paymentDate) अनिवार्य छ।' };
  }
  if (!paidAt || paidAt.trim().length < 10) {
    return { ok: false, error: 'भुक्तानी समय (paidAt) अनिवार्य छ।' };
  }

  const eff = computeEffectiveBillTotals(bill, adjustments);
  const settledAmount = eff.effectivePayable;

  const updatedBill: BillRecord = {
    ...bill,
    // Keep estimatedAmount strictly untouched as current month charge
    estimatedAmount: bill.estimatedAmount,
    settledAmount,
    paidAmount: settledAmount,
    status: 'बुझाइएको',
    paymentDate: paymentDate.trim(),
    paidAt: paidAt.trim(),
    paymentMethod,
    receiptNo,
  };

  return { ok: true, updatedBill };
}

/**
 * Selects prior unpaid bills covered FIFO (oldest billingMonth first) when `parentBill` is paid.
 */
export function computeFifoPriorBillsToSettle(
  parentBill: BillRecord,
  candidateBills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  paidAmount: number,
): BillRecord[] {
  const arrearsBudget = Math.min(paidAmount, parentBill.arrears);
  if (arrearsBudget <= 0) return [];

  const eligible = candidateBills
    .filter(
      (b) =>
        b.billId !== parentBill.billId &&
        b.consumerId === parentBill.consumerId &&
        b.billingMonth < parentBill.billingMonth &&
        !b.isVoided &&
        b.status === 'बाँकी' &&
        !b.settledByBillId,
    )
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));

  const settled: BillRecord[] = [];
  let remainingBudget = arrearsBudget;
  for (const prior of eligible) {
    const due = computeEffectiveBillTotals(prior, adjustments).remainingDue;
    if (due > 0 && remainingBudget + 0.01 >= due) {
      settled.push(prior);
      remainingBudget = Math.round((remainingBudget - due) * 100) / 100;
    }
  }
  return settled;
}

/**
 * Preserves estimatedAmount as current charge only; never lets totalPayable overwrite estimatedAmount.
 * Locked bills cannot be edited directly.
 */
export function updateExistingReadingAndBill(
  reading: MeterReadingRecord,
  bill: BillRecord,
  newCurrentReading: number,
): { ok: boolean; error?: string; reading?: MeterReadingRecord; bill?: BillRecord } {
  if (bill.isLocked) {
    return {
      ok: false,
      error: 'लक भइसकेको बिल सिधै सम्पादन गर्न मिल्दैन। कृपया Credit Note / Adjustment वा Reversal प्रक्रिया प्रयोग गर्नुहोस्।',
    };
  }
  const err = validateMeterReading(reading.previousReading, newCurrentReading);
  if (err) return { ok: false, error: err };

  const consumedUnits = Math.round((newCurrentReading - reading.previousReading) * 100) / 100;
  const calc = calculateWaterBill(consumedUnits);

  const updatedReading: MeterReadingRecord = {
    ...reading,
    currentReading: newCurrentReading,
    consumedUnits,
  };

  const updatedBill: BillRecord = {
    ...bill,
    currentReading: newCurrentReading,
    consumedUnits,
    minCharge: calc.minCharge,
    extraUnits: calc.extraUnits,
    extraCharge: calc.extraCharge,
    estimatedAmount: calc.estimatedAmount,
    totalPayable: Math.max(0, Math.round((calc.estimatedAmount + bill.arrears - bill.discount) * 100) / 100),
  };

  return { ok: true, reading: updatedReading, bill: updatedBill };
}

/**
 * Reading month stats preventing double-counting when linked arrears exist.
 */
export function computeReadingMonthStats(
  consumers: ConsumerRecord[],
  readings: MeterReadingRecord[],
  bills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  billingMonth: string,
  wardFilter?: Ward | 'all',
): ReadingMonthStats {
  const activeConsumers = consumers.filter(
    (c) => !c.isVoided && c.active && (!wardFilter || wardFilter === 'all' || c.ward === wardFilter),
  );
  const monthReadings = readings.filter(
    (r) => !r.isVoided && r.billingMonth === billingMonth && (!wardFilter || wardFilter === 'all' || r.ward === wardFilter),
  );
  const monthBills = bills.filter(
    (b) => !b.isVoided && b.status !== 'रद्द' && b.billingMonth === billingMonth && (!wardFilter || wardFilter === 'all' || b.ward === wardFilter),
  );

  const readConsumerIds = new Set<string>([
    ...monthReadings.map((r) => r.consumerId),
    ...monthBills.map((b) => b.consumerId),
  ]);

  const totalHouseholds = activeConsumers.length;
  const readOrBilledHouseholds = activeConsumers.filter((c) => readConsumerIds.has(c.id)).length;
  const remainingHouseholds = Math.max(0, totalHouseholds - readOrBilledHouseholds);

  const totalConsumedUnits = monthReadings.reduce((s, r) => s + r.consumedUnits, 0);
  const currentMonthCharge = monthBills.reduce((s, b) => s + b.estimatedAmount, 0);

  // Deduplicate arrears per consumer to prevent double-counting (linkedArrearsSum guard)
  const seenArrearsConsumer = new Set<string>();
  let previousArrearsAmount = 0;
  let previousArrearsUnits = 0;
  let totalDiscount = 0;
  let approvedCreditNotes = 0;
  let approvedDebitAdjustments = 0;
  let collectedAmount = 0;
  let currentMonthCollected = 0;
  let pendingAmount = 0;

  for (const b of monthBills) {
    if (!seenArrearsConsumer.has(b.consumerId)) {
      seenArrearsConsumer.add(b.consumerId);
      previousArrearsAmount += b.arrears;
      previousArrearsUnits += b.arrearsUnits;
    }
    const eff = computeEffectiveBillTotals(b, adjustments);
    totalDiscount += b.discount || 0;
    approvedCreditNotes += eff.approvedCredit;
    approvedDebitAdjustments += eff.approvedDebit;
    collectedAmount += eff.paidAmount;
    const arrearsPart = Math.min(eff.paidAmount, b.arrears);
    currentMonthCollected += Math.max(0, eff.paidAmount - arrearsPart);
    pendingAmount += eff.remainingDue;
  }

  const totalCollectibleAmount = Math.max(
    0,
    Math.round(
      (currentMonthCharge + previousArrearsAmount - totalDiscount - approvedCreditNotes + approvedDebitAdjustments) * 100,
    ) / 100,
  );

  return {
    billingMonth,
    totalHouseholds,
    readOrBilledHouseholds,
    remainingHouseholds,
    totalConsumedUnits: Math.round(totalConsumedUnits * 100) / 100,
    currentMonthCharge: Math.round(currentMonthCharge * 100) / 100,
    previousArrearsAmount: Math.round(previousArrearsAmount * 100) / 100,
    previousArrearsUnits: Math.round(previousArrearsUnits * 100) / 100,
    totalDiscount: Math.round(totalDiscount * 100) / 100,
    approvedCreditNotes: Math.round(approvedCreditNotes * 100) / 100,
    approvedDebitAdjustments: Math.round(approvedDebitAdjustments * 100) / 100,
    totalCollectibleAmount,
    collectedAmount: Math.round(collectedAmount * 100) / 100,
    currentMonthCollected: Math.round(currentMonthCollected * 100) / 100,
    pendingAmount: Math.round(pendingAmount * 100) / 100,
  };
}

export interface WardPendingBucket {
  total: number;
  billed: number;
  remaining: number;
}

export interface WardPendingSummary {
  all: WardPendingBucket;
  ward10: WardPendingBucket;
  ward11: WardPendingBucket;
  billedConsumerIds: Set<string>;
}

/**
 * Computes live remaining (pending) household counts across Ward 10, Ward 11, and All Wards
 * for a given BS billing month.
 */
export function computeWardPendingSummary(
  consumers: ConsumerRecord[],
  readings: MeterReadingRecord[],
  bills: BillRecord[],
  billingMonth: string,
): WardPendingSummary {
  const active = consumers.filter((c) => !c.isVoided && c.active);
  const billedConsumerIds = new Set<string>([
    ...readings.filter((r) => !r.isVoided && r.billingMonth === billingMonth).map((r) => r.consumerId),
    ...bills.filter((b) => !b.isVoided && b.status !== 'रद्द' && b.billingMonth === billingMonth).map((b) => b.consumerId),
  ]);

  const summarize = (list: ConsumerRecord[]): WardPendingBucket => {
    const total = list.length;
    const billed = list.filter((c) => billedConsumerIds.has(c.id)).length;
    return {
      total,
      billed,
      remaining: Math.max(0, total - billed),
    };
  };

  return {
    all: summarize(active),
    ward10: summarize(active.filter((c) => c.ward === '10')),
    ward11: summarize(active.filter((c) => c.ward === '11')),
    billedConsumerIds,
  };
}

/**
 * Searches active consumers by Nepali name, consumer code (e.g. SK-0001), or meter number (e.g. M-2001).
 * Accepts both ASCII and Nepali digits and ranks exact/prefix matches first.
 */
export function searchConsumersForReading(
  consumers: ConsumerRecord[],
  query: string,
  wardFilter: 'all' | Ward,
  options?: {
    onlyPending?: boolean;
    billedConsumerIds?: ReadonlySet<string>;
  },
): ConsumerRecord[] {
  const activeInWard = consumers.filter(
    (c) =>
      !c.isVoided &&
      c.active &&
      (wardFilter === 'all' || c.ward === wardFilter) &&
      (!options?.onlyPending || !options.billedConsumerIds?.has(c.id)),
  );

  const trimmed = query.trim();
  if (!trimmed) {
    return [...activeInWard].sort((a, b) => a.consumerCode.localeCompare(b.consumerCode));
  }

  const qRaw = trimmed.toLowerCase();
  const qAscii = fromNepaliDigits(trimmed).toLowerCase();

  const scoreConsumer = (c: ConsumerRecord): number => {
    const code = c.consumerCode.toLowerCase();
    const meter = c.meterNumber.toLowerCase();
    const name = c.name.toLowerCase();
    const phone = fromNepaliDigits(c.phone).toLowerCase();

    if (code === qAscii || meter === qAscii || name === qRaw) return 100;
    if (code.startsWith(qAscii) || meter.startsWith(qAscii)) return 80;
    if (name.startsWith(qRaw)) return 75;
    if (code.includes(qAscii) || meter.includes(qAscii)) return 60;
    if (name.includes(qRaw)) return 55;
    if (phone.includes(qAscii)) return 40;
    return 0;
  };

  return activeInWard
    .map((c) => ({ c, score: scoreConsumer(c) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.c.consumerCode.localeCompare(b.c.consumerCode))
    .map((item) => item.c);
}

/**
 * Computes complete monthly billing & payment summary for the Bills & Payment Management view,
 * strictly scoped to `billingMonth` and optional `wardFilter` without arrears double-counting.
 */
export function computeMonthlyBillPaymentSummary(
  consumers: ConsumerRecord[],
  readings: MeterReadingRecord[],
  bills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  billingMonth: string,
  wardFilter?: Ward | 'all',
): MonthlyBillPaymentSummary {
  const stats = computeReadingMonthStats(
    consumers,
    readings,
    bills,
    adjustments,
    billingMonth,
    wardFilter,
  );
  const monthScopedBills = bills.filter(
    (b) => b.billingMonth === billingMonth && (!wardFilter || wardFilter === 'all' || b.ward === wardFilter),
  );
  const nonVoidBills = monthScopedBills.filter((b) => !b.isVoided && b.status !== 'रद्द');
  const voidedBillsCount = monthScopedBills.length - nonVoidBills.length;

  let paidBillsCount = 0;
  let unpaidBillsCount = 0;
  let fifoSettledCount = 0;

  for (const b of nonVoidBills) {
    const settledParent = findSettlingParentBill(b, bills);
    const isSettled = b.status === 'बुझाइएको' || Boolean(b.settledByBillId) || Boolean(settledParent);
    if (isSettled) {
      paidBillsCount += 1;
      if (b.settledByBillId || settledParent) fifoSettledCount += 1;
    } else {
      unpaidBillsCount += 1;
    }
  }

  const collectedArrearsAmount = Math.max(
    0,
    Math.round((stats.collectedAmount - stats.currentMonthCollected) * 100) / 100,
  );
  const collectionRatePercent =
    stats.totalCollectibleAmount > 0
      ? Math.min(100, Math.round((stats.collectedAmount / stats.totalCollectibleAmount) * 100))
      : 0;

  return {
    billingMonth,
    totalHouseholds: stats.totalHouseholds,
    billedHouseholds: stats.readOrBilledHouseholds,
    remainingHouseholds: stats.remainingHouseholds,
    totalBillsCount: nonVoidBills.length,
    paidBillsCount,
    unpaidBillsCount,
    fifoSettledCount,
    voidedBillsCount,
    consumedUnits: stats.totalConsumedUnits,
    currentMonthCharge: stats.currentMonthCharge,
    previousArrearsAmount: stats.previousArrearsAmount,
    previousArrearsUnits: stats.previousArrearsUnits,
    totalDiscount: stats.totalDiscount,
    approvedCreditNotes: stats.approvedCreditNotes,
    approvedDebitAdjustments: stats.approvedDebitAdjustments,
    totalCollectibleAmount: stats.totalCollectibleAmount,
    collectedAmount: stats.collectedAmount,
    currentMonthCollected: stats.currentMonthCollected,
    collectedArrearsAmount,
    pendingAmount: stats.pendingAmount,
    collectionRatePercent,
  };
}

/**
 * Builds structured pre-payment Bill ('BILL') or post-payment Receipt ('RECEIPT') PDF data
 * for any consumer bill.
 */
export function buildBillPdfData(params: {
  bill: BillRecord;
  adjustments: BillAdjustmentRecord[];
  kind: BillPdfDocumentKind;
  organizationName?: string;
  organizationAddress?: string;
  settlingParent?: BillRecord | null;
}): BillPdfDocumentData {
  const { bill, adjustments, kind, settlingParent } = params;
  const eff = computeEffectiveBillTotals(bill, adjustments);
  const orgName = params.organizationName?.trim() || WATER_ORG_NAME;
  const orgAddr = params.organizationAddress?.trim() || WATER_ORG_ADDRESS;

  const feeRows: BillPdfFeeRow[] = [
    {
      label: `अनिवार्य न्यूनतम शुल्क (०–${toNepaliDigits(WATER_MINIMUM_UNITS)} युनिट)`,
      amountText: formatRupees(bill.minCharge),
    },
    {
      label: `अतिरिक्त खपत (${toNepaliDigits(bill.extraUnits)} युनिट × रु. २५)`,
      amountText: formatRupees(bill.extraCharge),
    },
    {
      label: 'चालु महिनाको शुल्क',
      amountText: formatRupees(eff.estimatedAmount),
      tone: 'bold',
    },
    {
      label: `अघिल्लो महिनाको बाँकी बक्यौता (${formatUnits(bill.arrearsUnits)})`,
      amountText: formatRupees(eff.arrears),
      tone: eff.arrears > 0 ? 'caution' : 'normal',
    },
  ];

  if (eff.discount > 0) {
    feeRows.push({
      label: 'छुट रकम',
      amountText: `−${formatRupees(eff.discount)}`,
      tone: 'positive',
    });
  }
  if (eff.approvedCredit > 0) {
    feeRows.push({
      label: 'स्वीकृत क्रेडिट नोट',
      amountText: `−${formatRupees(eff.approvedCredit)}`,
      tone: 'positive',
    });
  }
  if (eff.approvedDebit > 0) {
    feeRows.push({
      label: 'स्वीकृत डेबिट समायोजन',
      amountText: `+${formatRupees(eff.approvedDebit)}`,
      tone: 'danger',
    });
  }

  const effectiveReceiptNo = bill.receiptNo || settlingParent?.receiptNo || bill.billId;
  const printCount = bill.printCount || 0;
  const safeFileId = (kind === 'RECEIPT' ? effectiveReceiptNo : bill.billId).replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    kind,
    filename: kind === 'RECEIPT' ? `RECEIPT_${safeFileId}.pdf` : `BILL_${safeFileId}.pdf`,
    organizationName: orgName,
    organizationAddress: orgAddr,
    documentTitle:
      kind === 'RECEIPT'
        ? 'खानेपानी महसुल भुक्तानी रसिद (PAID RECEIPT)'
        : bill.isVoided || bill.status === 'रद्द'
          ? 'रद्द गरिएको खानेपानी महसुल बिल'
          : 'खानेपानी महसुल बिल (भुक्तानी पूर्व बिल)',
    documentBadge:
      kind === 'RECEIPT'
        ? 'भुक्तानी सम्पन्न रसिद'
        : bill.isVoided || bill.status === 'रद्द'
          ? 'रद्द गरिएको बिल'
          : 'भुक्तानी हुनुअगाडिको बिल',
    billId: bill.billId,
    billingMonthLabel: formatBillingMonthLabel(bill.billingMonth),
    issueDateLabel: formatNepaliDate(bill.issueDate),
    consumerName: bill.consumerName,
    consumerId: bill.consumerId,
    wardLabel: formatWardLabel(bill.ward),
    meterNumber: bill.meterNumber,
    address: bill.address,
    previousReadingText: `${toNepaliDigits(bill.previousReading)} युनिट`,
    currentReadingText: `${toNepaliDigits(bill.currentReading)} युनिट`,
    consumedUnitsText: formatUnits(bill.consumedUnits),
    feeRows,
    effectivePayableText: formatRupees(eff.effectivePayable),
    paidAmountText: formatRupees(kind === 'RECEIPT' ? (eff.paidAmount > 0 ? eff.paidAmount : eff.effectivePayable) : 0),
    statusText: kind === 'RECEIPT' ? 'भुक्तानी भइसकेको' : bill.status,
    receiptNo: kind === 'RECEIPT' ? effectiveReceiptNo : undefined,
    paymentDateLabel:
      kind === 'RECEIPT'
        ? formatNepaliDate(bill.paymentDate || settlingParent?.paymentDate || bill.issueDate)
        : undefined,
    paymentMethod:
      kind === 'RECEIPT'
        ? bill.paymentMethod || settlingParent?.paymentMethod || 'नगद'
        : undefined,
    settledByBillId: bill.settledByBillId || settlingParent?.billId,
    isDuplicateCopy: kind === 'RECEIPT' && printCount >= 1,
    printCount,
  };
}

/**
 * Daily summary strictly scoped to `monthlyCap.billingMonth` (and optional `wardFilter`)
 * so cross-month records never inflate `readingsCount` or get silently hidden via clamp.
 * Guardrail: monthlyCap.collectedAmount is NEVER reduced by `laterCollectedBills`.
 */
export function computeDailySummaryWithCap(
  date: string,
  readings: MeterReadingRecord[],
  bills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  monthlyCap: MonthlyCap,
  wardFilter?: Ward | 'all',
): DailyActivitySummary {
  const matchesWard = (w: Ward) => !wardFilter || wardFilter === 'all' || w === wardFilter;

  const dayReadings = readings.filter(
    (r) =>
      !r.isVoided &&
      r.billingMonth === monthlyCap.billingMonth &&
      r.readingDate === date &&
      matchesWard(r.ward),
  );
  const dayBills = bills.filter(
    (b) =>
      !b.isVoided &&
      b.status !== 'रद्द' &&
      b.billingMonth === monthlyCap.billingMonth &&
      b.issueDate === date &&
      matchesWard(b.ward),
  );
  const paidToday = bills.filter(
    (b) =>
      !b.isVoided &&
      b.status === 'बुझाइएको' &&
      !b.settledByBillId &&
      b.paymentDate === date &&
      matchesWard(b.ward),
  );

  const sameMonthPaidToday = paidToday.filter((b) => b.billingMonth === monthlyCap.billingMonth);
  const laterCollectedBills = paidToday.filter((b) => b.billingMonth !== monthlyCap.billingMonth);

  const consumedUnits = dayReadings.reduce((s, r) => s + r.consumedUnits, 0);
  const billedAmount = dayBills.reduce((s, b) => s + b.estimatedAmount, 0);
  const dayArrearsAmount = dayBills.reduce((s, b) => s + b.arrears, 0);
  const dayCollectibleAmount = dayBills.reduce(
    (s, b) => s + computeEffectiveBillTotals(b, adjustments).effectivePayable,
    0,
  );

  let collectedSameMonth = 0;
  let collectedCurrentMonthAmount = 0;
  let collectedArrearsInMonthAmount = 0;
  for (const b of sameMonthPaidToday) {
    const paid = b.paidAmount || computeEffectiveBillTotals(b, adjustments).effectivePayable;
    const arrearsPart = Math.min(paid, b.arrears);
    const currentPart = Math.max(0, paid - arrearsPart);
    collectedSameMonth += paid;
    collectedArrearsInMonthAmount += arrearsPart;
    collectedCurrentMonthAmount += currentPart;
  }

  const laterCollectedAmount = laterCollectedBills.reduce(
    (s, b) => s + (b.paidAmount || computeEffectiveBillTotals(b, adjustments).effectivePayable),
    0,
  );
  const collectedTodayAmount = collectedSameMonth + laterCollectedAmount;

  const cappedConsumedUnits = Math.min(consumedUnits, monthlyCap.consumedUnits);
  const cappedBilledAmount = Math.min(billedAmount, monthlyCap.billedAmount);
  // IMPORTANT: Compare same-month collection against monthlyCap.collectedAmount; do NOT subtract laterCollectedBills from monthlyCap.collectedAmount
  const cappedCollectedAmount = Math.min(collectedSameMonth, monthlyCap.collectedAmount);
  const capApplied =
    consumedUnits > monthlyCap.consumedUnits ||
    billedAmount > monthlyCap.billedAmount ||
    collectedSameMonth > monthlyCap.collectedAmount;

  return {
    date,
    readingsCount: dayReadings.length,
    consumedUnits: Math.round(consumedUnits * 100) / 100,
    billedAmount: Math.round(billedAmount * 100) / 100,
    dayArrearsAmount: Math.round(dayArrearsAmount * 100) / 100,
    dayCollectibleAmount: Math.round(dayCollectibleAmount * 100) / 100,
    collectedTodayAmount: Math.round(collectedTodayAmount * 100) / 100,
    collectedCurrentMonthAmount: Math.round(collectedCurrentMonthAmount * 100) / 100,
    collectedArrearsInMonthAmount: Math.round(collectedArrearsInMonthAmount * 100) / 100,
    laterCollectedAmount: Math.round(laterCollectedAmount * 100) / 100,
    cappedConsumedUnits: Math.round(cappedConsumedUnits * 100) / 100,
    cappedBilledAmount: Math.round(cappedBilledAmount * 100) / 100,
    cappedCollectedAmount: Math.round(cappedCollectedAmount * 100) / 100,
    capApplied,
  };
}

/**
 * Migrates records to Arjundhara Ward 10 / 11 while strictly preserving
 * raw paidAmount, estimatedAmount, arrears, and adjustments (never resets paidAmount to totalPayable/estimatedAmount).
 */
export function migrateRecordsToArjundharaWards(
  consumers: ConsumerRecord[],
  bills: BillRecord[],
): { consumers: ConsumerRecord[]; bills: BillRecord[]; migratedCount: number } {
  let migratedCount = 0;

  const nextConsumers = consumers.map((c) => {
    const rawWard = String(c.ward || '').replace(/\D/g, '');
    const validWard: Ward = rawWard === '11' ? '11' : '10';
    if (c.ward !== validWard) {
      migratedCount += 1;
      return { ...c, ward: validWard };
    }
    return c;
  });

  const consumerWardMap = new Map(nextConsumers.map((c) => [c.id, c.ward]));

  const nextBills = bills.map((b) => {
    const targetWard: Ward = consumerWardMap.get(b.consumerId) ?? (b.ward === '11' ? '11' : '10');
    if (b.ward !== targetWard) {
      migratedCount += 1;
    }
    // Preserve raw paidAmount, estimatedAmount, arrears, discount, settledAmount verbatim
    return {
      ...b,
      ward: targetWard,
      paidAmount: b.paidAmount,
      estimatedAmount: b.estimatedAmount,
      arrears: b.arrears,
      discount: b.discount,
      totalPayable: b.totalPayable,
      settledAmount: b.settledAmount,
    };
  });

  return { consumers: nextConsumers, bills: nextBills, migratedCount };
}

/**
 * Validates backup payloads without resetting raw paidAmount to totalPayable or estimatedAmount.
 */
export function validateBackupPayload(payload: unknown): {
  ok: boolean;
  errors: string[];
  summary?: { consumers: number; readings: number; bills: number; adjustments: number };
} {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    return { ok: false, errors: ['ब्याकअप JSON अमान्य छ।'] };
  }
  const obj = payload as Record<string, unknown>;
  const consumers = Array.isArray(obj.consumers) ? (obj.consumers as ConsumerRecord[]) : null;
  const readings = Array.isArray(obj.readings) ? (obj.readings as MeterReadingRecord[]) : null;
  const bills = Array.isArray(obj.bills) ? (obj.bills as BillRecord[]) : null;
  const adjustments = Array.isArray(obj.adjustments) ? (obj.adjustments as BillAdjustmentRecord[]) : [];

  if (!consumers) errors.push('consumers सूची फेला परेन।');
  if (!readings) errors.push('readings सूची फेला परेन।');
  if (!bills) errors.push('bills सूची फेला परेन।');

  if (consumers) {
    for (const c of consumers) {
      if (!ALLOWED_WARDS.includes(c.ward)) {
        errors.push(`ग्राहक ${c.id}: अमान्य वडा (${String(c.ward)}) — वडा १० वा ११ मात्र हुनुपर्छ।`);
      }
    }
  }

  if (bills && readings) {
    const validLinked = filterValidLinkedBills(bills, readings);
    if (validLinked.length !== bills.length) {
      errors.push(`${bills.length - validLinked.length} वटा बिलको वैध MeterReadingRecord सँग लिङ्क मिलेन (orphan bills)।`);
    }
    for (const b of bills) {
      if (typeof b.paidAmount !== 'number' || b.paidAmount < 0) {
        errors.push(`बिल ${b.billId}: paidAmount अमान्य छ।`);
      }
      if (b.estimatedAmount !== b.minCharge + b.extraCharge) {
        errors.push(`बिल ${b.billId}: estimatedAmount चालु शुल्कसँग मेल खाँदैन।`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: {
      consumers: consumers?.length ?? 0,
      readings: readings?.length ?? 0,
      bills: bills?.length ?? 0,
      adjustments: adjustments.length,
    },
  };
}

/**
 * Aging Report: classifies unpaid bill dues into 0–30, 31–60, 61–90, and >90 day buckets.
 */
export function computeAgingReport(
  bills: BillRecord[],
  adjustments: BillAdjustmentRecord[],
  referenceDateIso: string,
): AgingBucketRow[] {
  const ref = new Date(referenceDateIso).getTime();
  const map = new Map<string, AgingBucketRow>();

  for (const b of bills) {
    if (b.isVoided || b.status !== 'बाँकी' || b.settledByBillId) continue;
    const eff = computeEffectiveBillTotals(b, adjustments);
    if (eff.remainingDue <= 0) continue;

    const issueMs = new Date(b.issueDate).getTime();
    const days = Number.isNaN(issueMs) || Number.isNaN(ref) ? 0 : Math.max(0, Math.floor((ref - issueMs) / 86400000));

    const row = map.get(b.consumerId) ?? {
      consumerId: b.consumerId,
      consumerName: b.consumerName,
      ward: b.ward,
      current0to30: 0,
      days31to60: 0,
      days61to90: 0,
      over90: 0,
      totalDue: 0,
    };

    if (days <= 30) row.current0to30 += eff.remainingDue;
    else if (days <= 60) row.days31to60 += eff.remainingDue;
    else if (days <= 90) row.days61to90 += eff.remainingDue;
    else row.over90 += eff.remainingDue;
    row.totalDue += eff.remainingDue;
    map.set(b.consumerId, row);
  }

  return Array.from(map.values()).sort((a, b) => b.totalDue - a.totalDue);
}

/**
 * Generates an Audit Report of seed records (`isSeed: true`), strict 1-to-1 orphan/mismatched bills,
 * unlinked readings, and duplicate `(consumerId, billingMonth)` records.
 */
export function auditOrphanAndSeedBills(
  consumers: ConsumerRecord[],
  readings: MeterReadingRecord[],
  bills: BillRecord[],
): OrphanAndSeedReport {
  const readingMap = new Map(readings.map((r) => [r.readingId, r]));
  const billMap = new Map(bills.map((b) => [b.billId, b]));

  const orphanBills: BillRecord[] = [];
  const mismatchedLinks: MismatchedLinkDetail[] = [];

  for (const b of bills) {
    const rid = b.linkedReadingId || b.readingId;
    const reasons: string[] = [];
    if (!rid) {
      reasons.push('linkedReadingId खाली छ');
    } else {
      const r = readingMap.get(rid);
      if (!r) {
        reasons.push(`रिडिङ ${rid} डाटाबेसमा फेला परेन`);
      } else {
        if (r.isVoided) reasons.push('लिङ्क गरिएको रिडिङ रद्द (isVoided) छ');
        if (r.linkedBillNo !== b.billId) reasons.push(`रिडिङको linkedBillNo (${r.linkedBillNo || '—'}) मेल खाएन`);
        if (r.consumerId !== b.consumerId) reasons.push('consumerId मेल खाएन');
        if (r.billingMonth !== b.billingMonth) reasons.push('billingMonth मेल खाएन');
        if (r.consumedUnits !== b.consumedUnits) reasons.push(`खपत युनिट मेल खाएन (${r.consumedUnits} vs ${b.consumedUnits})`);
      }
    }
    if (!ALLOWED_WARDS.includes(b.ward)) {
      reasons.push(`अमान्य वडा (${String(b.ward)})`);
    }
    if (reasons.length > 0) {
      orphanBills.push(b);
      mismatchedLinks.push({
        billId: b.billId,
        readingId: rid || '—',
        consumerName: b.consumerName,
        billingMonth: b.billingMonth,
        reasons,
      });
    }
  }

  const unlinkedReadings = readings.filter((r) => {
    if (r.isVoided) return false;
    if (!r.linkedBillNo) return true;
    const targetBill = billMap.get(r.linkedBillNo);
    if (!targetBill) return true;
    const targetRid = targetBill.linkedReadingId || targetBill.readingId;
    return (
      targetRid !== r.readingId ||
      targetBill.consumerId !== r.consumerId ||
      targetBill.billingMonth !== r.billingMonth ||
      targetBill.consumedUnits !== r.consumedUnits
    );
  });

  const readingGroups = new Map<string, { consumerId: string; consumerName: string; billingMonth: string; ids: string[] }>();
  for (const r of readings) {
    if (r.isVoided) continue;
    const key = `${r.consumerId}__${r.billingMonth}`;
    const existing = readingGroups.get(key) ?? {
      consumerId: r.consumerId,
      consumerName: r.consumerName,
      billingMonth: r.billingMonth,
      ids: [],
    };
    existing.ids.push(r.readingId);
    readingGroups.set(key, existing);
  }
  const duplicateReadings: DuplicateRecordGroup[] = [];
  for (const [key, g] of readingGroups.entries()) {
    if (g.ids.length > 1) {
      duplicateReadings.push({ key, ...g });
    }
  }

  const billGroups = new Map<string, { consumerId: string; consumerName: string; billingMonth: string; ids: string[] }>();
  for (const b of bills) {
    if (b.isVoided || b.status === 'रद्द') continue;
    const key = `${b.consumerId}__${b.billingMonth}`;
    const existing = billGroups.get(key) ?? {
      consumerId: b.consumerId,
      consumerName: b.consumerName,
      billingMonth: b.billingMonth,
      ids: [],
    };
    existing.ids.push(b.billId);
    billGroups.set(key, existing);
  }
  const duplicateBills: DuplicateRecordGroup[] = [];
  for (const [key, g] of billGroups.entries()) {
    if (g.ids.length > 1) {
      duplicateBills.push({ key, ...g });
    }
  }

  return {
    seedConsumersCount: consumers.filter((c) => c.isSeed).length,
    seedReadingsCount: readings.filter((r) => r.isSeed).length,
    seedBillsCount: bills.filter((b) => b.isSeed).length,
    orphanBills,
    unlinkedReadings,
    duplicateReadings,
    duplicateBills,
    mismatchedLinks,
  };
}

// ===============================================================
// Nepali Calendar & Formatting Helpers
// ===============================================================
const NEPALI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export function toNepaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => NEPALI_DIGITS[Number(d)]);
}

export function fromNepaliDigits(value: string): string {
  return String(value).replace(/[०-९]/g, (d) => String(NEPALI_DIGITS.indexOf(d)));
}

export interface ParsedBulkConsumerRow {
  consumerCode: string;
  name: string;
  phone: string;
  ward: Ward;
  address: string;
  meterNumber: string;
  initialReading: number;
  email?: string;
}

/**
 * Parses CSV / TSV lines of consumers:
 * Format: consumerCode, name, phone, wardOrAddress, meterNumber, initialReading, [email]
 * Also accepts Devanagari digits and Ward 10/11 strings like "अर्जुनधारा-१०" or "10".
 */
export function parseBulkConsumerRows(rawText: string): {
  rows: ParsedBulkConsumerRow[];
  errors: string[];
} {
  const rows: ParsedBulkConsumerRow[] = [];
  const errors: string[] = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (i === 0 && (line.includes('ग्राहक') || line.toLowerCase().includes('consumercode'))) {
      continue;
    }
    const sep = line.includes('\t') ? '\t' : ',';
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 5) {
      errors.push(`पंक्ति ${toNepaliDigits(i + 1)}: कम्तीमा ५ स्तम्भ आवश्यक छ (कोड, नाम, फोन, वडा/ठेगाना, मिटर नं., [अघिल्लो युनिट])`);
      continue;
    }
    const [rawCode, rawName, rawPhone, rawWardAddr, rawMeter, rawInit = '0', rawEmail = ''] = cols;
    const asciiWard = fromNepaliDigits(rawWardAddr);
    const ward: Ward | null = asciiWard.includes('11') ? '11' : asciiWard.includes('10') ? '10' : null;
    if (!ward) {
      errors.push(`पंक्ति ${toNepaliDigits(i + 1)} (${rawCode}): वडा १० वा ११ मात्र मान्य छ ("${rawWardAddr}")`);
      continue;
    }
    const initNum = Number(fromNepaliDigits(rawInit || '0'));
    if (!Number.isFinite(initNum) || initNum < 0) {
      errors.push(`पंक्ति ${toNepaliDigits(i + 1)} (${rawCode}): अमान्य अघिल्लो युनिट ("${rawInit}")`);
      continue;
    }
    const consumerCode = rawCode.trim();
    const name = rawName.trim();
    const phone = fromNepaliDigits(rawPhone).trim() || '—';
    const meterNumber = rawMeter.trim();
    const address =
      rawWardAddr === '10' || rawWardAddr === '१०'
        ? 'अर्जुनधारा-१०'
        : rawWardAddr === '11' || rawWardAddr === '११'
          ? 'अर्जुनधारा-११'
          : rawWardAddr.trim();
    const formattedEmail = rawEmail.trim()
      ? formatConsumerEmailString(rawEmail) || DEFAULT_TESTING_EMAILS_STRING
      : DEFAULT_TESTING_EMAILS_STRING;

    if (!consumerCode || !name || !meterNumber) {
      errors.push(`पंक्ति ${toNepaliDigits(i + 1)}: कोड, नाम वा मिटर नं. खाली छ`);
      continue;
    }

    rows.push({
      consumerCode,
      name,
      phone,
      ward,
      address,
      meterNumber,
      initialReading: Math.round(initNum * 100) / 100,
      email: formattedEmail,
    });
  }

  return { rows, errors };
}

export function formatRupees(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  const formatted = num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `रु. ${toNepaliDigits(formatted)}`;
}

export function formatUnits(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  const formatted = num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return `${toNepaliDigits(formatted)} युनिट`;
}

export function formatWardLabel(ward: Ward): string {
  return ward === '11' ? 'वडा नं. ११' : 'वडा नं. १०';
}

export const BS_MONTH_OPTIONS: BsMonthOption[] = buildFiscalBsMonthOptions(
  getCurrentNepalBsMonthCode(),
);

export function formatBillingMonthLabel(code: string): string {
  const dynamic = formatBsMonthCodeLabel(code);
  if (dynamic) return dynamic.label;
  return toNepaliDigits(code);
}

export function formatNepaliDate(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const months = [
    'जनवरी',
    'फेब्रुअरी',
    'मार्च',
    'अप्रिल',
    'मे',
    'जुन',
    'जुलाई',
    'अगस्ट',
    'सेप्टेम्बर',
    'अक्टोबर',
    'नोभेम्बर',
    'डिसेम्बर',
  ];
  const cal = extractNepalAdCalendarDate(isoDate);
  if (!cal) return isoDate;
  return `${toNepaliDigits(cal.day)} ${months[cal.month - 1]} ${toNepaliDigits(cal.year)}`;
}

export function formatBsDateNepali(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const bs = adIsoToBsDate(isoDate);
  if (bs) return bs.labelNepali;
  return formatNepaliDate(isoDate);
}

export function formatDualNepaliDate(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const bs = adIsoToBsDate(isoDate);
  const adLabel = formatNepaliDate(isoDate);
  if (bs) return `${bs.labelNepali} (${adLabel})`;
  return adLabel;
}

export function csvEscape(value: string | number | null | undefined): string {
  const s = String(value ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

export function getTodayIsoDate(): string {
  return getNepalTodayIsoDate();
}

export interface TenderChangeBreakdown {
  payableAmount: number;
  tenderedAmount: number;
  changeReturnAmount: number;
  remainingDueAmount: number;
  isSufficient: boolean;
}

export function computeTenderChangeBreakdown(
  payableAmount: number,
  rawTendered: number,
): TenderChangeBreakdown {
  const payable = Number.isFinite(payableAmount) ? Math.max(0, Math.round(payableAmount * 100) / 100) : 0;
  const tendered =
    Number.isFinite(rawTendered) && rawTendered >= 0 ? Math.round(rawTendered * 100) / 100 : 0;
  const changeReturnAmount =
    tendered >= payable ? Math.round((tendered - payable) * 100) / 100 : 0;
  const remainingDueAmount =
    tendered < payable ? Math.round((payable - tendered) * 100) / 100 : 0;

  return {
    payableAmount: payable,
    tenderedAmount: tendered,
    changeReturnAmount,
    remainingDueAmount,
    isSufficient: tendered >= payable,
  };
}

export function buildQuickAmountOptions(payableAmount: number): number[] {
  const payable = Number.isFinite(payableAmount) ? Math.max(0, Math.round(payableAmount * 100) / 100) : 0;
  if (payable <= 0) return [];
  const standardNotes = [150, 200, 300, 500, 1000, 1500, 2000, 5000];
  const higher = standardNotes.filter((n) => n > payable).slice(0, 3);
  return Array.from(new Set([payable, ...higher])).sort((a, b) => a - b);
}

export function getConsumerPayableBills(
  allBills: BillRecord[],
  consumerId: string,
): BillRecord[] {
  return allBills
    .filter(
      (b) =>
        b.consumerId === consumerId &&
        !b.isVoided &&
        b.status === 'बाँकी' &&
        !b.settledByBillId &&
        !findSettlingParentBill(b, allBills),
    )
    .sort((a, b) => b.billingMonth.localeCompare(a.billingMonth));
}

