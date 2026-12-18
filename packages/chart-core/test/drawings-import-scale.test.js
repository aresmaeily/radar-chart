/**
 * DEF-W3-008 regression: drawings import is linear, preserves ids/flags, and
 * refuses files over MAX_IMPORT_DRAWINGS with a typed, readable error.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DrawingType, DrawingStore, importDrawings, exportDrawings, MAX_IMPORT_DRAWINGS, DRAWINGS_EXPORT_KIND } from '../src/drawings.js';

const T0 = Date.UTC(2026, 0, 1);
function docOf(n, { prefix = 'h' } = {}) {
  return JSON.stringify({
    kind: DRAWINGS_EXPORT_KIND,
    version: 1,
    symbol: 'X',
    drawings: Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, type: DrawingType.HORIZONTAL_LINE, points: [{ time: T0 + i * 86400000, price: 100 + i }], style: {}, text: '', locked: i % 7 === 0, hidden: i % 11 === 0, groupId: i % 5 === 0 ? 'g1' : null })),
  });
}

test('DEF-W3-008: importing 5 000 drawings is linear (well under the old 4.3 s) and keeps flags', () => {
  const small = docOf(1000);
  const large = docOf(5000);
  importDrawings(small); // warm-up
  let t = performance.now();
  importDrawings(small);
  const t1k = performance.now() - t;
  t = performance.now();
  const { store, added } = importDrawings(large);
  const t5k = performance.now() - t;
  console.log(`[DEF-W3-008] import 1000: ${t1k.toFixed(1)} ms, 5000: ${t5k.toFixed(1)} ms`);
  assert.equal(added, 5000);
  assert.equal(store.list().length, 5000);
  assert.ok(t5k < 1000, `5 000 drawings took ${t5k} ms`);
  // linear-ish: 5x the input may not cost 13x (the old quadratic ratio); generous for CI noise
  assert.ok(t5k < Math.max(50, t1k * 10), `5k/1k ratio too high: ${t5k}/${t1k}`);
  const d0 = store.get('h0');
  assert.equal(d0.locked, true);
  assert.equal(d0.hidden, true);
  assert.equal(d0.groupId, 'g1');
  assert.equal(store.get('h1').locked, false);
});

test('DEF-W3-008: ids already present get fresh ids; the merged order is existing then imported', () => {
  const existing = new DrawingStore().create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 1 }], { id: 'h0' });
  const { store, added } = importDrawings(docOf(3), existing);
  assert.equal(added, 3);
  const ids = store.list().map((d) => d.id);
  assert.equal(ids.length, 4);
  assert.equal(new Set(ids).size, 4);
  assert.equal(ids[0], 'h0');
  assert.equal(store.list()[0].points[0].price, 1, 'existing drawing untouched');
  assert.deepEqual(ids.slice(2), ['h1', 'h2']);
  // round trip through export
  const again = importDrawings(exportDrawings('X', store));
  assert.equal(again.added, 4);
});

test('DEF-W3-008: files over the cap are refused with a typed error naming the limit', () => {
  assert.throws(() => importDrawings(docOf(MAX_IMPORT_DRAWINGS + 1)), (e) => e.code === 'TOO_MANY_DRAWINGS' && e.message.includes(String(MAX_IMPORT_DRAWINGS)));
  const existing = importDrawings(docOf(MAX_IMPORT_DRAWINGS - 1)).store;
  assert.throws(() => importDrawings(docOf(2, { prefix: 'z' }), existing), (e) => e.code === 'TOO_MANY_DRAWINGS');
  assert.equal(importDrawings(docOf(1, { prefix: 'z' }), existing).store.list().length, MAX_IMPORT_DRAWINGS);
  assert.throws(() => importDrawings(docOf(10), new DrawingStore(), { maxDrawings: 5 }), (e) => e.code === 'TOO_MANY_DRAWINGS');
});
