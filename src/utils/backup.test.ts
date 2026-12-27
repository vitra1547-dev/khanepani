import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExplicitSeedSamples } from '../data/seedSamples';
import type { BillRecord, JournalEntryRecord } from '../types/water';
import {
  BACKUP_FORMAT_ID,
  buildBackupFilename,
  buildBackupPayload,
  parseAndValidateBackupJson,
  sanitizeBillForInitialCreate,
  sanitizeConsumerForImport,
  sanitizeJournalForImport,
  sanitizeReadingForImport,
  serializeBackupPayload,
} from './backup';

test('buildBackupFilename creates deterministic date-stamped JSON filename', () => {
  assert.equal(buildBackupFilename('2026-12-27T05:54:19.000Z'), 'chuthai-salbari-backup-2026-12-27.json');
});

test('buildBackupPayload + parseAndValidateBackupJson round-trips full backup and preserves raw paidAmount', () => {
  const seed = buildExplicitSeedSamples('admin-uid-1', '2026-12-27T10:00:00.000Z');
  const paidBill: BillRecord = {
    ...seed.bills[0],
    status: 'बुझाइएको',
    settledAmount: 140,
    paidAmount: 140,
    paymentDate: '2026-12-27',
    paidAt: '2026-12-27T10:05:00.000Z',
    paymentMethod: 'नगद',
    receiptNo: 'RCPT-001',
  };
  const bills = [paidBill, ...seed.bills.slice(1)];

  const payload = buildBackupPayload({
    settings: {
      organizationName: 'चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति',
      address: 'अर्जुनधारा न.पा-१० र ११, (झापा)',
      fiscalYear: '२०८३/८४',
      lockedMonths: ['2083-06'],
    },
    consumers: seed.consumers,
    readings: seed.readings,
    bills,
    adjustments: [],
    journals: seed.journals,
    exportedByEmail: 'khanepani.chuthaisalbari@gmail.com',
    exportedAt: '2026-12-27T10:10:00.000Z',
  });

  assert.equal(payload.format, BACKUP_FORMAT_ID);
  assert.equal(payload.bills[0].paidAmount, 140);

  const json = serializeBackupPayload(payload);
  const parsed = parseAndValidateBackupJson(json);

  assert.equal(parsed.ok, true);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.summary?.consumers, seed.consumers.length);
  assert.equal(parsed.summary?.readings, seed.readings.length);
  assert.equal(parsed.summary?.bills, bills.length);
  assert.equal(parsed.summary?.paidBills, 1);
  assert.equal(parsed.summary?.journals, seed.journals.length);
  assert.equal(parsed.summary?.hasSettings, true);
  assert.equal(parsed.summary?.isLegacyFormat, false);
  // Raw paidAmount MUST remain 140 untouched
  assert.equal(parsed.payload?.bills[0].paidAmount, 140);
});

test('parseAndValidateBackupJson accepts legacy payload shape with warning', () => {
  const seed = buildExplicitSeedSamples('admin-uid-1', '2026-12-27T10:00:00.000Z');
  const legacy = JSON.stringify({
    consumers: seed.consumers,
    readings: seed.readings,
    bills: seed.bills,
    adjustments: [],
  });
  const parsed = parseAndValidateBackupJson(legacy);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.summary?.isLegacyFormat, true);
  assert.ok(parsed.warnings.length >= 1);
});

test('parseAndValidateBackupJson rejects malformed JSON, invalid ward, orphan bills, and unbalanced journals', () => {
  assert.equal(parseAndValidateBackupJson('{not json').ok, false);

  const seed = buildExplicitSeedSamples('admin-uid-1', '2026-12-27T10:00:00.000Z');
  const badJournal: JournalEntryRecord = {
    ...seed.journals[0],
    totalDebit: 500,
    totalCredit: 400,
  };
  const badPayload = {
    consumers: [{ ...seed.consumers[0], ward: '12' }],
    readings: [],
    bills: [seed.bills[0]],
    journals: [badJournal],
  };
  const res = parseAndValidateBackupJson(JSON.stringify(badPayload));
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('अमान्य वडा')));
  assert.ok(res.errors.some((e) => e.includes('orphan bills')));
  assert.ok(res.errors.some((e) => e.includes('सन्तुलनमा छैन')));
});

test('parseAndValidateBackupJson warns about pre-decided adjustments under Maker-Checker rule', () => {
  const seed = buildExplicitSeedSamples('admin-uid-1', '2026-12-27T10:00:00.000Z');
  const res = parseAndValidateBackupJson(
    JSON.stringify({
      consumers: seed.consumers,
      readings: seed.readings,
      bills: seed.bills,
      adjustments: [
        {
          id: 'ADJ_1',
          billId: seed.bills[0].billId,
          consumerId: seed.consumers[0].id,
          consumerName: seed.consumers[0].name,
          ward: '10',
          billingMonth: '2083-09',
          type: 'CREDIT_NOTE',
          amount: 25,
          reason: 'छुट',
          status: 'APPROVED',
          requestedByUid: 'u1',
          requestedByEmail: 'a@example.com',
          createdAt: '2026-12-27T10:00:00.000Z',
        },
      ],
    }),
  );
  assert.equal(res.ok, true);
  assert.ok(res.warnings.some((w) => w.includes('Maker-Checker')));
});

test('Firestore import sanitizers enforce creator UID and initial unpaid bill rule state', () => {
  const seed = buildExplicitSeedSamples('old-uid', '2026-12-27T10:00:00.000Z');
  const paidBill: BillRecord = {
    ...seed.bills[0],
    status: 'बुझाइएको',
    settledAmount: 150,
    paidAmount: 150,
    paymentDate: '2026-12-27',
    paidAt: '2026-12-27T10:05:00.000Z',
    paymentMethod: 'नगद',
    receiptNo: 'R-1',
    settledByBillId: 'CUST001_2083_10',
  };

  const c = sanitizeConsumerForImport(seed.consumers[0], 'new-admin', '2026-12-27T12:00:00.000Z');
  const r = sanitizeReadingForImport(seed.readings[0], 'new-admin', '2026-12-27T12:00:00.000Z');
  const b = sanitizeBillForInitialCreate(paidBill, 'new-admin', '2026-12-27T12:00:00.000Z');
  const j = sanitizeJournalForImport(seed.journals[0], 'new-admin', '2026-12-27T12:00:00.000Z');

  assert.equal(c.createdByUid, 'new-admin');
  assert.equal(r.createdByUid, 'new-admin');
  assert.equal(j.createdByUid, 'new-admin');

  assert.equal(b.createdByUid, 'new-admin');
  assert.equal(b.status, 'बाँकी');
  assert.equal(b.paidAmount, 0);
  assert.equal(b.isLocked, true);
  assert.equal(b.isVoided, false);
  assert.equal('settledByBillId' in b, false);
  assert.equal('paymentDate' in b, false);
  assert.equal('settledAmount' in b, false);
});
