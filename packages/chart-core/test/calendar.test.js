import test from 'node:test';
import assert from 'node:assert/strict';

import {
  toJalali, toGregorian, isJalaliLeapYear, jalaliMonthLength, jalaliToEpochDay, epochDayToJalali,
  parseJalali, formatJalali, toLatinDigits, toPersianDigits, jalaliWeekday, addJalaliMonths, jalaliMonthRange,
  instantToJalali, CalendarError, IR_HOLIDAYS, IR_HOLIDAYS_COVERAGE,
  tradingDayStatus, sessionWindows, phaseAt, tradingDayKey, listTradingDays, nextTradingDay, getMarketCalendar,
  listMarketCalendars, zonedTimeToUtc,
} from '../src/index.js';

test('Jalali anchors required by the directive', () => {
  assert.deepEqual(toGregorian(1403, 1, 1), { gy: 2024, gm: 3, gd: 20 });
  assert.deepEqual(toGregorian(1404, 1, 1), { gy: 2025, gm: 3, gd: 21 });
  assert.deepEqual(toJalali(2024, 3, 20), { jy: 1403, jm: 1, jd: 1 });
  assert.deepEqual(toJalali(2025, 3, 21), { jy: 1404, jm: 1, jd: 1 });
  assert.deepEqual(toJalali(2025, 3, 20), { jy: 1403, jm: 12, jd: 30 }, '1403 is leap: 30 Esfand exists');
  assert.deepEqual(toGregorian(1405, 1, 1), { gy: 2026, gm: 3, gd: 21 });
  assert.deepEqual(toJalali(1979, 2, 11), { jy: 1357, jm: 11, jd: 22 });
  assert.deepEqual(toJalali(2000, 1, 1), { jy: 1378, jm: 10, jd: 11 });
});

test('leap years: known leap and common years', () => {
  for (const y of [1370, 1375, 1379, 1383, 1387, 1391, 1395, 1399, 1403, 1408]) assert.equal(isJalaliLeapYear(y), true, `${y} leap`);
  for (const y of [1400, 1401, 1402, 1404, 1405, 1406, 1407]) assert.equal(isJalaliLeapYear(y), false, `${y} common`);
  assert.equal(jalaliMonthLength(1403, 12), 30);
  assert.equal(jalaliMonthLength(1404, 12), 29);
  assert.equal(jalaliMonthLength(1404, 6), 31);
  assert.equal(jalaliMonthLength(1404, 7), 30);
  assert.throws(() => toGregorian(1404, 12, 30), CalendarError);
});

test('exhaustive round-trip over every day of Jalali 1300..1500 with contiguous days', () => {
  let prev = null;
  let days = 0;
  for (let jy = 1300; jy <= 1500; jy += 1) {
    const yearLen = isJalaliLeapYear(jy) ? 366 : 365;
    let count = 0;
    for (let jm = 1; jm <= 12; jm += 1) {
      for (let jd = 1; jd <= jalaliMonthLength(jy, jm); jd += 1) {
        const ed = jalaliToEpochDay(jy, jm, jd);
        if (prev !== null) assert.equal(ed, prev + 1, `gap at ${jy}/${jm}/${jd}`);
        prev = ed;
        const back = epochDayToJalali(ed);
        assert.deepEqual(back, { jy, jm, jd });
        const g = toGregorian(jy, jm, jd);
        assert.deepEqual(toJalali(g.gy, g.gm, g.gd), { jy, jm, jd });
        count += 1;
        days += 1;
      }
    }
    assert.equal(count, yearLen);
  }
  assert.ok(days > 73000);
});

test('Nowruz always falls on 20, 21 or 22 March in 1300..1500', () => {
  for (let jy = 1300; jy <= 1500; jy += 1) {
    const g = toGregorian(jy, 1, 1);
    assert.equal(g.gm, 3);
    assert.ok(g.gd >= 20 && g.gd <= 22, `${jy}: ${g.gd}`);
  }
});

test('weekday, digits, parsing and formatting', () => {
  assert.equal(jalaliWeekday(1405, 1, 1), 0, '1405/01/01 is Saturday');
  assert.equal(jalaliWeekday(1404, 1, 1), 6, '1404/01/01 is Friday');
  assert.equal(toLatinDigits('۱۴۰۳/۰۱/٠١'), '1403/01/01');
  assert.equal(toPersianDigits('1403/01/01'), '۱۴۰۳/۰۱/۰۱');
  assert.deepEqual(parseJalali('۱۴۰۳-۱-۱'), { jy: 1403, jm: 1, jd: 1 });
  assert.throws(() => parseJalali('1404/12/30'), CalendarError);
  assert.throws(() => parseJalali('hello'), (e) => e.code === 'CALENDAR_PARSE');
  // 2024-03-19 21:00Z is already 1403/01/01 00:30 in Tehran: the zone matters.
  const ms = Date.UTC(2024, 2, 19, 21, 0);
  assert.deepEqual({ ...instantToJalali(ms) }, { jy: 1403, jm: 1, jd: 1, hour: 0, minute: 30, second: 0 });
  assert.equal(formatJalali(ms, { pattern: 'YYYY/MM/DD HH:mm', digits: 'latin' }), '1403/01/01 00:30');
  assert.equal(formatJalali(ms, { pattern: 'dddd DD MMMM YYYY' }), 'چهارشنبه ۰۱ فروردین ۱۴۰۳');
  assert.deepEqual(addJalaliMonths({ jy: 1403, jm: 6, jd: 31 }, 6), { jy: 1403, jm: 12, jd: 30 });
  assert.deepEqual(addJalaliMonths({ jy: 1404, jm: 6, jd: 31 }, 6), { jy: 1404, jm: 12, jd: 29 });
  assert.deepEqual(addJalaliMonths({ jy: 1404, jm: 1, jd: 1 }, -1), { jy: 1403, jm: 12, jd: 1 });
  const r = jalaliMonthRange(1404, 12);
  assert.equal(r.lastEpochDay - r.firstEpochDay, 28);
});

test('out-of-range years refuse with a typed error', () => {
  assert.throws(() => isJalaliLeapYear(0), (e) => e.code === 'CALENDAR_OUT_OF_RANGE');
  assert.throws(() => isJalaliLeapYear(3178), (e) => e.code === 'CALENDAR_OUT_OF_RANGE');
  assert.throws(() => toJalali(2024, 2, 30), CalendarError);
});

test('holiday dataset: 26 days per covered year, valid dates, declared provisional', () => {
  for (const y of IR_HOLIDAYS_COVERAGE) {
    const days = IR_HOLIDAYS.filter((h) => h.date.startsWith(`${y}/`));
    assert.equal(days.length, 26, `${y} has 26 official holidays`);
    for (const h of days) assert.doesNotThrow(() => parseJalali(h.date));
  }
  assert.equal(getMarketCalendar('IR_TSE').status, 'PROVISIONAL');
});

test('TSE: Sat–Wed sessions, Thu/Fri weekend, holidays closed, coverage reported', () => {
  assert.equal(tradingDayStatus('IR_TSE', '2026-12-12').trading, true); // Sat 1405/09/21
  const thu = tradingDayStatus('IR_TSE', '2026-12-17');
  assert.deepEqual([thu.trading, thu.reason], [false, 'WEEKEND']);
  const hol = tradingDayStatus('IR_TSE', '2026-12-23'); // 1405/10/02 Imam Ali birthday (Wed)
  assert.deepEqual([hol.trading, hol.reason, hol.jalali], [false, 'HOLIDAY', '1405/10/02']);
  const nowruz = tradingDayStatus('IR_IFB', '2026-03-22');
  assert.equal(nowruz.reason, 'HOLIDAY');
  const uncovered = tradingDayStatus('IR_TSE', '2030-01-05');
  assert.equal(uncovered.holidayCoverage, false);
  assert.equal(uncovered.reason, 'OPEN_UNVERIFIED_HOLIDAYS');

  const w = sessionWindows('IR_TSE', '2026-12-13');
  assert.deepEqual(w.map((x) => x.phase), ['PRE_OPEN', 'CONTINUOUS']);
  assert.equal(w[0].startMs, Date.UTC(2026, 11, 13, 5, 15), '08:45 Tehran = 05:15Z');
  assert.equal(w[1].startMs, Date.UTC(2026, 11, 13, 5, 30));
  assert.equal(w[1].endMs, Date.UTC(2026, 11, 13, 9, 0), '12:30 Tehran = 09:00Z');
  assert.deepEqual(sessionWindows('IR_TSE', '2026-12-17'), []);
  assert.equal(phaseAt('IR_TSE', Date.UTC(2026, 11, 13, 5, 20)).phase, 'PRE_OPEN');
  assert.equal(phaseAt('IR_TSE', Date.UTC(2026, 11, 13, 6, 0)).phase, 'CONTINUOUS');
  assert.equal(phaseAt('IR_TSE', Date.UTC(2026, 11, 13, 9, 0)).reason, 'OUTSIDE_SESSION');
  assert.equal(nextTradingDay('IR_TSE', '2026-12-22'), '2026-12-26', 'Wed holiday + Thu/Fri weekend');
  // Esfand 1405 (2027-02-20..2027-03-20): count the trading days independently.
  const days = listTradingDays('IR_TSE', '2027-02-20', '2027-03-20');
  assert.ok(!days.includes('2027-03-10') && !days.includes('2027-03-11'), 'Eid al-Fitr 1405/12/19-20 closed');
  assert.ok(!days.includes('2027-03-20'), '1405/12/29 oil nationalisation day closed');
});

test('Forex 24x5: Sunday 17:00 NY open, Friday 17:00 NY close, day rolls at 17:00 NY', () => {
  const mon = sessionWindows('FOREX_24X5', '2026-07-06');
  assert.equal(mon[0].startMs, Date.UTC(2026, 6, 5, 21, 0), 'Sun 17:00 EDT');
  assert.equal(mon[0].endMs, Date.UTC(2026, 6, 6, 21, 0));
  const winter = sessionWindows('FOREX_24X5', '2026-12-14');
  assert.equal(winter[0].startMs, Date.UTC(2026, 11, 13, 22, 0), 'Sun 17:00 EST');
  assert.equal(tradingDayKey('FOREX_24X5', Date.UTC(2026, 11, 14, 22, 30)), '2026-12-15');
  assert.equal(phaseAt('FOREX_24X5', Date.UTC(2026, 11, 12, 12, 0)).phase, 'CLOSED', 'Saturday closed');
  assert.equal(phaseAt('FOREX_24X5', Date.UTC(2026, 11, 13, 23, 0)).phase, 'OPEN', 'Sunday evening open');
  assert.equal(phaseAt('FOREX_24X5', Date.UTC(2026, 11, 11, 22, 30)).phase, 'CLOSED', 'Friday after 17:00 NY closed');
});

test('US index (NYSE core): DST-aware, holidays and early close', () => {
  const summer = sessionWindows('US_INDEX_NYSE', '2026-07-06');
  assert.equal(summer.at(-1).startMs, Date.UTC(2026, 6, 6, 13, 30));
  const winter = sessionWindows('US_INDEX_NYSE', '2026-12-14');
  assert.equal(winter.at(-1).startMs, Date.UTC(2026, 11, 14, 14, 30));
  assert.equal(tradingDayStatus('US_INDEX_NYSE', '2026-12-25').reason, 'HOLIDAY');
  const early = sessionWindows('US_INDEX_NYSE', '2026-11-27');
  assert.equal(early.at(-1).endMs, Date.UTC(2026, 10, 27, 18, 0), '13:00 EST early close');
  assert.equal(zonedTimeToUtc('America/New_York', 2026, 3, 8, 12, 0), Date.UTC(2026, 2, 8, 16, 0), 'first EDT day');
  assert.ok(listMarketCalendars().every((c) => c.version.includes('@')));
  assert.throws(() => getMarketCalendar('NOPE'), (e) => e.code === 'CALENDAR_UNKNOWN');
});
