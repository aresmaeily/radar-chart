import test from 'node:test';
import assert from 'node:assert/strict';

import { resample, alignToBase, mtfIndicator, alignmentMatrix, assertNoLookahead } from '../src/mtf.js';
import { ConstructionError } from '../src/constructions.js';
import { sma } from '../src/indicators.js';
import { syntheticSeries } from '../src/data/adapter.js';

function hourly(count) {
  return syntheticSeries({ count, seed: 91, stepMs: 3600000 });
}

test('resampling aggregates OHLC correctly and drops the still-open bucket', () => {
  const base = hourly(48); // two days, ending exactly at the end of day two
  const daily = resample(base, '1D');
  // The final bucket is only "closed" if a later bar exists outside it, so with
  // exactly two full days the last day is not yet confirmed and is dropped.
  assert.equal(daily.length, 1);

  const extra = [...base, { ...base.at(-1), time: base.at(-1).time + 3600000 }];
  assert.equal(resample(extra, '1D').length, 2, 'a bar in the next day confirms the previous one');
});

test('resampled values follow the base bars they cover', () => {
  const base = hourly(30);
  const fourHour = resample(base, '4h');
  for (const bucket of fourHour) {
    const covered = base.filter((b) => b.time >= bucket.time && b.time < bucket.time + 4 * 3600000);
    assert.ok(covered.length > 0);
    assert.equal(bucket.open, covered[0].open);
    assert.equal(bucket.close, covered.at(-1).close);
    assert.equal(bucket.high, Math.max(...covered.map((b) => b.high)));
    assert.equal(bucket.low, Math.min(...covered.map((b) => b.low)));
    assert.equal(bucket.volume, covered.reduce((s, b) => s + b.volume, 0));
  }
});

test('alignToBase maps each base bar to the last closed bucket, or -1', () => {
  const base = [];
  for (let day = 0; day < 3; day += 1) {
    for (let hour = 0; hour < 6; hour += 1) {
      base.push({ time: Date.UTC(2024, 0, 1 + day, hour), open: 1, high: 2, low: 1, close: 1.5, volume: 1 });
    }
  }
  const higher = resample(base, '1D');
  const map = alignToBase(base, higher, '1D');
  assert.equal(map.length, base.length);
  assert.ok(map.slice(0, 6).every((v) => v === -1), 'no day has closed inside the first day');

  // After the first day closes (first base bar of day 2), the map points at bucket 0.
  assert.equal(map[6], 0);
  // The last base bar belongs to a day that is still open, so it still sees bucket 1.
  assert.equal(map.at(-1), 1);
});

test('the alignment matrix reports closure honestly and passes assertNoLookahead', () => {
  const base = hourly(72);
  const matrix = alignmentMatrix(base, '1D');
  assert.equal(matrix.length, base.length);
  const openRows = matrix.filter((r) => r.closed === false);
  assert.ok(openRows.length <= 24, 'at most the bars of the current, still-open day are unclosed');
  for (const row of matrix) {
    if (row.closed) {
      assert.ok(row.higherEnd <= row.baseTime);
      assert.equal(typeof row.higherIndex, 'number');
    }
  }
  assert.throws(() => assertNoLookahead(matrix), ConstructionError);
  assert.equal(assertNoLookahead(matrix.filter((r) => r.closed)), true);
});

test('a higher-timeframe indicator is flat inside a bucket and steps at the boundary', () => {
  const base = hourly(120);
  const dailySma = mtfIndicator(base, '1D', (bars) => sma(bars.map((b) => b.close), 2));
  const changes = dailySma.reduce((count, v, i) => (i > 0 && v !== dailySma[i - 1] ? count + 1 : count), 0);
  assert.ok(changes <= 6, `expected a handful of steps, saw ${changes}`);
  for (let i = 0; i < dailySma.length; i += 1) {
    if (dailySma[i] === null) continue;
    assert.ok(Number.isFinite(dailySma[i]));
  }
});

test('mtfIndicator rejects an indicator that does not align with the resampled series', () => {
  const base = hourly(48);
  assert.throws(() => mtfIndicator(base, '1D', () => [1, 2, 3]), ConstructionError);
});

test('non-time timeframes cannot be resampled', () => {
  assert.throws(() => resample(hourly(10), '100T'), ConstructionError);
});
