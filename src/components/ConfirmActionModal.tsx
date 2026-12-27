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
        className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
          <h3 id="confirm-modal-title" className="text-sm font-bold text-ink flex items-center gap-2">
            <AlertCircle className={`h-4 w-4 shrink-0 ${tone === 'positive' ? 'text-positive' : 'text-primary'}`} />
            {title}
          </h3>
          <button
            type="button"
            disabled={busy}
            aria-label="बन्द गर्नुहोस्"
            onClick={onCancel}
            className="rounded-lg p-1 text-ink-muted hover:bg-secondary hover:text-ink disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-caution/40 bg-caution/10 p-3 text-xs leading-relaxed text-ink">
            <p className="font-semibold">{instruction}</p>
            {warningNote && <p className="mt-1 text-[11px] text-ink-muted">{warningNote}</p>}
          </div>

          <dl className="rounded-xl border border-line bg-surface p-3.5 space-y-2 text-xs">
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
                <div key={row.label} className="flex items-start justify-between gap-3">
                  <dt className="text-ink-muted shrink-0">{row.label}:</dt>
                  <dd className={`text-right tabular-nums ${valueColor}`}>{row.value}</dd>
                </div>
              );
            })}

            {totalLabel && totalValue && (
              <div className="flex items-center justify-between gap-3 border-t border-line pt-2.5 text-sm font-bold">
                <dt className="text-ink">{totalLabel}:</dt>
                <dd className="tabular-nums text-primary">{totalValue}</dd>
              </div>
            )}
          </dl>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-secondary disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold shadow-xs transition disabled:opacity-45 whitespace-nowrap shrink-0 ${confirmBtnClass}`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {busy ? 'प्रक्रिया हुँदैछ...' : confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
