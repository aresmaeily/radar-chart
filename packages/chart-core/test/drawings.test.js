import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DrawingType,
  DrawingStore,
  DrawingError,
  DEFAULT_STYLE,
  projectPoint,
  projectDrawing,
  fibonacciLevels,
} from '../src/drawings.js';

const T0 = Date.UTC(2024, 0, 1);

function seededStore() {
  let store = new DrawingStore();
  store = store.create(DrawingType.TREND_LINE, [{ time: T0, price: 100 }, { time: T0 + 86400000, price: 110 }]);
  store = store.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 105 }], { style: { color: '#f00' } });
  store = store.create(DrawingType.RECTANGLE, [{ time: T0, price: 100 }, { time: T0 + 172800000, price: 120 }]);
  store = store.create(DrawingType.TEXT, [{ time: T0, price: 130 }], { text: 'سر مقاومت' });
  return store;
}

test('create validates the point count for each drawing type', () => {
  const store = new DrawingStore();
  assert.throws(() => store.create(DrawingType.TREND_LINE, [{ time: T0, price: 1 }]), DrawingError);
  assert.throws(() => store.create('circle', [{ time: T0, price: 1 }]), DrawingError);
  assert.throws(() => store.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: Number.NaN }]), DrawingError);
});

test('create is immutable: the old store is untouched', () => {
  const empty = new DrawingStore();
  const one = empty.create(DrawingType.TREND_LINE, [{ time: T0, price: 1 }, { time: T0 + 1, price: 2 }]);
  assert.equal(empty.list().length, 0);
  assert.equal(one.list().length, 1);
  assert.notEqual(empty, one);
});

test('style defaults merge with per-drawing overrides', () => {
  const store = seededStore();
  const horizontal = store.list().find((d) => d.type === DrawingType.HORIZONTAL_LINE);
  assert.equal(horizontal.style.color, '#f00');
  assert.equal(horizontal.style.width, DEFAULT_STYLE.width);
});

test('movePoint changes one anchor and leaves identity, style and other points intact', () => {
  const store = seededStore();
  const trend = store.list().find((d) => d.type === DrawingType.TREND_LINE);
  const moved = store.movePoint(trend.id, 1, { time: T0 + 2 * 86400000, price: 115 });
  const after = moved.get(trend.id);
  assert.equal(after.points[0].price, trend.points[0].price);
  assert.equal(after.points[1].price, 115);
  assert.equal(after.createdAt, trend.createdAt);
  assert.equal(after.style.color, trend.style.color);
  assert.throws(() => store.movePoint(trend.id, 5, { time: T0, price: 1 }), DrawingError);
});

test('translate moves every anchor by the same data-space delta', () => {
  const store = seededStore();
  const rect = store.list().find((d) => d.type === DrawingType.RECTANGLE);
  const moved = store.translate(rect.id, 1000, 5);
  const after = moved.get(rect.id);
  assert.deepEqual(
    after.points.map((p) => [p.time, p.price]),
    rect.points.map((p) => [p.time + 1000, p.price + 5]),
  );
});

test('locked drawings refuse geometry edits but accept style edits', () => {
  const store = seededStore();
  const rect = store.list().find((d) => d.type === DrawingType.RECTANGLE);
  const locked = store.lock(rect.id, true);
  assert.throws(() => locked.movePoint(rect.id, 0, { time: T0, price: 1 }), DrawingError);
  assert.throws(() => locked.translate(rect.id, 1, 1), DrawingError);
  assert.doesNotThrow(() => locked.updateStyle(rect.id, { width: 3 }));
  assert.equal(locked.lock(rect.id, false).get(rect.id).locked, false);
});

test('hitTest finds a horizontal line by price within tolerance', () => {
  let store = new DrawingStore();
  store = store.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 105 }]);
  const hit = store.hitTest({ time: T0 + 5000, price: 105.2 }, { time: 1000, price: 0.5 });
  assert.equal(hit.type, DrawingType.HORIZONTAL_LINE);

  assert.equal(store.hitTest({ time: T0, price: 500 }, { time: 1, price: 1 }), null);
});

test('hitTest returns the topmost drawing when several overlap', () => {
  let store = new DrawingStore();
  store = store.create(DrawingType.RECTANGLE, [{ time: T0, price: 100 }, { time: T0 + 172800000, price: 120 }]);
  store = store.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 110 }]);
  assert.equal(store.hitTest({ time: T0, price: 110 }, { time: 1, price: 1 }).type, DrawingType.HORIZONTAL_LINE);
});

test('hitTest follows the trend line between its anchors, not just the endpoints', () => {
  let store = new DrawingStore();
  store = store.create(DrawingType.TREND_LINE, [{ time: T0, price: 100 }, { time: T0 + 86400000, price: 110 }]);
  const mid = { time: T0 + 43200000, price: 105 };
  const hit = store.hitTest(mid, { time: 1, price: 0.5 });
  assert.equal(hit?.type, DrawingType.TREND_LINE);
});

test('hitTest treats a rectangle as an area', () => {
  const store = seededStore();
  const inside = store.hitTest({ time: T0 + 86400000, price: 110 }, { time: 1, price: 1 });
  assert.equal(inside.type, DrawingType.RECTANGLE);
});

test('serialisation round-trips, including Persian text and styles', () => {
  const store = seededStore();
  const doc = store.toJSON();
  const restored = DrawingStore.fromJSON(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(restored.list(), store.list());
  assert.equal(restored.list().find((d) => d.type === DrawingType.TEXT).text, 'سر مقاومت');
});

test('fromJSON rejects unknown versions, types and wrong point counts', () => {
  assert.throws(() => DrawingStore.fromJSON({ version: 2, drawings: [] }), DrawingError);
  assert.throws(() => DrawingStore.fromJSON({ version: 1, drawings: [{ id: 'x', type: 'blob', points: [] }] }), DrawingError);
  assert.throws(
    () => DrawingStore.fromJSON({ version: 1, drawings: [{ id: 'x', type: DrawingType.TREND_LINE, points: [{ time: 1, price: 1 }] }] }),
    DrawingError,
  );
  assert.throws(() => DrawingStore.fromJSON(null), DrawingError);
});

test('remove and clear keep the store immutable', () => {
  const store = seededStore();
  const id = store.list()[0].id;
  const removed = store.remove(id);
  assert.equal(store.list().length, 4);
  assert.equal(removed.list().length, 3);
  assert.equal(removed.get(id), null);
  assert.equal(store.clear().list().length, 0);
  assert.throws(() => store.remove('nope'), DrawingError);
});

test('projectPoint delegates coordinates to the renderer', () => {
  const p = projectPoint({ time: 100, price: 50 }, { timeToX: (t) => t * 2, priceToY: (v) => 1000 - v });
  assert.deepEqual(p, { x: 200, y: 950 });
});

test('projectDrawing flags anchors whose bar no longer exists instead of moving them', () => {
  const store = seededStore();
  const rect = store.list().find((d) => d.type === DrawingType.RECTANGLE);
  const known = [T0, T0 + 172800000];
  assert.equal(projectDrawing(rect, { timeToX: (t) => t, priceToY: (p) => p, seriesTimes: known }).dangling, false);

  const partial = [T0];
  const projected = projectDrawing(rect, { timeToX: (t) => t, priceToY: (p) => p, seriesTimes: partial });
  assert.equal(projected.dangling, true);
  assert.equal(projected.points.length, 2, 'both anchors are still projected');
});

test('Fibonacci levels include the two anchors and the standard ratios', () => {
  const levels = fibonacciLevels({ time: 0, price: 200 }, { time: 1, price: 100 });
  assert.deepEqual(levels.map((l) => l.ratio), [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
  assert.equal(levels[0].price, 100, 'ratio 0 sits at the second anchor');
  assert.equal(levels.at(-1).price, 200, 'ratio 1 sits at the first anchor');
  const prices = levels.map((l) => l.price);
  for (let i = 1; i < prices.length; i += 1) assert.ok(prices[i] > prices[i - 1], 'levels are ordered and distinct');
  assert.ok(Math.abs(levels.find((l) => l.ratio === 0.5).price - 150) < 1e-9);
});

test('every new professional drawing type validates its anchor count', async () => {
  const { pointsRequired, DRAWING_TYPES } = await import('../src/drawings.js');
  const p = (i) => ({ time: T0 + i * 86400000, price: 100 + i });
  for (const type of DRAWING_TYPES) {
    const n = pointsRequired(type);
    const store = new DrawingStore().create(type, Array.from({ length: n }, (_, i) => p(i)));
    assert.equal(store.list()[0].type, type);
    assert.equal(store.list()[0].hidden, false);
    if (type !== DrawingType.BRUSH) assert.throws(() => new DrawingStore().create(type, Array.from({ length: n + 1 }, (_, i) => p(i))), DrawingError);
  }
  assert.ok(DRAWING_TYPES.length >= 17);
});

test('hide, group, move-as-group, clone and removeMany behave and stay immutable', () => {
  let store = seededStore();
  const [trend, horizontal] = store.list();
  store = store.setHidden(trend.id, true);
  assert.equal(store.get(trend.id).hidden, true);
  store = store.group([trend.id, horizontal.id], 'g1');
  assert.deepEqual(store.members(trend.id).sort(), [trend.id, horizontal.id].sort());
  const moved = store.translateMany(store.members(trend.id), 86400000, 5);
  assert.equal(moved.get(horizontal.id).points[0].price, 110);
  assert.equal(store.get(horizontal.id).points[0].price, 105, 'the previous store is untouched');
  const cloned = moved.clone(horizontal.id, { deltaPrice: 1 });
  const copy = cloned.get(cloned.lastId());
  assert.notEqual(copy.id, horizontal.id);
  assert.equal(copy.points[0].price, 111);
  assert.equal(copy.groupId, null);
  const removed = cloned.removeMany(cloned.members(trend.id));
  assert.equal(removed.get(trend.id), null);
  assert.equal(removed.get(horizontal.id), null);
  assert.equal(removed.ungroup('g1').list().length, removed.list().length);
});

test('fib extension, parallel channel and measure are computed in data space', async () => {
  const { fibonacciExtensionLevels, parallelLine, measure } = await import('../src/drawings.js');
  const a = { time: T0, price: 100 };
  const b = { time: T0 + 86400000, price: 120 };
  const c = { time: T0 + 2 * 86400000, price: 110 };
  const levels = fibonacciExtensionLevels(a, b, c);
  assert.equal(levels.find((l) => l.ratio === 1).price, 130);
  assert.equal(levels.find((l) => l.ratio === 1.618).price, 110 + 20 * 1.618);
  const [p0, p1] = parallelLine(a, b, c);
  // a→b rises 20/day; at c's time the line is at 140, so the parallel is 30 below
  assert.equal(p0.price, 70);
  assert.equal(p1.price, 90);
  const m = measure(a, b, { barMs: 86400000 });
  assert.equal(m.change, 20);
  assert.equal(m.percent, 20);
  assert.equal(m.bars, 1);
});

test('drawings export/import round-trips and never overwrites an existing id', async () => {
  const { exportDrawings, importDrawings } = await import('../src/drawings.js');
  const store = seededStore();
  const text = exportDrawings('فولاد', store);
  const fresh = importDrawings(text);
  assert.equal(fresh.symbol, 'فولاد');
  assert.equal(fresh.store.list().length, store.list().length);
  assert.deepEqual(fresh.store.list().map((d) => d.id), store.list().map((d) => d.id));
  const again = importDrawings(text, fresh.store);
  assert.equal(again.store.list().length, store.list().length * 2);
  assert.equal(new Set(again.store.list().map((d) => d.id)).size, store.list().length * 2);
  assert.throws(() => importDrawings('{"kind":"other"}'), DrawingError);
  assert.throws(() => importDrawings('nope'), DrawingError);
});

test('DrawingHistory undoes and redoes store transitions per key', async () => {
  const { DrawingHistory } = await import('../src/drawings.js');
  const h = new DrawingHistory();
  const s0 = new DrawingStore();
  const s1 = s0.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 1 }]);
  const s2 = s1.create(DrawingType.HORIZONTAL_LINE, [{ time: T0, price: 2 }]);
  h.record('A', s0, s1);
  h.record('A', s1, s2);
  assert.equal(h.undo().store, s1);
  assert.equal(h.undo().store, s0);
  assert.equal(h.canUndo, false);
  assert.equal(h.redo().store, s1);
  h.record('A', s1, s0);
  assert.equal(h.canRedo, false, 'a new action clears the redo stack');
});
