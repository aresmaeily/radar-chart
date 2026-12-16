/**
 * Date presentation for the web app — a thin adapter over the canonical
 * chart-core calendar (packages/chart-core/src/calendar). Nothing here
 * converts calendars on its own: Gregorian↔Jalali, the Asia/Tehran wall clock
 * and Jalali formatting all come from chart-core, so the app, the API and the
 * tests agree on one implementation (wave 2 replaced the app's private
 * provisional converter).
 *
 * What stays here is presentation only: the chart library's formatter shapes
 * (crosshair label, tick marks, prices) and the Gregorian alternative.
 */

import {
  toJalali,
  toGregorian,
  jalaliMonthLength,
  isJalaliLeapYear,
  zonedParts,
  instantToJalali,
  formatJalali,
  JALALI_MONTHS_FA,
  WEEKDAYS_FA,
} from '../../../packages/chart-core/src/calendar/jalali.js';
import { digitsFor } from './persian.js';

export { toJalali, toGregorian, jalaliMonthLength, zonedParts, instantToJalali, formatJalali, WEEKDAYS_FA };
/** Back-compatible name used by the app's tests; same function as chart-core's isJalaliLeapYear. */
export const isLeapJalaliYear = isJalaliLeapYear;
export const JALALI_MONTHS = JALALI_MONTHS_FA;
export const GREGORIAN_MONTHS_FA = Object.freeze(['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر']);
export const GREGORIAN_MONTHS_EN = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);

const pad = (n) => String(n).padStart(2, '0');

/** ISO-style Gregorian (UTC) text; never throws. Used when Jalali/zoned formatting cannot. */
export function isoFallback(ms, { digits = 'fa', withTime = false, withSeconds = false } = {}) {
  const d = new Date(ms);
  if (!Number.isFinite(ms) || Number.isNaN(d.getTime())) return digitsFor('—', digits);
  const iso = d.toISOString(); // e.g. -001617-03-01T00:00:00.000Z
  const [date, rest] = iso.split('T');
  const time = withTime ? ` ${rest.slice(0, withSeconds ? 8 : 5)}` : '';
  return digitsFor(`${date}${time}`, digits);
}

/**
 * Format an instant for display.
 * @param {number} ms epoch milliseconds
 * @param {object} o calendar 'jalali'|'gregorian', digits 'fa'|'latin', withTime, withSeconds, timeZone
 */
export function formatDate(ms, { calendar = 'jalali', digits = 'fa', withTime = false, withSeconds = false, timeZone = 'Asia/Tehran' } = {}) {
  if (calendar === 'jalali') {
    const pattern = `YYYY/MM/DD${withTime ? ` HH:mm${withSeconds ? ':ss' : ''}` : ''}`;
    try {
      return formatJalali(ms, { timeZone, pattern, digits: digits === 'fa' ? 'fa' : 'latin' });
    } catch {
      // DEF-W3-003: outside the Jalali range (or a bad instant) a formatter
      // must never throw out of a tick/crosshair callback; fall back to ISO.
      return isoFallback(ms, { digits, withTime, withSeconds });
    }
  }
  let z;
  try {
    z = zonedParts(ms, timeZone);
  } catch {
    return isoFallback(ms, { digits, withTime, withSeconds });
  }
  const time = withTime ? ` ${pad(z.hour)}:${pad(z.minute)}${withSeconds ? `:${pad(z.second)}` : ''}` : '';
  return digitsFor(`${z.year}-${pad(z.month)}-${pad(z.day)}${time}`, digits);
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
    try {
      return tickText(t, type);
    } catch {
      const ms = toMs(t);
      const iso = isoFallback(ms, { digits: 'latin', withTime: type === 3 || type === 4, withSeconds: type === 4 });
      return digitsFor(type === 0 ? iso.split('-').slice(0, -2).join('-') : iso, digits);
    }
  };
  const tickText = (t, type) => {
    const ms = toMs(t);
    const z = zonedParts(ms, timeZone);
    let text;
    if (type === 3 || type === 4) {
      text = `${pad(z.hour)}:${pad(z.minute)}${type === 4 ? `:${pad(z.second)}` : ''}`;
    } else if (calendar === 'jalali') {
      const j = instantToJalali(ms, timeZone);
      if (type === 0) text = `${j.jy}`;
      else if (type === 1) text = `${j.jd} ${JALALI_MONTHS_FA[j.jm - 1]}`;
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
