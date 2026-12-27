import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, X } from 'lucide-react';
import type { BillRecord, PaymentMethod } from '../types/water';
import {
  computeEffectiveBillTotals,
  findSettlingParentBill,
  formatBillingMonthLabel,
  formatNepaliDate,
  formatRupees,
  formatWardLabel,
  getTodayIsoDate,
} from '../utils/waterBilling';
import { useWater } from './WaterContext';

interface PaymentModalProps {
  bill: BillRecord;
  onClose: () => void;
  onPaid: (updated: BillRecord) => void;
}

const METHODS: PaymentMethod[] = ['नगद', 'बैंक', 'ई-सेवा', 'खल्ती', 'QR'];

export const PaymentModal: React.FC<PaymentModalProps> = ({ bill, onClose, onPaid }) => {
  const { bills, adjustments, consumers, isGmailConnected, gmailConnectedEmail, payBill, notify } = useWater();
  const [paymentDate, setPaymentDate] = useState<string>(getTodayIsoDate());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('नगद');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const consumerEmail = useMemo(
    () => consumers.find((c) => c.id === bill.consumerId)?.email || 'दर्ता छैन',
    [consumers, bill.consumerId],
  );
  const eff = useMemo(() => computeEffectiveBillTotals(bill, adjustments), [bill, adjustments]);
  const settledParent = useMemo(() => findSettlingParentBill(bill, bills), [bill, bills]);
  const isLockedPaid = bill.status === 'बुझाइएको' || bill.isVoided || Boolean(bill.settledByBillId) || Boolean(settledParent);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedPaid) {
      notify(
        'error',
        settledParent
          ? `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानबाट फरछ्यौट भइसकेको छ।`
          : 'यो बिल भुक्तानी गर्न मिल्दैन (Single Payment Lock)।',
      );
      return;
    }
    if (!paymentDate.trim()) {
      notify('error', 'भुक्तानी मिति अनिवार्य छ।');
      return;
    }

    if (!confirmStep) {
      setConfirmStep(true);
      return;
    }

    setSubmitting(true);
    try {
      const paidAt = new Date().toISOString();
      const updated = await payBill({
        bill,
        paymentDate: paymentDate.trim(),
        paidAt,
        paymentMethod,
      });
      onPaid(updated);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'भुक्तानी सेभ गर्न असफल भयो।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface-elevated shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
          <h3 id="payment-modal-title" className="text-sm font-bold text-ink">
            {confirmStep ? 'अन्तिम भुक्तानी कन्फर्मेसन' : 'बिल भुक्तानी दर्ता (Single Payment Lock)'}
          </h3>
          <button
            type="button"
            disabled={submitting}
            aria-label="बन्द गर्नुहोस्"
            onClick={onClose}
            className="rounded-lg p-1 text-ink-muted hover:bg-secondary disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {confirmStep && !isLockedPaid && (
            <div className="rounded-xl border border-caution/40 bg-caution/10 p-3 text-xs leading-relaxed text-ink">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-caution shrink-0" />
                कृपया भुक्तानी पक्का गर्नुअघि तलको विवरण अन्तिम पटक जाँच गर्नुहोस्।
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                {isGmailConnected
                  ? `एकपटक दर्ता भएपछि Single Payment Lock लाग्नेछ र ${gmailConnectedEmail} बाट रसिद PDF स्वतः इमेल हुनेछ।`
                  : 'एकपटक दर्ता भएपछि Single Payment Lock लाग्नेछ र सिधै परिवर्तन गर्न मिल्दैन।'}
              </p>
            </div>
          )}

          <div className="rounded-xl border border-line bg-surface p-3.5 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-ink-muted">उपभोक्ता:</span>
              <span className="font-bold text-ink">{bill.consumerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">बिल नं.:</span>
              <span className="font-mono font-semibold text-ink">{bill.billId}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-ink-muted shrink-0">इमेल प्रापक:</span>
              <span className="text-ink font-mono text-[11px] text-right truncate" title={consumerEmail}>
                {consumerEmail}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">वडा / महिना:</span>
              <span className="text-ink font-medium">
                {formatWardLabel(bill.ward)} • {formatBillingMonthLabel(bill.billingMonth)}
              </span>
            </div>
            {confirmStep && (
              <>
                <div className="flex justify-between">
                  <span className="text-ink-muted">भुक्तानी मिति:</span>
                  <span className="font-semibold text-ink">{formatNepaliDate(paymentDate)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">भुक्तानी माध्यम:</span>
                  <span className="font-bold text-primary">{paymentMethod}</span>
                </div>
              </>
            )}
            <div className="flex justify-between">
              <span className="text-ink-muted">चालु शुल्क:</span>
              <span className="tabular-nums text-ink">{formatRupees(eff.estimatedAmount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-ink-muted">अघिल्लो बक्यौता:</span>
              <span className="tabular-nums text-caution">{formatRupees(eff.arrears)}</span>
            </div>
            {eff.approvedCredit > 0 && (
              <div className="flex justify-between">
                <span className="text-ink-muted">स्वीकृत क्रेडिट नोट:</span>
                <span className="tabular-nums text-positive">−{formatRupees(eff.approvedCredit)}</span>
              </div>
            )}
            {eff.approvedDebit > 0 && (
              <div className="flex justify-between">
                <span className="text-ink-muted">स्वीकृत डेबिट समायोजन:</span>
                <span className="tabular-nums text-danger">+{formatRupees(eff.approvedDebit)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-line pt-2 text-sm font-bold">
              <span className="text-ink">भुक्तानी हुने रकम (settledAmount):</span>
              <span className="tabular-nums text-primary">{formatRupees(eff.effectivePayable)}</span>
            </div>
          </div>

          {isLockedPaid ? (
            <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 p-3 text-xs font-semibold text-positive">
              <Lock className="h-4 w-4 shrink-0" />
              {settledParent
                ? `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानबाट पहिले नै फरछ्यौट भइसकेको छ।`
                : 'यो बिल पहिले नै भुक्तानी/रद्द भइसकेको छ।'}
            </div>
          ) : !confirmStep ? (
            <>
              <div>
                <label htmlFor="payment-date-input" className="block text-xs font-semibold text-ink mb-1">
                  भुक्तानी मिति (अनिवार्य) *
                </label>
                <input
                  id="payment-date-input"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-ink mb-1.5">भुक्तानी माध्यम *</span>
                <div className="grid grid-cols-3 gap-2">
                  {METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                        paymentMethod === m
                          ? 'border-primary bg-primary text-primary-ink'
                          : 'border-line bg-surface text-ink-muted hover:text-ink'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            {confirmStep && !isLockedPaid ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmStep(false)}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:bg-secondary disabled:opacity-45"
              >
                सच्याउनुहोस् / पछाडि
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-medium text-ink"
              >
                रद्द गर्नुहोस्
              </button>
            )}
            {!isLockedPaid && (
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-positive px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting
                  ? 'दर्ता हुँदैछ...'
                  : confirmStep
                    ? 'हो, भुक्तानी पक्का गर्नुहोस्'
                    : `${formatRupees(eff.effectivePayable)} भुक्तानी दर्ता`}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
