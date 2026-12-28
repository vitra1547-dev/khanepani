/**
 * Nepal Standard Time (Asia/Kathmandu, UTC+05:45) and Bikram Sambat (BS) Calendar Utilities.
 *
 * Nepal observes a fixed UTC+05:45 offset year-round with no daylight saving time, so shifting
 * epoch timestamps by +05:45 and reading UTC calendar components guarantees identical results across
 * all browser/OS timezones without relying on host locale quirks.
 */

export const NEPAL_TIMEZONE = 'Asia/Kathmandu';
export const NEPAL_UTC_OFFSET_MINUTES = 5 * 60 + 45; // 345 minutes
export const NEPAL_UTC_OFFSET_MS = NEPAL_UTC_OFFSET_MINUTES * 60 * 1000;
const MS_PER_DAY = 86_400_000;

export const BS_MONTH_NAMES_NEPALI = [
  'बैशाख',
  'जेठ',
  'असार',
  'साउन',
  'भदौ',
  'असोज',
  'कार्तिक',
  'मंसिर',
  'पुस',
  'माघ',
  'फागुन',
  'चैत',
] as const;

const NEPALI_DIGIT_CHARS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

function toNepaliDigitsInternal(value: number | string): string {
  return String(value).replace(/\d/g, (d) => NEPALI_DIGIT_CHARS[Number(d)] ?? d);
}

/**
 * Official BS month lengths (Baisakh=index 0 .. Chaitra=index 11).
 * 2082, 2083, and 2084 BS are verified directly against Nepal Panchanga Nirnayak Samiti / HamroPatro
 * month-start dates (e.g. 2083-01-01 = 2026-04-14 AD; Poush 2083 = 30 days ending 2027-01-14;
 * Magh 1, 2083 = 2027-01-15; Falgun 1, 2083 = 2027-02-13; Baisakh 1, 2084 = 2027-04-14).
 */
export const BS_MONTH_DAYS_BY_YEAR: Readonly<Record<number, readonly number[]>> = {
  2078: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2082: [30, 32, 31, 32, 31, 30, 30, 30, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
};

// Exact reference epoch: Baisakh 1, 2083 BS === April 14, 2026 AD (Tuesday)
const ANCHOR_BS_YEAR = 2083;
const ANCHOR_AD_UTC_MS = Date.UTC(2026, 3, 14); // April 14, 2026 00:00:00 UTC

export interface NepalDateTimeParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  second: number; // 0..59
  millisecond: number; // 0..999
  isoDate: string; // YYYY-MM-DD in Asia/Kathmandu
  compactTimestamp: string; // YYYY-MM-DD-HHmm in Asia/Kathmandu
}

export function getNepalDateTimeParts(now: Date = new Date()): NepalDateTimeParts {
  const shifted = new Date(now.getTime() + NEPAL_UTC_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();
  const millisecond = shifted.getUTCMilliseconds();

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  const min = String(minute).padStart(2, '0');

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    millisecond,
    isoDate: `${year}-${mm}-${dd}`,
    compactTimestamp: `${year}-${mm}-${dd}-${hh}${min}`,
  };
}

/**
 * Returns today's AD calendar date (YYYY-MM-DD) in Nepal Time (Asia/Kathmandu, UTC+05:45).
 */
export function getNepalTodayIsoDate(now: Date = new Date()): string {
  return getNepalDateTimeParts(now).isoDate;
}

/**
 * Returns milliseconds remaining until the next 00:00:00.000 in Nepal Time (Asia/Kathmandu).
 */
export function getMsUntilNextNepalMidnight(now: Date = new Date()): number {
  const parts = getNepalDateTimeParts(now);
  const elapsedTodayMs =
    ((parts.hour * 60 + parts.minute) * 60 + parts.second) * 1000 + parts.millisecond;
  const remaining = MS_PER_DAY - elapsedTodayMs;
  return remaining > 0 ? remaining : MS_PER_DAY;
}

/**
 * Extracts calendar YYYY/MM/DD from either a pure `YYYY-MM-DD` string (preserved as exact
 * calendar date without browser timezone shift) or a full ISO timestamp (converted into
 * Asia/Kathmandu timezone).
 */
export function extractNepalAdCalendarDate(
  dateOrTimestamp: string,
): { year: number; month: number; day: number; isoDate: string } | null {
  const trimmed = dateOrTimestamp.trim();
  const pureDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (pureDateMatch) {
    const year = Number(pureDateMatch[1]);
    const month = Number(pureDateMatch[2]);
    const day = Number(pureDateMatch[3]);
    if (year >= 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day, isoDate: trimmed };
    }
    return null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = getNepalDateTimeParts(parsed);
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    isoDate: parts.isoDate,
  };
}

export interface BsDateResult {
  year: number;
  month: number; // 1..12
  day: number; // 1..32
  monthCode: string; // YYYY-MM
  bsIso: string; // YYYY-MM-DD
  monthNameNepali: string;
  labelNepali: string; // e.g. "१३ पुस २०८३"
}

function getDaysInBsYear(bsYear: number): number {
  const row = BS_MONTH_DAYS_BY_YEAR[bsYear];
  if (!row) return 365;
  return row.reduce((sum, d) => sum + d, 0);
}

function getMonthDaysForBsYear(bsYear: number): readonly number[] {
  return BS_MONTH_DAYS_BY_YEAR[bsYear] ?? [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30];
}

/**
 * Converts an AD date string (`YYYY-MM-DD` or ISO timestamp in NPT) to Bikram Sambat (BS).
 */
export function adIsoToBsDate(adDateOrTimestamp: string): BsDateResult | null {
  const ad = extractNepalAdCalendarDate(adDateOrTimestamp);
  if (!ad) return null;

  const targetUtcMs = Date.UTC(ad.year, ad.month - 1, ad.day);
  let deltaDays = Math.round((targetUtcMs - ANCHOR_AD_UTC_MS) / MS_PER_DAY);

  let bsYear = ANCHOR_BS_YEAR;

  if (deltaDays >= 0) {
    while (deltaDays >= getDaysInBsYear(bsYear)) {
      deltaDays -= getDaysInBsYear(bsYear);
      bsYear += 1;
    }
  } else {
    while (deltaDays < 0) {
      bsYear -= 1;
      deltaDays += getDaysInBsYear(bsYear);
    }
  }

  const monthDays = getMonthDaysForBsYear(bsYear);
  let bsMonthIdx = 0;
  while (bsMonthIdx < 11 && deltaDays >= monthDays[bsMonthIdx]) {
    deltaDays -= monthDays[bsMonthIdx];
    bsMonthIdx += 1;
  }

  const bsMonth = bsMonthIdx + 1;
  const bsDay = deltaDays + 1;
  const mm = String(bsMonth).padStart(2, '0');
  const dd = String(bsDay).padStart(2, '0');
  const monthNameNepali = BS_MONTH_NAMES_NEPALI[bsMonthIdx] ?? '';

  return {
    year: bsYear,
    month: bsMonth,
    day: bsDay,
    monthCode: `${bsYear}-${mm}`,
    bsIso: `${bsYear}-${mm}-${dd}`,
    monthNameNepali,
    labelNepali: `${toNepaliDigitsInternal(bsDay)} ${monthNameNepali} ${toNepaliDigitsInternal(bsYear)}`,
  };
}

/**
 * Returns the BS billing month code (`YYYY-MM`) for a given AD ISO date/timestamp.
 */
export function getBsMonthCodeForAdIso(adDateOrTimestamp: string): string {
  const bs = adIsoToBsDate(adDateOrTimestamp);
  if (bs) return bs.monthCode;
  return '2083-09';
}

/**
 * Returns the current Nepal Bikram Sambat billing month code (`YYYY-MM`) according to Asia/Kathmandu time.
 */
export function getCurrentNepalBsMonthCode(now: Date = new Date()): string {
  return getBsMonthCodeForAdIso(getNepalTodayIsoDate(now));
}

/**
 * Formats any `YYYY-MM` BS month code cleanly in Nepali (e.g. "2083-10" -> "माघ २०८३").
 */
export function formatBsMonthCodeLabel(code: string): { label: string; shortLabel: string } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(code.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  const shortLabel = BS_MONTH_NAMES_NEPALI[month - 1];
  return {
    label: `${shortLabel} ${toNepaliDigitsInternal(year)}`,
    shortLabel,
  };
}

/**
 * Returns the starting BS year of Nepal's Fiscal Year (साउन–असार) containing `bsMonthCode`.
 * Months 04..12 belong to fiscal year `YYYY/(YYYY+1)`; months 01..03 belong to `(YYYY-1)/YYYY`.
 */
export function getFiscalYearStartBsYear(bsMonthCode: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(bsMonthCode.trim());
  if (!match) return 2083;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 4 ? year : year - 1;
}

export function getFiscalYearLabelForBsMonth(bsMonthCode: string): string {
  const startYear = getFiscalYearStartBsYear(bsMonthCode);
  const nextShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${toNepaliDigitsInternal(startYear)}/${toNepaliDigitsInternal(nextShort)} (साउन–असार)`;
}

export interface BsMonthOption {
  code: string;
  label: string;
  shortLabel: string;
}

/**
 * Generates the 12 fiscal-year BS month options (साउन..असार) for `referenceBsMonthCode`,
 * preserving any extra historical/existing month codes from bills, readings, or locked settings.
 */
export function buildFiscalBsMonthOptions(
  referenceBsMonthCode: string,
  extraMonthCodes: readonly string[] = [],
): BsMonthOption[] {
  const startYear = getFiscalYearStartBsYear(referenceBsMonthCode);
  const fiscalCodes: string[] = [];
  for (let m = 4; m <= 12; m++) {
    fiscalCodes.push(`${startYear}-${String(m).padStart(2, '0')}`);
  }
  for (let m = 1; m <= 3; m++) {
    fiscalCodes.push(`${startYear + 1}-${String(m).padStart(2, '0')}`);
  }

  const seen = new Set<string>(fiscalCodes);
  const extras: string[] = [];
  for (const raw of extraMonthCodes) {
    const code = raw.trim();
    if (/^\d{4}-\d{2}$/.test(code) && !seen.has(code)) {
      seen.add(code);
      extras.push(code);
    }
  }
  extras.sort();

  const orderedCodes = [...extras, ...fiscalCodes];
  return orderedCodes.map((code) => {
    const formatted = formatBsMonthCodeLabel(code);
    return {
      code,
      label: formatted?.label ?? toNepaliDigitsInternal(code),
      shortLabel: formatted?.shortLabel ?? toNepaliDigitsInternal(code),
    };
  });
}

export interface AutoRolloverState {
  value: string;
  isManual: boolean;
}

/**
 * Advances `state.value` to `nextAutoValue` when midnight / month-change happens,
 * ONLY if the user has not manually chosen a different date/month.
 */
export function resolveAutoRollover(
  state: AutoRolloverState,
  nextAutoValue: string,
): AutoRolloverState {
  if (state.isManual) return state;
  if (state.value === nextAutoValue) return state;
  return { value: nextAutoValue, isManual: false };
}

/**
 * Applies a manual selection. If the user explicitly picks `currentAutoValue`,
 * automatic midnight/month rollover resumes cleanly; otherwise manual override locks the choice.
 */
export function applyManualOverride(
  selectedValue: string,
  currentAutoValue: string,
): AutoRolloverState {
  const clean = selectedValue.trim();
  if (!clean) {
    return { value: currentAutoValue, isManual: false };
  }
  return {
    value: clean,
    isManual: clean !== currentAutoValue,
  };
}
