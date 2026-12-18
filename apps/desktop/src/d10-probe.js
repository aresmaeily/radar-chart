'use strict';
/**
 * D10 integration probe — TEST HOOK, never active in a packaged app.
 *
 * Enabled only when `app.isPackaged === false` AND RADAR_DESKTOP_D10_PROBE
 * names a scenario. It drives the real main process, real BrowserWindows and
 * real renderers (detach through the renderer → IPC path, real input events,
 * real window bounds, a real renderer crash), prints one
 * `RADAR_D10 <json>` line and quits. Used by test/electron-d10.test.js.
 *
 * Monitors: this host has ONE X screen (Xvfb). Multi-monitor layouts are
 * SIMULATED with an injected screen provider (RADAR_DESKTOP_D10_DISPLAYS) that
 * the window manager uses instead of electron.screen; `display-removed` is
 * emitted by that provider. Windows really are created and moved to the
 * provider's coordinates; no physical second monitor is involved.
 */
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');

function enabled(app, env) {
  return Boolean(app && !app.isPackaged && env.RADAR_DESKTOP_D10_PROBE);
}

/** Injected display source: { getAllDisplays, getPrimaryDisplay, on, removeListener, remove(id), add(d) }. */
function probeScreen(env) {
  let list;
  try {
    list = JSON.parse(env.RADAR_DESKTOP_D10_DISPLAYS || 'null');
  } catch {
    list = null;
  }
  if (!Array.isArray(list) || list.length === 0) list = [{ id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }];
  const s = new EventEmitter();
  s.list = list.map((d) => ({ id: d.id, bounds: { ...d.bounds }, workArea: { ...(d.workArea ?? d.bounds) }, scaleFactor: 1, simulated: true }));
  s.getAllDisplays = () => s.list.map((d) => ({ ...d }));
  s.getPrimaryDisplay = () => ({ ...s.list[0] });
  s.remove = (id) => {
    const gone = s.list.find((d) => d.id === id);
    s.list = s.list.filter((d) => d.id !== id);
    s.emit('display-removed', {}, gone);
    return gone;
  };
  return s;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, { timeout = 20000, step = 100, what = 'condition' } = {}) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(step);
  }
  throw new Error(`timeout waiting for ${what} (last=${last instanceof Error ? last.message : JSON.stringify(last)})`);
}

const js = (win, code) => win.webContents.executeJavaScript(code, true);

function childWindow(BrowserWindow, chartId) {
  return BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes(`detached=${chartId}`)) ?? null;
}

async function appReady(win) {
  await waitFor(() => js(win, "!!(window.radarApp && window.radarApp.getState().status === 'ready' && window.radarDetach)"), { what: 'app ready' });
}

const CHART = (id) => `(() => { const c = window.radarApp.getState().charts.find((x) => x.id === ${JSON.stringify(id)}); return c ? { id: c.id, symbol: c.symbol, timeframe: c.timeframe, chartType: c.chartType, index: window.radarApp.getState().charts.indexOf(c) } : null; })()`;
const HOST_LIST = 'window.radarDetach.host.list()';
const PLACEHOLDER = (id) => `!!document.querySelector('#chart-slot-${id} > .d10-placeholder')`;
const HASH = (sel) => `(() => { let h = 0; for (const c of document.querySelectorAll('${sel} canvas')) { if (!c.width || !c.height) continue; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13 + d[i + 3]) >>> 0; } return h; })()`;
const PAINTED = (sel) => `(() => { let n = 0; for (const c of document.querySelectorAll('${sel} canvas')) { if (!c.width) continue; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 16) if (d[i]) n++; } return n; })()`;
const PANE = (id, fx, fy) => `(() => { const r = document.querySelector('#chart-slot-${id}').getBoundingClientRect(); const s = window.radarApp.getView('${id}').chart.paneSize(); return { x: Math.round(r.left + s.width * ${fx}), y: Math.round(r.top + s.height * ${fy}), w: s.width, h: s.height }; })()`;

async function click(win, p) {
  win.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
  await sleep(30);
  win.webContents.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(30);
  win.webContents.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await sleep(100);
}

function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function detachFromMain(main, chartId, displayId) {
  const arg = displayId === undefined ? '' : `, { displayId: ${Number(displayId)} }`;
  return js(main, `window.radarDetach.host.detach(${JSON.stringify(chartId)}${arg})`);
}

async function waitChild(BrowserWindow, main, chartId) {
  const child = await waitFor(() => childWindow(BrowserWindow, chartId), { what: `child window ${chartId}` });
  await appReady(child);
  await waitFor(() => js(main, PLACEHOLDER(chartId)), { what: `placeholder ${chartId}` });
  await waitFor(() => js(main, `!document.querySelector('#chart-slot-${chartId} .d10-placeholder-text').textContent.includes('در حال')`), { what: 'handshake' });
  return child;
}

async function ensureLayout(main, layout, count) {
  await js(main, `document.getElementById('layout-${layout}').click(); 1`);
  await waitFor(() => js(main, `window.radarApp.getState().charts.length === ${count} && window.radarApp.getState().status === 'ready'`), { what: `layout ${layout}` });
}

const scenarios = {
  /** detach → sync → resize → close/reattach → reopen → crash recovery */
  async lifecycle({ BrowserWindow, main, detached, stateFile }) {
    const out = {};
    await ensureLayout(main, '2h', 2);
    const before = await js(main, CHART('chart-1'));
    out.detachResult = await detachFromMain(main, 'chart-1');
    const child = await waitChild(BrowserWindow, main, 'chart-1');
    out.child = {
      url: child.webContents.getURL(),
      origin: await js(child, 'location.origin'),
      ids: await js(child, 'window.radarApp.getState().charts.map((c) => c.id)'),
      mode: await js(child, 'window.radarDetach.mode'),
      sandbox: child.webContents.getLastWebPreferences().sandbox,
      contextIsolation: child.webContents.getLastWebPreferences().contextIsolation,
      nodeIntegration: child.webContents.getLastWebPreferences().nodeIntegration,
      hasRequire: await js(child, "typeof window.require !== 'undefined'"),
      painted: await js(child, PAINTED('#chart-slot-chart-1')),
      symbol: await js(child, 'window.radarApp.getState().charts[0].symbol'),
    };
    out.windowCountDetached = BrowserWindow.getAllWindows().length;
    out.mainChartBefore = before;
    out.mainChartAfterDetach = await js(main, CHART('chart-1'));
    out.hostList = await js(main, HOST_LIST);
    out.managerList = detached.list().map((w) => w.chartId);
    // sync child → main
    const symbols = await js(main, 'window.radarApp.getState().symbols.map((s) => s.id)');
    const target = symbols.find((s) => s !== before.symbol);
    await js(child, `window.radarApp.chooseSymbol(${JSON.stringify(target)}); 1`);
    out.symbolSynced = await waitFor(async () => ((await js(main, CHART('chart-1'))).symbol === target ? target : null), { what: 'symbol sync' }).catch((e) => `FAIL ${e.message}`);
    // sync main → child
    await js(main, "window.radarApp.d10.setChart('chart-1', { timeframe: '4h' }); 1");
    out.timeframeSynced = await waitFor(async () => ((await js(child, 'window.radarApp.getState().charts[0].timeframe')) === '4h' ? '4h' : null), { what: 'timeframe sync' }).catch((e) => `FAIL ${e.message}`);
    await waitFor(() => js(child, "window.radarApp.getState().status === 'ready' && window.radarApp.getView('chart-1').renderedBars.length > 0"), { what: 'child reloaded' });
    // drawings: a real click in the child window
    await js(child, "window.radarApp.setTool('horizontal-line'); 1");
    await click(child, await js(child, PANE('chart-1', 0.5, 0.4)));
    out.childDrawings = await waitFor(() => js(child, "window.radarApp.drawingStoreFor('chart-1').list().length || 0"), { what: 'child drawing' }).catch(() => 0);
    out.mainDrawings = await waitFor(() => js(main, "window.radarApp.drawingStoreFor('chart-1').list().length || 0"), { what: 'main drawing' }).catch(() => 0);
    out.drawingEqual = (await js(main, "JSON.stringify(window.radarApp.drawingStoreFor('chart-1').list())")) === (await js(child, "JSON.stringify(window.radarApp.drawingStoreFor('chart-1').list())"));
    // crosshair: real mouse movement in the child changes chart-2's pixels in the main
    await js(child, "window.radarApp.setTool('cursor'); 1");
    await sleep(200);
    const quiet = await js(main, HASH('#chart-slot-chart-2'));
    const p = await js(child, PANE('chart-1', 0.6, 0.5));
    for (let i = 0; i < 6; i += 1) {
      child.webContents.sendInputEvent({ type: 'mouseMove', x: p.x - 30 + i * 6, y: p.y });
      await sleep(40);
    }
    out.crosshairSynced = await waitFor(async () => (await js(main, HASH('#chart-slot-chart-2'))) !== quiet, { timeout: 5000, what: 'crosshair' }).then(() => true, () => false);
    // resize the child window (real BrowserWindow bounds) → chart re-lays out, bounds persisted
    const wBefore = await js(child, "window.radarApp.getView('chart-1').chart.paneSize().width");
    const b0 = child.getBounds();
    child.setBounds({ x: 100, y: 80, width: 1600, height: 900 });
    out.resize = {
      before: wBefore,
      after: await waitFor(async () => { const w = await js(child, "window.radarApp.getView('chart-1').chart.paneSize().width"); return w > wBefore + 200 ? w : null; }, { what: 'resize relayout' }).catch((e) => `FAIL ${e.message}`),
      bounds: child.getBounds(),
    };
    await sleep(600); // debounced save
    out.resize.saved = readState(stateFile)?.windows?.find((w) => w.chartId === 'chart-1')?.bounds ?? null;
    // close → reattach
    child.close();
    await waitFor(async () => !(await js(main, PLACEHOLDER('chart-1'))), { what: 'reattach after close' });
    out.afterClose = { hostList: await js(main, HOST_LIST), chart: await js(main, CHART('chart-1')), saved: readState(stateFile)?.windows ?? null, windows: BrowserWindow.getAllWindows().length };
    // reopen
    out.reopenResult = await detachFromMain(main, 'chart-1');
    const child2 = await waitChild(BrowserWindow, main, 'chart-1');
    out.reopen = { ids: await js(child2, 'window.radarApp.getState().charts.map((c) => c.id)'), timeframe: await js(child2, 'window.radarApp.getState().charts[0].timeframe'), drawings: await js(child2, "window.radarApp.drawingStoreFor('chart-1').list().length") };
    // crash the child renderer for real
    child2.webContents.forcefullyCrashRenderer();
    await waitFor(async () => !(await js(main, PLACEHOLDER('chart-1'))), { what: 'reattach after crash' });
    await waitFor(() => BrowserWindow.getAllWindows().length === 1, { what: 'crashed window destroyed' });
    out.afterCrash = {
      hostList: await js(main, HOST_LIST),
      hostLog: await js(main, 'window.radarDetach.host.log.map((e) => e.event + ":" + e.detail)'),
      managerEvents: detached.events.map((e) => `${e.event}:${e.reason ?? ''}`),
      windows: BrowserWindow.getAllWindows().length,
      mainStatus: await js(main, 'window.radarApp.getState().status'),
      saved: readState(stateFile)?.windows ?? null,
      chart: await js(main, CHART('chart-1')),
    };
    return out;
  },

  /** detach chart-2 onto simulated display 2, move it, then the user closes the main window. */
  async 'persist-save'({ BrowserWindow, main, detached, stateFile }) {
    await ensureLayout(main, '2h', 2);
    const res = await detachFromMain(main, 'chart-2', 2);
    const child = await waitChild(BrowserWindow, main, 'chart-2');
    child.setBounds({ x: 2000, y: 60, width: 900, height: 600 });
    await sleep(600);
    const out = { detachResult: res, bounds: child.getBounds(), saved: readState(stateFile) };
    return { ...out, closeMain: true };
  },

  /** relaunch: the saved window comes back where it was (or on primary when its display is gone). */
  async 'persist-restore'({ BrowserWindow, main, detached, stateFile }) {
    const child = await waitChild(BrowserWindow, main, 'chart-2');
    return {
      bounds: child.getBounds(),
      events: detached.events.map((e) => ({ event: e.event, chartId: e.chartId, displayId: e.displayId, fallback: e.fallback ?? null, bounds: e.bounds ?? null })),
      hostList: await js(main, HOST_LIST),
      childIds: await js(child, 'window.radarApp.getState().charts.map((c) => c.id)'),
      layout: await js(main, 'window.radarApp.getState().layout'),
      saved: readState(stateFile),
      displays: detached.listDisplays(),
    };
  },

  /** display-removed at runtime moves the window to primary; the chart stays detached and alive. */
  async 'display-removed'({ BrowserWindow, main, detached, screen, stateFile }) {
    const res = await detachFromMain(main, 'chart-1', 2);
    const child = await waitChild(BrowserWindow, main, 'chart-1');
    child.setBounds({ x: 2300, y: 100, width: 1500, height: 1200 });
    await sleep(400);
    const before = child.getBounds();
    const trackedBefore = detached.list()[0]?.displayId;
    screen.remove(2);
    await sleep(400);
    return {
      detachResult: res,
      before,
      trackedBefore,
      after: child.getBounds(),
      tracked: detached.list()[0]?.displayId,
      events: detached.events.map((e) => `${e.event}:${e.cause ?? ''}`),
      stillDetached: await js(main, HOST_LIST),
      childReady: await js(child, "window.radarApp.getState().status"),
      saved: readState(stateFile)?.windows ?? null,
      displays: detached.listDisplays(),
    };
  },
};

function runProbe({ app, BrowserWindow, getMain, getDetached, screen, env, log }) {
  const name = env.RADAR_DESKTOP_D10_PROBE;
  const stateFile = path.join(app.getPath('userData'), 'detached-windows.json');
  const finish = (result) => {
    process.stdout.write(`RADAR_D10 ${JSON.stringify(result)}\n`);
  };
  const timer = setTimeout(() => {
    finish({ ok: false, scenario: name, error: 'probe-timeout' });
    app.exit(2);
  }, Number(env.RADAR_DESKTOP_D10_TIMEOUT_MS || 100000));
  (async () => {
    const main = await waitFor(() => getMain(), { what: 'main window' });
    await appReady(main);
    const fn = scenarios[name];
    if (!fn) throw new Error(`unknown scenario ${name}`);
    const result = await fn({ BrowserWindow, main, detached: getDetached(), screen, stateFile, log });
    clearTimeout(timer);
    const closeMain = result.closeMain === true;
    delete result.closeMain;
    finish({ ok: true, scenario: name, simulatedDisplays: Boolean(screen.list?.[0]?.simulated), ...result });
    if (closeMain) main.close(); // the user closing the main window ends the session
    else setTimeout(() => app.quit(), 100);
  })().catch((err) => {
    clearTimeout(timer);
    log('d10 probe failed', err.message);
    finish({ ok: false, scenario: name, error: err.message });
    setTimeout(() => app.quit(), 100);
  });
}

module.exports = { enabled, probeScreen, runProbe, scenarios };
