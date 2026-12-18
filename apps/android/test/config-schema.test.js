'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { checkCapacitorConfig, checkRadarConfig, loadCapacitorConfig, loadRadarConfig, apiHosts } = require('../scripts/config');

const HERE = path.resolve(__dirname, '..');
const cap = () => JSON.parse(fs.readFileSync(path.join(HERE, 'capacitor.config.json'), 'utf8'));
const radar = () => JSON.parse(fs.readFileSync(path.join(HERE, 'radar.android.json'), 'utf8'));

test('shipped capacitor.config.json satisfies the release schema', () => {
  const c = loadCapacitorConfig();
  assert.equal(c.appId, 'com.radar.chart');
  assert.equal(c.appName, 'رادار چارت');
  assert.equal(c.server.androidScheme, 'https');
  assert.equal(c.server.cleartext, false);
  assert.equal(c.android.allowMixedContent, false);
  assert.equal(c.android.webContentsDebuggingEnabled, false);
});

test('every loosening of the capacitor config is refused', () => {
  const cases = [
    ['cleartext on', (c) => { c.server.cleartext = true; }],
    ['http scheme', (c) => { c.server.androidScheme = 'http'; }],
    ['remote server.url (live reload)', (c) => { c.server.url = 'http://192.168.1.2:5173'; }],
    ['navigation allowlist', (c) => { c.server.allowNavigation = ['*']; }],
    ['mixed content', (c) => { c.android.allowMixedContent = true; }],
    ['webview debugging', (c) => { c.android.webContentsDebuggingEnabled = true; }],
    ['wrong appId', (c) => { c.appId = 'com.getcapacitor.myapp'; }],
    ['latin app name', (c) => { c.appName = 'Radar Chart'; }],
    ['unknown plugin', (c) => { c.plugins = { Http: { enabled: true } }; }],
    ['legacy bridge', (c) => { c.android.useLegacyBridge = true; }],
    ['debug logging', (c) => { c.loggingBehavior = 'debug'; }],
    ['unknown top-level key', (c) => { c.bundledWebRuntime = true; }],
  ];
  for (const [name, mutate] of cases) {
    const c = cap();
    mutate(c);
    assert.throws(() => checkCapacitorConfig(c), /release policy/, name);
  }
});

test('shipped radar.android.json is valid and allowlists nothing by default', () => {
  const r = loadRadarConfig({ env: {} });
  assert.deepEqual(r.apiOrigins, []);
  assert.match(r.versionName, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(r.versionCode) && r.versionCode >= 1);
  assert.ok(r.minSdk >= 24);
});

test('API origin allowlist: https explicit hosts only', () => {
  const ok = ['https://api.radar.example', 'https://chart.radar-bourse.ir:8443'];
  for (const o of ok) assert.doesNotThrow(() => checkRadarConfig({ ...radar(), apiOrigins: [o] }), o);
  const bad = ['http://api.radar.example', 'https://*.radar.example', 'https://api.radar.example/v1', 'https://user:pw@api.radar.example',
    'https://localhost', 'https://api.radar.example/', 'ftp://api.radar.example', 'https://api.radar.example?x=1', 'api.radar.example', 'https://-bad.example'];
  for (const o of bad) assert.throws(() => checkRadarConfig({ ...radar(), apiOrigins: [o] }), /invalid/, o);
  assert.throws(() => checkRadarConfig({ ...radar(), apiOrigins: ['https://a.example', 'https://a.example'] }), /invalid/, 'duplicates');
  assert.throws(() => checkRadarConfig({ ...radar(), versionName: '1.0' }), /invalid/);
  assert.throws(() => checkRadarConfig({ ...radar(), versionCode: 0 }), /invalid/);
  assert.throws(() => checkRadarConfig({ ...radar(), minSdk: 21 }), /invalid/);
  assert.throws(() => checkRadarConfig({ ...radar(), extra: 1 }), /invalid/);
});

test('RADAR_ANDROID_API_ORIGINS overrides and is validated; hosts drop ports', () => {
  const r = loadRadarConfig({ env: { RADAR_ANDROID_API_ORIGINS: ' https://api.radar.example  https://b.radar.example:8443 ' } });
  assert.deepEqual(r.apiOrigins, ['https://api.radar.example', 'https://b.radar.example:8443']);
  assert.deepEqual(apiHosts(r), ['api.radar.example', 'b.radar.example']);
  assert.throws(() => loadRadarConfig({ env: { RADAR_ANDROID_API_ORIGINS: 'http://api.radar.example' } }), /invalid/);
  assert.deepEqual(loadRadarConfig({ env: { RADAR_ANDROID_API_ORIGINS: '' } }).apiOrigins, []);
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'radar-android-')), 'r.json');
  fs.writeFileSync(tmp, JSON.stringify({ ...radar(), apiOrigins: ['https://x.example'] }));
  assert.deepEqual(loadRadarConfig({ env: {}, file: tmp }).apiOrigins, ['https://x.example']);
});
