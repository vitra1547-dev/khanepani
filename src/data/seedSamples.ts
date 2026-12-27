import type {
  BillRecord,
  ConsumerRecord,
  JournalEntryRecord,
  MeterReadingRecord,
  Ward,
} from '../types/water';
import { buildBillGenerationJournal } from '../utils/accounting';
import { DEFAULT_TESTING_EMAILS_STRING } from '../utils/gmailMime';
import {
  buildDeterministicBillId,
  calculateWaterBill,
  parseBillingMonthParts,
} from '../utils/waterBilling';

export interface PaidSeedSettlement {
  bill: BillRecord;
  paymentDate: string;
  paidAt: string;
  paymentMethod: 'नगद';
  receiptNo: string;
}

export interface SeedPayload {
  consumers: ConsumerRecord[];
  readings: MeterReadingRecord[];
  bills: BillRecord[];
  journals: JournalEntryRecord[];
  paidSettlements: PaidSeedSettlement[];
}

/**
 * Explicit admin-triggered sample dataset (strictly `isSeed: true`, Ward 10 & 11 only).
 * NEVER invoked automatically on empty Firestore or offline new devices.
 */
export function buildExplicitSeedSamples(actorUid: string, nowIso: string): SeedPayload {
  const todayIso = nowIso.slice(0, 10);
  const sampleConsumers: Array<{
    id: string;
    code: string;
    name: string;
    meter: string;
    ward: Ward;
    address: string;
    phone: string;
    prev: number;
    curr: number;
    month: string;
    paid: boolean;
  }> = [
    {
      id: 'CUST001',
      code: 'CS-10-001',
      name: 'रामबहादुर धमला',
      meter: 'MTR-1001',
      ward: '10',
      address: 'सालबारी टोल, अर्जुनधारा-१०',
      phone: '9842611001',
      prev: 120,
      curr: 125, // 5 units -> mandatory रु. 150
      month: '2083-09',
      paid: true,
    },
    {
      id: 'CUST002',
      code: 'CS-10-002',
      name: 'सीतादेवी अधिकारी',
      meter: 'MTR-1002',
      ward: '10',
      address: 'चुथाई चोक, अर्जुनधारा-१०',
      phone: '9842611002',
      prev: 84,
      curr: 96, // 12 units -> रु. 150 + 6*25 = 300
      month: '2083-09',
      paid: false,
    },
    {
      id: 'CUST003',
      code: 'CS-10-003',
      name: 'हरीप्रसाद पौडेल',
      meter: 'MTR-1003',
      ward: '10',
      address: 'सामुदायिक वन नजिक, अर्जुनधारा-१०',
      phone: '9842611003',
      prev: 40,
      curr: 40, // 0 units -> mandatory रु. 150
      month: '2083-09',
      paid: false,
    },
    {
      id: 'CUST004',
      code: 'CS-11-001',
      name: 'गीताकुमारी न्यौपाने',
      meter: 'MTR-1101',
      ward: '11',
      address: 'सालबारी बजार, अर्जुनधारा-११',
      phone: '9842611101',
      prev: 210,
      curr: 224, // 14 units -> रु. 150 + 8*25 = 350
      month: '2083-09',
      paid: true,
    },
    {
      id: 'CUST005',
      code: 'CS-11-002',
      name: 'प्रकाश कुमार लिम्बु',
      meter: 'MTR-1102',
      ward: '11',
      address: 'नयाँ बस्ती, अर्जुनधारा-११',
      phone: '9842611102',
      prev: 65,
      curr: 73, // 8 units -> रु. 150 + 2*25 = 200
      month: '2083-09',
      paid: false,
    },
    {
      id: 'CUST006',
      code: 'CS-11-003',
      name: 'कमलादेवी घिमिरे',
      meter: 'MTR-1103',
      ward: '11',
      address: 'विद्यालय मार्ग, अर्जुनधारा-११',
      phone: '9842611103',
      prev: 150,
      curr: 168, // 18 units -> रु. 150 + 12*25 = 450
      month: '2083-08',
      paid: false,
    },
  ];

  const consumers: ConsumerRecord[] = [];
  const readings: MeterReadingRecord[] = [];
  const bills: BillRecord[] = [];
  const journals: JournalEntryRecord[] = [];
  const paidSettlements: PaidSeedSettlement[] = [];

  for (const row of sampleConsumers) {
    const consumer: ConsumerRecord = {
      id: row.id,
      consumerCode: row.code,
      name: row.name,
      meterNumber: row.meter,
      ward: row.ward,
      address: row.address,
      phone: row.phone,
      email: DEFAULT_TESTING_EMAILS_STRING,
      connectionDate: '2082-04-01',
      active: true,
      isSeed: true,
      isVoided: false,
      createdByUid: actorUid,
      createdAt: nowIso,
    };
    consumers.push(consumer);

    const { year, monthNum } = parseBillingMonthParts(row.month);
    const billId = buildDeterministicBillId(row.id, row.month);
    const readingId = `RD_${billId}`;
    const consumedUnits = row.curr - row.prev;
    const calc = calculateWaterBill(consumedUnits);

    const reading: MeterReadingRecord = {
      readingId,
      consumerId: row.id,
      consumerName: row.name,
      meterNumber: row.meter,
      ward: row.ward,
      billingMonth: row.month,
      readingDate: todayIso,
      previousReading: row.prev,
      currentReading: row.curr,
      consumedUnits,
      linkedBillNo: billId,
      isSeed: true,
      isVoided: false,
      createdByUid: actorUid,
      createdAt: nowIso,
    };
    readings.push(reading);

    // Always create bills initially as 'बाँकी' with paidAmount: 0 to satisfy strict create rules
    const bill: BillRecord = {
      billId,
      billNo: billId,
      linkedReadingId: readingId,
      readingId,
      consumerId: row.id,
      consumerName: row.name,
      meterNumber: row.meter,
      ward: row.ward,
      address: row.address,
      billingMonth: row.month,
      billingYear: year,
      billingMonthNum: monthNum,
      issueDate: todayIso,
      dueDate: todayIso,
      previousReading: row.prev,
      currentReading: row.curr,
      consumedUnits,
      minCharge: calc.minCharge,
      extraUnits: calc.extraUnits,
      extraCharge: calc.extraCharge,
      arrears: 0,
      arrearsUnits: 0,
      discount: 0,
      estimatedAmount: calc.estimatedAmount,
      totalPayable: calc.estimatedAmount,
      paidAmount: 0,
      status: 'बाँकी',
      printCount: 0,
      isLocked: true,
      isSeed: true,
      isVoided: false,
      createdByUid: actorUid,
      createdAt: nowIso,
    };
    bills.push(bill);
    journals.push(buildBillGenerationJournal(bill, actorUid, nowIso));

    if (row.paid) {
      paidSettlements.push({
        bill,
        paymentDate: todayIso,
        paidAt: nowIso,
        paymentMethod: 'नगद',
        receiptNo: `RCP-SEED-${row.id}`,
      });
    }
  }

  return { consumers, readings, bills, journals, paidSettlements };
}
