import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Droplets,
  Gauge,
  ReceiptText,
  TrendingUp,
  Upload,
  Users,
  WifiOff,
} from 'lucide-react';
import { SK_PDF_CONSUMERS } from '../data/skConsumersImport';
import type { MonthlyCap, Ward } from '../types/water';
import { useAutoNepalDate } from '../utils/useAutoDate';
import {
  computeEffectiveBillTotals,
  computeReadingMonthStats,
  formatBillingMonthLabel,
  formatDualNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  toNepaliDigits,
} from '../utils/waterBilling';
import { DailyActivitySummaryPanel } from './DailyActivitySummaryPanel';
import { useWater } from './WaterContext';

interface WaterDashboardViewProps {
  onNavigate: (tab: string) => void;
}

const CHART_COLORS = {
  collected: '#15803d',
  pending: '#b45309',
  ward10: '#0f4c75',
  ward11: '#1b7f8e',
  remaining: '#94a3b8',
};

export const WaterDashboardView: React.FC<WaterDashboardViewProps> = ({ onNavigate }) => {
  const {
    consumers,
    readings,
    bills,
    adjustments,
    todayIsoDate,
    bsMonthOptions,
    activeMonth,
    isActiveMonthManual,
    setActiveMonth,
    resetActiveMonthToAuto,
    isOffline,
    isDatabaseEmpty,
    isAdmin,
    isStaff,
    importConsumers,
    loadSeedSamplesExplicit,
    notify,
  } = useWater();

  const {
    date: selectedDate,
    isManual: isSelectedDateManual,
    setDate: setSelectedDate,
    resetToToday: resetSelectedDateToToday,
  } = useAutoNepalDate(todayIsoDate);
  const [wardMetricTab, setWardMetricTab] = useState<'reading' | 'amount' | 'units'>('reading');
  const [seedingBusy, setSeedingBusy] = useState(false);
  const [pdfImportBusy, setPdfImportBusy] = useState(false);

  const pendingPdfConsumers = useMemo(() => {
    const existingCodes = new Set(consumers.map((c) => c.consumerCode.trim().toUpperCase()));
    const existingMeters = new Set(consumers.map((c) => c.meterNumber.trim().toUpperCase()));
    return SK_PDF_CONSUMERS.filter(
      (row) =>
        !existingCodes.has(row.consumerCode.toUpperCase()) &&
        !existingMeters.has(row.meterNumber.toUpperCase()),
    );
  }, [consumers]);

  const monthStats = useMemo(
    () => computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth),
    [consumers, readings, bills, adjustments, activeMonth],
  );

  // monthlyCap.collectedAmount strictly comes from activeMonth bills — NEVER reduced by laterCollectedBills
  const monthlyCap: MonthlyCap = useMemo(
    () => ({
      billingMonth: activeMonth,
      consumedUnits: monthStats.totalConsumedUnits,
      billedAmount: monthStats.currentMonthCharge,
      arrearsAmount: monthStats.previousArrearsAmount,
      collectibleAmount: monthStats.totalCollectibleAmount,
      collectedAmount: monthStats.collectedAmount,
      currentMonthCollected: monthStats.currentMonthCollected,
    }),
    [activeMonth, monthStats],
  );

  // Monthly collected vs pending series for Recharts Bar Chart
  const monthlySeries = useMemo(() => {
    const activeMonthSet = new Set(bills.map((b) => b.billingMonth));
    const orderedMonths = bsMonthOptions.filter(
      (m) => activeMonthSet.has(m.code) || m.code === activeMonth,
    );
    const list = orderedMonths.length > 0 ? orderedMonths : bsMonthOptions.slice(0, 6);

    return list.map((m) => {
      const mBills = bills.filter((b) => !b.isVoided && b.status !== 'रद्द' && b.billingMonth === m.code);
      let collected = 0;
      let pending = 0;
      for (const b of mBills) {
        const eff = computeEffectiveBillTotals(b, adjustments);
        collected += eff.paidAmount;
        pending += eff.remainingDue;
      }
      return {
        monthCode: m.code,
        month: m.shortLabel,
        उठेको: Math.round(collected * 100) / 100,
        बाँकी: Math.round(pending * 100) / 100,
      };
    });
  }, [bills, adjustments, activeMonth, bsMonthOptions]);

  // Pie Chart data (active month collected vs pending)
  const pieData = useMemo(
    () => [
      { name: 'उठेको महसुल', value: monthStats.collectedAmount, color: CHART_COLORS.collected },
      { name: 'बाँकी बक्यौता', value: monthStats.pendingAmount, color: CHART_COLORS.pending },
    ],
    [monthStats],
  );

  // Ward 10 & 11 month-by-month matching structure (readings, amount, units)
  const wardMonthlyAnalysis = useMemo(() => {
    const wards: Ward[] = ['10', '11'];
    const rows = bsMonthOptions.filter(
      (m) => bills.some((b) => b.billingMonth === m.code) || readings.some((r) => r.billingMonth === m.code) || m.code === activeMonth,
    );
    const targetMonths = rows.length > 0 ? rows : bsMonthOptions.slice(0, 1);

    return targetMonths.map((m) => {
      const w10 = computeReadingMonthStats(consumers, readings, bills, adjustments, m.code, '10');
      const w11 = computeReadingMonthStats(consumers, readings, bills, adjustments, m.code, '11');
      return {
        monthCode: m.code,
        month: m.shortLabel,
        w10Done: w10.readOrBilledHouseholds,
        w10Pending: w10.remainingHouseholds,
        w11Done: w11.readOrBilledHouseholds,
        w11Pending: w11.remainingHouseholds,
        w10Amount: w10.currentMonthCharge,
        w11Amount: w11.currentMonthCharge,
        w10Units: w10.totalConsumedUnits,
        w11Units: w11.totalConsumedUnits,
        wards: wards.map((w) => (w === '10' ? w10 : w11)),
      };
    });
  }, [consumers, readings, bills, adjustments, activeMonth, bsMonthOptions]);

  // Day-specific details scoped to activeMonth (excluding FIFO auto-settled prior rows from payment list)
  const dayReadings = useMemo(
    () => readings.filter((r) => !r.isVoided && r.billingMonth === activeMonth && r.readingDate === selectedDate),
    [readings, activeMonth, selectedDate],
  );
  const dayPaidBills = useMemo(
    () =>
      bills.filter(
        (b) =>
          !b.isVoided &&
          b.billingMonth === activeMonth &&
          b.status === 'बुझाइएको' &&
          !b.settledByBillId &&
          b.paymentDate === selectedDate,
      ),
    [bills, activeMonth, selectedDate],
  );

  const handleLoadSeed = async () => {
    setSeedingBusy(true);
    try {
      await loadSeedSamplesExplicit();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'नमुना डेटा थप्न असफल भयो।');
    } finally {
      setSeedingBusy(false);
    }
  };

  const handleImportPdfDirect = async () => {
    if (pendingPdfConsumers.length === 0) return;
    setPdfImportBusy(true);
    try {
      await importConsumers({
        rows: pendingPdfConsumers,
        connectionDate: todayIsoDate,
      });
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'PDF उपभोक्ता थप्न असफल भयो।');
    } finally {
      setPdfImportBusy(false);
    }
  };

  if (isDatabaseEmpty) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-line bg-surface-elevated p-6 sm:p-10 text-center w-full max-w-none">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-secondary text-primary">
            {isOffline ? <WifiOff className="h-7 w-7" /> : <Droplets className="h-7 w-7" />}
          </div>
          <h2 className="text-2xl font-bold text-ink">
            {isOffline ? 'अहिले प्रणाली अफलाइन छ' : 'क्लाउड डाटाबेस खाली छ'}
          </h2>
          <p className="mt-2 text-base text-ink-muted leading-relaxed">
            {isOffline
              ? 'नयाँ उपकरणमा क्लाउड सर्भरसँग जडान नभएकोले स्वचालित नक्कली डेटा लोड गरिएको छैन। इन्टरनेट जडान जाँच गरेर पुनः प्रयास गर्नुहोस्।'
              : 'उत्पादन सुरक्षाका लागि खाली Firestore डाटाबेसमा स्वचालित रूपमा नक्कली डेटा राखिँदैन। संलग्न PDF सूची वा नयाँ उपभोक्ता दर्ताबाट सुरु गर्नुहोस्।'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {isStaff && !isOffline && pendingPdfConsumers.length > 0 && (
              <button
                type="button"
                disabled={pdfImportBusy}
                onClick={handleImportPdfDirect}
                className="min-h-[48px] inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm sm:text-base font-bold text-primary-ink hover:opacity-90 transition disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {pdfImportBusy
                  ? '१०० उपभोक्ता थपिँदैछ...'
                  : `संलग्न PDF बाट ${toNepaliDigits(pendingPdfConsumers.length)} उपभोक्ता थप्नुहोस्`}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 text-sm sm:text-base font-semibold text-ink hover:bg-secondary transition"
            >
              उपभोक्ता दर्ता गर्नुहोस्
            </button>
            {isAdmin && !isOffline && (
              <button
                type="button"
                disabled={seedingBusy}
                onClick={handleLoadSeed}
                className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 text-sm sm:text-base font-medium text-ink hover:bg-secondary transition disabled:opacity-50"
              >
                {seedingBusy ? 'लोड हुँदैछ...' : 'नमुना डेटा (isSeed: true) राख्नुहोस्'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const ward10Stats = computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth, '10');
  const ward11Stats = computeReadingMonthStats(consumers, readings, bills, adjustments, activeMonth, '11');

  return (
    <div className="space-y-6">
      {/* Header & Month List Filter (List of BS Months, NOT Day Numbers) */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-xl border border-line bg-surface-elevated p-4 sm:p-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-ink">ड्यासबोर्ड सारांश</h2>
          <p className="text-sm text-ink-muted mt-0.5">
            अर्जुनधारा न.पा-१० र ११ • आज: <strong className="text-ink">{formatDualNepaliDate(todayIsoDate)}</strong> • सक्रिय महिना:{' '}
            <strong className="text-ink">{formatBillingMonthLabel(activeMonth)}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <CalendarDays className="h-5 w-5 text-primary" />
            <label htmlFor="dashboard-month-select" className="text-sm font-semibold text-ink-muted">
              महिना छान्नुहोस्:
            </label>
            <select
              id="dashboard-month-select"
              value={activeMonth}
              onChange={(e) => setActiveMonth(e.target.value)}
              className="min-h-[44px] rounded-xl border border-line bg-surface px-3.5 py-2 text-sm sm:text-base font-bold text-ink focus:border-primary focus:outline-none"
            >
              {bsMonthOptions.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.label}
                </option>
              ))}
            </select>
            {isActiveMonthManual && (
              <button
                type="button"
                onClick={resetActiveMonthToAuto}
                className="min-h-[44px] rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs sm:text-sm font-bold text-primary hover:bg-primary/15 transition"
              >
                हालको महिना
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Month Strip (List of Months — quick jump, zero day numbers) */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {bsMonthOptions.map((m) => {
          const active = m.code === activeMonth;
          return (
            <button
              key={m.code}
              type="button"
              onClick={() => setActiveMonth(m.code)}
              className={`min-h-[42px] shrink-0 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                active
                  ? 'border-primary bg-primary text-primary-ink'
                  : 'border-line bg-surface-elevated text-ink-muted hover:text-ink hover:bg-secondary'
              }`}
            >
              {m.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Pending PDF Consumer Sync Banner directly on Dashboard */}
      {isStaff && !isOffline && pendingPdfConsumers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/35 bg-secondary px-5 py-4 text-sm sm:text-base">
          <div>
            <p className="font-bold text-primary">
              संलग्न PDF सूची (SK-0001 – SK-0100): {toNepaliDigits(pendingPdfConsumers.length)} नयाँ उपभोक्ता ड्यासबोर्डमा थप्न बाँकी छन्
            </p>
            <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
              थप्नासाथ कुल घरधुरी, वडा १०/११ को संख्या र आगामी मिटर रिडिङको अघिल्लो युनिट स्वतः अद्यावधिक हुनेछ।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="min-h-[44px] rounded-xl border border-line bg-surface-elevated px-4 py-2 text-sm font-semibold text-ink hover:bg-surface transition"
            >
              सूची हेर्नुहोस्
            </button>
            <button
              type="button"
              disabled={pdfImportBusy}
              onClick={handleImportPdfDirect}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 transition disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {pdfImportBusy
                ? 'थपिँदैछ...'
                : `बाँकी ${toNepaliDigits(pendingPdfConsumers.length)} उपभोक्ता थप्नुहोस्`}
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-line bg-surface-elevated p-5">
          <div className="flex items-center justify-between text-sm font-semibold text-ink-muted">
            <span>कुल घरधुरी (वडा १० र ११)</span>
            <Users className="h-5 w-5 text-primary" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-ink tabular-nums">
            {toNepaliDigits(monthStats.totalHouseholds)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm text-ink-muted">
            वडा १०: {toNepaliDigits(ward10Stats.totalHouseholds)} • वडा ११: {toNepaliDigits(ward11Stats.totalHouseholds)}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5">
          <div className="flex items-center justify-between text-sm font-semibold text-ink-muted">
            <span>रिडिङ अवस्था ({formatBillingMonthLabel(activeMonth)})</span>
            <Gauge className="h-5 w-5 text-accent" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-ink tabular-nums">
            {toNepaliDigits(monthStats.readOrBilledHouseholds)} / {toNepaliDigits(monthStats.totalHouseholds)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm text-caution font-medium">
            बाँकी: {toNepaliDigits(monthStats.remainingHouseholds)} घर • खपत: {formatUnits(monthStats.totalConsumedUnits)}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5">
          <div className="flex items-center justify-between text-sm font-semibold text-ink-muted">
            <span>उठेको महसुल</span>
            <CheckCircle2 className="h-5 w-5 text-positive" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-positive tabular-nums">
            {formatRupees(monthStats.collectedAmount)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm text-ink-muted tabular-nums">
            कुल असुलनीय: {formatRupees(monthStats.totalCollectibleAmount)} (चालु {formatRupees(monthStats.currentMonthCharge)} + बक्यौता {formatRupees(monthStats.previousArrearsAmount)})
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5">
          <div className="flex items-center justify-between text-sm font-semibold text-ink-muted">
            <span>बाँकी बक्यौता</span>
            <AlertCircle className="h-5 w-5 text-caution" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-caution tabular-nums">
            {formatRupees(monthStats.pendingAmount)}
          </div>
          <div className="mt-1.5 text-xs sm:text-sm text-ink-muted">
            अघिल्लो बाँकी: {formatRupees(monthStats.previousArrearsAmount)} ({formatUnits(monthStats.previousArrearsUnits)})
          </div>
        </div>
      </div>

      {/* Recharts Bar Chart + Pie Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="xl:col-span-2 rounded-xl border border-line bg-surface-elevated p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-ink flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-primary" />
                महिना अनुसार उठेको महसुल र बाँकी बक्यौता
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted mt-0.5">स्वीकृत क्रेडिट/डेबिट समायोजन सहितको यथार्थ रकम (रु.)</p>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlySeries} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
                <XAxis dataKey="month" tick={{ fill: 'var(--ink-muted)', fontSize: 12 }} />
                <YAxis tick={{ fill: 'var(--ink-muted)', fontSize: 12 }} />
                <Tooltip
                  formatter={(value) => formatRupees(Number(value))}
                  contentStyle={{
                    backgroundColor: 'var(--surface-elevated)',
                    borderColor: 'var(--line)',
                    borderRadius: '0.5rem',
                    color: 'var(--ink)',
                  }}
                />
                <Legend />
                <Bar dataKey="उठेको" fill={CHART_COLORS.collected} radius={[4, 4, 0, 0]} />
                <Bar dataKey="बाँकी" fill={CHART_COLORS.pending} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface-elevated p-5">
          <h3 className="text-base sm:text-lg font-bold text-ink mb-1">असुली अनुपात ({formatBillingMonthLabel(activeMonth)})</h3>
          <p className="text-xs sm:text-sm text-ink-muted mb-3">उठेको vs तिर्न बाँकी महसुल</p>
          <div className="h-60 w-full">
            {monthStats.collectedAmount + monthStats.pendingAmount > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={3}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value) => formatRupees(Number(value))}
                    contentStyle={{
                      backgroundColor: 'var(--surface-elevated)',
                      borderColor: 'var(--line)',
                      borderRadius: '0.5rem',
                      color: 'var(--ink)',
                    }}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center text-sm sm:text-base text-ink-muted">
                यो महिनामा बिल विवरण छैन।
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Ward 10 & 11 Analysis (Matching monthly structure: readings / amount / units) */}
      <div className="rounded-xl border border-line bg-surface-elevated p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-ink">वडा अनुसार विश्लेषण (वडा १० र ११ मात्र)</h3>
            <p className="text-xs sm:text-sm text-ink-muted">महिना अनुसारको समान संरचनामा रिडिङ अवस्था, रकम र खपत युनिट</p>
          </div>
          <div className="inline-flex flex-wrap rounded-xl border border-line bg-surface p-1 gap-1">
            <button
              type="button"
              onClick={() => setWardMetricTab('reading')}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                wardMetricTab === 'reading' ? 'bg-primary text-primary-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              १) रिडिङ / बाँकी
            </button>
            <button
              type="button"
              onClick={() => setWardMetricTab('amount')}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                wardMetricTab === 'amount' ? 'bg-primary text-primary-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              २) रकम (रु.)
            </button>
            <button
              type="button"
              onClick={() => setWardMetricTab('units')}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${
                wardMetricTab === 'units' ? 'bg-primary text-primary-ink' : 'text-ink-muted hover:text-ink'
              }`}
            >
              ३) खपत युनिट
            </button>
          </div>
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={wardMonthlyAnalysis} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
              <XAxis dataKey="month" tick={{ fill: 'var(--ink-muted)', fontSize: 12 }} />
              <YAxis tick={{ fill: 'var(--ink-muted)', fontSize: 12 }} />
              <Tooltip
                formatter={(value) =>
                  wardMetricTab === 'amount'
                    ? formatRupees(Number(value))
                    : wardMetricTab === 'units'
                    ? formatUnits(Number(value))
                    : `${toNepaliDigits(Number(value))} घर`
                }
                contentStyle={{
                  backgroundColor: 'var(--surface-elevated)',
                  borderColor: 'var(--line)',
                  borderRadius: '0.5rem',
                  color: 'var(--ink)',
                }}
              />
              <Legend />
              {wardMetricTab === 'reading' && (
                <>
                  <Bar dataKey="w10Done" name="वडा १० रिडिङ भएको" stackId="w10" fill={CHART_COLORS.ward10} />
                  <Bar dataKey="w10Pending" name="वडा १० बाँकी" stackId="w10" fill={CHART_COLORS.remaining} />
                  <Bar dataKey="w11Done" name="वडा ११ रिडिङ भएको" stackId="w11" fill={CHART_COLORS.ward11} />
                  <Bar dataKey="w11Pending" name="वडा ११ बाँकी" stackId="w11" fill="#cbd5e1" />
                </>
              )}
              {wardMetricTab === 'amount' && (
                <>
                  <Bar dataKey="w10Amount" name="वडा १० रकम (रु.)" fill={CHART_COLORS.ward10} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="w11Amount" name="वडा ११ रकम (रु.)" fill={CHART_COLORS.ward11} radius={[4, 4, 0, 0]} />
                </>
              )}
              {wardMetricTab === 'units' && (
                <>
                  <Bar dataKey="w10Units" name="वडा १० खपत युनिट" fill={CHART_COLORS.ward10} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="w11Units" name="वडा ११ खपत युनिट" fill={CHART_COLORS.ward11} radius={[4, 4, 0, 0]} />
                </>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Compact matching summary table for Ward 10 & 11 */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm sm:text-base border-collapse">
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th className="py-3 pr-4 font-semibold">वडा</th>
                <th className="py-3 px-4 font-semibold">रिडिङ भएको / बाँकी</th>
                <th className="py-3 px-4 font-semibold">रकम (रु.)</th>
                <th className="py-3 pl-4 font-semibold">खपत युनिट</th>
              </tr>
            </thead>
            <tbody>
              {[ward10Stats, ward11Stats].map((st, idx) => (
                <tr key={idx} className="border-b border-line last:border-b-0">
                  <td className="py-3.5 pr-4 font-bold text-ink">{formatWardLabel(idx === 0 ? '10' : '11')}</td>
                  <td className="py-3.5 px-4 tabular-nums">
                    {toNepaliDigits(st.readOrBilledHouseholds)} / {toNepaliDigits(st.remainingHouseholds)} बाँकी
                  </td>
                  <td className="py-3.5 px-4 tabular-nums font-semibold">{formatRupees(st.currentMonthCharge)}</td>
                  <td className="py-3.5 pl-4 tabular-nums">{formatUnits(st.totalConsumedUnits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* DailyDetailsSection ("दैनिक विवरण हेर्नुहोस्") */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg sm:text-xl font-bold text-ink">दैनिक विवरण हेर्नुहोस्</h3>
            <p className="text-xs sm:text-sm text-ink-muted">चयन गरिएको दिनका सम्पूर्ण मिटर रिडिङ र बिल भुक्तानीको सारांश</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="daily-date-filter" className="text-sm font-semibold text-ink-muted">
              दिन छान्नुहोस्:
            </label>
            <input
              id="daily-date-filter"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="min-h-[44px] rounded-xl border border-line bg-surface-elevated px-3.5 py-2 text-sm sm:text-base font-semibold text-ink focus:border-primary focus:outline-none"
            />
            {isSelectedDateManual && (
              <button
                type="button"
                onClick={resetSelectedDateToToday}
                className="min-h-[44px] rounded-xl border border-primary/40 bg-primary/10 px-3 py-2 text-xs sm:text-sm font-bold text-primary hover:bg-primary/15 transition"
              >
                आज
              </button>
            )}
          </div>
        </div>

        <DailyActivitySummaryPanel
          title="दैनिक विवरण र भुक्तानी सारांश (Guardrail सहित)"
          date={selectedDate}
          readings={readings}
          bills={bills}
          adjustments={adjustments}
          monthlyCap={monthlyCap}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-line bg-surface-elevated p-5">
            <h4 className="text-base font-bold text-ink mb-3 flex items-center gap-2">
              <Gauge className="h-5 w-5 text-accent" />
              {formatDualNepaliDate(selectedDate)} का मिटर रिडिङ — {formatBillingMonthLabel(activeMonth)} ({toNepaliDigits(dayReadings.length)})
            </h4>
            {dayReadings.length === 0 ? (
              <p className="text-sm text-ink-muted py-5 text-center">यो दिनमा सक्रिय महिनाको कुनै मिटर रिडिङ दर्ता छैन।</p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {dayReadings.map((r) => (
                  <div key={r.readingId} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                    <div>
                      <div className="font-bold text-ink flex items-center gap-1.5">
                        {r.consumerName}
                        {r.isSeed && (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-xs text-primary">नमुना</span>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm text-ink-muted">
                        {formatWardLabel(r.ward)} • {formatBillingMonthLabel(r.billingMonth)}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-bold text-ink">{formatUnits(r.consumedUnits)}</div>
                      <div className="text-xs sm:text-sm text-ink-muted">
                        {toNepaliDigits(r.previousReading)} → {toNepaliDigits(r.currentReading)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface-elevated p-5">
            <h4 className="text-base font-bold text-ink mb-3 flex items-center gap-2">
              <ReceiptText className="h-5 w-5 text-positive" />
              {formatDualNepaliDate(selectedDate)} का बिल भुक्तानी — {formatBillingMonthLabel(activeMonth)} ({toNepaliDigits(dayPaidBills.length)})
            </h4>
            {dayPaidBills.length === 0 ? (
              <p className="text-sm text-ink-muted py-5 text-center">यो दिनमा सक्रिय महिनाको कुनै बिल भुक्तानी भएको छैन।</p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {dayPaidBills.map((b) => (
                  <div key={b.billId} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm">
                    <div>
                      <div className="font-bold text-ink flex items-center gap-1.5">
                        {b.consumerName}
                        {b.isSeed && (
                          <span className="rounded bg-secondary px-1.5 py-0.5 text-xs text-primary">नमुना</span>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm text-ink-muted">
                        {b.receiptNo || b.billId} • {b.paymentMethod || 'नगद'}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-extrabold text-positive">{formatRupees(b.paidAmount)}</div>
                      <div className="text-xs sm:text-sm text-ink-muted">{formatBillingMonthLabel(b.billingMonth)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
