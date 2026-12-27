import { GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  clearCachedDriveSession,
  driveAuth,
  driveProvider,
  getCachedDriveSession,
  setCachedDriveSession,
} from './firebase';
import {
  serializeBackupPayload,
  type WaterBackupPayload,
} from '../utils/backup';
import {
  DRIVE_EXCEL_PRIMARY_FILE_NAME,
  DRIVE_FOLDER_NAME,
  DRIVE_PRIMARY_FILE_NAME,
  buildDriveBackupFilename,
  buildDriveBinaryMultipartBody,
  buildDriveExcelBackupFilename,
  buildDriveMultipartBody,
  mapDriveApiError,
  mapDriveConnectError,
} from '../utils/driveHelpers';
import { EXCEL_MIME_TYPE, buildExcelBackupBytes } from '../utils/excelBackup';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  isPrimary: boolean;
  isExcel: boolean;
  isExcelPrimary: boolean;
}

export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export async function connectGoogleDrive(
  loginHint?: string | null,
): Promise<{ email: string; accessToken: string }> {
  try {
    const hint = (loginHint || driveAuth.currentUser?.email || '').trim();
    driveProvider.setCustomParameters(hint ? { login_hint: hint } : {});
    const result = await signInWithPopup(driveAuth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    const email = result.user.email ?? '';
    if (!accessToken) {
      throw new Error('Google Drive पहुँच टोकन प्राप्त हुन सकेन। कृपया पुनः प्रयास गर्नुहोस्।');
    }
    setCachedDriveSession(email, accessToken);
    return { email, accessToken };
  } catch (error) {
    throw new Error(mapDriveConnectError(error));
  }
}

export async function disconnectGoogleDrive(): Promise<void> {
  clearCachedDriveSession();
  try {
    await signOut(driveAuth);
  } catch {
    // Ignore secondary auth sign-out errors
  }
}

function requireDriveToken(): string {
  const { accessToken } = getCachedDriveSession();
  if (!accessToken) {
    throw new DriveApiError(401, mapDriveApiError(401));
  }
  return accessToken;
}

async function driveFetch(url: string, init: RequestInit): Promise<Response> {
  const token = requireDriveToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });

  if (!res.ok) {
    let rawMsg = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      rawMsg = errJson.error?.message ?? '';
    } catch {
      // Ignore parse failures
    }
    if (res.status === 401) {
      clearCachedDriveSession();
    }
    throw new DriveApiError(res.status, mapDriveApiError(res.status, rawMsg));
  }
  return res;
}

/**
 * Finds or creates the dedicated committee data folder in Google Drive (`drive.file` scope).
 */
export async function ensureDriveDataFolder(): Promise<string> {
  const q = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const searchRes = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name)&pageSize=5`,
    { method: 'GET' },
  );
  const searchData = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/**
 * Lists all `.json` and `.xlsx` data/backup files inside the committee's Google Drive folder.
 */
export async function listDriveDataFiles(): Promise<{ folderId: string; files: DriveFileMeta[] }> {
  const folderId = await ensureDriveDataFolder();
  const q = encodeURIComponent(
    `'${folderId}' in parents and (mimeType = 'application/json' or mimeType = '${EXCEL_MIME_TYPE}') and trashed = false`,
  );
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=50&fields=files(id,name,mimeType,modifiedTime,size)`,
    { method: 'GET' },
  );
  const data = (await res.json()) as {
    files?: Array<{ id: string; name: string; mimeType: string; modifiedTime?: string; size?: string }>;
  };
  const files: DriveFileMeta[] = (data.files ?? []).map((f) => {
    const isExcel = f.mimeType === EXCEL_MIME_TYPE || f.name.toLowerCase().endsWith('.xlsx');
    return {
      ...f,
      isPrimary: f.name === DRIVE_PRIMARY_FILE_NAME,
      isExcel,
      isExcelPrimary: f.name === DRIVE_EXCEL_PRIMARY_FILE_NAME,
    };
  });
  return { folderId, files };
}

/**
 * Uploads a complete JSON payload either to the primary live file (create or PATCH overwrite)
 * or as a new timestamped backup snapshot file inside the committee Drive folder.
 */
export async function saveSnapshotToDrive(params: {
  payload: WaterBackupPayload;
  mode: 'PRIMARY' | 'BACKUP';
  existingPrimaryFileId?: string | null;
}): Promise<DriveFileMeta> {
  const folderId = await ensureDriveDataFolder();
  const jsonContent = serializeBackupPayload(params.payload);

  if (params.mode === 'PRIMARY' && params.existingPrimaryFileId) {
    const metadata = { name: DRIVE_PRIMARY_FILE_NAME, mimeType: 'application/json' };
    const { body, contentType } = buildDriveMultipartBody(metadata, jsonContent);
    const res = await driveFetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(params.existingPrimaryFileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': contentType },
        body,
      },
    );
    const updated = (await res.json()) as Omit<DriveFileMeta, 'isPrimary' | 'isExcel' | 'isExcelPrimary'>;
    return { ...updated, isPrimary: true, isExcel: false, isExcelPrimary: false };
  }

  const fileName =
    params.mode === 'PRIMARY'
      ? DRIVE_PRIMARY_FILE_NAME
      : buildDriveBackupFilename(params.payload.exportedAt);
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
  };
  const { body, contentType } = buildDriveMultipartBody(metadata, jsonContent);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
  );
  const created = (await res.json()) as Omit<DriveFileMeta, 'isPrimary' | 'isExcel' | 'isExcelPrimary'>;
  return {
    ...created,
    isPrimary: fileName === DRIVE_PRIMARY_FILE_NAME,
    isExcel: false,
    isExcelPrimary: false,
  };
}

/**
 * Uploads all application data as a multi-sheet `.xlsx` Excel workbook to Google Drive
 * (creating or overwriting `chuthai-salbari-database.xlsx` or creating a timestamped `.xlsx`).
 */
export async function saveExcelSnapshotToDrive(params: {
  payload: WaterBackupPayload;
  mode?: 'PRIMARY' | 'BACKUP';
  existingExcelPrimaryFileId?: string | null;
}): Promise<DriveFileMeta> {
  const mode = params.mode ?? 'PRIMARY';
  const folderId = await ensureDriveDataFolder();
  const excelBytes = buildExcelBackupBytes(params.payload);

  if (mode === 'PRIMARY' && params.existingExcelPrimaryFileId) {
    const metadata = { name: DRIVE_EXCEL_PRIMARY_FILE_NAME, mimeType: EXCEL_MIME_TYPE };
    const { body, contentType } = buildDriveBinaryMultipartBody(metadata, excelBytes, EXCEL_MIME_TYPE);
    const res = await driveFetch(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(params.existingExcelPrimaryFileId)}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': contentType },
        body,
      },
    );
    const updated = (await res.json()) as Omit<DriveFileMeta, 'isPrimary' | 'isExcel' | 'isExcelPrimary'>;
    return { ...updated, isPrimary: false, isExcel: true, isExcelPrimary: true };
  }

  const fileName =
    mode === 'PRIMARY'
      ? DRIVE_EXCEL_PRIMARY_FILE_NAME
      : buildDriveExcelBackupFilename(params.payload.exportedAt);
  const metadata = {
    name: fileName,
    mimeType: EXCEL_MIME_TYPE,
    parents: [folderId],
  };
  const { body, contentType } = buildDriveBinaryMultipartBody(metadata, excelBytes, EXCEL_MIME_TYPE);
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
  );
  const created = (await res.json()) as Omit<DriveFileMeta, 'isPrimary' | 'isExcel' | 'isExcelPrimary'>;
  return {
    ...created,
    isPrimary: false,
    isExcel: true,
    isExcelPrimary: fileName === DRIVE_EXCEL_PRIMARY_FILE_NAME,
  };
}

/**
 * Reads the raw JSON text content of a Google Drive file.
 */
export async function readDriveJsonFile(fileId: string): Promise<string> {
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
    method: 'GET',
  });
  return res.text();
}

/**
 * Reads binary file bytes (e.g. `.xlsx`) from Google Drive.
 */
export async function readDriveBinaryFile(fileId: string): Promise<ArrayBuffer> {
  const res = await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
    method: 'GET',
  });
  return res.arrayBuffer();
}

/**
 * Permanently deletes a file from Google Drive (caller MUST obtain explicit user confirmation first).
 */
export async function deleteDriveDataFile(fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}
