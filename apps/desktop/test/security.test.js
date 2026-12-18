'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const sec = require('../src/security');
const { fakeContents } = require('./fake-electron');

test('webPreferences enforce isolation, sandbox and no node', () => {
  const p = sec.secureWebPreferences('/x/preload.js');
  assert.equal(p.contextIsolation, true);
  assert.equal(p.sandbox, true);
  assert.equal(p.nodeIntegration, false);
  assert.equal(p.nodeIntegrationInWorker, false);
  assert.equal(p.nodeIntegrationInSubFrames, false);
  assert.equal(p.webSecurity, true);
  assert.equal(p.allowRunningInsecureContent, false);
  assert.equal(p.webviewTag, false);
  assert.equal(p.experimentalFeatures, false);
  assert.equal('enableRemoteModule' in p, false, 'remote module option is not present at all');
  assert.ok(Object.isFrozen(p));
  assert.throws(() => { 'use strict'; p.nodeIntegration = true; });
});

test('app origin and external link classification', () => {
  for (const ok of ['app://radar/index.html', 'app://radar/src/app.js?x=1#y']) assert.equal(sec.isAppUrl(ok), true, ok);
  for (const bad of ['app://radar.evil/', 'app://radar@evil/', 'app://evil/index.html', 'app://radar:1/', 'file:///etc/passwd', 'http://127.0.0.1:8100/', 'javascript:alert(1)', 'not a url', '']) {
    assert.equal(sec.isAppUrl(bad), false, bad);
  }
  assert.equal(sec.isSafeExternal('https://github.com/aresmaeily'), true);
  for (const bad of ['http://example.com', 'file:///c:/x', 'javascript:1', 'https://user:pw@x.com/', 'smb://host/share', 'ms-settings:']) {
    assert.equal(sec.isSafeExternal(bad), false, bad);
  }
});

test('navigation outside the app is blocked; https goes to the OS browser', () => {
  const c = fakeContents();
  const opened = [];
  sec.hardenWebContents(c, { openExternal: (u) => opened.push(u) });
  const ev = () => { const e = { prevented: false, preventDefault() { this.prevented = true; } }; return e; };

  const inApp = ev();
  c.emit('will-navigate', inApp, 'app://radar/index.html');
  assert.equal(inApp.prevented, false);

  const ext = ev();
  c.emit('will-navigate', ext, 'https://example.com/');
  assert.equal(ext.prevented, true);
  const file = ev();
  c.emit('will-navigate', file, 'file:///etc/passwd');
  assert.equal(file.prevented, true);
  assert.deepEqual(opened, ['https://example.com/']);

  const redirect = ev();
  c.emit('will-redirect', redirect, 'https://evil.test/');
  assert.equal(redirect.prevented, true);

  const frame = ev();
  frame.url = 'https://evil.test/';
  c.emit('will-frame-navigate', frame);
  assert.equal(frame.prevented, true);

  const webview = ev();
  c.emit('will-attach-webview', webview, {}, {});
  assert.equal(webview.prevented, true);

  assert.deepEqual(c.openHandler({ url: 'app://radar/index.html' }), { action: 'deny' }, 'even in-app popups are denied');
  assert.deepEqual(c.openHandler({ url: 'https://docs.test/' }), { action: 'deny' });
  assert.deepEqual(c.openHandler({ url: 'http://plain.test/' }), { action: 'deny' });
  assert.deepEqual(opened, ['https://example.com/', 'https://docs.test/'], 'only https is handed to the OS');
});

test('every permission request and check is refused', () => {
  let answer = null;
  sec.permissionRequestHandler({}, 'geolocation', (v) => { answer = v; });
  assert.equal(answer, false);
  for (const p of ['media', 'notifications', 'clipboard-read', 'openExternal']) assert.equal(sec.permissionCheckHandler({}, p), false);
});

test('session security needs the ready session and installs deny-all handlers', () => {
  const handlers = {};
  const session = { defaultSession: {
    setPermissionRequestHandler: (f) => { handlers.req = f; },
    setPermissionCheckHandler: (f) => { handlers.chk = f; },
    setDevicePermissionHandler: (f) => { handlers.dev = f; },
    setDisplayMediaRequestHandler: (f) => { handlers.disp = f; },
  } };
  sec.installSessionSecurity(session);
  assert.equal(handlers.chk(), false);
  assert.equal(handlers.dev(), false);
  let media = null;
  handlers.disp({}, (v) => { media = v; });
  assert.deepEqual(media, {}, 'no screen capture source is granted');
});
