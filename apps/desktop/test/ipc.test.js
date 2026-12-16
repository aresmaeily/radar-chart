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
  assert.deepEqual(Object.keys(CHANNELS).sort(), ['app:get-info', 'shell:open-external', 'sidecar:get-connection', 'sidecar:get-status', 'sidecar:restart']);
});

test('preload exposes exactly the allowlisted channels and nothing else', () => {
  const exposed = {};
  const invoked = [];
  const fake = { contextBridge: { exposeInMainWorld: (k, v) => { exposed[k] = v; } }, ipcRenderer: { invoke: (...a) => { invoked.push(a); return Promise.resolve(); }, send: () => { throw new Error('send must not be used'); } } };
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
