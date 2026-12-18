import test from 'node:test';
import assert from 'node:assert/strict';

import { toJalali, toGregorian, jalaliMonthLength, isLeapJalaliYear, formatDate, chartFormatters } from '../src/jalali.js';
import { normalizePersian, searchSymbols, toPersianDigits, toLatinDigits, formatNumber } from '../src/persian.js';
import { SyntheticFeedAdapter, SAMPLE_SYMBOLS } from '../src/synthetic-feed.js';

test('Jalali conversion matches fixed reference dates', () => {
  assert.deepEqual(toJalali(2024, 3, 20), { jy: 1403, jm: 1, jd: 1 }); // Nowruz 1403
  assert.deepEqual(toJalali(2025, 3, 21), { jy: 1404, jm: 1, jd: 1 }); // Nowruz 1404
  assert.deepEqual(toJalali(2026, 12, 12), { jy: 1405, jm: 9, jd: 21 });
  assert.deepEqual(toGregorian(1403, 12, 30), { gy: 2025, gm: 3, gd: 20 }); // 1403 is leap
  assert.equal(isLeapJalaliYear(1403), true);
  assert.equal(isLeapJalaliYear(1404), false);
  assert.equal(jalaliMonthLength(1404, 12), 29);
});

test('every day from 1350 to 1450 round-trips and days are contiguous', () => {
  let prev = null;
  for (let jy = 1350; jy <= 1450; jy += 1) {
    for (let jm = 1; jm <= 12; jm += 1) {
      for (let jd = 1; jd <= jalaliMonthLength(jy, jm); jd += 1) {
        const g = toGregorian(jy, jm, jd);
        assert.deepEqual(toJalali(g.gy, g.gm, g.gd), { jy, jm, jd });
        const ms = Date.UTC(g.gy, g.gm - 1, g.gd);
        if (prev !== null) assert.equal(ms - prev, 86400000, `${jy}/${jm}/${jd}`);
        prev = ms;
      }
    }
  }
});

test('dates format in Asia/Tehran with the chosen calendar and digits', () => {
  const ms = Date.UTC(2026, 11, 12, 21, 0); // 00:30 next day in Tehran
  assert.equal(formatDate(ms, { calendar: 'jalali', digits: 'latin', withTime: true }), '1405/09/22 00:30');
  assert.equal(formatDate(ms, { calendar: 'gregorian', digits: 'latin' }), '2026-12-13');
  assert.equal(formatDate(ms, { digits: 'fa' }), '۱۴۰۵/۰۹/۲۲');
  const f = chartFormatters({ calendar: 'jalali', digits: 'fa' });
  assert.equal(f.tickMarkFormatter(Date.UTC(2024, 2, 20) / 1000, 0), '۱۴۰۳');
  assert.equal(f.tickMarkFormatter(Date.UTC(2024, 2, 20) / 1000, 1), '۱ فروردین');
  assert.equal(f.priceFormatter(1234.567), '۱۲۳۵');
});

test('Persian normalisation folds Arabic letters, digits, ZWNJ and diacritics', () => {
  assert.equal(normalizePersian('ملي'), normalizePersian('ملی'));
  assert.equal(normalizePersian('كگل'), 'کگل');
  assert.equal(normalizePersian('می‌رود'), 'میرود');
  assert.equal(normalizePersian('۱۲٣'), '123');
  assert.equal(toLatinDigits(toPersianDigits('12.5')), '12.5');
  assert.equal(formatNumber(1234.5, { digits: 'fa', decimals: 1 }), '۱٬۲۳۴٫۵');
});

test('symbol search ranks exact id, prefix, then name matches', () => {
  const found = searchSymbols(SAMPLE_SYMBOLS, 'ذوب');
  assert.equal(found[0].id, 'ذوب');
  assert.ok(searchSymbols(SAMPLE_SYMBOLS, 'اصفهان').map((s) => s.id).includes('شپنا'));
  assert.deepEqual(searchSymbols(SAMPLE_SYMBOLS, 'zzz'), []);
});

test('the synthetic feed spaces bars by timeframe, differs per symbol and refuses tick intervals', () => {
  const feed = new SyntheticFeedAdapter();
  const h = feed.getSeries({ symbol: 'فولاد', timeframe: '1h', limit: 50 });
  assert.equal(h.bars[1].time - h.bars[0].time, 3600000);
  assert.equal(h.verified, false);
  assert.equal(h.provenance, 'SEEDED_FIXTURE');
  const other = feed.getSeries({ symbol: 'خودرو', timeframe: '1h', limit: 50 });
  assert.notEqual(other.bars[10].close, h.bars[10].close);
  assert.throws(() => feed.getSeries({ symbol: 'فولاد', timeframe: '100T' }), (e) => e.code === 'TICK_DATA_REQUIRED');
  assert.throws(() => feed.getSeries({ symbol: 'فولاد', timeframe: '10R' }), (e) => e.code === 'TICK_DATA_REQUIRED');
});

test('the synthetic feed seeds per symbol AND timeframe, aligns buckets and never dates a bar in the future', () => {
  const now = Date.UTC(2026, 11, 15, 10, 17, 3);
  const feed = new SyntheticFeedAdapter({ end: Date.UTC(2030, 0, 1), now: () => now });
  for (const timeframe of ['1m', '5m', '15m', '1h', '4h', '1D', '1W', '1M']) {
    const { bars } = feed.getSeries({ symbol: 'فولاد', timeframe, limit: 300 });
    assert.equal(bars.length, 300, timeframe);
    const step = bars[1].time - bars[0].time;
    for (let i = 1; i < bars.length; i += 1) assert.equal(bars[i].time - bars[i - 1].time, step, `${timeframe} spacing`);
    // the last bar has opened AND closed by now: nothing in the future
    assert.ok(bars.at(-1).time + step <= now, `${timeframe} last bar closed by now`);
    assert.ok(now - (bars.at(-1).time + step) < step, `${timeframe} last bar is the most recent closed bucket`);
  }
  const w = feed.getSeries({ symbol: 'فولاد', timeframe: '1W', limit: 10 }).bars;
  for (const bar of w) assert.equal(new Date(bar.time).getUTCDay(), 6, 'weekly bars open on Saturday');
  const d = feed.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 200 }).bars;
  const d2 = feed.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 200 }).bars;
  assert.deepEqual(d, d2, 'deterministic');
  const closes = (s, tf) => feed.getSeries({ symbol: s, timeframe: tf, limit: 200 }).bars.map((b) => b.close);
  // different timeframes of one symbol are different walks…
  assert.notDeepEqual(closes('فولاد', '1D').slice(-50).map((x) => x / closes('فولاد', '1D')[0]), closes('فولاد', '4h').slice(-50).map((x) => x / closes('فولاد', '4h')[0]));
  // …and every sample symbol differs from every other
  const lasts = SAMPLE_SYMBOLS.map((s) => closes(s.id, '1D').join(','));
  assert.equal(new Set(lasts).size, SAMPLE_SYMBOLS.length);
});

test('the app uses chart-core\'s canonical calendar and Persian functions, not private copies', async () => {
  const core = await import('../../../packages/chart-core/src/calendar/jalali.js');
  const corePersian = await import('../../../packages/chart-core/src/market/persian.js');
  const app = await import('../src/jalali.js');
  const appPersian = await import('../src/persian.js');
  // identical function objects: there is one implementation
  assert.equal(app.toJalali, core.toJalali);
  assert.equal(app.toGregorian, core.toGregorian);
  assert.equal(app.jalaliMonthLength, core.jalaliMonthLength);
  assert.equal(app.isLeapJalaliYear, core.isJalaliLeapYear);
  assert.equal(app.zonedParts, core.zonedParts);
  assert.equal(appPersian.comparePersian, corePersian.comparePersian);
  for (const s of ['ملي', 'كگل', 'می‌رود', '۱۲٣', 'ايران خودرو', 'فولادِ', 'ذوب‌آهن']) assert.equal(appPersian.normalizePersian(s), corePersian.normalizePersian(s), s);
  // formatDate's Jalali output is chart-core's formatJalali
  const ms = Date.UTC(2026, 11, 12, 21, 0);
  assert.equal(app.formatDate(ms, { withTime: true }), core.formatJalali(ms, { pattern: 'YYYY/MM/DD HH:mm', digits: 'fa' }));
});

test('symbol search goes through InstrumentMaster: Latin tickers, English names and Arabic letters find the symbol', () => {
  assert.equal(searchSymbols(SAMPLE_SYMBOLS, 'FOLD')[0].id, 'فولاد');
  assert.equal(searchSymbols(SAMPLE_SYMBOLS, 'mobarakeh')[0].id, 'فولاد');
  assert.equal(searchSymbols(SAMPLE_SYMBOLS, 'ملي')[0].id, 'فملی');
  assert.equal(searchSymbols(SAMPLE_SYMBOLS, 'كگل')[0].id, 'کگل');
  assert.equal(searchSymbols(SAMPLE_SYMBOLS, '').length, SAMPLE_SYMBOLS.length);
});
