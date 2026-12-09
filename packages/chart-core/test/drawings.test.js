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
