// PWA build step and service-worker policy (Agent 7). Real build into a temp
// dir; the worker's request classifier is loaded from the shipped sw.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

import { build } from '../build.mjs';

function loadWorker(source) {
  const listeners = {};
  const self = { location: { origin: 'https://radar.example', href: 'https://radar.example/app/sw.js' }, addEventListener: (t, f) => { listeners[t] = f; } };
  const module = { exports: {} };
  vm.runInNewContext(source, { self, module, URL, Set, console });
  return { api: module.exports, self, listeners };
}

test('build ships manifest, icons, register script and a versioned worker', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'radar-pwa-'));
  try {
    await build({ dist: dir, quiet: true });
    const manifest = JSON.parse(await readFile(join(dir, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.lang, 'fa');
    assert.equal(manifest.dir, 'rtl');
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './index.html');
    for (const icon of manifest.icons) {
      const png = await readFile(join(dir, icon.src));
      assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      assert.equal(`${w}x${h}`, icon.sizes, icon.src);
    }
    assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
    const html = await readFile(join(dir, 'index.html'), 'utf8');
    assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest"/);
    assert.match(html, /<script src="\.\/pwa-register\.js" defer><\/script>/);

    const sw = await readFile(join(dir, 'sw.js'), 'utf8');
    const { self } = loadWorker(sw);
    const cfg = self.RADAR_PWA;
    assert.match(cfg.version, /^[a-f0-9]{16}$/);
    for (const f of ['index.html', 'src/app.js', 'styles.css', 'vendor/lightweight-charts.standalone.production.js', 'manifest.webmanifest', 'icons/icon-192.png']) {
      assert.ok(cfg.precache.includes(f), `precache has ${f}`);
    }
    assert.equal(cfg.precache.includes('sw.js'), false);
    assert.equal(cfg.precache.includes('build-manifest.json'), false);
    const bm = JSON.parse(await readFile(join(dir, 'build-manifest.json'), 'utf8'));
    assert.ok(bm.files.some((f) => f.path === 'sw.js'), 'worker is listed (with checksum) in the build manifest');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cache version is content-addressed: same input same version, any byte change a new one', async () => {
  const a = await mkdtemp(join(tmpdir(), 'radar-pwa-a-'));
  try {
    await build({ dist: a, quiet: true });
    const v1 = loadWorker(await readFile(join(a, 'sw.js'), 'utf8')).self.RADAR_PWA.version;
    await build({ dist: a, quiet: true });
    const v2 = loadWorker(await readFile(join(a, 'sw.js'), 'utf8')).self.RADAR_PWA.version;
    assert.equal(v1, v2);
    const { applyPwa } = await import('../pwa/build-pwa.mjs');
    await writeFile(join(a, 'styles.css'), (await readFile(join(a, 'styles.css'), 'utf8')) + '\n/* change */');
    const v3 = (await applyPwa(a)).version;
    assert.notEqual(v3, v1);
  } finally {
    await rm(a, { recursive: true, force: true });
  }
});

test('worker classifier: API and data are never intercepted; shell is; foreign origins pass through', async () => {
  const require = createRequire(import.meta.url);
  const source = await readFile(require.resolve('../pwa/sw.js'), 'utf8');
  const { api } = loadWorker('self.RADAR_PWA = {version:"t",precache:["index.html","src/app.js"]};\n' + source);
  const ctx = { origin: 'https://radar.example', scope: '/app/', precache: new Set(['index.html', 'src/app.js']) };
  const req = (url, extra = {}) => ({ method: 'GET', mode: 'cors', url, ...extra });
  assert.equal(api.classify(req('https://radar.example/app/src/app.js'), ctx), 'shell');
  assert.equal(api.classify(req('https://radar.example/app/'), ctx), 'shell', 'scope root maps to index.html');
  for (const u of ['https://radar.example/v1/candles?symbol=X', 'https://radar.example/app/v1/ai/analyze', 'https://radar.example/api/v10/chartpro/X', 'https://radar.example/health', 'https://radar.example/governance', 'https://radar.example/ws/stream']) {
    assert.equal(api.classify(req(u), ctx), 'api', u);
  }
  assert.equal(api.classify(req('https://other.example/app/src/app.js'), ctx), 'passthrough');
  assert.equal(api.classify(req('https://radar.example/app/src/app.js', { method: 'POST' }), ctx), 'passthrough');
  assert.equal(api.classify(req('https://radar.example/app/unknown.json'), ctx), 'passthrough', 'no runtime caching of unknown files');
  assert.equal(api.classify(req('https://radar.example/app/some/route', { mode: 'navigate' }), ctx), 'navigate');

  const headers = (h) => ({ get: (k) => h[k.toLowerCase()] ?? null });
  assert.equal(api.isCacheableResponse({ ok: true, type: 'basic', headers: headers({}) }), true);
  assert.equal(api.isCacheableResponse({ ok: true, type: 'basic', headers: headers({ 'x-radar-data-class': 'live' }) }), false);
  assert.equal(api.isCacheableResponse({ ok: false, type: 'basic', headers: headers({}) }), false);
  assert.equal(api.isCacheableResponse({ ok: true, type: 'opaque', headers: headers({}) }), false);
});
