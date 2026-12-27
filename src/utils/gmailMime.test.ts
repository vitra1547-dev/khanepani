import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExplicitSeedSamples } from '../data/seedSamples.ts';
import { SK_PDF_CONSUMERS } from '../data/skConsumersImport.ts';
import type { BillPdfDocumentData } from '../types/water.ts';
import {
  DEFAULT_TESTING_EMAILS_STRING,
  TESTING_CONSUMER_EMAILS,
  buildBillEmailSubjectAndBody,
  buildGmailRawMimeMessage,
  formatConsumerEmailString,
  parseConsumerEmailList,
  validateActiveGmailForAction,
} from './gmailMime.ts';

function decodeBase64UrlToUtf8(b64url: string): string {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

test('All 106 consumers (100 SK + 6 seed) include the 4 required testing email addresses', () => {
  const expected = [
    'ytre39616@gmail.com',
    'vitra1547@gmail.com',
    'd75642466@gmail.com',
    'd78914032@gmail.com',
  ];
  assert.deepEqual([...TESTING_CONSUMER_EMAILS], expected);
  assert.equal(SK_PDF_CONSUMERS.length, 100);

  for (const c of SK_PDF_CONSUMERS) {
    const parsed = parseConsumerEmailList(c.email);
    for (const email of expected) {
      assert.equal(parsed.includes(email), true, `${c.consumerCode} missing ${email}`);
    }
  }

  const seed = buildExplicitSeedSamples('admin1', '2026-12-26T00:00:00.000Z');
  assert.equal(seed.consumers.length, 6);
  for (const c of seed.consumers) {
    const parsed = parseConsumerEmailList(c.email);
    for (const email of expected) {
      assert.equal(parsed.includes(email), true, `${c.id} missing ${email}`);
    }
  }
});

test('parseConsumerEmailList and formatConsumerEmailString deduplicate and strip invalid entries', () => {
  const parsed = parseConsumerEmailList(
    ' d78914032@gmail.com, invalid-email ; D78914032@GMAIL.COM\nvitra1547@gmail.com ',
  );
  assert.deepEqual(parsed, ['d78914032@gmail.com', 'vitra1547@gmail.com']);
  assert.equal(formatConsumerEmailString(DEFAULT_TESTING_EMAILS_STRING), DEFAULT_TESTING_EMAILS_STRING);
});

test('buildBillEmailSubjectAndBody creates distinct Nepali messages for BILL and RECEIPT', () => {
  const baseData: BillPdfDocumentData = {
    kind: 'BILL',
    filename: 'BILL_SK-0001_2083_10.pdf',
    organizationName: 'चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति',
    organizationAddress: 'अर्जुनधारा न.पा-१० र ११, (झापा)',
    documentTitle: 'खानेपानी महसुल बिल',
    documentBadge: 'भुक्तानी हुनुअगाडिको बिल',
    billId: 'SK-0001_2083_10',
    billingMonthLabel: 'माघ २०८३',
    issueDateLabel: '२०८३-१०-०१',
    consumerName: 'राम बहादुर थापा',
    consumerId: 'SK-0001',
    wardLabel: 'वडा नं. १०',
    meterNumber: 'M-2001',
    address: 'अर्जुनधारा-१०',
    previousReadingText: '१२१ युनिट',
    currentReadingText: '१३१ युनिट',
    consumedUnitsText: '१० युनिट',
    feeRows: [],
    effectivePayableText: 'रु. २५०',
    paidAmountText: 'रु. ०',
    statusText: 'बाँकी',
    isDuplicateCopy: false,
    printCount: 0,
  };

  const billMsg = buildBillEmailSubjectAndBody(baseData);
  assert.equal(billMsg.subject.includes('खानेपानी महसुल बिल'), true);
  assert.equal(billMsg.body.includes('कुल तिर्नुपर्ने रकम: रु. २५०'), true);

  const receiptMsg = buildBillEmailSubjectAndBody({
    ...baseData,
    kind: 'RECEIPT',
    filename: 'RECEIPT_RCP-01.pdf',
    receiptNo: 'RCP-01',
    paidAmountText: 'रु. २५०',
    paymentDateLabel: '२०८३-१०-०२',
    paymentMethod: 'नगद',
  });
  assert.equal(receiptMsg.subject.includes('खानेपानी महसुल भुक्तानी रसिद'), true);
  assert.equal(receiptMsg.body.includes('रसिद नं.: RCP-01'), true);
  assert.equal(receiptMsg.body.includes('भुक्तानी रकम: रु. २५०'), true);
});

test('buildGmailRawMimeMessage encodes RFC 2822 UTF-8 MIME + PDF attachment as valid base64url', () => {
  const samplePdfBytes = Buffer.from('%PDF-1.4\n%MockPDF\n').toString('base64');
  const raw = buildGmailRawMimeMessage({
    fromEmail: 'khanepani.chuthaisalbari@gmail.com',
    toEmails: [...TESTING_CONSUMER_EMAILS],
    subject: 'खानेपानी महसुल बिल — राम बहादुर थापा',
    textBody: 'नमस्कार,\nतपाईंको बिल संलग्न छ।',
    pdfFileName: 'BILL_SK-0001_2083_10.pdf',
    pdfBase64: samplePdfBytes,
  });

  assert.equal(/^[A-Za-z0-9_-]+$/.test(raw), true);
  const decoded = decodeBase64UrlToUtf8(raw);
  assert.equal(decoded.includes('From: khanepani.chuthaisalbari@gmail.com\r\n'), true);
  assert.equal(decoded.includes(`To: ${DEFAULT_TESTING_EMAILS_STRING}\r\n`), true);
  assert.equal(decoded.includes('Subject: =?UTF-8?B?'), true);
  assert.equal(decoded.includes('Content-Type: application/pdf; name="BILL_SK-0001_2083_10.pdf"'), true);
  assert.equal(decoded.includes(samplePdfBytes), true);
});

test('validateActiveGmailForAction enforces active non-expired Gmail session for reading and payment', () => {
  assert.equal(
    validateActiveGmailForAction(
      { email: 'khanepani.chuthaisalbari@gmail.com', accessToken: 'ya29.valid', isExpired: false },
      'READING',
    ),
    null,
  );
  assert.equal(
    validateActiveGmailForAction(
      { email: 'khanepani.chuthaisalbari@gmail.com', accessToken: 'ya29.valid', isExpired: false },
      'PAYMENT',
    ),
    null,
  );

  const disconnectedReading = validateActiveGmailForAction(
    { email: null, accessToken: null, isExpired: false },
    'READING',
  );
  assert.equal(typeof disconnectedReading, 'string');
  assert.equal(disconnectedReading?.includes('मिटर रिडिङ'), true);

  const missingTokenPayment = validateActiveGmailForAction(
    { email: 'khanepani.chuthaisalbari@gmail.com', accessToken: '', isExpired: false },
    'PAYMENT',
  );
  assert.equal(typeof missingTokenPayment, 'string');
  assert.equal(missingTokenPayment?.includes('बिल भुक्तानी'), true);

  const expiredReading = validateActiveGmailForAction(
    { email: 'khanepani.chuthaisalbari@gmail.com', accessToken: 'ya29.stale', isExpired: true },
    'READING',
  );
  assert.equal(expiredReading?.includes('म्याद सकिएको'), true);

  const expiredPayment = validateActiveGmailForAction(
    { email: 'khanepani.chuthaisalbari@gmail.com', accessToken: null, isExpired: true },
    'PAYMENT',
  );
  assert.equal(expiredPayment?.includes('म्याद सकिएको'), true);
});

