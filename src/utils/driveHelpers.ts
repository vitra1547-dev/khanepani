import { getNepalDateTimeParts, getNepalTodayIsoDate } from './nepalTime';
import { toNepaliDigits } from './waterBilling';

export const DRIVE_FOLDER_NAME = 'Chuthai-Salbari-Khanepani-Data';
export const DRIVE_PRIMARY_FILE_NAME = 'chuthai-salbari-database.json';
export const DRIVE_EXCEL_PRIMARY_FILE_NAME = 'chuthai-salbari-database.xlsx';

export function buildDriveBackupFilename(dateIso?: string): string {
  if (!dateIso) {
    return `chuthai-salbari-backup-${getNepalDateTimeParts().compactTimestamp}.json`;
  }
  const safe = dateIso.replace(/[^0-9]/g, '');
  if (safe.length >= 12) {
    return `chuthai-salbari-backup-${safe.slice(0, 4)}-${safe.slice(4, 6)}-${safe.slice(6, 8)}-${safe.slice(8, 12)}.json`;
  }
  return `chuthai-salbari-backup-${getNepalTodayIsoDate()}.json`;
}

export function buildDriveExcelBackupFilename(dateIso?: string): string {
  if (!dateIso) {
    return `chuthai-salbari-backup-${getNepalDateTimeParts().compactTimestamp}.xlsx`;
  }
  const safe = dateIso.replace(/[^0-9]/g, '');
  if (safe.length >= 12) {
    return `chuthai-salbari-backup-${safe.slice(0, 4)}-${safe.slice(4, 6)}-${safe.slice(6, 8)}-${safe.slice(8, 12)}.xlsx`;
  }
  return `chuthai-salbari-backup-${getNepalTodayIsoDate()}.xlsx`;
}

export function formatDriveFileSize(sizeBytes?: string | number): string {
  const n = typeof sizeBytes === 'string' ? Number(sizeBytes) : sizeBytes;
  if (!n || !Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${toNepaliDigits(Math.round(n))} B`;
  if (n < 1024 * 1024) return `${toNepaliDigits(Math.round((n / 1024) * 10) / 10)} KB`;
  return `${toNepaliDigits(Math.round((n / (1024 * 1024)) * 100) / 100)} MB`;
}

export function buildDriveMultipartBody(
  metadata: Record<string, unknown>,
  jsonContent: string,
  boundary = 'chuthai_drive_boundary_v1',
): { body: string; contentType: string } {
  const body =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${jsonContent}\r\n` +
    `--${boundary}--`;
  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export function buildDriveBinaryMultipartBody(
  metadata: Record<string, unknown>,
  contentBytes: Uint8Array,
  mimeType: string,
  boundary = 'chuthai_drive_binary_boundary_v1',
): { body: Blob; contentType: string } {
  const header =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footer = `\r\n--${boundary}--`;
  const safeBytes = new Uint8Array(contentBytes.byteLength);
  safeBytes.set(contentBytes);
  return {
    body: new Blob([header, safeBytes, footer]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export function mapDriveApiError(status: number, fallbackMessage?: string): string {
  if (status === 401) {
    return 'Google Drive जडानको समय सकिएको छ। कृपया पुनः Google Drive जडान गर्नुहोस्।';
  }
  if (status === 403) {
    return 'Google Drive अनुमति अस्वीकृत भयो वा भण्डारण/कोटा सीमा पुग्यो। कृपया पुनः प्रयास गर्नुहोस्।';
  }
  if (status === 404) {
    return 'चयन गरिएको फाइल Google Drive मा फेला परेन। कृपया सूची रिफ्रेस गर्नुहोस्।';
  }
  if (status >= 500) {
    return 'Google Drive सर्भरमा अस्थायी समस्या आएको छ। केही समयपछि पुनः प्रयास गर्नुहोस्।';
  }
  return fallbackMessage || `Google Drive अनुरोध असफल भयो (${status})।`;
}

export function mapDriveConnectError(rawError: unknown): string {
  const msg = rawError instanceof Error ? rawError.message : String(rawError);
  const lower = msg.toLowerCase();
  if (
    lower.includes('popup-closed-by-user') ||
    lower.includes('cancelled-popup-request') ||
    lower.includes('access_denied') ||
    lower.includes('verification')
  ) {
    return 'Google Drive अनुमति विन्डो पूरा नहुँदै बन्द भयो वा Google ले रोक्यो। कृपया पप-अप अनुमति दिई पुनः प्रयास गर्नुहोस् (परीक्षण अवस्थामा Test users मा इमेल थपिएको सुनिश्चित गर्नुहोस्)।';
  }
  if (lower.includes('popup-blocked')) {
    return 'ब्राउजरले Google Drive अनुमति पप-अप रोक्यो। कृपया पप-अप अनुमति दिएर पुनः क्लिक गर्नुहोस्।';
  }
  return msg || 'Google Drive जडान गर्न सकिएन।';
}
