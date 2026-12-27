import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BackupImportResult } from '../lib/firestoreService';
import type { DriveFileMeta } from '../lib/googleDriveService';
import {
  buildBackupPayload,
  parseAndValidateBackupJson,
  serializeBackupPayload,
  type ParsedBackupValidationResult,
} from '../utils/backup';
import {
  DRIVE_EXCEL_PRIMARY_FILE_NAME,
  DRIVE_FOLDER_NAME,
  DRIVE_PRIMARY_FILE_NAME,
  formatDriveFileSize,
} from '../utils/driveHelpers';
import { EXCEL_MIME_TYPE } from '../utils/excelBackup';
import { toNepaliDigits } from '../utils/waterBilling';
import { useWater } from './WaterContext';

type DriveConfirmAction =
  | { kind: 'OVERWRITE_PRIMARY' }
  | { kind: 'DELETE_FILE'; file: DriveFileMeta }
  | { kind: 'RESTORE_FILE'; file: DriveFileMeta; report: ParsedBackupValidationResult };

export const GoogleDrivePanel: React.FC = () => {
  const {
    user,
    isAdmin,
    settings,
    consumers,
    readings,
    rawBills,
    rawAdjustments,
    journals,
    driveConnectedEmail,
    driveRememberedEmail,
    driveError,
    isDriveConnected,
    driveFiles,
    driveLoading,
    drivePrimaryFileId,
    connectDrive,
    refreshDriveFiles,
    saveToDrive,
    saveExcelToDrive,
    readDriveFile,
    readDriveBinary,
    removeDriveFile,
    importOfflineBackup,
    notify,
  } = useWater();

  const [connecting, setConnecting] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<DriveConfirmAction | null>(null);
  const [includeSettingsOnRestore, setIncludeSettingsOnRestore] = useState(false);
  const [alsoCreateSnapshot, setAlsoCreateSnapshot] = useState(true);
  const [scanResult, setScanResult] = useState<{
    scannedAt: string;
    ward10: number;
    ward11: number;
    sizeBytes: number;
    report: ParsedBackupValidationResult;
    savedFileName?: string;
    saveFailed?: boolean;
  } | null>(null);
  const [excelSaveResult, setExcelSaveResult] = useState<{
    savedAt: string;
    consumersCount: number;
    readingsCount: number;
    billsCount: number;
    journalsCount: number;
    savedFileName?: string;
    sizeBytes?: string;
    saveFailed?: boolean;
  } | null>(null);
  const [restoreResult, setRestoreResult] = useState<BackupImportResult | null>(null);

  const buildSnapshot = () =>
    buildBackupPayload({
      settings,
      consumers,
      readings,
      bills: rawBills,
      adjustments: rawAdjustments,
      journals,
      exportedByEmail: driveConnectedEmail ?? user?.email ?? '',
    });

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await connectDrive();
    } finally {
      setConnecting(false);
    }
  };

  const handleScanAllData = async () => {
    setBusyAction('scan-and-save');
    const payload = buildSnapshot();
    const json = serializeBackupPayload(payload);
    const report = parseAndValidateBackupJson(json);
    const sizeBytes = new Blob([json]).size;
    const ward10 = consumers.filter((c) => c.ward === '10').length;
    const ward11 = consumers.filter((c) => c.ward === '11').length;
    const baseResult = {
      scannedAt: payload.exportedAt,
      ward10,
      ward11,
      sizeBytes,
      report,
    };
    setScanResult(baseResult);

    if (!report.ok) {
      setBusyAction(null);
      notify('warning', `स्क्यानमा ${report.errors.length} वटा त्रुटि फेला परेकाले Google Drive मा सेभ गरिएन।`);
      return;
    }

    try {
      const saved = await saveToDrive(payload, 'PRIMARY');
      setScanResult({
        ...baseResult,
        savedFileName: saved.name,
        saveFailed: false,
      });
    } catch {
      setScanResult({
        ...baseResult,
        saveFailed: true,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveExcelOneClick = async () => {
    setBusyAction('save-excel');
    const payload = buildSnapshot();
    const json = serializeBackupPayload(payload);
    const report = parseAndValidateBackupJson(json);

    if (!report.ok) {
      setBusyAction(null);
      setExcelSaveResult({
        savedAt: payload.exportedAt,
        consumersCount: payload.consumers.length,
        readingsCount: payload.readings.length,
        billsCount: payload.bills.length,
        journalsCount: payload.journals.length,
        saveFailed: true,
      });
      notify('warning', report.errors[0] ?? 'डेटा जाँचमा त्रुटि फेला परेकाले Excel (.xlsx) सेभ गरिएन।');
      return;
    }

    try {
      const saved = await saveExcelToDrive(payload, 'PRIMARY');
      setExcelSaveResult({
        savedAt: payload.exportedAt,
        consumersCount: payload.consumers.length,
        readingsCount: payload.readings.length,
        billsCount: payload.bills.length,
        journalsCount: payload.journals.length,
        savedFileName: saved.name,
        sizeBytes: saved.size,
        saveFailed: false,
      });
    } catch {
      setExcelSaveResult({
        savedAt: payload.exportedAt,
        consumersCount: payload.consumers.length,
        readingsCount: payload.readings.length,
        billsCount: payload.bills.length,
        journalsCount: payload.journals.length,
        saveFailed: true,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrimarySaveClick = () => {
    if (drivePrimaryFileId) {
      setConfirmAction({ kind: 'OVERWRITE_PRIMARY' });
      return;
    }
    void executePrimarySave();
  };

  const executePrimarySave = async () => {
    setBusyAction('save-primary');
    try {
      const snapshot = buildSnapshot();
      await saveToDrive(snapshot, 'PRIMARY');
      if (alsoCreateSnapshot) {
        await saveToDrive(snapshot, 'BACKUP');
      }
      setConfirmAction(null);
    } catch {
      // Error surfaced via driveError banner
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateBackupSnapshot = async () => {
    setBusyAction('save-backup');
    try {
      await saveToDrive(buildSnapshot(), 'BACKUP');
    } catch {
      // Error surfaced via driveError banner
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrepareRestore = async (file: DriveFileMeta) => {
    setBusyAction(`read-${file.id}`);
    setRestoreResult(null);
    try {
      const text = await readDriveFile(file.id);
      const report = parseAndValidateBackupJson(text);
      if (!report.ok) {
        notify('error', report.errors[0] ?? 'Drive फाइल मान्य छैन।');
      }
      setIncludeSettingsOnRestore(false);
      setConfirmAction({ kind: 'RESTORE_FILE', file, report });
    } catch {
      // Error surfaced via driveError banner
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteRestore = async (report: ParsedBackupValidationResult) => {
    if (!report.ok || !report.payload) return;
    setBusyAction('restore');
    try {
      const res = await importOfflineBackup({
        payload: report.payload,
        includeSettings: includeSettingsOnRestore && Boolean(report.payload.settings),
      });
      setRestoreResult(res);
      setConfirmAction(null);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Drive बाट पुनर्स्थापना असफल भयो।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadDriveFile = async (file: DriveFileMeta) => {
    setBusyAction(`dl-${file.id}`);
    try {
      const blob = file.isExcel
        ? new Blob([await readDriveBinary(file.id)], { type: EXCEL_MIME_TYPE })
        : new Blob([await readDriveFile(file.id)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify('success', `${file.name} डाउनलोड गरियो।`);
    } catch {
      // Error surfaced via driveError banner
    } finally {
      setBusyAction(null);
    }
  };

  const handleExecuteDelete = async (file: DriveFileMeta) => {
    setBusyAction('delete');
    try {
      await removeDriveFile(file.id);
      setConfirmAction(null);
    } catch {
      // Error surfaced via driveError banner
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      aria-labelledby="google-drive-storage-heading"
      className="rounded-xl border border-line bg-surface-elevated p-5 sm:p-6 space-y-4 text-sm sm:text-base"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3
            id="google-drive-storage-heading"
            className="text-base sm:text-lg font-bold text-ink flex items-center gap-2"
          >
            <HardDrive className="h-5 w-5 text-primary" />
            Google Drive डेटा भण्डारण ({DRIVE_FOLDER_NAME})
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            सम्पूर्ण उपभोक्ता, रिडिङ, बिल, समायोजन र लेखा अभिलेखहरू सिधै तपाईंको Google Drive मा JSON (.json) वा Excel (.xlsx) फाइलको रूपमा १-क्लिकमै सुरक्षित राख्नुहोस्, अद्यावधिक गर्नुहोस् र आवश्यक परे पुनर्स्थापना गर्नुहोस्।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!isDriveConnected ? (
            <button
              type="button"
              disabled={connecting}
              onClick={handleConnect}
              className="min-h-[44px] inline-flex items-center gap-2.5 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:bg-gray-50 transition disabled:opacity-60"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="h-4 w-4 shrink-0"
                aria-hidden="true"
              >
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              {connecting
                ? 'सक्रिय हुँदै...'
                : driveRememberedEmail
                  ? `१-क्लिक पुनः सक्रिय (${driveRememberedEmail})`
                  : 'Google Drive जडान गर्नुहोस्'}
            </button>
          ) : (
            <>
              <span className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-positive/30 bg-positive/10 px-3.5 py-2 text-sm font-bold text-positive">
                <CheckCircle2 className="h-4 w-4" />
                {driveConnectedEmail}
              </span>
              <button
                type="button"
                onClick={refreshDriveFiles}
                disabled={driveLoading}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-sm font-bold text-ink hover:bg-secondary disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${driveLoading ? 'animate-spin' : ''}`} />
                रिफ्रेस
              </button>
            </>
          )}
        </div>
      </div>

      {driveError && (
        <div className="rounded-xl border border-danger/35 bg-danger/10 p-4 text-danger flex items-start gap-2.5">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">{driveError}</p>
            {!isDriveConnected && (
              <button
                type="button"
                onClick={handleConnect}
                className="underline font-bold"
              >
                पुनः Google Drive जडान गर्नुहोस्
              </button>
            )}
          </div>
        </div>
      )}

      {!isDriveConnected ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-5 text-ink-muted flex items-start gap-3">
          <FolderOpen className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold text-ink">
              {driveRememberedEmail
                ? `Google Drive खाता सुरक्षित छ: ${driveRememberedEmail}`
                : 'Google Drive जडान भएको छैन'}
            </p>
            <p className="text-xs sm:text-sm leading-relaxed">
              {driveRememberedEmail ? (
                <>
                  तपाईंको खाता स्थायी रूपमा सुरक्षित छ। Google सुरक्षा नीतिका कारण करिब १ घण्टामा वा पृष्ठ रिफ्रेसपछि माथिको <strong>१-क्लिक पुनः सक्रिय</strong> बटन थिचेर <code className="font-mono">{DRIVE_FOLDER_NAME}</code> फाइलहरू चलाउन सक्नुहुन्छ।
                </>
              ) : (
                <>
                  माथिको <strong>Google Drive जडान गर्नुहोस्</strong> बटन थिचेर अनुमति दिएपछि यस एपले बनाएको <code className="font-mono">{DRIVE_FOLDER_NAME}</code> फोल्डरमा मात्र सुरक्षित फाइलहरू सेभ र पुनर्स्थापना हुनेछन् (तपाईंको Drive का अन्य फाइलहरूमा पहुँच गरिने छैन)।
                </>
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
            <div className="text-xs sm:text-sm text-ink-muted tabular-nums">
              वर्तमान डेटा:{' '}
              <strong className="text-ink">{toNepaliDigits(consumers.length)}</strong> उपभोक्ता ·{' '}
              <strong className="text-ink">{toNepaliDigits(readings.length)}</strong> रिडिङ ·{' '}
              <strong className="text-ink">{toNepaliDigits(rawBills.length)}</strong> बिल ·{' '}
              <strong className="text-ink">{toNepaliDigits(journals.length)}</strong> जर्नल
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleScanAllData}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 transition disabled:opacity-50"
              >
                <ShieldCheck className={`h-4 w-4 ${busyAction === 'scan-and-save' ? 'animate-pulse' : ''}`} />
                {busyAction === 'scan-and-save'
                  ? 'स्क्यान र Drive मा भण्डारण हुँदैछ...'
                  : 'सम्पूर्ण डेटा स्क्यान गर्नुहोस्'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handlePrimarySaveClick}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-line bg-surface-elevated px-4 py-2 text-sm font-bold text-ink hover:bg-secondary transition disabled:opacity-50"
              >
                <CloudUpload className="h-4 w-4" />
                {busyAction === 'save-primary'
                  ? 'सेभ हुँदैछ...'
                  : drivePrimaryFileId
                    ? 'मुख्य फाइल अद्यावधिक गर्नुहोस्'
                    : 'सम्पूर्ण डेटा Drive मा भण्डारण गर्नुहोस्'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSaveExcelOneClick}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-positive/50 bg-positive/10 px-4 py-2 text-sm font-bold text-positive hover:bg-positive hover:text-white transition disabled:opacity-50"
              >
                <FileSpreadsheet className={`h-4 w-4 ${busyAction === 'save-excel' ? 'animate-pulse' : ''}`} />
                {busyAction === 'save-excel'
                  ? 'Excel (.xlsx) भण्डारण हुँदैछ...'
                  : '१-क्लिक Excel (.xlsx) Drive मा भण्डारण'}
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleCreateBackupSnapshot}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-secondary px-4 py-2 text-sm font-bold text-primary hover:bg-primary hover:text-primary-ink transition disabled:opacity-50"
              >
                <FileJson className="h-4 w-4" />
                {busyAction === 'save-backup' ? 'ब्याकअप हुँदैछ...' : 'नयाँ ब्याकअप स्न्यापसट राख्नुहोस्'}
              </button>
            </div>
          </div>

          {excelSaveResult && (
            <div
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-2 ${
                excelSaveResult.saveFailed
                  ? 'border-danger/35 bg-danger/10'
                  : 'border-positive/35 bg-positive/5'
              }`}
            >
              <div className="space-y-1">
                <p
                  className={`font-bold flex items-center gap-2 ${
                    excelSaveResult.saveFailed ? 'text-danger' : 'text-positive'
                  }`}
                >
                  {excelSaveResult.saveFailed ? (
                    <>
                      <AlertTriangle className="h-4 w-4" />
                      Excel (.xlsx) फाइल Google Drive मा भण्डारण गर्न सकिएन।
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet className="h-4 w-4" />
                      सम्पूर्ण डेटा Excel (.xlsx) मा Google Drive मा भण्डारण भयो: {excelSaveResult.savedFileName}
                    </>
                  )}
                </p>
                <p className="text-xs sm:text-sm text-ink-muted tabular-nums">
                  ६ पानाहरू (सारांश, उपभोक्ताहरू, मिटर रिडिङ, बिलहरू, समायोजनहरू, जर्नल लेखा) •{' '}
                  उपभोक्ता: <strong className="text-ink">{toNepaliDigits(excelSaveResult.consumersCount)}</strong> ·{' '}
                  रिडिङ: <strong className="text-ink">{toNepaliDigits(excelSaveResult.readingsCount)}</strong> ·{' '}
                  बिल: <strong className="text-ink">{toNepaliDigits(excelSaveResult.billsCount)}</strong> ·{' '}
                  जर्नल: <strong className="text-ink">{toNepaliDigits(excelSaveResult.journalsCount)}</strong>
                </p>
              </div>
              {excelSaveResult.sizeBytes && (
                <span className="text-xs sm:text-sm font-mono text-ink-muted">
                  आकार: {formatDriveFileSize(excelSaveResult.sizeBytes)}
                </span>
              )}
            </div>
          )}

          {scanResult && (
            <div
              className={`rounded-xl border p-4 space-y-2 ${
                scanResult.report.ok
                  ? 'border-positive/35 bg-positive/5'
                  : 'border-caution/40 bg-caution/10'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p
                  className={`font-bold flex items-center gap-2 ${
                    scanResult.report.ok && !scanResult.saveFailed
                      ? 'text-positive'
                      : scanResult.saveFailed
                        ? 'text-danger'
                        : 'text-caution'
                  }`}
                >
                  {scanResult.savedFileName ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      स्क्यान सफल र स्वतः Google Drive मा भण्डारण भयो: {scanResult.savedFileName}
                    </>
                  ) : scanResult.saveFailed ? (
                    <>
                      <AlertTriangle className="h-4 w-4" />
                      स्क्यान सफल भयो, तर Google Drive मा भण्डारण गर्न सकिएन।
                    </>
                  ) : scanResult.report.ok ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      स्क्यान सफल — Google Drive मा स्वतः भण्डारण हुँदैछ...
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4" />
                      स्क्यान रिपोर्ट: {toNepaliDigits(scanResult.report.errors.length)} वटा त्रुटि फेला परे (Drive मा सेभ गरिएन)
                    </>
                  )}
                </p>
                <span className="text-xs sm:text-sm font-mono text-ink-muted">
                  आकार: {formatDriveFileSize(scanResult.sizeBytes)}
                </span>
              </div>
              {scanResult.report.summary && (
                <p className="text-xs sm:text-sm text-ink-muted tabular-nums">
                  उपभोक्ता: <strong className="text-ink">{toNepaliDigits(scanResult.report.summary.consumers)}</strong>{' '}
                  (वडा १०: {toNepaliDigits(scanResult.ward10)}, वडा ११: {toNepaliDigits(scanResult.ward11)}) ·{' '}
                  रिडिङ: <strong className="text-ink">{toNepaliDigits(scanResult.report.summary.readings)}</strong> ·{' '}
                  बिल: <strong className="text-ink">{toNepaliDigits(scanResult.report.summary.bills)}</strong>{' '}
                  (भुक्तानी: {toNepaliDigits(scanResult.report.summary.paidBills)}, रद्द: {toNepaliDigits(scanResult.report.summary.voidedBills)}) ·{' '}
                  जर्नल: <strong className="text-ink">{toNepaliDigits(scanResult.report.summary.journals)}</strong> ·{' '}
                  समायोजन: <strong className="text-ink">{toNepaliDigits(scanResult.report.summary.adjustments)}</strong>
                </p>
              )}
              {scanResult.report.errors.length > 0 && (
                <div className="text-xs sm:text-sm text-danger space-y-0.5 max-h-28 overflow-y-auto">
                  {scanResult.report.errors.slice(0, 8).map((err, i) => (
                    <p key={i}>• {err}</p>
                  ))}
                </div>
              )}
              {scanResult.report.warnings.length > 0 && (
                <div className="text-xs sm:text-sm text-ink-muted space-y-0.5">
                  {scanResult.report.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}
              {scanResult.saveFailed && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleScanAllData}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 disabled:opacity-50"
                  >
                    <CloudUpload className="h-4 w-4" />
                    पुनः स्क्यान र भण्डारण गर्नुहोस्
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Live Drive files list */}
          <div className="rounded-xl border border-line bg-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-line bg-surface-elevated flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-ink">
                Google Drive मा रहेका फाइलहरू ({toNepaliDigits(driveFiles.length)})
              </p>
              <span className="text-xs sm:text-sm font-mono text-ink-muted">
                {DRIVE_PRIMARY_FILE_NAME} • {DRIVE_EXCEL_PRIMARY_FILE_NAME}
              </span>
            </div>

            {driveLoading ? (
              <div className="p-4 space-y-2.5" aria-busy="true">
                <div className="h-10 rounded bg-surface-elevated animate-pulse" />
                <div className="h-10 rounded bg-surface-elevated animate-pulse" />
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="p-6 text-center text-ink-muted space-y-1">
                <p className="font-bold text-ink">Google Drive फोल्डरमा अहिले कुनै JSON वा Excel फाइल छैन।</p>
                <p className="text-xs sm:text-sm">माथिको <strong>सम्पूर्ण डेटा स्क्यान गर्नुहोस्</strong> (JSON) वा <strong>१-क्लिक Excel (.xlsx) Drive मा भण्डारण</strong> बटन थिच्दा डेटा स्वतः Google Drive मा भण्डारण हुनेछ।</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm sm:text-base">
                  <thead className="bg-surface-elevated border-b border-line text-ink-muted">
                    <tr>
                      <th className="py-3 px-4 font-semibold">फाइलको नाम</th>
                      <th className="py-3 px-4 font-semibold">प्रकार</th>
                      <th className="py-3 px-4 font-semibold">आकार</th>
                      <th className="py-3 px-4 font-semibold">पछिल्लो अद्यावधिक</th>
                      <th className="py-3 px-4 font-semibold text-right">कार्यहरू</th>
                    </tr>
                  </thead>
                  <tbody>
                    {driveFiles.map((file) => (
                      <tr key={file.id} className="border-b border-line last:border-b-0">
                        <td className="py-3.5 px-4 font-mono text-xs sm:text-sm text-ink font-semibold">
                          {file.name}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`text-xs sm:text-sm font-bold ${
                              file.isPrimary
                                ? 'text-primary'
                                : file.isExcel
                                  ? 'text-positive'
                                  : 'text-ink-muted'
                            }`}
                          >
                            {file.isPrimary
                              ? 'मुख्य डेटाबेस (JSON)'
                              : file.isExcelPrimary
                                ? 'मुख्य Excel (.xlsx)'
                                : file.isExcel
                                  ? 'Excel स्न्यापसट (.xlsx)'
                                  : 'ब्याकअप स्न्यापसट (JSON)'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 tabular-nums text-ink-muted">
                          {formatDriveFileSize(file.size)}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs sm:text-sm text-ink-muted">
                          {file.modifiedTime ? file.modifiedTime.slice(0, 16).replace('T', ' ') : '—'}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center justify-end gap-2">
                            {!file.isExcel && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handlePrepareRestore(file)}
                                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-positive/35 bg-positive/10 px-3 py-1.5 text-xs font-bold text-positive hover:bg-positive hover:text-white transition disabled:opacity-50"
                              >
                                <Upload className="h-3.5 w-3.5" />
                                जाँच/इम्पोर्ट
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleDownloadDriveFile(file)}
                              aria-label={`${file.name} डाउनलोड गर्नुहोस्`}
                              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-elevated px-3 py-1.5 text-xs font-bold text-ink hover:bg-secondary disabled:opacity-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                              डाउनलोड
                            </button>
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => setConfirmAction({ kind: 'DELETE_FILE', file })}
                              aria-label={`${file.name} हटाउनुहोस्`}
                              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-danger/30 bg-danger/5 px-3 py-1.5 text-xs font-bold text-danger hover:bg-danger hover:text-white transition disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              हटाउनुहोस्
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {restoreResult && (
            <div className="rounded-xl border border-positive/35 bg-positive/10 p-4 text-xs sm:text-sm text-ink space-y-1">
              <p className="font-bold text-positive">Google Drive बाट पुनर्स्थापना सम्पन्न भयो!</p>
              <p className="tabular-nums">
                उपभोक्ता: +{toNepaliDigits(restoreResult.consumersCreated)} ·
                रिडिङ: +{toNepaliDigits(restoreResult.readingsCreated)} ·
                बिल: +{toNepaliDigits(restoreResult.billsCreated)} (भुक्तानी {toNepaliDigits(restoreResult.billsSettled)}) ·
                जर्नल: +{toNepaliDigits(restoreResult.journalsCreated)}
              </p>
              {restoreResult.warnings.map((w, i) => (
                <p key={i} className="text-ink-muted">• {w}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mandatory Explicit Confirmation Dialog for Mutating / Destructive Drive Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-confirm-modal-title"
        >
          <div className="w-full max-w-[96vw] lg:max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-line bg-surface-elevated p-5 sm:p-7 shadow-xl space-y-5 text-sm sm:text-base">
            {confirmAction.kind === 'OVERWRITE_PRIMARY' && (
              <>
                <div className="flex items-start gap-3.5">
                  <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
                    <CloudUpload className="h-6 w-6" />
                  </div>
                  <div className="space-y-2">
                    <h4 id="drive-confirm-modal-title" className="text-base sm:text-xl font-bold text-ink">
                      मुख्य Google Drive फाइल अद्यावधिक गर्ने हो?
                    </h4>
                    <p className="text-ink-muted leading-relaxed">
                      यसले <code className="font-mono text-ink">{DRIVE_PRIMARY_FILE_NAME}</code> फाइललाई हालको{' '}
                      <strong className="text-ink">{toNepaliDigits(consumers.length)} उपभोक्ता</strong>,{' '}
                      <strong className="text-ink">{toNepaliDigits(readings.length)} रिडिङ</strong>,{' '}
                      <strong className="text-ink">{toNepaliDigits(rawBills.length)} बिल</strong> र{' '}
                      <strong className="text-ink">{toNepaliDigits(journals.length)} जर्नल</strong> सहित अद्यावधिक (overwrite) गर्नेछ।
                    </p>
                    <label className="flex items-center gap-2.5 pt-1 text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={alsoCreateSnapshot}
                        onChange={(e) => setAlsoCreateSnapshot(e.target.checked)}
                        className="h-4 w-4 rounded border-line"
                      />
                      सुरक्षाका लागि समयसहितको अतिरिक्त ब्याकअप स्न्यापसट पनि बनाउनुहोस्
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-line">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 font-bold text-ink hover:bg-secondary disabled:opacity-50"
                  >
                    रद्द गर्नुहोस्
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={executePrimarySave}
                    className="min-h-[48px] rounded-xl bg-primary px-5 py-2.5 font-extrabold text-primary-ink hover:opacity-90 disabled:opacity-50"
                  >
                    {busyAction === 'save-primary' ? 'अद्यावधिक हुँदैछ...' : 'हो, अद्यावधिक गर्नुहोस्'}
                  </button>
                </div>
              </>
            )}

            {confirmAction.kind === 'DELETE_FILE' && (
              <>
                <div className="flex items-start gap-3.5">
                  <div className="rounded-xl bg-danger/10 p-2.5 text-danger shrink-0">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <div className="space-y-2">
                    <h4 id="drive-confirm-modal-title" className="text-base sm:text-xl font-bold text-ink">
                      Google Drive बाट फाइल हटाउने हो?
                    </h4>
                    <p className="text-ink-muted leading-relaxed">
                      फाइल <code className="font-mono text-ink break-all">{confirmAction.file.name}</code> स्थायी रूपमा मेटिनेछ। यो कार्य फिर्ता गर्न सकिँदैन।
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-line">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 font-bold text-ink hover:bg-secondary disabled:opacity-50"
                  >
                    रद्द गर्नुहोस्
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleExecuteDelete(confirmAction.file)}
                    className="min-h-[48px] rounded-xl bg-danger px-5 py-2.5 font-extrabold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {busyAction === 'delete' ? 'हटाइँदैछ...' : 'हो, फाइल हटाउनुहोस्'}
                  </button>
                </div>
              </>
            )}

            {confirmAction.kind === 'RESTORE_FILE' && (
              <>
                <div className="flex items-start gap-3.5">
                  <div
                    className={`rounded-xl p-2.5 shrink-0 ${
                      confirmAction.report.ok ? 'bg-positive/10 text-positive' : 'bg-danger/10 text-danger'
                    }`}
                  >
                    {confirmAction.report.ok ? (
                      <CheckCircle2 className="h-6 w-6" />
                    ) : (
                      <AlertTriangle className="h-6 w-6" />
                    )}
                  </div>
                  <div className="space-y-2">
                    <h4 id="drive-confirm-modal-title" className="text-base sm:text-xl font-bold text-ink">
                      {confirmAction.report.ok
                        ? 'Google Drive बाट डेटा पुनर्स्थापना गर्ने हो?'
                        : 'Drive फाइलमा त्रुटि फेला पर्‍यो'}
                    </h4>
                    <p className="font-mono text-xs sm:text-sm text-ink-muted break-all">
                      {confirmAction.file.name}
                    </p>
                    {confirmAction.report.summary && (
                      <p className="text-ink-muted tabular-nums">
                        उपभोक्ता: <strong className="text-ink">{toNepaliDigits(confirmAction.report.summary.consumers)}</strong> ·{' '}
                        रिडिङ: <strong className="text-ink">{toNepaliDigits(confirmAction.report.summary.readings)}</strong> ·{' '}
                        बिल: <strong className="text-ink">{toNepaliDigits(confirmAction.report.summary.bills)}</strong> ·{' '}
                        जर्नल: <strong className="text-ink">{toNepaliDigits(confirmAction.report.summary.journals)}</strong>
                      </p>
                    )}
                    {confirmAction.report.errors.length > 0 && (
                      <div className="text-danger space-y-0.5 max-h-28 overflow-y-auto">
                        {confirmAction.report.errors.slice(0, 8).map((err, i) => (
                          <p key={i}>• {err}</p>
                        ))}
                      </div>
                    )}
                    {confirmAction.report.warnings.length > 0 && (
                      <div className="text-ink-muted space-y-0.5">
                        {confirmAction.report.warnings.map((w, i) => (
                          <p key={i}>• {w}</p>
                        ))}
                      </div>
                    )}
                    {confirmAction.report.ok && isAdmin && confirmAction.report.summary?.hasSettings && (
                      <label className="flex items-center gap-2.5 pt-1 text-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeSettingsOnRestore}
                          onChange={(e) => setIncludeSettingsOnRestore(e.target.checked)}
                          className="h-4 w-4 rounded border-line"
                        />
                        संस्था सेटिङ पनि अपडेट गर्नुहोस्
                      </label>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-line">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 font-bold text-ink hover:bg-secondary disabled:opacity-50"
                  >
                    बन्द गर्नुहोस्
                  </button>
                  {confirmAction.report.ok && isAdmin && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleExecuteRestore(confirmAction.report)}
                      className="min-h-[48px] rounded-xl bg-positive px-5 py-2.5 font-extrabold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {busyAction === 'restore' ? 'इम्पोर्ट हुँदैछ...' : 'हो, इम्पोर्ट गर्नुहोस्'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
