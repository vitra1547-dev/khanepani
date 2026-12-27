import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { buildExplicitSeedSamples } from '../data/seedSamples';
import type {
  AdjustmentType,
  AdminUserRecord,
  AtomicBillResult,
  AuditLogRecord,
  BillAdjustmentRecord,
  BillPdfDocumentKind,
  BillRecord,
  ConsumerRecord,
  EmailDeliveryStatus,
  JournalEntryRecord,
  MeterCondition,
  MeterReadingRecord,
  OrganizationSettings,
  PaymentMethod,
  UserRole,
  Ward,
} from '../types/water';
import {
  buildAdjustmentJournal,
  buildBankDepositJournal,
  buildBillGenerationJournal,
  buildExpenseWithTdsJournal,
  buildPaymentJournal,
  isPeriodLocked,
} from '../utils/accounting';
import {
  sanitizeBillForInitialCreate,
  sanitizeConsumerForImport,
  sanitizeJournalForImport,
  sanitizePendingAdjustmentForImport,
  sanitizeReadingForImport,
  type WaterBackupPayload,
} from '../utils/backup';
import {
  DEFAULT_TESTING_EMAILS_STRING,
  TESTING_CONSUMER_EMAILS,
  formatConsumerEmailString,
  parseConsumerEmailList,
} from '../utils/gmailMime';
import {
  ALREADY_GENERATED_MESSAGE,
  ALLOWED_WARDS,
  DEFAULT_FISCAL_YEAR,
  WATER_ORG_ADDRESS,
  WATER_ORG_NAME,
  applyLaterPayment,
  buildDeterministicBillId,
  calculateWaterBill,
  computeEffectiveBillTotals,
  computeFifoPriorBillsToSettle,
  filterValidLinkedBills,
  findSettlingParentBill,
  getPreviousWaterReading,
  getPriorArrearsForConsumer,
  parseBillingMonthParts,
  validateMeterReading,
  type ParsedBulkConsumerRow,
} from '../utils/waterBilling';
import { OperationType, db, handleFirestoreError } from './firebase';

/** Remove undefined keys so Firestore rules strict keys().hasOnly() always succeeds. */
function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function makeAuditLog(params: {
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actorUid: string;
  actorEmail: string;
  createdAt: string;
}): AuditLogRecord {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return {
    id: `AUD_${Date.now()}_${rand}`,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId,
    summary: params.summary.slice(0, 390),
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    createdAt: params.createdAt,
  };
}

/**
 * Applies strict 1-to-1 reading linkage check before exposing bills & adjustments to UI.
 */
export function cacheFirestoreBillsAndAdjustments(
  rawBills: BillRecord[],
  readings: MeterReadingRecord[],
  rawAdjustments: BillAdjustmentRecord[],
): { bills: BillRecord[]; adjustments: BillAdjustmentRecord[]; droppedOrphanCount: number } {
  const validBills = filterValidLinkedBills(rawBills, readings);
  const validBillIds = new Set(validBills.map((b) => b.billId));
  const validAdjustments = rawAdjustments.filter(
    (a) => ALLOWED_WARDS.includes(a.ward) && (!a.billId || validBillIds.has(a.billId)),
  );
  return {
    bills: validBills,
    adjustments: validAdjustments,
    droppedOrphanCount: rawBills.length - validBills.length,
  };
}

// ===============================================================
// Realtime Subscriptions (Auth-gated, Ward-scoped, Bounded limit)
// ===============================================================
export function subscribeSettings(
  onData: (settings: OrganizationSettings) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const ref = doc(db, 'settings', 'main');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as OrganizationSettings);
      } else {
        onData({
          organizationName: WATER_ORG_NAME,
          address: WATER_ORG_ADDRESS,
          fiscalYear: DEFAULT_FISCAL_YEAR,
          lockedMonths: [],
          updatedAt: new Date().toISOString(),
          updatedByUid: 'system',
        });
      }
    },
    (error) => {
      onError(error);
    },
  );
}

export function subscribeConsumers(
  onData: (items: ConsumerRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'consumers'), where('ward', 'in', ['10', '11']), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as ConsumerRecord)
        .sort((a, b) => a.consumerCode.localeCompare(b.consumerCode));
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeMeterReadings(
  onData: (items: MeterReadingRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'meterReadings'), where('ward', 'in', ['10', '11']), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as MeterReadingRecord)
        .sort((a, b) => b.readingDate.localeCompare(a.readingDate));
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeBills(
  onData: (items: BillRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'bills'), where('ward', 'in', ['10', '11']), limit(1000));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as BillRecord)
        .sort((a, b) => {
          if (a.billingMonth !== b.billingMonth) return b.billingMonth.localeCompare(a.billingMonth);
          return b.issueDate.localeCompare(a.issueDate);
        });
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeAdjustments(
  onData: (items: BillAdjustmentRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'billAdjustments'), where('ward', 'in', ['10', '11']), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as BillAdjustmentRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeJournalEntries(
  onData: (items: JournalEntryRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'journalEntries'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as JournalEntryRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeAuditLogs(
  onData: (items: AuditLogRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'auditLogs'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data() as AuditLogRecord)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(rows);
    },
    (error) => onError(error),
  );
}

export function subscribeAdmins(
  onData: (items: AdminUserRecord[]) => void,
  onError: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'admins'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as AdminUserRecord));
    },
    (error) => onError(error),
  );
}

export async function fetchMyAdminProfile(uid: string): Promise<AdminUserRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists() ? (snap.data() as AdminUserRecord) : null;
  } catch {
    return null;
  }
}

// ===============================================================
// Consumer CRUD (Ward 10 & 11 only, Soft-Delete only)
// ===============================================================
export async function createConsumer(params: {
  id?: string;
  consumerCode: string;
  name: string;
  meterNumber: string;
  ward: Ward;
  address: string;
  phone: string;
  email?: string;
  connectionDate: string;
  initialReading?: number;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (!ALLOWED_WARDS.includes(params.ward)) {
    throw new Error('वडा १० वा ११ मात्र चयन गर्न मिल्छ।');
  }
  const nowIso = new Date().toISOString();
  const id = (params.id || params.consumerCode || `CUST_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanInitial =
    typeof params.initialReading === 'number' && Number.isFinite(params.initialReading) && params.initialReading >= 0
      ? Math.round(params.initialReading * 100) / 100
      : undefined;
  const cleanEmail =
    formatConsumerEmailString(params.email).slice(0, 240) || DEFAULT_TESTING_EMAILS_STRING;
  const record: ConsumerRecord = stripUndefined({
    id,
    consumerCode: params.consumerCode.trim(),
    name: params.name.trim(),
    meterNumber: params.meterNumber.trim(),
    ward: params.ward,
    address: params.address.trim(),
    phone: params.phone.trim(),
    email: cleanEmail,
    connectionDate: params.connectionDate,
    initialReading: cleanInitial,
    active: true,
    isSeed: false,
    isVoided: false,
    createdByUid: params.actorUid,
    createdAt: nowIso,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'consumers', id), record);
    const audit = makeAuditLog({
      action: 'CONSUMER_CREATED',
      entityType: 'consumers',
      entityId: id,
      summary: `नयाँ उपभोक्ता दर्ता: ${record.name} (वडा ${record.ward})`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `consumers/${id}`);
  }
}

export async function updateConsumer(
  existing: ConsumerRecord,
  patch: Pick<ConsumerRecord, 'name' | 'meterNumber' | 'ward' | 'address' | 'phone' | 'email' | 'connectionDate' | 'active' | 'initialReading'>,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  if (!ALLOWED_WARDS.includes(patch.ward)) {
    throw new Error('वडा १० वा ११ मात्र चयन गर्न मिल्छ।');
  }
  const nowIso = new Date().toISOString();
  const cleanInitial =
    typeof patch.initialReading === 'number' && Number.isFinite(patch.initialReading) && patch.initialReading >= 0
      ? Math.round(patch.initialReading * 100) / 100
      : undefined;
  const cleanEmail =
    patch.email !== undefined ? formatConsumerEmailString(patch.email).slice(0, 240) : undefined;
  try {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'consumers', existing.id),
      stripUndefined({
        name: patch.name.trim(),
        meterNumber: patch.meterNumber.trim(),
        ward: patch.ward,
        address: patch.address.trim(),
        phone: patch.phone.trim(),
        email: cleanEmail,
        connectionDate: patch.connectionDate,
        initialReading: cleanInitial,
        active: patch.active,
        updatedAt: nowIso,
      }),
    );
    const audit = makeAuditLog({
      action: 'CONSUMER_UPDATED',
      entityType: 'consumers',
      entityId: existing.id,
      summary: `उपभोक्ता विवरण अद्यावधिक: ${patch.name}`,
      actorUid,
      actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `consumers/${existing.id}`);
  }
}

export async function importConsumersBatch(params: {
  rows: readonly ParsedBulkConsumerRow[];
  existingConsumers: ConsumerRecord[];
  connectionDate: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ createdCount: number; skippedCount: number }> {
  const existingIds = new Set(params.existingConsumers.map((c) => c.id.toUpperCase()));
  const existingCodes = new Set(params.existingConsumers.map((c) => c.consumerCode.trim().toUpperCase()));
  const existingMeters = new Set(params.existingConsumers.map((c) => c.meterNumber.trim().toUpperCase()));

  const toCreate: ConsumerRecord[] = [];
  let skippedCount = 0;
  const nowIso = new Date().toISOString();

  for (const row of params.rows) {
    if (!ALLOWED_WARDS.includes(row.ward)) {
      skippedCount += 1;
      continue;
    }
    const cleanId = row.consumerCode.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const codeUpper = row.consumerCode.trim().toUpperCase();
    const meterUpper = row.meterNumber.trim().toUpperCase();

    if (
      !cleanId ||
      existingIds.has(cleanId.toUpperCase()) ||
      existingCodes.has(codeUpper) ||
      existingMeters.has(meterUpper)
    ) {
      skippedCount += 1;
      continue;
    }

    existingIds.add(cleanId.toUpperCase());
    existingCodes.add(codeUpper);
    existingMeters.add(meterUpper);

    toCreate.push(
      stripUndefined({
        id: cleanId,
        consumerCode: row.consumerCode.trim(),
        name: row.name.trim(),
        meterNumber: row.meterNumber.trim(),
        ward: row.ward,
        address: row.address.trim() || `अर्जुनधारा-${row.ward}`,
        phone: row.phone.trim() || '—',
        email: formatConsumerEmailString(row.email) || DEFAULT_TESTING_EMAILS_STRING,
        connectionDate: params.connectionDate,
        initialReading: Math.max(0, Math.round((row.initialReading || 0) * 100) / 100),
        active: true,
        isSeed: false,
        isVoided: false,
        createdByUid: params.actorUid,
        createdAt: nowIso,
      }),
    );
  }

  if (toCreate.length === 0) {
    return { createdCount: 0, skippedCount };
  }

  let currentPath = `consumers/${toCreate[0].id}`;
  try {
    const CHUNK_SIZE = 200;
    for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
      const chunk = toCreate.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const rec of chunk) {
        currentPath = `consumers/${rec.id}`;
        batch.set(doc(db, 'consumers', rec.id), rec);
      }
      if (i + CHUNK_SIZE >= toCreate.length) {
        const audit = makeAuditLog({
          action: 'CONSUMER_BULK_IMPORTED',
          entityType: 'consumers',
          entityId: `${toCreate[0].id}..${toCreate[toCreate.length - 1].id}`,
          summary: `सामूहिक उपभोक्ता आयात: ${toCreate.length} नयाँ दर्ता (${skippedCount} पहिले नै विद्यमान)`,
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          createdAt: nowIso,
        });
        batch.set(doc(db, 'auditLogs', audit.id), audit);
      }
      await batch.commit();
    }
    return { createdCount: toCreate.length, skippedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, currentPath);
  }
}

export async function bulkAssignTestingEmailsToConsumers(params: {
  consumers: ConsumerRecord[];
  actorUid: string;
  actorEmail: string;
}): Promise<number> {
  const targets = params.consumers.filter((c) => {
    if (c.isVoided || !ALLOWED_WARDS.includes(c.ward)) return false;
    const currentEmails = parseConsumerEmailList(c.email);
    const hasAllFour = TESTING_CONSUMER_EMAILS.every((em) => currentEmails.includes(em));
    return !hasAllFour || formatConsumerEmailString(c.email) !== DEFAULT_TESTING_EMAILS_STRING;
  });

  if (targets.length === 0) return 0;

  const nowIso = new Date().toISOString();
  let currentPath = `consumers/${targets[0].id}`;
  try {
    const CHUNK_SIZE = 200;
    for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
      const chunk = targets.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const c of chunk) {
        currentPath = `consumers/${c.id}`;
        batch.update(doc(db, 'consumers', c.id), {
          email: DEFAULT_TESTING_EMAILS_STRING,
          updatedAt: nowIso,
        });
      }
      if (i + CHUNK_SIZE >= targets.length) {
        const audit = makeAuditLog({
          action: 'CONSUMER_BULK_EMAIL_ASSIGNED',
          entityType: 'consumers',
          entityId: 'bulk_testing_emails',
          summary: `${targets.length} जना उपभोक्तामा ४ वटा परीक्षण इमेल ठेगाना एकमुष्ट राखियो।`,
          actorUid: params.actorUid,
          actorEmail: params.actorEmail,
          createdAt: nowIso,
        });
        batch.set(doc(db, 'auditLogs', audit.id), audit);
      }
      await batch.commit();
    }
    return targets.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, currentPath);
  }
}

export async function softVoidConsumer(
  consumer: ConsumerRecord,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'consumers', consumer.id), {
      isVoided: true,
      active: false,
      updatedAt: nowIso,
    });
    const audit = makeAuditLog({
      action: 'CONSUMER_VOIDED',
      entityType: 'consumers',
      entityId: consumer.id,
      summary: `उपभोक्ता निष्क्रिय/रद्द (Soft-Delete): ${consumer.name}`,
      actorUid,
      actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `consumers/${consumer.id}`);
  }
}

// ===============================================================
// Atomic Transaction: Meter Reading + Deterministic Bill + Journal + Audit
// ===============================================================
export async function generateReadingAndBillAtomic(params: {
  consumer: ConsumerRecord;
  billingMonth: string;
  readingDate: string;
  previousReading: number;
  currentReading: number;
  discount?: number;
  meterCondition?: MeterCondition;
  remarks?: string;
  allBills: BillRecord[];
  allAdjustments: BillAdjustmentRecord[];
  lockedMonths: string[];
  actorUid: string;
  actorEmail: string;
}): Promise<AtomicBillResult> {
  if (isPeriodLocked(params.billingMonth, params.lockedMonths)) {
    throw new Error(`महिना ${params.billingMonth} लक भइसकेको छ। नयाँ बिल जारी गर्न मिल्दैन।`);
  }

  const readError = validateMeterReading(params.previousReading, params.currentReading);
  if (readError) throw new Error(readError);

  const billId = buildDeterministicBillId(params.consumer.id, params.billingMonth);
  const readingId = `RD_${billId}`;
  const { year, monthNum } = parseBillingMonthParts(params.billingMonth);
  const billRef = doc(db, 'bills', billId);
  const readingRef = doc(db, 'meterReadings', readingId);
  const nowIso = new Date().toISOString();

  const prior = getPriorArrearsForConsumer(
    params.allBills,
    params.allAdjustments,
    params.consumer.id,
    params.billingMonth,
  );
  const consumedUnits = Math.round((params.currentReading - params.previousReading) * 100) / 100;
  const calc = calculateWaterBill(consumedUnits);
  const discount = Math.max(0, Math.round((params.discount ?? 0) * 100) / 100);
  const totalPayable = Math.max(0, Math.round((calc.estimatedAmount + prior.arrearsAmount - discount) * 100) / 100);
  const cleanRemarks = params.remarks?.trim().slice(0, 200) || undefined;
  const meterCondition: MeterCondition = params.meterCondition ?? 'सामान्य';

  const readingRecord: MeterReadingRecord = stripUndefined({
    readingId,
    consumerId: params.consumer.id,
    consumerName: params.consumer.name,
    meterNumber: params.consumer.meterNumber,
    ward: params.consumer.ward,
    billingMonth: params.billingMonth,
    readingDate: params.readingDate,
    previousReading: params.previousReading,
    currentReading: params.currentReading,
    consumedUnits,
    linkedBillNo: billId,
    meterCondition,
    remarks: cleanRemarks,
    isSeed: false,
    isVoided: false,
    createdByUid: params.actorUid,
    createdAt: nowIso,
  });

  const billRecord: BillRecord = {
    billId,
    billNo: billId,
    linkedReadingId: readingId,
    readingId,
    consumerId: params.consumer.id,
    consumerName: params.consumer.name,
    meterNumber: params.consumer.meterNumber,
    ward: params.consumer.ward,
    address: params.consumer.address,
    billingMonth: params.billingMonth,
    billingYear: year,
    billingMonthNum: monthNum,
    issueDate: params.readingDate,
    dueDate: params.readingDate,
    previousReading: params.previousReading,
    currentReading: params.currentReading,
    consumedUnits,
    minCharge: calc.minCharge,
    extraUnits: calc.extraUnits,
    extraCharge: calc.extraCharge,
    arrears: prior.arrearsAmount,
    arrearsUnits: prior.arrearsUnits,
    discount,
    estimatedAmount: calc.estimatedAmount,
    totalPayable,
    paidAmount: 0,
    status: 'बाँकी',
    printCount: 0,
    isLocked: true,
    isSeed: false,
    isVoided: false,
    createdByUid: params.actorUid,
    createdAt: nowIso,
  };

  const journal = buildBillGenerationJournal(billRecord, params.actorUid, nowIso);
  const conditionSuffix = meterCondition !== 'सामान्य' ? ` [${meterCondition}]` : '';
  const audit = makeAuditLog({
    action: 'BILL_GENERATED',
    entityType: 'bills',
    entityId: billId,
    summary: `${params.consumer.name} (${params.billingMonth}): ${consumedUnits} युनिट, चालु रु. ${calc.estimatedAmount}, बक्यौता रु. ${prior.arrearsAmount}${conditionSuffix}`,
    actorUid: params.actorUid,
    actorEmail: params.actorEmail,
    createdAt: nowIso,
  });

  let diagPath = `bills/${billId} [gen:init]`;
  let txResult: AtomicBillResult;
  const cleanReading = stripUndefined(readingRecord as unknown as Record<string, unknown>);
  const cleanBill = stripUndefined(billRecord as unknown as Record<string, unknown>);
  let wroteOrphanReading = false;
  let wroteOrphanJournal = false;
  try {
    txResult = await runTransaction(db, async (tx) => {
      const consumerRef = doc(db, 'consumers', params.consumer.id);
      const journalRef = doc(db, 'journalEntries', journal.id);
      const [existingBillSnap, consumerSnap, existingReadingSnap, existingJournalSnap] = await Promise.all([
        tx.get(billRef),
        tx.get(consumerRef),
        tx.get(readingRef),
        tx.get(journalRef),
      ]);

      if (existingBillSnap.exists()) {
        return {
          status: 'ALREADY_GENERATED' as const,
          message: ALREADY_GENERATED_MESSAGE,
          bill: existingBillSnap.data() as BillRecord,
        };
      }

      if (!consumerSnap.exists()) {
        throw new Error(`उपभोक्ता (${params.consumer.id}) क्लाउड डेटाबेसमा फेला परेन। कृपया पृष्ठ रिफ्रेस गरेर पुनः प्रयास गर्नुहोस्।`);
      }

      wroteOrphanReading = existingReadingSnap.exists();
      wroteOrphanJournal = existingJournalSnap.exists();

      diagPath = `bills/${billId} [gen:pair,rk=${Object.keys(cleanReading).length},bk=${Object.keys(cleanBill).length},ward=${params.consumer.ward},u=${consumedUnits},est=${calc.estimatedAmount},orphanR=${wroteOrphanReading},orphanJ=${wroteOrphanJournal}]`;

      // Strict atomic 1-to-1 pair: reading + bill
      tx.set(readingRef, cleanReading);
      tx.set(billRef, cleanBill);

      return {
        status: 'CREATED' as const,
        message: `बिल ${billId} सफलतापूर्वक जारी भयो।`,
        bill: billRecord,
        reading: readingRecord,
      };
    });
  } catch (txError) {
    // Fallback: try exact same atomic 1-to-1 pair via writeBatch (matches loadExplicitSeedSamples)
    const txErrMsg = txError instanceof Error ? txError.message : String(txError);
    if (txErrMsg.toLowerCase().includes('permission') || txErrMsg.toLowerCase().includes('insufficient')) {
      try {
        const pairBatch = writeBatch(db);
        pairBatch.set(readingRef, cleanReading);
        pairBatch.set(billRef, cleanBill);
        await pairBatch.commit();
        txResult = {
          status: 'CREATED',
          message: `बिल ${billId} सफलतापूर्वक जारी भयो।`,
          bill: billRecord,
          reading: readingRecord,
        };
      } catch (batchError) {
        // Fallback 2: commit meterReading first so bills rule checks exists()/get() instead of existsAfter()/getAfter()
        let readingCommitted = false;
        try {
          if (!wroteOrphanReading) {
            await setDoc(readingRef, cleanReading);
            readingCommitted = true;
          }
          await setDoc(billRef, cleanBill);
          txResult = {
            status: 'CREATED',
            message: `बिल ${billId} सफलतापूर्वक जारी भयो।`,
            bill: billRecord,
            reading: readingRecord,
          };
        } catch (seqError) {
          let readBackInfo = 'skipped';
          try {
            const rbSnap = await getDoc(readingRef);
            if (!rbSnap.exists()) {
              readBackInfo = 'missing';
            } else {
              const rd = rbSnap.data() as Record<string, unknown>;
              readBackInfo = `ok(cidEq=${rd.consumerId === cleanBill.consumerId},bmEq=${rd.billingMonth === cleanBill.billingMonth},uEq=${rd.consumedUnits === cleanBill.consumedUnits},wEq=${rd.ward === cleanBill.ward},lbEq=${rd.linkedBillNo === billId})`;
            }
          } catch (rbErr) {
            readBackInfo = `err(${rbErr instanceof Error ? rbErr.message : String(rbErr)})`;
          }

          // Roll back newly created reading so no orphan meterReading remains
          if (readingCommitted) {
            try {
              await deleteDoc(readingRef);
            } catch {
              // Keep rollback best-effort
            }
          }
          const b = cleanBill as Record<string, unknown>;
          const requiredKeys = [
            'billId', 'billNo', 'linkedReadingId', 'readingId', 'consumerId', 'consumerName',
            'meterNumber', 'ward', 'address', 'billingMonth', 'billingYear', 'billingMonthNum',
            'issueDate', 'dueDate', 'previousReading', 'currentReading', 'consumedUnits',
            'minCharge', 'extraUnits', 'extraCharge', 'arrears', 'arrearsUnits', 'discount',
            'estimatedAmount', 'totalPayable', 'paidAmount', 'status', 'printCount',
            'isLocked', 'isSeed', 'isVoided', 'createdByUid', 'createdAt',
          ];
          const allowedKeys = new Set([
            ...requiredKeys,
            'settledAmount', 'settledByBillId', 'settledAt', 'paymentDate', 'paidAt', 'paymentMethod', 'receiptNo',
            'billEmailStatus', 'billEmailSentAt', 'billEmailSentTo', 'billEmailMessageId', 'billEmailError',
            'receiptEmailStatus', 'receiptEmailSentAt', 'receiptEmailSentTo', 'receiptEmailMessageId', 'receiptEmailError',
          ]);
          const missingKeys = requiredKeys.filter((k) => !(k in b));
          const extraKeys = Object.keys(b).filter((k) => !allowedKeys.has(k));
          const ruleFails: string[] = [];
          if (missingKeys.length > 0) ruleFails.push(`missing=${missingKeys.join('|')}`);
          if (extraKeys.length > 0) ruleFails.push(`extra=${extraKeys.join('|')}`);
          if (!isValidRuleId(billId)) ruleFails.push('badBillId');
          if (!isValidRuleId(b.linkedReadingId)) ruleFails.push('badLinkedReadingId');
          if (!isValidRuleId(b.consumerId)) ruleFails.push('badConsumerId');
          if (!isValidRuleId(b.createdByUid)) ruleFails.push('badCreatedByUid');
          if (b.readingId !== b.linkedReadingId) ruleFails.push('ridMismatch');
          if (b.billId !== billId) ruleFails.push('bidMismatch');
          if (billId !== `${String(b.consumerId)}_${String(b.billingYear)}_${String(b.billingMonthNum)}`) ruleFails.push('idFmt');
          if (b.billingMonth !== `${String(b.billingYear)}-${String(b.billingMonthNum)}`) ruleFails.push('bmFmt');
          if (b.minCharge !== 150) ruleFails.push(`min=${String(b.minCharge)}`);
          if (typeof b.estimatedAmount !== 'number' || typeof b.minCharge !== 'number' || typeof b.extraCharge !== 'number' || Math.abs(b.estimatedAmount - (b.minCharge + b.extraCharge)) >= 0.01) ruleFails.push('estMath');
          if (b.status !== 'बाँकी') ruleFails.push(`status=${String(b.status)}`);
          if (b.paidAmount !== 0) ruleFails.push(`paid=${String(b.paidAmount)}`);
          if (b.isLocked !== true) ruleFails.push(`lck=${String(b.isLocked)}`);
          if (typeof b.createdAt !== 'string' || b.createdAt.length < 8 || b.createdAt.length > 40) ruleFails.push('createdAt');
          if (typeof b.issueDate !== 'string' || b.issueDate.length < 8 || b.issueDate.length > 40) ruleFails.push('issueDate');
          if (typeof b.dueDate !== 'string' || b.dueDate.length < 8 || b.dueDate.length > 40) ruleFails.push('dueDate');

          const billDiag = [
            `rc=${readingCommitted}`,
            `rb=${readBackInfo}`,
            `fails=${ruleFails.length ? ruleFails.join(';') : 'NONE'}`,
            `bk=${Object.keys(b).length}`,
            `est=${JSON.stringify(b.estimatedAmount)}`,
            `tp=${JSON.stringify(b.totalPayable)}`,
            `by=${JSON.stringify(b.billingYear)}`,
            `bmn=${JSON.stringify(b.billingMonthNum)}`,
            `cat=${typeof b.createdAt === 'string' ? b.createdAt.length : -1}`,
            `iss=${JSON.stringify(b.issueDate)}`,
          ].join(',');
          const seqMsg = seqError instanceof Error ? seqError.message : String(seqError);
          handleFirestoreError(
            batchError,
            OperationType.WRITE,
            `${diagPath} [tx+batch+seq failed: ${seqMsg}] {${billDiag}}`,
          );
        }
      }
    } else {
      handleFirestoreError(txError, OperationType.WRITE, diagPath);
    }
  }

  if (txResult.status === 'CREATED') {
    const journalRef = doc(db, 'journalEntries', journal.id);
    try {
      await setDoc(journalRef, journal);
    } catch (journalError) {
      handleFirestoreError(
        journalError,
        OperationType.CREATE,
        `journalEntries/${journal.id} [orphanJ=${wroteOrphanJournal}]`,
      );
    }

    try {
      await setDoc(doc(db, 'auditLogs', audit.id), audit);
    } catch (auditError) {
      handleFirestoreError(auditError, OperationType.CREATE, `auditLogs/${audit.id}`);
    }
  }

  return txResult;
}

function isValidRuleId(val: unknown): boolean {
  return typeof val === 'string' && val.length >= 1 && val.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(val);
}

function diagnosePayBillRules(params: {
  liveBill: Record<string, unknown>;
  billPatch: Record<string, unknown>;
  journal: JournalEntryRecord | null;
  audit: AuditLogRecord;
  actorUid: string;
}): string {
  const fails: string[] = [];
  const merged: Record<string, unknown> = { ...params.liveBill, ...params.billPatch };
  const reqKeys = [
    'billId', 'billNo', 'linkedReadingId', 'readingId', 'consumerId', 'consumerName',
    'meterNumber', 'ward', 'address', 'billingMonth', 'billingYear', 'billingMonthNum',
    'issueDate', 'dueDate', 'previousReading', 'currentReading', 'consumedUnits',
    'minCharge', 'extraUnits', 'extraCharge', 'arrears', 'arrearsUnits', 'discount',
    'estimatedAmount', 'totalPayable', 'paidAmount', 'status', 'printCount',
    'isLocked', 'isSeed', 'isVoided', 'createdByUid', 'createdAt',
  ];
  const allowedKeys = new Set([
    ...reqKeys,
    'settledAmount',
    'settledByBillId',
    'settledAt',
    'paymentDate',
    'paidAt',
    'paymentMethod',
    'receiptNo',
    'billEmailStatus',
    'billEmailSentAt',
    'billEmailSentTo',
    'billEmailMessageId',
    'billEmailError',
    'receiptEmailStatus',
    'receiptEmailSentAt',
    'receiptEmailSentTo',
    'receiptEmailMessageId',
    'receiptEmailError',
  ]);
  const missing = reqKeys.filter((k) => !(k in merged));
  const extra = Object.keys(merged).filter((k) => !allowedKeys.has(k));
  if (missing.length) fails.push(`miss=${missing.join(',')}`);
  if (extra.length) fails.push(`extra=${extra.join(',')}`);
  if (!isValidRuleId(merged.billId)) fails.push('billId');
  if (!isValidRuleId(merged.linkedReadingId)) fails.push('linkedReadingId');
  if (merged.readingId !== merged.linkedReadingId) fails.push('readingId!=linked');
  if (!isValidRuleId(merged.consumerId)) fails.push('consumerId');
  if (merged.ward !== '10' && merged.ward !== '11') fails.push(`ward=${String(merged.ward)}`);
  const bm = String(merged.billingMonth ?? '');
  if (!/^[0-9]{4}-[0-9]{2}$/.test(bm)) fails.push(`bm=${bm}`);
  if (bm !== `${String(merged.billingYear ?? '')}-${String(merged.billingMonthNum ?? '')}`) fails.push('bm!=y-m');
  const numNonNeg = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  for (const nk of ['previousReading', 'currentReading', 'consumedUnits', 'extraUnits', 'extraCharge', 'arrears', 'arrearsUnits', 'discount', 'estimatedAmount', 'totalPayable', 'settledAmount', 'paidAmount', 'printCount']) {
    if (!numNonNeg(merged[nk])) fails.push(`badNum:${nk}=${String(merged[nk])}`);
  }
  if (Number(merged.currentReading) < Number(merged.previousReading)) fails.push('curr<prev');
  if (Number(merged.minCharge) !== 150) fails.push(`min=${String(merged.minCharge)}`);
  if (Math.abs(Number(merged.estimatedAmount) - (Number(merged.minCharge) + Number(merged.extraCharge))) >= 0.01) {
    fails.push(`est!=min+ext(${merged.estimatedAmount}!=${Number(merged.minCharge) + Number(merged.extraCharge)})`);
  }
  if (merged.isLocked !== true) fails.push(`locked=${String(merged.isLocked)}`);
  if (typeof merged.isSeed !== 'boolean') fails.push(`isSeed=${typeof merged.isSeed}`);
  if (typeof merged.isVoided !== 'boolean') fails.push(`isVoided=${typeof merged.isVoided}`);
  if (!isValidRuleId(merged.createdByUid)) fails.push('createdByUid');
  if (typeof merged.paymentDate !== 'string' || merged.paymentDate.length < 8 || merged.paymentDate.length > 20) fails.push(`pDate=${String(merged.paymentDate)}`);
  if (typeof merged.paidAt !== 'string' || merged.paidAt.length < 10 || merged.paidAt.length > 40) fails.push(`pAt=${String(merged.paidAt)}`);
  if (typeof merged.paymentMethod !== 'string' || merged.paymentMethod.length > 40) fails.push('pMeth');
  if (typeof merged.receiptNo !== 'string' || merged.receiptNo.length > 64) fails.push('rcpNo');
  if (params.liveBill.status !== 'बाँकी') fails.push(`oldStatus=${String(params.liveBill.status)}`);
  if (params.liveBill.isVoided !== false) fails.push(`oldVoided=${String(params.liveBill.isVoided)}`);
  if (Math.abs(Number(merged.paidAmount) - Number(merged.settledAmount)) >= 0.01) fails.push('paid!=settled');
  const isStrLen = (v: unknown, min: number, max: number) => typeof v === 'string' && v.length >= min && v.length <= max;
  const isDateOrTs = (v: unknown) => isStrLen(v, 8, 40) || (typeof v === 'object' && v !== null && 'seconds' in v);
  if (!isStrLen(merged.billNo, 1, 64)) fails.push(`billNo=${String(merged.billNo).length}`);
  if (!isStrLen(merged.consumerName, 1, 160)) fails.push(`nameLen=${String(merged.consumerName).length}`);
  if (!isStrLen(merged.meterNumber, 1, 64)) fails.push(`mtrLen=${String(merged.meterNumber).length}`);
  if (!isStrLen(merged.address, 1, 200)) fails.push(`addrLen=${String(merged.address).length}`);
  if (!isStrLen(merged.issueDate, 8, 40)) fails.push(`issueDate=${String(merged.issueDate)}`);
  if (!isStrLen(merged.dueDate, 8, 40)) fails.push(`dueDate=${String(merged.dueDate)}`);
  if (!isDateOrTs(merged.createdAt)) fails.push(`createdAt=${typeof merged.createdAt}`);
  if (params.journal) {
    if (!isValidRuleId(params.journal.id)) fails.push('jeId');
    if (params.journal.createdByUid !== params.actorUid) fails.push('jeUid');
    if (params.journal.lines.length < 2 || params.journal.lines.length > 12) fails.push(`jeLines=${params.journal.lines.length}`);
    if (Math.abs(params.journal.totalDebit - params.journal.totalCredit) >= 0.01) fails.push('jeUnbal');
    if (params.journal.description.length < 1 || params.journal.description.length > 400) fails.push('jeDescLen');
    if (!isStrLen(params.journal.entryDate, 8, 40)) fails.push(`jeDate=${params.journal.entryDate}`);
    if (!/^[0-9]{4}-[0-9]{2}$/.test(params.journal.billingMonth)) fails.push(`jeBm=${params.journal.billingMonth}`);
    if (!isStrLen(params.journal.sourceId, 1, 128)) fails.push('jeSrcId');
    if (typeof params.journal.isSeed !== 'boolean') fails.push('jeSeed');
    if (typeof params.journal.isVoided !== 'boolean') fails.push('jeVoided');
    if (!isDateOrTs(params.journal.createdAt)) fails.push('jeCreatedAt');
    if (typeof params.journal.totalDebit !== 'number' || params.journal.totalDebit <= 0) fails.push(`jeDr=${params.journal.totalDebit}`);
    if (typeof params.journal.totalCredit !== 'number' || params.journal.totalCredit <= 0) fails.push(`jeCr=${params.journal.totalCredit}`);
  }
  if (!isValidRuleId(params.audit.id)) fails.push('audId');
  if (params.audit.actorUid !== params.actorUid) fails.push('audUid');
  if (!isStrLen(params.audit.action, 1, 80)) fails.push('audAct');
  if (!isStrLen(params.audit.entityType, 1, 64)) fails.push('audET');
  if (!isStrLen(params.audit.entityId, 1, 128)) fails.push('audEId');
  if (!isStrLen(params.audit.actorEmail, 1, 200)) fails.push('audEmail');
  if (!isDateOrTs(params.audit.createdAt)) fails.push('audCreatedAt');
  if (params.audit.summary.length < 1 || params.audit.summary.length > 400) fails.push('audSumLen');
  return `k=${Object.keys(params.liveBill).length}->${Object.keys(merged).length},patch=${Object.keys(params.billPatch).join('|')},fails=${fails.length ? fails.join(';') : 'NONE'}`;
}

// ===============================================================
// Atomic Transaction: Single Payment Lock (बाँकी -> बुझाइएको) + FIFO Sub-Ledger Settlement
// ===============================================================
export async function payBillAtomic(params: {
  bill: BillRecord;
  allBills?: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  paymentDate: string;
  paidAt: string;
  paymentMethod: PaymentMethod;
  lockedMonths: string[];
  actorUid: string;
  actorEmail: string;
}): Promise<BillRecord> {
  if (isPeriodLocked(params.bill.billingMonth, params.lockedMonths)) {
    throw new Error(`महिना ${params.bill.billingMonth} लक भइसकेको छ। भुक्तानी प्रविष्ट गर्न मिल्दैन।`);
  }
  if (params.bill.settledByBillId) {
    throw new Error(
      `यो बिल अर्को बिल (${params.bill.settledByBillId}) को FIFO बक्यौता मिलानबाट पहिले नै फरछ्यौट भइसकेको छ। दोहोरो भुक्तानी गर्न मिल्दैन।`,
    );
  }
  if (params.allBills) {
    const parent = findSettlingParentBill(params.bill, params.allBills);
    if (parent) {
      throw new Error(
        `यो बिलको बक्यौता पछिल्लो भुक्तानी भएको बिल (${parent.billId}) मा पहिले नै समेटिइसकेको छ। दोहोरो भुक्तानी गर्न मिल्दैन।`,
      );
    }
  }

  const candidatePriorIds = (params.allBills ?? [])
    .filter(
      (b) =>
        b.billId !== params.bill.billId &&
        b.consumerId === params.bill.consumerId &&
        b.billingMonth < params.bill.billingMonth &&
        !b.isVoided &&
        b.status === 'बाँकी' &&
        !b.settledByBillId,
    )
    .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth))
    .map((b) => b.billId);

  const receiptNo = `RCP-${params.bill.billId}-${Date.now().toString().slice(-5)}`;
  const billRef = doc(db, 'bills', params.bill.billId);
  const nowIso = new Date().toISOString();

  let diagPath = `bills/${params.bill.billId} [pay:init]`;
  try {
    return await runTransaction(db, async (tx) => {
      // Read main bill + all candidate prior unpaid bills BEFORE any writes
      const snap = await tx.get(billRef);
      if (!snap.exists()) {
        throw new Error('बिल फेला परेन।');
      }
      const priorSnaps = await Promise.all(
        candidatePriorIds.map((pid) => tx.get(doc(db, 'bills', pid))),
      );
      const livePriorBills = priorSnaps
        .filter((ps) => ps.exists())
        .map((ps) => ps.data() as BillRecord);

      const rawBill = snap.data() as Record<string, unknown>;
      const liveBill = rawBill as unknown as BillRecord;
      const result = applyLaterPayment(
        liveBill,
        params.adjustments,
        params.paymentDate,
        params.paidAt,
        params.paymentMethod,
        receiptNo,
      );
      if (!result.ok || !result.updatedBill) {
        throw new Error(result.error || 'भुक्तानी प्रक्रिया असफल भयो।');
      }

      const updated = result.updatedBill;
      const eff = computeEffectiveBillTotals(liveBill, params.adjustments);
      const settledRounded = Math.round((updated.settledAmount ?? updated.paidAmount) * 100) / 100;
      const paidRounded = Math.round(updated.paidAmount * 100) / 100;

      const billPatch = stripUndefined({
        status: 'बुझाइएको',
        settledAmount: settledRounded,
        paidAmount: paidRounded,
        paymentDate: updated.paymentDate,
        paidAt: updated.paidAt,
        paymentMethod: updated.paymentMethod,
        receiptNo: updated.receiptNo,
      });

      const fifoPriorsToSettle = computeFifoPriorBillsToSettle(
        liveBill,
        livePriorBills,
        params.adjustments,
        paidRounded,
      );
      const settledPriorSummary =
        fifoPriorsToSettle.length > 0
          ? ` [FIFO मिलान: ${fifoPriorsToSettle.map((p) => p.billId).join(', ')}]`
          : '';

      const audit = makeAuditLog({
        action: 'BILL_PAID',
        entityType: 'bills',
        entityId: liveBill.billId,
        summary: `${liveBill.consumerName} रसिद ${receiptNo} — रु. ${paidRounded} (${params.paymentMethod}, मिति: ${params.paymentDate})${settledPriorSummary}`,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        createdAt: nowIso,
      });

      const journal = paidRounded > 0
        ? buildPaymentJournal(
            liveBill,
            paidRounded,
            eff.effectivePayable,
            params.paymentDate,
            params.paymentMethod,
            receiptNo,
            params.actorUid,
            nowIso,
          )
        : null;

      diagPath = `bills/${params.bill.billId} [${diagnosePayBillRules({
        liveBill: rawBill,
        billPatch,
        journal,
        audit,
        actorUid: params.actorUid,
      })}]`;

      tx.update(billRef, billPatch);

      for (const prior of fifoPriorsToSettle) {
        tx.update(
          doc(db, 'bills', prior.billId),
          stripUndefined({
            status: 'बुझाइएको',
            settledByBillId: liveBill.billId,
            settledAt: params.paidAt,
            paymentDate: params.paymentDate,
            paidAt: params.paidAt,
            paymentMethod: params.paymentMethod,
            receiptNo,
          }),
        );
      }

      if (journal) {
        tx.set(doc(db, 'journalEntries', journal.id), journal);
      }

      tx.set(doc(db, 'auditLogs', audit.id), audit);

      return updated;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, diagPath);
  }
}

/**
 * Safe admin reconciliation for legacy pre-fix bills where a newer bill with `arrears > 0`
 * was already paid, without creating duplicate payment journals.
 */
export async function reconcileLegacyFifoSettlements(params: {
  bills: BillRecord[];
  actorUid: string;
  actorEmail: string;
}): Promise<number> {
  const nowIso = new Date().toISOString();
  const pairs: Array<{ prior: BillRecord; parent: BillRecord }> = [];

  for (const b of params.bills) {
    if (b.isVoided || b.status !== 'बाँकी' || b.settledByBillId) continue;
    const parent = findSettlingParentBill(b, params.bills);
    if (parent && parent.status === 'बुझाइएको' && !parent.isVoided) {
      pairs.push({ prior: b, parent });
    }
  }

  if (pairs.length === 0) return 0;

  let currentPath = 'bills/reconcile_fifo';
  try {
    const batch = writeBatch(db);
    for (const { prior, parent } of pairs) {
      currentPath = `bills/${prior.billId}`;
      batch.update(
        doc(db, 'bills', prior.billId),
        stripUndefined({
          status: 'बुझाइएको',
          settledByBillId: parent.billId,
          settledAt: parent.paidAt || parent.createdAt || nowIso,
          paymentDate: parent.paymentDate || parent.issueDate,
          paidAt: parent.paidAt || parent.createdAt || nowIso,
          paymentMethod: parent.paymentMethod || 'नगद',
          receiptNo: parent.receiptNo || parent.billId,
        }),
      );
    }

    const audit = makeAuditLog({
      action: 'LEGACY_FIFO_RECONCILED',
      entityType: 'bills',
      entityId: pairs.map((p) => p.prior.billId).join(',').slice(0, 120),
      summary: `${pairs.length} वटा पुरानो बक्यौता बिल पछिल्लो भुक्तानी भएको बिलसँग FIFO मिलान सिंक गरियो (${pairs.map((p) => `${p.prior.billId}->${p.parent.billId}`).join(', ')})`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
    return pairs.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, currentPath);
  }
}

export async function incrementBillPrintCount(bill: BillRecord): Promise<number> {
  const billRef = doc(db, 'bills', bill.billId);
  let diagPath = `bills/${bill.billId} [print:init]`;
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(billRef);
      if (!snap.exists()) {
        throw new Error('बिल फेला परेन।');
      }
      const data = snap.data();
      const currentCount = Number(data.printCount ?? 0);
      const nextCount = currentCount + 1;
      diagPath = `bills/${bill.billId} [print:${currentCount}->${nextCount},locked=${data.isLocked},status=${data.status}]`;
      tx.update(billRef, { printCount: nextCount });
      return nextCount;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, diagPath);
  }
}

/**
 * Atomic idempotent recorder for bill/receipt PDF email delivery status.
 * Once `billEmailStatus === 'SENT'` or `receiptEmailStatus === 'SENT'`,
 * subsequent writes for the same document kind are blocked both here and in Firestore Rules.
 */
export async function recordBillEmailDeliveryStatus(params: {
  billId: string;
  kind: BillPdfDocumentKind;
  status: EmailDeliveryStatus;
  sentTo?: string;
  messageId?: string;
  error?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<'UPDATED' | 'ALREADY_SENT' | 'SKIPPED'> {
  const billRef = doc(db, 'bills', params.billId);
  const nowIso = new Date().toISOString();

  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(billRef);
      if (!snap.exists()) return 'SKIPPED';
      const live = snap.data() as BillRecord;
      if (live.isVoided || live.status === 'रद्द') return 'SKIPPED';

      if (params.kind === 'BILL') {
        if (live.billEmailStatus === 'SENT') return 'ALREADY_SENT';
        const patch = stripUndefined({
          billEmailStatus: params.status,
          billEmailSentAt: nowIso.slice(0, 40),
          billEmailSentTo: (params.sentTo || '').slice(0, 240),
          billEmailMessageId: (params.messageId || '').slice(0, 128),
          billEmailError: params.status === 'SENT' ? '' : (params.error || '').slice(0, 300),
        });
        tx.update(billRef, patch);
      } else {
        if (live.status !== 'बुझाइएको') return 'SKIPPED';
        if (live.receiptEmailStatus === 'SENT') return 'ALREADY_SENT';
        const patch = stripUndefined({
          receiptEmailStatus: params.status,
          receiptEmailSentAt: nowIso.slice(0, 40),
          receiptEmailSentTo: (params.sentTo || '').slice(0, 240),
          receiptEmailMessageId: (params.messageId || '').slice(0, 128),
          receiptEmailError: params.status === 'SENT' ? '' : (params.error || '').slice(0, 300),
        });
        tx.update(billRef, patch);
      }

      const kindLabel = params.kind === 'RECEIPT' ? 'रसिद PDF' : 'बिल PDF';
      const statusLabel =
        params.status === 'SENT'
          ? 'पठाइयो'
          : params.status === 'NO_EMAIL'
            ? 'इमेल छैन'
            : 'असफल';
      const audit = makeAuditLog({
        action: `${params.kind}_EMAIL_${params.status}`,
        entityType: 'bills',
        entityId: live.billId,
        summary: `${live.consumerName} (${live.billId}) ${kindLabel} इमेल ${statusLabel}${params.sentTo ? ` -> ${params.sentTo}` : ''}`,
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        createdAt: nowIso,
      });
      tx.set(doc(db, 'auditLogs', audit.id), audit);
      return 'UPDATED';
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bills/${params.billId}`);
  }
}

// ===============================================================
// Adjustments / Credit Note / Debit Adjustment / Reversal (Maker-Checker)
// ===============================================================
export async function requestBillAdjustment(params: {
  bill: BillRecord;
  type: AdjustmentType;
  amount: number;
  reason: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const safeAmount = Math.round(params.amount * 100) / 100;
  if (safeAmount <= 0) throw new Error('समायोजन रकम शून्यभन्दा बढी हुनुपर्छ।');
  if (!params.reason.trim()) throw new Error('समायोजनको कारण अनिवार्य छ।');

  const nowIso = new Date().toISOString();
  const id = `ADJ_${Date.now()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const adj: BillAdjustmentRecord = {
    id,
    billId: params.bill.billId,
    consumerId: params.bill.consumerId,
    consumerName: params.bill.consumerName,
    ward: params.bill.ward,
    billingMonth: params.bill.billingMonth,
    type: params.type,
    amount: safeAmount,
    reason: params.reason.trim(),
    status: 'PENDING_ADMIN',
    requestedByUid: params.actorUid,
    requestedByEmail: params.actorEmail,
    createdAt: nowIso,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'billAdjustments', id), adj);
    const audit = makeAuditLog({
      action: 'ADJUSTMENT_REQUESTED',
      entityType: 'billAdjustments',
      entityId: id,
      summary: `${params.bill.consumerName} (${params.bill.billId}): ${params.type} रु. ${safeAmount} अनुरोध`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `billAdjustments/${id}`);
  }
}

export async function decideBillAdjustment(params: {
  adjustment: BillAdjustmentRecord;
  decision: 'APPROVED' | 'REJECTED';
  decisionNote: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (params.actorUid === params.adjustment.requestedByUid) {
    throw new Error('Maker-Checker नियम: अनुरोध गर्ने व्यक्तिले आफैं स्वीकृत/अस्वीकृत गर्न मिल्दैन।');
  }
  const nowIso = new Date().toISOString();
  const entryDate = nowIso.slice(0, 10);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'billAdjustments', params.adjustment.id), {
      status: params.decision,
      approvedByUid: params.actorUid,
      approvedByEmail: params.actorEmail,
      decisionNote: params.decisionNote.trim() || (params.decision === 'APPROVED' ? 'स्वीकृत' : 'अस्वीकृत'),
      decidedAt: nowIso,
    });

    if (params.decision === 'APPROVED') {
      const journal = buildAdjustmentJournal(params.adjustment, entryDate, params.actorUid, nowIso);
      batch.set(doc(db, 'journalEntries', journal.id), journal);
      if (params.adjustment.type === 'REVERSAL') {
        batch.update(doc(db, 'bills', params.adjustment.billId), {
          status: 'रद्द',
          isVoided: true,
        });
      }
    }

    const audit = makeAuditLog({
      action: params.decision === 'APPROVED' ? 'ADJUSTMENT_APPROVED' : 'ADJUSTMENT_REJECTED',
      entityType: 'billAdjustments',
      entityId: params.adjustment.id,
      summary: `${params.adjustment.consumerName} ${params.adjustment.type} रु. ${params.adjustment.amount} — ${params.decision}`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `billAdjustments/${params.adjustment.id}`);
  }
}

// ===============================================================
// Accounting Journal Entries (Expense/TDS, Bank Deposit)
// ===============================================================
export async function postExpenseJournal(params: {
  entryDate: string;
  billingMonth: string;
  expenseAccountCode: string;
  grossAmount: number;
  tdsAmount: number;
  settlementAccountCode: '1110' | '1120' | '2210';
  description: string;
  lockedMonths: string[];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (isPeriodLocked(params.billingMonth, params.lockedMonths)) {
    throw new Error(`महिना ${params.billingMonth} लक भइसकेको छ। खर्च प्रविष्ट गर्न मिल्दैन।`);
  }
  const nowIso = new Date().toISOString();
  const id = `JE_EXP_${Date.now()}`;
  const entry = buildExpenseWithTdsJournal({
    id,
    entryDate: params.entryDate,
    billingMonth: params.billingMonth,
    expenseAccountCode: params.expenseAccountCode,
    grossAmount: params.grossAmount,
    tdsAmount: params.tdsAmount,
    settlementAccountCode: params.settlementAccountCode,
    description: params.description.trim(),
    actorUid: params.actorUid,
    createdAt: nowIso,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'journalEntries', id), entry);
    const audit = makeAuditLog({
      action: 'EXPENSE_POSTED',
      entityType: 'journalEntries',
      entityId: id,
      summary: `खर्च प्रविष्टि (${params.expenseAccountCode}): रु. ${params.grossAmount} (TDS रु. ${params.tdsAmount})`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `journalEntries/${id}`);
  }
}

export async function postBankDepositJournal(params: {
  entryDate: string;
  billingMonth: string;
  amount: number;
  description: string;
  lockedMonths: string[];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (isPeriodLocked(params.billingMonth, params.lockedMonths)) {
    throw new Error(`महिना ${params.billingMonth} लक भइसकेको छ। बैंक जम्मा प्रविष्ट गर्न मिल्दैन।`);
  }
  const nowIso = new Date().toISOString();
  const id = `JE_DEP_${Date.now()}`;
  const entry = buildBankDepositJournal({
    id,
    entryDate: params.entryDate,
    billingMonth: params.billingMonth,
    amount: params.amount,
    description: params.description.trim(),
    actorUid: params.actorUid,
    createdAt: nowIso,
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'journalEntries', id), entry);
    const audit = makeAuditLog({
      action: 'BANK_DEPOSIT_POSTED',
      entityType: 'journalEntries',
      entityId: id,
      summary: `बैंक जम्मा: रु. ${params.amount} (Dr 1120 / Cr 1110)`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `journalEntries/${id}`);
  }
}

// ===============================================================
// Settings, Period Locks & Admin Role Management
// ===============================================================
export async function saveOrganizationSettings(
  next: Omit<OrganizationSettings, 'updatedAt' | 'updatedByUid'>,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const payload: OrganizationSettings = {
    organizationName: next.organizationName.trim(),
    address: next.address.trim(),
    fiscalYear: next.fiscalYear.trim(),
    lockedMonths: Array.from(new Set(next.lockedMonths)).sort(),
    updatedAt: nowIso,
    updatedByUid: actorUid,
  };
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'settings', 'main'), payload);
    const audit = makeAuditLog({
      action: 'SETTINGS_UPDATED',
      entityType: 'settings',
      entityId: 'main',
      summary: `सेटिङ र अवधि लक अद्यावधिक (${payload.lockedMonths.length} महिना लक)`,
      actorUid,
      actorEmail,
      createdAt: nowIso,
    });
    batch.set(doc(db, 'auditLogs', audit.id), audit);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/main');
  }
}

export async function upsertStaffRole(params: {
  uid: string;
  email: string;
  displayName?: string;
  role: UserRole;
  active: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nowIso = new Date().toISOString();
  const docData: AdminUserRecord = stripUndefined({
    uid: params.uid.trim(),
    email: params.email.trim(),
    displayName: params.displayName?.trim() || undefined,
    role: params.role,
    active: params.active,
    createdAt: nowIso,
  });
  try {
    await setDoc(doc(db, 'admins', docData.uid), docData, { merge: false });
    const audit = makeAuditLog({
      action: 'STAFF_ROLE_SAVED',
      entityType: 'admins',
      entityId: docData.uid,
      summary: `${docData.email} -> ${docData.role} (${docData.active ? 'सक्रिय' : 'निष्क्रिय'})`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    await setDoc(doc(db, 'auditLogs', audit.id), audit);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${docData.uid}`);
  }
}

/**
 * Explicit admin-only button to seed <= 6 sample households tagged `isSeed: true`.
 * NEVER called automatically.
 */
export async function loadExplicitSeedSamples(actorUid: string, actorEmail: string): Promise<number> {
  const nowIso = new Date().toISOString();
  const payload = buildExplicitSeedSamples(actorUid, nowIso);
  let createdConsumers = 0;
  let createdBills = 0;
  let currentOp: OperationType = OperationType.WRITE;
  let currentPath = 'seed_batch';

  try {
    // Stage 1: Consumers individually (skip existing)
    for (const c of payload.consumers) {
      currentOp = OperationType.GET;
      currentPath = `consumers/${c.id}`;
      const ref = doc(db, 'consumers', c.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        currentOp = OperationType.CREATE;
        await setDoc(ref, c);
        createdConsumers += 1;
      }
    }

    // Stage 2: One [reading + bill + generation journal] atomic batch per consumer (keeps rule lookups <= 2)
    for (let i = 0; i < payload.bills.length; i += 1) {
      const r = payload.readings[i];
      const b = payload.bills[i];
      const j = payload.journals[i];

      currentOp = OperationType.GET;
      currentPath = `bills/${b.billId}`;
      const billRef = doc(db, 'bills', b.billId);
      const readingRef = doc(db, 'meterReadings', r.readingId);
      const journalRef = doc(db, 'journalEntries', j.id);

      const [billSnap, readingSnap, journalSnap] = await Promise.all([
        getDoc(billRef),
        getDoc(readingRef),
        getDoc(journalRef),
      ]);

      const tupleBatch = writeBatch(db);
      let tupleWrites = 0;

      if (!readingSnap.exists()) {
        tupleBatch.set(readingRef, r);
        tupleWrites += 1;
      }
      if (!billSnap.exists()) {
        tupleBatch.set(billRef, stripUndefined(b as unknown as Record<string, unknown>));
        createdBills += 1;
        tupleWrites += 1;
      }
      if (!journalSnap.exists()) {
        tupleBatch.set(journalRef, j);
        tupleWrites += 1;
      }

      if (tupleWrites > 0) {
        currentOp = OperationType.CREATE;
        currentPath = `bills/${b.billId}+meterReadings/${r.readingId}`;
        await tupleBatch.commit();
      }
    }

    // Stage 3: Idempotent settlement of paid seed bills (even if created in a prior seed run!)
    for (const s of payload.paidSettlements) {
      currentOp = OperationType.GET;
      currentPath = `bills/${s.bill.billId}`;
      const liveBillRef = doc(db, 'bills', s.bill.billId);
      const liveSnap = await getDoc(liveBillRef);
      if (!liveSnap.exists()) continue;

      const liveData = liveSnap.data() as BillRecord;
      if (liveData.status !== 'बाँकी' || liveData.isVoided || liveData.settledByBillId) continue;

      const amount = Math.max(
        0,
        Math.round((liveData.totalPayable - (liveData.discount || 0)) * 100) / 100,
      );
      const deterministicPayJournalId = `JE_PAY_SEED_${s.bill.billId}`;
      const payJournalRef = doc(db, 'journalEntries', deterministicPayJournalId);
      const payJournalSnap = await getDoc(payJournalRef);

      const payBatch = writeBatch(db);
      payBatch.update(liveBillRef, {
        status: 'बुझाइएको',
        settledAmount: amount,
        paidAmount: amount,
        paymentDate: s.paymentDate,
        paidAt: s.paidAt,
        paymentMethod: s.paymentMethod,
        receiptNo: s.receiptNo,
      });

      if (!payJournalSnap.exists() && amount > 0) {
        const payJournal: JournalEntryRecord = {
          ...buildPaymentJournal(
            liveData,
            amount,
            amount,
            s.paymentDate,
            s.paymentMethod,
            s.receiptNo,
            actorUid,
            nowIso,
          ),
          id: deterministicPayJournalId,
        };
        payBatch.set(payJournalRef, payJournal);
      }

      currentOp = OperationType.UPDATE;
      currentPath = `bills/${s.bill.billId} (payment)`;
      await payBatch.commit();
    }

    // Stage 4: Append-only audit log
    const audit = makeAuditLog({
      action: 'EXPLICIT_SEED_LOADED',
      entityType: 'system',
      entityId: 'seed_batch',
      summary: `एडमिनद्वारा ${createdConsumers} नयाँ नमुना उपभोक्ता र ${createdBills} बिल (isSeed: true) प्रविष्ट`,
      actorUid,
      actorEmail,
      createdAt: nowIso,
    });
    currentOp = OperationType.CREATE;
    currentPath = `auditLogs/${audit.id}`;
    await setDoc(doc(db, 'auditLogs', audit.id), audit);

    return createdConsumers || payload.consumers.length;
  } catch (error) {
    handleFirestoreError(error, currentOp, currentPath);
  }
}

const BILL_CYCLE_JOURNAL_TYPES = new Set([
  'BILL_GENERATION',
  'PAYMENT',
  'ADJUSTMENT',
  'REVERSAL',
]);

/**
 * Testing-phase reset: deletes all bills, linked readings, adjustments, and bill-cycle GL journals
 * while preserving all consumer details (`consumers`) and each consumer's previous reading unit (`initialReading`).
 */
export async function resetAllWaterBills(params: {
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  bills: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  journals: JournalEntryRecord[];
  actorUid: string;
  actorEmail: string;
}): Promise<{
  deletedBills: number;
  deletedReadings: number;
  deletedAdjustments: number;
  deletedJournals: number;
  preservedConsumers: number;
}> {
  const nowIso = new Date().toISOString();
  const billJournals = params.journals.filter((j) => BILL_CYCLE_JOURNAL_TYPES.has(j.sourceType));
  let currentOp: OperationType = OperationType.WRITE;
  let currentPath = 'reset_bills_batch';

  try {
    // 1. Preserve previous reading unit on any consumer whose `initialReading` is not yet stored
    const consumerUpdates: Array<{ id: string; initialReading: number }> = [];
    for (const c of params.consumers) {
      if (c.initialReading === undefined) {
        const latest = getPreviousWaterReading(params.readings, c.id, 0);
        if (latest > 0) {
          consumerUpdates.push({ id: c.id, initialReading: latest });
        }
      }
    }

    const CHUNK_SIZE = 200;
    for (let i = 0; i < consumerUpdates.length; i += CHUNK_SIZE) {
      const chunk = consumerUpdates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const item of chunk) {
        currentOp = OperationType.UPDATE;
        currentPath = `consumers/${item.id}`;
        batch.update(doc(db, 'consumers', item.id), {
          initialReading: item.initialReading,
          updatedAt: nowIso,
        });
      }
      await batch.commit();
    }

    // 2. Delete all bill-cycle documents cleanly in bounded batches
    const deleteTargets: Array<{ col: string; id: string }> = [
      ...params.bills.map((b) => ({ col: 'bills', id: b.billId })),
      ...params.readings.map((r) => ({ col: 'meterReadings', id: r.readingId })),
      ...params.adjustments.map((a) => ({ col: 'billAdjustments', id: a.id })),
      ...billJournals.map((j) => ({ col: 'journalEntries', id: j.id })),
    ];

    for (let i = 0; i < deleteTargets.length; i += CHUNK_SIZE) {
      const chunk = deleteTargets.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const t of chunk) {
        currentOp = OperationType.DELETE;
        currentPath = `${t.col}/${t.id}`;
        batch.delete(doc(db, t.col, t.id));
      }
      await batch.commit();
    }

    // 3. Append-only audit log
    const audit = makeAuditLog({
      action: 'TESTING_BILLS_RESET',
      entityType: 'system',
      entityId: 'reset_bills',
      summary: `परीक्षण रिसेट: ${params.bills.length} बिल, ${params.readings.length} रिडिङ, ${params.adjustments.length} समायोजन र ${billJournals.length} जर्नल रिसेट (ग्राहक विवरण र अघिल्लो युनिट सुरक्षित)`,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      createdAt: nowIso,
    });
    currentOp = OperationType.CREATE;
    currentPath = `auditLogs/${audit.id}`;
    await setDoc(doc(db, 'auditLogs', audit.id), audit);

    return {
      deletedBills: params.bills.length,
      deletedReadings: params.readings.length,
      deletedAdjustments: params.adjustments.length,
      deletedJournals: billJournals.length,
      preservedConsumers: params.consumers.length,
    };
  } catch (error) {
    handleFirestoreError(error, currentOp, currentPath);
  }
}

// ===============================================================
// Safe Idempotent Offline JSON Backup Import (Skip Existing, Never Delete)
// ===============================================================
export interface BackupImportResult {
  consumersCreated: number;
  consumersSkipped: number;
  readingsCreated: number;
  readingsSkipped: number;
  billsCreated: number;
  billsSettled: number;
  billsVoided: number;
  billsSkipped: number;
  journalsCreated: number;
  journalsSkipped: number;
  adjustmentsCreated: number;
  adjustmentsSkipped: number;
  settingsUpdated: boolean;
  warnings: string[];
}

export async function importBackupDataToFirestore(params: {
  payload: WaterBackupPayload;
  includeSettings: boolean;
  actorUid: string;
  actorEmail: string;
  onProgress?: (label: string, done: number, total: number) => void;
}): Promise<BackupImportResult> {
  const nowIso = new Date().toISOString();
  const { payload, includeSettings, actorUid, actorEmail, onProgress } = params;
  const warnings: string[] = [];

  const result: BackupImportResult = {
    consumersCreated: 0,
    consumersSkipped: 0,
    readingsCreated: 0,
    readingsSkipped: 0,
    billsCreated: 0,
    billsSettled: 0,
    billsVoided: 0,
    billsSkipped: 0,
    journalsCreated: 0,
    journalsSkipped: 0,
    adjustmentsCreated: 0,
    adjustmentsSkipped: 0,
    settingsUpdated: false,
    warnings,
  };

  const totalSteps =
    payload.consumers.length +
    payload.readings.length +
    payload.bills.length +
    payload.journals.length +
    payload.adjustments.length +
    (includeSettings && payload.settings ? 1 : 0);
  let doneSteps = 0;

  let currentOp: OperationType = OperationType.WRITE;
  let currentPath = 'backup_import';

  const tick = (label: string) => {
    doneSteps += 1;
    onProgress?.(label, Math.min(doneSteps, Math.max(1, totalSteps)), Math.max(1, totalSteps));
  };

  try {
    // 1. Consumers (skip existing IDs)
    for (const consumer of payload.consumers) {
      currentOp = OperationType.GET;
      currentPath = `consumers/${consumer.id}`;
      const ref = doc(db, 'consumers', consumer.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.consumersSkipped += 1;
      } else {
        currentOp = OperationType.CREATE;
        await setDoc(ref, sanitizeConsumerForImport(consumer, actorUid, nowIso));
        result.consumersCreated += 1;
      }
      tick('उपभोक्ता अभिलेख पुनर्स्थापना हुँदैछ...');
    }

    // 2. Meter Readings (committed before bills so linkedReadingMatchesBill uses exists()/get())
    for (const reading of payload.readings) {
      currentOp = OperationType.GET;
      currentPath = `meterReadings/${reading.readingId}`;
      const ref = doc(db, 'meterReadings', reading.readingId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.readingsSkipped += 1;
      } else {
        currentOp = OperationType.CREATE;
        await setDoc(ref, sanitizeReadingForImport(reading, actorUid, nowIso));
        result.readingsCreated += 1;
      }
      tick('मिटर रिडिङ पुनर्स्थापना हुँदैछ...');
    }

    // 3. Bills — Phase A: create missing bills as 'बाँकी' (paidAmount: 0, isVoided: false)
    const newlyCreatedBills: BillRecord[] = [];
    for (const bill of payload.bills) {
      currentOp = OperationType.GET;
      currentPath = `bills/${bill.billId}`;
      const ref = doc(db, 'bills', bill.billId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.billsSkipped += 1;
      } else {
        currentOp = OperationType.CREATE;
        await setDoc(ref, sanitizeBillForInitialCreate(bill, actorUid, nowIso));
        result.billsCreated += 1;
        newlyCreatedBills.push(bill);
      }
      tick('महसुल बिल पुनर्स्थापना हुँदैछ...');
    }

    // Phase B: settle direct paid bills (preserving exact raw paidAmount)
    const directPaidBills = newlyCreatedBills.filter(
      (b) => b.status === 'बुझाइएको' && !b.isVoided && !b.settledByBillId,
    );
    for (const bill of directPaidBills) {
      const ref = doc(db, 'bills', bill.billId);
      const rawPaid = typeof bill.paidAmount === 'number' && bill.paidAmount >= 0 ? bill.paidAmount : 0;
      const paymentDate =
        typeof bill.paymentDate === 'string' && bill.paymentDate.length >= 8
          ? bill.paymentDate.slice(0, 20)
          : bill.issueDate.slice(0, 20);
      const paidAt =
        typeof bill.paidAt === 'string' && bill.paidAt.length >= 10
          ? bill.paidAt.slice(0, 40)
          : (bill.createdAt || nowIso).slice(0, 40);
      const patch = stripUndefined({
        status: 'बुझाइएको',
        paidAmount: rawPaid,
        settledAmount: rawPaid,
        paymentDate,
        paidAt,
        paymentMethod: bill.paymentMethod ? String(bill.paymentMethod).slice(0, 40) : undefined,
        receiptNo: bill.receiptNo ? String(bill.receiptNo).slice(0, 64) : undefined,
      });
      currentOp = OperationType.UPDATE;
      currentPath = `bills/${bill.billId} (payment)`;
      await updateDoc(ref, patch);
      result.billsSettled += 1;
    }

    // Phase C: apply FIFO prior-bill settlements (oldest -> newest after parent bills are paid)
    const fifoBills = newlyCreatedBills
      .filter((b) => b.status === 'बुझाइएको' && !b.isVoided && Boolean(b.settledByBillId))
      .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));
    for (const bill of fifoBills) {
      const ref = doc(db, 'bills', bill.billId);
      const paymentDate =
        typeof bill.paymentDate === 'string' && bill.paymentDate.length >= 8
          ? bill.paymentDate.slice(0, 20)
          : bill.issueDate.slice(0, 20);
      const paidAt =
        typeof bill.paidAt === 'string' && bill.paidAt.length >= 10
          ? bill.paidAt.slice(0, 40)
          : (bill.createdAt || nowIso).slice(0, 40);
      const settledAt =
        typeof bill.settledAt === 'string' && bill.settledAt.length >= 10
          ? bill.settledAt.slice(0, 40)
          : paidAt;
      try {
        currentOp = OperationType.UPDATE;
        currentPath = `bills/${bill.billId} (fifo)`;
        await updateDoc(
          ref,
          stripUndefined({
            status: 'बुझाइएको',
            settledByBillId: bill.settledByBillId,
            settledAt,
            paymentDate,
            paidAt,
            paymentMethod: bill.paymentMethod ? String(bill.paymentMethod).slice(0, 40) : undefined,
            receiptNo: bill.receiptNo ? String(bill.receiptNo).slice(0, 64) : undefined,
          }),
        );
        result.billsSettled += 1;
      } catch {
        warnings.push(`बिल ${bill.billId}: FIFO मिलान (${bill.settledByBillId}) लागू गर्न सकिएन — बाँकी अवस्थामा राखियो।`);
      }
    }

    // Phase D: apply voided state ('रद्द') for originally voided bills
    const voidedBills = newlyCreatedBills.filter((b) => b.isVoided || b.status === 'रद्द');
    for (const bill of voidedBills) {
      currentOp = OperationType.UPDATE;
      currentPath = `bills/${bill.billId} (void)`;
      await updateDoc(doc(db, 'bills', bill.billId), {
        status: 'रद्द',
        isVoided: true,
      });
      result.billsVoided += 1;
    }

    // 4. Balanced Journal Entries (skip existing)
    for (const journal of payload.journals) {
      currentOp = OperationType.GET;
      currentPath = `journalEntries/${journal.id}`;
      const ref = doc(db, 'journalEntries', journal.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.journalsSkipped += 1;
      } else {
        currentOp = OperationType.CREATE;
        await setDoc(ref, sanitizeJournalForImport(journal, actorUid, nowIso));
        result.journalsCreated += 1;
      }
      tick('लेखा जर्नल पुनर्स्थापना हुँदैछ...');
    }

    // 5. Adjustments (PENDING_ADMIN only to uphold Maker-Checker rule)
    for (const adj of payload.adjustments) {
      if (adj.status !== 'PENDING_ADMIN') {
        result.adjustmentsSkipped += 1;
        tick('समायोजन जाँच हुँदैछ...');
        continue;
      }
      currentOp = OperationType.GET;
      currentPath = `billAdjustments/${adj.id}`;
      const ref = doc(db, 'billAdjustments', adj.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        result.adjustmentsSkipped += 1;
      } else {
        const billSnap = await getDoc(doc(db, 'bills', adj.billId));
        if (!billSnap.exists()) {
          result.adjustmentsSkipped += 1;
          warnings.push(`समायोजन ${adj.id}: सम्बन्धित बिल (${adj.billId}) फेला परेन।`);
        } else {
          currentOp = OperationType.CREATE;
          await setDoc(ref, sanitizePendingAdjustmentForImport(adj, actorUid, actorEmail, nowIso));
          result.adjustmentsCreated += 1;
        }
      }
      tick('समायोजन जाँच हुँदैछ...');
    }

    // 6. Optional Organization Settings update
    if (includeSettings && payload.settings) {
      currentOp = OperationType.UPDATE;
      currentPath = 'settings/main';
      await setDoc(doc(db, 'settings', 'main'), {
        organizationName: payload.settings.organizationName,
        address: payload.settings.address,
        fiscalYear: payload.settings.fiscalYear,
        lockedMonths: payload.settings.lockedMonths,
        updatedAt: nowIso,
        updatedByUid: actorUid,
      });
      result.settingsUpdated = true;
      tick('संस्था सेटिङ अद्यावधिक हुँदैछ...');
    }

    // 7. Append-only audit log
    const audit = makeAuditLog({
      action: 'BACKUP_IMPORTED',
      entityType: 'system',
      entityId: 'offline_json_backup',
      summary: `अफलाइन JSON इम्पोर्ट: ग्राहक +${result.consumersCreated}, रिडिङ +${result.readingsCreated}, बिल +${result.billsCreated} (भुक्तानी ${result.billsSettled}, रद्द ${result.billsVoided}), जर्नल +${result.journalsCreated}, समायोजन +${result.adjustmentsCreated}`,
      actorUid,
      actorEmail,
      createdAt: nowIso,
    });
    currentOp = OperationType.CREATE;
    currentPath = `auditLogs/${audit.id}`;
    await setDoc(doc(db, 'auditLogs', audit.id), audit);

    return result;
  } catch (error) {
    handleFirestoreError(error, currentOp, currentPath);
  }
}
