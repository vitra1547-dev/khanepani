import { initializeApp, getApps } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'dhamala.manoj99@gmail.com';
export const COMMITTEE_GMAIL_EMAIL = 'khanepani.chuthaisalbari@gmail.com';
export const BOOTSTRAP_ADMIN_EMAILS = [
  BOOTSTRAP_ADMIN_EMAIL,
  COMMITTEE_GMAIL_EMAIL,
] as const;
export const GMAIL_SCOPES = ['https://www.googleapis.com/auth/gmail.send'] as const;
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return BOOTSTRAP_ADMIN_EMAILS.some((adminEmail) => adminEmail === normalized);
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const gmailSenderApp =
  getApps().find((a) => a.name === 'gmailSender') ?? initializeApp(firebaseConfig, 'gmailSender');
const driveStorageApp =
  getApps().find((a) => a.name === 'driveStorage') ?? initializeApp(firebaseConfig, 'driveStorage');

// Always bind explicitly to the provisioned Firestore database ID
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-3e4d64de-a654-4c1f-a22b-dfb8fcee3381';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);
export const gmailAuth = getAuth(gmailSenderApp);
export const driveAuth = getAuth(driveStorageApp);

// Keep Firebase account identity persisted locally across reloads/restarts
for (const instance of [auth, gmailAuth, driveAuth]) {
  void setPersistence(instance, browserLocalPersistence).catch(() => {
    // Fallback gracefully in restricted browsing environments
  });
}

// Main app login uses standard Firebase Google Sign-In only (avoids restricted-scope OAuth block on login)
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const gmailProvider = new GoogleAuthProvider();
for (const scope of GMAIL_SCOPES) {
  gmailProvider.addScope(scope);
}
// Use login_hint without forcing re-consent so previously authorized accounts renew smoothly
gmailProvider.setCustomParameters({
  login_hint: COMMITTEE_GMAIL_EMAIL,
});

export const driveProvider = new GoogleAuthProvider();
for (const scope of DRIVE_SCOPES) {
  driveProvider.addScope(scope);
}

// Strict in-memory only OAuth access token caches (never stored in localStorage/sessionStorage)
const ACCESS_TOKEN_TTL_MS = 55 * 60 * 1000;
let cachedGmailAccessToken: string | null = null;
let cachedGmailEmail: string | null = null;
let cachedGmailExpiresAt = 0;
let cachedDriveAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;
let cachedDriveExpiresAt = 0;

export function setCachedGmailSession(email: string | null, accessToken: string | null): void {
  cachedGmailEmail = email;
  cachedGmailAccessToken = accessToken;
  cachedGmailExpiresAt = accessToken ? Date.now() + ACCESS_TOKEN_TTL_MS : 0;
}

export function getCachedGmailSession(): {
  email: string | null;
  accessToken: string | null;
  expiresAt: number;
  isExpired: boolean;
} {
  const isExpired = Boolean(cachedGmailAccessToken && cachedGmailExpiresAt > 0 && Date.now() >= cachedGmailExpiresAt);
  return {
    email: cachedGmailEmail,
    accessToken: isExpired ? null : cachedGmailAccessToken,
    expiresAt: cachedGmailExpiresAt,
    isExpired,
  };
}

export function clearCachedGmailSession(): void {
  cachedGmailEmail = null;
  cachedGmailAccessToken = null;
  cachedGmailExpiresAt = 0;
}

export function setCachedDriveSession(email: string | null, accessToken: string | null): void {
  cachedDriveEmail = email;
  cachedDriveAccessToken = accessToken;
  cachedDriveExpiresAt = accessToken ? Date.now() + ACCESS_TOKEN_TTL_MS : 0;
}

export function getCachedDriveSession(): {
  email: string | null;
  accessToken: string | null;
  expiresAt: number;
  isExpired: boolean;
} {
  const isExpired = Boolean(cachedDriveAccessToken && cachedDriveExpiresAt > 0 && Date.now() >= cachedDriveExpiresAt);
  return {
    email: cachedDriveEmail,
    accessToken: isExpired ? null : cachedDriveAccessToken,
    expiresAt: cachedDriveExpiresAt,
    isExpired,
  };
}

export function clearCachedDriveSession(): void {
  cachedDriveEmail = null;
  cachedDriveAccessToken = null;
  cachedDriveExpiresAt = 0;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{ online: boolean; error?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { online: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline') || message.includes('unavailable')) {
      return { online: false, error: 'क्लाउड सर्भरसँग जडान हुन सकेन (Offline)। इन्टरनेट जाँच गर्नुहोस्।' };
    }
    return { online: true };
  }
}
