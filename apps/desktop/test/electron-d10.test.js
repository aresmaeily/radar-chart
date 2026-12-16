'use strict';
/**
 * D10 integration under a real Electron (Xvfb): real main process, real
 * BrowserWindows, real renderers, detach through the renderer → IPC path,
 * real input events, real window bounds, a real renderer crash
 * (webContents.forcefullyCrashRenderer) and a real relaunch with the same
 * userData directory.
 *
 * SIMULATED, not real hardware: the second monitor. This host has one X
 * screen, so the display layout comes from an injected screen provider
 * (src/d10-probe.js) and `display-removed` is emitted by that provider. The
 * windows themselves are real and really moved to those coordinates.
 * Linux evidence only — not Windows acceptance.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HERE = path.resolve(__dirname, '..');
let electronBin = null;
try { electronBin = require('electron'); } catch { electronBin = null; }
const hasXvfb = spawnSync('sh', ['-c', 'command -v xvfb-run'], { encoding: 'utf8' }).status === 0;
const canRun = electronBin && fs.existsSync(electronBin) && (process.env.DISPLAY || hasXvfb);
const skip = canRun ? false : `electron binary or display unavailable (electron=${electronBin}, DISPLAY=${process.env.DISPLAY ?? ''}, xvfb-run=${hasXvfb})`;

const TWO = JSON.stringify([
  { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
  { id: 2, bounds: { x: 1920, y: 0, width: 1600, height: 900 } },
]);
const ONE = JSON.stringify([{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }]);

let staged = false;
function probe(scenario, userData, displays = ONE) {
  if (!staged) {
    require('../scripts/stage-web').stage({ build: true });
    staged = true;
  }
  const env = { ...process.env, RADAR_DESKTOP_D10_PROBE: scenario, RADAR_DESKTOP_USER_DATA: userData, RADAR_DESKTOP_D10_DISPLAYS: displays, ELECTRON_ENABLE_LOGGING: '' };
  delete env.RADAR_DESKTOP_SMOKE;
  const cmd = process.env.DISPLAY ? electronBin : 'xvfb-run';
  const args = process.env.DISPLAY ? [HERE] : ['-a', '-s', '-screen 0 1920x1080x24', electronBin, HERE];
  const r = spawnSync(cmd, args, { env, encoding: 'utf8', timeout: 150000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const line = out.split('\n').find((l) => l.startsWith('RADAR_D10 '));
  assert.ok(line, `no RADAR_D10 line; exit=${r.status}\n${out.slice(-3000)}`);
  const result = JSON.parse(line.slice('RADAR_D10 '.length));
  assert.equal(result.ok, true, `${result.error}\n${out.slice(-3000)}`);
  assert.equal(result.simulatedDisplays, true);
  return { result, out, exit: r.status };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'radar-d10-ud-'));

test('Electron D10: detach → sync → resize → close/reattach → reopen → renderer crash recovery', { skip, timeout: 180000 }, () => {
  const { result: r, out } = probe('lifecycle', tmp());
  // detach through renderer → IPC → main: a real second BrowserWindow, same origin, same hardening
  assert.deepEqual(r.detachResult, { ok: true, chartId: 'chart-1' });
  assert.equal(r.windowCountDetached, 2);
  assert.equal(r.child.url, 'app://radar/index.html?detached=chart-1');
  assert.equal(r.child.origin, 'app://radar');
  assert.deepEqual(r.child.ids, ['chart-1'], 'stable chart id in the child');
  assert.equal(r.child.mode, 'child');
  assert.equal(r.child.sandbox, true);
  assert.equal(r.child.contextIsolation, true);
  assert.equal(r.child.nodeIntegration, false);
  assert.equal(r.child.hasRequire, false);
  assert.ok(r.child.painted > 1000, `child canvas painted (${r.child.painted})`);
  assert.deepEqual(r.mainChartAfterDetach, r.mainChartBefore, 'main keeps the chart in its slot');
  assert.deepEqual(r.hostList, ['chart-1']);
  assert.deepEqual(r.managerList, ['chart-1']);
  // synchronisation
  assert.notEqual(r.symbolSynced.slice?.(0, 4), 'FAIL', r.symbolSynced);
  assert.equal(r.timeframeSynced, '4h');
  assert.equal(r.childDrawings, 1, 'a real click drew in the child');
  assert.equal(r.mainDrawings, 1, 'the drawing reached the main');
  assert.equal(r.drawingEqual, true);
  assert.equal(r.crosshairSynced, true, 'child crosshair repainted a main chart');
  // window resize
  assert.equal(typeof r.resize.after, 'number', String(r.resize.after));
  assert.ok(r.resize.after > r.resize.before + 200);
  assert.deepEqual(r.resize.saved, r.resize.bounds, 'resized bounds persisted');
  // close → reattach in the same slot; saved list emptied
  assert.deepEqual(r.afterClose.hostList, []);
  assert.equal(r.afterClose.chart.id, 'chart-1');
  assert.equal(r.afterClose.chart.index, 0);
  assert.deepEqual(r.afterClose.saved, []);
  assert.equal(r.afterClose.windows, 1);
  // reopen keeps identity and state
  assert.deepEqual(r.reopenResult, { ok: true, chartId: 'chart-1' });
  assert.deepEqual(r.reopen.ids, ['chart-1']);
  assert.equal(r.reopen.timeframe, '4h');
  assert.equal(r.reopen.drawings, 1);
  // real renderer crash → logged, window gone, chart back in the main, main fine
  assert.deepEqual(r.afterCrash.hostList, []);
  assert.ok(r.afterCrash.hostLog.includes('reattached:crashed'), r.afterCrash.hostLog.join());
  assert.ok(r.afterCrash.managerEvents.includes('crashed:crashed'), r.afterCrash.managerEvents.join());
  assert.equal(r.afterCrash.windows, 1);
  assert.equal(r.afterCrash.mainStatus, 'ready');
  assert.deepEqual(r.afterCrash.saved, []);
  assert.equal(r.afterCrash.chart.index, 0);
  assert.match(out, /detached crashed chart-1/, 'crash is logged by the main process');
});

test('Electron D10: detached window on (simulated) display 2 survives a relaunch with its bounds and display', { skip, timeout: 240000 }, () => {
  const ud = tmp();
  const { result: a } = probe('persist-save', ud, TWO);
  assert.deepEqual(a.detachResult, { ok: true, chartId: 'chart-2' });
  assert.deepEqual(a.bounds, { x: 2000, y: 60, width: 900, height: 600 });
  const saved = JSON.parse(fs.readFileSync(path.join(ud, 'detached-windows.json'), 'utf8'));
  assert.deepEqual(saved, { version: 1, windows: [{ chartId: 'chart-2', bounds: { x: 2000, y: 60, width: 900, height: 600 }, displayId: 2, maximized: false }] }, 'closing the main window keeps the detached list');
  const { result: b } = probe('persist-restore', ud, TWO);
  assert.deepEqual(b.bounds, { x: 2000, y: 60, width: 900, height: 600 });
  assert.deepEqual(b.events.map((e) => [e.event, e.chartId, e.displayId, e.fallback]), [['restored', 'chart-2', 2, null]]);
  assert.deepEqual(b.hostList, ['chart-2'], 'main renderer adopts the restored child');
  assert.deepEqual(b.childIds, ['chart-2']);
  assert.equal(b.layout, '2h', 'main workspace restored too');
});

test('Electron D10: saved display missing at launch → window restored on primary, clamped', { skip, timeout: 240000 }, () => {
  const ud = tmp();
  probe('persist-save', ud, TWO); // a session with a 2-chart workspace and chart-2 detached …
  fs.writeFileSync(path.join(ud, 'detached-windows.json'), JSON.stringify({ version: 1, windows: [{ chartId: 'chart-2', bounds: { x: 2200, y: 100, width: 2400, height: 1300 }, displayId: 2, maximized: false }] }));
  const { result: r } = probe('persist-restore', ud, ONE); // … then relaunch with display 2 unplugged
  assert.deepEqual(r.events.map((e) => [e.event, e.displayId, e.fallback]), [['restored', 1, 'display-missing']]);
  assert.deepEqual(r.bounds, { x: 0, y: 0, width: 1920, height: 1040 }, 'shrunk into the primary work area');
  assert.deepEqual(r.displays.map((d) => d.id), [1]);
  assert.deepEqual(r.hostList, ['chart-2']);
});

test('Electron D10: display-removed at runtime moves the window to primary, clamped; chart stays detached', { skip, timeout: 180000 }, () => {
  const { result: r } = probe('display-removed', tmp(), TWO);
  assert.deepEqual(r.detachResult, { ok: true, chartId: 'chart-1' });
  assert.equal(r.trackedBefore, 2);
  assert.ok(r.before.x >= 1920, JSON.stringify(r.before));
  assert.equal(r.tracked, 1);
  assert.ok(r.after.x >= 0 && r.after.x + r.after.width <= 1920 && r.after.y >= 0 && r.after.y + r.after.height <= 1040, JSON.stringify(r.after));
  assert.equal(r.after.width, 1500, 'width kept (fits)');
  assert.equal(r.after.height, 1040, 'height clamped to the primary work area');
  assert.ok(r.events.includes('moved-to-primary:display-removed'), r.events.join());
  assert.deepEqual(r.stillDetached, ['chart-1']);
  assert.equal(r.childReady, 'ready');
  assert.deepEqual(r.saved.map((w) => [w.chartId, w.displayId]), [['chart-1', 1]]);
});
