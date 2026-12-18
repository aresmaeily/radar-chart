'use strict';
/** D10 placement / clamping rules with fake displays (no Electron needed). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { placeDetached, clampToWorkArea, displayForBounds, relocateAfterDisplayChange, DETACHED_MIN, DETACHED_DEFAULT } = require('../src/display-placement');

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const right = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };
const left = { id: 3, workArea: { x: -1280, y: 200, width: 1280, height: 984 } }; // negative coordinates, offset
const small = { id: 4, workArea: { x: 0, y: 1040, width: 400, height: 300 } }; // smaller than the minimum window
const all = [primary, right, left];

function inside(b, wa) {
  return b.x >= wa.x && b.y >= wa.y && b.x + b.width <= wa.x + wa.width && b.y + b.height <= wa.y + wa.height;
}

test('requested display that exists: bounds already on it are kept', () => {
  const bounds = { x: 2100, y: 100, width: 1000, height: 700 };
  const r = placeDetached({ displayId: 2, bounds }, all, primary);
  assert.deepEqual(r, { bounds, displayId: 2, fallback: null });
});

test('requested display that exists: bounds from elsewhere → same size centred on it', () => {
  const r = placeDetached({ displayId: 2, bounds: { x: 10, y: 10, width: 1000, height: 700 } }, all, primary);
  assert.equal(r.displayId, 2);
  assert.equal(r.fallback, null);
  assert.deepEqual(r.bounds, { x: 1920 + 780, y: 350, width: 1000, height: 700 });
});

test('requested display without bounds → default size centred there; works with negative coordinates', () => {
  const r = placeDetached({ displayId: 3 }, all, primary);
  assert.equal(r.displayId, 3);
  assert.equal(r.bounds.width, DETACHED_DEFAULT.width);
  assert.ok(inside(r.bounds, left.workArea), JSON.stringify(r.bounds));
  assert.ok(r.bounds.x < 0);
});

test('displayId may arrive as a string (JSON) and still match', () => {
  assert.equal(placeDetached({ displayId: '2' }, all, primary).displayId, 2);
});

test('saved display missing → primary, size kept, clamped, fallback reported', () => {
  const r = placeDetached({ displayId: 99, bounds: { x: 5000, y: 300, width: 1200, height: 800 } }, all, primary);
  assert.equal(r.fallback, 'display-missing');
  assert.equal(r.displayId, 1);
  assert.deepEqual([r.bounds.width, r.bounds.height], [1200, 800]);
  assert.ok(inside(r.bounds, primary.workArea));
});

test('a window larger than the fallback display is shrunk to its work area', () => {
  const r = placeDetached({ displayId: 2, bounds: { x: 1920, y: 0, width: 2500, height: 1390 } }, [primary], primary);
  assert.equal(r.fallback, 'display-missing');
  assert.deepEqual(r.bounds, { x: 0, y: 0, width: 1920, height: 1040 });
});

test('no display requested → the display the bounds overlap most, else primary', () => {
  assert.equal(placeDetached({ bounds: { x: 1800, y: 100, width: 800, height: 600 } }, all, primary).displayId, 2);
  const off = placeDetached({ bounds: { x: 90000, y: 90000, width: 800, height: 600 } }, all, primary);
  assert.equal(off.displayId, 1);
  assert.equal(off.fallback, 'display-missing');
  assert.equal(placeDetached({}, all, primary).fallback, 'no-display-requested');
});

test('clampToWorkArea: minimum size honoured, unless the work area is smaller', () => {
  const tiny = clampToWorkArea({ x: 10, y: 10, width: 50, height: 40 }, primary.workArea);
  assert.deepEqual([tiny.width, tiny.height], [DETACHED_MIN.width, DETACHED_MIN.height]);
  const r = clampToWorkArea({ x: -500, y: 9999, width: 900, height: 900 }, small.workArea);
  assert.deepEqual(r, { x: 0, y: 1040, width: 400, height: 300 });
  // straddling the right edge is pulled back inside
  const edge = clampToWorkArea({ x: 1800, y: 900, width: 600, height: 400 }, primary.workArea);
  assert.ok(inside(edge, primary.workArea));
});

test('displayForBounds picks the largest overlap', () => {
  assert.equal(displayForBounds({ x: 1700, y: 0, width: 600, height: 400 }, all).id, 2); // 400 px on right vs 220 on primary
  assert.equal(displayForBounds({ x: 99999, y: 0, width: 10, height: 10 }, all), null);
});

test('relocateAfterDisplayChange moves only windows whose display is gone', () => {
  const windows = [
    { key: 'chart-1', bounds: { x: 100, y: 100, width: 800, height: 600 }, displayId: 1 },
    { key: 'chart-2', bounds: { x: 2200, y: 200, width: 1400, height: 1200 }, displayId: 2 },
  ];
  const moves = relocateAfterDisplayChange(windows, [primary], primary);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].key, 'chart-2');
  assert.equal(moves[0].to.displayId, 1);
  assert.equal(moves[0].to.fallback, 'display-missing');
  assert.deepEqual([moves[0].to.bounds.width, moves[0].to.bounds.height], [1400, 1040]);
  assert.ok(inside(moves[0].to.bounds, primary.workArea));
});
