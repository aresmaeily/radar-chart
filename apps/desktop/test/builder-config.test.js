'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let yaml = null;
try { yaml = require('js-yaml'); } catch { yaml = null; }
const text = fs.readFileSync(path.join(__dirname, '..', 'electron-builder.yml'), 'utf8');

test('electron-builder config: NSIS + portable x64, unsigned, no publishing, hardened fuses', { skip: yaml ? false : 'js-yaml (electron-builder dependency) not installed; run npm ci' }, () => {
  const c = yaml.load(text);
  assert.equal(c.appId, 'com.radar.chart.desktop');
  const targets = c.win.target.map((t) => `${t.target}:${t.arch.join(',')}`);
  assert.deepEqual(targets, ['nsis:x64', 'portable:x64']);
  assert.equal(c.publish, null, 'nothing is ever published by the build');
  assert.equal(c.asar, true);
  assert.equal(c.electronFuses.runAsNode, false);
  assert.equal(c.electronFuses.enableNodeOptionsEnvironmentVariable, false);
  assert.equal(c.electronFuses.enableNodeCliInspectArguments, false);
  assert.equal(c.electronFuses.onlyLoadAppFromAsar, true);
  assert.equal(c.electronFuses.enableEmbeddedAsarIntegrityValidation, true);
  assert.equal(c.electronFuses.grantFileProtocolExtraPrivileges, false);
  assert.equal(c.nsis.oneClick, false);
  assert.equal(c.nsis.perMachine, false);
  assert.equal(c.nsis.deleteAppDataOnUninstall, false, 'user data survives upgrade/uninstall (rollback path)');
  assert.deepEqual(c.files.filter((f) => !f.startsWith('!')).sort(), ['package.json', 'src/**/*', 'web-dist/**/*']);
  assert.equal(c.extraMetadata.main, 'src/index.js');
});

test('no signing material or secrets in the build config', () => {
  assert.doesNotMatch(text, /certificateFile|certificatePassword|CSC_KEY_PASSWORD\s*:|WIN_CSC_LINK\s*:|password\s*:/i);
});

test('package.json: entry, no runtime dependencies, pinned toolchain', () => {
  const pkg = require('../package.json');
  assert.equal(pkg.main, 'src/index.js');
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [], 'the app ships no npm runtime dependencies');
  for (const [name, v] of Object.entries(pkg.devDependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, `${name} pinned exactly`);
});

test('web staging derives the page CSP connect-src from the desktop sidecar port (loopback only)', () => {
  const { webBuildEnv } = require('../scripts/stage-web');
  assert.equal(webBuildEnv({}).RADAR_CSP_CONNECT_SRC, 'http://127.0.0.1:8000');
  assert.equal(webBuildEnv({ RADAR_CHART_API_PORT: '8123' }).RADAR_CSP_CONNECT_SRC, 'http://127.0.0.1:8123');
  assert.equal(webBuildEnv({ RADAR_CSP_CONNECT_SRC: 'https://api.example' }).RADAR_CSP_CONNECT_SRC, 'https://api.example', 'an explicit value wins');
});
