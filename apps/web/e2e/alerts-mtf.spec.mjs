/**
 * D15 governed MTF alerts, end to end: the built web app in Chromium against the
 * REAL chart_api (/v1/alerts with author auth). The MTF condition rows build a
 * rule ([1W] close > 0 AND [chart TF] close cross_up L), the server evaluates it
 * with chart-core's closed-bucket alignment, the event carries provenance + paper
 * trust, the browser's local copy fires on the same bar, and the lifecycle ends
 * acknowledged with the audit chain intact. No mocks.
 */
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { startChartApi, rebuildServedDist } from './wave2-api.mjs';

let api;
let routes = new Set();
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);
const API_PORT = Number(process.env.E2E_MTF_API_PORT ?? 8967);

test.beforeAll(async () => {
  api = await startChartApi({ port: API_PORT, webOrigin: `http://127.0.0.1:${WEB_PORT}`, repo: process.env.E2E_API_REPO ? resolve(process.env.E2E_API_REPO) : undefined });
  process.env.RADAR_CSP_CONNECT_SRC = api.base;
  await rebuildServedDist();
  routes = new Set(Object.keys((await (await fetch(`${api.base}/openapi.json`)).json()).paths ?? {}));
});
test.afterAll(async () => { await api?.stop(); });

test('MTF condition rows → server rule → closed-bucket event with provenance → acknowledged + audit', async ({ page }) => {
  test.skip(!routes.has('/v1/alerts/{alert_id}/acknowledge'), 'backend has no D15 lifecycle routes');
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

  const plan = await page.evaluate(() => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    for (let k = 200; k < c.bars.length; k += 1) {
      if (c.bars[k].close > c.bars[k - 1].close + 1) return { chartId: c.id, k, tf: c.timeframe, level: (c.bars[k - 1].close + c.bars[k].close) / 2, armed: c.bars[k - 1].time, barTime: c.bars[k].time };
    }
    return null;
  });
  expect(plan).not.toBeNull();
  expect(plan.tf).toBe('1D');
  await page.evaluate(({ chartId, k }) => window.radarApp.startReplay(chartId, k - 1), plan);
  await page.click('#w2-tab-alerts');
  await expect(page.locator('#alert-server-section')).toBeVisible({ timeout: 15_000 });

  // row 1 (default row): [1W] close > 0 ; row 2: [chart TF] close cross_up L
  const rows = page.locator('#alert-mtf-rows li');
  await expect(rows).toHaveCount(1);
  await rows.nth(0).locator('.mtf-tf').selectOption('1W');
  await rows.nth(0).locator('.mtf-right').selectOption('level');
  await rows.nth(0).locator('.mtf-right-level').fill('0');
  await page.click('#alert-mtf-add');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).locator('.mtf-tf').selectOption('base');
  await rows.nth(1).locator('.mtf-op').selectOption('cross_up');
  await rows.nth(1).locator('.mtf-right').selectOption('level');
  await rows.nth(1).locator('.mtf-right-level').fill(String(plan.level));
  // a finer-than-chart row is refused in the browser before anything is sent
  await page.click('#alert-mtf-add');
  await rows.nth(2).locator('.mtf-tf').selectOption('1h');
  await rows.nth(2).locator('.mtf-right-level').fill('1');
  await page.click('#alert-mtf-create');
  await expect(page.locator('#alert-mtf-error')).toContainText('درشت‌تر');
  await rows.nth(2).locator('.mtf-remove').click();
  await expect(rows).toHaveCount(2);

  await page.check('#alert-server');
  const createdP = page.waitForResponse((r) => r.url().endsWith('/v1/alerts') && r.request().method() === 'POST');
  await page.click('#alert-mtf-create');
  const created = await (await createdP).json();
  expect(created.kind).toBe('mtf');
  expect(created.lifecycle).toBe('armed');
  expect(created.armed_at).toBe(plan.armed);
  expect(created.params.legs.map((l) => l.timeframe)).toEqual(['1W', '1D']);
  await expect(page.locator('#alert-server-list li').first()).toHaveAttribute('data-lifecycle', 'armed');

  await page.click('#replay-forward');
  const evP = page.waitForResponse((r) => r.url().endsWith('/v1/alerts/evaluate'));
  await page.click('#alert-server-evaluate');
  const ev = await (await evP).json();
  expect(ev.events.length).toBe(1);
  const e = ev.events[0];
  expect(e.event).toBe('mtf_condition_met');
  expect(e.bar_time).toBe(plan.barTime);
  expect(e.trust).toBe('SYNTHETIC_OR_PAPER');
  expect(e.verified).toBe(false);
  expect(e.provenance.data_source).toContain('caller_bars');
  const weekly = e.evidence.legs[0];
  expect(weekly.timeframe).toBe('1W');
  expect(weekly.higherEnd).toBeLessThanOrEqual(weekly.availableAt);
  // the browser's local copy (same chart-core code) fired on the same bar
  await expect(page.locator('#alert-log li')).toHaveCount(1);
  await expect(page.locator('#alert-server-list li').first()).toHaveAttribute('data-lifecycle', 'triggered');

  await page.click('.alert-server-ack');
  await expect(page.locator('#alert-server-list li').first()).toHaveAttribute('data-lifecycle', 'acknowledged');
  const audit = await (await fetch(`${api.base}/v1/alerts/audit?alert_id=${created.id}`)).json();
  expect(audit.chain.ok).toBe(true);
  expect(audit.records.map((r) => r.action)).toEqual(['created', 'armed', 'triggered', 'acknowledged']);
  expect(errors.filter((x) => !/Failed to load resource/.test(x))).toEqual([]);
});
