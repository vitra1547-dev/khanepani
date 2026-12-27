export type Ward = '10' | '11';

export type BillStatus = 'बाँकी' | 'बुझाइएको' | 'रद्द';

export type PaymentMethod = 'नगद' | 'बैंक' | 'ई-सेवा' | 'खल्ती' | 'QR';

export type UserRole = 'admin' | 'operator' | 'auditor';

export type AdjustmentType = 'CREDIT_NOTE' | 'DEBIT_ADJUSTMENT' | 'REVERSAL';

export type AdjustmentStatus = 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED';

export type AccountCategory = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export type EmailDeliveryStatus = 'SENT' | 'FAILED' | 'NO_EMAIL';

export type JournalSourceType =
  | 'BILL_GENERATION'
  | 'PAYMENT'
  | 'ADJUSTMENT'
  | 'EXPENSE'
  | 'BANK_DEPOSIT'
  | 'REVERSAL';

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export interface OrganizationSettings {
  organizationName: string;
  address: string;
  fiscalYear: string; // e.g., "2083/84 (साउन–असार)"
  lockedMonths: string[]; // BS months YYYY-MM e.g. ["2083-06"]
  updatedAt: string;
  updatedByUid: string;
}

export interface ConsumerRecord {
  id: string;
  consumerCode: string;
  name: string;
  meterNumber: string;
  ward: Ward;
  address: string;
  phone: string;
  email?: string;
  connectionDate: string;
  initialReading?: number;
  active: boolean;
  isSeed: boolean;
  isVoided: boolean;
  createdByUid: string;
  createdAt: string;
  updatedAt?: string;
}

export type MeterCondition =
  | 'सामान्य'
  | 'घर बन्द/ताला लागेको'
  | 'कुकुर छोडिएको'
  | 'मिटर बिग्रिएको';

export interface MeterReadingRecord {
  readingId: string;
  consumerId: string;
  consumerName: string;
  meterNumber: string;
  ward: Ward;
  billingMonth: string; // YYYY-MM BS, e.g. "2083-09"
  readingDate: string; // ISO YYYY-MM-DD
  previousReading: number;
  currentReading: number;
  consumedUnits: number;
  linkedBillNo: string; // Deterministic billId
  meterCondition?: MeterCondition;
  remarks?: string;
  isSeed: boolean;
  isVoided: boolean;
  createdByUid: string;
  createdAt: string;
}

export interface BillRecord {
  billId: string; // Deterministic: {consumerId}_{year}_{month}
  billNo: string;
  linkedReadingId: string;
  readingId: string;
  consumerId: string;
  consumerName: string;
  meterNumber: string;
  ward: Ward;
  address: string;
  billingMonth: string; // YYYY-MM BS
  billingYear: string; // YYYY BS
  billingMonthNum: string; // MM BS
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  previousReading: number;
  currentReading: number;
  consumedUnits: number;
  minCharge: number; // Mandatory रु. 150 (<= 6 units)
  extraUnits: number;
  extraCharge: number; // extraUnits * रु. 25
  arrears: number; // Prior unpaid amount snapshot
  arrearsUnits: number; // Prior unpaid units snapshot
  discount: number;
  estimatedAmount: number; // Strictly current month charge = minCharge + extraCharge
  totalPayable: number; // Snapshot = max(0, estimatedAmount + arrears - discount)
  settledAmount?: number; // Effective payable incl. approved adjustments at payment time
  paidAmount: number;
  status: BillStatus;
  settledByBillId?: string; // Newer bill ID that settled this bill via FIFO arrears
  settledAt?: string; // ISO timestamp when FIFO-settled by newer bill
  paymentDate?: string; // Mandatory on paid (YYYY-MM-DD)
  paidAt?: string; // Mandatory ISO timestamp on paid
  paymentMethod?: PaymentMethod;
  receiptNo?: string;
  printCount: number;
  billEmailStatus?: EmailDeliveryStatus;
  billEmailSentAt?: string;
  billEmailSentTo?: string;
  billEmailMessageId?: string;
  billEmailError?: string;
  receiptEmailStatus?: EmailDeliveryStatus;
  receiptEmailSentAt?: string;
  receiptEmailSentTo?: string;
  receiptEmailMessageId?: string;
  receiptEmailError?: string;
  isLocked: boolean;
  isSeed: boolean;
  isVoided: boolean;
  createdByUid: string;
  createdAt: string;
}

export interface BillAdjustmentRecord {
  id: string;
  billId: string;
  consumerId: string;
  consumerName: string;
  ward: Ward;
  billingMonth: string;
  type: AdjustmentType;
  amount: number;
  reason: string;
  status: AdjustmentStatus;
  requestedByUid: string;
  requestedByEmail: string;
  approvedByUid?: string;
  approvedByEmail?: string;
  decisionNote?: string;
  createdAt: string;
  decidedAt?: string;
}

export interface ChartOfAccount {
  code: string;
  nameNe: string;
  nameEn: string;
  category: AccountCategory;
  normalBalance: 'DR' | 'CR';
}

export interface JournalLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo?: string;
}

export interface JournalEntryRecord {
  id: string;
  entryDate: string;
  billingMonth: string;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  lines: JournalLine[];
  totalDebit: number;
  totalCredit: number;
  isSeed: boolean;
  isVoided: boolean;
  createdByUid: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt: string;
}

export interface MonthlyCap {
  billingMonth: string;
  consumedUnits: number;
  billedAmount: number; // चालु महिनाको शुल्क (currentMonthCharge)
  arrearsAmount: number; // अघिल्लो महिनाको बक्यौता (previousArrearsAmount)
  collectibleAmount: number; // कुल असुलनीय रकम (totalCollectibleAmount)
  collectedAmount: number; // NEVER reduced by laterCollectedBills
  currentMonthCollected?: number; // चालु महिनाको शुल्क बापत उठेको हिस्सा
}

export interface DailyActivitySummary {
  date: string;
  readingsCount: number;
  consumedUnits: number;
  billedAmount: number;
  dayArrearsAmount: number;
  dayCollectibleAmount: number;
  collectedTodayAmount: number;
  collectedCurrentMonthAmount: number;
  collectedArrearsInMonthAmount: number;
  laterCollectedAmount: number;
  cappedConsumedUnits: number;
  cappedBilledAmount: number;
  cappedCollectedAmount: number;
  capApplied: boolean;
}

export interface ReadingMonthStats {
  billingMonth: string;
  totalHouseholds: number;
  readOrBilledHouseholds: number;
  remainingHouseholds: number;
  totalConsumedUnits: number;
  currentMonthCharge: number; // Sum of estimatedAmount (never inflated by arrears)
  previousArrearsAmount: number; // Deduplicated linked arrears
  previousArrearsUnits: number;
  totalDiscount: number;
  approvedCreditNotes: number;
  approvedDebitAdjustments: number;
  totalCollectibleAmount: number; // current + previous - discount - credit + debit
  collectedAmount: number;
  currentMonthCollected: number;
  pendingAmount: number;
}

export interface EffectiveBillTotals {
  estimatedAmount: number; // Current charge only
  arrears: number;
  discount: number;
  approvedCredit: number;
  approvedDebit: number;
  effectivePayable: number; // max(0, estimatedAmount + arrears - discount - approvedCredit + approvedDebit)
  paidAmount: number;
  remainingDue: number;
}

export type AtomicBillResult =
  | {
      status: 'ALREADY_GENERATED';
      message: string;
      bill: BillRecord;
    }
  | {
      status: 'CREATED';
      message: string;
      bill: BillRecord;
      reading: MeterReadingRecord;
    };

export interface AgingBucketRow {
  consumerId: string;
  consumerName: string;
  ward: Ward;
  current0to30: number;
  days31to60: number;
  days61to90: number;
  over90: number;
  totalDue: number;
}

export interface DuplicateRecordGroup {
  key: string;
  consumerId: string;
  consumerName: string;
  billingMonth: string;
  ids: string[];
}

export interface MismatchedLinkDetail {
  billId: string;
  readingId: string;
  consumerName: string;
  billingMonth: string;
  reasons: string[];
}

export interface OrphanAndSeedReport {
  seedConsumersCount: number;
  seedReadingsCount: number;
  seedBillsCount: number;
  orphanBills: BillRecord[];
  unlinkedReadings: MeterReadingRecord[];
  duplicateReadings: DuplicateRecordGroup[];
  duplicateBills: DuplicateRecordGroup[];
  mismatchedLinks: MismatchedLinkDetail[];
}

export interface MonthlyBillPaymentSummary {
  billingMonth: string;
  totalHouseholds: number;
  billedHouseholds: number;
  remainingHouseholds: number;
  totalBillsCount: number;
  paidBillsCount: number;
  unpaidBillsCount: number;
  fifoSettledCount: number;
  voidedBillsCount: number;
  consumedUnits: number;
  currentMonthCharge: number;
  previousArrearsAmount: number;
  previousArrearsUnits: number;
  totalDiscount: number;
  approvedCreditNotes: number;
  approvedDebitAdjustments: number;
  totalCollectibleAmount: number;
  collectedAmount: number;
  currentMonthCollected: number;
  collectedArrearsAmount: number;
  pendingAmount: number;
  collectionRatePercent: number;
}

export type BillPdfDocumentKind = 'BILL' | 'RECEIPT';

export interface BillPdfFeeRow {
  label: string;
  amountText: string;
  tone?: 'normal' | 'caution' | 'positive' | 'danger' | 'bold';
}

export interface BillPdfDocumentData {
  kind: BillPdfDocumentKind;
  filename: string;
  organizationName: string;
  organizationAddress: string;
  documentTitle: string;
  documentBadge: string;
  billId: string;
  billingMonthLabel: string;
  issueDateLabel: string;
  consumerName: string;
  consumerId: string;
  wardLabel: string;
  meterNumber: string;
  address: string;
  previousReadingText: string;
  currentReadingText: string;
  consumedUnitsText: string;
  feeRows: BillPdfFeeRow[];
  effectivePayableText: string;
  paidAmountText: string;
  statusText: string;
  receiptNo?: string;
  paymentDateLabel?: string;
  paymentMethod?: string;
  settledByBillId?: string;
  isDuplicateCopy: boolean;
  printCount: number;
}
