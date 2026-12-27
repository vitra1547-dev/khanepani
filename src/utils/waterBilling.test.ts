import assert from 'node:assert/strict';
import test from 'node:test';
import type { BillAdjustmentRecord, BillRecord, ConsumerRecord, MeterReadingRecord } from '../types/water.ts';
import { SK_PDF_CONSUMERS } from '../data/skConsumersImport.ts';
import {
  METER_CONDITION_OPTIONS,
  applyLaterPayment,
  auditOrphanAndSeedBills,
  buildBillPdfData,
  buildDeterministicBillId,
  buildQuickAmountOptions,
  calculateWaterBill,
  computeAgingReport,
  computeDailySummaryWithCap,
  computeEffectiveBillTotals,
  computeFifoPriorBillsToSettle,
  computeMonthlyBillPaymentSummary,
  computeReadingMonthStats,
  computeTenderChangeBreakdown,
  computeWardPendingSummary,
  filterValidLinkedBills,
  findSettlingParentBill,
  formatRupees,
  formatUnits,
  fromNepaliDigits,
  getConsumerPayableBills,
  getPreviousWaterReading,
  getPriorArrearsForConsumer,
  migrateRecordsToArjundharaWards,
  parseBulkConsumerRows,
  searchConsumersForReading,
  toNepaliDigits,
  updateExistingReadingAndBill,
  validateBackupPayload,
  validateMeterReading,
} from './waterBilling.ts';

function makeConsumer(id: string, ward: '10' | '11' = '10'): ConsumerRecord {
  return {
    id,
    consumerCode: id,
    name: `उपभोक्ता ${id}`,
    meterNumber: `M-${id}`,
    ward,
    address: `अर्जुनधारा-${ward}`,
    phone: '९८४१०००००१',
    connectionDate: '2025-01-01',
    active: true,
    isSeed: false,
    isVoided: false,
    createdByUid: 'u1',
    createdAt: '2025-01-01T00:00:00.000Z',
  };
}

function makeReading(readingId: string, consumerId: string, billingMonth: string, prev: number, curr: number, ward: '10' | '11' = '10', readingDate = '2026-12-26'): MeterReadingRecord {
  const billId = buildDeterministicBillId(consumerId, billingMonth);
  return {
    readingId,
    consumerId,
    consumerName: `उपभोक्ता ${consumerId}`,
    meterNumber: `M-${consumerId}`,
    ward,
    billingMonth,
    readingDate,
    previousReading: prev,
    currentReading: curr,
    consumedUnits: curr - prev,
    linkedBillNo: billId,
    isSeed: false,
    isVoided: false,
    createdByUid: 'u1',
    createdAt: `${readingDate}T08:00:00.000Z`,
  };
}

function makeBill(
  consumerId: string,
  billingMonth: string,
  readingId: string,
  units: number,
  arrears = 0,
  arrearsUnits = 0,
  ward: '10' | '11' = '10',
  overrides: Partial<BillRecord> = {},
): BillRecord {
  const billId = buildDeterministicBillId(consumerId, billingMonth);
  const [year, month] = billingMonth.split('-');
  const calc = calculateWaterBill(units);
  return {
    billId,
    billNo: `B-${year}${month}-${consumerId}`,
    linkedReadingId: readingId,
    readingId,
    consumerId,
    consumerName: `उपभोक्ता ${consumerId}`,
    meterNumber: `M-${consumerId}`,
    ward,
    address: `अर्जुनधारा-${ward}`,
    billingMonth,
    billingYear: year,
    billingMonthNum: month,
    issueDate: '2026-12-26',
    dueDate: '2027-01-10',
    previousReading: 100,
    currentReading: 100 + units,
    consumedUnits: units,
    minCharge: calc.minCharge,
    extraUnits: calc.extraUnits,
    extraCharge: calc.extraCharge,
    arrears,
    arrearsUnits,
    discount: 0,
    estimatedAmount: calc.estimatedAmount,
    totalPayable: calc.estimatedAmount + arrears,
    paidAmount: 0,
    status: 'बाँकी',
    printCount: 0,
    isLocked: true,
    isSeed: false,
    isVoided: false,
    createdByUid: 'u1',
    createdAt: '2026-12-26T08:00:00.000Z',
    ...overrides,
  };
}

test('calculateWaterBill charges mandatory minimum रु. 150 for 0..6 units and रु. 25/unit above 6', () => {
  for (const u of [0, 1, 3, 6]) {
    const r = calculateWaterBill(u);
    assert.equal(r.minCharge, 150);
    assert.equal(r.extraUnits, 0);
    assert.equal(r.extraCharge, 0);
    assert.equal(r.estimatedAmount, 150);
  }
  const r10 = calculateWaterBill(10);
  assert.equal(r10.extraUnits, 4);
  assert.equal(r10.extraCharge, 100);
  assert.equal(r10.estimatedAmount, 250);
});

test('buildDeterministicBillId produces {consumerId}_{year}_{month}', () => {
  assert.equal(buildDeterministicBillId('CUST001', '2083-09'), 'CUST001_2083_09');
  assert.equal(buildDeterministicBillId('C12', '2083-04'), 'C12_2083_04');
});

test('validateMeterReading immediately blocks lower-than-previous or negative values', () => {
  assert.ok(validateMeterReading(100, 99) !== null);
  assert.ok(validateMeterReading(0, -1) !== null);
  assert.equal(validateMeterReading(100, 100), null);
  assert.equal(validateMeterReading(100, 108), null);
});

test('filterValidLinkedBills rejects orphan, voided reading, and mismatched linkedBillNo bills', () => {
  const r1 = makeReading('R1', 'C1', '2083-09', 100, 110);
  const rVoid = { ...makeReading('R2', 'C2', '2083-09', 50, 60), isVoided: true };
  const rWrongBackLink = { ...makeReading('R3', 'C3', '2083-09', 20, 26), linkedBillNo: 'OTHER_BILL' };
  const validBill = makeBill('C1', '2083-09', 'R1', 10);
  const orphanBill = makeBill('C2', '2083-09', 'R_MISSING', 8);
  const mismatchUnits = makeBill('C1', '2083-09', 'R1', 12);
  const voidedReadingBill = makeBill('C2', '2083-09', 'R2', 10);
  const badBackLinkBill = makeBill('C3', '2083-09', 'R3', 6);

  const filtered = filterValidLinkedBills(
    [validBill, orphanBill, mismatchUnits, voidedReadingBill, badBackLinkBill],
    [r1, rVoid, rWrongBackLink],
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].billId, validBill.billId);
});

test('applyLaterPayment enforces FIFO lock and Single Payment Lock; computeFifoPriorBillsToSettle selects prior unpaid bills', () => {
  const priorBill = makeBill('C1', '2083-08', 'R0', 6, 0, 0, '10'); // 150
  const bill = makeBill('C1', '2083-09', 'R1', 10, 150, 6); // current=250, arrears=150, totalPayable=400
  const adjustments: BillAdjustmentRecord[] = [
    {
      id: 'ADJ1',
      billId: bill.billId,
      consumerId: 'C1',
      consumerName: 'C1',
      ward: '10',
      billingMonth: '2083-09',
      type: 'CREDIT_NOTE',
      amount: 50,
      reason: 'छुट',
      status: 'APPROVED',
      requestedByUid: 'op1',
      requestedByEmail: 'op@test.com',
      approvedByUid: 'admin1',
      createdAt: '2026-12-26T09:00:00.000Z',
    },
  ];

  // Missing paymentDate blocked
  assert.equal(applyLaterPayment(bill, adjustments, '', '2026-12-26T10:00:00.000Z', 'नगद', 'RCP-1').ok, false);

  // Bill already settled via FIFO blocked
  const fifoSettledPrior: BillRecord = { ...priorBill, settledByBillId: bill.billId, settledAt: '2026-12-26T10:00:00.000Z' };
  const fifoBlocked = applyLaterPayment(fifoSettledPrior, [], '2026-12-27', '2026-12-27T10:00:00.000Z', 'नगद', 'RCP-X');
  assert.equal(fifoBlocked.ok, false);
  assert.equal(computeEffectiveBillTotals(fifoSettledPrior, []).remainingDue, 0);

  // Compute FIFO prior bills covered by payment
  const toSettle = computeFifoPriorBillsToSettle(bill, [priorBill, bill], [], 400);
  assert.equal(toSettle.length, 1);
  assert.equal(toSettle[0].billId, priorBill.billId);

  const res = applyLaterPayment(bill, adjustments, '2026-12-26', '2026-12-26T10:00:00.000Z', 'नगद', 'RCP-1');
  assert.equal(res.ok, true);
  assert.ok(res.updatedBill);
  assert.equal(res.updatedBill.estimatedAmount, 250); // NEVER overwritten by totalPayable!
  assert.equal(res.updatedBill.settledAmount, 350); // 250 + 150 - 50
  assert.equal(res.updatedBill.paidAmount, 350);
  assert.equal(res.updatedBill.status, 'बुझाइएको');
  assert.equal(res.updatedBill.paymentDate, '2026-12-26');

  // Legacy implicit cover detection & Single Payment Lock
  assert.equal(findSettlingParentBill(priorBill, [priorBill, res.updatedBill])?.billId, bill.billId);
  assert.equal(getPriorArrearsForConsumer([priorBill, res.updatedBill], [], 'C1', '2083-10').arrearsAmount, 0);

  const second = applyLaterPayment(res.updatedBill, adjustments, '2026-12-27', '2026-12-27T10:00:00.000Z', 'नगद', 'RCP-2');
  assert.equal(second.ok, false);
});

test('updateExistingReadingAndBill blocks locked bills and preserves estimatedAmount when unlocked', () => {
  const reading = makeReading('R1', 'C1', '2083-09', 100, 108);
  const locked = makeBill('C1', '2083-09', 'R1', 8, 150, 3, '10', { isLocked: true });
  assert.equal(updateExistingReadingAndBill(reading, locked, 112).ok, false);

  const unlocked = makeBill('C1', '2083-09', 'R1', 8, 150, 3, '10', { isLocked: false });
  const res = updateExistingReadingAndBill(reading, unlocked, 112);
  assert.equal(res.ok, true);
  assert.equal(res.bill?.estimatedAmount, 300); // 150 + 6*25
  assert.equal(res.bill?.totalPayable, 450); // 300 + 150 arrears
});

test('computeReadingMonthStats avoids double-counting linked arrears, subtracts discount, and applies approved adjustments', () => {
  const c1 = makeConsumer('C1', '10');
  const c2 = makeConsumer('C2', '11');
  const r1 = makeReading('R1', 'C1', '2083-09', 100, 110, '10');
  const b1 = makeBill('C1', '2083-09', 'R1', 10, 150, 5, '10', { discount: 10 });
  const adjs: BillAdjustmentRecord[] = [
    {
      id: 'A1',
      billId: b1.billId,
      consumerId: 'C1',
      consumerName: 'C1',
      ward: '10',
      billingMonth: '2083-09',
      type: 'CREDIT_NOTE',
      amount: 25,
      reason: 'सुधार',
      status: 'APPROVED',
      requestedByUid: 'u1',
      requestedByEmail: 'u1@t.com',
      approvedByUid: 'u2',
      createdAt: '2026-12-26T08:00:00.000Z',
    },
  ];
  const stats = computeReadingMonthStats([c1, c2], [r1], [b1], adjs, '2083-09');
  assert.equal(stats.totalHouseholds, 2);
  assert.equal(stats.readOrBilledHouseholds, 1);
  assert.equal(stats.remainingHouseholds, 1);
  assert.equal(stats.totalConsumedUnits, 10);
  assert.equal(stats.currentMonthCharge, 250);
  assert.equal(stats.previousArrearsAmount, 150);
  assert.equal(stats.previousArrearsUnits, 5);
  assert.equal(stats.totalDiscount, 10);
  assert.equal(stats.approvedCreditNotes, 25);
  assert.equal(stats.totalCollectibleAmount, 365); // 250 + 150 - 10 - 25
});

test('computeDailySummaryWithCap strictly filters by active billingMonth so same-date seed readings never inflate readingsCount', () => {
  // 2 readings in 2083-10 on 2026-12-27 (CUST003: 10u, CUST004: 6u) + 2 seed readings in 2083-09 stamped same date
  const rSeed1 = makeReading('RD_CUST001_2083_09', 'CUST001', '2083-09', 120, 125, '10', '2026-12-27');
  const rSeed2 = makeReading('RD_CUST002_2083_09', 'CUST002', '2083-09', 84, 96, '10', '2026-12-27');
  const rMagh3 = makeReading('RD_CUST003_2083_10', 'CUST003', '2083-10', 40, 50, '10', '2026-12-27');
  const rMagh4 = makeReading('RD_CUST004_2083_10', 'CUST004', '2083-10', 224, 230, '11', '2026-12-27');

  const bSeed1 = makeBill('CUST001', '2083-09', 'RD_CUST001_2083_09', 5, 0, 0, '10', { issueDate: '2026-12-27' });
  const bMagh3 = makeBill('CUST003', '2083-10', 'RD_CUST003_2083_10', 10, 150, 0, '10', {
    issueDate: '2026-12-27',
    status: 'बुझाइएको',
    paidAmount: 400,
    settledAmount: 400,
    paymentDate: '2026-12-27',
    paidAt: '2026-12-27T10:00:00Z',
  });
  const bMagh4 = makeBill('CUST004', '2083-10', 'RD_CUST004_2083_10', 6, 350, 14, '11', {
    issueDate: '2026-12-27',
    status: 'बुझाइएको',
    paidAmount: 500,
    settledAmount: 500,
    paymentDate: '2026-12-27',
    paidAt: '2026-12-27T11:00:00Z',
  });
  const oldPaid = makeBill('CUST006', '2083-08', 'RD_CUST006_2083_08', 6, 0, 0, '11', {
    issueDate: '2026-11-26',
    status: 'बुझाइएको',
    paidAmount: 150,
    paymentDate: '2026-12-27',
    paidAt: '2026-12-27T12:00:00Z',
  });

  const cap = {
    billingMonth: '2083-10',
    consumedUnits: 16,
    billedAmount: 400,
    arrearsAmount: 500,
    collectibleAmount: 900,
    collectedAmount: 900,
    currentMonthCollected: 400,
  };
  const summary = computeDailySummaryWithCap(
    '2026-12-27',
    [rSeed1, rSeed2, rMagh3, rMagh4],
    [bSeed1, bMagh3, bMagh4, oldPaid],
    [],
    cap,
  );

  assert.equal(summary.readingsCount, 2); // Strictly 2, NEVER 4/8!
  assert.equal(summary.consumedUnits, 16);
  assert.equal(summary.billedAmount, 400);
  assert.equal(summary.dayArrearsAmount, 500);
  assert.equal(summary.dayCollectibleAmount, 900);
  assert.equal(summary.collectedCurrentMonthAmount, 400);
  assert.equal(summary.collectedArrearsInMonthAmount, 500);
  assert.equal(summary.laterCollectedAmount, 150);
  assert.equal(summary.collectedTodayAmount, 1050);
  assert.equal(summary.cappedCollectedAmount, 900); // NOT reduced by oldPaid!
  assert.equal(summary.capApplied, false);

  // Ward filter scoping works too
  const w10Only = computeDailySummaryWithCap(
    '2026-12-27',
    [rSeed1, rSeed2, rMagh3, rMagh4],
    [bSeed1, bMagh3, bMagh4, oldPaid],
    [],
    { ...cap, consumedUnits: 10, billedAmount: 250, arrearsAmount: 150, collectibleAmount: 400, collectedAmount: 400 },
    '10',
  );
  assert.equal(w10Only.readingsCount, 1);
  assert.equal(w10Only.consumedUnits, 10);
  assert.equal(w10Only.dayCollectibleAmount, 400);
});

test('migrateRecordsToArjundharaWards and validateBackupPayload preserve raw paidAmount without resetting', () => {
  const c = { ...makeConsumer('C1', '10'), ward: '04' as '10' };
  const r = makeReading('RD_C1_2083_09', 'C1', '2083-09', 10, 20, '10');
  const b = makeBill('C1', '2083-09', 'RD_C1_2083_09', 10, 150, 4, '10', { paidAmount: 225, status: 'बुझाइएको' });

  const migrated = migrateRecordsToArjundharaWards([c], [b]);
  assert.equal(migrated.consumers[0].ward, '10');
  assert.equal(migrated.bills[0].paidAmount, 225); // NEVER reset to 400 or 250!

  const check = validateBackupPayload({ consumers: migrated.consumers, readings: [r], bills: migrated.bills, adjustments: [] });
  assert.equal(check.ok, true);
});

test('computeEffectiveBillTotals, computeAgingReport, and auditOrphanAndSeedBills detect orphans, mismatched links, and duplicates', () => {
  const c1 = makeConsumer('C1', '10');
  const r1 = makeReading('R1', 'C1', '2083-06', 10, 18, '10', '2026-09-01');
  const r1Dup = makeReading('R1_DUP', 'C1', '2083-06', 10, 18, '10', '2026-09-02');
  const oldUnpaid = makeBill('C1', '2083-06', 'R1', 8, 0, 0, '10', { issueDate: '2026-09-01', isSeed: true });
  const fifoSettled = makeBill('C2', '2083-06', 'R_NONE', 6, 0, 0, '10', {
    issueDate: '2026-09-01',
    settledByBillId: 'C2_2083_07',
  });
  const orphan = makeBill('C9', '2083-09', 'R_NOPE', 6);

  const eff = computeEffectiveBillTotals(oldUnpaid, []);
  assert.equal(eff.remainingDue, 200);

  const aging = computeAgingReport([oldUnpaid, fifoSettled], [], '2026-12-26');
  assert.equal(aging.length, 1); // fifoSettled is excluded from Aging!
  assert.equal(aging[0].over90, 200);

  const audit = auditOrphanAndSeedBills([c1], [r1, r1Dup], [oldUnpaid, orphan]);
  assert.equal(audit.seedBillsCount, 1);
  assert.equal(audit.orphanBills.length, 1);
  assert.equal(audit.mismatchedLinks.length, 1);
  assert.equal(audit.duplicateReadings.length, 1);
  assert.deepEqual(audit.duplicateReadings[0].ids, ['R1', 'R1_DUP']);
  assert.equal(audit.unlinkedReadings.length, 1); // R1_DUP doesn't have matching bill pointing back
});

test('Nepali formatting helpers output Devanagari numerals and रु.', () => {
  assert.equal(toNepaliDigits(150), '१५०');
  assert.equal(fromNepaliDigits('१२१'), '121');
  assert.equal(formatRupees(150), 'रु. १५०');
  assert.equal(formatUnits(6), '६ युनिट');
});

test('SK_PDF_CONSUMERS contains 100 valid unique households and initialReading feeds getPreviousWaterReading', () => {
  assert.equal(SK_PDF_CONSUMERS.length, 100);
  const codes = new Set(SK_PDF_CONSUMERS.map((c) => c.consumerCode));
  const meters = new Set(SK_PDF_CONSUMERS.map((c) => c.meterNumber));
  assert.equal(codes.size, 100);
  assert.equal(meters.size, 100);
  assert.equal(SK_PDF_CONSUMERS[0].consumerCode, 'SK-0001');
  assert.equal(SK_PDF_CONSUMERS[0].initialReading, 121);
  assert.equal(SK_PDF_CONSUMERS[99].consumerCode, 'SK-0100');
  assert.equal(SK_PDF_CONSUMERS[99].initialReading, 565);

  // Without prior readings, getPreviousWaterReading uses initialReading; once read, uses latest reading
  assert.equal(getPreviousWaterReading([], 'SK-0001', SK_PDF_CONSUMERS[0].initialReading), 121);
  const r1 = makeReading('RD_SK-0001_2083_10', 'SK-0001', '2083-10', 121, 130);
  assert.equal(getPreviousWaterReading([r1], 'SK-0001', 121), 130);
});

test('parseBulkConsumerRows parses Nepali digits and ward strings accurately', () => {
  const sample = [
    'ग्राहक नं.,उपभोक्ताको नाम,फोन,वडा/ठेगाना,मिटर नं.,अघिल्लो युनिट',
    'SK-0001,राम बहादुर थापा,9842100000,अर्जुनधारा-१०,M-2001,१२१',
    'SK-0002\tसीता देवी अधिकारी\t९८४२११९४३७\tअर्जुनधारा-११\tM-2002\t२२५',
    'SK-BAD,अवैध वडा,9800000000,अर्जुनधारा-०५,M-9999,10',
  ].join('\n');
  const res = parseBulkConsumerRows(sample);
  assert.equal(res.rows.length, 2);
  assert.equal(res.errors.length, 1);
  assert.equal(res.rows[0].ward, '10');
  assert.equal(res.rows[0].initialReading, 121);
  assert.equal(res.rows[1].ward, '11');
  assert.equal(res.rows[1].phone, '9842119437');
  assert.equal(res.rows[1].initialReading, 225);
});

test('computeWardPendingSummary calculates Ward 10, Ward 11, and All Wards remaining counts', () => {
  const c1 = { ...makeConsumer('SK-0001', '10'), consumerCode: 'SK-0001', meterNumber: 'M-2001', name: 'राम बहादुर थापा' };
  const c2 = { ...makeConsumer('SK-0002', '11'), consumerCode: 'SK-0002', meterNumber: 'M-2002', name: 'सीता देवी अधिकारी' };
  const c3 = { ...makeConsumer('SK-0003', '10'), consumerCode: 'SK-0003', meterNumber: 'M-2003', name: 'हरि प्रसाद भट्टराई' };
  const r1 = makeReading('RD_SK-0001_2083_10', 'SK-0001', '2083-10', 121, 130, '10');
  const b1 = makeBill('SK-0001', '2083-10', 'RD_SK-0001_2083_10', 9, 0, 0, '10');

  const summary = computeWardPendingSummary([c1, c2, c3], [r1], [b1], '2083-10');
  assert.deepEqual(summary.ward10, { total: 2, billed: 1, remaining: 1 });
  assert.deepEqual(summary.ward11, { total: 1, billed: 0, remaining: 1 });
  assert.deepEqual(summary.all, { total: 3, billed: 1, remaining: 2 });
  assert.equal(summary.billedConsumerIds.has('SK-0001'), true);
  assert.equal(summary.billedConsumerIds.has('SK-0002'), false);
});

test('searchConsumersForReading matches Nepali name, consumer code, meter number, Nepali digits, and pending filter', () => {
  const c1 = { ...makeConsumer('SK-0001', '10'), consumerCode: 'SK-0001', meterNumber: 'M-2001', name: 'राम बहादुर थापा' };
  const c2 = { ...makeConsumer('SK-0002', '11'), consumerCode: 'SK-0002', meterNumber: 'M-2002', name: 'सीता देवी अधिकारी' };
  const c3 = { ...makeConsumer('SK-0003', '10'), consumerCode: 'SK-0003', meterNumber: 'M-2003', name: 'हरि प्रसाद भट्टराई' };
  const billedSet = new Set(['SK-0001']);

  assert.equal(searchConsumersForReading([c1, c2, c3], 'SK-0001', 'all')[0].id, 'SK-0001');
  assert.equal(searchConsumersForReading([c1, c2, c3], 'M-2002', 'all')[0].id, 'SK-0002');
  assert.equal(searchConsumersForReading([c1, c2, c3], '०००३', 'all')[0].id, 'SK-0003');
  assert.equal(searchConsumersForReading([c1, c2, c3], 'सीता', 'all')[0].id, 'SK-0002');
  assert.equal(searchConsumersForReading([c1, c2, c3], 'सीता', '10').length, 0);

  const pendingOnly = searchConsumersForReading([c1, c2, c3], '', '10', {
    onlyPending: true,
    billedConsumerIds: billedSet,
  });
  assert.deepEqual(pendingOnly.map((c) => c.id), ['SK-0003']);
  assert.deepEqual(METER_CONDITION_OPTIONS, [
    'सामान्य',
    'घर बन्द/ताला लागेको',
    'कुकुर छोडिएको',
    'मिटर बिग्रिएको',
  ]);
});

test('computeMonthlyBillPaymentSummary accurately splits paid/unpaid counts, current vs arrears collection, and rate', () => {
  const c1 = makeConsumer('C1', '10');
  const c2 = makeConsumer('C2', '10');
  const c3 = makeConsumer('C3', '11');
  const r1 = makeReading('R1', 'C1', '2083-10', 10, 20, '10');
  const r2 = makeReading('R2', 'C2', '2083-10', 5, 11, '10');
  const b1Paid = makeBill('C1', '2083-10', 'R1', 10, 150, 0, '10', {
    status: 'बुझाइएको',
    paidAmount: 400,
    settledAmount: 400,
    paymentDate: '2026-12-26',
    paidAt: '2026-12-26T10:00:00.000Z',
    receiptNo: 'RCP-1001',
  });
  const b2Unpaid = makeBill('C2', '2083-10', 'R2', 6, 0, 0, '10');

  const summary = computeMonthlyBillPaymentSummary([c1, c2, c3], [r1, r2], [b1Paid, b2Unpaid], [], '2083-10', '10');
  assert.equal(summary.totalHouseholds, 2);
  assert.equal(summary.billedHouseholds, 2);
  assert.equal(summary.paidBillsCount, 1);
  assert.equal(summary.unpaidBillsCount, 1);
  assert.equal(summary.currentMonthCharge, 400); // 250 + 150
  assert.equal(summary.previousArrearsAmount, 150);
  assert.equal(summary.totalCollectibleAmount, 550);
  assert.equal(summary.collectedAmount, 400);
  assert.equal(summary.collectedArrearsAmount, 150);
  assert.equal(summary.currentMonthCollected, 250);
  assert.equal(summary.pendingAmount, 150);
  assert.equal(summary.collectionRatePercent, 73);
});

test('buildBillPdfData produces distinct pre-payment BILL and post-payment RECEIPT payloads', () => {
  const paidBill = makeBill('SK-0001', '2083-10', 'RD_SK-0001_2083_10', 10, 150, 0, '10', {
    status: 'बुझाइएको',
    paidAmount: 400,
    settledAmount: 400,
    paymentDate: '2026-12-26',
    paymentMethod: 'नगद',
    receiptNo: 'RCP-2026-01',
    printCount: 1,
  });

  const preBill = buildBillPdfData({ bill: paidBill, adjustments: [], kind: 'BILL' });
  assert.equal(preBill.filename, 'BILL_SK-0001_2083_10.pdf');
  assert.equal(preBill.receiptNo, undefined);
  assert.equal(preBill.paidAmountText, 'रु. ०');
  assert.equal(preBill.isDuplicateCopy, false);

  const receipt = buildBillPdfData({ bill: paidBill, adjustments: [], kind: 'RECEIPT' });
  assert.equal(receipt.filename, 'RECEIPT_RCP-2026-01.pdf');
  assert.equal(receipt.receiptNo, 'RCP-2026-01');
  assert.equal(receipt.paidAmountText, 'रु. ४००');
  assert.equal(receipt.isDuplicateCopy, true);
});

test('computeTenderChangeBreakdown, buildQuickAmountOptions, and getConsumerPayableBills work accurately', () => {
  const exact = computeTenderChangeBreakdown(375, 375);
  assert.equal(exact.isSufficient, true);
  assert.equal(exact.changeReturnAmount, 0);
  assert.equal(exact.remainingDueAmount, 0);

  const overpaid = computeTenderChangeBreakdown(375, 500);
  assert.equal(overpaid.isSufficient, true);
  assert.equal(overpaid.changeReturnAmount, 125);
  assert.equal(overpaid.remainingDueAmount, 0);

  const underpaid = computeTenderChangeBreakdown(375, 200);
  assert.equal(underpaid.isSufficient, false);
  assert.equal(underpaid.changeReturnAmount, 0);
  assert.equal(underpaid.remainingDueAmount, 175);

  assert.deepEqual(buildQuickAmountOptions(175), [175, 200, 300, 500]);
  assert.deepEqual(buildQuickAmountOptions(500), [500, 1000, 1500, 2000]);

  const bOld = makeBill('SK-0001', '2083-08', 'RD_1', 6, 150, 0, '10', { status: 'बाँकी' });
  const bNew = makeBill('SK-0001', '2083-09', 'RD_2', 8, 200, 150, '10', { status: 'बाँकी' });
  const bPaid = makeBill('SK-0001', '2083-07', 'RD_0', 6, 150, 0, '10', { status: 'बुझाइएको', paidAmount: 150 });
  const payable = getConsumerPayableBills([bOld, bNew, bPaid], 'SK-0001');
  assert.equal(payable.length, 2);
  assert.equal(payable[0].billingMonth, '2083-09');
});




