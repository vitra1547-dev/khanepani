import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRIVE_EXCEL_PRIMARY_FILE_NAME,
  DRIVE_PRIMARY_FILE_NAME,
  buildDriveBackupFilename,
  buildDriveBinaryMultipartBody,
  buildDriveExcelBackupFilename,
  buildDriveMultipartBody,
  formatDriveFileSize,
  mapDriveApiError,
  mapDriveConnectError,
} from './driveHelpers';

test('buildDriveBackupFilename and buildDriveExcelBackupFilename generate timestamped filenames', () => {
  assert.equal(
    buildDriveBackupFilename('2026-12-27T06:04:37.000Z'),
    'chuthai-salbari-backup-2026-12-27-0604.json',
  );
  assert.equal(
    buildDriveExcelBackupFilename('2026-12-27T06:04:37.000Z'),
    'chuthai-salbari-backup-2026-12-27-0604.xlsx',
  );
  assert.equal(DRIVE_PRIMARY_FILE_NAME, 'chuthai-salbari-database.json');
  assert.equal(DRIVE_EXCEL_PRIMARY_FILE_NAME, 'chuthai-salbari-database.xlsx');
});

test('formatDriveFileSize formats bytes, KB, and MB in Nepali numerals', () => {
  assert.equal(formatDriveFileSize('0'), '—');
  assert.equal(formatDriveFileSize(undefined), '—');
  assert.equal(formatDriveFileSize('512'), '५१२ B');
  assert.equal(formatDriveFileSize('2048'), '२ KB');
  assert.equal(formatDriveFileSize(String(2 * 1024 * 1024)), '२ MB');
});

test('buildDriveMultipartBody produces valid multipart/related body with metadata and JSON content', () => {
  const { body, contentType } = buildDriveMultipartBody(
    { name: 'test.json', mimeType: 'application/json' },
    '{"ok":true}',
    'test_boundary',
  );
  assert.equal(contentType, 'multipart/related; boundary=test_boundary');
  assert.ok(body.includes('--test_boundary\r\n'));
  assert.ok(body.includes('"name":"test.json"'));
  assert.ok(body.includes('{"ok":true}'));
  assert.ok(body.endsWith('--test_boundary--'));
});

test('buildDriveBinaryMultipartBody preserves binary bytes inside multipart/related Blob', async () => {
  const sampleBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x7f]);
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const { body, contentType } = buildDriveBinaryMultipartBody(
    { name: 'db.xlsx', mimeType: mime },
    sampleBytes,
    mime,
    'bin_boundary',
  );
  assert.equal(contentType, 'multipart/related; boundary=bin_boundary');
  const buf = new Uint8Array(await body.arrayBuffer());
  const text = new TextDecoder().decode(buf);
  assert.ok(text.includes('--bin_boundary\r\n'));
  assert.ok(text.includes('"name":"db.xlsx"'));
  assert.ok(text.includes(`Content-Type: ${mime}\r\n\r\n`));
  assert.ok(text.endsWith('--bin_boundary--'));
  // Ensure exact binary sequence [0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0x7f] exists intact
  let found = false;
  for (let i = 0; i <= buf.length - sampleBytes.length; i++) {
    if (sampleBytes.every((b, idx) => buf[i + idx] === b)) {
      found = true;
      break;
    }
  }
  assert.equal(found, true);
});

test('mapDriveApiError and mapDriveConnectError return clear Nepali messages', () => {
  assert.ok(mapDriveApiError(401).includes('समय सकिएको'));
  assert.ok(mapDriveApiError(403).includes('अनुमति'));
  assert.ok(mapDriveApiError(404).includes('फेला परेन'));
  assert.ok(mapDriveApiError(503).includes('अस्थायी समस्या'));
  assert.ok(mapDriveConnectError(new Error('auth/popup-blocked')).includes('पप-अप'));
  assert.ok(mapDriveConnectError(new Error('auth/popup-closed-by-user')).includes('अनुमति विन्डो'));
});
