import test from 'node:test';
import assert from 'node:assert/strict';

import {
  IndicatorError,
  INDICATOR_CATALOG,
  sma,
  ema,
  trueRange,
  atr,
  rsi,
  directionalMovement,
  adx,
  typicalPrice,
  cci,
  williamsR,
  macd,
  stdev,
  bollinger,
  stochastic,
  compute,
  describe,
} from '../src/indicators.js';
import { refSma, refEma, refAtr, refAdx, refCci, refWilliamsR, refRsi } from '../src/reference.js';
import { rampBars, flatBars, seriesClose } from './fixtures.js';
import { syntheticSeries } from '../src/data/adapter.js';

const CLOSES = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57, 43.42, 42.66, 43.13];
const RSI_BARS = CLOSES.map((close, i) => ({
  time: Date.UTC(2024, 0, 1) + i * 86400000,
  open: i === 0 ? close : CLOSES[i - 1],
  high: Math.max(close, i === 0 ? close : CLOSES[i - 1]) + 0.2,
  low: Math.min(close, i === 0 ? close : CLOSES[i - 1]) - 0.2,
  close,
  volume: 1000,
}));

test('SMA matches the literal definition and warms up with nulls', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(sma([1, 2], 5), [null, null], 'a period longer than the series yields all nulls');
  assert.throws(() => sma([1, 2], 0), IndicatorError);
  assert.throws(() => sma([1, 2], 1.5), IndicatorError);
});

test('EMA seeds from the SMA and then applies 2/(n+1)', () => {
  const values = [1, 2, 3, 4, 5, 6];
  const out = ema(values, 3);
  assert.equal(out[0], null);
  assert.equal(out[1], null);
  assert.equal(out[2], 2, 'seed is the SMA of the first three values');
  const k = 2 / 4;
  assert.ok(Math.abs(out[3] - (4 * k + 2 * (1 - k))) < 1e-12);
  assert.ok(Math.abs(out[5] - refEma(values, 3)[5]) < 1e-12);
});

test('true range uses the previous close, and the first bar has no previous close', () => {
  const bars = [
    { time: 1, open: 10, high: 12, low: 9, close: 11 },
    { time: 2, open: 11, high: 13, low: 10.5, close: 12 },
  ];
  const tr = trueRange(bars);
  assert.equal(tr[0], 3);
  // max(13-10.5, |13-11|, |10.5-11|) = 2.5
  assert.equal(tr[1], 2.5);
});

test('RSI matches Wilder on the classic reference series', () => {
  const out = rsi(RSI_BARS, 14);
  const ref = refRsi(RSI_BARS, 14);
  const cmp = seriesClose(out, ref, 1e-9);
  assert.equal(cmp.equal, true, cmp.reason);
  for (let i = 0; i < 14; i += 1) assert.equal(out[i], null, `bar ${i} is warm-up`);
  for (let i = 14; i < out.length; i += 1) {
    assert.ok(out[i] >= 0 && out[i] <= 100, `RSI bounds at ${i}`);
  }
});

test('RSI is 100 on a pure up-ramp and 50 on a flat series', () => {
  assert.ok(rsi(rampBars(40, 1), 14).at(-1) > 99.9);
  assert.equal(rsi(flatBars(40), 14).at(-1), 50);
});

test('ATR, ADX, CCI, Williams %R agree with the independent reference implementations', () => {
  const bars = syntheticSeries({ count: 600, seed: 7 });
  const cases = [
    ['ATR', atr(bars, 14), refAtr(bars, 14)],
    ['CCI', cci(bars, 20), refCci(bars, 20)],
    ['WILLIAMS_R', williamsR(bars, 14), refWilliamsR(bars, 14)],
    ['SMA', sma(bars.map((b) => b.close), 30), refSma(bars.map((b) => b.close), 30)],
    ['EMA', ema(bars.map((b) => b.close), 21), refEma(bars.map((b) => b.close), 21)],
  ];
  for (const [name, actual, reference] of cases) {
    const cmp = seriesClose(actual, reference, 1e-9);
    assert.equal(cmp.equal, true, `${name}: ${cmp.reason}`);
  }

  const productAdx = adx(bars, 14);
  const referenceAdx = refAdx(bars, 14);
  const adxCmp = seriesClose(productAdx, referenceAdx.adx, 1e-9);
  assert.equal(adxCmp.equal, true, `ADX: ${adxCmp.reason}`);

  const dmi = directionalMovement(bars, 14);
  assert.equal(seriesClose(dmi.plusDI, referenceAdx.plusDI, 1e-9).equal, true);
  assert.equal(seriesClose(dmi.minusDI, referenceAdx.minusDI, 1e-9).equal, true);
});

test('CCI and Williams %R stay inside their defined bounds', () => {
  const bars = syntheticSeries({ count: 400, seed: 11 });
  for (const v of cci(bars, 20)) {
    if (v !== null) assert.ok(v >= -400 && v <= 400, `CCI ${v} is implausible`);
  }
  for (const v of williamsR(bars, 14)) {
    if (v !== null) assert.ok(v >= -100 && v <= 0, `Williams %R ${v} out of [-100, 0]`);
  }
});

test('Williams %R is 0 at a new high close and near -100 at a new low close', () => {
  const up = rampBars(30, 2);
  assert.ok(williamsR(up, 10).at(-1) > -10);
  const down = rampBars(30, -2, 200);
  assert.ok(williamsR(down, 10).at(-1) < -90);
});

test('Bollinger bands straddle the SMA and widen with volatility', () => {
  const calm = flatBars(60);
  const wild = syntheticSeries({ count: 60, seed: 3 });
  const calmBb = bollinger(calm, { period: 20, mult: 2 });
  const wideBb = bollinger(wild, { period: 20, mult: 2 });

  assert.equal(calmBb.upper.at(-1), calmBb.middle.at(-1), 'no variance means no band width');
  assert.ok(wideBb.upper.at(-1) > wideBb.middle.at(-1));
  assert.ok(wideBb.lower.at(-1) < wideBb.middle.at(-1));
  assert.ok(Math.abs(wideBb.upper.at(-1) - wideBb.middle.at(-1) - (wideBb.middle.at(-1) - wideBb.lower.at(-1))) < 1e-9);
});

test('stdev uses the population definition, matching the band construction', () => {
  const values = [2, 4, 4, 4, 5, 5, 7, 9];
  const out = stdev(values, 8);
  assert.equal(out.at(-1), 2, 'population standard deviation of the textbook series is exactly 2');
});

test('MACD histogram is the line minus the signal, and fast must be shorter than slow', () => {
  const bars = syntheticSeries({ count: 300, seed: 5 });
  const m = macd(bars, { fast: 12, slow: 26, signal: 9 });
  assert.equal(m.macd.length, bars.length);
  assert.equal(m.signal.length, bars.length);
  for (let i = 0; i < bars.length; i += 1) {
    if (m.histogram[i] === null) {
      assert.ok(m.macd[i] === null || m.signal[i] === null);
    } else {
      assert.ok(Math.abs(m.histogram[i] - (m.macd[i] - m.signal[i])) < 1e-12);
    }
  }
  assert.throws(() => macd(bars, { fast: 30, slow: 10 }), IndicatorError);
});

test('Stochastic stays in [0, 100] and %D is the smoothed %K', () => {
  const bars = syntheticSeries({ count: 250, seed: 9 });
  const st = stochastic(bars, { period: 14, smooth: 3 });
  for (const v of st.k) if (v !== null) assert.ok(v >= -1e-9 && v <= 100 + 1e-9);
  for (const v of st.d) if (v !== null) assert.ok(v >= -1e-9 && v <= 100 + 1e-9);
  assert.ok(st.d.findIndex((v) => v !== null) > st.k.findIndex((v) => v !== null), '%D lags %K');
});

test('every indicator honours the length, null-warm-up and no-mutation contracts', () => {
  const bars = syntheticSeries({ count: 120, seed: 13 });
  const snapshot = JSON.stringify(bars);
  const flatSeries = (v) => (Array.isArray(v) ? v : Object.values(v));

  for (const { id } of INDICATOR_CATALOG) {
    const result = compute(id, bars);
    for (const [key, series] of Object.entries(result)) {
      assert.ok(Array.isArray(series), `${id}.${key} is a series`);
      assert.equal(series.length, bars.length, `${id}.${key} length`);
      const first = series.findIndex((v) => v !== null);
      assert.ok(first > 0, `${id}.${key} has a warm-up region`);
      for (let i = 0; i < first; i += 1) assert.equal(series[i], null, `${id}.${key} warm-up at ${i} is null, not zero`);
      assert.ok(flatSeries(series).length === bars.length);
    }
  }
  assert.equal(JSON.stringify(bars), snapshot, 'no indicator mutated the input bars');
});

test('compute rejects unknown ids and describe returns catalog metadata', () => {
  assert.throws(() => compute('MAGIC', rampBars(10)), IndicatorError);
  const meta = describe('RSI');
  assert.equal(meta.pane, 'separate');
  assert.ok(meta.nameFa.length > 0, 'the UI needs the Persian name');
  assert.throws(() => describe('MAGIC'), IndicatorError);
});

test('typical price is the mean of high, low and close', () => {
  const bars = [{ time: 1, open: 1, high: 12, low: 6, close: 9 }];
  assert.deepEqual(typicalPrice(bars), [9]);
});
