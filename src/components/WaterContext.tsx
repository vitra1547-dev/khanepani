import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  COMMITTEE_GMAIL_EMAIL,
  auth,
  clearCachedDriveSession,
  clearCachedGmailSession,
  driveAuth,
  getCachedDriveSession,
  getCachedGmailSession,
  gmailAuth,
  googleProvider,
  isBootstrapAdminEmail,
  testConnection,
} from '../lib/firebase';
import {
  bulkAssignTestingEmailsToConsumers,
  cacheFirestoreBillsAndAdjustments,
  createConsumer,
  decideBillAdjustment,
  fetchMyAdminProfile,
  generateReadingAndBillAtomic,
  importBackupDataToFirestore,
  importConsumersBatch,
  incrementBillPrintCount,
  type BackupImportResult,
  loadExplicitSeedSamples,
  payBillAtomic,
  postBankDepositJournal,
  postExpenseJournal,
  reconcileLegacyFifoSettlements,
  recordBillEmailDeliveryStatus,
  requestBillAdjustment,
  resetAllWaterBills,
  saveOrganizationSettings,
  softVoidConsumer,
  subscribeAdjustments,
  subscribeAdmins,
  subscribeAuditLogs,
  subscribeBills,
  subscribeConsumers,
  subscribeJournalEntries,
  subscribeMeterReadings,
  subscribeSettings,
  updateConsumer,
  upsertStaffRole,
} from '../lib/firestoreService';
import {
  connectCommitteeGmail,
  disconnectCommitteeGmail,
  sendBillPdfViaGmail,
} from '../lib/gmailService';
import {
  DriveApiError,
  connectGoogleDrive,
  deleteDriveDataFile,
  disconnectGoogleDrive,
  listDriveDataFiles,
  readDriveBinaryFile,
  readDriveJsonFile,
  saveExcelSnapshotToDrive,
  saveSnapshotToDrive,
  type DriveFileMeta,
} from '../lib/googleDriveService';
import type {
  AdjustmentType,
  AdminUserRecord,
  AtomicBillResult,
  AuditLogRecord,
  BillAdjustmentRecord,
  BillPdfDocumentKind,
  BillRecord,
  ConsumerRecord,
  JournalEntryRecord,
  MeterCondition,
  MeterReadingRecord,
  OrganizationSettings,
  PaymentMethod,
  UserRole,
  Ward,
} from '../types/water';
import type { WaterBackupPayload } from '../utils/backup';
import {
  DEFAULT_TESTING_EMAILS_STRING,
  TESTING_CONSUMER_EMAILS,
  formatConsumerEmailString,
  parseConsumerEmailList,
  validateActiveGmailForAction,
} from '../utils/gmailMime';
import {
  applyManualOverride,
  buildFiscalBsMonthOptions,
  getBsMonthCodeForAdIso,
  getCurrentNepalBsMonthCode,
  getMsUntilNextNepalMidnight,
  getNepalTodayIsoDate,
  resolveAutoRollover,
  type AutoRolloverState,
  type BsMonthOption,
} from '../utils/nepalTime';
import {
  ALLOWED_WARDS,
  DEFAULT_FISCAL_YEAR,
  WATER_ORG_ADDRESS,
  WATER_ORG_NAME,
  buildBillPdfData,
  type ParsedBulkConsumerRow,
} from '../utils/waterBilling';

export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

interface WaterContextValue {
  // Auth & RBAC
  user: User | null;
  isAuthReady: boolean;
  isLoadingData: boolean;
  isOffline: boolean;
  role: UserRole | null;
  isAdmin: boolean;
  isStaff: boolean;
  hasAccess: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;

  // Committee Gmail OAuth Session (account persisted via Firebase; access token in-memory only)
  gmailConnectedEmail: string | null;
  gmailRememberedEmail: string | null;
  gmailError: string | null;
  isGmailConnected: boolean;
  isCommitteeOfficialGmail: boolean;
  connectGmail: () => Promise<void>;
  disconnectGmail: () => Promise<void>;

  // Google Drive Data Storage Session (account persisted via Firebase; access token in-memory only)
  driveConnectedEmail: string | null;
  driveRememberedEmail: string | null;
  driveError: string | null;
  isDriveConnected: boolean;
  driveFiles: DriveFileMeta[];
  driveLoading: boolean;
  drivePrimaryFileId: string | null;
  driveExcelPrimaryFileId: string | null;
  connectDrive: () => Promise<void>;
  disconnectDrive: () => Promise<void>;
  refreshDriveFiles: () => Promise<void>;
  saveToDrive: (payload: WaterBackupPayload, mode: 'PRIMARY' | 'BACKUP') => Promise<DriveFileMeta>;
  saveExcelToDrive: (payload: WaterBackupPayload, mode?: 'PRIMARY' | 'BACKUP') => Promise<DriveFileMeta>;
  readDriveFile: (fileId: string) => Promise<string>;
  readDriveBinary: (fileId: string) => Promise<ArrayBuffer>;
  removeDriveFile: (fileId: string) => Promise<void>;

  // Theme (only UI pref in localStorage)
  theme: 'light' | 'dark';
  toggleTheme: () => void;

  // Cloud-First State
  settings: OrganizationSettings;
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  rawBills: BillRecord[];
  bills: BillRecord[]; // Strictly 1-to-1 reading-linked
  rawAdjustments: BillAdjustmentRecord[];
  adjustments: BillAdjustmentRecord[];
  journals: JournalEntryRecord[];
  auditLogs: AuditLogRecord[];
  admins: AdminUserRecord[];
  droppedOrphanCount: number;
  isDatabaseEmpty: boolean;

  // Real-time Nepal Timezone (Asia/Kathmandu, UTC+05:45) & Automatic BS Calendar
  todayIsoDate: string;
  currentNepalBsMonth: string;
  bsMonthOptions: BsMonthOption[];
  activeMonth: string;
  isActiveMonthManual: boolean;
  setActiveMonth: (month: string) => void;
  resetActiveMonthToAuto: () => void;

  // Toast notifications
  toasts: ToastMessage[];
  notify: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: number) => void;

  // Actions
  addConsumer: (params: {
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
  }) => Promise<void>;
  editConsumer: (
    existing: ConsumerRecord,
    patch: Pick<ConsumerRecord, 'name' | 'meterNumber' | 'ward' | 'address' | 'phone' | 'email' | 'connectionDate' | 'active' | 'initialReading'>,
  ) => Promise<void>;
  importConsumers: (params: {
    rows: readonly ParsedBulkConsumerRow[];
    connectionDate: string;
  }) => Promise<{ createdCount: number; skippedCount: number }>;
  assignTestingEmailsToAllConsumers: () => Promise<number>;
  voidConsumer: (consumer: ConsumerRecord) => Promise<void>;
  submitReadingAndGenerateBill: (params: {
    consumer: ConsumerRecord;
    billingMonth: string;
    readingDate: string;
    previousReading: number;
    currentReading: number;
    discount?: number;
    meterCondition?: MeterCondition;
    remarks?: string;
  }) => Promise<AtomicBillResult>;
  payBill: (params: {
    bill: BillRecord;
    paymentDate: string;
    paidAt: string;
    paymentMethod: PaymentMethod;
  }) => Promise<BillRecord>;
  sendBillPdfEmail: (params: {
    bill: BillRecord;
    kind: BillPdfDocumentKind;
    consumerOverride?: ConsumerRecord | null;
    settlingParent?: BillRecord | null;
    silentIfDisconnected?: boolean;
  }) => Promise<'SENT' | 'ALREADY_SENT' | 'FAILED' | 'NO_EMAIL' | 'NOT_CONNECTED'>;
  recordBillPrint: (bill: BillRecord) => Promise<number>;
  submitAdjustmentRequest: (params: {
    bill: BillRecord;
    type: AdjustmentType;
    amount: number;
    reason: string;
  }) => Promise<void>;
  reviewAdjustment: (params: {
    adjustment: BillAdjustmentRecord;
    decision: 'APPROVED' | 'REJECTED';
    decisionNote: string;
  }) => Promise<void>;
  recordExpense: (params: {
    entryDate: string;
    billingMonth: string;
    expenseAccountCode: string;
    grossAmount: number;
    tdsAmount: number;
    settlementAccountCode: '1110' | '1120' | '2210';
    description: string;
  }) => Promise<void>;
  recordBankDeposit: (params: {
    entryDate: string;
    billingMonth: string;
    amount: number;
    description: string;
  }) => Promise<void>;
  updateSettings: (next: Omit<OrganizationSettings, 'updatedAt' | 'updatedByUid'>) => Promise<void>;
  saveStaffRole: (params: {
    uid: string;
    email: string;
    displayName?: string;
    role: UserRole;
    active: boolean;
  }) => Promise<void>;
  loadSeedSamplesExplicit: () => Promise<number>;
  reconcileLegacyFifo: () => Promise<number>;
  resetAllBills: () => Promise<{
    deletedBills: number;
    deletedReadings: number;
    deletedAdjustments: number;
    deletedJournals: number;
    preservedConsumers: number;
  }>;
  importOfflineBackup: (params: {
    payload: WaterBackupPayload;
    includeSettings: boolean;
    onProgress?: (label: string, done: number, total: number) => void;
  }) => Promise<BackupImportResult>;
}

const WaterContext = createContext<WaterContextValue | null>(null);

const THEME_KEY = 'chuthai_water_theme';

function parseReadableError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(msg) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {
    // Plain error message
  }
  return msg;
}

export const WaterProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [role, setRole] = useState<UserRole | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [settings, setSettings] = useState<OrganizationSettings>({
    organizationName: WATER_ORG_NAME,
    address: WATER_ORG_ADDRESS,
    fiscalYear: DEFAULT_FISCAL_YEAR,
    lockedMonths: [],
    updatedAt: '',
    updatedByUid: '',
  });
  const [consumers, setConsumers] = useState<ConsumerRecord[]>([]);
  const [readings, setReadings] = useState<MeterReadingRecord[]>([]);
  const [rawBills, setRawBills] = useState<BillRecord[]>([]);
  const [rawAdjustments, setRawAdjustments] = useState<BillAdjustmentRecord[]>([]);
  const [journals, setJournals] = useState<JournalEntryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);

  const [todayIsoDate, setTodayIsoDate] = useState<string>(() => getNepalTodayIsoDate());
  const currentNepalBsMonth = useMemo(() => getBsMonthCodeForAdIso(todayIsoDate), [todayIsoDate]);
  const [activeMonthState, setActiveMonthState] = useState<AutoRolloverState>(() => ({
    value: getCurrentNepalBsMonthCode(),
    isManual: false,
  }));
  const activeMonth = activeMonthState.value;
  const isActiveMonthManual = activeMonthState.isManual;

  useEffect(() => {
    setActiveMonthState((prev) => resolveAutoRollover(prev, currentNepalBsMonth));
  }, [currentNepalBsMonth]);

  useEffect(() => {
    const syncNepalClock = () => {
      const nextDate = getNepalTodayIsoDate(new Date());
      setTodayIsoDate((prev) => (prev === nextDate ? prev : nextDate));
    };

    let timeoutId: number | undefined;
    const scheduleMidnightTimer = () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      const msUntilMidnight = getMsUntilNextNepalMidnight(new Date()) + 150;
      timeoutId = window.setTimeout(() => {
        syncNepalClock();
        scheduleMidnightTimer();
      }, msUntilMidnight);
    };

    scheduleMidnightTimer();
    const intervalId = window.setInterval(syncNepalClock, 30_000);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        syncNepalClock();
        scheduleMidnightTimer();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  const setActiveMonth = useCallback(
    (month: string) => {
      setActiveMonthState(applyManualOverride(month, currentNepalBsMonth));
    },
    [currentNepalBsMonth],
  );

  const resetActiveMonthToAuto = useCallback(() => {
    setActiveMonthState({ value: currentNepalBsMonth, isManual: false });
  }, [currentNepalBsMonth]);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [gmailConnectedEmail, setGmailConnectedEmail] = useState<string | null>(
    () => getCachedGmailSession().email,
  );
  const [gmailRememberedEmail, setGmailRememberedEmail] = useState<string | null>(
    () => gmailAuth.currentUser?.email ?? null,
  );
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [driveConnectedEmail, setDriveConnectedEmail] = useState<string | null>(
    () => getCachedDriveSession().email,
  );
  const [driveRememberedEmail, setDriveRememberedEmail] = useState<string | null>(
    () => driveAuth.currentUser?.email ?? null,
  );
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileMeta[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);
  const inFlightEmailKeysRef = useRef<Set<string>>(new Set());
  const autoSyncedTestingEmailsRef = useRef<string | null>(null);

  const notify = useCallback((kind: ToastMessage['kind'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [theme]);

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Persist remembered Gmail & Google Drive account identities across reloads
  useEffect(() => {
    const unsubGmail = onAuthStateChanged(gmailAuth, (gmailUser) => {
      setGmailRememberedEmail(gmailUser?.email ?? null);
    });
    const unsubDrive = onAuthStateChanged(driveAuth, (driveUser) => {
      setDriveRememberedEmail(driveUser?.email ?? null);
    });
    return () => {
      unsubGmail();
      unsubDrive();
    };
  }, []);

  // Auth listener & role resolution (never auto-seeds)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setAuthError(null);
      setUser(nextUser);

      if (!nextUser) {
        clearCachedGmailSession();
        setGmailConnectedEmail(null);
        setGmailError(null);
        setRole(null);
        setConsumers([]);
        setReadings([]);
        setRawBills([]);
        setRawAdjustments([]);
        setJournals([]);
        setAuditLogs([]);
        setAdmins([]);
        setIsAuthReady(true);
        return;
      }

      if (!nextUser.emailVerified) {
        setRole(null);
        setAuthError('तपाईंको Google इमेल प्रमाणित (Verified) छैन। कृपया प्रमाणित खाताबाट लगइन गर्नुहोस्।');
        setIsAuthReady(true);
        return;
      }

      const conn = await testConnection();
      setIsOffline(!conn.online);

      if (isBootstrapAdminEmail(nextUser.email)) {
        setRole('admin');
        setIsAuthReady(true);
        try {
          const existingAdmin = await fetchMyAdminProfile(nextUser.uid);
          if (!existingAdmin || existingAdmin.role !== 'admin' || !existingAdmin.active) {
            await upsertStaffRole({
              uid: nextUser.uid,
              email: nextUser.email || COMMITTEE_GMAIL_EMAIL,
              displayName: nextUser.displayName ?? undefined,
              role: 'admin',
              active: true,
              actorUid: nextUser.uid,
              actorEmail: nextUser.email || COMMITTEE_GMAIL_EMAIL,
            });
          }
        } catch {
          // Rules already grant bootstrap admin access directly via email token claim
        }
        return;
      }

      const profile = await fetchMyAdminProfile(nextUser.uid);
      if (profile && profile.active) {
        setRole(profile.role);
      } else {
        setRole(null);
        setAuthError('यो खातालाई प्रणालीमा पहुँच दिइएको छैन। कृपया प्रमुख एडमिनसँग सम्पर्क गर्नुहोस्।');
      }
      setIsAuthReady(true);
    });
    return () => unsub();
  }, []);

  const hasAccess = Boolean(user && user.emailVerified && role);
  const isAdmin = role === 'admin';
  const isStaff = role === 'admin' || role === 'operator';

  // Firestore realtime listeners gated strictly on verified auth + active role
  useEffect(() => {
    if (!isAuthReady || !hasAccess) return;
    setIsLoadingData(true);

    let readyCount = 0;
    const markLoaded = () => {
      readyCount += 1;
      if (readyCount >= 4) setIsLoadingData(false);
    };

    const onSubError = (err: unknown) => {
      setIsLoadingData(false);
      const text = parseReadableError(err);
      if (text.includes('offline') || text.includes('unavailable')) {
        setIsOffline(true);
      } else {
        notify('error', `डेटा लोड गर्न समस्या: ${text}`);
      }
    };

    const unsubs = [
      subscribeSettings((data) => {
        setSettings(data);
        markLoaded();
      }, onSubError),
      subscribeConsumers((data) => {
        setConsumers(data);
        markLoaded();
      }, onSubError),
      subscribeMeterReadings((data) => {
        setReadings(data);
        markLoaded();
      }, onSubError),
      subscribeBills((data) => {
        setRawBills(data);
        markLoaded();
      }, onSubError),
      subscribeAdjustments(setRawAdjustments, onSubError),
      subscribeJournalEntries(setJournals, onSubError),
      subscribeAuditLogs(setAuditLogs, onSubError),
    ];

    if (isAdmin) {
      unsubs.push(subscribeAdmins(setAdmins, onSubError));
    }

    const fallbackTimer = window.setTimeout(() => setIsLoadingData(false), 2500);
    return () => {
      window.clearTimeout(fallbackTimer);
      unsubs.forEach((u) => u());
    };
  }, [isAuthReady, hasAccess, isAdmin, notify]);

  // Ensure all active consumers (e.g. all 106 consumers) carry the 4 testing emails in Firestore once per session
  useEffect(() => {
    if (!hasAccess || !isStaff || !user?.uid || !user?.email || consumers.length === 0) return;
    if (autoSyncedTestingEmailsRef.current === user.uid) return;

    const needsTestingEmailSync = consumers.some((c) => {
      if (c.isVoided || !ALLOWED_WARDS.includes(c.ward)) return false;
      const list = parseConsumerEmailList(c.email);
      return (
        !TESTING_CONSUMER_EMAILS.every((em) => list.includes(em)) ||
        formatConsumerEmailString(c.email) !== DEFAULT_TESTING_EMAILS_STRING
      );
    });

    if (!needsTestingEmailSync) {
      autoSyncedTestingEmailsRef.current = user.uid;
      return;
    }

    autoSyncedTestingEmailsRef.current = user.uid;
    void bulkAssignTestingEmailsToConsumers({
      consumers,
      actorUid: user.uid,
      actorEmail: user.email,
    })
      .then((updatedCount) => {
        if (updatedCount > 0) {
          notify('success', `${updatedCount} जना उपभोक्तामा ४ वटै परीक्षण इमेल ठेगाना स्वतः सुरक्षित गरियो।`);
        }
      })
      .catch(() => {
        autoSyncedTestingEmailsRef.current = null;
      });
  }, [consumers, hasAccess, isStaff, notify, user?.email, user?.uid]);

  // Strict 1-to-1 reading-linked bill cache filter
  const { bills, adjustments, droppedOrphanCount } = useMemo(
    () => cacheFirestoreBillsAndAdjustments(rawBills, readings, rawAdjustments),
    [rawBills, readings, rawAdjustments],
  );

  const isDatabaseEmpty = hasAccess && !isLoadingData && consumers.length === 0 && rawBills.length === 0;

  const cachedGmailSession = getCachedGmailSession();
  const isGmailConnected = Boolean(
    gmailConnectedEmail && cachedGmailSession.accessToken && !cachedGmailSession.isExpired,
  );
  const isCommitteeOfficialGmail = Boolean(
    gmailConnectedEmail && gmailConnectedEmail.toLowerCase() === COMMITTEE_GMAIL_EMAIL,
  );
  const isDriveConnected = Boolean(driveConnectedEmail && getCachedDriveSession().accessToken);
  const drivePrimaryFileId = useMemo(
    () => driveFiles.find((f) => f.isPrimary)?.id ?? null,
    [driveFiles],
  );
  const driveExcelPrimaryFileId = useMemo(
    () => driveFiles.find((f) => f.isExcelPrimary)?.id ?? null,
    [driveFiles],
  );

  const handleDriveError = useCallback((error: unknown) => {
    const msg = error instanceof Error ? error.message : String(error);
    if (error instanceof DriveApiError && error.status === 401) {
      clearCachedDriveSession();
      setDriveConnectedEmail(null);
      setDriveFiles([]);
    }
    setDriveError(msg);
  }, []);

  const refreshDriveFiles = useCallback(async () => {
    if (!getCachedDriveSession().accessToken) return;
    setDriveLoading(true);
    setDriveError(null);
    try {
      const { files } = await listDriveDataFiles();
      setDriveFiles(files);
    } catch (error) {
      handleDriveError(error);
    } finally {
      setDriveLoading(false);
    }
  }, [handleDriveError]);

  const connectDrive = useCallback(async () => {
    setDriveError(null);
    try {
      const session = await connectGoogleDrive(driveRememberedEmail);
      setDriveConnectedEmail(session.email);
      setDriveRememberedEmail(session.email);
      notify('success', `Google Drive (${session.email}) सफलतापूर्वक जडान भयो।`);
      setDriveLoading(true);
      try {
        const { files } = await listDriveDataFiles();
        setDriveFiles(files);
      } catch (listError) {
        handleDriveError(listError);
      } finally {
        setDriveLoading(false);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Google Drive जडान असफल भयो।';
      setDriveError(msg);
      notify('error', msg);
    }
  }, [driveRememberedEmail, handleDriveError, notify]);

  const disconnectDrive = useCallback(async () => {
    await disconnectGoogleDrive();
    setDriveConnectedEmail(null);
    setDriveFiles([]);
    setDriveError(null);
    notify('info', 'Google Drive जडान विच्छेद गरियो।');
  }, [notify]);

  const saveToDrive = useCallback(
    async (payload: WaterBackupPayload, mode: 'PRIMARY' | 'BACKUP') => {
      setDriveError(null);
      try {
        const saved = await saveSnapshotToDrive({
          payload,
          mode,
          existingPrimaryFileId: mode === 'PRIMARY' ? drivePrimaryFileId : null,
        });
        await refreshDriveFiles();
        notify(
          'success',
          mode === 'PRIMARY'
            ? `मुख्य डेटाबेस फाइल (${saved.name}) Google Drive मा सुरक्षित गरियो।`
            : `नयाँ ब्याकअप स्न्यापसट (${saved.name}) Google Drive मा सेभ भयो।`,
        );
        return saved;
      } catch (error) {
        handleDriveError(error);
        throw error;
      }
    },
    [drivePrimaryFileId, handleDriveError, notify, refreshDriveFiles],
  );

  const saveExcelToDrive = useCallback(
    async (payload: WaterBackupPayload, mode: 'PRIMARY' | 'BACKUP' = 'PRIMARY') => {
      setDriveError(null);
      try {
        const saved = await saveExcelSnapshotToDrive({
          payload,
          mode,
          existingExcelPrimaryFileId: mode === 'PRIMARY' ? driveExcelPrimaryFileId : null,
        });
        await refreshDriveFiles();
        notify(
          'success',
          `सम्पूर्ण डेटा Excel फाइल (${saved.name}) को रूपमा Google Drive मा भण्डारण गरियो।`,
        );
        return saved;
      } catch (error) {
        handleDriveError(error);
        throw error;
      }
    },
    [driveExcelPrimaryFileId, handleDriveError, notify, refreshDriveFiles],
  );

  const readDriveFile = useCallback(
    async (fileId: string) => {
      setDriveError(null);
      try {
        return await readDriveJsonFile(fileId);
      } catch (error) {
        handleDriveError(error);
        throw error;
      }
    },
    [handleDriveError],
  );

  const readDriveBinary = useCallback(
    async (fileId: string) => {
      setDriveError(null);
      try {
        return await readDriveBinaryFile(fileId);
      } catch (error) {
        handleDriveError(error);
        throw error;
      }
    },
    [handleDriveError],
  );

  const removeDriveFile = useCallback(
    async (fileId: string) => {
      setDriveError(null);
      try {
        await deleteDriveDataFile(fileId);
        await refreshDriveFiles();
        notify('info', 'Google Drive बाट चयन गरिएको फाइल हटाइयो।');
      } catch (error) {
        handleDriveError(error);
        throw error;
      }
    },
    [handleDriveError, notify, refreshDriveFiles],
  );

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = parseReadableError(error);
      setAuthError(`लगइन असफल भयो: ${msg}`);
      notify('error', `लगइन असफल भयो: ${msg}`);
    }
  }, [notify]);

  const signOutUser = useCallback(async () => {
    await disconnectCommitteeGmail();
    await disconnectGoogleDrive();
    setGmailConnectedEmail(null);
    setGmailError(null);
    setDriveConnectedEmail(null);
    setDriveFiles([]);
    setDriveError(null);
    await signOut(auth);
    notify('info', 'सफलतापूर्वक लगआउट भयो।');
  }, [notify]);

  const connectGmail = useCallback(async () => {
    setGmailError(null);
    try {
      const session = await connectCommitteeGmail(gmailRememberedEmail);
      setGmailConnectedEmail(session.email);
      setGmailRememberedEmail(session.email);
      if (session.email.toLowerCase() === COMMITTEE_GMAIL_EMAIL) {
        notify('success', `समितिको आधिकारिक Gmail (${session.email}) जडान भयो।`);
      } else {
        notify(
          'warning',
          `Gmail (${session.email}) जडान भयो। आधिकारिक खाता ${COMMITTEE_GMAIL_EMAIL} छान्न सुझाव दिइन्छ।`,
        );
      }
    } catch (error) {
      const msg = parseReadableError(error);
      setGmailError(msg);
      notify('error', msg);
    }
  }, [gmailRememberedEmail, notify]);

  const disconnectGmail = useCallback(async () => {
    await disconnectCommitteeGmail();
    setGmailConnectedEmail(null);
    setGmailError(null);
    notify('info', 'समितिको Gmail जडान हटाइयो।');
  }, [notify]);

  const requireActor = useCallback(() => {
    if (!user || !user.email) throw new Error('कृपया पहिले लगइन गर्नुहोस्।');
    return { uid: user.uid, email: user.email };
  }, [user]);

  const sendBillPdfEmail = useCallback(
    async (params: {
      bill: BillRecord;
      kind: BillPdfDocumentKind;
      consumerOverride?: ConsumerRecord | null;
      settlingParent?: BillRecord | null;
      silentIfDisconnected?: boolean;
    }): Promise<'SENT' | 'ALREADY_SENT' | 'FAILED' | 'NO_EMAIL' | 'NOT_CONNECTED'> => {
      const actor = requireActor();
      const { bill, kind } = params;
      if (bill.isVoided || bill.status === 'रद्द') return 'FAILED';

      const currentStatus = kind === 'RECEIPT' ? bill.receiptEmailStatus : bill.billEmailStatus;
      if (currentStatus === 'SENT') {
        return 'ALREADY_SENT';
      }
      if (kind === 'RECEIPT' && bill.status !== 'बुझाइएको' && !bill.settledByBillId && !params.settlingParent) {
        return 'FAILED';
      }

      const lockKey = `${bill.billId}_${kind}`;
      if (inFlightEmailKeysRef.current.has(lockKey)) {
        return 'ALREADY_SENT';
      }
      inFlightEmailKeysRef.current.add(lockKey);

      try {
        const latestBill = bills.find((b) => b.billId === bill.billId) ?? bill;
        const latestStatus = kind === 'RECEIPT' ? latestBill.receiptEmailStatus : latestBill.billEmailStatus;
        if (latestStatus === 'SENT') {
          return 'ALREADY_SENT';
        }

        const consumer =
          params.consumerOverride ??
          consumers.find((c) => c.id === latestBill.consumerId) ??
          null;
        const toEmails = parseConsumerEmailList(consumer?.email);

        if (toEmails.length === 0) {
          await recordBillEmailDeliveryStatus({
            billId: latestBill.billId,
            kind,
            status: 'NO_EMAIL',
            error: 'उपभोक्ताको मान्य इमेल ठेगाना दर्ता छैन।',
            actorUid: actor.uid,
            actorEmail: actor.email,
          });
          notify('warning', `${latestBill.consumerName}: उपभोक्ताको इमेल ठेगाना दर्ता नभएकाले इमेल पठाइएन।`);
          return 'NO_EMAIL';
        }

        const session = getCachedGmailSession();
        if (!session.accessToken || !session.email) {
          await recordBillEmailDeliveryStatus({
            billId: latestBill.billId,
            kind,
            status: 'FAILED',
            sentTo: toEmails.join(', '),
            error: `समितिको Gmail (${COMMITTEE_GMAIL_EMAIL}) जडान गरिएको छैन।`,
            actorUid: actor.uid,
            actorEmail: actor.email,
          });
          if (!params.silentIfDisconnected) {
            notify('warning', 'Gmail जडान नभएकोले इमेल पठाउन सकिएन। कृपया पहिले Gmail जडान गर्नुहोस्।');
          }
          return 'NOT_CONNECTED';
        }

        const pdfData = buildBillPdfData({
          bill: latestBill,
          adjustments,
          kind,
          organizationName: settings.organizationName,
          organizationAddress: settings.address,
          settlingParent: params.settlingParent,
        });

        try {
          const sent = await sendBillPdfViaGmail({ toEmails, data: pdfData });
          const recResult = await recordBillEmailDeliveryStatus({
            billId: latestBill.billId,
            kind,
            status: 'SENT',
            sentTo: sent.sentTo,
            messageId: sent.messageId,
            actorUid: actor.uid,
            actorEmail: actor.email,
          });
          if (recResult === 'ALREADY_SENT') {
            return 'ALREADY_SENT';
          }
          notify(
            'success',
            `${kind === 'RECEIPT' ? 'रसिद' : 'बिल'} PDF इमेल पठाइयो (${toEmails.length} ठेगाना)।`,
          );
          return 'SENT';
        } catch (sendErr) {
          const errMsg = parseReadableError(sendErr);
          if (!getCachedGmailSession().accessToken) {
            setGmailConnectedEmail(null);
          }
          await recordBillEmailDeliveryStatus({
            billId: latestBill.billId,
            kind,
            status: 'FAILED',
            sentTo: toEmails.join(', '),
            error: errMsg,
            actorUid: actor.uid,
            actorEmail: actor.email,
          });
          notify('error', `इमेल पठाउन असफल: ${errMsg}`);
          return 'FAILED';
        }
      } finally {
        inFlightEmailKeysRef.current.delete(lockKey);
      }
    },
    [adjustments, bills, consumers, notify, requireActor, settings.address, settings.organizationName],
  );

  const addConsumer = useCallback(
    async (params: {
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
    }) => {
      const actor = requireActor();
      await createConsumer({ ...params, actorUid: actor.uid, actorEmail: actor.email });
      notify('success', `उपभोक्ता "${params.name}" सफलतापूर्वक दर्ता भयो।`);
    },
    [notify, requireActor],
  );

  const editConsumer = useCallback(
    async (
      existing: ConsumerRecord,
      patch: Pick<ConsumerRecord, 'name' | 'meterNumber' | 'ward' | 'address' | 'phone' | 'email' | 'connectionDate' | 'active' | 'initialReading'>,
    ) => {
      const actor = requireActor();
      await updateConsumer(existing, patch, actor.uid, actor.email);
      notify('success', `उपभोक्ता विवरण अद्यावधिक भयो।`);
    },
    [notify, requireActor],
  );

  const importConsumers = useCallback(
    async (params: { rows: readonly ParsedBulkConsumerRow[]; connectionDate: string }) => {
      const actor = requireActor();
      const res = await importConsumersBatch({
        rows: params.rows,
        existingConsumers: consumers,
        connectionDate: params.connectionDate,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      if (res.createdCount > 0) {
        notify(
          'success',
          `${res.createdCount} जना नयाँ उपभोक्ता सफलतापूर्वक थपिए (${res.skippedCount} पहिले नै दर्ता)।`,
        );
      } else {
        notify('info', 'सबै उपभोक्ताहरू पहिले नै प्रणालीमा दर्ता भइसकेका छन्।');
      }
      return res;
    },
    [consumers, notify, requireActor],
  );

  const assignTestingEmailsToAllConsumers = useCallback(async () => {
    const actor = requireActor();
    const updatedCount = await bulkAssignTestingEmailsToConsumers({
      consumers,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    if (updatedCount > 0) {
      notify('success', `${updatedCount} जना उपभोक्तामा ४ वटै परीक्षण इमेल ठेगाना सुरक्षित गरियो।`);
    } else {
      notify('info', 'सबै सक्रिय उपभोक्तामा ४ वटै परीक्षण इमेल ठेगाना पहिले नै दर्ता छन्।');
    }
    return updatedCount;
  }, [consumers, notify, requireActor]);

  const voidConsumer = useCallback(
    async (consumer: ConsumerRecord) => {
      const actor = requireActor();
      await softVoidConsumer(consumer, actor.uid, actor.email);
      notify('warning', `उपभोक्ता "${consumer.name}" निष्क्रिय (Soft-Delete) गरियो।`);
    },
    [notify, requireActor],
  );

  const submitReadingAndGenerateBill = useCallback(
    async (params: {
      consumer: ConsumerRecord;
      billingMonth: string;
      readingDate: string;
      previousReading: number;
      currentReading: number;
      discount?: number;
      meterCondition?: MeterCondition;
      remarks?: string;
    }): Promise<AtomicBillResult> => {
      const actor = requireActor();
      const gmailSession = getCachedGmailSession();
      const gmailGuardError = validateActiveGmailForAction(gmailSession, 'READING');
      if (gmailGuardError) {
        if (gmailSession.isExpired) {
          setGmailConnectedEmail(null);
        }
        throw new Error(gmailGuardError);
      }

      const result = await generateReadingAndBillAtomic({
        ...params,
        allBills: bills,
        allAdjustments: adjustments,
        lockedMonths: settings.lockedMonths,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      if (result.status === 'ALREADY_GENERATED') {
        notify('warning', result.message);
      } else {
        notify('success', result.message);
        try {
          await sendBillPdfEmail({
            bill: result.bill,
            kind: 'BILL',
            consumerOverride: params.consumer,
            silentIfDisconnected: false,
          });
        } catch {
          // Delivery failure is persisted on the bill without blocking bill creation
        }
      }
      return result;
    },
    [adjustments, bills, notify, requireActor, sendBillPdfEmail, settings.lockedMonths],
  );

  const payBill = useCallback(
    async (params: {
      bill: BillRecord;
      paymentDate: string;
      paidAt: string;
      paymentMethod: PaymentMethod;
    }) => {
      const actor = requireActor();
      const gmailSession = getCachedGmailSession();
      const gmailGuardError = validateActiveGmailForAction(gmailSession, 'PAYMENT');
      if (gmailGuardError) {
        if (gmailSession.isExpired) {
          setGmailConnectedEmail(null);
        }
        throw new Error(gmailGuardError);
      }

      const updated = await payBillAtomic({
        ...params,
        allBills: bills,
        adjustments,
        lockedMonths: settings.lockedMonths,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      notify('success', `रसिद ${updated.receiptNo} मार्फत भुक्तानी सम्पन्न भयो।`);
      try {
        await sendBillPdfEmail({
          bill: updated,
          kind: 'RECEIPT',
          silentIfDisconnected: false,
        });
      } catch {
        // Delivery failure is persisted on the bill without blocking payment
      }
      return updated;
    },
    [adjustments, bills, notify, requireActor, sendBillPdfEmail, settings.lockedMonths],
  );

  const recordBillPrint = useCallback(async (bill: BillRecord) => {
    return await incrementBillPrintCount(bill);
  }, []);

  const submitAdjustmentRequest = useCallback(
    async (params: { bill: BillRecord; type: AdjustmentType; amount: number; reason: string }) => {
      const actor = requireActor();
      await requestBillAdjustment({ ...params, actorUid: actor.uid, actorEmail: actor.email });
      notify('info', 'समायोजन अनुरोध एडमिन स्वीकृतिको लागि पठाइयो।');
    },
    [notify, requireActor],
  );

  const reviewAdjustment = useCallback(
    async (params: {
      adjustment: BillAdjustmentRecord;
      decision: 'APPROVED' | 'REJECTED';
      decisionNote: string;
    }) => {
      const actor = requireActor();
      await decideBillAdjustment({ ...params, actorUid: actor.uid, actorEmail: actor.email });
      notify(
        params.decision === 'APPROVED' ? 'success' : 'warning',
        params.decision === 'APPROVED' ? 'समायोजन स्वीकृत भई लेखामा पोस्ट भयो।' : 'समायोजन अस्वीकृत गरियो।',
      );
    },
    [notify, requireActor],
  );

  const recordExpense = useCallback(
    async (params: {
      entryDate: string;
      billingMonth: string;
      expenseAccountCode: string;
      grossAmount: number;
      tdsAmount: number;
      settlementAccountCode: '1110' | '1120' | '2210';
      description: string;
    }) => {
      const actor = requireActor();
      await postExpenseJournal({
        ...params,
        lockedMonths: settings.lockedMonths,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      notify('success', 'खर्च भौचर सफलतापूर्वक प्रविष्ट भयो।');
    },
    [notify, requireActor, settings.lockedMonths],
  );

  const recordBankDeposit = useCallback(
    async (params: { entryDate: string; billingMonth: string; amount: number; description: string }) => {
      const actor = requireActor();
      await postBankDepositJournal({
        ...params,
        lockedMonths: settings.lockedMonths,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      notify('success', 'बैंक जम्मा भौचर प्रविष्ट भयो।');
    },
    [notify, requireActor, settings.lockedMonths],
  );

  const updateSettings = useCallback(
    async (next: Omit<OrganizationSettings, 'updatedAt' | 'updatedByUid'>) => {
      const actor = requireActor();
      await saveOrganizationSettings(next, actor.uid, actor.email);
      notify('success', 'संस्था सेटिङ तथा अवधि लक सुरक्षित गरियो।');
    },
    [notify, requireActor],
  );

  const saveStaffRole = useCallback(
    async (params: { uid: string; email: string; displayName?: string; role: UserRole; active: boolean }) => {
      const actor = requireActor();
      await upsertStaffRole({ ...params, actorUid: actor.uid, actorEmail: actor.email });
      notify('success', `कर्मचारी पहुँच (${params.role}) अद्यावधिक गरियो।`);
    },
    [notify, requireActor],
  );

  const loadSeedSamplesExplicit = useCallback(async () => {
    const actor = requireActor();
    const count = await loadExplicitSeedSamples(actor.uid, actor.email);
    notify('success', `${count} वटा नमुना उपभोक्ता (isSeed: true) क्लाउडमा थपियो।`);
    return count;
  }, [notify, requireActor]);

  const reconcileLegacyFifo = useCallback(async () => {
    const actor = requireActor();
    const count = await reconcileLegacyFifoSettlements({
      bills,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    if (count > 0) {
      notify('success', `${count} वटा पुरानो बक्यौता बिल FIFO मिलानमा अद्यावधिक भयो।`);
    } else {
      notify('info', 'सबै FIFO बक्यौता बिलहरू पहिले नै मिलान भइसकेका छन्।');
    }
    return count;
  }, [bills, notify, requireActor]);

  const resetAllBills = useCallback(async () => {
    const actor = requireActor();
    const res = await resetAllWaterBills({
      consumers,
      readings,
      bills: rawBills,
      adjustments: rawAdjustments,
      journals,
      actorUid: actor.uid,
      actorEmail: actor.email,
    });
    notify(
      'success',
      `सबै ${res.deletedBills} महसुल बिल रिसेट भए। ${res.preservedConsumers} उपभोक्ताको विवरण र अघिल्लो युनिट सुरक्षित छन्।`,
    );
    return res;
  }, [consumers, journals, notify, rawAdjustments, rawBills, readings, requireActor]);

  const importOfflineBackup = useCallback(
    async (params: {
      payload: WaterBackupPayload;
      includeSettings: boolean;
      onProgress?: (label: string, done: number, total: number) => void;
    }) => {
      const actor = requireActor();
      const res = await importBackupDataToFirestore({
        ...params,
        actorUid: actor.uid,
        actorEmail: actor.email,
      });
      notify(
        'success',
        `ब्याकअप इम्पोर्ट सम्पन्न: उपभोक्ता +${res.consumersCreated}, रिडिङ +${res.readingsCreated}, बिल +${res.billsCreated}, जर्नल +${res.journalsCreated}।`,
      );
      return res;
    },
    [notify, requireActor],
  );

  const bsMonthOptions = useMemo(
    () =>
      buildFiscalBsMonthOptions(currentNepalBsMonth, [
        activeMonth,
        ...rawBills.map((b) => b.billingMonth),
        ...readings.map((r) => r.billingMonth),
        ...journals.map((j) => j.billingMonth),
        ...settings.lockedMonths,
      ]),
    [currentNepalBsMonth, activeMonth, rawBills, readings, journals, settings.lockedMonths],
  );

  const value: WaterContextValue = {
    user,
    isAuthReady,
    isLoadingData,
    isOffline,
    role,
    isAdmin,
    isStaff,
    hasAccess,
    authError,
    signInWithGoogle,
    signOutUser,
    gmailConnectedEmail,
    gmailRememberedEmail,
    gmailError,
    isGmailConnected,
    isCommitteeOfficialGmail,
    connectGmail,
    disconnectGmail,
    driveConnectedEmail,
    driveRememberedEmail,
    driveError,
    isDriveConnected,
    driveFiles,
    driveLoading,
    drivePrimaryFileId,
    driveExcelPrimaryFileId,
    connectDrive,
    disconnectDrive,
    refreshDriveFiles,
    saveToDrive,
    saveExcelToDrive,
    readDriveFile,
    readDriveBinary,
    removeDriveFile,
    theme,
    toggleTheme,
    settings,
    consumers,
    readings,
    rawBills,
    bills,
    rawAdjustments,
    adjustments,
    journals,
    auditLogs,
    admins,
    droppedOrphanCount,
    isDatabaseEmpty,
    todayIsoDate,
    currentNepalBsMonth,
    bsMonthOptions,
    activeMonth,
    isActiveMonthManual,
    setActiveMonth,
    resetActiveMonthToAuto,
    toasts,
    notify,
    dismissToast,
    addConsumer,
    editConsumer,
    importConsumers,
    assignTestingEmailsToAllConsumers,
    voidConsumer,
    submitReadingAndGenerateBill,
    payBill,
    sendBillPdfEmail,
    recordBillPrint,
    submitAdjustmentRequest,
    reviewAdjustment,
    recordExpense,
    recordBankDeposit,
    updateSettings,
    saveStaffRole,
    loadSeedSamplesExplicit,
    reconcileLegacyFifo,
    resetAllBills,
    importOfflineBackup,
  };

  return <WaterContext.Provider value={value}>{children}</WaterContext.Provider>;
};

export function useWater(): WaterContextValue {
  const ctx = useContext(WaterContext);
  if (!ctx) throw new Error('useWater must be used inside WaterProvider');
  return ctx;
}
