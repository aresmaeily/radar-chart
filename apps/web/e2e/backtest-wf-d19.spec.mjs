/**
 * D19 end to end: the built web app in Chromium runs a walk-forward against the REAL
 * chart_api and shows WFE (per fold + aggregate), the OOS-once counter, per-fold timing,
 * the PROVISIONAL TSE cost assumptions and the robustness report (perturbation grid +
 * Monte Carlo). A second identical run reproduces the result digest. No mocks.
 */
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { startChartApi, rebuildServedDist } from './wave2-api.mjs';

let api;
let routes = new Set();
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);
const API_PORT = Number(process.env.E2E_D19_API_PORT ?? 8969);

test.beforeAll(async () => {
  api = await startChartApi({ port: API_PORT, webOrigin: `http://127.0.0.1:${WEB_PORT}`, repo: process.env.E2E_API_REPO ? resolve(process.env.E2E_API_REPO) : undefined });
  process.env.RADAR_CSP_CONNECT_SRC = api.base;
  await rebuildServedDist();
  routes = new Set(Object.keys((await (await fetch(`${api.base}/openapi.json`)).json()).paths ?? {}));
});
test.afterAll(async () => { await api?.stop(); });

test('walk-forward panel: WFE, OOS-once, timing, PROVISIONAL costs, robustness; rerun reproduces the digest', async ({ page }) => {
  test.skip(!routes.has('/v1/walkforward'), 'backend has no walk-forward route');
  test.setTimeout(180_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e?.message ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { if (!sessionStorage.getItem('__c')) { localStorage.clear(); sessionStorage.setItem('__c', '1'); } });
  await page.goto(`/index.html?api=${encodeURIComponent(api.base)}`);
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
  if (await page.locator('#ai-dock').isHidden()) await page.click('#ai-toggle');
  await page.click('#w2-tab-settings');
  await page.fill('#api-key', api.key);
  await page.click('#api-key-save');
  await expect(page.locator('#api-key-state')).toHaveAttribute('data-set', 'true');
  await page.evaluate(() => window.radarApp.chooseSymbol('فولاد'));
  await page.waitForFunction(() => { const st = window.radarApp.getState(); const c = st.charts.find((x) => x.id === st.activeChartId); return st.status === 'ready' && c.symbol === 'فولاد' && c.bars.length > 0; }, null, { timeout: 20_000 });
  await page.click('#w2-tab-backtest');
  await expect(page.locator('#backtest-v1')).toBeVisible({ timeout: 15_000 });
  await page.selectOption('#bt-template', 'ma_cross');
  await page.selectOption('#bt-costs', 'tse');
  await page.selectOption('#bt-data', 'server');
  await page.fill('#bt-grid', '{"fast":[5,10],"slow":[20,30]}');

  const runOnce = async () => {
    const p = page.waitForResponse((r) => r.url().endsWith('/v1/walkforward'), { timeout: 150_000 });
    await page.click('#bt-run-walkforward');
    const resp = await p;
    const wf = await resp.json();
    expect(resp.status(), JSON.stringify(wf).slice(0, 300)).toBe(200);
    return wf;
  };
  const wf = await runOnce();
  expect(wf.trust).toBe('SYNTHETIC_OR_PAPER');
  expect(wf.folds.every((f) => f.oos_eval_count === 1)).toBe(true);
  expect(wf.assumptions.fee_status).toBe('PROVISIONAL');
  expect(wf.robustness.grid.length).toBeGreaterThan(0);
  await expect(page.locator('#wf-folds .wf-fold')).toHaveCount(wf.folds.length);
  await expect(page.locator('#wf-folds [data-metric="oos_eval_count"]')).toHaveText(Array(wf.folds.length).fill('۱'));
  for (const [i, f] of wf.folds.entries()) {
    const cell = page.locator('#wf-folds [data-metric="wfe"]').nth(i);
    if (f.wfe === null) await expect(cell).toContainText('تعریف‌نشده');
    else await expect(cell).not.toContainText('تعریف‌نشده');
  }
  await expect(page.locator('#wf-summary [data-metric="wfe"]')).toBeVisible();
  await expect(page.locator('#wf-assumptions [data-fee="PROVISIONAL"]')).toBeVisible();
  await expect(page.locator('#wf-robustness .wf-robust-row')).toHaveCount(wf.robustness.grid.length);
  await expect(page.locator('#wf-mc')).toBeVisible();
  await expect(page.locator('#wf-digest')).toHaveText(wf.result_digest.slice(0, 16));
  const again = await runOnce();
  expect(again.result_digest).toBe(wf.result_digest);
  await expect(page.locator('#wf-digest')).toHaveText(wf.result_digest.slice(0, 16));
  await page.locator('#wf-robustness').screenshot({ path: 'test-results/d19-wf-robustness.png' });
  expect(errors.filter((x) => !/Failed to load resource/.test(x))).toEqual([]);
});
