import test from 'node:test';
import assert from 'node:assert/strict';

import { compute, INDICATOR_CATALOG } from '../src/indicators.js';
import { aggregateToTimeframe, heikinAshi } from '../src/constructions.js';
import { DrawingStore, DrawingType } from '../src/drawings.js';
import { WorkspaceStore } from '../src/workspace.js';
import { createWorkspace } from '../src/workspace.js';
import { syntheticSeries } from '../src/data/adapter.js';

/**
 * Performance figures are PROVISIONAL. The thresholds below are guard rails
 * against pathological regressions (an accidental O(n^2), a rebuild per bar),
 * not owner-approved acceptance criteria. Results are reported as p50 and p95
 * over at least 100 samples so a single slow first run cannot hide a regression.
 */
const SAMPLES = 120;
const BARS_100K = syntheticSeries({ count: 100000, seed: 4242 });

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function measure(fn) {
  const samples = [];
  for (let i = 0; i < SAMPLES; i += 1) {
    const start = process.hrtime.bigint();
    fn(i);
    samples.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  return { p50: percentile(samples, 50), p95: percentile(samples, 95), max: Math.max(...samples) };
}

function report(name, stats, budgetP95) {
  const line = `${name}: p50 ${stats.p50.toFixed(2)} ms, p95 ${stats.p95.toFixed(2)} ms, max ${stats.max.toFixed(2)} ms`;
  process.stdout.write(`# PERF ${line}\n`);
  assert.ok(stats.p95 < budgetP95, `${line} (budget ${budgetP95} ms, PROVISIONAL)`);
}

test('100k-bar indicator sweep stays within the provisional budget', () => {
  const ids = INDICATOR_CATALOG.map((i) => i.id);
  const stats = measure((sample) => {
    const id = ids[sample % ids.length];
    compute(id, BARS_100K);
  });
  report('indicator sweep (100k bars)', stats, 2500);
});

test('a 1-year 1-minute series aggregates to daily within budget', () => {
  const minute = syntheticSeries({ count: 60000, seed: 8, stepMs: 60000 });
  const stats = measure(() => aggregateToTimeframe(minute, '1D'));
  report('aggregate 60k minutes to days', stats, 400);
});

test('Heikin-Ashi over 100k bars stays linear', () => {
  const stats = measure(() => heikinAshi(BARS_100K));
  report('heikin-ashi (100k bars)', stats, 400);
});

test('drawing hit-testing stays cheap with 500 drawings', () => {
  let store = new DrawingStore();
  for (let i = 0; i < 500; i += 1) {
    store = store.create(DrawingType.HORIZONTAL_LINE, [{ time: Date.UTC(2024, 0, 1) + i * 86400000, price: 100 + i }]);
  }
  const stats = measure(() => store.hitTest({ time: Date.UTC(2024, 0, 1), price: 100 }, { time: 1, price: 1 }));
  report('hit-test (500 drawings)', stats, 50);
});

test('workspace serialisation of a 4-chart layout is not a bottleneck', () => {
  const memory = { map: new Map(), setItem(k, v) { this.map.set(k, v); }, getItem(k) { return this.map.get(k) ?? null; }, removeItem(k) { this.map.delete(k); } };
  const store = new WorkspaceStore(memory);
  const ws = createWorkspace({ layout: '4' });
  const stats = measure(() => store.save(ws));
  report('workspace save (4 charts)', stats, 20);
});
