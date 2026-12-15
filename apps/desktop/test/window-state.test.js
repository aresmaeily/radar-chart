'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ws = require('../src/window-state');

const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const right = { workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };

test('no saved state → centred default on the primary display', () => {
  const r = ws.restoreBounds(null, [primary], primary);
  assert.deepEqual(r.bounds, { x: 240, y: 70, width: 1440, height: 900 });
  assert.equal(r.restored, false);
});

test('a window on a second monitor is restored there', () => {
  const saved = ws.parseState({ version: 1, bounds: { x: 2100, y: 100, width: 1600, height: 1000 }, maximized: true });
  const r = ws.restoreBounds(saved, [primary, right], primary);
  assert.equal(r.restored, true);
  assert.deepEqual(r.bounds, saved.bounds);
  assert.equal(r.maximized, true);
});

test('second monitor unplugged → window comes back to the primary display', () => {
  const saved = ws.parseState({ version: 1, bounds: { x: 2100, y: 100, width: 1600, height: 1000 } });
  const r = ws.restoreBounds(saved, [primary], primary);
  assert.equal(r.restored, false);
  assert.ok(r.bounds.x >= 0 && r.bounds.x + r.bounds.width <= 1920);
});

test('a sliver left on screen does not count as visible', () => {
  const saved = ws.parseState({ version: 1, bounds: { x: 1900, y: 0, width: 1200, height: 800 } });
  assert.equal(ws.restoreBounds(saved, [primary], primary).restored, false);
});

test('corrupt, foreign or absurd state is ignored', () => {
  for (const bad of ['{', 'null', '{"version":2,"bounds":{"x":0,"y":0,"width":1000,"height":700}}', '{"version":1,"bounds":{"x":0,"y":0,"width":10,"height":10}}', '{"version":1,"bounds":{"x":"a","y":0,"width":1000,"height":700}}', '{"version":1,"bounds":{"x":0,"y":0,"width":1e9,"height":700}}']) {
    assert.equal(ws.parseState(bad), null, bad);
  }
});

test('save is atomic and round-trips; fullscreen is never restored off-screen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-ws-'));
  const file = path.join(dir, 'nested', 'window-state.json');
  assert.equal(ws.saveState(file, { bounds: { x: 10, y: 20, width: 1300, height: 800 }, maximized: false, fullscreen: true }), true);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['window-state.json'], 'no temp file left behind');
  const loaded = ws.loadState(file);
  assert.deepEqual(loaded.bounds, { x: 10, y: 20, width: 1300, height: 800 });
  assert.equal(loaded.fullscreen, true);
  assert.equal(ws.saveState(file, { bounds: { x: 0, y: 0, width: 5, height: 5 } }), false, 'invalid bounds are not written');
  fs.writeFileSync(file, 'garbage');
  assert.equal(ws.loadState(file), null);
  assert.equal(ws.loadState(path.join(dir, 'missing.json')), null);
});
