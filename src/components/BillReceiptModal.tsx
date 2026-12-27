import React, { useMemo, useState } from 'react';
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

  const liveBill = useMemo(
    () => bills.find((b) => b.billId === bill.billId) ?? bill,
    [bills, bill],
  );
  const consumerEmail = useMemo(
    () => consumers.find((c) => c.id === liveBill.consumerId)?.email || 'दर्ता छैन',
    [consumers, liveBill.consumerId],
  );
  const settledParent = useMemo(() => findSettlingParentBill(liveBill, bills), [liveBill, bills]);
  const isPaidOrSettled = liveBill.status === 'बुझाइएको' || Boolean(liveBill.settledByBillId) || Boolean(settledParent);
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 overflow-y-auto">
      <div className="relative w-full max-w-lg rounded-2xl border border-line bg-surface-elevated shadow-xl overflow-hidden">
        {/* Duplicate Copy Watermark when printCount >= 1 */}
        {isDuplicate && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-15"
          >
            <div className="-rotate-30 select-none text-5xl font-black tracking-widest text-danger uppercase text-center leading-tight">
              प्रतिलिपि (DUPLICATE COPY)
            </div>
          </div>
        )}

        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5 no-print">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-ink">खानेपानी महसुल रसिद / बिल</h3>
            {isDuplicate && (
              <span className="rounded bg-danger/15 px-2 py-0.5 text-[10px] font-bold text-danger">
                प्रतिलिपि ({toNepaliDigits(displayPrintCount)} पटक प्रिन्ट)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-ink-muted hover:bg-secondary hover:text-ink"
            aria-label="बन्द गर्नुहोस्"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative p-6 space-y-4 text-xs">
          <div className="text-center border-b border-line pb-3">
            <h2 className="text-base font-bold text-primary">
              {settings.organizationName || WATER_ORG_NAME}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">{settings.address || WATER_ORG_ADDRESS}</p>
            <div className="mt-2 inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1 text-[11px] font-semibold text-ink">
              <Lock className="h-3 w-3 text-primary" />
              {bill.status === 'बुझाइएको'
                ? 'भुक्तानी रसिद (PAID)'
                : bill.status === 'रद्द'
                ? 'रद्द गरिएको बिल (VOID)'
                : 'खानेपानी महसुल बिल (DUE)'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <span className="text-ink-muted block">बिल नं.</span>
              <span className="font-mono font-bold text-ink">{bill.billId}</span>
            </div>
            <div className="text-right">
              <span className="text-ink-muted block">महिना / जारी मिति</span>
              <span className="font-semibold text-ink">
                {formatBillingMonthLabel(bill.billingMonth)} • {formatNepaliDate(bill.issueDate)}
              </span>
            </div>
            <div>
              <span className="text-ink-muted block">उपभोक्ताको नाम</span>
              <span className="font-bold text-ink text-sm">{bill.consumerName}</span>
            </div>
            <div className="text-right">
              <span className="text-ink-muted block">वडा / मिटर नं.</span>
              <span className="font-semibold text-ink">
                {formatWardLabel(bill.ward)} • {bill.meterNumber}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-line bg-surface p-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <span className="text-ink-muted block">अघिल्लो अङ्क</span>
              <span className="text-sm font-bold text-ink tabular-nums">{toNepaliDigits(bill.previousReading)}</span>
            </div>
            <div>
              <span className="text-ink-muted block">हालको अङ्क</span>
              <span className="text-sm font-bold text-ink tabular-nums">{toNepaliDigits(bill.currentReading)}</span>
            </div>
            <div>
              <span className="text-ink-muted block">खपत युनिट</span>
              <span className="text-sm font-bold text-accent tabular-nums">{formatUnits(bill.consumedUnits)}</span>
            </div>
          </div>

          <table className="w-full border-collapse text-xs">
            <tbody>
              <tr className="border-b border-line">
                <td className="py-1.5 text-ink-muted">अनिवार्य न्यूनतम शुल्क (०–६ युनिट)</td>
                <td className="py-1.5 text-right tabular-nums font-medium text-ink">{formatRupees(bill.minCharge)}</td>
              </tr>
              <tr className="border-b border-line">
                <td className="py-1.5 text-ink-muted">
                  अतिरिक्त खपत ({toNepaliDigits(bill.extraUnits)} युनिट × रु. २५)
                </td>
                <td className="py-1.5 text-right tabular-nums font-medium text-ink">{formatRupees(bill.extraCharge)}</td>
              </tr>
              <tr className="border-b border-line bg-surface/60">
                <td className="py-1.5 font-semibold text-ink">चालु महिनाको शुल्क</td>
                <td className="py-1.5 text-right tabular-nums font-bold text-ink">{formatRupees(eff.estimatedAmount)}</td>
              </tr>
              <tr className="border-b border-line">
                <td className="py-1.5 text-ink-muted">
                  अघिल्लो महिनाको बाँकी बक्यौता ({formatUnits(bill.arrearsUnits)})
                </td>
                <td className="py-1.5 text-right tabular-nums text-caution font-medium">{formatRupees(eff.arrears)}</td>
              </tr>
              {eff.discount > 0 && (
                <tr className="border-b border-line">
                  <td className="py-1.5 text-ink-muted">छुट</td>
                  <td className="py-1.5 text-right tabular-nums text-positive">−{formatRupees(eff.discount)}</td>
                </tr>
              )}
              {eff.approvedCredit > 0 && (
                <tr className="border-b border-line">
                  <td className="py-1.5 text-ink-muted">स्वीकृत क्रेडिट नोट</td>
                  <td className="py-1.5 text-right tabular-nums text-positive">−{formatRupees(eff.approvedCredit)}</td>
                </tr>
              )}
              {eff.approvedDebit > 0 && (
                <tr className="border-b border-line">
                  <td className="py-1.5 text-ink-muted">स्वीकृत डेबिट समायोजन</td>
                  <td className="py-1.5 text-right tabular-nums text-danger">+{formatRupees(eff.approvedDebit)}</td>
                </tr>
              )}
              <tr className="border-b border-line text-sm">
                <td className="py-2 font-bold text-ink">कुल तिर्नुपर्ने रकम (Effective)</td>
                <td className="py-2 text-right tabular-nums font-bold text-primary">{formatRupees(eff.effectivePayable)}</td>
              </tr>
              <tr>
                <td className="py-1.5 font-semibold text-positive">भुक्तानी भएको रकम</td>
                <td className="py-1.5 text-right tabular-nums font-bold text-positive">{formatRupees(eff.paidAmount)}</td>
              </tr>
            </tbody>
          </table>

          {(liveBill.status === 'बुझाइएको' || liveBill.settledByBillId) && (
            <div className="rounded-lg border border-positive/30 bg-positive/10 p-3 text-xs space-y-1">
              {liveBill.settledByBillId && (
                <div className="flex justify-between">
                  <span className="text-ink-muted">FIFO मिलान बिल:</span>
                  <span className="font-mono font-bold text-primary">{liveBill.settledByBillId}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-ink-muted">रसिद नं.:</span>
                <span className="font-mono font-bold text-ink">{liveBill.receiptNo || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">भुक्तानी मिति / माध्यम:</span>
                <span className="font-semibold text-ink">
                  {formatNepaliDate(liveBill.paymentDate)} • {liveBill.paymentMethod || 'नगद'}
                </span>
              </div>
            </div>
          )}

          {!liveBill.isVoided && liveBill.status !== 'रद्द' && (
            <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-1 no-print">
              <div className="flex justify-between gap-2">
                <span className="text-ink-muted">बिल PDF इमेल:</span>
                <span
                  className={`font-semibold ${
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
                    className={`font-semibold ${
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
            <p className="text-center text-[11px] font-bold text-danger">
              सूचना: यो बिलको प्रतिलिपि (Duplicate Copy) हो। मूल रसिद पहिले नै जारी भइसकेको छ।
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface px-5 py-3 no-print">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-line bg-surface-elevated px-3.5 py-2 text-xs font-medium text-ink hover:bg-secondary"
          >
            बन्द गर्नुहोस्
          </button>
          <button
            type="button"
            disabled={downloadingKind !== null}
            onClick={() => handleDownloadPdf('BILL')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-elevated px-3.5 py-2 text-xs font-semibold text-ink hover:bg-secondary disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FileDown className="h-4 w-4 text-primary" />
            {downloadingKind === 'BILL' ? 'तयार हुँदै...' : 'बिल PDF'}
          </button>
          {isPaidOrSettled && (
            <button
              type="button"
              disabled={downloadingKind !== null}
              onClick={() => handleDownloadPdf('RECEIPT')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-positive/40 bg-positive/10 px-3.5 py-2 text-xs font-semibold text-positive hover:bg-positive/20 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              {downloadingKind === 'RECEIPT' ? 'तयार हुँदै...' : 'रसिद PDF'}
            </button>
          )}
          {isStaff && !liveBill.isVoided && liveBill.status !== 'रद्द' && liveBill.billEmailStatus !== 'SENT' && (
            <button
              type="button"
              onClick={() => setConfirmEmailKind('BILL')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-secondary px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/15 whitespace-nowrap shrink-0"
            >
              <Mail className="h-4 w-4" />
              {liveBill.billEmailStatus === 'FAILED' ? 'पुनः बिल इमेल' : 'बिल इमेल'}
            </button>
          )}
          {isStaff && !liveBill.isVoided && liveBill.status === 'बुझाइएको' && liveBill.receiptEmailStatus !== 'SENT' && (
            <button
              type="button"
              onClick={() => setConfirmEmailKind('RECEIPT')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent hover:bg-accent/20 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              {liveBill.receiptEmailStatus === 'FAILED' ? 'पुनः रसिद इमेल' : 'रसिद इमेल'}
            </button>
          )}
          <button
            type="button"
            disabled={printing}
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-ink hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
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
