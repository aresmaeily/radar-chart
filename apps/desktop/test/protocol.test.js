'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveAppFile, createAppProtocolHandler, PRIVILEGES } = require('../src/protocol');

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
  const handler = createAppProtocolHandler({ webRoot: root, connectOrigins: ['http://127.0.0.1:8100'] });
  const ok = await handler({ url: 'app://radar/index.html', method: 'GET' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /text\/html/);
  const csp = ok.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
  assert.match(csp, /connect-src 'self' http:\/\/127\.0\.0\.1:8100/);
  assert.doesNotMatch(csp, /unsafe/);
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(ok.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.match(ok.headers.get('permissions-policy'), /camera=\(\)/);
  const js = await handler({ url: 'app://radar/src/app.js', method: 'GET' });
  assert.match(js.headers.get('content-type'), /text\/javascript/);
  assert.equal((await handler({ url: 'app://radar/../secret.txt', method: 'GET' })).status, 404);
  assert.equal((await handler({ url: 'app://radar/index.html', method: 'POST' })).status, 405);
});
