'use strict';
/**
 * Real Electron run (not a mock): launches the packaged main process against
 * the staged web build, with the OS sandbox ON, and reads the self-check the
 * renderer reports. Needs the electron binary for this host and a display
 * (DISPLAY or xvfb-run). Skips with the exact reason otherwise — it is never
 * reported as passed when it did not run.
 *
 * This proves the shell on Linux; it is NOT Windows evidence.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const HERE = path.resolve(__dirname, '..');
let electronBin = null;
try { electronBin = require('electron'); } catch { electronBin = null; }
const hasXvfb = spawnSync('sh', ['-c', 'command -v xvfb-run'], { encoding: 'utf8' }).status === 0;
const canRun = electronBin && fs.existsSync(electronBin) && (process.env.DISPLAY || hasXvfb);
const skip = canRun ? false : `electron binary or display unavailable (electron=${electronBin}, DISPLAY=${process.env.DISPLAY ?? ''}, xvfb-run=${hasXvfb})`;

function runSmoke(extraEnv = {}) {
  const env = { ...process.env, RADAR_DESKTOP_SMOKE: '1', ELECTRON_ENABLE_LOGGING: '', ...extraEnv };
  require('../scripts/stage-web').stage({ build: true, env });
  const cmd = process.env.DISPLAY ? electronBin : 'xvfb-run';
  const args = process.env.DISPLAY ? [HERE] : ['-a', electronBin, HERE];
  const r = spawnSync(cmd, args, { env, encoding: 'utf8', timeout: 120000 });
  const line = (r.stdout + r.stderr).split('\n').find((l) => l.startsWith('RADAR_SMOKE '));
  assert.ok(line, `no smoke line; exit=${r.status}\n${(r.stderr || '').slice(-2000)}`);
  return { result: JSON.parse(line.slice('RADAR_SMOKE '.length)), output: r.stdout + r.stderr };
}

test('Electron renders the chart app under the secure shell', { skip, timeout: 150000 }, () => {
  const { result } = runSmoke();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.status, 'ready');
  assert.equal(result.origin, 'app://radar');
  assert.equal(result.dir, 'rtl');
  assert.equal(result.lang, 'fa');
  assert.equal(result.hasRequire, false, 'no Node in the page');
  assert.equal(result.hasProcess, false, 'no process in the page');
  assert.deepEqual(result.desktopApi, ['closeDetached', 'detachChart', 'getInfo', 'getSidecarConnection', 'getSidecarStatus', 'listDetached', 'listDisplays', 'onDetachEvent', 'openExternal', 'platform', 'restartSidecar']);
  assert.equal(result.desktopApiFrozen, true);
  assert.ok(result.canvases > 0, 'chart canvases exist');
  assert.ok(result.paintedSamples > 1000, `canvas has painted pixels (${result.paintedSamples})`);
  assert.equal(result.evalBlocked, true, 'CSP blocks eval');
  assert.equal(result.inlineBlocked, true, 'CSP blocks injected inline script');
  assert.equal(result.urlAfterNavigationAttempt, 'app://radar/index.html', 'navigation away was refused');
  assert.equal(result.windowCount, 1, 'window.open was refused');
  assert.equal(result.info.autoUpdate.enabled, false);
  assert.equal(result.sidecar.state, 'disabled');
  assert.equal(result.apiWithoutSidecar, 503, 'API paths answer 503 SIDECAR_UNAVAILABLE when no sidecar runs');
  assert.match(result.trustBadge, /ساختگی/);
  if (result.pwa) assert.equal(result.pwa.registered, false, 'no service worker inside the desktop shell');
  assert.equal(result.swController, false);
  const unexpected = result.consoleErrors.filter((m) => !/Executing inline script violates/.test(m));
  assert.deepEqual(unexpected, [], 'only the deliberately injected inline script is reported');
});

const venv = path.resolve(HERE, '..', '..', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
test('Electron with the chart_api sidecar: renderer reaches /health and an authenticated POST same-origin through the proxy; key never exposed; sidecar stops on quit', { skip: skip || (fs.existsSync(venv) ? false : `no venv python at ${venv}`), timeout: 150000 }, () => {
  const port = String(18000 + (process.pid % 1000));
  const { result, output } = runSmoke({ RADAR_DESKTOP_SIDECAR: '1', RADAR_CHART_API_PORT: port });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.sidecarHealth.status, 200, JSON.stringify(result.sidecarHealth));
  assert.equal(result.sidecarHealth.product, 'radar-chart');
  assert.equal(result.sidecarHealth.dataClass, 'SYNTHETIC_OR_PAPER');
  assert.ok(Object.values(result.sidecarHealth.gates).every((v) => v === false));
  assert.deepEqual(result.sidecarHealth.connectionKeys, ['baseUrl', 'proxied'], 'no apiKey in the renderer');
  assert.deepEqual(result.sidecarHealth.authWrite, { status: 201, principalDesktopLocal: true }, 'keyless renderer POST is authenticated by the main-process proxy as desktop-local');
  assert.match(output, /sidecar stopped intentional-stop/);
  const probe = spawnSync(process.execPath, ['-e', `require('http').get('http://127.0.0.1:${port}/health',()=>process.exit(1)).on('error',()=>process.exit(0))`]);
  assert.equal(probe.status, 0, 'sidecar port closed after the app quit');
});
