import type {
  BillAdjustmentRecord,
  BillRecord,
  ChartOfAccount,
  JournalEntryRecord,
  JournalLine,
  PaymentMethod,
  Ward,
} from '../types/water';

/**
 * Exact Chart of Accounts requested by
 * चुथाई सालबारी खानेपानी तथा सरसफाई उपभोक्ता समिति
 */
export const CHART_OF_ACCOUNTS: readonly ChartOfAccount[] = [
  // Assets (Dr)
  { code: '1110', nameNe: 'नगद मौज्दात (Cash in Hand)', nameEn: 'Cash in Hand', category: 'ASSET', normalBalance: 'DR' },
  { code: '1120', nameNe: 'बैंक खाता (Bank Accounts)', nameEn: 'Bank Accounts', category: 'ASSET', normalBalance: 'DR' },
  { code: '1130', nameNe: 'डिजिटल / QR क्लियरिङ', nameEn: 'Digital/QR Clearing', category: 'ASSET', normalBalance: 'DR' },
  { code: '1210', nameNe: 'उठ्न बाँकी महसुल - वडा १०', nameEn: 'AR Ward 10', category: 'ASSET', normalBalance: 'DR' },
  { code: '1220', nameNe: 'उठ्न बाँकी महसुल - वडा ११', nameEn: 'AR Ward 11', category: 'ASSET', normalBalance: 'DR' },
  { code: '1310', nameNe: 'पेस्की / सानो नगद (Petty Cash)', nameEn: 'Petty Cash/Advances', category: 'ASSET', normalBalance: 'DR' },
  { code: '1410', nameNe: 'स्थिर सम्पत्ति (Fixed Assets)', nameEn: 'Fixed Assets', category: 'ASSET', normalBalance: 'DR' },
  { code: '1490', nameNe: 'संचित ह्रासकट्टी (Accum. Depreciation)', nameEn: 'Accum. Depreciation', category: 'ASSET', normalBalance: 'CR' },

  // Liabilities (Cr)
  { code: '2110', nameNe: 'उपभोक्ता अग्रिम (Customer Advance)', nameEn: 'Customer Advance', category: 'LIABILITY', normalBalance: 'CR' },
  { code: '2120', nameNe: 'मिटर धरौटी (Meter Deposit)', nameEn: 'Meter Deposit', category: 'LIABILITY', normalBalance: 'CR' },
  { code: '2210', nameNe: 'तिर्न बाँकी खाता (Accounts Payable)', nameEn: 'Accounts Payable', category: 'LIABILITY', normalBalance: 'CR' },
  { code: '2310', nameNe: 'तिर्न बाँकी TDS (TDS Payable)', nameEn: 'TDS Payable', category: 'LIABILITY', normalBalance: 'CR' },

  // Equity (Cr)
  { code: '3110', nameNe: 'संचित कोष / नाफा (Reserve & Surplus)', nameEn: 'Reserve & Surplus', category: 'EQUITY', normalBalance: 'CR' },
  { code: '3210', nameNe: 'मर्मत संभार कोष (Maintenance Reserve)', nameEn: 'Maintenance Reserve', category: 'EQUITY', normalBalance: 'CR' },

  // Income (Cr)
  { code: '4110', nameNe: 'खानेपानी महसुल - वडा १०', nameEn: 'Water Tariff W10', category: 'INCOME', normalBalance: 'CR' },
  { code: '4120', nameNe: 'खानेपानी महसुल - वडा ११', nameEn: 'Water Tariff W11', category: 'INCOME', normalBalance: 'CR' },
  { code: '4210', nameNe: 'विलम्ब शुल्क (Late Fee)', nameEn: 'Late Fee', category: 'INCOME', normalBalance: 'CR' },
  { code: '4310', nameNe: 'जडान / नामसारी शुल्क', nameEn: 'Connection/Transfer', category: 'INCOME', normalBalance: 'CR' },
  { code: '4410', nameNe: 'अनुदान / विविध आम्दानी', nameEn: 'Grants/Misc', category: 'INCOME', normalBalance: 'CR' },

  // Expenses (Dr)
  { code: '5110', nameNe: 'बिजुली / पम्पिङ खर्च', nameEn: 'Electricity/Pumping', category: 'EXPENSE', normalBalance: 'DR' },
  { code: '5120', nameNe: 'मर्मत तथा संभार खर्च', nameEn: 'Repairs & Maintenance', category: 'EXPENSE', normalBalance: 'DR' },
  { code: '5130', nameNe: 'पानी शुद्धिकरण खर्च', nameEn: 'Water Treatment', category: 'EXPENSE', normalBalance: 'DR' },
  { code: '5210', nameNe: 'कर्मचारी तलब / पारिश्रमिक', nameEn: 'Salaries', category: 'EXPENSE', normalBalance: 'DR' },
  { code: '5310', nameNe: 'कार्यालय / छपाई खर्च', nameEn: 'Office/Printing', category: 'EXPENSE', normalBalance: 'DR' },
  { code: '5410', nameNe: 'ह्रासकट्टी खर्च (Depreciation)', nameEn: 'Depreciation', category: 'EXPENSE', normalBalance: 'DR' },
];

const ACCOUNT_MAP = new Map(CHART_OF_ACCOUNTS.map((a) => [a.code, a]));

export function getAccountName(code: string): string {
  return ACCOUNT_MAP.get(code)?.nameNe ?? code;
}

export function getReceivableAccount(ward: Ward): string {
  return ward === '11' ? '1220' : '1210';
}

export function getTariffIncomeAccount(ward: Ward): string {
  return ward === '11' ? '4120' : '4110';
}

export function getPaymentClearingAccount(method: PaymentMethod): string {
  if (method === 'बैंक') return '1120';
  if (method === 'ई-सेवा' || method === 'खल्ती' || method === 'QR') return '1130';
  return '1110';
}

function finalizeEntry(
  partial: Omit<JournalEntryRecord, 'totalDebit' | 'totalCredit'>,
): JournalEntryRecord {
  const totalDebit = Math.round(partial.lines.reduce((s, l) => s + l.debit, 0) * 100) / 100;
  const totalCredit = Math.round(partial.lines.reduce((s, l) => s + l.credit, 0) * 100) / 100;
  if (totalDebit !== totalCredit) {
    throw new Error(`Journal entry unbalanced: Dr ${totalDebit} != Cr ${totalCredit}`);
  }
  return { ...partial, totalDebit, totalCredit };
}

/**
 * Journal Posting Rule 1 — Bill Generation:
 * Dr 1210/1220 (CURRENT CHARGE ONLY) / Cr 4110/4120 (CURRENT CHARGE ONLY).
 * Arrears are NEVER double-posted!
 */
export function buildBillGenerationJournal(bill: BillRecord, actorUid: string, createdAt: string): JournalEntryRecord {
  const currentCharge = bill.estimatedAmount;
  const arCode = getReceivableAccount(bill.ward);
  const incCode = getTariffIncomeAccount(bill.ward);

  return finalizeEntry({
    id: `JE_BILL_${bill.billId}`,
    entryDate: bill.issueDate,
    billingMonth: bill.billingMonth,
    sourceType: 'BILL_GENERATION',
    sourceId: bill.billId,
    description: `${bill.consumerName} (${bill.billingMonth}) चालु महसुल बिल जारी (${bill.billId})`,
    lines: [
      { accountCode: arCode, accountName: getAccountName(arCode), debit: currentCharge, credit: 0, memo: 'चालु महसुल (बक्यौता बाहेक)' },
      { accountCode: incCode, accountName: getAccountName(incCode), debit: 0, credit: currentCharge, memo: 'खानेपानी महसुल आम्दानी' },
    ],
    isSeed: bill.isSeed,
    isVoided: false,
    createdByUid: actorUid,
    createdAt,
  });
}

/**
 * Journal Posting Rule 2 — Payment (FIFO oldest arrears first; excess -> Cr 2110 Customer Advance):
 * Dr 1110/1120/1130, Cr 1210/1220 (AR applied FIFO), Cr 2110 (if excess).
 */
export function buildPaymentJournal(
  bill: BillRecord,
  receivedAmount: number,
  effectiveDue: number,
  paymentDate: string,
  paymentMethod: PaymentMethod,
  receiptNo: string,
  actorUid: string,
  createdAt: string,
): JournalEntryRecord {
  const cashCode = getPaymentClearingAccount(paymentMethod);
  const arCode = getReceivableAccount(bill.ward);
  const arApplied = Math.min(receivedAmount, effectiveDue);
  const advanceExcess = Math.max(0, Math.round((receivedAmount - arApplied) * 100) / 100);

  const lines: JournalLine[] = [
    { accountCode: cashCode, accountName: getAccountName(cashCode), debit: receivedAmount, credit: 0, memo: `रसिद ${receiptNo} (${paymentMethod})` },
  ];

  if (arApplied > 0) {
    const arrearsPart = Math.min(arApplied, bill.arrears);
    const currentPart = Math.round((arApplied - arrearsPart) * 100) / 100;
    if (arrearsPart > 0) {
      lines.push({ accountCode: arCode, accountName: getAccountName(arCode), debit: 0, credit: arrearsPart, memo: 'FIFO: पुरानो बक्यौता मिलान' });
    }
    if (currentPart > 0) {
      lines.push({ accountCode: arCode, accountName: getAccountName(arCode), debit: 0, credit: currentPart, memo: 'चालु महसुल मिलान' });
    }
  }

  if (advanceExcess > 0) {
    lines.push({ accountCode: '2110', accountName: getAccountName('2110'), debit: 0, credit: advanceExcess, memo: 'बढी रकम उपभोक्ता अग्रिममा' });
  }

  return finalizeEntry({
    id: `JE_PAY_${bill.billId}_${Date.now()}`,
    entryDate: paymentDate,
    billingMonth: bill.billingMonth,
    sourceType: 'PAYMENT',
    sourceId: bill.billId,
    description: `${bill.consumerName} महसुल भुक्तानी रसिद ${receiptNo} (${paymentMethod})`,
    lines,
    isSeed: bill.isSeed,
    isVoided: false,
    createdByUid: actorUid,
    createdAt,
  });
}

/**
 * Journal Posting Rule 3 — Approved Adjustment / Credit Note / Debit Adjustment / Reversal
 */
export function buildAdjustmentJournal(
  adj: BillAdjustmentRecord,
  entryDate: string,
  actorUid: string,
  createdAt: string,
): JournalEntryRecord {
  const arCode = getReceivableAccount(adj.ward);
  const incCode = getTariffIncomeAccount(adj.ward);

  const lines: JournalLine[] =
    adj.type === 'DEBIT_ADJUSTMENT'
      ? [
          { accountCode: arCode, accountName: getAccountName(arCode), debit: adj.amount, credit: 0, memo: adj.reason },
          { accountCode: incCode, accountName: getAccountName(incCode), debit: 0, credit: adj.amount, memo: 'डेबिट समायोजन स्वीकृत' },
        ]
      : [
          { accountCode: incCode, accountName: getAccountName(incCode), debit: adj.amount, credit: 0, memo: adj.reason },
          { accountCode: arCode, accountName: getAccountName(arCode), debit: 0, credit: adj.amount, memo: adj.type === 'REVERSAL' ? 'बिल रिभर्सल स्वीकृत' : 'क्रेडिट नोट स्वीकृत' },
        ];

  return finalizeEntry({
    id: `JE_ADJ_${adj.id}`,
    entryDate,
    billingMonth: adj.billingMonth,
    sourceType: adj.type === 'REVERSAL' ? 'REVERSAL' : 'ADJUSTMENT',
    sourceId: adj.id,
    description: `${adj.consumerName} स्वीकृत ${adj.type}: ${adj.reason}`,
    lines,
    isSeed: false,
    isVoided: false,
    createdByUid: actorUid,
    createdAt,
  });
}

/**
 * Journal Posting Rule 4 — Expense with optional TDS:
 * Dr 5xxx, Cr 2310 (TDS Payable), Cr 1110/2210 (Net cash/payable)
 */
export function buildExpenseWithTdsJournal(params: {
  id: string;
  entryDate: string;
  billingMonth: string;
  expenseAccountCode: string;
  grossAmount: number;
  tdsAmount: number;
  settlementAccountCode: '1110' | '1120' | '2210';
  description: string;
  actorUid: string;
  createdAt: string;
}): JournalEntryRecord {
  const gross = Math.round(params.grossAmount * 100) / 100;
  const tds = Math.max(0, Math.round(params.tdsAmount * 100) / 100);
  if (tds > gross) throw new Error('TDS रकम कुल खर्चभन्दा बढी हुन सक्दैन।');
  const net = Math.round((gross - tds) * 100) / 100;

  const lines: JournalLine[] = [
    { accountCode: params.expenseAccountCode, accountName: getAccountName(params.expenseAccountCode), debit: gross, credit: 0, memo: params.description },
  ];
  if (tds > 0) {
    lines.push({ accountCode: '2310', accountName: getAccountName('2310'), debit: 0, credit: tds, memo: 'TDS कट्टी दायित्व' });
  }
  if (net > 0) {
    lines.push({ accountCode: params.settlementAccountCode, accountName: getAccountName(params.settlementAccountCode), debit: 0, credit: net, memo: 'खुद भुक्तानी / दायित्व' });
  }

  return finalizeEntry({
    id: params.id,
    entryDate: params.entryDate,
    billingMonth: params.billingMonth,
    sourceType: 'EXPENSE',
    sourceId: params.id,
    description: params.description,
    lines,
    isSeed: false,
    isVoided: false,
    createdByUid: params.actorUid,
    createdAt: params.createdAt,
  });
}

/**
 * Journal Posting Rule 5 — Bank Deposit:
 * Dr 1120 Bank Accounts, Cr 1110 Cash in Hand
 */
export function buildBankDepositJournal(params: {
  id: string;
  entryDate: string;
  billingMonth: string;
  amount: number;
  description: string;
  actorUid: string;
  createdAt: string;
}): JournalEntryRecord {
  const amount = Math.round(params.amount * 100) / 100;
  return finalizeEntry({
    id: params.id,
    entryDate: params.entryDate,
    billingMonth: params.billingMonth,
    sourceType: 'BANK_DEPOSIT',
    sourceId: params.id,
    description: params.description,
    lines: [
      { accountCode: '1120', accountName: getAccountName('1120'), debit: amount, credit: 0, memo: 'बैंक जम्मा' },
      { accountCode: '1110', accountName: getAccountName('1110'), debit: 0, credit: amount, memo: 'नगद मौज्दातबाट बैंकमा' },
    ],
    isSeed: false,
    isVoided: false,
    createdByUid: params.actorUid,
    createdAt: params.createdAt,
  });
}

export interface TrialBalanceRow {
  code: string;
  nameNe: string;
  category: ChartOfAccount['category'];
  debitTotal: number;
  creditTotal: number;
  netDebit: number;
  netCredit: number;
}

export function computeTrialBalance(entries: JournalEntryRecord[]): {
  rows: TrialBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
} {
  const map = new Map<string, { dr: number; cr: number }>();
  for (const e of entries) {
    if (e.isVoided) continue;
    for (const l of e.lines) {
      const cur = map.get(l.accountCode) ?? { dr: 0, cr: 0 };
      cur.dr += l.debit;
      cur.cr += l.credit;
      map.set(l.accountCode, cur);
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const acct of CHART_OF_ACCOUNTS) {
    const agg = map.get(acct.code);
    if (!agg) continue;
    const dr = Math.round(agg.dr * 100) / 100;
    const cr = Math.round(agg.cr * 100) / 100;
    const diff = Math.round((dr - cr) * 100) / 100;
    const netDebit = diff > 0 ? diff : 0;
    const netCredit = diff < 0 ? Math.abs(diff) : 0;
    totalDebit += netDebit;
    totalCredit += netCredit;
    rows.push({
      code: acct.code,
      nameNe: acct.nameNe,
      category: acct.category,
      debitTotal: dr,
      creditTotal: cr,
      netDebit,
      netCredit,
    });
  }

  totalDebit = Math.round(totalDebit * 100) / 100;
  totalCredit = Math.round(totalCredit * 100) / 100;

  return {
    rows,
    totalDebit,
    totalCredit,
    balanced: totalDebit === totalCredit,
  };
}

export function isPeriodLocked(billingMonth: string, lockedMonths: string[]): boolean {
  return lockedMonths.includes(billingMonth);
}
