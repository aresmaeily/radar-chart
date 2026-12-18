'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { buildCsp, inlineScriptHashes, libraryStyleHashes, normaliseOrigin } = require('../src/csp');

const parse = (csp) => Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

test('policy is strict: no unsafe-inline, no unsafe-eval, nothing remote by default', () => {
  const csp = buildCsp({ scriptHashes: ["'sha256-abc='"] });
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*|https:/);
  const d = parse(csp);
  assert.deepEqual(d['default-src'], ["'none'"]);
  assert.deepEqual(d['script-src'], ["'self'", "'sha256-abc='"]);
  assert.deepEqual(d['connect-src'], ["'self'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['base-uri'], ["'none'"]);
  assert.deepEqual(d['frame-ancestors'], ["'none'"]);
  assert.deepEqual(d['form-action'], ["'none'"]);
});

test('inline script hashes match the exact script text', () => {
  const body = "\n  import { mountApp } from './src/app.js';\n";
  const html = `<script src="./vendor/x.js"></script><script type="module">${body}</script><script> </script>`;
  const expected = `'sha256-${crypto.createHash('sha256').update(body).digest('base64')}'`;
  assert.deepEqual(inlineScriptHashes(html), [expected], 'external and empty scripts are not hashed');
});

test('library style hash is derived from the shipped library text', () => {
  const lib = 'x;this.Xd=document.createElement("style"),this.Xd.innerText="a#tv-attr-logo{--fill:#131722}";y';
  const text = 'a#tv-attr-logo{--fill:#131722}';
  assert.deepEqual(libraryStyleHashes(lib), [`'sha256-${crypto.createHash('sha256').update(text).digest('base64')}'`]);
  assert.deepEqual(libraryStyleHashes('no styles here'), []);
});

test('connect origins: https or loopback http only, never credentials', () => {
  assert.equal(normaliseOrigin('https://api.radar.example/v1/x'), 'https://api.radar.example');
  assert.equal(normaliseOrigin('http://127.0.0.1:8100', { allowHttp: true }), 'http://127.0.0.1:8100');
  assert.throws(() => normaliseOrigin('http://127.0.0.1:8100'));
  assert.throws(() => normaliseOrigin('http://evil.example', { allowHttp: true }));
  assert.throws(() => normaliseOrigin('https://u:p@api.example'));
  assert.throws(() => normaliseOrigin('ws://127.0.0.1:1', { allowHttp: true }));
  const d = parse(buildCsp({ connectOrigins: ['http://127.0.0.1:8100'], allowLoopbackHttp: true }));
  assert.deepEqual(d['connect-src'], ["'self'", 'http://127.0.0.1:8100']);
});
