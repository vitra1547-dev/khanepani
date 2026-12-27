import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Mail, Pencil, Plus, Search, Trash2, Upload, Users, X } from 'lucide-react';
import { SK_PDF_CONSUMERS } from '../data/skConsumersImport';
import type { ConsumerRecord, Ward } from '../types/water';
import {
  DEFAULT_TESTING_EMAILS_STRING,
  TESTING_CONSUMER_EMAILS,
  formatConsumerEmailString,
  parseConsumerEmailList,
} from '../utils/gmailMime';
import {
  formatWardLabel,
  getTodayIsoDate,
  parseBulkConsumerRows,
  toNepaliDigits,
} from '../utils/waterBilling';
import { useWater } from './WaterContext';

export const WaterCustomersView: React.FC = () => {
  const {
    consumers,
    isStaff,
    isAdmin,
    addConsumer,
    editConsumer,
    importConsumers,
    assignTestingEmailsToAllConsumers,
    voidConsumer,
    notify,
  } = useWater();
  const [wardFilter, setWardFilter] = useState<'all' | Ward>('all');
  const [search, setSearch] = useState('');
  const [showVoided, setShowVoided] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConsumerRecord | null>(null);
  const [name, setName] = useState('');
  const [consumerCode, setConsumerCode] = useState('');
  const [meterNumber, setMeterNumber] = useState('');
  const [ward, setWard] = useState<Ward>('10');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [emailInput, setEmailInput] = useState(DEFAULT_TESTING_EMAILS_STRING);
  const [connectionDate, setConnectionDate] = useState(getTodayIsoDate());
  const [initialReading, setInitialReading] = useState('0');
  const [saving, setSaving] = useState(false);
  const [assigningEmails, setAssigningEmails] = useState(false);

  // Bulk import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'pdf' | 'csv'>('pdf');
  const [importDate, setImportDate] = useState(getTodayIsoDate());
  const [importSearch, setImportSearch] = useState('');
  const [csvText, setCsvText] = useState('');
  const [importing, setImporting] = useState(false);

  const existingCodeSet = useMemo(
    () => new Set(consumers.map((c) => c.consumerCode.trim().toUpperCase())),
    [consumers],
  );
  const existingMeterSet = useMemo(
    () => new Set(consumers.map((c) => c.meterNumber.trim().toUpperCase())),
    [consumers],
  );

  const pendingPdfConsumers = useMemo(
    () =>
      SK_PDF_CONSUMERS.filter(
        (row) =>
          !existingCodeSet.has(row.consumerCode.toUpperCase()) &&
          !existingMeterSet.has(row.meterNumber.toUpperCase()),
      ),
    [existingCodeSet, existingMeterSet],
  );

  const filteredPdfPreview = useMemo(() => {
    const q = importSearch.trim().toLowerCase();
    return SK_PDF_CONSUMERS.filter(
      (r) =>
        !q ||
        r.consumerCode.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.meterNumber.toLowerCase().includes(q) ||
        r.phone.includes(q),
    );
  }, [importSearch]);

  const csvParsed = useMemo(() => parseBulkConsumerRows(csvText), [csvText]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return consumers.filter((c) => {
      if (!showVoided && c.isVoided) return false;
      if (wardFilter !== 'all' && c.ward !== wardFilter) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.consumerCode.toLowerCase().includes(q) &&
        !c.meterNumber.toLowerCase().includes(q) &&
        !c.phone.toLowerCase().includes(q) &&
        !(c.email || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [consumers, wardFilter, search, showVoided]);

  const consumersMissingTestingEmails = useMemo(
    () =>
      consumers.filter((c) => {
        if (c.isVoided) return false;
        const list = parseConsumerEmailList(c.email);
        return (
          !TESTING_CONSUMER_EMAILS.every((em) => list.includes(em)) ||
          formatConsumerEmailString(c.email) !== DEFAULT_TESTING_EMAILS_STRING
        );
      }),
    [consumers],
  );

  const openAdd = () => {
    setEditing(null);
    setName('');
    setConsumerCode(`SK-${String(consumers.length + 1).padStart(4, '0')}`);
    setMeterNumber('');
    setWard('10');
    setAddress('अर्जुनधारा-१०');
    setPhone('');
    setEmailInput(DEFAULT_TESTING_EMAILS_STRING);
    setConnectionDate(getTodayIsoDate());
    setInitialReading('0');
    setModalOpen(true);
  };

  const openEdit = (c: ConsumerRecord) => {
    setEditing(c);
    setName(c.name);
    setConsumerCode(c.consumerCode);
    setMeterNumber(c.meterNumber);
    setWard(c.ward);
    setAddress(c.address);
    setPhone(c.phone);
    setEmailInput(c.email || '');
    setConnectionDate(c.connectionDate);
    setInitialReading(String(c.initialReading ?? 0));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericInitial = Math.max(0, Number(initialReading) || 0);
    const cleanedEmail = formatConsumerEmailString(emailInput);
    setSaving(true);
    try {
      if (editing) {
        await editConsumer(editing, {
          name,
          meterNumber,
          ward,
          address,
          phone,
          email: cleanedEmail,
          connectionDate,
          initialReading: numericInitial,
          active: editing.active,
        });
      } else {
        await addConsumer({
          consumerCode,
          name,
          meterNumber,
          ward,
          address,
          phone,
          email: cleanedEmail,
          connectionDate,
          initialReading: numericInitial,
        });
      }
      setModalOpen(false);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'उपभोक्ता सेभ गर्न असफल भयो।');
    } finally {
      setSaving(false);
    }
  };

  const handleAssignTestingEmails = async () => {
    setAssigningEmails(true);
    try {
      await assignTestingEmailsToAllConsumers();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'परीक्षण इमेल राख्न असफल भयो।');
    } finally {
      setAssigningEmails(false);
    }
  };

  const handleSoftDelete = async (c: ConsumerRecord) => {
    try {
      await voidConsumer(c);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'निष्क्रिय गर्न असफल भयो।');
    }
  };

  const handleImportPdf = async () => {
    if (pendingPdfConsumers.length === 0) return;
    setImporting(true);
    try {
      await importConsumers({
        rows: pendingPdfConsumers,
        connectionDate: importDate,
      });
      setImportOpen(false);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'सामूहिक आयात असफल भयो।');
    } finally {
      setImporting(false);
    }
  };

  const handleImportCsv = async () => {
    if (csvParsed.rows.length === 0) {
      notify('error', 'आयात गर्न मान्य उपभोक्ता विवरण प्रविष्ट गर्नुहोस्।');
      return;
    }
    setImporting(true);
    try {
      await importConsumers({
        rows: csvParsed.rows,
        connectionDate: importDate,
      });
      setCsvText('');
      setImportOpen(false);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'CSV आयात असफल भयो।');
    } finally {
      setImporting(false);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result ?? ''));
    };
    reader.readAsText(file);
  };

  const ward10Count = consumers.filter((c) => !c.isVoided && c.ward === '10').length;
  const ward11Count = consumers.filter((c) => !c.isVoided && c.ward === '11').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-elevated p-4">
        <div>
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            उपभोक्ता सूची (वडा नं. १० र ११ मात्र)
          </h2>
          <p className="text-xs text-ink-muted">
            कुल सक्रिय: <strong className="text-ink">{toNepaliDigits(ward10Count + ward11Count)}</strong> • वडा १०:{' '}
            <strong className="text-ink">{toNepaliDigits(ward10Count)}</strong> • वडा ११:{' '}
            <strong className="text-ink">{toNepaliDigits(ward11Count)}</strong> • Hard Delete निषेधित (Soft-Delete मात्र)
          </p>
        </div>
        {isStaff && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setImportTab('pdf');
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary bg-secondary px-3.5 py-2 text-xs font-bold text-primary hover:opacity-90"
            >
              <FileSpreadsheet className="h-4 w-4" />
              PDF / CSV सूची थप्नुहोस्
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              नयाँ उपभोक्ता दर्ता
            </button>
          </div>
        )}
      </div>

      {/* 1-click Testing Email Assignment Banner */}
      {isStaff && consumersMissingTestingEmails.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/35 bg-accent/5 px-4 py-3 text-xs">
          <div>
            <p className="font-bold text-ink flex items-center gap-1.5">
              <Mail className="h-4 w-4 text-accent" />
              परीक्षण इमेल असाइन: {toNepaliDigits(consumersMissingTestingEmails.length)} जना उपभोक्तामा ४ वटा परीक्षण इमेल अद्यावधिक गर्न बाँकी
            </p>
            <p className="text-ink-muted mt-0.5 font-mono text-[11px]">
              {DEFAULT_TESTING_EMAILS_STRING}
            </p>
          </div>
          <button
            type="button"
            disabled={assigningEmails}
            onClick={handleAssignTestingEmails}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-bold text-accent-ink hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Mail className="h-3.5 w-3.5" />
            {assigningEmails ? 'राखिँदैछ...' : 'सबै उपभोक्तामा ४ परीक्षण इमेल राख्नुहोस्'}
          </button>
        </div>
      )}

      {/* Pending PDF import banner for the 100 SK consumers */}
      {isStaff && pendingPdfConsumers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-secondary px-4 py-3 text-xs">
          <div>
            <p className="font-bold text-primary">
              संलग्न PDF सूची (SK-0001 – SK-0100): {toNepaliDigits(pendingPdfConsumers.length)} जना उपभोक्ता थप्न बाँकी
            </p>
            <p className="text-ink-muted mt-0.5">
              नाम, फोन, वडा (१०/११), मिटर नं. (M-2001–M-2100) र अघिल्लो युनिट सहित एकै पटक क्लाउडमा सुरक्षित गर्न सकिन्छ।
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setImportTab('pdf');
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-bold text-primary-ink hover:opacity-90"
          >
            <Upload className="h-3.5 w-3.5" />
            सूची हेर्नुहोस् र थप्नुहोस्
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-elevated p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="नाम, कोड, मिटर वा फोन खोज्नुहोस्..."
            className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-xs text-ink"
          />
        </div>
        <select
          value={wardFilter}
          onChange={(e) => setWardFilter(e.target.value as 'all' | Ward)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
        >
          <option value="all">सबै वडा (१० र ११)</option>
          <option value="10">वडा नं. १०</option>
          <option value="11">वडा नं. ११</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted px-2 cursor-pointer">
          <input
            type="checkbox"
            checked={showVoided}
            onChange={(e) => setShowVoided(e.target.checked)}
          />
          निष्क्रिय देखाउनुहोस्
        </label>
      </div>

      <div className="rounded-xl border border-line bg-surface-elevated overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-surface border-b border-line text-ink-muted">
              <tr>
                <th className="py-3 px-3 font-medium">कोड</th>
                <th className="py-3 px-3 font-medium">उपभोक्ताको नाम</th>
                <th className="py-3 px-3 font-medium">वडा</th>
                <th className="py-3 px-3 font-medium">मिटर नं.</th>
                <th className="py-3 px-3 font-medium text-right">अघिल्लो युनिट</th>
                <th className="py-3 px-3 font-medium">ठेगाना</th>
                <th className="py-3 px-3 font-medium">फोन</th>
                <th className="py-3 px-3 font-medium">इमेल</th>
                <th className="py-3 px-3 font-medium">स्थिति</th>
                <th className="py-3 px-3 font-medium text-right">कार्य</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-ink-muted">
                    कुनै उपभोक्ता फेला परेनन्।
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="border-b border-line last:border-b-0 hover:bg-surface/50">
                    <td className="py-3 px-3 font-mono text-ink-muted">{c.consumerCode}</td>
                    <td className="py-3 px-3 font-semibold text-ink">
                      {c.name}
                      {c.isSeed && (
                        <span className="ml-1.5 rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          नमुना (isSeed)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">{formatWardLabel(c.ward)}</td>
                    <td className="py-3 px-3 font-mono">{c.meterNumber}</td>
                    <td className="py-3 px-3 text-right tabular-nums font-medium text-ink">
                      {toNepaliDigits(c.initialReading ?? 0)}
                    </td>
                    <td className="py-3 px-3 text-ink-muted">{c.address}</td>
                    <td className="py-3 px-3 tabular-nums">{c.phone}</td>
                    <td className="py-3 px-3 max-w-[180px] truncate font-mono text-[11px] text-ink-muted" title={c.email || 'इमेल दर्ता छैन'}>
                      {c.email || <span className="text-caution">इमेल छैन</span>}
                    </td>
                    <td className="py-3 px-3">
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        c.isVoided ? 'bg-danger/15 text-danger' : 'bg-positive/15 text-positive'
                      }`}>
                        {c.isVoided ? 'निष्क्रिय' : 'सक्रिय'}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {isStaff && !c.isVoided && (
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="rounded-md border border-line bg-surface p-1.5 text-ink hover:bg-secondary"
                            title="सम्पादन"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {isAdmin && !c.isVoided && (
                          <button
                            type="button"
                            onClick={() => handleSoftDelete(c)}
                            className="rounded-md border border-line bg-surface p-1.5 text-danger hover:bg-danger/10"
                            title="निष्क्रिय (Soft-Delete)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Single Consumer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
              <h3 className="text-sm font-bold text-ink">
                {editing ? 'उपभोक्ता विवरण सम्पादन' : 'नयाँ उपभोक्ता दर्ता'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-ink-muted">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
              {!editing && (
                <div>
                  <label className="block font-semibold text-ink mb-1">उपभोक्ता कोड *</label>
                  <input
                    required
                    value={consumerCode}
                    onChange={(e) => setConsumerCode(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-ink mb-1">उपभोक्ताको नाम *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-ink mb-1">वडा नं. (१० वा ११) *</label>
                  <select
                    value={ward}
                    onChange={(e) => {
                      const nextWard = e.target.value as Ward;
                      setWard(nextWard);
                      if (!editing && (address === 'अर्जुनधारा-१०' || address === 'अर्जुनधारा-११')) {
                        setAddress(nextWard === '11' ? 'अर्जुनधारा-११' : 'अर्जुनधारा-१०');
                      }
                    }}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  >
                    <option value="10">वडा नं. १०</option>
                    <option value="11">वडा नं. ११</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">मिटर नं. *</label>
                  <input
                    required
                    value={meterNumber}
                    onChange={(e) => setMeterNumber(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-ink mb-1">ठेगाना *</label>
                  <input
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">सुरुवाती/अघिल्लो युनिट</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={initialReading}
                    onChange={(e) => setInitialReading(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink tabular-nums"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-ink mb-1">फोन नं. *</label>
                  <input
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink mb-1">जडान मिति *</label>
                  <input
                    type="date"
                    required
                    value={connectionDate}
                    onChange={(e) => setConnectionDate(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-ink mb-1">
                  इमेल ठेगाना (बिल/रसिद PDF पठाउन, अल्पविरामले छुट्याउनुहोस्)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder={DEFAULT_TESTING_EMAILS_STRING}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-[11px] text-ink"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-line">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-line bg-surface px-4 py-2 font-medium text-ink"
                >
                  रद्द
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-primary px-4 py-2 font-bold text-primary-ink disabled:opacity-50"
                >
                  {saving ? 'सेभ हुँदैछ...' : 'सेभ गर्नुहोस्'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal (PDF 100 list + CSV/TSV paste) */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-line bg-surface-elevated shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-primary" />
                  सामूहिक उपभोक्ता आयात (PDF / CSV सूची)
                </h3>
                <p className="text-[11px] text-ink-muted">
                  डुप्लिकेट कोड वा मिटर नं. स्वतः छलिन्छ र अघिल्लो युनिट आगामी रिडिङमा स्वतः लागू हुन्छ।
                </p>
              </div>
              <button type="button" onClick={() => setImportOpen(false)} className="p-1 text-ink-muted">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface/60 px-5 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportTab('pdf')}
                  className={`rounded-lg px-3 py-1.5 font-bold ${
                    importTab === 'pdf'
                      ? 'bg-primary text-primary-ink'
                      : 'border border-line bg-surface text-ink'
                  }`}
                >
                  संलग्न PDF सूची (SK-0001 – SK-0100)
                </button>
                <button
                  type="button"
                  onClick={() => setImportTab('csv')}
                  className={`rounded-lg px-3 py-1.5 font-bold ${
                    importTab === 'csv'
                      ? 'bg-primary text-primary-ink'
                      : 'border border-line bg-surface text-ink'
                  }`}
                >
                  CSV / Excel पेस्ट आयात
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="bulk-conn-date" className="text-ink-muted font-medium">
                  जडान मिति:
                </label>
                <input
                  id="bulk-conn-date"
                  type="date"
                  value={importDate}
                  onChange={(e) => setImportDate(e.target.value)}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs text-ink"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {importTab === 'pdf' ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-md border border-line bg-surface px-2.5 py-1">
                        कुल सूची: <strong>{toNepaliDigits(SK_PDF_CONSUMERS.length)}</strong>
                      </span>
                      <span className="rounded-md border border-primary/30 bg-secondary px-2.5 py-1 text-primary">
                        थप्न बाँकी: <strong>{toNepaliDigits(pendingPdfConsumers.length)}</strong>
                      </span>
                      <span className="rounded-md border border-positive/30 bg-positive/10 px-2.5 py-1 text-positive">
                        पहिले नै दर्ता:{' '}
                        <strong>{toNepaliDigits(SK_PDF_CONSUMERS.length - pendingPdfConsumers.length)}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={importSearch}
                        onChange={(e) => setImportSearch(e.target.value)}
                        placeholder="कोड, नाम वा मिटर खोज्नुहोस्..."
                        className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink"
                      />
                      <a
                        href="/assets/aistudio/Untitled_document_8e91a2d9.pdf"
                        download="SK_Consumers_List.pdf"
                        className="rounded-lg border border-line bg-surface px-3 py-1.5 font-medium text-ink hover:bg-secondary"
                      >
                        PDF डाउनलोड
                      </a>
                    </div>
                  </div>

                  <div className="rounded-xl border border-line overflow-hidden">
                    <div className="max-h-[46vh] overflow-y-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="sticky top-0 bg-surface border-b border-line text-ink-muted">
                          <tr>
                            <th className="py-2 px-3">ग्राहक नं.</th>
                            <th className="py-2 px-3">उपभोक्ताको नाम</th>
                            <th className="py-2 px-3">फोन</th>
                            <th className="py-2 px-3">वडा / ठेगाना</th>
                            <th className="py-2 px-3">मिटर नं.</th>
                            <th className="py-2 px-3 text-right">अघिल्लो युनिट</th>
                            <th className="py-2 px-3">स्थिति</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredPdfPreview.map((r) => {
                            const exists =
                              existingCodeSet.has(r.consumerCode.toUpperCase()) ||
                              existingMeterSet.has(r.meterNumber.toUpperCase());
                            return (
                              <tr key={r.consumerCode} className="border-b border-line last:border-b-0">
                                <td className="py-2 px-3 font-mono font-semibold text-ink">{r.consumerCode}</td>
                                <td className="py-2 px-3 font-medium text-ink">{r.name}</td>
                                <td className="py-2 px-3 tabular-nums text-ink-muted">{r.phone}</td>
                                <td className="py-2 px-3">{r.address}</td>
                                <td className="py-2 px-3 font-mono">{r.meterNumber}</td>
                                <td className="py-2 px-3 text-right tabular-nums font-bold">
                                  {toNepaliDigits(r.initialReading)}
                                </td>
                                <td className="py-2 px-3">
                                  {exists ? (
                                    <span className="inline-flex items-center gap-1 rounded bg-positive/15 px-2 py-0.5 text-[10px] font-bold text-positive">
                                      <CheckCircle2 className="h-3 w-3" />
                                      दर्ता भइसकेको
                                    </span>
                                  ) : (
                                    <span className="rounded bg-secondary px-2 py-0.5 text-[10px] font-bold text-primary">
                                      नयाँ
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-ink-muted">
                      ढाँचा: <code className="font-mono text-ink">कोड, नाम, फोन, वडा/ठेगाना, मिटर नं., अघिल्लो युनिट</code> (CSV वा Excel बाट सिधै कपी–पेस्ट)
                    </p>
                    <label className="cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:bg-secondary">
                      CSV फाइल छान्नुहोस्
                      <input
                        type="file"
                        accept=".csv,.tsv,.txt"
                        onChange={handleCsvFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <textarea
                    rows={8}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder={'SK-0101, राम बहादुर थापा, 9842100000, अर्जुनधारा-१०, M-2101, १२१'}
                    className="w-full rounded-xl border border-line bg-surface p-3 font-mono text-xs text-ink"
                  />
                  {csvText.trim() && (
                    <div className="rounded-lg border border-line bg-surface p-3 space-y-1">
                      <p className="font-semibold text-ink">
                        मान्य पंक्ति: <span className="text-positive">{toNepaliDigits(csvParsed.rows.length)}</span> • त्रुटि:{' '}
                        <span className="text-danger">{toNepaliDigits(csvParsed.errors.length)}</span>
                      </p>
                      {csvParsed.errors.slice(0, 5).map((err, idx) => (
                        <p key={idx} className="text-danger">• {err}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3.5 text-xs">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg border border-line bg-surface-elevated px-4 py-2 font-medium text-ink"
              >
                बन्द गर्नुहोस्
              </button>
              {importTab === 'pdf' ? (
                <button
                  type="button"
                  disabled={importing || pendingPdfConsumers.length === 0}
                  onClick={handleImportPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-bold text-primary-ink disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  {importing
                    ? 'थपिँदैछ...'
                    : pendingPdfConsumers.length === 0
                      ? 'सबै १०० उपभोक्ता दर्ता भइसकेका छन्'
                      : `बाँकी ${toNepaliDigits(pendingPdfConsumers.length)} उपभोक्ता थप्नुहोस्`}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={importing || csvParsed.rows.length === 0}
                  onClick={handleImportCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 font-bold text-primary-ink disabled:opacity-50"
                >
                  <Upload className="h-4 w-4" />
                  {importing
                    ? 'आयात हुँदैछ...'
                    : `${toNepaliDigits(csvParsed.rows.length)} उपभोक्ता आयात गर्नुहोस्`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
