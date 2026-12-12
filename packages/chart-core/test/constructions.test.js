import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ConstructionError,
  validateBars,
  RENDER_STYLES,
  applyRenderStyle,
  heikinAshi,
  renko,
  rangeBars,
  kagi,
  pointAndFigure,
  lineBreak,
  volumeBars,
  tickBars,
  aggregateToTimeframe,
  build,
} from '../src/constructions.js';
import { barsFromCloses, rampBars, flatBars } from './fixtures.js';

test('validateBars accepts a clean series and reports each defect type', () => {
  assert.equal(validateBars(rampBars(10)).ok, true);

  assert.throws(() => validateBars(null), ConstructionError, 'a non-array is a programming error, not a data problem');
  assert.match(validateBars([{ time: 1, open: 1, high: 1, low: 1 }]).problems[0], /close/);
  assert.match(validateBars([{ time: 1, open: 1, high: 1, low: 5, close: 2 }]).problems[0], /high < low/);

  const ordered = rampBars(3);
  const swapped = [ordered[1], ordered[0], ordered[2]];
  assert.match(validateBars(swapped).problems[0], /out of time order/);
});

test('every construction rejects an invalid series before doing any work', () => {
  const bad = [{ time: 0, open: 1, high: 1, low: 1, close: 1 }, { time: -1, open: 1, high: 1, low: 1, close: 1 }];
  for (const fn of [
    () => heikinAshi(bad),
    () => renko(bad, { brickSize: 1 }),
    () => rangeBars(bad, { rangeSize: 1 }),
    () => kagi(bad, { reversal: 1 }),
    () => pointAndFigure(bad, { boxSize: 1 }),
    () => lineBreak(bad),
  ]) {
    assert.throws(fn, ConstructionError);
  }
});

test('render styles that only change appearance do not alter the data', () => {
  const bars = rampBars(20);
  for (const style of RENDER_STYLES.filter((s) => s !== 'heikin-ashi')) {
    const result = applyRenderStyle(bars, style);
    assert.equal(result.transformed, false);
    assert.deepEqual(result.bars, bars);
    assert.notEqual(result.bars, bars, 'a copy is returned so callers can mutate freely');
  }
  assert.throws(() => applyRenderStyle(bars, 'candles'), ConstructionError);
});

test('Heikin-Ashi has a closed-form first bar and smoothed continuity after', () => {
  const bars = [
    { time: 1, open: 10, high: 14, low: 8, close: 12, volume: 5 },
    { time: 2, open: 12, high: 16, low: 11, close: 15, volume: 6 },
  ];
  const ha = heikinAshi(bars);
  // First bar: close = mean(o,h,l,c) = 11, open = mean(o,c) = 11.
  assert.equal(ha[0].close, 11);
  assert.equal(ha[0].open, 11);
  assert.equal(ha[0].high, 14);
  assert.equal(ha[0].low, 8);
  // Second bar: close = (12+16+11+15)/4 = 13.5, open = (11+11)/2 = 11.
  assert.equal(ha[1].close, 13.5);
  assert.equal(ha[1].open, 11);
  assert.equal(ha[1].high, 16);
  assert.equal(ha[1].low, 11);
  assert.equal(ha[1].direction, 1);
  assert.equal(ha[1].sourceIndex, 1, 'provenance survives the transformation');
});

test('Renko prints whole bricks and never overshoots the threshold silently', () => {
  const bars = barsFromCloses([100, 100, 112, 112, 112]);
  const { bars: bricks, anchor } = renko(bars, { brickSize: 5 });
  // Price moved +12 from the anchor at 100, so two whole bricks print and the
  // anchor lands at 110 rather than at 112: the leftover 2 is carried, not lost.
  assert.equal(bricks.length, 2);
  assert.deepEqual(bricks.map((b) => [b.open, b.close, b.direction]), [[100, 105, 1], [105, 110, 1]]);
  assert.equal(anchor, 110);
  assert.equal(bricks[0].time, bars[2].time, 'brick time is the bar that completed it');
});

test('Renko reverses when price falls a full brick from the anchor', () => {
  const bars = barsFromCloses([100, 105, 100]);
  const { bars: bricks } = renko(bars, { brickSize: 5 });
  assert.deepEqual(bricks.map((b) => b.direction), [1, -1]);
  assert.equal(bricks.at(-1).close, 100);
});

test('Renko requires a positive brick size', () => {
  assert.throws(() => renko(rampBars(5), {}), ConstructionError);
  assert.throws(() => renko(rampBars(5), { brickSize: 0 }), ConstructionError);
});

test('Range bars produce bars whose span equals the requested range', () => {
  const bars = rampBars(60, 1);
  const out = rangeBars(bars, { rangeSize: 4 });
  assert.ok(out.length > 0);
  for (const bar of out) {
    assert.ok(bar.high - bar.low <= 4 + 1e-9, `span ${bar.high - bar.low} exceeds range`);
  }
  assert.throws(() => rangeBars(bars, { rangeSize: -1 }), ConstructionError);
});

test('Kagi emits a polyline that only turns after a full reversal', () => {
  const bars = barsFromCloses([100, 105, 110, 104, 98, 90]);
  const points = kagi(bars, { reversal: 5 });
  assert.ok(points.length >= 2);
  for (let i = 1; i < points.length; i += 1) {
    assert.ok(points[i].time >= points[i - 1].time, 'points are time-ordered');
    assert.ok(Number.isFinite(points[i].value));
    if (points[i].shoulder) {
      assert.ok(points[i].direction !== points[i - 1].direction, 'a shoulder is a direction change');
    }
  }
  assert.throws(() => kagi(bars, { reversal: 0 }), ConstructionError);
});

test('Point and Figure returns columns of boxes with a reversal threshold', () => {
  const bars = barsFromCloses([100, 101, 102, 103, 104, 103, 102, 101, 100, 99, 98]);
  const columns = pointAndFigure(bars, { boxSize: 1, reversal: 3 });
  assert.ok(columns.length >= 1);
  for (const col of columns) {
    assert.ok(col.direction === 1 || col.direction === -1, 'each column has a direction');
    assert.equal(col.count, Math.abs(col.to - col.from) + 1, 'a column spans its boxes inclusively');
    assert.ok(col.count >= 1);
    assert.ok(Number.isInteger(col.column), 'columns are indexed for rendering');
  }
  assert.throws(() => pointAndFigure(bars, { boxSize: 0 }), ConstructionError);
  assert.throws(() => pointAndFigure(bars, { boxSize: 1, reversal: 0 }), ConstructionError);
});

test('Line break prints a new line only on a break of the prior extreme', () => {
  // Agent 4 (2026-12-12): the previous assertion (`lines.length >= 3`) encoded
  // DEF-A4-LB-1 — the first `lineCount` closes each printed a line even when
  // they broke nothing (11 after 12 printed a black line). The assertion is
  // replaced by the exact three-line-break result, which is strictly stronger.
  const bars = barsFromCloses([10, 11, 12, 11, 11, 11]);
  const lines = lineBreak(bars, { lineCount: 3 });
  assert.deepEqual(lines.map((l) => [l.open, l.close, l.direction]), [[10, 11, 1], [11, 12, 1]]);
  assert.ok(lines.every((l) => Number.isFinite(l.close)));
  // Reversal needs a close beyond the extreme of the last three lines.
  const rev = lineBreak(barsFromCloses([10, 11, 12, 13, 11, 9]), { lineCount: 3 });
  assert.deepEqual(rev.map((l) => [l.open, l.close, l.direction]), [[10, 11, 1], [11, 12, 1], [12, 13, 1], [12, 9, -1]]);
  assert.throws(() => lineBreak(bars, { lineCount: 0 }), ConstructionError);
});

test('Volume bars split a tick stream at the volume threshold', () => {
  const ticks = Array.from({ length: 30 }, (_, i) => ({
    time: Date.UTC(2024, 0, 1) + i * 1000,
    price: 100 + (i % 5),
    volume: 10,
  }));
  const bars = volumeBars(ticks, { threshold: 50 });
  assert.equal(bars.length, 6, '30 ticks x 10 volume / 50 = 6 bars');
  assert.ok(bars.every((b) => b.volume >= 50));
  assert.throws(() => volumeBars(ticks, { threshold: 0 }), ConstructionError);
});

test('Tick bars group exactly N ticks per bar', () => {
  const ticks = Array.from({ length: 25 }, (_, i) => ({
    time: Date.UTC(2024, 0, 1) + i * 1000,
    price: 100 + (i % 3),
    volume: 1,
  }));
  const bars = tickBars(ticks, { ticksPerBar: 10 });
  // Three groups: two complete, and the trailing partial bar, which is kept and
  // labelled by tickCount so the renderer can show it as still forming.
  assert.equal(bars.length, 3);
  assert.deepEqual(bars.map((b) => b.tickCount), [10, 10, 5]);
  assert.equal(bars[0].volume, 10);
  assert.throws(() => tickBars(ticks, { ticksPerBar: 0 }), ConstructionError);
});

test('aggregateToTimeframe builds a real OHLC from the base bars', () => {
  const base = [];
  for (let h = 0; h < 6; h += 1) {
    for (let q = 0; q < 4; q += 1) {
      const t = Date.UTC(2024, 0, 1, h, q * 15);
      base.push({ time: t, open: 100 + h + q, high: 110 + h + q, low: 90 + h + q, close: 105 + h + q, volume: 2 });
    }
  }
  const hourly = aggregateToTimeframe(base, '1h');
  assert.equal(hourly.length, 6);
  assert.equal(hourly[0].open, base[0].open);
  assert.equal(hourly[0].close, base[3].close);
  assert.equal(hourly[0].high, Math.max(...base.slice(0, 4).map((b) => b.high)));
  assert.equal(hourly[0].low, Math.min(...base.slice(0, 4).map((b) => b.low)));
  assert.equal(hourly[0].volume, 8);
  assert.equal(hourly[0].time, Date.UTC(2024, 0, 1, 0));
  assert.throws(() => aggregateToTimeframe(base, '100T'), ConstructionError);
});

test('aggregateToTimeframe is idempotent and never mutates its input', () => {
  const base = rampBars(50);
  const snapshot = JSON.stringify(base);
  const daily = aggregateToTimeframe(base, '1D');
  const again = aggregateToTimeframe(daily, '1D');
  assert.deepEqual(again.map((b) => b.close), daily.map((b) => b.close));
  assert.equal(JSON.stringify(base), snapshot);
});

test('build dispatches by id and reports backtrackability honestly', () => {
  const bars = rampBars(40);
  assert.equal(build('heikin-ashi', bars).backtrackable, true);
  for (const id of ['renko', 'range', 'kagi', 'point-and-figure', 'line-break']) {
    const params = id === 'renko' ? { brickSize: 1 } : id === 'range' ? { rangeSize: 2 } : id === 'kagi' ? { reversal: 2 } : id === 'point-and-figure' ? { boxSize: 1 } : {};
    assert.equal(build(id, bars, params).backtrackable, false, `${id} must not claim to be backtrackable`);
  }
  assert.throws(() => build('nope', bars), ConstructionError);
});

test('constructions are pure: same input, same output, input untouched', () => {
  const bars = flatBars(30);
  const snapshot = JSON.stringify(bars);
  const a = JSON.stringify(renko(bars, { brickSize: 1 }));
  const b = JSON.stringify(renko(bars, { brickSize: 1 }));
  assert.equal(a, b);
  assert.equal(JSON.stringify(bars), snapshot);
});
