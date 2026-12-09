import test from 'node:test';
import assert from 'node:assert/strict';

import { INDICATOR_CATALOG, compute } from '../src/indicators.js';
import { build } from '../src/constructions.js';
import { mtfIndicator } from '../src/mtf.js';
import { ConstructionError } from '../src/constructions.js';
import { syntheticSeries } from '../src/data/adapter.js';

/**
 * The lookahead test is a truncation test.
 *
 * If the value at index i depends only on bars[0..i], then computing on the
 * full series and computing on the prefix bars[0..i] must agree at index i.
 * Any indicator that peeks forward fails this immediately. It is the cheapest
 * possible proof and it catches the mistake people actually make.
 */
const FULL = syntheticSeries({ count: 300, seed: 2024 });

function seriesOf(result) {
  return Object.entries(result).flatMap(([key, value]) => (Array.isArray(value) ? [[key, value]] : []));
}

test('every indicator value is unchanged when the future is removed', () => {
  const cut = [50, 137, 250, 299];
  for (const { id } of INDICATOR_CATALOG) {
    const full = compute(id, FULL);
    for (const n of cut) {
      const prefix = compute(id, FULL.slice(0, n + 1));
      for (const [key, fullSeries] of seriesOf(full)) {
        const prefixSeries = prefix[key];
        const a = fullSeries[n];
        const b = prefixSeries[n];
        if (a === null || b === null) {
          assert.equal(a, b, `${id}.${key} at ${n}: null/finite mismatch between full and prefix`);
          continue;
        }
        assert.ok(
          Math.abs(a - b) < 1e-12,
          `${id}.${key} at ${n}: full=${a} prefix=${b} — the full series used future data`,
        );
      }
    }
  }
});

test('Heikin-Ashi is prefix-stable, so a live candle matches the settled one', () => {
  const full = build('heikin-ashi', FULL).bars;
  const prefix = build('heikin-ashi', FULL.slice(0, 101)).bars;
  for (let i = 0; i < prefix.length; i += 1) {
    assert.equal(full[i].close, prefix[i].close, `HA close at ${i}`);
    assert.equal(full[i].open, prefix[i].open, `HA open at ${i}`);
  }
});

test('multi-timeframe indicators only use closed higher-timeframe buckets', () => {
  const hourly = syntheticSeries({ count: 240, seed: 31, stepMs: 3600000 });
  const values = mtfIndicator(hourly, '1D', (bars) => bars.map((b) => b.close));

  assert.equal(values.length, hourly.length);
  // The value at a base bar must equal the close of the last higher bucket that
  // had closed by then, never the bucket the bar is currently inside.
  for (let i = 0; i < hourly.length; i += 1) {
    const bar = hourly[i];
    if (values[i] === null) continue;
    const higherClose = values[i];
    const source = hourly.find((b) => b.close === higherClose && b.time <= bar.time);
    assert.ok(source, `value at ${i} came from a bar in the future`);
  }

  // Crossing a day boundary must change the value exactly at the boundary.
  const firstMidnight = hourly.findIndex((b, i) => i > 0 && new Date(b.time).getUTCHours() === 0);
  assert.ok(firstMidnight > 0, 'the fixture crosses at least one midnight');
  assert.notEqual(values[firstMidnight - 1], values[firstMidnight]);
});

test('a higher-timeframe value never appears before its bucket closes', () => {
  const hourly = syntheticSeries({ count: 96, seed: 44, stepMs: 3600000 });
  const daily = mtfIndicator(hourly, '1D', (bars) => bars.map((b) => b.close));
  const dayStart = new Date(hourly[0].time).setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < hourly.length; i += 1) {
    if (hourly[i].time < dayStart + 86400000) {
      assert.equal(daily[i], null, `bar ${i} is inside the first day and must not see a closed day yet`);
    }
  }
});

test('resampling rejects a non-time target rather than inventing buckets', () => {
  assert.throws(() => mtfIndicator(FULL, '100T', (b) => b.map((x) => x.close)), ConstructionError);
});
