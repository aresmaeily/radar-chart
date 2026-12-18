import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateMtfCondition, normalizeMtfCondition, describeMtfCondition, MtfAlertError } from '../src/mtf-alerts.js';

const H = 3600000;
const T0 = Date.UTC(2026, 0, 5); // a Monday, 00:00 UTC

function hourlyFromCloses(closes) {
  return closes.map((c, i) => ({ time: T0 + i * H, open: c, high: c + 1, low: c - 1, close: c, volume: 100 }));
}

// Day 0: flat 100. Day 1: 100 until hour 30, then 200 for the rest of day 1. Day 2: 200.
function jumpSeries() {
  const closes = [];
  for (let i = 0; i < 72; i += 1) closes.push(i >= 30 ? 200 : 100);
  return hourlyFromCloses(closes);
}

const DAILY_CLOSE_ABOVE_150 = { base: '60m', logic: 'all', legs: [{ timeframe: '1D', left: 'close', op: '>', right: 150 }] };

test('a higher-timeframe leg is unavailable (null) until its first bucket closes', () => {
  const { rows } = evaluateMtfCondition(jumpSeries(), DAILY_CLOSE_ABOVE_150);
  for (let i = 0; i < 23; i += 1) assert.equal(rows[i].ok, null, `bar ${i} must be unavailable`);
  assert.equal(rows[23].legs[0].higherIndex, 0); // day 0 closes at the close of its 23:00 bar
  assert.equal(rows[23].ok, false);
});

test('no look-ahead: the in-progress daily bucket is never read — first true is the close of day 1, not the jump bar', () => {
  const { rows } = evaluateMtfCondition(jumpSeries(), DAILY_CLOSE_ABOVE_150);
  const firstTrue = rows.findIndex((r) => r.ok === true);
  // A peeking implementation (current or full-day bucket) would say true at bar 30 already.
  assert.equal(firstTrue, 47);
  for (let i = 30; i < 47; i += 1) assert.equal(rows[i].ok, false, `bar ${i} must still see the closed day-0 bucket`);
  for (const r of rows) {
    for (const leg of r.legs) {
      if (leg.higherIndex === null || leg.higherIndex === undefined) continue;
      assert.ok(leg.higherEnd <= leg.availableAt, `bucket end ${leg.higherEnd} > available ${leg.availableAt} at ${r.index}`);
      assert.ok(leg.higherBaseRange[1] <= r.index, `bucket uses future base bar at ${r.index}`);
    }
  }
});

test('perturbing bars >= k never changes any row before k (future invariance)', () => {
  const bars = jumpSeries();
  const spec = { base: '60m', logic: 'all', legs: [
    { timeframe: '1D', left: 'close', op: '>', right: { kind: 'indicator', id: 'SMA', params: { period: 2 } } },
    { timeframe: '60m', left: { kind: 'indicator', id: 'RSI', params: { period: 3 } }, op: '<', right: 70 },
  ] };
  const base = evaluateMtfCondition(bars, spec).rows;
  for (const k of [10, 24, 35, 48, 60]) {
    const pert = bars.map((b, i) => (i < k ? b : { ...b, open: b.open * 3, high: b.high * 3, low: b.low * 3, close: b.close * 3 }));
    const other = evaluateMtfCondition(pert, spec).rows;
    for (let i = 0; i < k; i += 1) assert.deepEqual(other[i], base[i], `row ${i} changed when only bars >= ${k} changed`);
  }
});

test('AND / OR combination and cross on the higher timeframe', () => {
  const bars = jumpSeries();
  const and = evaluateMtfCondition(bars, { base: '60m', logic: 'all', legs: [
    { timeframe: '1D', left: 'close', op: '>', right: 150 },
    { timeframe: '60m', left: 'close', op: '<', right: 150 },
  ] }).rows;
  assert.equal(and.filter((r) => r.ok === true).length, 0); // after day 1 closes, hourly close is 200
  const or = evaluateMtfCondition(bars, { base: '60m', logic: 'any', legs: [
    { timeframe: '1D', left: 'close', op: '>', right: 150 },
    { timeframe: '60m', left: 'close', op: '>', right: 150 },
  ] }).rows;
  assert.equal(or.findIndex((r) => r.ok === true), 30); // the base leg is known at bar 30's close
  const cross = evaluateMtfCondition(bars, { base: '60m', legs: [{ timeframe: '1D', left: 'close', op: 'cross_up', right: 150 }] }).rows;
  assert.equal(cross.findIndex((r) => r.ok === true), 47);
  assert.equal(cross[70].ok, true); // persists while day 1 is the latest closed bucket
  assert.equal(cross[71].ok, false); // day 2 closed at bar 71: 200 -> 200 is no cross
});

test('validation refuses finer or equal leg timeframes, bad operators and constant-vs-constant', () => {
  assert.throws(() => normalizeMtfCondition({ base: '1D', legs: [{ timeframe: '60m', left: 'close', op: '>', right: 1 }] }), (e) => e instanceof MtfAlertError && e.code === 'INVALID_TRANSFORMATION');
  assert.throws(() => normalizeMtfCondition({ base: '60m', legs: [{ timeframe: '1D', left: 'close', op: '=>', right: 1 }] }), MtfAlertError);
  assert.throws(() => normalizeMtfCondition({ base: '60m', legs: [{ timeframe: '1D', left: 1, op: '>', right: 2 }] }), MtfAlertError);
  assert.throws(() => normalizeMtfCondition({ base: '60m', legs: [] }), MtfAlertError);
  assert.throws(() => normalizeMtfCondition({ base: '60m', legs: [{ left: 'close', op: '>', right: Infinity }] }), MtfAlertError);
  assert.match(describeMtfCondition(DAILY_CLOSE_ABOVE_150), /\[1D\] بسته > 150/);
});

test('provenance names each leg alignment rule', () => {
  const { provenance } = evaluateMtfCondition(jumpSeries(), DAILY_CLOSE_ABOVE_150);
  assert.equal(provenance.availability, 'at-base-close');
  assert.equal(provenance.legs[0].timeframe, '1D');
  assert.equal(provenance.legs[0].availability, 'at-base-close');
});
