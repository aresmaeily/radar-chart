/**
 * Jalali (Solar Hijri, هجری شمسی) <-> Gregorian conversion.
 *
 * Own implementation, no dependency. The leap-year structure follows the
 * published break-year scheme of K. M. Borkowski ("The Persian calendar for
 * 3000 years", Earth, Moon and Planets 74, 1996), which reproduces the
 * astronomical (vernal-equinox / Tehran-noon) Iranian calendar over the
 * supported range. It is validated in tests/reference/test_jalali_reference.py
 * against an INDEPENDENT Python derivation from the Meeus equinox algorithm,
 * not against itself.
 *
 * Supported range: Jalali years 1..3177 (conversion refuses outside it with a
 * typed CalendarError). Day arithmetic uses UTC epoch days so there is no
 * dependence on the host timezone.
 */

export class CalendarError extends Error {
  constructor(message, code = 'CALENDAR_INVALID') {
    super(message);
    this.name = 'CalendarError';
    this.code = code;
  }
}

const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
export const JALALI_MIN_YEAR = 1;
export const JALALI_MAX_YEAR = BREAKS[BREAKS.length - 1] - 1;

const div = (a, b) => Math.trunc(a / b);
const mod = (a, b) => a - Math.trunc(a / b) * b;
const DAY_MS = 86400000;

export const JALALI_MONTHS_FA = Object.freeze(['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']);
export const JALALI_MONTHS_EN = Object.freeze(['Farvardin', 'Ordibehesht', 'Khordad', 'Tir', 'Mordad', 'Shahrivar', 'Mehr', 'Aban', 'Azar', 'Dey', 'Bahman', 'Esfand']);
/** Index 0 = Saturday (شنبه), matching the Iranian week. */
export const WEEKDAYS_FA = Object.freeze(['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه']);

/**
 * Core year descriptor: is the year leap, which Gregorian year contains its
 * 1 Farvardin, and the March day of that 1 Farvardin.
 */
function yearInfo(jy) {
  if (!Number.isInteger(jy) || jy < JALALI_MIN_YEAR || jy > JALALI_MAX_YEAR) {
    throw new CalendarError(`Jalali year ${jy} outside supported range ${JALALI_MIN_YEAR}..${JALALI_MAX_YEAR}`, 'CALENDAR_OUT_OF_RANGE');
  }
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;
  for (let i = 1; i < BREAKS.length; i += 1) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap: leap === 0, gy, march };
}

function epochDayOfGregorian(gy, gm, gd) {
  return Math.round(Date.UTC(gy, gm - 1, gd) / DAY_MS);
}

/** True when the Jalali year has 366 days (Esfand has 30 days). */
export function isJalaliLeapYear(jy) {
  return yearInfo(jy).leap;
}

export function jalaliMonthLength(jy, jm) {
  if (!Number.isInteger(jm) || jm < 1 || jm > 12) throw new CalendarError(`month ${jm} must be 1..12`);
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function isValidJalaliDate(jy, jm, jd) {
  try {
    return Number.isInteger(jd) && jd >= 1 && jd <= jalaliMonthLength(jy, jm);
  } catch {
    return false;
  }
}

/** Epoch day (days since 1970-01-01 UTC) of 1 Farvardin of `jy`. */
export function nowruzEpochDay(jy) {
  const { gy, march } = yearInfo(jy);
  return epochDayOfGregorian(gy, 3, march);
}

export function jalaliToEpochDay(jy, jm, jd) {
  if (!isValidJalaliDate(jy, jm, jd)) throw new CalendarError(`invalid Jalali date ${jy}/${jm}/${jd}`);
  const dayOfYear = jm <= 7 ? (jm - 1) * 31 : 6 * 31 + (jm - 7) * 30;
  return nowruzEpochDay(jy) + dayOfYear + jd - 1;
}

export function epochDayToJalali(epochDay) {
  if (!Number.isInteger(epochDay)) throw new CalendarError('epoch day must be an integer');
  const g = new Date(epochDay * DAY_MS);
  let jy = g.getUTCFullYear() - 621;
  if (epochDay < nowruzEpochDay(jy)) jy -= 1;
  const k = epochDay - nowruzEpochDay(jy);
  let jm;
  let jd;
  if (k < 186) {
    jm = 1 + Math.floor(k / 31);
    jd = (k % 31) + 1;
  } else {
    const r = k - 186;
    jm = 7 + Math.floor(r / 30);
    jd = (r % 30) + 1;
  }
  return { jy, jm, jd };
}

/** Gregorian (y, m 1..12, d) -> {jy, jm, jd}. */
export function toJalali(gy, gm, gd) {
  if (![gy, gm, gd].every(Number.isInteger)) throw new CalendarError('Gregorian date parts must be integers');
  const probe = new Date(Date.UTC(gy, gm - 1, gd));
  if (probe.getUTCFullYear() !== gy || probe.getUTCMonth() !== gm - 1 || probe.getUTCDate() !== gd) {
    throw new CalendarError(`invalid Gregorian date ${gy}-${gm}-${gd}`);
  }
  return epochDayToJalali(epochDayOfGregorian(gy, gm, gd));
}

/** Jalali (y, m, d) -> {gy, gm, gd}. */
export function toGregorian(jy, jm, jd) {
  const d = new Date(jalaliToEpochDay(jy, jm, jd) * DAY_MS);
  return { gy: d.getUTCFullYear(), gm: d.getUTCMonth() + 1, gd: d.getUTCDate() };
}

/** 0 = Saturday … 6 = Friday. */
export function jalaliWeekday(jy, jm, jd) {
  const epochDay = jalaliToEpochDay(jy, jm, jd);
  // 1970-01-01 was a Thursday -> index 5 in a Saturday-first week.
  return (((epochDay + 5) % 7) + 7) % 7;
}

/* ---------- digits, parsing, formatting ---------- */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Map Persian and Arabic-Indic digits to ASCII. */
export function toLatinDigits(text) {
  return String(text).replace(/[۰-۹٠-٩]/g, (ch) => {
    const fa = FA_DIGITS.indexOf(ch);
    return String(fa >= 0 ? fa : AR_DIGITS.indexOf(ch));
  });
}

export function toPersianDigits(text) {
  return String(text).replace(/[0-9]/g, (ch) => FA_DIGITS[Number(ch)]);
}

/** Parse "1403/01/01", "۱۴۰۳-۰۱-۰۱" or "1403.1.1". Typed refusal on anything else. */
export function parseJalali(text) {
  const m = /^\s*(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,2})\s*$/.exec(toLatinDigits(text ?? ''));
  if (!m) throw new CalendarError(`unparseable Jalali date "${text}"`, 'CALENDAR_PARSE');
  const [jy, jm, jd] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!isValidJalaliDate(jy, jm, jd)) throw new CalendarError(`invalid Jalali date "${text}"`);
  return { jy, jm, jd };
}

const pad2 = (n) => String(n).padStart(2, '0');

/** Wall-clock parts of an instant in an IANA timezone (DST-correct via ICU). */
const FORMATTERS = new Map();

export function zonedParts(ms, timeZone = 'Asia/Tehran') {
  if (!Number.isFinite(ms)) throw new CalendarError('instant must be finite epoch milliseconds');
  let fmt = FORMATTERS.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    FORMATTERS.set(timeZone, fmt);
  }
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

/** Jalali civil date of an instant as seen on the wall clock of `timeZone`. */
export function instantToJalali(ms, timeZone = 'Asia/Tehran') {
  const p = zonedParts(ms, timeZone);
  return { ...toJalali(p.year, p.month, p.day), hour: p.hour, minute: p.minute, second: p.second };
}

/**
 * Format an instant as a Jalali string.
 * pattern tokens: YYYY MM DD HH mm ss MMMM (month name) dddd (weekday name)
 */
export function formatJalali(ms, { timeZone = 'Asia/Tehran', pattern = 'YYYY/MM/DD', digits = 'fa' } = {}) {
  const j = instantToJalali(ms, timeZone);
  const map = {
    YYYY: String(j.jy), MMMM: JALALI_MONTHS_FA[j.jm - 1], MM: pad2(j.jm), DD: pad2(j.jd),
    dddd: WEEKDAYS_FA[jalaliWeekday(j.jy, j.jm, j.jd)], HH: pad2(j.hour), mm: pad2(j.minute), ss: pad2(j.second),
  };
  const out = pattern.replace(/YYYY|MMMM|MM|DD|dddd|HH|mm|ss/g, (t) => map[t]);
  return digits === 'fa' ? toPersianDigits(out) : out;
}

/** Add whole Jalali months, clamping the day to the target month length (31 Esfand -> 29/30). */
export function addJalaliMonths({ jy, jm, jd }, months) {
  if (!Number.isInteger(months)) throw new CalendarError('months must be an integer');
  const index = jy * 12 + (jm - 1) + months;
  const ny = Math.floor(index / 12);
  const nm = (index % 12) + 1;
  return { jy: ny, jm: nm, jd: Math.min(jd, jalaliMonthLength(ny, nm)) };
}

/** First and last epoch day of a Jalali month — used for date navigation. */
export function jalaliMonthRange(jy, jm) {
  const first = jalaliToEpochDay(jy, jm, 1);
  return { firstEpochDay: first, lastEpochDay: first + jalaliMonthLength(jy, jm) - 1 };
}
