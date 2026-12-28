import type {
  BillAdjustmentRecord,
  BillRecord,
  ConsumerRecord,
  JournalEntryRecord,
  MeterReadingRecord,
  OrganizationSettings,
} from '../types/water';
import {
  WATER_ORG_ADDRESS,
  WATER_ORG_NAME,
  getTodayIsoDate,
  validateBackupPayload,
} from './waterBilling';

export const BACKUP_FORMAT_ID = 'chuthai-salbari-water-backup' as const;
export const BACKUP_FORMAT_VERSION = 1 as const;

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export interface WaterBackupSettingsSnapshot {
  organizationName: string;
  address: string;
  fiscalYear: string;
  lockedMonths: string[];
}

export interface WaterBackupPayload {
  format: typeof BACKUP_FORMAT_ID;
  version: number;
  exportedAt: string;
  exportedByEmail: string;
  organizationName: string;
  organizationAddress: string;
  settings?: WaterBackupSettingsSnapshot;
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  bills: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  journals: JournalEntryRecord[];
}

export interface ParsedBackupValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  payload?: WaterBackupPayload;
  summary?: {
    consumers: number;
    readings: number;
    bills: number;
    paidBills: number;
    voidedBills: number;
    adjustments: number;
    journals: number;
    hasSettings: boolean;
    exportedAt?: string;
    exportedByEmail?: string;
    isLegacyFormat: boolean;
  };
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value;
  }
  return out as T;
}

function pickAllowedKeys<T extends Record<string, unknown>>(
  obj: T,
  allowedKeys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (key in obj && obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

export function isValidBackupDocId(id: unknown): id is string {
  return typeof id === 'string' && VALID_DOC_ID_RE.test(id);
}

/**
 * Generates a deterministic offline backup filename like `chuthai-salbari-backup-2026-12-27.json`.
 */
export function buildBackupFilename(dateIso = getTodayIsoDate()): string {
  const datePart = dateIso && /^\d{4}-\d{2}-\d{2}/.test(dateIso)
    ? dateIso.slice(0, 10)
    : getTodayIsoDate();
  return `chuthai-salbari-backup-${datePart}.json`;
}

/**
 * Builds a complete, lossless offline backup snapshot preserving raw `paidAmount` and all ledgers.
 */
export function buildBackupPayload(params: {
  settings?: Pick<OrganizationSettings, 'organizationName' | 'address' | 'fiscalYear' | 'lockedMonths'>;
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  bills: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  journals: JournalEntryRecord[];
  exportedByEmail?: string;
  exportedAt?: string;
}): WaterBackupPayload {
  const exportedAt = params.exportedAt ?? new Date().toISOString();
  const settingsSnapshot: WaterBackupSettingsSnapshot | undefined = params.settings
    ? {
        organizationName: params.settings.organizationName,
        address: params.settings.address,
        fiscalYear: params.settings.fiscalYear,
        lockedMonths: [...params.settings.lockedMonths],
      }
    : undefined;

  return {
    format: BACKUP_FORMAT_ID,
    version: BACKUP_FORMAT_VERSION,
    exportedAt,
    exportedByEmail: params.exportedByEmail ?? '',
    organizationName: settingsSnapshot?.organizationName ?? WATER_ORG_NAME,
    organizationAddress: settingsSnapshot?.address ?? WATER_ORG_ADDRESS,
    ...(settingsSnapshot ? { settings: settingsSnapshot } : {}),
    consumers: params.consumers.map((c) => stripUndefined({ ...c })),
    readings: params.readings.map((r) => stripUndefined({ ...r })),
    bills: params.bills.map((b) => stripUndefined({ ...b })),
    adjustments: params.adjustments.map((a) => stripUndefined({ ...a })),
    journals: params.journals.map((j) => stripUndefined({ ...j })),
  };
}

export function serializeBackupPayload(payload: WaterBackupPayload): string {
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates either a full `chuthai-salbari-water-backup` JSON file
 * or a legacy `{ consumers, readings, bills, adjustments? }` backup JSON payload.
 */
export function parseAndValidateBackupJson(jsonText: string): ParsedBackupValidationResult {
  const trimmed = jsonText.trim();
  if (!trimmed) {
    return { ok: false, errors: ['कृपया ब्याकअप JSON फाइल छान्नुहोस् वा JSON सामग्री पेस्ट गर्नुहोस्।'], warnings: [] };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return { ok: false, errors: ['अमान्य JSON ढाँचा। कृपया सही .json ब्याकअप फाइल प्रयोग गर्नुहोस्।'], warnings: [] };
  }

  const base = validateBackupPayload(raw);
  const errors = [...base.errors];
  const warnings: string[] = [];

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: errors.length ? errors : ['ब्याकअप JSON अमान्य छ।'], warnings };
  }

  const obj = raw as Record<string, unknown>;
  const isLegacyFormat = obj.format !== BACKUP_FORMAT_ID;

  if (obj.format !== undefined && obj.format !== BACKUP_FORMAT_ID) {
    errors.push(`ब्याकअप ढाँचा मेल खाएन (${String(obj.format)})।`);
  }
  if (typeof obj.version === 'number' && obj.version > BACKUP_FORMAT_VERSION) {
    errors.push(`ब्याकअप संस्करण (${obj.version}) यो एपले समर्थन गर्दैन।`);
  }
  if (isLegacyFormat && obj.format === undefined) {
    warnings.push('यो पुरानो/सरल ब्याकअप ढाँचा हो — जर्नल र संस्था सेटिङ बिना नै जाँच गरिएको छ।');
  }

  const consumers = Array.isArray(obj.consumers) ? (obj.consumers as ConsumerRecord[]) : [];
  const readings = Array.isArray(obj.readings) ? (obj.readings as MeterReadingRecord[]) : [];
  const bills = Array.isArray(obj.bills) ? (obj.bills as BillRecord[]) : [];
  const adjustments = Array.isArray(obj.adjustments) ? (obj.adjustments as BillAdjustmentRecord[]) : [];
  const journals = Array.isArray(obj.journals) ? (obj.journals as JournalEntryRecord[]) : [];

  if (obj.journals !== undefined && !Array.isArray(obj.journals)) {
    errors.push('journals सूची अमान्य छ।');
  }

  // Validate document IDs against Firestore rules (`^[a-zA-Z0-9_-]{1,128}$`)
  for (const c of consumers) {
    if (!isValidBackupDocId(c?.id)) {
      errors.push(`ग्राहकको ID अमान्य छ: ${String(c?.id)}`);
    }
  }
  for (const r of readings) {
    if (!isValidBackupDocId(r?.readingId)) {
      errors.push(`मिटर रिडिङको ID अमान्य छ: ${String(r?.readingId)}`);
    }
  }
  for (const b of bills) {
    if (!isValidBackupDocId(b?.billId)) {
      errors.push(`बिलको ID अमान्य छ: ${String(b?.billId)}`);
    }
    if (b?.billingMonth !== `${String(b?.billingYear)}-${String(b?.billingMonthNum)}`) {
      errors.push(`बिल ${String(b?.billId)}: billingMonth र वर्ष/महिना मेल खाँदैन।`);
    }
  }
  for (const j of journals) {
    if (!isValidBackupDocId(j?.id)) {
      errors.push(`जर्नलको ID अमान्य छ: ${String(j?.id)}`);
      continue;
    }
    if (!Array.isArray(j.lines) || j.lines.length < 2) {
      errors.push(`जर्नल ${j.id}: कम्तिमा २ वटा लेखा पङ्क्ति (lines) हुनुपर्छ।`);
    }
    if (
      typeof j.totalDebit !== 'number' ||
      typeof j.totalCredit !== 'number' ||
      j.totalDebit <= 0 ||
      Math.abs(j.totalDebit - j.totalCredit) >= 0.01
    ) {
      errors.push(`जर्नल ${j.id}: डेबिट (${String(j.totalDebit)}) र क्रेडिट (${String(j.totalCredit)}) सन्तुलनमा छैन।`);
    }
  }

  // Warn about pre-decided adjustments that cannot be self-approved under Maker-Checker rule
  const decidedAdjCount = adjustments.filter((a) => a.status !== 'PENDING_ADMIN').length;
  if (decidedAdjCount > 0) {
    warnings.push(
      `${decidedAdjCount} वटा पहिले नै निर्णय भएका समायोजन (APPROVED/REJECTED) Maker-Checker सुरक्षा नियमका कारण इम्पोर्ट गर्दा स्किप हुनेछन्।`,
    );
  }

  // Settings snapshot validation
  let settingsSnapshot: WaterBackupSettingsSnapshot | undefined;
  if (obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)) {
    const s = obj.settings as Record<string, unknown>;
    if (
      typeof s.organizationName === 'string' &&
      s.organizationName.trim() &&
      typeof s.address === 'string' &&
      s.address.trim() &&
      typeof s.fiscalYear === 'string' &&
      s.fiscalYear.trim() &&
      Array.isArray(s.lockedMonths) &&
      s.lockedMonths.every((m) => typeof m === 'string')
    ) {
      settingsSnapshot = {
        organizationName: s.organizationName.trim().slice(0, 200),
        address: s.address.trim().slice(0, 200),
        fiscalYear: s.fiscalYear.trim().slice(0, 32),
        lockedMonths: (s.lockedMonths as string[]).slice(0, 60),
      };
    } else {
      warnings.push('ब्याकअपभित्रको settings विवरण अपूर्ण भएकाले स्किप गरिनेछ।');
    }
  }

  const paidBills = bills.filter((b) => b.status === 'बुझाइएको').length;
  const voidedBills = bills.filter((b) => b.isVoided || b.status === 'रद्द').length;

  const normalizedPayload: WaterBackupPayload = {
    format: BACKUP_FORMAT_ID,
    version: typeof obj.version === 'number' ? obj.version : BACKUP_FORMAT_VERSION,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    exportedByEmail: typeof obj.exportedByEmail === 'string' ? obj.exportedByEmail : '',
    organizationName:
      typeof obj.organizationName === 'string' && obj.organizationName.trim()
        ? obj.organizationName.trim()
        : WATER_ORG_NAME,
    organizationAddress:
      typeof obj.organizationAddress === 'string' && obj.organizationAddress.trim()
        ? obj.organizationAddress.trim()
        : WATER_ORG_ADDRESS,
    ...(settingsSnapshot ? { settings: settingsSnapshot } : {}),
    consumers,
    readings,
    bills,
    adjustments,
    journals,
  };

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    payload: errors.length === 0 ? normalizedPayload : undefined,
    summary: {
      consumers: consumers.length,
      readings: readings.length,
      bills: bills.length,
      paidBills,
      voidedBills,
      adjustments: adjustments.length,
      journals: journals.length,
      hasSettings: Boolean(settingsSnapshot),
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
      exportedByEmail: typeof obj.exportedByEmail === 'string' ? obj.exportedByEmail : undefined,
      isLegacyFormat,
    },
  };
}

// ===============================================================
// Strict Firestore-Rules Sanitizers for Safe Backup Import
// ===============================================================
const CONSUMER_KEYS = [
  'id', 'consumerCode', 'name', 'meterNumber', 'ward', 'address', 'phone', 'email',
  'connectionDate', 'initialReading', 'active', 'isSeed', 'isVoided', 'createdByUid', 'createdAt', 'updatedAt',
] as const;

const READING_KEYS = [
  'readingId', 'consumerId', 'consumerName', 'meterNumber', 'ward', 'billingMonth', 'readingDate',
  'previousReading', 'currentReading', 'consumedUnits', 'linkedBillNo', 'meterCondition', 'remarks',
  'isSeed', 'isVoided', 'createdByUid', 'createdAt',
] as const;

const BILL_CREATE_KEYS = [
  'billId', 'billNo', 'linkedReadingId', 'readingId', 'consumerId', 'consumerName',
  'meterNumber', 'ward', 'address', 'billingMonth', 'billingYear', 'billingMonthNum',
  'issueDate', 'dueDate', 'previousReading', 'currentReading', 'consumedUnits',
  'minCharge', 'extraUnits', 'extraCharge', 'arrears', 'arrearsUnits', 'discount',
  'estimatedAmount', 'totalPayable', 'paidAmount', 'status', 'printCount',
  'isLocked', 'isSeed', 'isVoided', 'createdByUid', 'createdAt',
] as const;

const JOURNAL_KEYS = [
  'id', 'entryDate', 'billingMonth', 'sourceType', 'sourceId', 'description',
  'lines', 'totalDebit', 'totalCredit', 'isSeed', 'isVoided', 'createdByUid', 'createdAt',
] as const;

const ADJUSTMENT_CREATE_KEYS = [
  'id', 'billId', 'consumerId', 'consumerName', 'ward', 'billingMonth',
  'type', 'amount', 'reason', 'status', 'requestedByUid', 'requestedByEmail', 'createdAt',
] as const;

export function sanitizeConsumerForImport(
  consumer: ConsumerRecord,
  actorUid: string,
  fallbackIso: string,
): Record<string, unknown> {
  const cleaned = pickAllowedKeys(consumer as unknown as Record<string, unknown>, CONSUMER_KEYS);
  cleaned.createdByUid = actorUid;
  if (!cleaned.createdAt) cleaned.createdAt = fallbackIso;
  cleaned.active = Boolean(consumer.active);
  cleaned.isSeed = Boolean(consumer.isSeed);
  cleaned.isVoided = Boolean(consumer.isVoided);
  return cleaned;
}

export function sanitizeReadingForImport(
  reading: MeterReadingRecord,
  actorUid: string,
  fallbackIso: string,
): Record<string, unknown> {
  const cleaned = pickAllowedKeys(reading as unknown as Record<string, unknown>, READING_KEYS);
  cleaned.createdByUid = actorUid;
  if (!cleaned.createdAt) cleaned.createdAt = fallbackIso;
  cleaned.isSeed = Boolean(reading.isSeed);
  cleaned.isVoided = Boolean(reading.isVoided);
  if (typeof cleaned.remarks === 'string') {
    cleaned.remarks = cleaned.remarks.slice(0, 200);
  }
  return cleaned;
}

/**
 * Produces the initial `'बाँकी'` bill document required by `firestore.rules` `allow create`.
 * Original paid/FIFO/voided state is then applied in Phase B/C/D via `updateDoc`.
 */
export function sanitizeBillForInitialCreate(
  bill: BillRecord,
  actorUid: string,
  fallbackIso: string,
): Record<string, unknown> {
  const cleaned = pickAllowedKeys(bill as unknown as Record<string, unknown>, BILL_CREATE_KEYS);
  cleaned.billNo = bill.billNo || bill.billId;
  cleaned.readingId = bill.linkedReadingId;
  cleaned.createdByUid = actorUid;
  if (!cleaned.createdAt) cleaned.createdAt = fallbackIso;
  cleaned.status = 'बाँकी';
  cleaned.paidAmount = 0;
  cleaned.printCount = 0;
  cleaned.isLocked = true;
  cleaned.isSeed = Boolean(bill.isSeed);
  cleaned.isVoided = false;
  return cleaned;
}

export function sanitizeJournalForImport(
  journal: JournalEntryRecord,
  actorUid: string,
  fallbackIso: string,
): Record<string, unknown> {
  const cleaned = pickAllowedKeys(journal as unknown as Record<string, unknown>, JOURNAL_KEYS);
  cleaned.createdByUid = actorUid;
  if (!cleaned.createdAt) cleaned.createdAt = fallbackIso;
  cleaned.isSeed = Boolean(journal.isSeed);
  cleaned.isVoided = Boolean(journal.isVoided);
  if (typeof cleaned.description === 'string') {
    cleaned.description = cleaned.description.slice(0, 400);
  }
  return cleaned;
}

export function sanitizePendingAdjustmentForImport(
  adjustment: BillAdjustmentRecord,
  actorUid: string,
  actorEmail: string,
  fallbackIso: string,
): Record<string, unknown> {
  const cleaned = pickAllowedKeys(adjustment as unknown as Record<string, unknown>, ADJUSTMENT_CREATE_KEYS);
  cleaned.status = 'PENDING_ADMIN';
  cleaned.requestedByUid = actorUid;
  cleaned.requestedByEmail = actorEmail || adjustment.requestedByEmail;
  if (!cleaned.createdAt) cleaned.createdAt = fallbackIso;
  if (typeof cleaned.reason === 'string') {
    cleaned.reason = cleaned.reason.slice(0, 400);
  }
  return cleaned;
}
