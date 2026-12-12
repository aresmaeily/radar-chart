import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONSTRUCTION_CATALOG, buildConstruction, describeConstruction, renko, rangeBars, rangeSizeFromTimeframe,
  syntheticSeries, ConstructionError, build, secondBars,
} from '../src/index.js';
import { barsFromCloses } from './fixtures.js';

const BARS = syntheticSeries({ count: 400, seed: 11, volatility: 0.02 });
const TICKS = Array.from({ length: 2000 }, (_, i) => ({ time: Date.UTC(2024, 0, 1) + i * 777, price: 100 + Math.sin(i / 17) * 3 + (i % 5) * 0.1, volume: 1 + (i % 9) }));

const PARAMS = {
  'heikin-ashi': {},
  renko: { brickSize: 10, reversal: 2 },
  range: { rangeSize: 15 },
  kagi: { reversal: 20 },
  'point-and-figure': { boxSize: 8, reversal: 3 },
  'line-break': { lineCount: 3 },
  'volume-bars': { threshold: 400 },
  'tick-bars': { ticksPerBar: 40 },
  'second-bars': { seconds: 10 },
};

test('every construction declares inputs, rules, params, warm-up and backward-step behaviour', () => {
  assert.deepEqual(CONSTRUCTION_CATALOG.map((c) => c.id).sort(), Object.keys(PARAMS).sort());
  for (const c of CONSTRUCTION_CATALOG) {
    for (const field of ['input', 'output', 'rules', 'warmUp', 'backwardStep', 'version']) assert.ok(c[field], `${c.id}.${field}`);
    assert.equal(typeof c.prefixStable, 'boolean');
    assert.equal(typeof c.formingLast, 'boolean');
    assert.equal(c.deterministic, true);
    assert.ok(['ohlc', 'ticks'].includes(c.input));
  }
  assert.throws(() => describeConstruction('nope'), (e) => e.code === 'UNKNOWN_CONSTRUCTION');
});

test('prefix stability: completed elements never change when later data arrives (no look-ahead)', () => {
  for (const c of CONSTRUCTION_CATALOG) {
    const input = c.input === 'ticks' ? TICKS : BARS;
    const full = buildConstruction(c.id, { [c.input === 'ticks' ? 'ticks' : 'bars']: input }, PARAMS[c.id]).data;
    assert.ok(full.length > 3, `${c.id} produced ${full.length}`);
    for (const cut of [50, 137, 251, 333]) {
      const prefixInput = input.slice(0, cut);
      const prefix = buildConstruction(c.id, { [c.input === 'ticks' ? 'ticks' : 'bars']: prefixInput }, PARAMS[c.id]).data;
      const settled = c.formingLast ? prefix.slice(0, -1) : prefix;
      for (let i = 0; i < settled.length; i += 1) {
        assert.deepEqual(settled[i], full[i], `${c.id} element ${i} changed after cut ${cut}`);
      }
    }
  }
});

test('determinism: identical input and params give byte-identical output', () => {
  for (const c of CONSTRUCTION_CATALOG) {
    const key = c.input === 'ticks' ? 'ticks' : 'bars';
    const input = c.input === 'ticks' ? TICKS : BARS;
    assert.equal(JSON.stringify(buildConstruction(c.id, { [key]: input }, PARAMS[c.id])), JSON.stringify(buildConstruction(c.id, { [key]: input }, PARAMS[c.id])));
  }
});

test('typed refusals: missing ticks, bad params, unknown params', () => {
  assert.throws(() => buildConstruction('tick-bars', { bars: BARS }, { ticksPerBar: 5 }), (e) => e instanceof ConstructionError && e.code === 'INPUT_UNAVAILABLE');
  assert.throws(() => build('volume-bars', BARS, { threshold: 10 }), (e) => e.code === 'INPUT_UNAVAILABLE');
  assert.throws(() => secondBars(BARS, { seconds: 5 }), (e) => e.code === 'INPUT_UNAVAILABLE');
  assert.throws(() => buildConstruction('renko', { bars: BARS }, { brickSize: 0 }), (e) => e.code === 'PARAM_OUT_OF_BOUNDS');
  assert.throws(() => buildConstruction('renko', { bars: BARS }, { brickSize: 1, reversal: 11 }), (e) => e.code === 'PARAM_OUT_OF_BOUNDS');
  assert.throws(() => buildConstruction('line-break', { bars: BARS }, { lines: 3 }), (e) => e.code === 'PARAM_OUT_OF_BOUNDS');
  assert.throws(() => buildConstruction('range', { bars: [] }, { rangeSize: 1 }), (e) => e.code === 'INPUT_UNAVAILABLE');
  assert.doesNotThrow(() => buildConstruction('renko', { bars: BARS }, { boxMode: 'atr' }), 'ATR mode needs no brickSize');
});

test('Renko: traditional 2-brick reversal opens at the prior brick open; ATR warm-up is declared', () => {
  const bars = barsFromCloses([100, 105, 110, 104, 100, 95, 90]);
  const one = renko(bars, { brickSize: 5, reversal: 1 }).bars.map((b) => [b.open, b.close]);
  assert.deepEqual(one, [[100, 105], [105, 110], [110, 105], [105, 100], [100, 95], [95, 90]]);
  const two = renko(bars, { brickSize: 5, reversal: 2 }).bars.map((b) => [b.open, b.close]);
  assert.deepEqual(two, [[100, 105], [105, 110], [105, 100], [100, 95], [95, 90]], 'reversal brick opens at 105 (prior open) once price reaches 100');
  const atr = renko(BARS, { boxMode: 'atr', atrPeriod: 20 });
  assert.equal(atr.warmUp, 20);
  assert.ok(atr.bars.every((b) => b.sourceIndex >= 20));
  assert.ok(atr.brickSize > 0);
  assert.deepEqual(renko(BARS.slice(0, 10), { boxMode: 'atr', atrPeriod: 20 }).bars, []);
});

test('Range bars: 10R/100R/1000R map to range size, spans equal r, last bar flagged partial, times strictly increase', () => {
  assert.equal(rangeSizeFromTimeframe('10R'), 10);
  assert.equal(rangeSizeFromTimeframe('100R'), 100);
  assert.equal(rangeSizeFromTimeframe('1000R'), 1000);
  assert.equal(rangeSizeFromTimeframe('10R', { unit: 'ticks', tickSize: 0.25 }), 2.5);
  assert.throws(() => rangeSizeFromTimeframe('1h'), (e) => e.code === 'UNSUPPORTED_TIMEFRAME');
  const out = rangeBars(BARS, { rangeSize: 10 });
  for (let i = 1; i < out.length; i += 1) assert.ok(out[i].time > out[i - 1].time);
  for (const b of out.slice(0, -1)) assert.ok(Math.abs(b.high - b.low - 10) < 1e-6);
  assert.equal(out.at(-1).partial, true);
  assert.equal(out[0].open, BARS[0].open, 'first bar opens at the first candle open (upstream rule)');
  assert.equal(rangeBars(BARS, { rangeSize: 10, includePartial: false }).at(-1).partial, undefined);
});
