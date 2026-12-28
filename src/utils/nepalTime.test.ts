import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adIsoToBsDate,
  applyManualOverride,
  buildFiscalBsMonthOptions,
  extractNepalAdCalendarDate,
  formatBsMonthCodeLabel,
  getBsMonthCodeForAdIso,
  getCurrentNepalBsMonthCode,
  getFiscalYearLabelForBsMonth,
  getMsUntilNextNepalMidnight,
  getNepalDateTimeParts,
  getNepalTodayIsoDate,
  resolveAutoRollover,
} from './nepalTime';

test('getNepalTodayIsoDate uses Asia/Kathmandu (UTC+05:45) even before UTC midnight', () => {
  // 2026-12-27 18:14:59 UTC === 2026-12-27 23:59:59 NPT
  const beforeNptMidnight = new Date('2026-12-27T18:14:59.000Z');
  assert.equal(getNepalTodayIsoDate(beforeNptMidnight), '2026-12-27');

  // 2026-12-27 18:15:00 UTC === 2026-12-28 00:00:00 NPT (Nepal Midnight!)
  const atNptMidnight = new Date('2026-12-27T18:15:00.000Z');
  assert.equal(getNepalTodayIsoDate(atNptMidnight), '2026-12-28');

  // 2026-12-27 23:30:00 UTC === 2026-12-28 05:15:00 NPT (Early morning Nepal)
  const earlyMorningNpt = new Date('2026-12-27T23:30:00.000Z');
  assert.equal(getNepalTodayIsoDate(earlyMorningNpt), '2026-12-28');
  assert.equal(getNepalDateTimeParts(earlyMorningNpt).compactTimestamp, '2026-12-28-0515');
});

test('getMsUntilNextNepalMidnight returns exact milliseconds until 00:00:00 NPT', () => {
  // 23:59:59.500 NPT -> 500 ms until midnight
  const halfSecBefore = new Date('2026-12-27T18:14:59.500Z');
  assert.equal(getMsUntilNextNepalMidnight(halfSecBefore), 500);

  // Exactly 00:00:00.000 NPT -> 86,400,000 ms (full 24h to next midnight)
  const exactMidnight = new Date('2026-12-27T18:15:00.000Z');
  assert.equal(getMsUntilNextNepalMidnight(exactMidnight), 86_400_000);
});

test('extractNepalAdCalendarDate preserves YYYY-MM-DD directly and shifts full timestamps to NPT', () => {
  assert.deepEqual(extractNepalAdCalendarDate('2026-12-28'), {
    year: 2026,
    month: 12,
    day: 28,
    isoDate: '2026-12-28',
  });
  // Full UTC timestamp past 18:15 UTC belongs to the next Nepal date
  assert.deepEqual(extractNepalAdCalendarDate('2026-12-27T18:30:00.000Z'), {
    year: 2026,
    month: 12,
    day: 28,
    isoDate: '2026-12-28',
  });
});

test('adIsoToBsDate accurately converts verified 2082-2085 BS month boundaries', () => {
  assert.equal(adIsoToBsDate('2025-04-14')?.bsIso, '2082-01-01');
  assert.equal(adIsoToBsDate('2026-01-15')?.bsIso, '2082-10-01');
  assert.equal(adIsoToBsDate('2026-04-14')?.bsIso, '2083-01-01');
  assert.equal(adIsoToBsDate('2026-07-17')?.bsIso, '2083-04-01');
  assert.equal(adIsoToBsDate('2026-10-18')?.bsIso, '2083-07-01');
  assert.equal(adIsoToBsDate('2026-11-17')?.bsIso, '2083-08-01');
  assert.equal(adIsoToBsDate('2026-12-16')?.bsIso, '2083-09-01');
  assert.equal(adIsoToBsDate('2026-12-27')?.labelNepali, '१२ पुस २०८३');
  assert.equal(adIsoToBsDate('2026-12-28')?.labelNepali, '१३ पुस २०८३');
  assert.equal(adIsoToBsDate('2027-01-14')?.bsIso, '2083-09-30');
  assert.equal(adIsoToBsDate('2027-01-15')?.bsIso, '2083-10-01');
  assert.equal(adIsoToBsDate('2027-02-13')?.bsIso, '2083-11-01');
  assert.equal(adIsoToBsDate('2027-03-15')?.bsIso, '2083-12-01');
  assert.equal(adIsoToBsDate('2027-04-14')?.bsIso, '2084-01-01');
  assert.equal(adIsoToBsDate('2028-01-14')?.bsIso, '2084-10-01');
  assert.equal(adIsoToBsDate('2028-04-13')?.bsIso, '2085-01-01');
});

test('getCurrentNepalBsMonthCode rolls over automatically at Magh 1 00:00:00 NPT', () => {
  // 2027-01-14 23:59:59 NPT -> still Poush 30, 2083 (2083-09)
  assert.equal(getCurrentNepalBsMonthCode(new Date('2027-01-14T18:14:59.000Z')), '2083-09');
  // 2027-01-15 00:00:00 NPT -> rolls to Magh 1, 2083 (2083-10)
  assert.equal(getCurrentNepalBsMonthCode(new Date('2027-01-14T18:15:00.000Z')), '2083-10');
  assert.equal(getBsMonthCodeForAdIso('2027-04-14'), '2084-01');
});

test('formatBsMonthCodeLabel, getFiscalYearLabelForBsMonth, and buildFiscalBsMonthOptions handle cross-year BS months', () => {
  assert.deepEqual(formatBsMonthCodeLabel('2083-10'), { label: 'माघ २०८३', shortLabel: 'माघ' });
  assert.deepEqual(formatBsMonthCodeLabel('2084-01'), { label: 'बैशाख २०८४', shortLabel: 'बैशाख' });

  assert.equal(getFiscalYearLabelForBsMonth('2083-09'), '२०८३/८४ (साउन–असार)');
  assert.equal(getFiscalYearLabelForBsMonth('2084-02'), '२०८३/८४ (साउन–असार)');
  assert.equal(getFiscalYearLabelForBsMonth('2084-04'), '२०८४/८५ (साउन–असार)');

  const opts = buildFiscalBsMonthOptions('2083-09', ['2083-01']);
  assert.equal(opts.some((o) => o.code === '2083-01'), true);
  assert.equal(opts.some((o) => o.code === '2083-09' && o.label === 'पुस २०८३'), true);
  assert.equal(opts.some((o) => o.code === '2084-03' && o.label === 'असार २०८४'), true);
});

test('resolveAutoRollover advances automatic defaults while preserving manual user overrides', () => {
  // Automatic date rolls over at midnight
  const autoDate = { value: '2026-12-27', isManual: false };
  assert.deepEqual(resolveAutoRollover(autoDate, '2026-12-28'), {
    value: '2026-12-28',
    isManual: false,
  });

  // Manual override is preserved across midnight
  const manualDate = applyManualOverride('2026-12-20', '2026-12-27');
  assert.equal(manualDate.isManual, true);
  assert.deepEqual(resolveAutoRollover(manualDate, '2026-12-28'), {
    value: '2026-12-20',
    isManual: true,
  });

  // Picking current today resumes auto mode
  const backToAuto = applyManualOverride('2026-12-28', '2026-12-28');
  assert.deepEqual(backToAuto, { value: '2026-12-28', isManual: false });

  // Automatic BS month rolls from 2083-09 to 2083-10 unless user selected an older month
  const autoMonth = { value: '2083-09', isManual: false };
  assert.deepEqual(resolveAutoRollover(autoMonth, '2083-10'), {
    value: '2083-10',
    isManual: false,
  });

  const manualMonth = applyManualOverride('2083-08', '2083-09');
  assert.deepEqual(resolveAutoRollover(manualMonth, '2083-10'), {
    value: '2083-08',
    isManual: true,
  });
});
