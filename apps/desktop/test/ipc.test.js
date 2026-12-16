'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const { CHANNELS, validate, registerIpc, isTrustedSender } = require('../src/ipc');

const trusted = { senderFrame: { url: 'app://radar/index.html', parent: null } };

function setup() {
  const handlers = {};
  const ipcMain = { handle: (n, f) => { handlers[n] = f; } };
  const seen = [];
  const impl = Object.fromEntries(Object.keys(CHANNELS).map((k) => [k, (arg) => { seen.push([k, arg]); return 'ok'; }]));
  registerIpc(ipcMain, impl);
  return { handlers, seen };
}

test('allowlist is small and explicit', () => {
  assert.deepEqual(Object.keys(CHANNELS).sort(), ['app:get-info', 'detach:close', 'detach:displays', 'detach:list', 'detach:open', 'shell:open-external', 'sidecar:get-connection', 'sidecar:get-status', 'sidecar:restart']);
});

test('preload exposes exactly the allowlisted channels and nothing else', () => {
  const exposed = {};
  const invoked = [];
  const listeners = [];
  const fake = { contextBridge: { exposeInMainWorld: (k, v) => { exposed[k] = v; } }, ipcRenderer: { invoke: (...a) => { invoked.push(a); return Promise.resolve(); }, send: () => { throw new Error('send must not be used'); }, on: (ch, fn) => listeners.push([ch, fn]), removeListener: (ch, fn) => { const i = listeners.findIndex((l) => l[0] === ch && l[1] === fn); if (i >= 0) listeners.splice(i, 1); } } };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : orig.call(this, req, ...rest); };
  try {
    const p = path.resolve(__dirname, '../src/preload.js');
    delete require.cache[p];
    const { PRELOAD_CHANNELS } = require(p);
    assert.deepEqual([...PRELOAD_CHANNELS].sort(), Object.keys(CHANNELS).sort());
  } finally {
    Module._load = orig;
  }
  const api = exposed.radarDesktop;
  assert.ok(Object.isFrozen(api));
  assert.equal('ipcRenderer' in api, false);
  assert.equal('invoke' in api, false);
  api.getInfo(); api.getSidecarStatus(); api.getSidecarConnection(); api.restartSidecar(); api.openExternal('https://x.test/');
  const used = invoked.map((a) => a[0]);
  for (const ch of used) assert.ok(ch in CHANNELS, ch);
  assert.deepEqual(invoked.at(-1), ['shell:open-external', { url: 'https://x.test/' }]);
  // D10 detached windows
  api.detachChart({ chartId: 'chart-2' });
  api.detachChart({ chartId: 'chart-3', displayId: 7 });
  api.closeDetached({ chartId: 'chart-2' });
  api.listDetached();
  api.listDisplays();
  assert.deepEqual(invoked.slice(-5), [['detach:open', { chartId: 'chart-2' }], ['detach:open', { chartId: 'chart-3', displayId: 7 }], ['detach:close', { chartId: 'chart-2' }], ['detach:list'], ['detach:displays']]);
  for (const ch of invoked.map((a) => a[0])) assert.ok(ch in CHANNELS, ch);
  // the push channel hands the page only the payload, never the IPC event
  const got = [];
  const off = api.onDetachEvent((p) => got.push(p));
  assert.deepEqual(listeners.map((l) => l[0]), ['detach:event']);
  listeners[0][1]({ sender: 'SECRET' }, { type: 'closed', chartId: 'chart-2' });
  assert.deepEqual(got, [{ type: 'closed', chartId: 'chart-2' }]);
  off();
  assert.equal(listeners.length, 0);
});

test('detach channels validate chart ids and display ids', () => {
  assert.deepEqual(validate(CHANNELS['detach:open'].arg, { chartId: 'chart-1' }), []);
  assert.deepEqual(validate(CHANNELS['detach:open'].arg, { chartId: 'chart-1', displayId: 2 }), []);
  assert.ok(validate(CHANNELS['detach:open'].arg, { chartId: '../x' }).length);
  assert.ok(validate(CHANNELS['detach:open'].arg, { chartId: 'chart-1', displayId: -1 }).length);
  assert.ok(validate(CHANNELS['detach:open'].arg, { chartId: 'chart-1', url: 'http://x' }).length);
  assert.ok(validate(CHANNELS['detach:close'].arg, {}).length);
  assert.ok(validate(CHANNELS['detach:list'].arg, { a: 1 }).length);
});

test('schema validator', () => {
  assert.deepEqual(validate({ type: 'null' }, undefined), []);
  assert.notDeepEqual(validate({ type: 'null' }, {}), []);
  const s = CHANNELS['shell:open-external'].arg;
  assert.deepEqual(validate(s, { url: 'https://github.com/x' }), []);
  for (const bad of [null, 'https://x', [], { url: 'http://x' }, { url: 'javascript:alert(1)' }, { url: 'https://a b' }, { url: 'https://u@x' }, { url: 'https://x', extra: 1 }, { url: 'https://' + 'a'.repeat(3000) }, Object.create({ url: 'https://x' })]) {
    assert.notDeepEqual(validate(s, bad), [], JSON.stringify(bad));
  }
  assert.deepEqual(validate({ type: 'integer', minimum: 1, maximum: 3 }, 2), []);
  assert.notDeepEqual(validate({ type: 'integer' }, 1.5), []);
  assert.notDeepEqual(validate({ type: 'string', enum: ['a'] }, 'b'), []);
});

test('trusted sender = top frame on app://radar', () => {
  assert.equal(isTrustedSender(trusted), true);
  assert.equal(isTrustedSender({ senderFrame: { url: 'https://evil.test/', parent: null } }), false);
  assert.equal(isTrustedSender({ senderFrame: { url: 'app://radar/x', parent: {} } }), false);
  assert.equal(isTrustedSender({}), false);
});

test('registered handlers refuse untrusted senders, bad args, extra args', async () => {
  const { handlers, seen } = setup();
  assert.equal(await handlers['app:get-info'](trusted), 'ok');
  await assert.rejects(handlers['app:get-info']({ senderFrame: { url: 'https://evil.test/' } }), /refused/);
  await assert.rejects(handlers['app:get-info'](trusted, { sneaky: 1 }), /expected no argument/);
  await assert.rejects(handlers['shell:open-external'](trusted, { url: 'file:///etc/passwd' }), /pattern/);
  await assert.rejects(handlers['shell:open-external'](trusted, { url: 'https://x.test' }, 2), /one argument/);
  assert.equal(await handlers['shell:open-external'](trusted, { url: 'https://x.test' }), 'ok');
  assert.deepEqual(seen, [['app:get-info', null], ['shell:open-external', { url: 'https://x.test' }]], 'refused calls never reach a handler');
});

test('handler set must match the allowlist exactly', () => {
  const ipcMain = { handle() {} };
  const full = Object.fromEntries(Object.keys(CHANNELS).map((k) => [k, () => {}]));
  assert.throws(() => registerIpc(ipcMain, { ...full, 'fs:read': () => {} }), /extra=\[fs:read\]/);
  const { 'sidecar:restart': _, ...partial } = full;
  assert.throws(() => registerIpc(ipcMain, partial), /missing=\[sidecar:restart\]/);
});
