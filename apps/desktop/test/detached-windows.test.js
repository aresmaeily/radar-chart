'use strict';
/** D10 window manager logic with a fake BrowserWindow and a fake screen provider. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { DetachedWindowManager, parseDetachedState } = require('../src/detached-windows');

function fakeScreen(displays) {
  const s = new EventEmitter();
  s.list = displays;
  s.getAllDisplays = () => s.list;
  s.getPrimaryDisplay = () => s.list[0];
  s.remove = (id) => { const d = s.list.find((x) => x.id === id); s.list = s.list.filter((x) => x.id !== id); s.emit('display-removed', {}, d); };
  return s;
}

function fakeBW() {
  const created = [];
  class BW extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      this.webContents = new EventEmitter();
      this.destroyed = false;
      created.push(this);
    }
    loadURL(u) { this.url = u; }
    getBounds() { return { ...this.bounds }; }
    getNormalBounds() { return this.getBounds(); }
    setBounds(b) { this.bounds = { ...b }; this.emit('move'); }
    isDestroyed() { return this.destroyed; }
    isMaximized() { return false; }
    isFullScreen() { return false; }
    close() { if (this.destroyed) return; this.destroyed = true; this.emit('closed'); }
    destroy() { this.close(); }
    show() {} focus() {} maximize() {}
  }
  return { BW, created };
}

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const second = { id: 2, workArea: { x: 1920, y: 0, width: 1920, height: 1040 } };

function setup(displays = [primary, second]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-d10-'));
  const screen = fakeScreen(displays);
  const { BW, created } = fakeBW();
  const events = [];
  const mgr = new DetachedWindowManager({ BrowserWindow: BW, screen, stateFile: path.join(dir, 'detached-windows.json'), startUrl: 'app://radar/index.html', webPreferences: Object.freeze({ sandbox: true, contextIsolation: true }), notify: (e) => events.push(e), saveDebounceMs: 0 });
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'detached-windows.json'), 'utf8'));
  return { mgr, screen, created, events, saved, dir };
}

test('open: secure prefs, app://radar URL with the chart id, placed on the requested display, persisted', () => {
  const { mgr, created, saved } = setup();
  const r = mgr.open('chart-2', { displayId: 2 });
  assert.equal(r.ok, true);
  assert.equal(r.displayId, 2);
  const w = created[0];
  assert.equal(w.url, 'app://radar/index.html?detached=chart-2');
  assert.equal(w.opts.webPreferences.sandbox, true);
  assert.equal(w.opts.show, false);
  assert.ok(w.opts.x >= 1920, 'on the second display');
  assert.deepEqual(saved().windows.map((x) => [x.chartId, x.displayId]), [['chart-2', 2]]);
});

test('open refuses bad ids and focuses an existing window instead of duplicating', () => {
  const { mgr, created } = setup();
  assert.equal(mgr.open('../x').ok, false);
  mgr.open('chart-1');
  assert.equal(mgr.open('chart-1').existing, true);
  assert.equal(created.length, 1);
});

test('user close → closed event to the main renderer, entry removed from the saved list', () => {
  const { mgr, created, events, saved } = setup();
  mgr.open('chart-1');
  created[0].close();
  assert.deepEqual(events, [{ type: 'closed', chartId: 'chart-1', reason: 'user-closed' }]);
  assert.deepEqual(saved().windows, []);
});

test('reattach from the main renderer closes the window with reason reattach', () => {
  const { mgr, events } = setup();
  mgr.open('chart-1');
  assert.equal(mgr.close('chart-1').ok, true);
  assert.deepEqual(events, [{ type: 'closed', chartId: 'chart-1', reason: 'reattach' }]);
  assert.equal(mgr.close('chart-1').ok, false);
});

test('crashed child (render-process-gone) → logged, destroyed, reported once as crashed, forgotten', () => {
  const { mgr, created, events, saved } = setup();
  mgr.open('chart-3');
  created[0].webContents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 139 });
  assert.equal(created[0].destroyed, true);
  assert.deepEqual(events, [{ type: 'closed', chartId: 'chart-3', reason: 'crashed', detail: 'crashed' }]);
  assert.ok(mgr.events.some((e) => e.event === 'crashed' && e.exitCode === 139));
  assert.deepEqual(saved().windows, []);
  assert.deepEqual(mgr.list(), []);
});

test('shutdown freezes the saved list; restore re-opens with bounds and display', () => {
  const a = setup();
  a.mgr.open('chart-2', { displayId: 2 });
  a.created[0].setBounds({ x: 2000, y: 50, width: 900, height: 600 });
  a.mgr.saveNow();
  a.mgr.beginShutdown();
  assert.equal(a.created[0].destroyed, true);
  assert.deepEqual(a.events, [], 'quitting is not a reattach');
  assert.deepEqual(a.saved().windows, [{ chartId: 'chart-2', bounds: { x: 2000, y: 50, width: 900, height: 600 }, displayId: 2, maximized: false }]);
  // next launch, same file
  const screen = fakeScreen([primary, second]);
  const { BW, created } = fakeBW();
  const mgr2 = new DetachedWindowManager({ BrowserWindow: BW, screen, stateFile: path.join(a.dir, 'detached-windows.json'), startUrl: 'app://radar/index.html', webPreferences: {}, saveDebounceMs: 0 });
  const r = mgr2.restore();
  assert.equal(r.length, 1);
  assert.deepEqual(created[0].getBounds(), { x: 2000, y: 50, width: 900, height: 600 });
  assert.equal(r[0].displayId, 2);
  assert.equal(r[0].fallback, null);
});

test('saved display missing at launch → primary, clamped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-d10-'));
  const file = path.join(dir, 'detached-windows.json');
  fs.writeFileSync(file, JSON.stringify({ version: 1, windows: [{ chartId: 'chart-4', bounds: { x: 2500, y: 100, width: 2400, height: 1200 }, displayId: 2 }] }));
  const { BW, created } = fakeBW();
  const mgr = new DetachedWindowManager({ BrowserWindow: BW, screen: fakeScreen([primary]), stateFile: file, startUrl: 'app://radar/index.html', webPreferences: {}, saveDebounceMs: 0 });
  const [r] = mgr.restore();
  assert.equal(r.fallback, 'display-missing');
  assert.equal(r.displayId, 1);
  assert.deepEqual(created[0].getBounds(), { x: 0, y: 0, width: 1920, height: 1040 });
});

test('display-removed at runtime → windows on it move to primary (clamped); others stay', () => {
  const { mgr, screen, created, events, saved } = setup();
  mgr.open('chart-1', { displayId: 1, bounds: { x: 100, y: 100, width: 800, height: 600 } });
  mgr.open('chart-2', { displayId: 2, bounds: { x: 2000, y: 100, width: 1000, height: 700 } });
  screen.remove(2);
  assert.deepEqual(created[0].getBounds(), { x: 100, y: 100, width: 800, height: 600 });
  const b = created[1].getBounds();
  assert.ok(b.x >= 0 && b.x + b.width <= 1920, JSON.stringify(b));
  assert.deepEqual(events, [{ type: 'moved', chartId: 'chart-2', displayId: 1, reason: 'display-removed' }]);
  assert.deepEqual(saved().windows.map((w) => [w.chartId, w.displayId]), [['chart-1', 1], ['chart-2', 1]]);
});

test('parseDetachedState drops malformed entries', () => {
  assert.deepEqual(parseDetachedState('nope'), []);
  assert.deepEqual(parseDetachedState({ version: 2, windows: [] }), []);
  const r = parseDetachedState({ version: 1, windows: [
    { chartId: 'ok-1', bounds: { x: 0, y: 0, width: 800, height: 600 }, displayId: 1 },
    { chartId: 'ok-1', bounds: { x: 0, y: 0, width: 800, height: 600 } },
    { chartId: '<bad>', bounds: { x: 0, y: 0, width: 800, height: 600 } },
    { chartId: 'tiny', bounds: { x: 0, y: 0, width: 5, height: 5 } },
    { chartId: 'nan', bounds: { x: 'a', y: 0, width: 800, height: 600 } },
  ] });
  assert.deepEqual(r.map((w) => w.chartId), ['ok-1']);
});

test('the D10 integration probe can never run in a packaged app', () => {
  const probe = require('../src/d10-probe');
  assert.equal(probe.enabled({ isPackaged: true }, { RADAR_DESKTOP_D10_PROBE: 'lifecycle' }), false);
  assert.equal(probe.enabled({ isPackaged: false }, {}), false);
  assert.equal(probe.enabled({ isPackaged: false }, { RADAR_DESKTOP_D10_PROBE: 'lifecycle' }), true);
  const s = probe.probeScreen({ RADAR_DESKTOP_D10_DISPLAYS: 'garbage' });
  assert.deepEqual(s.getAllDisplays().map((d) => d.id), [1], 'bad JSON → one default display');
});
