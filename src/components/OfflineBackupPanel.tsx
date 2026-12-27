import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  HardDriveDownload,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type { BackupImportResult } from '../lib/firestoreService';
import {
  buildBackupFilename,
  buildBackupPayload,
  parseAndValidateBackupJson,
  serializeBackupPayload,
  type ParsedBackupValidationResult,
} from '../utils/backup';
import { toNepaliDigits } from '../utils/waterBilling';
import { useWater } from './WaterContext';

export const OfflineBackupPanel: React.FC = () => {
  const {
    user,
    isAdmin,
    settings,
    consumers,
    readings,
    rawBills,
    rawAdjustments,
    journals,
    importOfflineBackup,
    notify,
  } = useWater();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupJson, setBackupJson] = useState('');
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [report, setReport] = useState<ParsedBackupValidationResult | null>(null);
  const [includeSettings, setIncludeSettings] = useState(false);

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null);
  const [importResult, setImportResult] = useState<BackupImportResult | null>(null);

  const liveCounts = useMemo(
    () => ({
      consumers: consumers.length,
      readings: readings.length,
      bills: rawBills.length,
      adjustments: rawAdjustments.length,
      journals: journals.length,
    }),
    [consumers.length, readings.length, rawBills.length, rawAdjustments.length, journals.length],
  );

  const buildCurrentSnapshot = () =>
    buildBackupPayload({
      settings,
      consumers,
      readings,
      bills: rawBills,
      adjustments: rawAdjustments,
      journals,
      exportedByEmail: user?.email ?? '',
    });

  const handleDownloadBackup = () => {
    const payload = buildCurrentSnapshot();
    const json = serializeBackupPayload(payload);
    const filename = buildBackupFilename(payload.exportedAt);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    notify('success', `अफलाइन ब्याकअप फाइल (${filename}) डाउनलोड भयो।`);
  };

  const handleCopyBackup = async () => {
    try {
      const json = serializeBackupPayload(buildCurrentSnapshot());
      await navigator.clipboard.writeText(json);
      notify('success', 'सम्पूर्ण ब्याकअप JSON क्लिपबोर्डमा कपी गरियो।');
    } catch {
      notify('error', 'क्लिपबोर्डमा कपी गर्न सकिएन — कृपया डाउनलोड बटन प्रयोग गर्नुहोस्।');
    }
  };

  const runValidation = (rawText: string) => {
    const res = parseAndValidateBackupJson(rawText);
    setReport(res);
    setImportResult(null);
    if (!res.summary?.hasSettings) {
      setIncludeSettings(false);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setSelectedFileName(file.name);
    try {
      const text = await file.text();
      setBackupJson(text);
      runValidation(text);
    } catch {
      setReport({
        ok: false,
        errors: ['फाइल पढ्न सकिएन। कृपया सही .json ब्याकअप फाइल छान्नुहोस्।'],
        warnings: [],
      });
    } finally {
      event.target.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!report?.ok || !report.payload) return;
    setImporting(true);
    setProgress({ label: 'ब्याकअप इम्पोर्ट सुरु हुँदैछ...', done: 0, total: 1 });
    try {
      const res = await importOfflineBackup({
        payload: report.payload,
        includeSettings: includeSettings && Boolean(report.payload.settings),
        onProgress: (label, done, total) => setProgress({ label, done, total }),
      });
      setImportResult(res);
      setShowConfirmModal(false);
    } catch (error) {
      notify(
        'error',
        error instanceof Error ? error.message : 'ब्याकअप इम्पोर्ट गर्न असफल भयो।',
      );
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const progressPct = progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0;

  return (
    <section
      aria-labelledby="offline-backup-heading"
      className="rounded-xl border border-line bg-surface-elevated p-5 sm:p-6 space-y-5 text-sm sm:text-base"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="offline-backup-heading" className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
            <HardDriveDownload className="h-5 w-5 text-primary" />
            अफलाइन JSON ब्याकअप र इम्पोर्ट (पुनर्स्थापना)
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            इन्टरनेट नभएको बेला पनि सुरक्षित रूपमा सम्पूर्ण अभिलेख <code className="font-mono">.json</code> फाइलमा डाउनलोड गर्नुहोस् र आवश्यक परे क्लाउडमा पुनर्स्थापना गर्नुहोस्। भुक्तानी रकम (<code className="font-mono">paidAmount</code>) जस्ताको तस्तै सुरक्षित रहन्छ।
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Export Card */}
        <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-ink flex items-center gap-2 text-base">
              <FileJson className="h-5 w-5 text-primary" />
              १. अफलाइन ब्याकअप डाउनलोड (Export)
            </h4>
            <span className="text-xs sm:text-sm font-bold text-positive">अफलाइन उपलब्ध</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
            <div className="rounded-xl border border-line bg-surface-elevated px-3 py-2.5">
              <p className="text-xs text-ink-muted">उपभोक्ता</p>
              <p className="text-base sm:text-lg font-extrabold text-ink">{toNepaliDigits(liveCounts.consumers)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface-elevated px-3 py-2.5">
              <p className="text-xs text-ink-muted">रिडिङ</p>
              <p className="text-base sm:text-lg font-extrabold text-ink">{toNepaliDigits(liveCounts.readings)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface-elevated px-3 py-2.5">
              <p className="text-xs text-ink-muted">बिल</p>
              <p className="text-base sm:text-lg font-extrabold text-ink">{toNepaliDigits(liveCounts.bills)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface-elevated px-3 py-2.5">
              <p className="text-xs text-ink-muted">समायोजन</p>
              <p className="text-base sm:text-lg font-extrabold text-ink">{toNepaliDigits(liveCounts.adjustments)}</p>
            </div>
            <div className="rounded-xl border border-line bg-surface-elevated px-3 py-2.5">
              <p className="text-xs text-ink-muted">जर्नल</p>
              <p className="text-base sm:text-lg font-extrabold text-ink">{toNepaliDigits(liveCounts.journals)}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 transition"
            >
              <Download className="h-4 w-4" />
              JSON ब्याकअप डाउनलोड गर्नुहोस्
            </button>
            <button
              type="button"
              onClick={handleCopyBackup}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-line bg-surface-elevated px-4 py-2 text-sm font-bold text-ink hover:bg-secondary transition"
            >
              <Copy className="h-4 w-4" />
              JSON कपी गर्नुहोस्
            </button>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted">
            सल्लाह: हरेक महिनाको बिलिङ सम्पन्न भएपछि ब्याकअप फाइल कम्प्युटर वा गुगल ड्राइभमा सुरक्षित राख्नुहोस्।
          </p>
        </div>

        {/* Import & Validate Card */}
        <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-bold text-ink flex items-center gap-2 text-base">
              <ShieldCheck className="h-5 w-5 text-positive" />
              २. ब्याकअप जाँच र इम्पोर्ट (Import)
            </h4>
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="text-xs sm:text-sm font-bold text-primary hover:underline"
            >
              {showPasteBox ? 'पेस्ट बक्स लुकाउनुहोस्' : 'JSON पेस्ट गर्नुहोस्'}
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            className="sr-only"
            aria-label="ब्याकअप JSON फाइल छान्नुहोस्"
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-secondary px-4 py-2 text-sm font-bold text-primary hover:bg-primary hover:text-primary-ink transition"
            >
              <Upload className="h-4 w-4" />
              .json फाइल छान्नुहोस्
            </button>
            {selectedFileName && (
              <span className="font-mono text-xs sm:text-sm text-ink-muted truncate max-w-[260px]">
                {selectedFileName}
              </span>
            )}
          </div>

          {showPasteBox && (
            <div className="space-y-2.5">
              <label htmlFor="offline-backup-textarea" className="sr-only">
                ब्याकअप JSON सामग्री
              </label>
              <textarea
                id="offline-backup-textarea"
                rows={4}
                value={backupJson}
                onChange={(e) => setBackupJson(e.target.value)}
                placeholder='{"consumers": [], "readings": [], "bills": [], "journals": []}'
                className="w-full rounded-xl border border-line bg-surface-elevated p-3 font-mono text-xs sm:text-sm text-ink"
              />
              <button
                type="button"
                onClick={() => runValidation(backupJson)}
                className="min-h-[44px] rounded-xl bg-accent px-4 py-2 text-sm font-bold text-accent-ink"
              >
                ब्याकअप जाँच गर्नुहोस्
              </button>
            </div>
          )}

          {report && (
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                report.ok
                  ? 'border-positive/30 bg-positive/5 text-ink'
                  : 'border-danger/30 bg-danger/5 text-danger'
              }`}
            >
              <p className={`font-bold flex items-center gap-2 ${report.ok ? 'text-positive' : 'text-danger'}`}>
                {report.ok ? (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    ब्याकअप फाइल मान्य छ र इम्पोर्टका लागि तयार छ।
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-5 w-5" />
                    ब्याकअपमा त्रुटि फेला पर्‍यो:
                  </>
                )}
              </p>

              {report.summary && (
                <div className="space-y-1 text-xs sm:text-sm text-ink-muted tabular-nums">
                  <p>
                    उपभोक्ता: <strong className="text-ink">{toNepaliDigits(report.summary.consumers)}</strong> ·{' '}
                    रिडिङ: <strong className="text-ink">{toNepaliDigits(report.summary.readings)}</strong> ·{' '}
                    बिल: <strong className="text-ink">{toNepaliDigits(report.summary.bills)}</strong>{' '}
                    (भुक्तानी: {toNepaliDigits(report.summary.paidBills)}, रद्द: {toNepaliDigits(report.summary.voidedBills)}) ·{' '}
                    जर्नल: <strong className="text-ink">{toNepaliDigits(report.summary.journals)}</strong> ·{' '}
                    समायोजन: <strong className="text-ink">{toNepaliDigits(report.summary.adjustments)}</strong>
                  </p>
                  {report.summary.exportedAt && (
                    <p>
                      निर्यात मिति: <span className="font-mono">{report.summary.exportedAt.slice(0, 19).replace('T', ' ')}</span>
                      {report.summary.exportedByEmail ? ` (${report.summary.exportedByEmail})` : ''}
                    </p>
                  )}
                </div>
              )}

              {report.warnings.length > 0 && (
                <div className="rounded-lg border border-accent/30 bg-accent/10 p-3 text-xs sm:text-sm text-ink space-y-1">
                  {report.warnings.map((warn, i) => (
                    <p key={i}>• {warn}</p>
                  ))}
                </div>
              )}

              {report.errors.length > 0 && (
                <div className="space-y-1 max-h-36 overflow-y-auto text-xs sm:text-sm">
                  {report.errors.slice(0, 15).map((err, i) => (
                    <p key={i}>• {err}</p>
                  ))}
                  {report.errors.length > 15 && (
                    <p className="font-semibold">... र थप {toNepaliDigits(report.errors.length - 15)} वटा त्रुटि</p>
                  )}
                </div>
              )}

              {report.ok && report.payload && isAdmin && (
                <div className="pt-2.5 border-t border-line space-y-3">
                  {report.summary?.hasSettings && (
                    <label className="flex items-center gap-2.5 text-xs sm:text-sm text-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSettings}
                        onChange={(e) => setIncludeSettings(e.target.checked)}
                        className="h-4 w-4 rounded border-line"
                      />
                      संस्था सेटिङ (नाम, ठेगाना, आर्थिक वर्ष, लक महिना) पनि अपडेट गर्नुहोस्
                    </label>
                  )}
                  <p className="text-xs sm:text-sm text-ink-muted">
                    सुरक्षित मर्ज मोड: पहिले नै क्लाउडमा रहेका ID हरू ओभरराइट वा डिलिट गरिने छैनन्; छुटेका अभिलेख मात्र थपिनेछन्।
                  </p>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setShowConfirmModal(true)}
                    className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-positive px-5 py-2.5 text-sm font-extrabold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Upload className="h-4 w-4" />
                    क्लाउडमा इम्पोर्ट (पुनर्स्थापना) गर्नुहोस्
                  </button>
                </div>
              )}

              {report.ok && !isAdmin && (
                <p className="pt-1 text-xs sm:text-sm text-ink-muted">
                  नोट: क्लाउडमा ब्याकअप इम्पोर्ट गर्न एडमिन अनुमति आवश्यक हुन्छ।
                </p>
              )}
            </div>
          )}

          {importing && progress && (
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-2">
              <div className="flex justify-between text-xs sm:text-sm font-bold text-primary">
                <span>{progress.label}</span>
                <span className="tabular-nums">{toNepaliDigits(progressPct)}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-surface-elevated overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {importResult && (
            <div className="rounded-xl border border-positive/35 bg-positive/10 p-4 space-y-1 text-xs sm:text-sm text-ink">
              <p className="font-bold text-positive">पुनर्स्थापना (इम्पोर्ट) सम्पन्न भयो!</p>
              <p className="tabular-nums">
                उपभोक्ता: +{toNepaliDigits(importResult.consumersCreated)} (स्किप {toNepaliDigits(importResult.consumersSkipped)}) ·{' '}
                रिडिङ: +{toNepaliDigits(importResult.readingsCreated)} (स्किप {toNepaliDigits(importResult.readingsSkipped)}) ·{' '}
                बिल: +{toNepaliDigits(importResult.billsCreated)} (भुक्तानी {toNepaliDigits(importResult.billsSettled)}, रद्द {toNepaliDigits(importResult.billsVoided)}, स्किप {toNepaliDigits(importResult.billsSkipped)}) ·{' '}
                जर्नल: +{toNepaliDigits(importResult.journalsCreated)} (स्किप {toNepaliDigits(importResult.journalsSkipped)}) ·{' '}
                समायोजन: +{toNepaliDigits(importResult.adjustmentsCreated)} (स्किप {toNepaliDigits(importResult.adjustmentsSkipped)})
                {importResult.settingsUpdated ? ' · सेटिङ अद्यावधिक भयो' : ''}
              </p>
              {importResult.warnings.map((w, i) => (
                <p key={i} className="text-ink-muted">• {w}</p>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* In-App Confirmation Modal */}
      {showConfirmModal && report?.summary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-backup-modal-title"
        >
          <div className="w-full max-w-[96vw] lg:max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-line bg-surface-elevated p-5 sm:p-7 shadow-xl space-y-5 text-sm sm:text-base">
            <div className="flex items-start gap-3.5">
              <div className="rounded-xl bg-primary/10 p-2.5 text-primary shrink-0">
                <HardDriveDownload className="h-6 w-6" />
              </div>
              <div className="space-y-2">
                <h4 id="import-backup-modal-title" className="text-base sm:text-xl font-bold text-ink">
                  अफलाइन JSON ब्याकअप इम्पोर्ट गर्ने हो?
                </h4>
                <p className="text-ink-muted leading-relaxed">
                  फाइलमा रहेका{' '}
                  <strong className="text-ink">{toNepaliDigits(report.summary.consumers)} उपभोक्ता</strong>,{' '}
                  <strong className="text-ink">{toNepaliDigits(report.summary.readings)} रिडिङ</strong>,{' '}
                  <strong className="text-ink">{toNepaliDigits(report.summary.bills)} बिल</strong> र{' '}
                  <strong className="text-ink">{toNepaliDigits(report.summary.journals)} जर्नल</strong>{' '}
                  क्लाउड डेटाबेसमा जाँच गरी छुटेका अभिलेख मात्र थपिनेछन्।
                </p>
                <p className="text-positive font-bold">
                  पहिले नै क्लाउडमा सुरक्षित रहेका कुनै पनि अभिलेख हट्ने वा ओभरराइट हुने छैनन्।
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-line">
              <button
                type="button"
                disabled={importing}
                onClick={() => setShowConfirmModal(false)}
                className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 font-bold text-ink hover:bg-secondary disabled:opacity-50"
              >
                रद्द गर्नुहोस्
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={handleConfirmImport}
                className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-positive px-5 py-2.5 font-extrabold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {importing ? 'इम्पोर्ट हुँदैछ...' : 'हो, इम्पोर्ट सुरु गर्नुहोस्'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
