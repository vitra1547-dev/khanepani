import assert from 'node:assert/strict';
import test from 'node:test';
import type { BillAdjustmentRecord, BillRecord } from '../types/water.ts';
import {
  buildAdjustmentJournal,
  buildBankDepositJournal,
  buildBillGenerationJournal,
  buildExpenseWithTdsJournal,
  buildPaymentJournal,
  CHART_OF_ACCOUNTS,
  computeTrialBalance,
  isPeriodLocked,
} from './accounting.ts';

const sampleBill: BillRecord = {
  billId: 'CUST001_2083_09',
  billNo: 'B-208309-001',
  linkedReadingId: 'RDG001',
  readingId: 'RDG001',
  consumerId: 'CUST001',
  consumerName: 'राम थापा',
  meterNumber: 'M-101',
  ward: '10',
  address: 'अर्जुनधारा-१०',
  billingMonth: '2083-09',
  billingYear: '2083',
  billingMonthNum: '09',
  issueDate: '2026-12-26',
  dueDate: '2027-01-10',
  previousReading: 100,
  currentReading: 110,
  consumedUnits: 10,
  minCharge: 150,
  extraUnits: 4,
  extraCharge: 100,
  arrears: 150,
  arrearsUnits: 4,
  discount: 0,
  estimatedAmount: 250,
  totalPayable: 400,
  paidAmount: 0,
  status: 'बाँकी',
  printCount: 0,
  isLocked: true,
  isSeed: false,
  isVoided: false,
  createdByUid: 'u1',
  createdAt: '2026-12-26T08:00:00Z',
};

test('CHART_OF_ACCOUNTS contains all required accounts 1110-5410', () => {
  const codes = new Set(CHART_OF_ACCOUNTS.map((a) => a.code));
  for (const required of ['1110', '1120', '1130', '1210', '1220', '1310', '1410', '1490', '2110', '2120', '2210', '2310', '3110', '3210', '4110', '4120', '4210', '4310', '4410', '5110', '5120', '5130', '5210', '5310', '5410']) {
    assert.ok(codes.has(required), `Missing account code ${required}`);
  }
});

test('buildBillGenerationJournal posts CURRENT CHARGE only (never double-posts arrears)', () => {
  const je = buildBillGenerationJournal(sampleBill, 'u1', '2026-12-26T08:00:00Z');
  assert.equal(je.totalDebit, 250);
  assert.equal(je.totalCredit, 250);
  assert.equal(je.lines[0].accountCode, '1210'); // AR Ward 10
  assert.equal(je.lines[1].accountCode, '4110'); // Water Tariff W10
});

test('buildPaymentJournal applies FIFO arrears first and puts excess into 2110 Customer Advance', () => {
  const je = buildPaymentJournal(sampleBill, 450, 400, '2026-12-26', 'QR', 'RCP-10', 'u1', '2026-12-26T09:00:00Z');
  assert.equal(je.totalDebit, 450);
  assert.equal(je.totalCredit, 450);
  assert.equal(je.lines[0].accountCode, '1130'); // Digital/QR Clearing
  assert.ok(je.lines.some((l) => l.accountCode === '1210' && l.credit === 150)); // FIFO arrears
  assert.ok(je.lines.some((l) => l.accountCode === '1210' && l.credit === 250)); // Current charge
  assert.ok(je.lines.some((l) => l.accountCode === '2110' && l.credit === 50)); // Customer advance
});

test('buildAdjustmentJournal, buildExpenseWithTdsJournal, and buildBankDepositJournal stay balanced', () => {
  const adj: BillAdjustmentRecord = {
    id: 'ADJ1',
    billId: sampleBill.billId,
    consumerId: 'CUST001',
    consumerName: 'राम थापा',
    ward: '11',
    billingMonth: '2083-09',
    type: 'CREDIT_NOTE',
    amount: 50,
    reason: 'छुट',
    status: 'APPROVED',
    requestedByUid: 'op',
    requestedByEmail: 'op@t.com',
    approvedByUid: 'adm',
    createdAt: '2026-12-26T08:00:00Z',
  };
  const jeAdj = buildAdjustmentJournal(adj, '2026-12-26', 'adm', '2026-12-26T10:00:00Z');
  assert.equal(jeAdj.totalDebit, 50);
  assert.equal(jeAdj.totalCredit, 50);
  assert.equal(jeAdj.lines[0].accountCode, '4120');
  assert.equal(jeAdj.lines[1].accountCode, '1220');

  const jeExp = buildExpenseWithTdsJournal({
    id: 'EXP1',
    entryDate: '2026-12-26',
    billingMonth: '2083-09',
    expenseAccountCode: '5110',
    grossAmount: 10000,
    tdsAmount: 1500,
    settlementAccountCode: '1110',
    description: 'बिजुली बिल भुक्तानी',
    actorUid: 'u1',
    createdAt: '2026-12-26T11:00:00Z',
  });
  assert.equal(jeExp.totalDebit, 10000);
  assert.equal(jeExp.totalCredit, 10000);
  assert.ok(jeExp.lines.some((l) => l.accountCode === '2310' && l.credit === 1500));

  const jeDep = buildBankDepositJournal({
    id: 'DEP1',
    entryDate: '2026-12-26',
    billingMonth: '2083-09',
    amount: 5000,
    description: 'नगद बैंक जम्मा',
    actorUid: 'u1',
    createdAt: '2026-12-26T12:00:00Z',
  });
  assert.equal(jeDep.totalDebit, 5000);
  assert.equal(jeDep.totalCredit, 5000);

  const tb = computeTrialBalance([jeAdj, jeExp, jeDep]);
  assert.equal(tb.balanced, true);
  assert.equal(tb.totalDebit, tb.totalCredit);
  assert.equal(isPeriodLocked('2083-06', ['2083-06']), true);
  assert.equal(isPeriodLocked('2083-09', ['2083-06']), false);
});
