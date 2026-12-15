/**
 * Local Jalali (Solar Hijri) calendar conversion and chart-axis formatters.
 *
 * Provisional: this is the arithmetic of the well-known jalaali-js algorithm
 * (Borkowski's break-year table), kept local so the web app works offline.
 * Agent 4 owns the canonical calendar for the data layer; when it lands this
 * module should delegate to it. Tested against fixed reference dates
 * (Nowruz 1403 = 2024-03-20, 1405/09/21 = 2026-12-12) and by round-tripping
 * every day from 1350 to 1450.
 *
 * Wall-clock values are taken in Asia/Tehran through Intl, so the axis shows
 * Tehran time regardless of the machine's zone.
 */

import { digitsFor } from './persian.js';

export const JALALI_MONTHS = Object.freeze(['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']);
export const GREGORIAN_MONTHS_FA = Object.freeze(['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر']);
export const GREGORIAN_MONTHS_EN = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
export const WEEKDAYS_FA = Object.freeze(['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']);

const BREAKS = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
const div = (a, b) => ~~(a / b);
const mod = (a, b) => a - ~~(a / b) * b;

function jalCal(jy) {
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;
  if (jy < jp || jy >= BREAKS[BREAKS.length - 1]) throw new RangeError(`Jalali year ${jy} out of range`);
  for (let i = 1; i < BREAKS.length; i += 1) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const { gy } = d2g(jdn);
  let jy = gy - 621;
  const r = jalCal(jy);
  const start = g2d(gy, 3, r.march);
  let k = jdn - start;
  if (k >= 0) {
    if (k <= 185) return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function toJalali(gy, gm, gd) {
  return d2j(g2d(gy, gm, gd));
}

export function toGregorian(jy, jm, jd) {
  return d2g(j2d(jy, jm, jd));
}

export function isLeapJalaliYear(jy) {
  return jalCal(jy).leap === 0;
}

export function jalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaliYear(jy) ? 30 : 29;
}

const partsCache = new Map();
function formatter(timeZone) {
  if (!partsCache.has(timeZone)) {
    partsCache.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short' }));
  }
  return partsCache.get(timeZone);
}

const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Wall-clock parts of an epoch-ms instant in a zone (default Asia/Tehran). */
export function zonedParts(ms, timeZone = 'Asia/Tehran') {
  const out = {};
  for (const p of formatter(timeZone).formatToParts(new Date(ms))) out[p.type] = p.value;
  return { year: Number(out.year), month: Number(out.month), day: Number(out.day), hour: Number(out.hour) % 24, minute: Number(out.minute), second: Number(out.second), weekday: WD[out.weekday] ?? 0 };
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * Format an instant for display.
 * @param {number} ms epoch milliseconds
 * @param {object} o calendar 'jalali'|'gregorian', digits 'fa'|'latin', withTime, timeZone
 */
export function formatDate(ms, { calendar = 'jalali', digits = 'fa', withTime = false, withSeconds = false, timeZone = 'Asia/Tehran' } = {}) {
  const z = zonedParts(ms, timeZone);
  let date;
  if (calendar === 'jalali') {
    const j = toJalali(z.year, z.month, z.day);
    date = `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`;
  } else {
    date = `${z.year}-${pad(z.month)}-${pad(z.day)}`;
  }
  const time = withTime ? ` ${pad(z.hour)}:${pad(z.minute)}${withSeconds ? `:${pad(z.second)}` : ''}` : '';
  return digitsFor(`${date}${time}`, digits);
}

/**
 * Formatters for the chart library: crosshair label, axis tick marks and
 * prices. `tickMarkType` follows the v4 enum: 0 Year, 1 Month, 2 DayOfMonth,
 * 3 Time, 4 TimeWithSeconds. The library places month/year ticks on Gregorian
 * boundaries; in Jalali mode those ticks are labelled with the full Jalali day
 * and month ("۱۱ اسفند") rather than a bare month name, so a tick never claims
 * a Jalali month starts where it does not.
 */
export function chartFormatters({ calendar = 'jalali', digits = 'fa', timeZone = 'Asia/Tehran', intraday = false } = {}) {
  const toMs = (t) => (typeof t === 'number' ? t * 1000 : Date.UTC(t.year, t.month - 1, t.day));
  const timeFormatter = (t) => formatDate(toMs(t), { calendar, digits, withTime: intraday, timeZone });
  const tickMarkFormatter = (t, type) => {
    const ms = toMs(t);
    const z = zonedParts(ms, timeZone);
    let text;
    if (type === 3 || type === 4) {
      text = `${pad(z.hour)}:${pad(z.minute)}${type === 4 ? `:${pad(z.second)}` : ''}`;
    } else if (calendar === 'jalali') {
      const j = toJalali(z.year, z.month, z.day);
      if (type === 0) text = `${j.jy}`;
      else if (type === 1) text = `${j.jd} ${JALALI_MONTHS[j.jm - 1]}`;
      else text = `${j.jd}`;
    } else {
      const months = digits === 'fa' ? GREGORIAN_MONTHS_FA : GREGORIAN_MONTHS_EN;
      if (type === 0) text = `${z.year}`;
      else if (type === 1) text = months[z.month - 1];
      else text = `${z.day}`;
    }
    return digitsFor(text, digits);
  };
  const priceFormatter = (p) => {
    const abs = Math.abs(p);
    const text = abs >= 1000 ? p.toFixed(0) : abs >= 1 ? p.toFixed(2) : p.toFixed(4);
    return digitsFor(text, digits);
  };
  return { timeFormatter, tickMarkFormatter, priceFormatter };
}
