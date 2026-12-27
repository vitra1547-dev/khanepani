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
  formatNepaliDate,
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
    <div className="rounded-xl border border-line bg-surface-elevated p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarDays className="w-4 h-4 text-primary" />
          <h4 className="text-sm font-semibold text-ink">{title}</h4>
          <span className="text-xs text-ink-muted">
            ({formatNepaliDate(date)} • {formatBillingMonthLabel(monthlyCap.billingMonth)}
            {wardFilter !== 'all' ? ` • ${formatWardLabel(wardFilter)}` : ''})
          </span>
        </div>
        {summary.capApplied && (
          <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium text-primary">
            <ShieldCheck className="w-3.5 h-3.5" />
            मासिक सीमा (Guardrail) लागू
          </span>
        )}
      </div>

      <div className={`grid gap-3 ${compact ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'}`}>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>आजको रिडिङ ({formatBillingMonthLabel(monthlyCap.billingMonth)})</span>
            <Droplets className="w-3.5 h-3.5 text-accent" />
          </div>
          <div className="mt-1 text-lg font-bold text-ink tabular-nums">
            {toNepaliDigits(summary.readingsCount)} घर
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
            आज खपत: {formatUnits(summary.consumedUnits)} • मासिक: {formatUnits(monthlyCap.consumedUnits)}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>आज जारी बिल (कुल असुलनीय)</span>
            <IndianRupee className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="mt-1 text-lg font-bold text-ink tabular-nums">
            {formatRupees(summary.dayCollectibleAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
            चालु: {formatRupees(summary.billedAmount)} • बक्यौता: {formatRupees(summary.dayArrearsAmount)}
          </div>
          <div className="mt-0.5 text-[10px] text-ink-muted tabular-nums">
            मासिक असुलनीय: {formatRupees(monthlyCap.collectibleAmount)} ({formatRupees(monthlyCap.billedAmount)} + {formatRupees(monthlyCap.arrearsAmount)})
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>चालु महिनाको बिल असुली (आज)</span>
            <ShieldCheck className="w-3.5 h-3.5 text-positive" />
          </div>
          <div className="mt-1 text-lg font-bold text-positive tabular-nums">
            {formatRupees(summary.cappedCollectedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
            चालु शुल्क: {formatRupees(summary.collectedCurrentMonthAmount)} • बक्यौता: {formatRupees(summary.collectedArrearsInMonthAmount)}
          </div>
          <div className="mt-0.5 text-[10px] text-ink-muted tabular-nums">
            मासिक उठेको: {formatRupees(monthlyCap.collectedAmount)} / {formatRupees(monthlyCap.collectibleAmount)}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>अन्य महिनाको बिल असुली (आज)</span>
            <Info className="w-3.5 h-3.5 text-caution" />
          </div>
          <div className="mt-1 text-lg font-bold text-ink tabular-nums">
            {formatRupees(summary.laterCollectedAmount)}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
            कुल आज उठेको नगद: {formatRupees(summary.collectedTodayAmount)}
          </div>
        </div>
      </div>

      {summary.laterCollectedAmount > 0 && (
        <p className="mt-2.5 text-[11px] text-ink-muted flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 text-accent" />
          अन्य महिनाका बिल आज उठेको रकम ({formatRupees(summary.laterCollectedAmount)}) चालु महिनाको मासिक सीमाबाट घटाइएको छैन।
        </p>
      )}
    </div>
  );
};
