'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stage } = require('../scripts/stage-web');

const WWW = path.join(__dirname, '..', 'www');
const connectSrc = () => {
  const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8');
  const meta = html.match(/<meta[^>]+http-equiv="Content-Security-Policy"[^>]*>/i);
  assert.ok(meta, 'web build writes a CSP meta tag');
  return meta[0].match(/connect-src ([^;"]*)/)[1].trim();
};

test('staged www: real web build, SHA-verified, page CSP connect-src is exactly self + allowlist', { timeout: 120000 }, () => {
  const silent = { ...process.env };
  delete silent.RADAR_ANDROID_API_ORIGINS;
  const m = stage({ env: silent });
  assert.ok(m.files.length > 10);
  assert.ok(fs.existsSync(path.join(WWW, 'index.html')));
  assert.equal(connectSrc(), "'self'", 'no allowlisted origin → no remote connect');
  stage({ env: { ...silent, RADAR_ANDROID_API_ORIGINS: 'https://api.radar.example' } });
  assert.equal(connectSrc(), "'self' https://api.radar.example");
  assert.throws(() => stage({ env: { ...silent, RADAR_ANDROID_API_ORIGINS: 'http://api.radar.example' } }), /invalid/);
  stage({ env: silent }); // leave the default build staged
});
