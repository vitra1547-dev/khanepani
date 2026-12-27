import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import { buildExplicitSeedSamples } from '../data/seedSamples';
import { buildBackupPayload } from './backup';
import {
  EXCEL_MIME_TYPE,
  EXCEL_SHEET_NAMES,
  buildExcelBackupBytes,
  buildExcelWorkbookFromPayload,
} from './excelBackup';

test('buildExcelWorkbookFromPayload and buildExcelBackupBytes produce valid multi-sheet .xlsx containing all records', () => {
  const seed = buildExplicitSeedSamples('admin_test', '2026-12-27T00:00:00.000Z');
  const payload = buildBackupPayload({
    settings: {
      organizationName: 'चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति',
      address: 'अर्जुनधारा न.पा-१० र ११, (झापा)',
      fiscalYear: '2083/84 (साउन–असार)',
      lockedMonths: [],
    },
    consumers: seed.consumers,
    readings: seed.readings,
    bills: seed.bills,
    adjustments: [],
    journals: seed.journals,
    exportedByEmail: 'dhamala.manoj99@gmail.com',
    exportedAt: '2026-12-27T07:20:00.000Z',
  });

  const wb = buildExcelWorkbookFromPayload(payload);
  assert.deepEqual(wb.SheetNames, [...EXCEL_SHEET_NAMES]);

  const bytes = buildExcelBackupBytes(payload);
  assert.equal(EXCEL_MIME_TYPE, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 1000);
  // Standard ZIP / XLSX header signature ('P', 'K')
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);

  const parsedWb = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(parsedWb.SheetNames, [...EXCEL_SHEET_NAMES]);

  const consumersSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['उपभोक्ताहरू']);
  const readingsSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['मिटर रिडिङ']);
  const billsSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['बिलहरू']);
  const adjustmentsSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['समायोजनहरू']);
  const journalsSheet = XLSX.utils.sheet_to_json<Record<string, unknown>>(parsedWb.Sheets['जर्नल लेखा']);

  assert.equal(consumersSheet.length, seed.consumers.length);
  assert.equal(readingsSheet.length, seed.readings.length);
  assert.equal(billsSheet.length, seed.bills.length);
  assert.equal(adjustmentsSheet.length, 0);
  const expectedJournalLines = seed.journals.reduce((n, j) => n + Math.max(1, j.lines.length), 0);
  assert.equal(journalsSheet.length, expectedJournalLines);
  assert.equal(consumersSheet[0]['वडा'] === '10' || consumersSheet[0]['वडा'] === '11', true);
});
