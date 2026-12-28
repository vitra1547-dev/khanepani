import React, { useMemo } from 'react';
import { CalendarDays, Droplets, IndianRupee, Info, ShieldCheck } from 'lucide-react';
import type {
  BillAdjustmentRecord,
  BillRecord,
  MeterReadingRecord,
  MonthlyCap,
  Ward,
} from '../types/water';
import {
  computeDailySummaryWithCap,
  formatBillingMonthLabel,
  formatDualNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  toNepaliDigits,
} from '../utils/waterBilling';

interface DailyActivitySummaryPanelProps {
  date: string;
  readings: MeterReadingRecord[];
  bills: BillRecord[];
  adjustments: BillAdjustmentRecord[];
  monthlyCap: MonthlyCap;
  wardFilter?: Ward | 'all';
  title?: string;
  compact?: boolean;
}

/**
 * Reusable daily summary panel scoped strictly to `monthlyCap.billingMonth` (and `wardFilter`):
 * - Clearly separates current charge, prior arrears, total collectible, and current vs arrears collection.
 * - monthlyCap.collectedAmount is NEVER reduced by laterCollectedBills.
 */
export const DailyActivitySummaryPanel: React.FC<DailyActivitySummaryPanelProps> = ({
  date,
  readings,
  bills,
  adjustments,
  monthlyCap,
  wardFilter = 'all',
  title = 'दैनिक सारांश',
  compact = false,
}) => {
  const summary = useMemo(
    () => computeDailySummaryWithCap(date, readings, bills, adjustments, monthlyCap, wardFilter),
    [date, readings, bills, adjustments, monthlyCap, wardFilter],
  );

  return (
    <div className="rounded-xl border border-line bg-surface-elevated p-4 sm:p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="w-5 h-5 text-primary" />
          <h4 className="text-base sm:text-lg font-bold text-ink">{title}</h4>
          <span className="text-xs sm:text-sm text-ink-muted">
            ({formatDualNepaliDate(date)} • {formatBillingMonthLabel(monthlyCap.billingMonth)}
            {wardFilter !== 'all' ? ` • ${formatWardLabel(wardFilter)}` : ''})
          </span>
        </div>
        {summary.capApplied && (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-2.5 py-1 text-xs font-semibold text-primary">
            <ShieldCheck className="w-4 h-4" />
            मासिक सीमा (Guardrail) लागू
          </span>
        )}
      </div>

      <div className={`grid gap-3.5 ${compact ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
            <span>आजको रिडिङ ({formatBillingMonthLabel(monthlyCap.billingMonth)})</span>
            <Droplets className="w-4 h-4 text-accent shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {toNepaliDigits(summary.readingsCount)} घर
          </div>
          <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
            आज खपत: {formatUnits(summary.consumedUnits)} • मासिक: {formatUnits(monthlyCap.consumedUnits)}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
            <span>आज जारी बिल (कुल असुलनीय)</span>
            <IndianRupee className="w-4 h-4 text-primary shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {formatRupees(summary.dayCollectibleAmount)}
          </div>
          <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
            चालु: {formatRupees(summary.billedAmount)} • बक्यौता: {formatRupees(summary.dayArrearsAmount)}
          </div>
          <div className="mt-1 text-xs text-ink-muted tabular-nums">
            मासिक असुलनीय: {formatRupees(monthlyCap.collectibleAmount)} ({formatRupees(monthlyCap.billedAmount)} + {formatRupees(monthlyCap.arrearsAmount)})
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
            <span>चालु महिनाको बिल असुली (आज)</span>
            <ShieldCheck className="w-4 h-4 text-positive shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-positive tabular-nums">
            {formatRupees(summary.cappedCollectedAmount)}
          </div>
          <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
            चालु शुल्क: {formatRupees(summary.collectedCurrentMonthAmount)} • बक्यौता: {formatRupees(summary.collectedArrearsInMonthAmount)}
          </div>
          <div className="mt-1 text-xs text-ink-muted tabular-nums">
            मासिक उठेको: {formatRupees(monthlyCap.collectedAmount)} / {formatRupees(monthlyCap.collectibleAmount)}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-ink-muted">
            <span>अन्य महिनाको बिल असुली (आज)</span>
            <Info className="w-4 h-4 text-caution shrink-0" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold text-ink tabular-nums">
            {formatRupees(summary.laterCollectedAmount)}
          </div>
          <div className="mt-1 text-xs sm:text-sm text-ink-muted tabular-nums">
            कुल आज उठेको नगद: {formatRupees(summary.collectedTodayAmount)}
          </div>
        </div>
      </div>

      {summary.laterCollectedAmount > 0 && (
        <p className="mt-3 text-xs sm:text-sm text-ink-muted flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0 text-accent" />
          अन्य महिनाका बिल आज उठेको रकम ({formatRupees(summary.laterCollectedAmount)}) चालु महिनाको मासिक सीमाबाट घटाइएको छैन।
        </p>
      )}
    </div>
  );
};
