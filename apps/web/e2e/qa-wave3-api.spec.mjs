/**
 * Wave-3 QA regressions in API mode (Agent 3b): DEF-W3-007 (16-chart layout: one
 * /v1/bars fetch per instrument+timeframe, visible loading cue per slot) and
 * DEF-W3-005 (watchlist refuses unknown symbols, never prices one) — real
 * Chromium against the REAL chart_api (no mocks).
 */
import { test, expect } from '@playwright/test';
import { startChartApi, rebuildServedDist } from './wave2-api.mjs';

let api;
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);
const API_PORT = Number(process.env.E2E_W3_API_PORT ?? 8966);

test.beforeAll(async () => {
  api = await startChartApi({ port: API_PORT, webOrigin: `http://127.0.0.1:${WEB_PORT}` });
  process.env.RADAR_CSP_CONNECT_SRC = api.base;
  await rebuildServedDist();
});
test.afterAll(async () => { await api?.stop(); });

async function open(page, onRequest = null) {
  const errors = [];
  if (onRequest) page.on('request', onRequest);
  page.on('pageerror', (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_cleared')) { localStorage.clear(); sessionStorage.setItem('__e2e_cleared', '1'); }
  });
  await page.goto(`/index.html?api=${encodeURIComponent(api.base)}`);
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
  return errors;
}

test('DEF-W3-007: 16-chart layout fetches each instrument+timeframe once and shows a loading cue', async ({ page }) => {
  // count every /v1/bars from boot: the side watchlist loads while the layout switches
  const bars = [];
  const errors = await open(page, (r) => { if (r.url().includes('/v1/bars')) { const u = new URL(r.url()); bars.push(`${u.searchParams.get('instrument')}|${u.searchParams.get('timeframe')}`); } });
  await page.locator('#layout-button').click();
  const t0 = Date.now();
  await page.locator('#layout-16').click();
  await page.keyboard.press('Escape');
  // a slot without data says it is loading (text + aria-busy), never a blank box
  const loadingSeen = await page.waitForFunction(() => {
    const slots = [...document.querySelectorAll('.chart-slot')];
    return slots.length === 16 && slots.some((s) => s.getAttribute('aria-busy') === 'true' && /در حال بارگذاری/.test(s.querySelector('.slot-loading')?.textContent ?? ''));
  }, null, { timeout: 5000, polling: 10 }).then(() => true, () => false);
  await page.waitForFunction(() => {
    const app = window.radarApp;
    const charts = app.getState().charts;
    return charts.length === 16 && charts.every((c) => c.bars.length > 0 && app.getView(c.id)?.renderedBars.length > 0);
  }, null, { timeout: 30_000 });
  const allPaintedMs = Date.now() - t0;
  await page.waitForTimeout(1500);
  const counts = {};
  for (const k of bars) counts[k] = (counts[k] ?? 0) + 1;
  const dupes = Object.entries(counts).filter(([, n]) => n > 1);
  console.log(`[DEF-W3-007] /v1/bars boot+layout-16: ${bars.length} requests, ${Object.keys(counts).length} distinct, dupes=${JSON.stringify(dupes)}, all painted in ${allPaintedMs} ms, loading cue seen=${loadingSeen}`);
  expect(dupes).toEqual([]);
  expect(loadingSeen).toBe(true);
  // once painted, no slot is still busy
  const busy = await page.evaluate(() => [...document.querySelectorAll('.chart-slot[aria-busy="true"]')].length);
  expect(busy).toBe(0);
  expect(errors).toEqual([]);
});
