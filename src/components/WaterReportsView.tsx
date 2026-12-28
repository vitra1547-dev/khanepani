import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  auditOrphanAndSeedBills,
  computeAgingReport,
  computeEffectiveBillTotals,
  computeReadingMonthStats,
  csvEscape,
  findSettlingParentBill,
  formatBillingMonthLabel,
  formatRupees,
  formatUnits,
  formatWardLabel,
  toNepaliDigits,
} from '../utils/waterBilling';
import { useWater } from './WaterContext';

function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const lines = [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const WaterReportsView: React.FC = () => {
  const {
    consumers,
    readings,
    rawBills,
    bills,
    adjustments,
    todayIsoDate,
    bsMonthOptions,
    activeMonth,
    droppedOrphanCount,
    isAdmin,
    reconcileLegacyFifo,
    notify,
  } = useWater();
  const [selectedConsumerId, setSelectedConsumerId] = useState<string>('');
  const [syncingFifo, setSyncingFifo] = useState(false);

  const monthStats = useMemo(
    () => computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth),
    [consumers, readings, bills, adjustments, activeMonth],
  );
  const ward10Stats = useMemo(
    () => computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth, '10'),
    [consumers, readings, bills, adjustments, activeMonth],
  );
  const ward11Stats = useMemo(
    () => computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth, '11'),
    [consumers, readings, bills, adjustments, activeMonth],
  );

  const agingRows = useMemo(
    () => computeAgingReport(bills, adjustments, todayIsoDate),
    [bills, adjustments, todayIsoDate],
  );

  const orphanSeedReport = useMemo(
    () => auditOrphanAndSeedBills(consumers, readings, rawBills),
    [consumers, readings, rawBills],
  );

  const legacyUnsettledFifoPairs = useMemo(
    () =>
      bills
        .filter((b) => !b.isVoided && b.status === 'बाँकी' && !b.settledByBillId)
        .map((b) => ({ bill: b, parent: findSettlingParentBill(b, bills) }))
        .filter((item) => item.parent !== null),
    [bills],
  );

  const handleSyncLegacyFifo = async () => {
    setSyncingFifo(true);
    try {
      await reconcileLegacyFifo();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'FIFO मिलान सिंक गर्न असफल भयो।');
    } finally {
      setSyncingFifo(false);
    }
  };

  const ledgerBills = useMemo(() => {
    if (!selectedConsumerId) return [];
    return bills
      .filter((b) => b.consumerId === selectedConsumerId)
      .sort((a, b) => a.billingMonth.localeCompare(b.billingMonth));
  }, [bills, selectedConsumerId]);

  const exportMonthlyBillsCsv = () => {
    const monthBills = bills.filter((b) => b.billingMonth === activeMonth);
    downloadCsv(
      `water_bills_${activeMonth}.csv`,
      [
        'बिल नं.',
        'उपभोक्ता',
        'वडा',
        'महिना',
        'खपत युनिट',
        'न्यूनतम शुल्क',
        'अतिरिक्त शुल्क',
        'चालु शुल्क',
        'अघिल्लो बाँकी',
        'क्रेडिट नोट',
        'डेबिट समायोजन',
        'कुल तिर्नुपर्ने (Effective)',
        'भुक्तानी रकम',
        'स्थिति',
        'भुक्तानी मिति',
      ],
      monthBills.map((b) => {
        const eff = computeEffectiveBillTotals(b, adjustments);
        return [
          b.billId,
          b.consumerName,
          b.ward,
          b.billingMonth,
          b.consumedUnits,
          b.minCharge,
          b.extraCharge,
          eff.estimatedAmount,
          eff.arrears,
          eff.approvedCredit,
          eff.approvedDebit,
          eff.effectivePayable,
          eff.paidAmount,
          b.status,
          b.paymentDate || '',
        ];
      }),
    );
  };

  const exportAgingCsv = () => {
    downloadCsv(
      `aging_report_${todayIsoDate}.csv`,
      ['उपभोक्ता ID', 'नाम', 'वडा', '०–३० दिन', '३१–६० दिन', '६१–९० दिन', '>९० दिन', 'जम्मा बाँकी'],
      agingRows.map((r) => [
        r.consumerId,
        r.consumerName,
        r.ward,
        r.current0to30,
        r.days31to60,
        r.days61to90,
        r.over90,
        r.totalDue,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-elevated p-4 sm:p-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-ink flex items-center gap-2.5">
            <FileSpreadsheet className="h-6 w-6 text-primary" />
            प्रतिवेदन, Aging र अडिट रिपोर्ट
          </h2>
          <p className="text-sm text-ink-muted mt-0.5">
            सक्रिय महिना: {formatBillingMonthLabel(activeMonth)} • सबै CSV मा स्वीकृत समायोजन सूत्र लागू छ।
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={exportMonthlyBillsCsv}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90"
          >
            <Download className="h-4 w-4" />
            मासिक बिल CSV
          </button>
          <button
            type="button"
            onClick={exportAgingCsv}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-bold text-ink hover:bg-secondary"
          >
            <Download className="h-4 w-4" />
            Aging CSV
          </button>
        </div>
      </div>

      {/* Legacy FIFO Sub-Ledger Reconciliation Banner */}
      {legacyUnsettledFifoPairs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-caution/40 bg-caution/10 p-4 sm:p-5 text-sm sm:text-base">
          <div>
            <p className="font-bold text-ink">
              {toNepaliDigits(legacyUnsettledFifoPairs.length)} वटा पुरानो बिल पछिल्लो भुक्तानी भएको बिलमा FIFO समेटिए पनि पुरानो स्थिति अझै 'बाँकी' देखिएको छ:
            </p>
            <p className="mt-1 font-mono text-xs sm:text-sm text-ink-muted">
              {legacyUnsettledFifoPairs.map((p) => `${p.bill.billId} → ${p.parent?.billId}`).join(', ')}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              disabled={syncingFifo}
              onClick={handleSyncLegacyFifo}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${syncingFifo ? 'animate-spin' : ''}`} />
              {syncingFifo ? 'सिंक हुँदैछ...' : 'FIFO स्थिति सिंक गर्नुहोस्'}
            </button>
          )}
        </div>
      )}

      {/* Orphan, Duplicate & Seed Bill Audit Report */}
      <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
          {orphanSeedReport.orphanBills.length > 0 ||
          orphanSeedReport.duplicateReadings.length > 0 ||
          orphanSeedReport.duplicateBills.length > 0 ? (
            <AlertTriangle className="h-5 w-5 text-danger" />
          ) : (
            <ShieldCheck className="h-5 w-5 text-positive" />
          )}
          अनाथ बिल (Orphan), डुप्लिकेट र नमुना डेटा (isSeed: true) अडिट रिपोर्ट
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 text-sm">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">Seed उपभोक्ता</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">{toNepaliDigits(orphanSeedReport.seedConsumersCount)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">Seed रिडिङ</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">{toNepaliDigits(orphanSeedReport.seedReadingsCount)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">Seed बिल</div>
            <div className="mt-1 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">{toNepaliDigits(orphanSeedReport.seedBillsCount)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">Orphan / बेमेल बिल</div>
            <div className={`mt-1 text-xl sm:text-2xl font-extrabold tabular-nums ${orphanSeedReport.orphanBills.length > 0 ? 'text-danger' : 'text-positive'}`}>
              {toNepaliDigits(orphanSeedReport.orphanBills.length)} ({toNepaliDigits(droppedOrphanCount)})
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">Unlinked रिडिङ</div>
            <div className={`mt-1 text-xl sm:text-2xl font-extrabold tabular-nums ${orphanSeedReport.unlinkedReadings.length > 0 ? 'text-caution' : 'text-positive'}`}>
              {toNepaliDigits(orphanSeedReport.unlinkedReadings.length)}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-ink-muted font-medium">डुप्लिकेट (रिडिङ / बिल)</div>
            <div
              className={`mt-1 text-xl sm:text-2xl font-extrabold tabular-nums ${
                orphanSeedReport.duplicateReadings.length + orphanSeedReport.duplicateBills.length > 0
                  ? 'text-danger'
                  : 'text-positive'
              }`}
            >
              {toNepaliDigits(orphanSeedReport.duplicateReadings.length)} / {toNepaliDigits(orphanSeedReport.duplicateBills.length)}
            </div>
          </div>
        </div>

        {/* Detailed Issue Tables */}
        {orphanSeedReport.mismatchedLinks.length > 0 && (
          <div className="rounded-xl border border-danger/30 bg-danger/5 p-4 overflow-x-auto">
            <div className="text-sm font-bold text-danger mb-2">अनाथ / १-टु-१ लिङ्क नमिलेका बिलहरू:</div>
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2.5 pr-4">बिल ID</th>
                  <th className="py-2.5 px-4">लिङ्क रिडिङ ID</th>
                  <th className="py-2.5 px-4">उपभोक्ता / महिना</th>
                  <th className="py-2.5 pl-4">समस्या विवरण</th>
                </tr>
              </thead>
              <tbody>
                {orphanSeedReport.mismatchedLinks.map((m) => (
                  <tr key={m.billId} className="border-b border-line/60 last:border-b-0">
                    <td className="py-2.5 pr-4 font-mono font-bold text-ink">{m.billId}</td>
                    <td className="py-2.5 px-4 font-mono text-ink-muted">{m.readingId}</td>
                    <td className="py-2.5 px-4">{m.consumerName} ({m.billingMonth})</td>
                    <td className="py-2.5 pl-4 text-danger">{m.reasons.join(' • ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {orphanSeedReport.unlinkedReadings.length > 0 && (
          <div className="rounded-xl border border-caution/30 bg-caution/5 p-4 overflow-x-auto">
            <div className="text-sm font-bold text-caution mb-2">बिलसँग मेल नखाएका रिडिङहरू (Unlinked Readings):</div>
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2.5 pr-4">रिडिङ ID</th>
                  <th className="py-2.5 px-4">अपेक्षित बिल नं.</th>
                  <th className="py-2.5 px-4">उपभोक्ता / महिना</th>
                  <th className="py-2.5 pl-4 text-right">खपत युनिट</th>
                </tr>
              </thead>
              <tbody>
                {orphanSeedReport.unlinkedReadings.map((r) => (
                  <tr key={r.readingId} className="border-b border-line/60 last:border-b-0">
                    <td className="py-2.5 pr-4 font-mono font-bold text-ink">{r.readingId}</td>
                    <td className="py-2.5 px-4 font-mono text-ink-muted">{r.linkedBillNo || '—'}</td>
                    <td className="py-2.5 px-4">{r.consumerName} ({r.billingMonth})</td>
                    <td className="py-2.5 pl-4 text-right tabular-nums">{formatUnits(r.consumedUnits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(orphanSeedReport.duplicateReadings.length > 0 || orphanSeedReport.duplicateBills.length > 0) && (
          <div className="rounded-xl border border-danger/30 bg-danger/5 p-4 space-y-2 text-sm">
            <div className="font-bold text-danger">एकै उपभोक्ता र महिनामा डुप्लिकेट रेकर्डहरू:</div>
            {orphanSeedReport.duplicateReadings.map((d) => (
              <div key={`dr-${d.key}`} className="font-mono text-xs sm:text-sm text-ink">
                रिडिङ डुप्लिकेट ({d.consumerName} • {d.billingMonth}): {d.ids.join(', ')}
              </div>
            ))}
            {orphanSeedReport.duplicateBills.map((d) => (
              <div key={`db-${d.key}`} className="font-mono text-xs sm:text-sm text-ink">
                बिल डुप्लिकेट ({d.consumerName} • {d.billingMonth}): {d.ids.join(', ')}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ward 10 & 11 Summary */}
      <div className="rounded-xl border border-line bg-surface-elevated p-5 overflow-x-auto">
        <h3 className="text-base sm:text-lg font-bold text-ink mb-3">
          मासिक र वडागत सारांश ({formatBillingMonthLabel(activeMonth)})
        </h3>
        <table className="w-full text-left text-sm sm:text-base border-collapse">
          <thead className="bg-surface border-b border-line text-ink-muted">
            <tr>
              <th className="py-3 px-4 font-semibold">क्षेत्र</th>
              <th className="py-3 px-4 font-semibold text-right">घरधुरी</th>
              <th className="py-3 px-4 font-semibold text-right">रिडिङ / बाँकी</th>
              <th className="py-3 px-4 font-semibold text-right">खपत युनिट</th>
              <th className="py-3 px-4 font-semibold text-right">चालु शुल्क</th>
              <th className="py-3 px-4 font-semibold text-right">अघिल्लो बाँकी</th>
              <th className="py-3 px-4 font-semibold text-right">उठेको रकम</th>
              <th className="py-3 px-4 font-semibold text-right">बाँकी रकम</th>
            </tr>
          </thead>
          <tbody>
            {[
              { label: 'वडा नं. १०', s: ward10Stats },
              { label: 'वडा नं. ११', s: ward11Stats },
              { label: 'जम्मा (१० र ११)', s: monthStats },
            ].map((row, idx) => (
              <tr key={row.label} className={`border-b border-line ${idx === 2 ? 'font-bold bg-surface/60' : ''}`}>
                <td className="py-3.5 px-4 text-ink font-semibold">{row.label}</td>
                <td className="py-3.5 px-4 text-right tabular-nums">{toNepaliDigits(row.s.totalHouseholds)}</td>
                <td className="py-3.5 px-4 text-right tabular-nums">
                  {toNepaliDigits(row.s.readOrBilledHouseholds)} / {toNepaliDigits(row.s.remainingHouseholds)}
                </td>
                <td className="py-3.5 px-4 text-right tabular-nums">{formatUnits(row.s.totalConsumedUnits)}</td>
                <td className="py-3.5 px-4 text-right tabular-nums">{formatRupees(row.s.currentMonthCharge)}</td>
                <td className="py-3.5 px-4 text-right tabular-nums text-caution">{formatRupees(row.s.previousArrearsAmount)}</td>
                <td className="py-3.5 px-4 text-right tabular-nums text-positive">{formatRupees(row.s.collectedAmount)}</td>
                <td className="py-3.5 px-4 text-right tabular-nums text-danger">{formatRupees(row.s.pendingAmount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Aging Report */}
      <div className="rounded-xl border border-line bg-surface-elevated p-5 overflow-x-auto">
        <h3 className="text-base sm:text-lg font-bold text-ink mb-3">बक्यौता Aging रिपोर्ट (०–३०, ३१–६०, ६१–९०, &gt;९० दिन)</h3>
        <table className="w-full text-left text-sm sm:text-base border-collapse">
          <thead className="bg-surface border-b border-line text-ink-muted">
            <tr>
              <th className="py-3 px-4 font-semibold">उपभोक्ता</th>
              <th className="py-3 px-4 font-semibold">वडा</th>
              <th className="py-3 px-4 font-semibold text-right">०–३० दिन</th>
              <th className="py-3 px-4 font-semibold text-right">३१–६० दिन</th>
              <th className="py-3 px-4 font-semibold text-right">६१–९० दिन</th>
              <th className="py-3 px-4 font-semibold text-right">&gt;९० दिन</th>
              <th className="py-3 px-4 font-semibold text-right">जम्मा बाँकी</th>
            </tr>
          </thead>
          <tbody>
            {agingRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-ink-muted">हाल कुनै बाँकी बक्यौता छैन।</td>
              </tr>
            ) : (
              agingRows.map((r) => (
                <tr key={r.consumerId} className="border-b border-line last:border-b-0">
                  <td className="py-3 px-4 font-semibold text-ink">{r.consumerName}</td>
                  <td className="py-3 px-4">{formatWardLabel(r.ward)}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{formatRupees(r.current0to30)}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{formatRupees(r.days31to60)}</td>
                  <td className="py-3 px-4 text-right tabular-nums">{formatRupees(r.days61to90)}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-danger font-bold">{formatRupees(r.over90)}</td>
                  <td className="py-3 px-4 text-right tabular-nums font-extrabold text-primary">{formatRupees(r.totalDue)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Consumer Ledger */}
      <div className="rounded-xl border border-line bg-surface-elevated p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base sm:text-lg font-bold text-ink">उपभोक्ता लेजर (Consumer Ledger)</h3>
          <select
            value={selectedConsumerId}
            onChange={(e) => setSelectedConsumerId(e.target.value)}
            className="min-h-[46px] rounded-xl border border-line bg-surface px-4 py-2 text-sm sm:text-base font-medium text-ink"
          >
            <option value="">-- उपभोक्ता छान्नुहोस् --</option>
            {consumers.filter((c) => !c.isVoided).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({formatWardLabel(c.ward)})
              </option>
            ))}
          </select>
        </div>

        {selectedConsumerId && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm sm:text-base border-collapse">
              <thead className="bg-surface border-b border-line text-ink-muted">
                <tr>
                  <th className="py-3 px-4 font-semibold">महिना</th>
                  <th className="py-3 px-4 font-semibold">बिल नं.</th>
                  <th className="py-3 px-4 font-semibold text-right">खपत</th>
                  <th className="py-3 px-4 font-semibold text-right">चालु शुल्क</th>
                  <th className="py-3 px-4 font-semibold text-right">तिर्नुपर्ने (Effective)</th>
                  <th className="py-3 px-4 font-semibold text-right">भुक्तानी</th>
                  <th className="py-3 px-4 font-semibold">स्थिति</th>
                </tr>
              </thead>
              <tbody>
                {ledgerBills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-ink-muted">यो उपभोक्ताको कुनै बिल छैन।</td>
                  </tr>
                ) : (
                  ledgerBills.map((b) => {
                    const eff = computeEffectiveBillTotals(b, adjustments);
                    const settledParent = findSettlingParentBill(b, bills);
                    return (
                      <tr key={b.billId} className="border-b border-line last:border-b-0">
                        <td className="py-3 px-4">{bsMonthOptions.find((m) => m.code === b.billingMonth)?.label || formatBillingMonthLabel(b.billingMonth)}</td>
                        <td className="py-3 px-4 font-mono text-ink-muted">{b.billId}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{formatUnits(b.consumedUnits)}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{formatRupees(eff.estimatedAmount)}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-bold">{formatRupees(eff.effectivePayable)}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-positive font-semibold">
                          {formatRupees(eff.paidAmount)}
                          {(b.settledByBillId || settledParent) && (
                            <div className="text-xs text-primary">
                              FIFO: {b.settledByBillId || settledParent?.billId}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-bold">
                          {settledParent && b.status === 'बाँकी' ? 'FIFO मिलान' : b.status}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
