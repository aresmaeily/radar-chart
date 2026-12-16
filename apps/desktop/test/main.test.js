'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeElectron, fakeContents } = require('./fake-electron');
const { createDesktopApp } = require('../src/main');
const { CHANNELS } = require('../src/ipc');

function webRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-main-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><script type="module">1</script>');
  return dir;
}
const quiet = () => {};

test('boot sequence: privileged scheme before ready, then protocol, IPC, secure window', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  assert.equal(e.calls.privileged.length, 1);
  assert.equal(e.calls.privileged[0].scheme, 'app');
  assert.equal(e.calls.privileged[0].privileges.standard, true);
  assert.equal(e.calls.windows.length, 0, 'no window before ready');
  e.app._ready();
  const { csp } = await d.ready;
  assert.match(csp, /default-src 'none'/);
  assert.ok(e.calls.handled.app, 'app:// handler installed');
  assert.deepEqual(Object.keys(e.calls.ipc).sort(), Object.keys(CHANNELS).sort());
  assert.equal(e.calls.windows.length, 1);
  const win = e.calls.windows[0];
  assert.equal(win.loaded, 'app://radar/index.html');
  const wp = win.opts.webPreferences;
  assert.equal(wp.contextIsolation, true);
  assert.equal(wp.sandbox, true);
  assert.equal(wp.nodeIntegration, false);
  assert.match(wp.preload, /preload\.js$/);
  assert.ok(win.opts.minWidth >= 1024);
  assert.equal(e.calls.permissionHandlers.check(), false, 'session permissions denied');
  // the created window's contents got the navigation guard
  assert.equal(typeof win.webContents.openHandler, 'function');
  assert.deepEqual(win.webContents.openHandler({ url: 'https://x.test/' }), { action: 'deny' });
});

test('menu has Persian labels, shortcuts, and no devtools unless opted in', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  e.app._ready();
  await d.ready;
  const flat = JSON.stringify(e.calls.menu);
  assert.doesNotMatch(flat, /toggleDevTools/);
  assert.match(flat, /فایل/);
  assert.match(flat, /F11/);
  const e2 = fakeElectron();
  const d2 = createDesktopApp(e2, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot(), RADAR_DESKTOP_DEVTOOLS: '1' }, log: quiet });
  e2.app._ready();
  await d2.ready;
  assert.match(JSON.stringify(e2.calls.menu), /toggleDevTools/);
});

test('second instance quits immediately and focuses the first', async () => {
  const e = fakeElectron({ lock: false });
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  assert.equal(d.singleInstance, false);
  assert.equal(e.calls.quit, 1);
});

test('IPC handlers: info reports unsigned + update gated; sidecar disabled by default; external https only', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  e.app._ready();
  await d.ready;
  const ev = { senderFrame: { url: 'app://radar/index.html', parent: null } };
  const info = await e.calls.ipc['app:get-info'](ev);
  assert.equal(info.signed, false);
  assert.equal(info.autoUpdate.enabled, false);
  assert.equal(info.dataClass, 'SYNTHETIC_OR_PAPER');
  assert.equal((await e.calls.ipc['sidecar:get-status'](ev)).state, 'disabled');
  assert.equal(await e.calls.ipc['sidecar:get-connection'](ev), null);
  assert.equal(await e.calls.ipc['shell:open-external'](ev, { url: 'https://github.com/aresmaeily' }), true);
  await assert.rejects(e.calls.ipc['shell:open-external'](ev, { url: 'file:///c:/windows' }));
  assert.deepEqual(e.calls.opened, ['https://github.com/aresmaeily']);
});

test('renderer crash reloads at most once per throttle window', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  e.app._ready();
  await d.ready;
  const wc = e.calls.windows[0].webContents;
  wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  wc.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 });
  assert.equal(wc.reloads, 1);
  const e2 = fakeElectron();
  const d2 = createDesktopApp(e2, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  e2.app._ready();
  await d2.ready;
  e2.calls.windows[0].webContents.emit('render-process-gone', {}, { reason: 'clean-exit' });
  assert.equal(e2.calls.windows[0].webContents.reloads, 0);
});

test('quitting with a running sidecar waits for its clean stop', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot(), RADAR_DESKTOP_SIDECAR: '1', RADAR_CHART_API_PORT: '8199' }, log: quiet });
  let stopped = 0;
  d.sidecar.status = () => ({ state: 'running' });
  d.sidecar.stop = async () => { stopped += 1; };
  d.sidecar.start = async () => ({ state: 'running' });
  e.app._ready();
  await d.ready;
  const ev = { prevented: false, preventDefault() { this.prevented = true; } };
  e.app.emit('before-quit', ev);
  assert.equal(ev.prevented, true);
  await new Promise((r) => setImmediate(r));
  assert.equal(stopped, 1);
  assert.equal(e.calls.quit, 1, 'quit resumes after the stop');
  const again = { prevented: false, preventDefault() { this.prevented = true; } };
  e.app.emit('before-quit', again);
  assert.equal(again.prevented, false, 'second pass is not blocked');
});

test('sidecar: connection IPC exposes only a same-origin base URL, never the key; CSP stays self', async () => {
  const e = fakeElectron();
  const d = createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot(), RADAR_DESKTOP_SIDECAR: '1', RADAR_CHART_API_PORT: '8198' }, log: quiet });
  d.sidecar.start = async () => ({ state: 'running' });
  d.sidecar.state = 'running';
  e.app._ready();
  const { csp } = await d.ready;
  assert.match(csp, /connect-src 'self';/);
  const ev = { senderFrame: { url: 'app://radar/index.html', parent: null } };
  assert.deepEqual(await e.calls.ipc['sidecar:get-connection'](ev), { baseUrl: '', proxied: true });
  assert.throws(() => createDesktopApp(fakeElectron(), { env: { RADAR_CHART_API_PORT: '80' }, log: quiet }), /1024/);
});

test('webviews/new contents created later are hardened too', () => {
  const e = fakeElectron();
  createDesktopApp(e, { env: { RADAR_DESKTOP_WEB_ROOT: webRoot() }, log: quiet });
  const c = fakeContents();
  e.app.emit('web-contents-created', {}, c);
  const ev = { prevented: false, preventDefault() { this.prevented = true; } };
  c.emit('will-navigate', ev, 'https://evil.test/');
  assert.equal(ev.prevented, true);
});
