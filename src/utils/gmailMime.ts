import type { BillPdfDocumentData } from '../types/water';

export const TESTING_CONSUMER_EMAILS = [
  'ytre39616@gmail.com',
  'vitra1547@gmail.com',
  'd75642466@gmail.com',
  'd78914032@gmail.com',
] as const;

export const DEFAULT_TESTING_EMAILS_STRING = TESTING_CONSUMER_EMAILS.join(', ');

const EMAIL_REGEX = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

export function parseConsumerEmailList(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().toLowerCase())
    .filter((p) => EMAIL_REGEX.test(p));
  return Array.from(new Set(parts));
}

export function formatConsumerEmailString(raw?: string | null): string {
  return parseConsumerEmailList(raw).join(', ');
}

export function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function encodeMimeHeaderUtf8(value: string): string {
  return `=?UTF-8?B?${encodeUtf8Base64(value)}?=`;
}

export function wrapBase6476(b64: string): string {
  const clean = b64.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 76) {
    lines.push(clean.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

export function buildBillEmailSubjectAndBody(data: BillPdfDocumentData): {
  subject: string;
  body: string;
} {
  const isReceipt = data.kind === 'RECEIPT';

  const subject = isReceipt
    ? `खानेपानी महसुल भुक्तानी रसिद (${data.receiptNo || data.billId}) — ${data.consumerName} [${data.billingMonthLabel}]`
    : `खानेपानी महसुल बिल (${data.billId}) — ${data.consumerName} [${data.billingMonthLabel}]`;

  const lines = isReceipt
    ? [
        `नमस्कार ${data.consumerName} ज्यू,`,
        '',
        `${data.organizationName} (${data.organizationAddress}) बाट तपाईंको खानेपानी महसुल भुक्तानीको आधिकारिक रसिद यसै इमेलमा PDF स्वरूपमा संलग्न गरिएको छ।`,
        '',
        `• रसिद नं.: ${data.receiptNo || data.billId}`,
        `• बिल नं.: ${data.billId}`,
        `• महिना / वडा: ${data.billingMonthLabel} · ${data.wardLabel}`,
        `• खपत युनिट: ${data.consumedUnitsText}`,
        `• भुक्तानी रकम: ${data.paidAmountText} (${data.paymentMethod || 'नगद'})`,
        `• भुक्तानी मिति: ${data.paymentDateLabel || '—'}`,
        ...(data.settledByBillId
          ? [`• मिलान विवरण: ${data.settledByBillId} मार्फत FIFO बक्यौता मिलान`]
          : []),
        '',
        'समयमै महसुल भुक्तानी गर्नुभएकोमा हार्दिक धन्यवाद।',
        data.organizationName,
      ]
    : [
        `नमस्कार ${data.consumerName} ज्यू,`,
        '',
        `${data.organizationName} (${data.organizationAddress}) बाट ${data.billingMonthLabel} को खानेपानी महसुल बिल यसै इमेलमा PDF स्वरूपमा संलग्न गरिएको छ।`,
        '',
        `• बिल नं.: ${data.billId}`,
        `• वडा / मिटर नं.: ${data.wardLabel} · ${data.meterNumber}`,
        `• खपत युनिट: ${data.consumedUnitsText}`,
        `• कुल तिर्नुपर्ने रकम: ${data.effectivePayableText}`,
        `• जारी मिति: ${data.issueDateLabel}`,
        '',
        'कृपया समयमै कार्यालय वा डिजिटल माध्यमबाट महसुल भुक्तानी गरिदिनुहुन अनुरोध छ।',
        data.organizationName,
      ];

  return { subject, body: lines.join('\n') };
}

export function buildGmailRawMimeMessage(params: {
  fromEmail: string;
  toEmails: string[];
  subject: string;
  textBody: string;
  pdfFileName: string;
  pdfBase64: string;
}): string {
  const cleanRecipients = params.toEmails.map((e) => e.trim()).filter(Boolean);
  if (cleanRecipients.length === 0) {
    throw new Error('कुनै मान्य प्रापक इमेल ठेगाना छैन।');
  }

  const boundary = `----=_ChuthaiWater_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const safeFileName = params.pdfFileName.replace(/[^a-zA-Z0-9._-]/g, '_');

  const mimeLines = [
    `From: ${params.fromEmail}`,
    `To: ${cleanRecipients.join(', ')}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase6476(encodeUtf8Base64(params.textBody)),
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeFileName}"`,
    `Content-Disposition: attachment; filename="${safeFileName}"`,
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase6476(params.pdfBase64),
    '',
    `--${boundary}--`,
  ];

  return toBase64Url(encodeUtf8Base64(mimeLines.join('\r\n')));
}

export type GmailRequiredAction = 'READING' | 'PAYMENT';

export function validateActiveGmailForAction(
  session: {
    email?: string | null;
    accessToken?: string | null;
    isExpired?: boolean;
  },
  action: GmailRequiredAction,
): string | null {
  const hasEmail = Boolean(session.email && session.email.trim());
  const hasToken = Boolean(session.accessToken && session.accessToken.trim());
  if (hasEmail && hasToken && !session.isExpired) {
    return null;
  }

  if (action === 'PAYMENT') {
    return session.isExpired
      ? 'स्वचालित Gmail सेवाको सत्र म्याद सकिएको छ। बिल भुक्तानी गर्नुअघि कृपया माथिबाट पुनः सक्रिय गर्नुहोस्।'
      : 'बिल भुक्तानी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले Gmail जडान वा सक्रिय गर्नुहोस्।';
  }

  return session.isExpired
    ? 'स्वचालित Gmail सेवाको सत्र म्याद सकिएको छ। मिटर रिडिङ सेभ गर्नुअघि कृपया माथिबाट पुनः सक्रिय गर्नुहोस्।'
    : 'मिटर रिडिङ सेभ गरी बिल जारी गर्न अनिवार्य रूपमा स्वचालित Gmail सेवा सक्रिय हुनुपर्छ। कृपया पहिले Gmail जडान वा सक्रिय गर्नुहोस्।';
}

