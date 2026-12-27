import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export interface ConfirmSummaryRow {
  label: string;
  value: string;
  emphasis?: 'default' | 'primary' | 'caution' | 'positive' | 'danger' | 'mono';
}

interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  instruction: string;
  warningNote?: string;
  rows: ConfirmSummaryRow[];
  totalLabel?: string;
  totalValue?: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  tone?: 'primary' | 'positive';
  fullScreen?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  open,
  title,
  instruction,
  warningNote,
  rows,
  totalLabel,
  totalValue,
  confirmLabel,
  cancelLabel = 'फर्कनुहोस् / सच्याउनुहोस्',
  busy = false,
  tone = 'primary',
  fullScreen = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirmBtnClass =
    tone === 'positive'
      ? 'bg-positive text-white hover:opacity-90'
      : 'bg-primary text-primary-ink hover:opacity-90';

  if (fullScreen) {
    return (
      <div
        className="fixed inset-0 z-50 bg-canvas flex flex-col overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
      >
        {/* Full-Screen Top Header */}
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-4 sm:px-8 h-14 sm:h-16">
          <h3 id="confirm-modal-title" className="text-base sm:text-xl font-bold text-ink flex items-center gap-2.5">
            <AlertCircle className={`h-5 w-5 sm:h-6 sm:w-6 shrink-0 ${tone === 'positive' ? 'text-positive' : 'text-primary'}`} />
            {title}
          </h3>
          <button
            type="button"
            disabled={busy}
            aria-label="बन्द गर्नुहोस्"
            onClick={onCancel}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-secondary disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <X className="h-4 w-4 shrink-0" />
            बन्द गर्नुहोस्
          </button>
        </div>

        {/* Full-Width Spacious Body */}
        <div className="flex-1 w-full max-w-none px-4 sm:px-8 lg:px-12 py-5 sm:py-7 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="rounded-2xl border border-caution/45 bg-caution/10 p-4 sm:p-5 text-sm sm:text-base leading-relaxed text-ink">
              <p className="font-bold">{instruction}</p>
              {warningNote && <p className="mt-1.5 text-xs sm:text-sm text-ink-muted">{warningNote}</p>}
            </div>

            <dl className="rounded-2xl border border-line bg-surface-elevated p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-4 shadow-xs">
              {rows.map((row) => {
                const valueColor =
                  row.emphasis === 'primary'
                    ? 'text-primary font-extrabold'
                    : row.emphasis === 'caution'
                      ? 'text-caution font-bold'
                      : row.emphasis === 'positive'
                        ? 'text-positive font-bold'
                        : row.emphasis === 'danger'
                          ? 'text-danger font-bold'
                          : row.emphasis === 'mono'
                            ? 'font-mono font-bold text-ink'
                            : 'font-bold text-ink';
                return (
                  <div
                    key={row.label}
                    className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <dt className="text-sm sm:text-base font-semibold text-ink-muted shrink-0">{row.label}:</dt>
                    <dd className={`text-base sm:text-lg text-right tabular-nums break-words ${valueColor}`}>
                      {row.value}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {totalLabel && totalValue && (
              <div
                className={`rounded-2xl border-2 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3 ${
                  tone === 'positive'
                    ? 'border-positive bg-positive/10'
                    : 'border-primary bg-primary/5'
                }`}
              >
                <span className="text-lg sm:text-2xl font-extrabold text-ink">{totalLabel}:</span>
                <span
                  className={`text-3xl sm:text-4xl font-extrabold tabular-nums ${
                    tone === 'positive' ? 'text-positive' : 'text-primary'
                  }`}
                >
                  {totalValue}
                </span>
              </div>
            )}
          </div>

          {/* Sticky Bottom Full-Width Touch Action Bar */}
          <div className="sticky bottom-0 z-20 -mx-4 px-4 py-3 bg-surface-elevated/95 backdrop-blur border-t border-line sm:static sm:mx-0 sm:px-0 sm:py-0 sm:bg-transparent sm:border-t-0 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[56px] sm:min-w-[200px] rounded-xl border border-line bg-surface px-6 py-3 text-base font-bold text-ink hover:bg-secondary disabled:opacity-45 whitespace-nowrap"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`min-h-[58px] sm:min-w-[260px] inline-flex items-center justify-center gap-2 rounded-xl px-7 py-3.5 text-base sm:text-lg font-extrabold shadow-sm transition disabled:opacity-45 whitespace-nowrap ${confirmBtnClass}`}
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              {busy ? 'प्रक्रिया हुँदैछ...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-[96vw] lg:max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-line bg-surface-elevated shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 sm:px-7 py-4">
          <h3 id="confirm-modal-title" className="text-base sm:text-xl font-bold text-ink flex items-center gap-2.5">
            <AlertCircle className={`h-5 w-5 shrink-0 ${tone === 'positive' ? 'text-positive' : 'text-primary'}`} />
            {title}
          </h3>
          <button
            type="button"
            disabled={busy}
            aria-label="बन्द गर्नुहोस्"
            onClick={onCancel}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg p-1.5 text-ink-muted hover:bg-secondary hover:text-ink disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-7 space-y-5">
          <div className="rounded-xl border border-caution/40 bg-caution/10 p-4 text-sm sm:text-base leading-relaxed text-ink">
            <p className="font-bold">{instruction}</p>
            {warningNote && <p className="mt-1.5 text-xs sm:text-sm text-ink-muted">{warningNote}</p>}
          </div>

          <dl className="rounded-xl border border-line bg-surface p-4 sm:p-5 space-y-3 text-sm sm:text-base">
            {rows.map((row) => {
              const valueColor =
                row.emphasis === 'primary'
                  ? 'text-primary font-bold'
                  : row.emphasis === 'caution'
                    ? 'text-caution font-semibold'
                    : row.emphasis === 'positive'
                      ? 'text-positive font-semibold'
                      : row.emphasis === 'danger'
                        ? 'text-danger font-semibold'
                        : row.emphasis === 'mono'
                          ? 'font-mono font-semibold text-ink'
                          : 'font-semibold text-ink';
              return (
                <div key={row.label} className="flex items-start justify-between gap-4">
                  <dt className="text-ink-muted shrink-0 font-medium">{row.label}:</dt>
                  <dd className={`text-right tabular-nums break-words ${valueColor}`}>{row.value}</dd>
                </div>
              );
            })}

            {totalLabel && totalValue && (
              <div className="flex items-center justify-between gap-4 border-t border-line pt-3 text-base sm:text-xl font-extrabold">
                <dt className="text-ink">{totalLabel}:</dt>
                <dd className="tabular-nums text-primary">{totalValue}</dd>
              </div>
            )}
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-line">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="min-h-[48px] rounded-xl border border-line bg-surface px-5 py-2.5 text-sm sm:text-base font-bold text-ink hover:bg-secondary disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`min-h-[48px] inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm sm:text-base font-extrabold shadow-xs transition disabled:opacity-45 whitespace-nowrap shrink-0 ${confirmBtnClass}`}
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              {busy ? 'प्रक्रिया हुँदैछ...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
