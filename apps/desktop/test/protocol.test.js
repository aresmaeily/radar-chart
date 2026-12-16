'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveAppFile, createAppProtocolHandler, PRIVILEGES, isApiPath, MAX_PROXY_BODY } = require('../src/protocol');

function makeRoot() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-proto-'));
  const root = path.join(base, 'web');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><script type="module">import "./src/app.js";</script>');
  fs.writeFileSync(path.join(root, 'src', 'app.js'), 'export {}');
  fs.writeFileSync(path.join(base, 'secret.txt'), 'outside');
  try { fs.symlinkSync(path.join(base, 'secret.txt'), path.join(root, 'link.txt')); } catch { /* symlinks may be unavailable */ }
  return { base, root };
}

test('scheme privileges: standard + secure, no CORS bypass', () => {
  assert.equal(PRIVILEGES.standard, true);
  assert.equal(PRIVILEGES.secure, true);
  assert.equal(PRIVILEGES.corsEnabled, false);
  assert.equal('bypassCSP' in PRIVILEGES, false, 'the scheme never bypasses CSP');
  assert.equal('allowServiceWorkers' in PRIVILEGES, false);
});

test('resolveAppFile serves files under root only', () => {
  const { root } = makeRoot();
  assert.equal(resolveAppFile(root, 'app://radar/'), fs.realpathSync(path.join(root, 'index.html')));
  assert.equal(resolveAppFile(root, 'app://radar/src/app.js'), fs.realpathSync(path.join(root, 'src', 'app.js')));
  for (const bad of [
    'app://radar/../secret.txt',
    'app://radar/%2e%2e/secret.txt',
    'app://radar/src/%2e%2e/%2e%2e/secret.txt',
    'app://radar/..%2fsecret.txt',
    'app://radar/..%5csecret.txt',
    'app://radar/%00index.html',
    'app://radar/link.txt',
    'app://radar/src',
    'app://radar/missing.js',
    'app://other/index.html',
    'https://radar/index.html',
    'garbage',
    'app://radar/%E0%A4%A',
  ]) {
    assert.equal(resolveAppFile(root, bad), null, bad);
  }
});

test('handler answers with CSP and hardening headers; refuses non-GET', async () => {
  const { root } = makeRoot();
  const handler = createAppProtocolHandler({ webRoot: root });
  const ok = await handler({ url: 'app://radar/index.html', method: 'GET' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /text\/html/);
  const csp = ok.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  assert.match(csp, /connect-src 'self';/, 'no extra connect origin: the API is same-origin');
  assert.doesNotMatch(csp, /unsafe/);
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.match(ok.headers.get('permissions-policy'), /camera=\(\)/);
  const js = await handler({ url: 'app://radar/src/app.js', method: 'GET' });
  assert.match(js.headers.get('content-type'), /text\/javascript/);
  assert.equal((await handler({ url: 'app://radar/../secret.txt', method: 'GET' })).status, 404);
  assert.equal((await handler({ url: 'app://radar/index.html', method: 'POST' })).status, 405);
});

function fakeRequest(url, { method = 'GET', headers = {}, body = null } = {}) {
  const h = new Headers(headers);
  return { url, method, headers: h, arrayBuffer: async () => (body ? new TextEncoder().encode(body).buffer : new ArrayBuffer(0)) };
}

test('API paths are proxied same-origin to the sidecar with the main-process key', async () => {
  const { root } = makeRoot();
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true }), { status: 201, headers: { 'content-type': 'application/json', 'set-cookie': 'a=b', 'x-request-id': 'r1' } });
  };
  const handler = createAppProtocolHandler({ webRoot: root, proxy: () => ({ origin: 'http://127.0.0.1:8000', apiKey: 'K'.repeat(64) }), fetchImpl });
  const res = await handler(fakeRequest('app://radar/v1/lifecycle/x?y=1', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'page-supplied', cookie: 'c=d', origin: 'app://radar' }, body: '{"a":1}' }));
  assert.equal(res.status, 201);
  assert.equal(calls[0].url, 'http://127.0.0.1:8000/v1/lifecycle/x?y=1');
  assert.equal(calls[0].init.headers['x-api-key'], 'K'.repeat(64), 'the shell key replaces anything the page sent');
  assert.equal(calls[0].init.headers.cookie, undefined);
  assert.equal(calls[0].init.headers.origin, undefined);
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  assert.equal(Buffer.from(calls[0].init.body).toString(), '{"a":1}');
  assert.equal(res.headers.get('set-cookie'), null, 'sidecar cookies are not passed to the page');
  assert.equal(res.headers.get('x-request-id'), 'r1');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  for (const p of ['/health', '/governance', '/api/v10/chartpro/universe']) {
    await handler(fakeRequest(`app://radar${p}`));
    assert.equal(calls.at(-1).url, `http://127.0.0.1:8000${p}`);
  }
});

test('proxy: 503 without a running sidecar, 413 for oversized bodies, 502 on redirect or failure', async () => {
  const { root } = makeRoot();
  const off = createAppProtocolHandler({ webRoot: root, proxy: () => null });
  const r1 = await off(fakeRequest('app://radar/v1/candles'));
  assert.equal(r1.status, 503);
  assert.equal((await r1.json()).code, 'SIDECAR_UNAVAILABLE');
  const on = (fetchImpl) => createAppProtocolHandler({ webRoot: root, proxy: () => ({ origin: 'http://127.0.0.1:8000', apiKey: 'k' }), fetchImpl });
  const big = 'x'.repeat(MAX_PROXY_BODY + 1);
  assert.equal((await on(async () => new Response('{}'))(fakeRequest('app://radar/v1/x', { method: 'POST', body: big }))).status, 413);
  assert.equal((await on(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }))(fakeRequest('app://radar/v1/x'))).status, 502);
  assert.equal((await on(async () => { throw new Error('ECONNREFUSED'); })(fakeRequest('app://radar/v1/x'))).status, 502);
  assert.equal((await on(async () => new Response('{}'))(fakeRequest('app://radar/v1/x', { method: 'TRACE' }))).status, 405);
  // non-API paths keep GET/HEAD only
  assert.equal((await on(async () => new Response('{}'))(fakeRequest('app://radar/index.html', { method: 'POST' }))).status, 405);
});

test('isApiPath', () => {
  for (const p of ['/v1/x', '/api/v10/a', '/health', '/governance']) assert.equal(isApiPath(p), true, p);
  for (const p of ['/index.html', '/src/v1/x.js', '/healthy.js', '/v1']) assert.equal(isApiPath(p), false, p);
});
