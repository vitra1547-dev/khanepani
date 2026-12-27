import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileDown, Lock, Mail, Printer, Send, X } from 'lucide-react';
import type { BillPdfDocumentKind, BillRecord } from '../types/water';
import { downloadBillOrReceiptPdf } from '../utils/billPdfExport';
import {
  WATER_ORG_ADDRESS,
  WATER_ORG_NAME,
  buildBillPdfData,
  computeEffectiveBillTotals,
  findSettlingParentBill,
  formatBillingMonthLabel,
  formatNepaliDate,
  formatRupees,
  formatUnits,
  formatWardLabel,
  toNepaliDigits,
} from '../utils/waterBilling';
import { ConfirmActionModal } from './ConfirmActionModal';
import { useWater } from './WaterContext';

interface BillReceiptModalProps {
  bill: BillRecord;
  onClose: () => void;
}

export const BillReceiptModal: React.FC<BillReceiptModalProps> = ({ bill, onClose }) => {
  const {
    bills,
    adjustments,
    consumers,
    settings,
    isStaff,
    isGmailConnected,
    gmailConnectedEmail,
    recordBillPrint,
    sendBillPdfEmail,
    notify,
  } = useWater();
  const [printing, setPrinting] = useState(false);
  const [downloadingKind, setDownloadingKind] = useState<BillPdfDocumentKind | null>(null);
  const [confirmEmailKind, setConfirmEmailKind] = useState<BillPdfDocumentKind | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [localPrintCount, setLocalPrintCount] = useState<number>(bill.printCount || 0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmEmailKind) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, confirmEmailKind]);

  const liveBill = useMemo(
    () => bills.find((b) => b.billId === bill.billId) ?? bill,
    [bills, bill],
  );
  const consumerEmail = useMemo(
    () => consumers.find((c) => c.id === liveBill.consumerId)?.email || 'दर्ता छैन',
    [consumers, liveBill.consumerId],
  );
  const settledParent = useMemo(() => findSettlingParentBill(liveBill, bills), [liveBill, bills]);
  const isPaidOrSettled =
    liveBill.status === 'बुझाइएको' || Boolean(liveBill.settledByBillId) || Boolean(settledParent);
  const displayPrintCount = Math.max(liveBill.printCount || 0, localPrintCount);
  const eff = useMemo(() => computeEffectiveBillTotals(liveBill, adjustments), [liveBill, adjustments]);
  const isDuplicate = displayPrintCount >= 1;

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const nextCount = await recordBillPrint(liveBill);
      setLocalPrintCount(nextCount);
      window.print();
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'प्रिन्ट काउन्ट अद्यावधिक गर्न असफल भयो।');
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadPdf = async (kind: BillPdfDocumentKind) => {
    setDownloadingKind(kind);
    try {
      const pdfData = buildBillPdfData({
        bill: liveBill,
        adjustments,
        kind,
        organizationName: settings.organizationName,
        organizationAddress: settings.address,
        settlingParent: settledParent,
      });
      await downloadBillOrReceiptPdf(pdfData);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'PDF डाउनलोड गर्न असफल भयो।');
    } finally {
      setDownloadingKind(null);
    }
  };

  const handleConfirmEmail = async () => {
    if (!confirmEmailKind) return;
    setSendingEmail(true);
    try {
      await sendBillPdfEmail({
        bill: liveBill,
        kind: confirmEmailKind,
        settlingParent: settledParent,
        silentIfDisconnected: false,
      });
      setConfirmEmailKind(null);
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-fullscreen-title"
      className="fixed inset-0 z-50 bg-canvas flex flex-col overflow-y-auto print:static print:inset-auto print:bg-white print:overflow-visible"
    >
      {/* Full-Screen Top Bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface-elevated/95 backdrop-blur px-4 sm:px-8 h-14 sm:h-16 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <h3 id="receipt-fullscreen-title" className="text-base sm:text-xl font-bold text-ink truncate">
            खानेपानी महसुल रसिद / बिल
          </h3>
          {isDuplicate && (
            <span className="text-xs sm:text-sm font-bold text-danger whitespace-nowrap shrink-0">
              · प्रतिलिपि ({toNepaliDigits(displayPrintCount)} पटक प्रिन्ट)
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-1.5 text-sm font-bold text-ink hover:bg-secondary whitespace-nowrap shrink-0"
          aria-label="बन्द गर्नुहोस्"
        >
          <X className="h-4 w-4 shrink-0" />
          बन्द गर्नुहोस्
        </button>
      </div>

      {/* Main Full-Width Printable Receipt Sheet */}
      <div className="flex-1 w-full max-w-none px-3 sm:px-6 lg:px-10 py-4 sm:py-6 print:max-w-none print:w-full print:p-0">
        <div
          id="receipt-print-sheet"
          className="relative w-full rounded-2xl border border-line bg-surface-elevated p-5 sm:p-8 md:p-10 shadow-sm space-y-6 print:rounded-none print:border-0 print:shadow-none print:p-0"
        >
          {/* Duplicate Copy Watermark when printCount >= 1 */}
          {isDuplicate && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-15"
            >
              <div className="-rotate-30 select-none text-4xl sm:text-6xl font-black tracking-widest text-danger uppercase text-center leading-tight">
                प्रतिलिपि (DUPLICATE COPY)
              </div>
            </div>
          )}

          {/* Organization Header */}
          <div className="relative text-center border-b border-line pb-5 space-y-1.5">
            <h2 className="text-xl sm:text-2xl font-extrabold text-primary leading-snug">
              {settings.organizationName || WATER_ORG_NAME}
            </h2>
            <p className="text-sm sm:text-base font-medium text-ink-muted">
              {settings.address || WATER_ORG_ADDRESS}
            </p>
            <div className="pt-2 inline-flex items-center gap-2 text-sm sm:text-base font-extrabold text-ink">
              <Lock className="h-4 w-4 text-primary shrink-0" />
              {liveBill.status === 'बुझाइएको'
                ? 'भुक्तानी रसिद (PAID)'
                : liveBill.status === 'रद्द'
                  ? 'रद्द गरिएको बिल (VOID)'
                  : 'खानेपानी महसुल बिल (DUE)'}
            </div>
          </div>

          {/* Consumer & Bill Metadata */}
          <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-line bg-surface p-4 sm:p-5">
            <div>
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">उपभोक्ताको नाम</span>
              <span className="mt-0.5 block text-lg sm:text-2xl font-extrabold text-ink">
                {liveBill.consumerName}
              </span>
            </div>
            <div className="sm:text-right">
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">बिल नं.</span>
              <span className="mt-0.5 block font-mono text-base sm:text-xl font-extrabold text-primary">
                {liveBill.billId}
              </span>
            </div>
            <div>
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">वडा / मिटर नं.</span>
              <span className="mt-0.5 block text-sm sm:text-base font-bold text-ink">
                {formatWardLabel(liveBill.ward)} • {liveBill.meterNumber}
              </span>
            </div>
            <div className="sm:text-right">
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">महिना / जारी मिति</span>
              <span className="mt-0.5 block text-sm sm:text-base font-bold text-ink">
                {formatBillingMonthLabel(liveBill.billingMonth)} • {formatNepaliDate(liveBill.issueDate)}
              </span>
            </div>
          </div>

          {/* 3-Card Large Meter Reading Strip */}
          <div className="relative grid grid-cols-3 gap-3 sm:gap-4 text-center">
            <div className="rounded-xl border border-line bg-surface p-3 sm:p-4">
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">अघिल्लो अङ्क</span>
              <span className="mt-1 block text-lg sm:text-2xl font-extrabold text-ink tabular-nums">
                {toNepaliDigits(liveBill.previousReading)}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-surface p-3 sm:p-4">
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">हालको अङ्क</span>
              <span className="mt-1 block text-lg sm:text-2xl font-extrabold text-ink tabular-nums">
                {toNepaliDigits(liveBill.currentReading)}
              </span>
            </div>
            <div className="rounded-xl border border-line bg-surface p-3 sm:p-4">
              <span className="text-xs sm:text-sm font-semibold text-ink-muted block">खपत युनिट</span>
              <span className="mt-1 block text-lg sm:text-2xl font-extrabold text-accent tabular-nums">
                {formatUnits(liveBill.consumedUnits)}
              </span>
            </div>
          </div>

          {/* Large, Clear Fee Breakdown Table */}
          <table className="relative w-full border-collapse text-sm sm:text-lg">
            <tbody>
              <tr className="border-b border-line">
                <td className="py-2.5 text-ink-muted">अनिवार्य न्यूनतम शुल्क (०–६ युनिट)</td>
                <td className="py-2.5 text-right tabular-nums font-bold text-ink">{formatRupees(liveBill.minCharge)}</td>
              </tr>
              <tr className="border-b border-line">
                <td className="py-2.5 text-ink-muted">
                  अतिरिक्त खपत ({toNepaliDigits(liveBill.extraUnits)} युनिट × रु. २५)
                </td>
                <td className="py-2.5 text-right tabular-nums font-bold text-ink">{formatRupees(liveBill.extraCharge)}</td>
              </tr>
              <tr className="border-b border-line bg-surface/60">
                <td className="py-3 font-bold text-ink">चालु महिनाको शुल्क</td>
                <td className="py-3 text-right tabular-nums font-extrabold text-ink">{formatRupees(eff.estimatedAmount)}</td>
              </tr>
              <tr className="border-b border-line">
                <td className="py-2.5 text-ink-muted">
                  अघिल्लो महिनाको बाँकी बक्यौता ({formatUnits(liveBill.arrearsUnits)})
                </td>
                <td className="py-2.5 text-right tabular-nums text-caution font-bold">{formatRupees(eff.arrears)}</td>
              </tr>
              {eff.discount > 0 && (
                <tr className="border-b border-line">
                  <td className="py-2.5 text-ink-muted">छुट</td>
                  <td className="py-2.5 text-right tabular-nums font-bold text-positive">−{formatRupees(eff.discount)}</td>
                </tr>
              )}
              {eff.approvedCredit > 0 && (
                <tr className="border-b border-line">
                  <td className="py-2.5 text-ink-muted">स्वीकृत क्रेडिट नोट</td>
                  <td className="py-2.5 text-right tabular-nums font-bold text-positive">−{formatRupees(eff.approvedCredit)}</td>
                </tr>
              )}
              {eff.approvedDebit > 0 && (
                <tr className="border-b border-line">
                  <td className="py-2.5 text-ink-muted">स्वीकृत डेबिट समायोजन</td>
                  <td className="py-2.5 text-right tabular-nums font-bold text-danger">+{formatRupees(eff.approvedDebit)}</td>
                </tr>
              )}
              <tr className="border-b-2 border-line text-base sm:text-2xl">
                <td className="py-3.5 font-extrabold text-ink">कुल तिर्नुपर्ने रकम</td>
                <td className="py-3.5 text-right tabular-nums font-extrabold text-primary">{formatRupees(eff.effectivePayable)}</td>
              </tr>
              <tr className="text-base sm:text-xl">
                <td className="py-3 font-extrabold text-positive">भुक्तानी भएको रकम</td>
                <td className="py-3 text-right tabular-nums font-extrabold text-positive">{formatRupees(eff.paidAmount)}</td>
              </tr>
            </tbody>
          </table>

          {/* Paid Receipt Info */}
          {(liveBill.status === 'बुझाइएको' || liveBill.settledByBillId) && (
            <div className="relative rounded-xl border border-positive/35 bg-positive/10 p-4 text-sm sm:text-base space-y-1.5">
              {liveBill.settledByBillId && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">FIFO मिलान बिल:</span>
                  <span className="font-mono font-bold text-primary">{liveBill.settledByBillId}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">रसिद नं.:</span>
                <span className="font-mono font-bold text-ink">{liveBill.receiptNo || '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">भुक्तानी मिति / माध्यम:</span>
                <span className="font-bold text-ink">
                  {formatNepaliDate(liveBill.paymentDate)} • {liveBill.paymentMethod || 'नगद'}
                </span>
              </div>
            </div>
          )}

          {/* Email Status Strip (hidden when printing) */}
          {!liveBill.isVoided && liveBill.status !== 'रद्द' && (
            <div className="rounded-xl border border-line bg-surface p-4 text-sm space-y-1.5 no-print">
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">बिल PDF इमेल ({consumerEmail}):</span>
                <span
                  className={`font-bold ${
                    liveBill.billEmailStatus === 'SENT'
                      ? 'text-positive'
                      : liveBill.billEmailStatus === 'FAILED'
                        ? 'text-danger'
                        : liveBill.billEmailStatus === 'NO_EMAIL'
                          ? 'text-caution'
                          : 'text-ink-muted'
                  }`}
                >
                  {liveBill.billEmailStatus === 'SENT'
                    ? 'पठाइयो (दोहोरिएर जाँदैन)'
                    : liveBill.billEmailStatus === 'FAILED'
                      ? `असफल (${liveBill.billEmailError || 'त्रुटि'})`
                      : liveBill.billEmailStatus === 'NO_EMAIL'
                        ? 'इमेल छैन'
                        : 'बाँकी'}
                </span>
              </div>
              {isPaidOrSettled && (
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">रसिद PDF इमेल:</span>
                  <span
                    className={`font-bold ${
                      liveBill.receiptEmailStatus === 'SENT'
                        ? 'text-positive'
                        : liveBill.receiptEmailStatus === 'FAILED'
                          ? 'text-danger'
                          : liveBill.receiptEmailStatus === 'NO_EMAIL'
                            ? 'text-caution'
                            : 'text-ink-muted'
                    }`}
                  >
                    {liveBill.receiptEmailStatus === 'SENT'
                      ? 'पठाइयो (दोहोरिएर जाँदैन)'
                      : liveBill.receiptEmailStatus === 'FAILED'
                        ? `असफल (${liveBill.receiptEmailError || 'त्रुटि'})`
                        : liveBill.receiptEmailStatus === 'NO_EMAIL'
                          ? 'इमेल छैन'
                          : 'बाँकी'}
                  </span>
                </div>
              )}
            </div>
          )}

          {isDuplicate && (
            <p className="relative text-center text-xs sm:text-sm font-bold text-danger">
              सूचना: यो बिलको प्रतिलिपि (Duplicate Copy) हो। मूल रसिद पहिले नै जारी भइसकेको छ।
            </p>
          )}
        </div>
      </div>

      {/* Sticky Bottom Full-Screen Action Bar (hidden when printing) */}
      <div className="sticky bottom-0 z-20 border-t border-line bg-surface-elevated/95 backdrop-blur px-4 sm:px-8 lg:px-10 py-3 no-print">
        <div className="w-full max-w-none flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[50px] rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-secondary"
          >
            बन्द गर्नुहोस्
          </button>
          <button
            type="button"
            disabled={downloadingKind !== null}
            onClick={() => handleDownloadPdf('BILL')}
            className="min-h-[50px] inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-bold text-ink hover:bg-secondary disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-4 w-4 text-primary" />
            {downloadingKind === 'BILL' ? 'तयार हुँदै...' : 'बिल PDF'}
          </button>
          {isPaidOrSettled && (
            <button
              type="button"
              disabled={downloadingKind !== null}
              onClick={() => handleDownloadPdf('RECEIPT')}
              className="min-h-[50px] inline-flex items-center gap-2 rounded-xl border border-positive/40 bg-positive/10 px-4 py-2.5 text-sm font-bold text-positive hover:bg-positive/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {downloadingKind === 'RECEIPT' ? 'तयार हुँदै...' : 'रसिद PDF'}
            </button>
          )}
          {isStaff && !liveBill.isVoided && liveBill.status !== 'रद्द' && liveBill.billEmailStatus !== 'SENT' && (
            <button
              type="button"
              onClick={() => setConfirmEmailKind('BILL')}
              className="min-h-[50px] inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-secondary px-4 py-2.5 text-sm font-bold text-primary hover:bg-primary/15 whitespace-nowrap shrink-0"
            >
              <Mail className="h-4 w-4" />
              {liveBill.billEmailStatus === 'FAILED' ? 'पुनः बिल इमेल' : 'बिल इमेल'}
            </button>
          )}
          {isStaff && !liveBill.isVoided && liveBill.status === 'बुझाइएको' && liveBill.receiptEmailStatus !== 'SENT' && (
            <button
              type="button"
              onClick={() => setConfirmEmailKind('RECEIPT')}
              className="min-h-[50px] inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/10 px-4 py-2.5 text-sm font-bold text-accent hover:bg-accent/20 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              {liveBill.receiptEmailStatus === 'FAILED' ? 'पुनः रसिद इमेल' : 'रसिद इमेल'}
            </button>
          )}
          <button
            type="button"
            disabled={printing}
            onClick={handlePrint}
            className="min-h-[54px] inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-extrabold text-primary-ink shadow-sm hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-5 w-5" />
            {printing ? 'प्रिन्ट हुँदैछ...' : isDuplicate ? 'प्रतिलिपि प्रिन्ट गर्नुहोस्' : 'रसिद प्रिन्ट गर्नुहोस्'}
          </button>
        </div>
      </div>

      {confirmEmailKind && (
        <ConfirmActionModal
          open
          title={confirmEmailKind === 'RECEIPT' ? 'रसिद PDF इमेल कन्फर्मेसन' : 'बिल PDF इमेल कन्फर्मेसन'}
          instruction="एकपटक 'पठाइयो' भएपछि यही कागजात दोहोरिएर पठाइँदैन। कृपया प्रापक इमेल यकिन गरी पक्का गर्नुहोस्।"
          warningNote={
            isGmailConnected
              ? `प्रेषक Gmail: ${gmailConnectedEmail}`
              : 'समितिको Gmail जडान गरिएको छैन — पठाउनु अघि Gmail जडान गर्नुहोस्।'
          }
          rows={[
            { label: 'उपभोक्ता', value: liveBill.consumerName },
            { label: 'बिल नं.', value: liveBill.billId, emphasis: 'mono' },
            { label: 'प्रापक इमेलहरू', value: consumerEmail },
            {
              label: 'रकम',
              value: formatRupees(
                confirmEmailKind === 'RECEIPT' ? eff.paidAmount || eff.effectivePayable : eff.effectivePayable,
              ),
            },
          ]}
          confirmLabel={sendingEmail ? 'पठाइँदैछ...' : 'हो, इमेल पठाउनुहोस्'}
          cancelLabel="रद्द गर्नुहोस्"
          busy={sendingEmail}
          tone={confirmEmailKind === 'RECEIPT' ? 'positive' : 'primary'}
          onConfirm={handleConfirmEmail}
          onCancel={() => setConfirmEmailKind(null)}
        />
      )}
    </div>
  );
};
