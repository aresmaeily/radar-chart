/**
 * Versioned market session calendars.
 *
 * A calendar answers three questions deterministically and without network:
 *   - is this civil date a trading day here, and why not if not;
 *   - what are the session windows (UTC instants) of that day;
 *   - which trading day does an instant belong to (the key daily aggregation uses).
 *
 * Calendars carry a `version` and a `status`. Anything derived from a dataset
 * that can change after publication (holidays, ad-hoc closures) is PROVISIONAL,
 * and a date outside the holiday dataset's coverage is reported with
 * `holidayCoverage: false` — never silently treated as a verified trading day.
 */

import { CalendarError, toJalali, zonedParts } from './jalali.js';
import { iranHolidayOn, IR_HOLIDAYS_VERSION, IR_HOLIDAYS_SOURCE } from './holidays-ir.js';
import { NYSE_HOLIDAYS, NYSE_EARLY_CLOSES, NYSE_HOLIDAYS_COVERAGE, NYSE_HOLIDAYS_VERSION, NYSE_HOLIDAYS_SOURCE } from './us-holidays.js';

const DAY_MS = 86400000;

const TSE_SOURCE = Object.freeze({
  note: 'Equities & equity funds: trading days Saturday–Wednesday; pre-opening 08:45–09:00; continuous 09:00–12:30 Asia/Tehran (restored 1405/03/16 after the wartime schedule). Closing-price auction (TAL, 12:45–13:00, first/second markets only) is not modelled.',
  urls: [
    'https://fa.wikipedia.org/wiki/بورس_اوراق_بهادار_تهران',
    'https://www.mehrnews.com/news/6971096',
    'https://learning.emofid.com/trading-hours',
  ],
  retrieved: '2026-12-12',
});

const iranCalendar = (id, nameFa, nameEn) => Object.freeze({
  id,
  nameFa,
  nameEn,
  version: `${id}@2026.12.r1`,
  status: 'PROVISIONAL',
  kind: 'daily-sessions',
  timeZone: 'Asia/Tehran',
  // JS weekday numbers (Sun=0 … Sat=6): Sat, Sun, Mon, Tue, Wed.
  tradingWeekdays: Object.freeze([6, 0, 1, 2, 3]),
  phases: Object.freeze([
    Object.freeze({ id: 'PRE_OPEN', start: '08:45', end: '09:00', trades: false }),
    Object.freeze({ id: 'CONTINUOUS', start: '09:00', end: '12:30', trades: true }),
  ]),
  holidays: Object.freeze({ dataset: IR_HOLIDAYS_VERSION, source: IR_HOLIDAYS_SOURCE }),
  source: TSE_SOURCE,
});

export const MARKET_CALENDARS = Object.freeze({
  IR_TSE: iranCalendar('IR_TSE', 'بورس اوراق بهادار تهران', 'Tehran Stock Exchange'),
  IR_IFB: iranCalendar('IR_IFB', 'فرابورس ایران', 'Iran Fara Bourse'),
  FOREX_24X5: Object.freeze({
    id: 'FOREX_24X5',
    nameFa: 'فارکس ۲۴×۵',
    nameEn: 'Forex 24x5',
    version: 'FOREX_24X5@2026.12.r1',
    status: 'CONVENTION',
    kind: 'rolling-week',
    timeZone: 'America/New_York',
    // Week opens Sunday 17:00 New York and closes Friday 17:00 New York; the
    // trading day rolls at 17:00 New York (the day labelled D runs D-1 17:00 -> D 17:00).
    weekOpen: Object.freeze({ weekday: 0, time: '17:00' }),
    weekClose: Object.freeze({ weekday: 5, time: '17:00' }),
    rollover: '17:00',
    tradingWeekdays: Object.freeze([1, 2, 3, 4, 5]),
    phases: Object.freeze([Object.freeze({ id: 'OPEN', start: '17:00', end: '17:00', trades: true, spansPreviousDay: true })]),
    holidays: Object.freeze({ dataset: null, note: 'No forex holiday dataset: liquidity holidays (e.g. 25 Dec, 1 Jan) are not modelled; venue-specific.' }),
    source: Object.freeze({ note: 'Market convention (New York 17:00 close); not a venue rulebook.' }),
  }),
  US_INDEX_NYSE: Object.freeze({
    id: 'US_INDEX_NYSE',
    nameFa: 'شاخص‌های آمریکا (جلسه NYSE)',
    nameEn: 'US indices (NYSE core session)',
    version: 'US_INDEX_NYSE@2026.12.r1',
    status: 'PROVISIONAL',
    kind: 'daily-sessions',
    timeZone: 'America/New_York',
    tradingWeekdays: Object.freeze([1, 2, 3, 4, 5]),
    phases: Object.freeze([
      Object.freeze({ id: 'PRE_OPEN', start: '06:30', end: '09:30', trades: false }),
      Object.freeze({ id: 'CORE', start: '09:30', end: '16:00', trades: true, earlyCloseEnd: '13:00' }),
    ]),
    holidays: Object.freeze({ dataset: NYSE_HOLIDAYS_VERSION, source: NYSE_HOLIDAYS_SOURCE }),
    source: Object.freeze({ url: 'https://www.nyse.com/markets/hours-calendars', retrieved: '2026-12-12' }),
  }),
});

export function listMarketCalendars() {
  return Object.values(MARKET_CALENDARS).map((c) => ({ id: c.id, nameFa: c.nameFa, nameEn: c.nameEn, version: c.version, status: c.status, timeZone: c.timeZone }));
}

export function getMarketCalendar(id) {
  const cal = MARKET_CALENDARS[id];
  if (!cal) throw new CalendarError(`unknown market calendar "${id}"`, 'CALENDAR_UNKNOWN');
  return cal;
}

const pad2 = (n) => String(n).padStart(2, '0');
export const dateKey = ({ year, month, day }) => `${year}-${pad2(month)}-${pad2(day)}`;

function parseKey(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key));
  if (!m) throw new CalendarError(`date key must be YYYY-MM-DD, got "${key}"`, 'CALENDAR_PARSE');
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) throw new CalendarError(`invalid date "${key}"`, 'CALENDAR_PARSE');
  return { year, month, day };
}

function shiftKey(key, days) {
  const { year, month, day } = parseKey(key);
  const d = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  return dateKey({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

function weekdayOfKey(key) {
  const { year, month, day } = parseKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/**
 * The UTC instant of a wall-clock time in an IANA zone. Two-pass offset
 * resolution, correct across DST transitions for times that exist.
 */
export function zonedTimeToUtc(timeZone, year, month, day, hour = 0, minute = 0) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  for (let i = 0; i < 3; i += 1) {
    const p = zonedParts(guess, timeZone);
    const seen = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const delta = target - seen;
    if (delta === 0) return guess;
    guess += delta;
  }
  return guess;
}

const hm = (s) => s.split(':').map(Number);

/** Trading-day status of a civil date (YYYY-MM-DD, in the calendar's own zone). */
export function tradingDayStatus(calendarId, key) {
  const cal = getMarketCalendar(calendarId);
  const { year, month, day } = parseKey(key);
  const weekday = weekdayOfKey(key);
  const base = { date: key, calendarId: cal.id, calendarVersion: cal.version, holiday: null, earlyClose: false };
  if (cal.id === 'IR_TSE' || cal.id === 'IR_IFB') {
    const j = toJalali(year, month, day);
    const { holiday, coverage } = iranHolidayOn(j.jy, j.jm, j.jd);
    const jalali = `${j.jy}/${pad2(j.jm)}/${pad2(j.jd)}`;
    if (!cal.tradingWeekdays.includes(weekday)) return { ...base, jalali, trading: false, reason: 'WEEKEND', holidayCoverage: coverage };
    if (holiday) return { ...base, jalali, trading: false, reason: 'HOLIDAY', holiday, holidayCoverage: true };
    return { ...base, jalali, trading: true, reason: coverage ? 'OPEN' : 'OPEN_UNVERIFIED_HOLIDAYS', holidayCoverage: coverage };
  }
  if (cal.id === 'US_INDEX_NYSE') {
    const coverage = NYSE_HOLIDAYS_COVERAGE.includes(year);
    if (!cal.tradingWeekdays.includes(weekday)) return { ...base, trading: false, reason: 'WEEKEND', holidayCoverage: coverage };
    if (NYSE_HOLIDAYS.includes(key)) return { ...base, trading: false, reason: 'HOLIDAY', holiday: { date: key }, holidayCoverage: true };
    return { ...base, trading: true, reason: coverage ? 'OPEN' : 'OPEN_UNVERIFIED_HOLIDAYS', holidayCoverage: coverage, earlyClose: NYSE_EARLY_CLOSES.includes(key) };
  }
  // FOREX_24X5
  if (!cal.tradingWeekdays.includes(weekday)) return { ...base, trading: false, reason: 'WEEKEND', holidayCoverage: false };
  return { ...base, trading: true, reason: 'OPEN_NO_HOLIDAY_DATASET', holidayCoverage: false };
}

/** Session windows (UTC ms) for a trading day; [] when the day does not trade. */
export function sessionWindows(calendarId, key) {
  const cal = getMarketCalendar(calendarId);
  const status = tradingDayStatus(calendarId, key);
  if (!status.trading) return [];
  const { year, month, day } = parseKey(key);
  if (cal.kind === 'rolling-week') {
    const prev = parseKey(shiftKey(key, -1));
    const [h, m] = hm(cal.rollover);
    return [{
      phase: 'OPEN',
      trades: true,
      startMs: zonedTimeToUtc(cal.timeZone, prev.year, prev.month, prev.day, h, m),
      endMs: zonedTimeToUtc(cal.timeZone, year, month, day, h, m),
    }];
  }
  return cal.phases.map((p) => {
    const [sh, sm] = hm(p.start);
    const [eh, em] = hm(status.earlyClose && p.earlyCloseEnd ? p.earlyCloseEnd : p.end);
    return {
      phase: p.id,
      trades: p.trades,
      startMs: zonedTimeToUtc(cal.timeZone, year, month, day, sh, sm),
      endMs: zonedTimeToUtc(cal.timeZone, year, month, day, eh, em),
    };
  });
}

/** Civil date (in the calendar zone) on which an instant falls. */
export function localDateKey(calendarId, ms) {
  const cal = getMarketCalendar(calendarId);
  return dateKey(zonedParts(ms, cal.timeZone));
}

/**
 * The trading day an instant belongs to — the bucket key for session-aware
 * daily aggregation. For forex the day rolls at 17:00 New York.
 */
export function tradingDayKey(calendarId, ms) {
  const cal = getMarketCalendar(calendarId);
  if (cal.kind === 'rolling-week') {
    const p = zonedParts(ms, cal.timeZone);
    const [h, m] = hm(cal.rollover);
    const local = dateKey(p);
    return p.hour * 60 + p.minute >= h * 60 + m ? shiftKey(local, 1) : local;
  }
  return localDateKey(calendarId, ms);
}

/** Phase at an instant: {phase, trades, tradingDay, reason}. */
export function phaseAt(calendarId, ms) {
  const key = tradingDayKey(calendarId, ms);
  const status = tradingDayStatus(calendarId, key);
  if (!status.trading) return { phase: 'CLOSED', trades: false, tradingDay: key, reason: status.reason };
  for (const w of sessionWindows(calendarId, key)) {
    if (ms >= w.startMs && ms < w.endMs) return { phase: w.phase, trades: w.trades, tradingDay: key, reason: status.reason };
  }
  return { phase: 'CLOSED', trades: false, tradingDay: key, reason: 'OUTSIDE_SESSION' };
}

/** Trading days between two keys, inclusive. Refuses ranges over 20 years. */
export function listTradingDays(calendarId, fromKey, toKey) {
  parseKey(fromKey);
  parseKey(toKey);
  if (toKey < fromKey) throw new CalendarError('toKey precedes fromKey', 'CALENDAR_RANGE');
  const out = [];
  let key = fromKey;
  for (let guard = 0; key <= toKey; guard += 1) {
    if (guard > 7400) throw new CalendarError('range too long (max ~20 years)', 'CALENDAR_RANGE');
    if (tradingDayStatus(calendarId, key).trading) out.push(key);
    key = shiftKey(key, 1);
  }
  return out;
}

export function nextTradingDay(calendarId, key) {
  let k = shiftKey(key, 1);
  for (let i = 0; i < 60; i += 1) {
    if (tradingDayStatus(calendarId, k).trading) return k;
    k = shiftKey(k, 1);
  }
  throw new CalendarError('no trading day within 60 days', 'CALENDAR_RANGE');
}
