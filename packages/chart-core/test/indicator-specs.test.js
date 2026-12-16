import test from 'node:test';
import assert from 'node:assert/strict';

import { INDICATOR_SPECS, computeIndicator, resolveIndicatorParams, getIndicatorSpec } from '../src/indicators/specs.js';
import { INDICATOR_CATALOG } from '../src/indicators.js';
import { syntheticSeries } from '../src/data/adapter.js';

const FULL = syntheticSeries({ count: 320, seed: 77, stepMs: 3600000 });
const implemented = INDICATOR_SPECS.filter((s) => s.status === 'implemented' && s.id !== 'ADL');

test('catalog has >= 60 implemented specs, legacy ten preserved, ids unique', () => {
  assert.ok(INDICATOR_SPECS.filter((s) => s.status === 'implemented').length >= 60);
  const ids = INDICATOR_SPECS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const { id } of INDICATOR_CATALOG) assert.ok(ids.includes(id), `legacy ${id} missing from specs`);
  for (const s of INDICATOR_SPECS) {
    assert.doesNotThrow(() => JSON.stringify(s));
    assert.ok(s.formula.length > 10 && s.missingData && s.repaint && typeof s.lookAhead === 'boolean', s.id);
  }
});

test('legacy specs return exactly the legacy kernels (no behaviour drift)', async () => {
  const { compute } = await import('../src/indicators.js');
  for (const { id, params } of INDICATOR_CATALOG) {
    const a = compute(id, FULL, params);
    const b = computeIndicator(id, FULL, params).outputs;
    assert.deepEqual(b, a, id);
  }
});

test('no look-ahead: every causal output at i is unchanged when bars after i are removed', () => {
  const cuts = [60, 151, 260, 319];
  for (const s of implemented) {
    if (s.pane === 'profile') continue; // window aggregate, not a per-bar series
    const full = computeIndicator(s.id, FULL).outputs;
    for (const n of cuts) {
      const prefix = computeIndicator(s.id, FULL.slice(0, n + 1)).outputs;
      for (const o of s.outputs) {
        if (o.lookAhead) continue; // declared display look-ahead (ZigZag.zigzag)
        const a = full[o.name][n];
        const b = prefix[o.name][n];
        if (a === null || b === null) assert.equal(a, b, `${s.id}.${o.name}@${n}`);
        else assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${s.id}.${o.name}@${n}: full=${a} prefix=${b} (used future data)`);
      }
    }
  }
});

test('ZigZag display output really does repaint (declaration is honest)', () => {
  const s = getIndicatorSpec('ZIGZAG');
  assert.equal(s.lookAhead, true);
  let differs = false;
  const full = computeIndicator('ZIGZAG', FULL, { deviation: 1 }).outputs.zigzag;
  for (const n of [80, 120, 200, 250]) {
    const pre = computeIndicator('ZIGZAG', FULL.slice(0, n + 1), { deviation: 1 }).outputs.zigzag;
    for (let i = 0; i <= n; i += 1) if (pre[i] !== full[i]) differs = true;
  }
  assert.ok(differs, 'expected the unconfirmed leg to move as bars arrive');
});

test('parameter schema: unknown, wrong type and out-of-bounds are typed refusals', () => {
  const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
  assert.equal(code(() => resolveIndicatorParams('SMA', { period: 0 })), 'PARAM_OUT_OF_BOUNDS');
  assert.equal(code(() => resolveIndicatorParams('SMA', { period: 2.5 })), 'INVALID_INPUT');
  assert.equal(code(() => resolveIndicatorParams('SMA', { length: 5 })), 'INVALID_INPUT');
  assert.equal(code(() => resolveIndicatorParams('PIVOTS', { method: 'demark' })), 'PARAM_OUT_OF_BOUNDS');
  assert.equal(code(() => resolveIndicatorParams('MACD', { fast: 30, slow: 26 })), 'PARAM_OUT_OF_BOUNDS');
  assert.equal(code(() => computeIndicator('NOPE', FULL)), 'UNKNOWN_INDICATOR');
  assert.equal(code(() => computeIndicator('SUPPLY_DEMAND_HAGHIGHI', FULL)), 'INPUT_UNAVAILABLE');
});

test('missing data: non-finite OHLC refused, missing volume refused only where volume is an input', () => {
  const bad = FULL.slice(0, 50).map((b) => ({ ...b }));
  bad[10].close = NaN;
  assert.throws(() => computeIndicator('SMA', bad), (e) => e.code === 'INVALID_INPUT');
  const novol = FULL.slice(0, 50).map(({ volume, ...b }) => b);
  assert.throws(() => computeIndicator('OBV', novol), (e) => e.code === 'INPUT_UNAVAILABLE');
  assert.doesNotThrow(() => computeIndicator('RSI', novol));
  const unsorted = [FULL[1], FULL[0]];
  assert.throws(() => computeIndicator('EMA', unsorted, { period: 1 }), (e) => e.code === 'INVALID_INPUT');
});

test('declared warm-up equals the first non-null index of the primary output at defaults', () => {
  for (const s of implemented) {
    const r = computeIndicator(s.id, FULL);
    const prim = r.outputs[s.outputs[0].name];
    if (r.warmup === null || !Array.isArray(prim)) continue;
    assert.equal(prim.findIndex((v) => v !== null), r.warmup, s.id);
    assert.equal(s.warmup.barsAtDefaults, r.warmup, `${s.id} catalog warm-up`);
  }
});

test('inputs are not mutated', () => {
  const copy = JSON.parse(JSON.stringify(FULL));
  for (const s of implemented) computeIndicator(s.id, FULL);
  assert.deepEqual(FULL, copy);
});
