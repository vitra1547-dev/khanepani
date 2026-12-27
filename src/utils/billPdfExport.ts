import { jsPDF } from 'jspdf';
import type { BillPdfDocumentData } from '../types/water';

const FONT_STACK = '"Noto Sans Devanagari", "Plus Jakarta Sans", system-ui, sans-serif';
const MONO_STACK = '"IBM Plex Mono", "Noto Sans Devanagari", ui-monospace, monospace';

/**
 * Renders crisp Nepali Devanagari pre-payment Bill or post-payment Receipt onto a high-DPI canvas
 * (using the browser's native Devanagari text shaper) and exports it as a standards-compliant A4 PDF.
 */
export async function generateBillOrReceiptPdfDocument(
  data: BillPdfDocumentData,
): Promise<{ pdf: jsPDF; filename: string; base64: string }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const width = 1240;
  const height = 1754; // A4 @ 150 DPI aspect ratio
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('PDF तयार गर्न ब्राउजर क्यानभास उपलब्ध भएन।');
  }

  // White paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  // Subtle outer frame
  const margin = 72;
  const innerWidth = width - margin * 2;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(margin - 18, margin - 18, innerWidth + 36, height - (margin - 18) * 2);

  // Duplicate copy watermark for already printed receipts
  if (data.isDuplicateCopy) {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.fillStyle = 'rgba(185, 28, 28, 0.08)';
    ctx.font = `700 72px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('प्रतिलिपि (DUPLICATE COPY)', 0, 0);
    ctx.restore();
  }

  let y = margin + 28;

  // Header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f4c75';
  ctx.font = `700 34px ${FONT_STACK}`;
  ctx.fillText(data.organizationName, width / 2, y);
  y += 38;

  ctx.fillStyle = '#475569';
  ctx.font = `500 22px ${FONT_STACK}`;
  ctx.fillText(data.organizationAddress, width / 2, y);
  y += 42;

  // Document kind banner
  const isReceipt = data.kind === 'RECEIPT';
  const badgeColor = isReceipt ? '#15803d' : '#0f4c75';
  const badgeBg = isReceipt ? '#dcfce7' : '#e6eff5';
  const badgeW = 540;
  const badgeH = 48;
  ctx.fillStyle = badgeBg;
  ctx.strokeStyle = badgeColor;
  ctx.lineWidth = 2;
  ctx.fillRect((width - badgeW) / 2, y - 34, badgeW, badgeH);
  ctx.strokeRect((width - badgeW) / 2, y - 34, badgeW, badgeH);

  ctx.fillStyle = badgeColor;
  ctx.font = `700 23px ${FONT_STACK}`;
  ctx.fillText(data.documentTitle, width / 2, y - 2);
  y += 44;

  // Divider
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(margin, y);
  ctx.lineTo(width - margin, y);
  ctx.stroke();
  y += 42;

  // Consumer & Bill Metadata 2-column grid
  const drawMetaPair = (
    leftLabel: string,
    leftValue: string,
    rightLabel: string,
    rightValue: string,
    monoRight = false,
  ) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(leftLabel, margin, y);
    ctx.textAlign = 'right';
    ctx.fillText(rightLabel, width - margin, y);
    y += 28;

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 23px ${FONT_STACK}`;
    ctx.fillText(leftValue, margin, y);

    ctx.textAlign = 'right';
    ctx.font = `700 22px ${monoRight ? MONO_STACK : FONT_STACK}`;
    ctx.fillText(rightValue, width - margin, y);
    y += 44;
  };

  drawMetaPair('उपभोक्ताको नाम', data.consumerName, 'बिल नं.', data.billId, true);
  drawMetaPair(
    'ग्राहक कोड / ठेगाना',
    `${data.consumerId} · ${data.address}`,
    'वडा / मिटर नं.',
    `${data.wardLabel} · ${data.meterNumber}`,
  );
  drawMetaPair('बिल महिना', data.billingMonthLabel, 'जारी मिति', data.issueDateLabel);

  // Meter reading summary box (3 columns)
  y += 6;
  const meterBoxH = 104;
  ctx.fillStyle = '#f8fafc';
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.fillRect(margin, y, innerWidth, meterBoxH);
  ctx.strokeRect(margin, y, innerWidth, meterBoxH);

  const colW = innerWidth / 3;
  const meterCols = [
    { label: 'अघिल्लो अङ्क', value: data.previousReadingText, color: '#0f172a' },
    { label: 'हालको अङ्क', value: data.currentReadingText, color: '#0f172a' },
    { label: 'खपत युनिट', value: data.consumedUnitsText, color: '#1b7f8e' },
  ];
  meterCols.forEach((col, i) => {
    const cx = margin + colW * i + colW / 2;
    if (i > 0) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(margin + colW * i, y + 14);
      ctx.lineTo(margin + colW * i, y + meterBoxH - 14);
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 18px ${FONT_STACK}`;
    ctx.fillText(col.label, cx, y + 36);
    ctx.fillStyle = col.color;
    ctx.font = `700 26px ${FONT_STACK}`;
    ctx.fillText(col.value, cx, y + 76);
  });
  y += meterBoxH + 42;

  // Fee Table Header
  ctx.fillStyle = '#0f4c75';
  ctx.fillRect(margin, y, innerWidth, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('महसुल विवरण', margin + 18, y + 30);
  ctx.textAlign = 'right';
  ctx.fillText('रकम (रु.)', width - margin - 18, y + 30);
  y += 46;

  // Fee Rows
  for (const row of data.feeRows) {
    ctx.fillStyle = row.tone === 'bold' ? '#f1f5f9' : '#ffffff';
    ctx.fillRect(margin, y, innerWidth, 48);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.strokeRect(margin, y, innerWidth, 48);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.tone === 'bold' ? '#0f172a' : '#334155';
    ctx.font = `${row.tone === 'bold' ? '700' : '500'} 20px ${FONT_STACK}`;
    ctx.fillText(row.label, margin + 18, y + 31);

    ctx.textAlign = 'right';
    ctx.fillStyle =
      row.tone === 'caution'
        ? '#b45309'
        : row.tone === 'positive'
          ? '#15803d'
          : row.tone === 'danger'
            ? '#b91c1c'
            : '#0f172a';
    ctx.font = `${row.tone === 'bold' ? '700' : '600'} 21px ${FONT_STACK}`;
    ctx.fillText(row.amountText, width - margin - 18, y + 31);
    y += 48;
  }

  // Total Effective Payable Row
  ctx.fillStyle = '#e6eff5';
  ctx.fillRect(margin, y, innerWidth, 58);
  ctx.strokeStyle = '#0f4c75';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, y, innerWidth, 58);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 23px ${FONT_STACK}`;
  ctx.fillText('कुल तिर्नुपर्ने रकम (Effective)', margin + 18, y + 37);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f4c75';
  ctx.font = `700 26px ${FONT_STACK}`;
  ctx.fillText(data.effectivePayableText, width - margin - 18, y + 37);
  y += 86;

  // Pre-Payment Notice OR Post-Payment Receipt Box
  if (isReceipt) {
    const boxH = data.settledByBillId ? 210 : 172;
    ctx.fillStyle = '#f0fdf4';
    ctx.strokeStyle = '#15803d';
    ctx.lineWidth = 2;
    ctx.fillRect(margin, y, innerWidth, boxH);
    ctx.strokeRect(margin, y, innerWidth, boxH);

    let py = y + 36;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#15803d';
    ctx.font = `700 22px ${FONT_STACK}`;
    ctx.fillText('भुक्तानी विवरण (PAYMENT CONFIRMED)', margin + 20, py);
    py += 38;

    const drawPayLine = (k: string, v: string) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.font = `500 20px ${FONT_STACK}`;
      ctx.fillText(k, margin + 20, py);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = `700 21px ${FONT_STACK}`;
      ctx.fillText(v, width - margin - 20, py);
      py += 34;
    };

    drawPayLine('रसिद नं.:', data.receiptNo || '—');
    drawPayLine('भुक्तानी भएको रकम:', data.paidAmountText);
    drawPayLine('भुक्तानी मिति / माध्यम:', `${data.paymentDateLabel || '—'} · ${data.paymentMethod || 'नगद'}`);
    if (data.settledByBillId) {
      drawPayLine('FIFO मिलान बिल:', data.settledByBillId);
    }
    y += boxH + 30;
  } else {
    const boxH = 124;
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2;
    ctx.fillRect(margin, y, innerWidth, boxH);
    ctx.strokeRect(margin, y, innerWidth, boxH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#b45309';
    ctx.font = `700 22px ${FONT_STACK}`;
    ctx.fillText(`स्थिति: ${data.statusText}`, margin + 20, y + 44);
    ctx.fillStyle = '#475569';
    ctx.font = `500 20px ${FONT_STACK}`;
    ctx.fillText('यो भुक्तानी हुनुअगाडिको आधिकारिक महसुल बिल हो। कृपया समयमै महसुल बुझाउनुहोला।', margin + 20, y + 86);
    y += boxH + 30;
  }

  // Footer Signature Line
  const footerY = height - margin - 60;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(width - margin - 320, footerY - 36);
  ctx.lineTo(width - margin, footerY - 36);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748b';
  ctx.font = `500 18px ${FONT_STACK}`;
  ctx.fillText('प्रणालीबाट स्वचालित रूपमा तयार गरिएको PDF दस्तावेज', margin, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.fillText('उपभोक्ता समिति / काउन्टर हस्ताक्षर', width - margin, footerY);

  // Convert high-DPI canvas to A4 PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  const imgData = canvas.toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  const dataUri = pdf.output('datauristring');
  const commaIdx = dataUri.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : '';
  return { pdf, filename: data.filename, base64 };
}

export async function downloadBillOrReceiptPdf(data: BillPdfDocumentData): Promise<void> {
  const { pdf, filename } = await generateBillOrReceiptPdfDocument(data);
  pdf.save(filename);
}
