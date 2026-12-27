import * as XLSX from 'xlsx';
import type { WaterBackupPayload } from './backup';

export const EXCEL_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' as const;

export const EXCEL_SHEET_NAMES = [
  'सारांश',
  'उपभोक्ताहरू',
  'मिटर रिडिङ',
  'बिलहरू',
  'समायोजनहरू',
  'जर्नल लेखा',
] as const;

function autoFitSheetColumns(rows: Array<Record<string, unknown>>): XLSX.ColInfo[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.map((key) => {
    let maxLen = key.length;
    for (const row of rows.slice(0, 200)) {
      const val = row[key];
      const str = val === null || val === undefined ? '' : String(val);
      if (str.length > maxLen) maxLen = str.length;
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 42) };
  });
}

function appendStructuredSheet(
  wb: XLSX.WorkBook,
  sheetName: string,
  headers: readonly string[],
  rows: Array<Record<string, unknown>>,
): void {
  const ws =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows, { header: [...headers] })
      : XLSX.utils.aoa_to_sheet([[...headers]]);

  ws['!cols'] =
    rows.length > 0
      ? autoFitSheetColumns(rows)
      : headers.map((h) => ({ wch: Math.min(Math.max(h.length + 4, 14), 36) }));

  XLSX.utils.book_append_sheet(wb, ws, sheetName);
}

/**
 * Converts a complete WaterBackupPayload snapshot into an Excel (.xlsx) workbook
 * containing all consumers, meter readings, bills, adjustments, and double-entry journal lines.
 */
export function buildExcelWorkbookFromPayload(payload: WaterBackupPayload): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const activeConsumers = payload.consumers.filter((c) => !c.isVoided).length;
  const activeBills = payload.bills.filter((b) => !b.isVoided);
  const paidBills = activeBills.filter((b) => b.status === 'बुझाइएको').length;
  const totalEstimated = activeBills.reduce((sum, b) => sum + (Number(b.estimatedAmount) || 0), 0);
  const totalPaid = activeBills.reduce((sum, b) => sum + (Number(b.paidAmount) || 0), 0);
  const totalPayable = activeBills.reduce((sum, b) => sum + (Number(b.totalPayable) || 0), 0);

  const summaryRows = [
    { 'विवरण': 'संस्थाको नाम', 'मान / विवरण': payload.organizationName },
    { 'विवरण': 'ठेगाना', 'मान / विवरण': payload.organizationAddress },
    { 'विवरण': 'आर्थिक वर्ष', 'मान / विवरण': payload.settings?.fiscalYear || '—' },
    { 'विवरण': 'तयार मिति (UTC ISO)', 'मान / विवरण': payload.exportedAt },
    { 'विवरण': 'निर्यातकर्ता इमेल', 'मान / विवरण': payload.exportedByEmail || '—' },
    {
      'विवरण': 'लक भएका महिनाहरू',
      'मान / विवरण': payload.settings?.lockedMonths?.join(', ') || 'कुनै छैन',
    },
    { 'विवरण': 'जम्मा उपभोक्ता अभिलेख', 'मान / विवरण': payload.consumers.length },
    { 'विवरण': 'सक्रिय उपभोक्ता', 'मान / विवरण': activeConsumers },
    { 'विवरण': 'जम्मा मिटर रिडिङ', 'मान / विवरण': payload.readings.length },
    { 'विवरण': 'जम्मा बिल सङ्ख्या', 'मान / विवरण': payload.bills.length },
    { 'विवरण': 'भुक्तानी भएका बिल', 'मान / विवरण': paidBills },
    { 'विवरण': 'बिल समायोजन सङ्ख्या', 'मान / विवरण': payload.adjustments.length },
    { 'विवरण': 'जर्नल प्रविष्टि सङ्ख्या', 'मान / विवरण': payload.journals.length },
    { 'विवरण': 'जम्मा चालु शुल्क (रु.)', 'मान / विवरण': totalEstimated },
    { 'विवरण': 'जम्मा बिल रकम (रु.)', 'मान / विवरण': totalPayable },
    { 'विवरण': 'जम्मा असुल रकम (रु.)', 'मान / विवरण': totalPaid },
  ];
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[0], ['विवरण', 'मान / विवरण'], summaryRows);

  const consumerHeaders = [
    'ग्राहक ID',
    'ग्राहक कोड',
    'नाम',
    'वडा',
    'मिटर नं.',
    'ठेगाना',
    'फोन',
    'इमेल',
    'जडान मिति',
    'प्रारम्भिक युनिट',
    'सक्रिय',
    'रद्द',
    'नमुना',
    'दर्ता समय',
  ] as const;
  const consumerRows = payload.consumers.map((c) => ({
    'ग्राहक ID': c.id,
    'ग्राहक कोड': c.consumerCode,
    'नाम': c.name,
    'वडा': c.ward,
    'मिटर नं.': c.meterNumber,
    'ठेगाना': c.address,
    'फोन': c.phone,
    'इमेल': c.email ?? '',
    'जडान मिति': c.connectionDate,
    'प्रारम्भिक युनिट': c.initialReading ?? 0,
    'सक्रिय': c.active ? 'हो' : 'होइन',
    'रद्द': c.isVoided ? 'हो' : 'होइन',
    'नमुना': c.isSeed ? 'हो' : 'होइन',
    'दर्ता समय': c.createdAt,
  }));
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[1], consumerHeaders, consumerRows);

  const readingHeaders = [
    'रिडिङ ID',
    'ग्राहक ID',
    'ग्राहकको नाम',
    'मिटर नं.',
    'वडा',
    'महिना (BS)',
    'रिडिङ मिति',
    'अघिल्लो युनिट',
    'हालको युनिट',
    'खपत युनिट',
    'सम्बद्ध बिल नं.',
    'मिटर अवस्था',
    'कैफियत',
    'रद्द',
    'दर्ता समय',
  ] as const;
  const readingRows = payload.readings.map((r) => ({
    'रिडिङ ID': r.readingId,
    'ग्राहक ID': r.consumerId,
    'ग्राहकको नाम': r.consumerName,
    'मिटर नं.': r.meterNumber,
    'वडा': r.ward,
    'महिना (BS)': r.billingMonth,
    'रिडिङ मिति': r.readingDate,
    'अघिल्लो युनिट': r.previousReading,
    'हालको युनिट': r.currentReading,
    'खपत युनिट': r.consumedUnits,
    'सम्बद्ध बिल नं.': r.linkedBillNo,
    'मिटर अवस्था': r.meterCondition ?? 'सामान्य',
    'कैफियत': r.remarks ?? '',
    'रद्द': r.isVoided ? 'हो' : 'होइन',
    'दर्ता समय': r.createdAt,
  }));
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[2], readingHeaders, readingRows);

  const billHeaders = [
    'बिल ID',
    'बिल नं.',
    'रिडिङ ID',
    'ग्राहक ID',
    'ग्राहकको नाम',
    'मिटर नं.',
    'वडा',
    'ठेगाना',
    'महिना (BS)',
    'जारी मिति',
    'म्याद मिति',
    'अघिल्लो युनिट',
    'हालको युनिट',
    'खपत युनिट',
    'न्यूनतम शुल्क (रु.)',
    'अतिरिक्त युनिट',
    'अतिरिक्त शुल्क (रु.)',
    'चालु शुल्क (रु.)',
    'अघिल्लो बक्यौता (रु.)',
    'बक्यौता युनिट',
    'छुट (रु.)',
    'कुल तिर्नुपर्ने (रु.)',
    'मिलान रकम (रु.)',
    'भुक्तानी रकम (रु.)',
    'स्थिति',
    'रसिद नं.',
    'भुक्तानी माध्यम',
    'भुक्तानी मिति',
    'FIFO मिलान बिल',
    'प्रिन्ट सङ्ख्या',
    'बिल इमेल स्थिति',
    'बिल इमेल प्रापक',
    'रसिद इमेल स्थिति',
    'रसिद इमेल प्रापक',
    'रद्द',
    'दर्ता समय',
  ] as const;
  const billRows = payload.bills.map((b) => ({
    'बिल ID': b.billId,
    'बिल नं.': b.billNo,
    'रिडिङ ID': b.linkedReadingId,
    'ग्राहक ID': b.consumerId,
    'ग्राहकको नाम': b.consumerName,
    'मिटर नं.': b.meterNumber,
    'वडा': b.ward,
    'ठेगाना': b.address,
    'महिना (BS)': b.billingMonth,
    'जारी मिति': b.issueDate,
    'म्याद मिति': b.dueDate,
    'अघिल्लो युनिट': b.previousReading,
    'हालको युनिट': b.currentReading,
    'खपत युनिट': b.consumedUnits,
    'न्यूनतम शुल्क (रु.)': b.minCharge,
    'अतिरिक्त युनिट': b.extraUnits,
    'अतिरिक्त शुल्क (रु.)': b.extraCharge,
    'चालु शुल्क (रु.)': b.estimatedAmount,
    'अघिल्लो बक्यौता (रु.)': b.arrears,
    'बक्यौता युनिट': b.arrearsUnits,
    'छुट (रु.)': b.discount,
    'कुल तिर्नुपर्ने (रु.)': b.totalPayable,
    'मिलान रकम (रु.)': b.settledAmount ?? '',
    'भुक्तानी रकम (रु.)': b.paidAmount,
    'स्थिति': b.status,
    'रसिद नं.': b.receiptNo ?? '',
    'भुक्तानी माध्यम': b.paymentMethod ?? '',
    'भुक्तानी मिति': b.paymentDate ?? '',
    'FIFO मिलान बिल': b.settledByBillId ?? '',
    'प्रिन्ट सङ्ख्या': b.printCount,
    'बिल इमेल स्थिति': b.billEmailStatus ?? '',
    'बिल इमेल प्रापक': b.billEmailSentTo ?? '',
    'रसिद इमेल स्थिति': b.receiptEmailStatus ?? '',
    'रसिद इमेल प्रापक': b.receiptEmailSentTo ?? '',
    'रद्द': b.isVoided ? 'हो' : 'होइन',
    'दर्ता समय': b.createdAt,
  }));
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[3], billHeaders, billRows);

  const adjustmentHeaders = [
    'समायोजन ID',
    'बिल ID',
    'ग्राहक ID',
    'ग्राहकको नाम',
    'वडा',
    'महिना (BS)',
    'प्रकार',
    'रकम (रु.)',
    'कारण',
    'स्थिति',
    'अनुरोधकर्ता इमेल',
    'निर्णयकर्ता इमेल',
    'निर्णय कैफियत',
    'अनुरोध समय',
    'निर्णय समय',
  ] as const;
  const adjustmentRows = payload.adjustments.map((a) => ({
    'समायोजन ID': a.id,
    'बिल ID': a.billId,
    'ग्राहक ID': a.consumerId,
    'ग्राहकको नाम': a.consumerName,
    'वडा': a.ward,
    'महिना (BS)': a.billingMonth,
    'प्रकार': a.type,
    'रकम (रु.)': a.amount,
    'कारण': a.reason,
    'स्थिति': a.status,
    'अनुरोधकर्ता इमेल': a.requestedByEmail,
    'निर्णयकर्ता इमेल': a.approvedByEmail ?? '',
    'निर्णय कैफियत': a.decisionNote ?? '',
    'अनुरोध समय': a.createdAt,
    'निर्णय समय': a.decidedAt ?? '',
  }));
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[4], adjustmentHeaders, adjustmentRows);

  const journalHeaders = [
    'जर्नल ID',
    'मिति',
    'महिना (BS)',
    'स्रोत प्रकार',
    'स्रोत ID',
    'विवरण',
    'जम्मा डेबिट (रु.)',
    'जम्मा क्रेडिट (रु.)',
    'खाता कोड',
    'खाता नाम',
    'लाइन डेबिट (रु.)',
    'लाइन क्रेडिट (रु.)',
    'मेमो',
    'रद्द',
    'दर्ता समय',
  ] as const;
  const journalRows: Array<Record<string, unknown>> = [];
  for (const j of payload.journals) {
    if (j.lines.length === 0) {
      journalRows.push({
        'जर्नल ID': j.id,
        'मिति': j.entryDate,
        'महिना (BS)': j.billingMonth,
        'स्रोत प्रकार': j.sourceType,
        'स्रोत ID': j.sourceId,
        'विवरण': j.description,
        'जम्मा डेबिट (रु.)': j.totalDebit,
        'जम्मा क्रेडिट (रु.)': j.totalCredit,
        'खाता कोड': '',
        'खाता नाम': '',
        'लाइन डेबिट (रु.)': 0,
        'लाइन क्रेडिट (रु.)': 0,
        'मेमो': '',
        'रद्द': j.isVoided ? 'हो' : 'होइन',
        'दर्ता समय': j.createdAt,
      });
    } else {
      for (const line of j.lines) {
        journalRows.push({
          'जर्नल ID': j.id,
          'मिति': j.entryDate,
          'महिना (BS)': j.billingMonth,
          'स्रोत प्रकार': j.sourceType,
          'स्रोत ID': j.sourceId,
          'विवरण': j.description,
          'जम्मा डेबिट (रु.)': j.totalDebit,
          'जम्मा क्रेडिट (रु.)': j.totalCredit,
          'खाता कोड': line.accountCode,
          'खाता नाम': line.accountName,
          'लाइन डेबिट (रु.)': line.debit,
          'लाइन क्रेडिट (रु.)': line.credit,
          'मेमो': line.memo ?? '',
          'रद्द': j.isVoided ? 'हो' : 'होइन',
          'दर्ता समय': j.createdAt,
        });
      }
    }
  }
  appendStructuredSheet(wb, EXCEL_SHEET_NAMES[5], journalHeaders, journalRows);

  return wb;
}

/**
 * Generates `.xlsx` binary bytes ready for Google Drive upload or browser download.
 */
export function buildExcelBackupBytes(payload: WaterBackupPayload): Uint8Array {
  const wb = buildExcelWorkbookFromPayload(payload);
  const raw = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
}
