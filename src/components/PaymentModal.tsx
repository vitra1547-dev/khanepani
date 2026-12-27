import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, RefreshCw, ShieldAlert, X } from 'lucide-react';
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
  const {
    bills,
    adjustments,
    consumers,
    isGmailConnected,
    gmailConnectedEmail,
    gmailRememberedEmail,
    connectGmail,
    payBill,
    notify,
  } = useWater();
  const [paymentDate, setPaymentDate] = useState<string>(getTodayIsoDate());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('नगद');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [gmailConnectBusy, setGmailConnectBusy] = useState(false);

  const handleActivateGmail = async () => {
    setGmailConnectBusy(true);
    try {
      await connectGmail();
    } finally {
      setGmailConnectBusy(false);
    }
  };

  const consumerEmail = useMemo(
    () => consumers.find((c) => c.id === bill.consumerId)?.email || 'दर्ता छैन',
    [consumers, bill.consumerId],
  );
  const eff = useMemo(() => computeEffectiveBillTotals(bill, adjustments), [bill, adjustments]);
  const settledParent = useMemo(() => findSettlingParentBill(bill, bills), [bill, bills]);
  const isLockedPaid = bill.status === 'बुझाइएको' || bill.isVoided || Boolean(bill.settledByBillId) || Boolean(settledParent);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isGmailConnected) {
      notify(
        'error',
        'बिल भुक्तानी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले Gmail सक्रिय गर्नुहोस्।',
      );
      return;
    }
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
      className="fixed inset-0 z-50 bg-canvas flex flex-col overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-modal-title"
    >
      {/* Full-Screen Top Bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-4 sm:px-8 h-14 sm:h-16">
        <h3 id="payment-modal-title" className="text-base sm:text-xl font-bold text-ink truncate">
          {confirmStep ? 'अन्तिम भुक्तानी कन्फर्मेसन' : 'बिल भुक्तानी दर्ता (Single Payment Lock)'}
        </h3>
        <button
          type="button"
          disabled={submitting}
          aria-label="बन्द गर्नुहोस्"
          onClick={onClose}
          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-secondary disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <X className="h-4 w-4 shrink-0" />
          बन्द गर्नुहोस्
        </button>
      </div>

      {/* Full-Width Spacious Form */}
      <form
        onSubmit={handleSubmit}
        className="flex-1 w-full max-w-none px-4 sm:px-8 lg:px-12 py-5 sm:py-7 flex flex-col justify-between gap-6"
      >
        <div className="space-y-5">
          {!isLockedPaid && !isGmailConnected && (
            <div
              role="alert"
              className="rounded-2xl border-2 border-danger/45 bg-danger/10 p-4 sm:p-5 text-sm sm:text-base space-y-3"
            >
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-5 w-5 text-danger shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-danger">
                    स्वचालित Gmail सेवा सक्रिय नभईकन भुक्तानी दर्ता गर्न मिल्दैन।
                  </p>
                  <p className="mt-1 text-xs sm:text-sm text-ink">
                    {gmailRememberedEmail
                      ? `समितिको खाता (${gmailRememberedEmail}) १-क्लिकमा सक्रिय गरी रसिद इमेल सुनिश्चित गर्नुहोस्।`
                      : 'अगाडि बढ्न पहिले समितिको Gmail खाता जडान गर्नुहोस्।'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={gmailConnectBusy}
                onClick={handleActivateGmail}
                className="min-h-[46px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-ink hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${gmailConnectBusy ? 'animate-spin' : ''}`} />
                {gmailConnectBusy
                  ? 'सक्रिय हुँदै...'
                  : gmailRememberedEmail
                    ? '१-क्लिक Gmail सक्रिय गर्नुहोस्'
                    : 'Gmail जडान गर्नुहोस्'}
              </button>
            </div>
          )}

          {confirmStep && !isLockedPaid && (
            <div className="rounded-2xl border border-caution/40 bg-caution/10 p-4 sm:p-5 text-sm sm:text-base leading-relaxed text-ink">
              <p className="font-bold flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-caution shrink-0" />
                कृपया भुक्तानी पक्का गर्नुअघि तलको विवरण अन्तिम पटक जाँच गर्नुहोस्।
              </p>
              <p className="mt-1.5 text-xs sm:text-sm text-ink-muted">
                {`एकपटक दर्ता भएपछि Single Payment Lock लाग्नेछ र ${gmailConnectedEmail} बाट रसिद PDF स्वतः इमेल हुनेछ।`}
              </p>
            </div>
          )}

          <div className="rounded-2xl border border-line bg-surface-elevated p-4 sm:p-6 space-y-4 shadow-xs">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-sm sm:text-base">
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium">उपभोक्ता:</span>
                <span className="font-bold text-ink text-right">{bill.consumerName}</span>
              </div>
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium">बिल नं.:</span>
                <span className="font-mono font-bold text-primary">{bill.billId}</span>
              </div>
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium shrink-0">इमेल प्रापक:</span>
                <span className="text-ink font-mono text-xs sm:text-sm text-right truncate" title={consumerEmail}>
                  {consumerEmail}
                </span>
              </div>
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium">वडा / महिना:</span>
                <span className="text-ink font-bold">
                  {formatWardLabel(bill.ward)} • {formatBillingMonthLabel(bill.billingMonth)}
                </span>
              </div>
              {confirmStep && (
                <>
                  <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted font-medium">भुक्तानी मिति:</span>
                    <span className="font-bold text-ink">{formatNepaliDate(paymentDate)}</span>
                  </div>
                  <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                    <span className="text-ink-muted font-medium">भुक्तानी माध्यम:</span>
                    <span className="font-extrabold text-primary">{paymentMethod}</span>
                  </div>
                </>
              )}
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium">चालु शुल्क:</span>
                <span className="tabular-nums font-bold text-ink">{formatRupees(eff.estimatedAmount)}</span>
              </div>
              <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                <span className="text-ink-muted font-medium">अघिल्लो बक्यौता:</span>
                <span className="tabular-nums font-bold text-caution">{formatRupees(eff.arrears)}</span>
              </div>
              {eff.approvedCredit > 0 && (
                <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted font-medium">स्वीकृत क्रेडिट नोट:</span>
                  <span className="tabular-nums font-bold text-positive">−{formatRupees(eff.approvedCredit)}</span>
                </div>
              )}
              {eff.approvedDebit > 0 && (
                <div className="rounded-xl border border-line bg-surface px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-ink-muted font-medium">स्वीकृत डेबिट समायोजन:</span>
                  <span className="tabular-nums font-bold text-danger">+{formatRupees(eff.approvedDebit)}</span>
                </div>
              )}
            </div>

            <div className="rounded-xl border-2 border-primary bg-primary/5 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-base sm:text-xl font-extrabold text-ink">भुक्तानी हुने रकम (settledAmount):</span>
              <span className="text-2xl sm:text-3xl font-extrabold tabular-nums text-primary">{formatRupees(eff.effectivePayable)}</span>
            </div>
          </div>

          {isLockedPaid ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-positive/30 bg-positive/10 p-4 text-sm sm:text-base font-bold text-positive">
              <Lock className="h-5 w-5 shrink-0" />
              {settledParent
                ? `यो बिल अर्को बिल (${settledParent.billId}) को FIFO बक्यौता मिलानबाट पहिले नै फरछ्यौट भइसकेको छ।`
                : 'यो बिल पहिले नै भुक्तानी/रद्द भइसकेको छ।'}
            </div>
          ) : !confirmStep ? (
            <div className="rounded-2xl border border-line bg-surface-elevated p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <label htmlFor="payment-date-input" className="block text-sm sm:text-base font-bold text-ink mb-2">
                  भुक्तानी मिति (अनिवार्य) *
                </label>
                <input
                  id="payment-date-input"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                  className="w-full min-h-[52px] rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold text-ink focus:border-primary focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-sm sm:text-base font-bold text-ink mb-2">भुक्तानी माध्यम *</span>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
                  {METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`min-h-[52px] rounded-xl border-2 px-3 py-2.5 text-sm sm:text-base font-bold transition ${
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
            </div>
          ) : null}
        </div>

        <div className="sticky bottom-0 z-20 -mx-4 px-4 py-3 bg-surface-elevated/95 backdrop-blur border-t border-line sm:static sm:mx-0 sm:px-0 sm:py-0 sm:bg-transparent sm:border-t-0 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3">
          {confirmStep && !isLockedPaid ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmStep(false)}
              className="min-h-[54px] sm:min-w-[200px] rounded-xl border border-line bg-surface px-5 py-3 text-base font-bold text-ink hover:bg-secondary disabled:opacity-45"
            >
              सच्याउनुहोस् / पछाडि
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[54px] sm:min-w-[180px] rounded-xl border border-line bg-surface px-5 py-3 text-base font-bold text-ink hover:bg-secondary"
            >
              रद्द गर्नुहोस्
            </button>
          )}
          {!isLockedPaid && (
            <button
              type="submit"
              disabled={submitting || !isGmailConnected}
              title={!isGmailConnected ? 'पहिले स्वचालित Gmail सेवा सक्रिय गर्नुहोस्' : undefined}
              className="min-h-[56px] sm:min-w-[260px] inline-flex items-center justify-center gap-2 rounded-xl bg-positive px-6 py-3 text-base sm:text-lg font-extrabold text-white shadow-sm hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="h-5 w-5 shrink-0" />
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
  );
};
