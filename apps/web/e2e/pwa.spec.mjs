// PWA installability and offline shell in real Chromium (Agent 7).
import { test, expect } from '@playwright/test';
import { openApp, waitReady, slotPixelStats } from './helpers.mjs';

async function swReady(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    // `ready` resolves while the worker may still be activating (it is still
    // filling nothing then, but caches.keys() must be read after activate).
    if (reg.active.state !== 'activated') {
      await new Promise((resolve) => reg.active.addEventListener('statechange', function h() {
        if (reg.active.state === 'activated') { reg.active.removeEventListener('statechange', h); resolve(); }
      }));
    }
    return { scope: reg.scope, state: reg.active && reg.active.state, script: reg.active && reg.active.scriptURL };
  });
}

test('manifest is valid, icons load, and Chromium reports no installability errors', async ({ page, request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  const manifest = JSON.parse(await res.text());
  expect(manifest.name).toContain('رادار چارت');
  expect(manifest.dir).toBe('rtl');
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) {
    const r = await request.get(new URL(icon.src, 'http://x/').pathname);
    expect(r.status(), icon.src).toBe(200);
    const buf = await r.body();
    expect(`${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`).toBe(icon.sizes);
  }
  await openApp(page);
  const linked = await page.evaluate(() => document.querySelector('link[rel="manifest"]').href);
  expect(linked).toMatch(/\/manifest\.webmanifest$/);
  await swReady(page);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors).toEqual([]);
  const appManifest = await cdp.send('Page.getAppManifest');
  expect(appManifest.errors ?? []).toEqual([]);
});

test('service worker registers, precaches the versioned shell, and the app opens offline', async ({ page, context }) => {
  const { errors } = await openApp(page);
  const sw = await swReady(page);
  expect(sw.state).toBe('activated');
  expect(sw.script).toMatch(/\/sw\.js$/);
  const pwa = await page.evaluate(() => window.__radarPwa);
  expect(pwa.registered).toBe(true);

  const caches = await page.evaluate(async () => {
    const keys = await caches.keys();
    const entries = {};
    for (const k of keys) entries[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname);
    return entries;
  });
  const names = Object.keys(caches);
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/^radar-chart-shell-[a-f0-9]{16}$/);
  const cached = caches[names[0]];
  for (const p of ['/index.html', '/src/app.js', '/styles.css', '/vendor/lightweight-charts.standalone.production.js']) expect(cached).toContain(p);

  // reload so the page is controlled, then go offline and reload again
  await page.reload();
  await waitReady(page);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await waitReady(page);
  const stats = await slotPixelStats(page);
  expect(stats.canvases).toBeGreaterThan(0);
  expect(stats.nonBackground).toBeGreaterThan(500);
  await expect(page.locator('#trust-badge')).toContainText('ساختگی');
  await context.setOffline(false);
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([]);
});

test('API and data responses are never cached, and fail offline instead of replaying', async ({ page, context }) => {
  await openApp(page);
  await swReady(page);
  await page.reload();
  await waitReady(page);
  const online = await page.evaluate(async () => {
    const out = {};
    for (const p of ['/v1/candles?symbol=TEST', '/api/v10/chartpro/universe', '/health']) out[p] = (await fetch(p)).status;
    return out;
  });
  expect(Object.keys(online)).toHaveLength(3); // static server answers 404; what matters is the cache below
  const cachedPaths = await page.evaluate(async () => {
    const all = [];
    for (const k of await caches.keys()) all.push(...(await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname));
    return all;
  });
  expect(cachedPaths.filter((p) => /^\/(v1|api|health|governance|ws)/.test(p))).toEqual([]);
  await context.setOffline(true);
  const offline = await page.evaluate(async () => {
    try {
      const r = await fetch('/v1/candles?symbol=TEST');
      return `served:${r.status}`;
    } catch (e) {
      return 'network-error';
    }
  });
  expect(offline).toBe('network-error');
  await context.setOffline(false);
});
