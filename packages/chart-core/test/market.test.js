import test from 'node:test';
import assert from 'node:assert/strict';

import {
  normalizePersian, normalizeDigits, toPersianDisplay, comparePersian, sortPersian, formatPersianNumber,
  InstrumentMaster, INSTRUMENT_FIXTURES, InstrumentError, validateInstrument, roundToTick, priceLimits, isWithinPriceLimits,
  priceLimitedSeries, priceLimitViolations, tradingDayStatus, tradingDayKey, sessionWindows, MARKETS,
} from '../src/index.js';

const master = () => new InstrumentMaster(INSTRUMENT_FIXTURES);

test('normalisation folds Arabic Yeh/Kaf, ZWNJ, digits, diacritics and tatweel', () => {
  assert.equal(normalizePersian('ايران‌خودرو'), 'ایرانخودرو');
  assert.equal(normalizePersian('بانك ملي'), 'بانک ملی');
  assert.equal(normalizePersian('  فـــولاد  '), 'فولاد');
  assert.equal(normalizePersian('مُحَمَّد'), 'محمد');
  assert.equal(normalizePersian('آهن'), 'اهن');
  assert.equal(normalizeDigits('۱۲۳٤٥'), '12345');
  assert.equal(normalizePersian('EURUSD'), 'eurusd');
  assert.equal(normalizePersian('گل گهر', { keepSpaces: false }), 'گلگهر');
  assert.equal(toPersianDisplay('بانك ملي'), 'بانک ملی', 'display keeps text but fixes letters');
  assert.equal(toPersianDisplay('ایران‌خودرو'), 'ایران‌خودرو', 'display keeps ZWNJ');
});

test('Persian collation follows the Persian alphabet (پ چ ژ گ in place), digits first', () => {
  const words = ['گل', 'کتاب', 'ژاله', 'زرد', 'چای', 'جام', 'پدر', 'بابا', 'آب', 'یاس', 'وبملت', '۱۲'];
  assert.deepEqual(sortPersian(words), ['۱۲', 'آب', 'بابا', 'پدر', 'جام', 'چای', 'زرد', 'ژاله', 'کتاب', 'گل', 'وبملت', 'یاس']);
  assert.equal(Math.sign(comparePersian('بانکا', 'بانكب')), -1);
});

test('Persian number formatting', () => {
  assert.equal(formatPersianNumber(1234567), '۱٬۲۳۴٬۵۶۷');
  assert.equal(formatPersianNumber(-12.5, { fractionDigits: 2 }), '−۱۲٫۵۰');
  assert.equal(formatPersianNumber(NaN), '—');
});

test('instrument master: identity, resolve, ambiguity and validation', () => {
  const m = master();
  assert.equal(m.resolve('خودرو').id, 'IR_TSE:IKCO');
  assert.equal(m.resolve('ايران خودرو').id, 'IR_TSE:IKCO', 'alias typed with Arabic Yeh');
  assert.equal(m.resolve('IR_TSE:FOLD').symbol, 'فولاد');
  assert.equal(m.resolve('eurusd').id, 'FOREX:EURUSD');
  assert.throws(() => m.resolve('nope'), (e) => e.code === 'INSTRUMENT_NOT_FOUND');
  assert.throws(() => m.add(INSTRUMENT_FIXTURES[0]), (e) => e.code === 'INSTRUMENT_DUPLICATE');
  for (const inst of m.list()) {
    assert.equal(inst.trust, 'SYNTHETIC_OR_PAPER');
    assert.equal(inst.verified, false);
    assert.ok(MARKETS[inst.market]);
  }
  const bad = validateInstrument({ ...INSTRUMENT_FIXTURES[0], id: 'X', tickSize: 0, priceLimitBand: { type: 'percent', value: 2 } });
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.length >= 3);
  assert.equal(validateInstrument({ ...INSTRUMENT_FIXTURES[0], verified: false, trust: 'HISTORICAL' }).ok, false, 'no unverified HISTORICAL');
  const ambiguous = new InstrumentMaster([
    { ...INSTRUMENT_FIXTURES[0] },
    { ...INSTRUMENT_FIXTURES[0], id: 'IR_IFB:FOLD', market: 'IR_IFB', sessionCalendarId: 'IR_IFB' },
  ]);
  assert.throws(() => ambiguous.resolve('فولاد'), (e) => e.code === 'INSTRUMENT_AMBIGUOUS');
  assert.equal(ambiguous.resolve('فولاد', { market: 'IR_IFB' }).id, 'IR_IFB:FOLD');
});

test('Persian search ranks ticker matches above name matches and tolerates keyboard variants', () => {
  const m = master();
  assert.equal(m.search('خودرو')[0].instrument.id, 'IR_TSE:IKCO');
  assert.equal(m.search('فول')[0].instrument.id, 'IR_TSE:FOLD');
  assert.deepEqual(m.search('بانك').map((r) => r.instrument.id).sort(), ['IR_IFB:DAYB', 'IR_TSE:BMLT']);
  assert.equal(m.search('گل گهر')[0].instrument.id, 'IR_TSE:GOLG', 'ZWNJ vs space');
  assert.equal(m.search('۵۰۰')[0].instrument.id, 'US_INDEX:SPX', 'Persian digits match');
  assert.equal(m.search('xau')[0].instrument.id, 'FOREX:XAUUSD');
  assert.deepEqual(m.search('  '), []);
  assert.ok(m.search('ب', { market: 'IR_IFB' }).every((r) => r.instrument.market === 'IR_IFB'));
  const tse = m.list({ market: 'IR_TSE' }).map((i) => i.symbol);
  assert.deepEqual(tse, sortPersian(tse));
});

test('tick rounding and price-limit band (دامنه نوسان) round inward', () => {
  assert.equal(roundToTick(0.123456, 0.00001), 0.12346);
  assert.equal(roundToTick(101.7, 1, 'down'), 101);
  assert.equal(roundToTick(101.2, 1, 'up'), 102);
  const fold = master().get('IR_TSE:FOLD');
  const lim = priceLimits(fold, 5432);
  assert.equal(lim.upper, 5594, 'floor(5432*1.03)=5594 (5594.96)');
  assert.equal(lim.lower, 5270, 'ceil(5432*0.97)=5270 (5269.04)');
  assert.equal(isWithinPriceLimits(fold, 5432, 5594), true);
  assert.equal(isWithinPriceLimits(fold, 5432, 5595), false);
  assert.deepEqual(priceLimits(master().get('FOREX:EURUSD'), 1.1).upper, null, 'no band for forex');
  assert.throws(() => priceLimits(fold, 0), InstrumentError);
});

test('synthetic series never breaks the band, stays on tick, and only stamps trading days', () => {
  const m = master();
  for (const id of ['IR_TSE:FOLD', 'IR_IFB:ZOBH']) {
    const inst = m.get(id);
    for (const seed of [1, 2, 3, 99]) {
      const s = priceLimitedSeries(inst, { from: '2026-03-01', to: '2026-12-10', startPrice: 5432, seed, volatility: 0.2 });
      assert.equal(s.trust, 'SYNTHETIC_OR_PAPER');
      assert.equal(s.verified, false);
      assert.ok(s.bars.length > 150);
      assert.deepEqual(priceLimitViolations(s.bars), []);
      for (const b of s.bars) {
        assert.ok(b.high <= b.upperLimit && b.low >= b.lowerLimit);
        assert.ok(b.high >= Math.max(b.open, b.close) && b.low <= Math.min(b.open, b.close));
        for (const v of [b.open, b.high, b.low, b.close]) assert.equal(v, Math.round(v), 'tick = 1 rial');
        assert.equal(tradingDayStatus(inst.sessionCalendarId, b.tradingDay).trading, true);
      }
      assert.ok(!s.bars.some((b) => b.tradingDay === '2026-12-23'), '1405/10/02 holiday absent');
    }
  }
  const intraday = priceLimitedSeries(m.get('IR_TSE:FOLD'), { from: '2026-12-12', to: '2026-12-13', timeframe: '15m', startPrice: 1000, volatility: 0.5 });
  assert.equal(intraday.bars.length, 28, '2 days x 14 fifteen-minute bars (09:00–12:30)');
  assert.deepEqual(priceLimitViolations(intraday.bars), []);
  const [cont] = sessionWindows('IR_TSE', '2026-12-12').filter((w) => w.trades);
  assert.equal(intraday.bars[0].time, cont.startMs);
  const fxs = priceLimitedSeries(m.get('FOREX:EURUSD'), { from: '2026-12-14', to: '2026-12-14', timeframe: '1h', startPrice: 1.1 });
  assert.equal(fxs.bars.length, 24);
  assert.ok(fxs.bars.every((b) => tradingDayKey('FOREX_24X5', b.time) === '2026-12-14'));
  assert.throws(() => priceLimitedSeries(m.get('IR_TSE:FOLD'), { from: '2026-12-12', to: '2026-12-13', timeframe: '1W', startPrice: 1 }), (e) => e.code === 'UNSUPPORTED_TIMEFRAME');
});
