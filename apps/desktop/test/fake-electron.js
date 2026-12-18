'use strict';
/** A recording fake of the Electron API surface the main process uses. */
const { EventEmitter } = require('node:events');

function fakeContents(url = 'app://radar/index.html') {
  const c = new EventEmitter();
  c.url = url;
  c.openHandler = null;
  c.reloads = 0;
  c.setWindowOpenHandler = (fn) => { c.openHandler = fn; };
  c.reload = () => { c.reloads += 1; };
  c.getURL = () => c.url;
  return c;
}

function fakeElectron({ lock = true, displays } = {}) {
  const calls = { privileged: [], handled: {}, ipc: {}, opened: [], windows: [], menu: null, quit: 0, permissionHandlers: {} };
  let readyResolve;
  const readyPromise = new Promise((r) => { readyResolve = r; });
  const app = new EventEmitter();
  Object.assign(app, {
    isReady: false,
    isPackaged: false,
    requestSingleInstanceLock: () => lock,
    whenReady: () => readyPromise,
    quit: () => { calls.quit += 1; },
    getVersion: () => '0.1.0',
    getPath: () => require('node:os').tmpdir() + '/radar-desktop-test-' + process.pid,
    _ready: () => { app.isReady = true; readyResolve(); },
  });
  class BrowserWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.webContents = fakeContents();
      this.loaded = null;
      this.destroyed = false;
      calls.windows.push(this);
      app.emit('web-contents-created', {}, this.webContents);
    }
    loadURL(u) { this.loaded = u; }
    isDestroyed() { return this.destroyed; }
    isMaximized() { return false; }
    isFullScreen() { return false; }
    isMinimized() { return false; }
    getBounds() { return { x: this.opts.x, y: this.opts.y, width: this.opts.width, height: this.opts.height }; }
    getNormalBounds() { return this.getBounds(); }
    show() {} focus() {} restore() {} maximize() {} setFullScreen() {}
    static getAllWindows() { return calls.windows; }
  }
  const ses = {
    setPermissionRequestHandler: (fn) => { calls.permissionHandlers.request = fn; },
    setPermissionCheckHandler: (fn) => { calls.permissionHandlers.check = fn; },
    setDevicePermissionHandler: (fn) => { calls.permissionHandlers.device = fn; },
    setDisplayMediaRequestHandler: (fn) => { calls.permissionHandlers.display = fn; },
  };
  const session = {};
  Object.defineProperty(session, 'defaultSession', { get() { if (!app.isReady) throw new Error('Session can only be received when app is ready'); return ses; } });
  const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  return {
    calls,
    app,
    BrowserWindow,
    session,
    Menu: { buildFromTemplate: (t) => t, setApplicationMenu: (m) => { calls.menu = m; } },
    ipcMain: { handle: (name, fn) => { calls.ipc[name] = fn; } },
    protocol: {
      registerSchemesAsPrivileged: (list) => { if (app.isReady) throw new Error('must be before ready'); calls.privileged.push(...list); },
      handle: (scheme, fn) => { calls.handled[scheme] = fn; },
    },
    shell: { openExternal: async (u) => { calls.opened.push(u); } },
    screen: { getAllDisplays: () => displays ?? [primary], getPrimaryDisplay: () => primary },
  };
}

module.exports = { fakeElectron, fakeContents };
