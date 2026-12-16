'use strict';
/**
 * RADAR CHART desktop main process. `createDesktopApp(electron)` wires the
 * pieces; it takes Electron as an argument so tests drive it with a fake.
 */
const fs = require('node:fs');
const path = require('node:path');
const { APP_SCHEME, START_URL, readConfig } = require('./config');
const { secureWebPreferences, installSecurity, installSessionSecurity, isSafeExternal } = require('./security');
const { PRIVILEGES, createAppProtocolHandler } = require('./protocol');
const { registerIpc } = require('./ipc');
const { Sidecar } = require('./sidecar');
const windowState = require('./window-state');
const { DetachedWindowManager } = require('./detached-windows');
const { updatePolicy } = require('./updater');

const TITLE = 'رادار چارت — RADAR CHART';
const RELOAD_THROTTLE_MS = 5000;

function readBuildInfo(appRoot) {
  try {
    return JSON.parse(fs.readFileSync(path.join(appRoot, 'build-info.json'), 'utf8'));
  } catch {
    return { signed: false };
  }
}

function buildMenuTemplate({ win, devtools, quit }) {
  const view = [
    { label: 'بارگذاری دوباره', accelerator: 'CmdOrCtrl+R', click: () => win()?.webContents.reload() },
    { label: 'تمام‌صفحه', accelerator: 'F11', click: () => { const w = win(); if (w) w.setFullScreen(!w.isFullScreen()); } },
    { type: 'separator' },
    { label: 'بزرگ‌نمایی', accelerator: 'CmdOrCtrl+=', role: 'zoomIn' },
    { label: 'کوچک‌نمایی', accelerator: 'CmdOrCtrl+-', role: 'zoomOut' },
    { label: 'اندازه واقعی', accelerator: 'CmdOrCtrl+0', role: 'resetZoom' },
  ];
  if (devtools) view.push({ type: 'separator' }, { label: 'ابزار توسعه', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' });
  return [
    { label: 'فایل', submenu: [{ label: 'خروج', accelerator: 'CmdOrCtrl+Q', click: quit }] },
    { label: 'ویرایش', submenu: [{ role: 'undo', label: 'واگرد' }, { role: 'redo', label: 'ازنو' }, { type: 'separator' }, { role: 'cut', label: 'برش' }, { role: 'copy', label: 'رونوشت' }, { role: 'paste', label: 'چسباندن' }, { role: 'selectAll', label: 'انتخاب همه' }] },
    { label: 'نمایش', submenu: view },
  ];
}

function createDesktopApp(electron, { env = process.env, appRoot = path.resolve(__dirname, '..'), log = (...a) => console.log('[radar-desktop]', ...a), screenProvider = null } = {}) {
  const { app, BrowserWindow, Menu, ipcMain, protocol, session, shell } = electron;
  // D10: the display source is injectable (integration tests simulate monitors
  // being added/removed); production uses electron.screen.
  const screen = screenProvider ?? electron.screen;
  const config = readConfig(env, { appRoot });
  const buildInfo = readBuildInfo(appRoot);
  const policy = updatePolicy({ requested: config.autoUpdateRequested, buildInfo });
  let mainWindow = null;
  let sidecar = null;
  let lastReload = 0;
  let quitting = false;
  let detached = null; // D10 DetachedWindowManager (after ready)

  // Must run before `ready`.
  protocol.registerSchemesAsPrivileged([{ scheme: APP_SCHEME, privileges: { ...PRIVILEGES } }]);

  if (!app.requestSingleInstanceLock()) {
    log('another instance is running; handing over and quitting');
    app.quit();
    return { config, singleInstance: false };
  }
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  installSecurity({ app, shell, log });

  if (config.sidecar.enabled) {
    sidecar = new Sidecar({
      port: config.sidecar.port,
      repoRoot: config.sidecar.repoRoot,
      python: config.sidecar.python,
      dataDir: null, // set once userData is known (after ready)
      env,
      log,
    });
    sidecar.onStatus((s) => log('sidecar', s.state, s.detail));
  }

  const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

  function createWindow() {
    const saved = windowState.loadState(stateFile());
    const placement = windowState.restoreBounds(saved, screen.getAllDisplays(), screen.getPrimaryDisplay());
    const win = new BrowserWindow({
      ...placement.bounds,
      minWidth: windowState.MIN.width,
      minHeight: windowState.MIN.height,
      show: false,
      title: TITLE,
      backgroundColor: '#0b0e12',
      autoHideMenuBar: false,
      webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
    });
    mainWindow = win;
    win.once('ready-to-show', () => {
      if (placement.maximized) win.maximize();
      if (placement.fullscreen) win.setFullScreen(true);
      if (env.RADAR_DESKTOP_SMOKE !== '1') win.show();
    });
    win.on('close', () => {
      // D10: closing the main window ends the session; detached windows close
      // with it and stay in the saved list so the next launch restores them.
      if (detached) detached.beginShutdown();
      try {
        windowState.saveState(stateFile(), {
          bounds: win.isMaximized() || win.isFullScreen() ? win.getNormalBounds() : win.getBounds(),
          maximized: win.isMaximized(),
          fullscreen: win.isFullScreen(),
        });
      } catch (err) {
        log('window state not saved', err.message);
      }
    });
    win.on('closed', () => {
      if (mainWindow === win) mainWindow = null;
      app.quit();
    });
    win.webContents.once('did-finish-load', () => {
      if (detached && env.RADAR_DESKTOP_SMOKE !== '1') {
        const restored = detached.restore();
        if (restored.length) log('detached windows restored', JSON.stringify(restored.map((r) => ({ chartId: r.chartId, ok: r.ok, displayId: r.displayId, fallback: r.fallback }))));
      }
    });
    win.webContents.on('render-process-gone', (_e, details) => {
      log('renderer gone', details?.reason, details?.exitCode);
      const now = Date.now();
      if (details?.reason !== 'clean-exit' && !win.isDestroyed() && now - lastReload > RELOAD_THROTTLE_MS) {
        lastReload = now;
        win.webContents.reload(); // workspace state survives in localStorage
      }
    });
    win.on('unresponsive', () => log('window unresponsive'));
    win.loadURL(START_URL);
    return win;
  }

  const ipcHandlers = {
    'app:get-info': () => ({
      name: 'RADAR CHART',
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      packaged: app.isPackaged,
      signed: buildInfo.signed === true,
      autoUpdate: { enabled: policy.enabled, status: policy.status, reasons: policy.reasons },
      dataClass: 'SYNTHETIC_OR_PAPER',
    }),
    'sidecar:get-status': () => (sidecar ? sidecar.status() : { state: 'disabled', detail: 'RADAR_DESKTOP_SIDECAR is not 1' }),
    // The renderer gets the base URL only; the API key stays in the main process.
    'sidecar:get-connection': () => (sidecar && sidecar.connection() ? { baseUrl: '', proxied: true } : null),
    'sidecar:restart': () => (sidecar ? sidecar.restart() : { state: 'disabled' }),
    'detach:open': ({ chartId, displayId }) => (detached ? detached.open(chartId, { displayId }) : { ok: false, reason: 'not-ready' }),
    'detach:close': ({ chartId }) => (detached ? detached.close(chartId, 'reattach') : { ok: false, reason: 'not-ready' }),
    'detach:list': () => (detached ? detached.list() : []),
    'detach:displays': () => (detached ? detached.listDisplays() : []),
    'shell:open-external': async ({ url }) => {
      if (!isSafeExternal(url)) return false;
      await shell.openExternal(url);
      return true;
    },
  };

  app.on('before-quit', (event) => {
    if (detached) detached.beginShutdown();
    if (quitting || !sidecar) return;
    const s = sidecar.status().state;
    if (s === 'stopped' || s === 'degraded') return;
    event.preventDefault();
    quitting = true;
    sidecar.stop().finally(() => app.quit());
  });
  app.on('window-all-closed', () => app.quit());

  const ready = app.whenReady().then(() => {
    installSessionSecurity(session);
    if (sidecar) {
      sidecar.dataDir = path.join(app.getPath('userData'), 'chart-data');
      sidecar.start().then((s) => log('sidecar settled', s.state, s.detail));
    }
    const handler = createAppProtocolHandler({ webRoot: config.webRoot, proxy: () => (sidecar ? sidecar.connection() : null) });
    protocol.handle(APP_SCHEME, handler);
    registerIpc(ipcMain, ipcHandlers, { log });
    detached = new DetachedWindowManager({
      BrowserWindow,
      screen,
      stateFile: path.join(app.getPath('userData'), 'detached-windows.json'),
      startUrl: START_URL,
      webPreferences: secureWebPreferences(path.join(__dirname, 'preload.js')),
      title: TITLE,
      log,
      show: env.RADAR_DESKTOP_SMOKE !== '1',
      notify: (event) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('detach:event', event);
      },
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate({ win: () => mainWindow, devtools: config.devtools, quit: () => app.quit() })));
    const win = createWindow();
    if (env.RADAR_DESKTOP_SMOKE === '1') require('./smoke').runSmoke({ app, win, log });
    const d10Probe = require('./d10-probe');
    if (d10Probe.enabled(app, env)) d10Probe.runProbe({ app, BrowserWindow, getMain: () => mainWindow, getDetached: () => detached, screen, env, log });
    return { csp: handler.csp };
  });

  return { config, singleInstance: true, ready, ipcHandlers, policy, get window() { return mainWindow; }, get sidecar() { return sidecar; }, get detached() { return detached; } };
}

module.exports = { createDesktopApp, buildMenuTemplate, TITLE };
