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
