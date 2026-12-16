/**
 * Wave-2 quant wiring E2E (Agent 3b): the built web app in Chromium against a REAL
 * chart_api whose /v1 publishes Agent 4's quant routes (backtest, walk-forward,
 * strategies, screener, alerts, indicators) behind Agent 8's API-key auth.
 *
 * Backend: E2E_API_REPO (a worktree path) or this worktree. The spec reads the
 * server's real route list first: when the quant routes are not published it checks
 * the panels say so honestly; when they are, it drives the whole flow. No mocks.
 */
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { startChartApi } from './wave2-api.mjs';
import { build } from '../build.mjs';

let api;
let routes = new Set();
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);
const API_PORT = Number(process.env.E2E_QUANT_API_PORT ?? 8963);

test.beforeAll(async () => {
  api = await startChartApi({ port: API_PORT, webOrigin: `http://127.0.0.1:${WEB_PORT}`, repo: process.env.E2E_API_REPO ? resolve(process.env.E2E_API_REPO) : undefined });
  process.env.RADAR_CSP_CONNECT_SRC = api.base;
  await build({ quiet: true });
  const res = await fetch(`${api.base}/openapi.json`);
  routes = new Set(Object.keys((await res.json()).paths ?? {}));
});
test.afterAll(async () => {
  await api?.stop();
});

const quant = () => routes.has('/v1/backtest') && routes.has('/v1/screener') && routes.has('/v1/alerts');

function collect(page) {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err?.message ?? err}`));
  return errors;
}

/** Only the browser's own "Failed to load resource: 4xx" lines for deliberately refused calls, by exact count. */
function expectOnly(errors, allowed = {}) {
  const counts = {};
  const unexpected = [];
  for (const e of errors) {
    const m = /^Failed to load resource: the server responded with a status of (\d{3})/.exec(e);
    if (m && allowed[m[1]] !== undefined) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
    else unexpected.push(e);
  }
  expect(unexpected, unexpected.join(' | ')).toEqual([]);
  for (const [k, n] of Object.entries(allowed)) expect(counts[k] ?? 0, `allowed ${k}`).toBe(n);
}

/** Records which requests carried X-API-Key (value never stored, only presence). */
function keyLog(page) {
  const log = [];
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin !== api.base) return;
    log.push({ method: req.method(), path: u.pathname, key: 'x-api-key' in req.headers() });
  });
  return log;
}

async function open(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_cleared')) {
      localStorage.clear();
      sessionStorage.setItem('__e2e_cleared', '1');
    }
  });
  await page.goto(`/index.html?api=${encodeURIComponent(api.base)}`);
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
}

async function chooseApiSymbol(page, symbol = 'فولاد') {
  await page.evaluate((s) => window.radarApp.chooseSymbol(s), symbol);
  await page.waitForFunction((s) => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    return st.status === 'ready' && c.symbol === s && c.bars.length > 0;
  }, symbol, { timeout: 20_000 });
}

async function openDock(page) {
  if (await page.locator('#ai-dock').isHidden()) await page.click('#ai-toggle');
}

async function setKey(page, key) {
  await openDock(page);
  await page.click('#w2-tab-settings');
  await page.fill('#api-key', key);
  await page.click('#api-key-save');
  await expect(page.locator('#api-key-state')).toHaveAttribute('data-set', 'true');
  await expect(page.locator('#api-key')).toHaveValue('');
}

test('without the quant routes the panels say so (no invented results)', async ({ page }) => {
  test.skip(quant(), 'this backend publishes the quant routes; covered by the tests below');
  const errors = collect(page);
  await open(page);
  await openDock(page);
  await page.click('#w2-tab-backtest');
  await expect(page.locator('#backtest-availability [data-surface="v1"]')).toHaveAttribute('data-available', 'false');
  await expect(page.locator('#backtest-v1')).toBeHidden();
  await page.click('#w2-tab-alerts');
  await expect(page.locator('#alert-server-section')).toBeHidden();
  expectOnly(errors);
});

test('API key: session-only, never in localStorage, sent only on guarded routes', async ({ page }) => {
  test.skip(!quant(), `backend has no quant routes (set E2E_API_REPO); routes: ${routes.size}`);
  const errors = collect(page);
  const log = keyLog(page);
  await open(page);
  await setKey(page, api.key);
  const stored = await page.evaluate(() => ({ session: sessionStorage.getItem('radar.wave2.api-key'), local: JSON.stringify({ ...localStorage }) }));
  expect(stored.session).toBe(api.key);
  expect(stored.local.includes(api.key)).toBe(false);
  // reload: key survives in this tab's session
  await page.reload();
  await page.waitForFunction(() => window.radarWave2, null, { timeout: 20_000 });
  await openDock(page);
  await page.click('#w2-tab-settings');
  await expect(page.locator('#api-key-state')).toHaveAttribute('data-set', 'true');
  await page.click('#w2-tab-backtest');
  await expect(page.locator('#backtest-v1')).toBeVisible({ timeout: 15_000 });
  await page.click('#bt-run-backtest');
  await expect(page.locator('#backtest-trust')).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER', { timeout: 30_000 });
  const guarded = log.filter((r) => r.key).map((r) => `${r.method} ${r.path}`);
  expect(guarded).toEqual(['POST /v1/backtest']);
  expect(log.filter((r) => r.method === 'GET' && r.key)).toEqual([]);
  // clear → guarded call refused with AUTH_INVALID, shown with the settings hint
  await page.click('#w2-tab-settings');
  await page.click('#api-key-clear');
  expect(await page.evaluate(() => sessionStorage.getItem('radar.wave2.api-key'))).toBeNull();
  await page.click('#w2-tab-backtest');
  await page.click('#bt-run-backtest');
  await expect(page.locator('#backtest-result .w2-refusal')).toHaveAttribute('data-code', 'AUTH_INVALID');
  await expect(page.locator('#backtest-result .w2-refusal')).toContainText('تنظیمات');
  expectOnly(errors, { 401: 1 });
});

test('backtest on the chart bars: metrics, equity curve pixels, trades; walk-forward OOS folds — all SYNTHETIC_OR_PAPER', async ({ page }) => {
  test.skip(!quant(), 'backend has no quant routes (set E2E_API_REPO)');
  const errors = collect(page);
  await open(page);
  // A local demo symbol cannot use the server series: refused in the page, no request.
  await setKey(page, api.key);
  await page.click('#w2-tab-backtest');
  await expect(page.locator('#backtest-v1')).toBeVisible({ timeout: 15_000 });
  const demo = await page.evaluate(() => { const st = window.radarApp.getState(); const c = st.charts.find((x) => x.id === st.activeChartId); return window.radarWave2.adapter.instruments.some((i) => i.id === c.symbol); });
  if (!demo) {
    await page.selectOption('#bt-data', 'server');
    await page.click('#bt-run-backtest');
    await expect(page.locator('#backtest-result .w2-refusal')).toHaveAttribute('data-code', 'NOT_AN_API_INSTRUMENT');
    await page.selectOption('#bt-data', 'chart');
  }
  await chooseApiSymbol(page);
  await expect(page.locator('#backtest-availability [data-surface="v1"]')).toHaveAttribute('data-available', 'true');
  await expect(page.locator('#bt-template option')).not.toHaveCount(0);
  await page.selectOption('#bt-template', 'ma_cross');
  await page.fill('#bt-param-fast', '5');
  await page.fill('#bt-param-slow', '20');
  await page.selectOption('#bt-costs', 'tse');
  const chartBars = await page.evaluate(() => { const st = window.radarApp.getState(); return window.radarApp.visibleBars(st.activeChartId).length; });
  const respP = page.waitForResponse((r) => r.url().endsWith('/v1/backtest') && r.request().method() === 'POST');
  await page.click('#bt-run-backtest');
  const resp = await respP;
  expect(resp.status()).toBe(200);
  const body = await resp.json();
  const sent = resp.request().postDataJSON();
  expect(sent.bars.length).toBe(chartBars);
  expect(sent.strategy).toEqual({ template: 'ma_cross', params: { ma: 'SMA', fast: 5, slow: 20 } });
  expect(body.trust).toBe('SYNTHETIC_OR_PAPER');
  await expect(page.locator('#backtest-trust')).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER');
  await expect(page.locator('#backtest-metrics')).toHaveAttribute('data-run-id', body.run_id);
  await expect(page.locator('#backtest-metrics [data-metric="sharpe"]')).toHaveText(/[۰-۹]|—/);
  await expect(page.locator('#bt-trades tbody tr')).toHaveCount(Math.min(200, body.trades.length));
  // equity curve: real pixels on the canvas, one point per equity sample
  await expect(page.locator('#bt-equity')).toHaveAttribute('data-points', String(body.equity.length));
  const ink = await page.evaluate(() => {
    const c = document.getElementById('bt-equity');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 150) n += 1;
    return n;
  });
  expect(ink).toBeGreaterThan(200);
  await expect(page.locator('#backtest-limitations li').first()).toBeVisible();
  expect(/verified|live|زنده/i.test(await page.locator('#backtest-trust').innerText())).toBe(false);

  // walk-forward on the server's seeded series (enough bars for 3 folds)
  await page.selectOption('#bt-data', 'server');
  await page.fill('#bt-grid', '{"fast":[5,10],"slow":[20,30]}');
  const wfP = page.waitForResponse((r) => r.url().endsWith('/v1/walkforward'), { timeout: 60_000 });
  await page.click('#bt-run-walkforward');
  const wfResp = await wfP;
  const wf = await wfResp.json();
  expect(wfResp.status(), JSON.stringify(wf).slice(0, 400)).toBe(200);
  expect(wf.trust).toBe('SYNTHETIC_OR_PAPER');
  await expect(page.locator('#wf-folds .wf-fold')).toHaveCount(wf.folds.length);
  expect(wf.folds.length).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#wf-summary')).toHaveAttribute('data-run-id', wf.run_id);
  await expect(page.locator('#backtest-trust')).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER');
  expectOnly(errors);
});

test('screener prefers the server DSL; a bad expression is refused, not replaced by a local run', async ({ page }) => {
  test.skip(!quant(), 'backend has no quant routes (set E2E_API_REPO)');
  const errors = collect(page);
  await open(page);
  await openDock(page);
  await page.click('#w2-tab-screener');
  const respP = page.waitForResponse((r) => r.url().endsWith('/v1/screener'), { timeout: 60_000 });
  await page.click('#screener-run');
  const res = await (await respP).json();
  await expect(page.locator('#screener-path')).toHaveAttribute('data-path', 'server');
  await expect(page.locator('#screener-rows tr')).toHaveCount(res.rows.length);
  expect(res.expression).toBe('rsi(14) < 50');
  if (res.rows.length) await expect(page.locator('#screener-rows tr').first()).toHaveAttribute('data-symbol', res.rows[0].symbol);
  // a preset from /v1/screener/fields fills the expression
  await page.locator('#screener-presets button').first().click();
  await expect(page.locator('#screener-expr')).not.toHaveValue('');
  await page.fill('#screener-expr', 'nonexistent_field > 1');
  await page.click('#screener-run');
  await expect(page.locator('#screener-status .w2-refusal')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#screener-rows tr')).toHaveCount(0);
  const status = await page.locator('#screener-status .w2-refusal').getAttribute('data-status');
  expectOnly(errors, { [status]: 1 });
});

test('server alert: created armed at the replay cutoff, fires on the next replayed bar via /v1/alerts/evaluate', async ({ page }) => {
  test.skip(!quant(), 'backend has no quant routes (set E2E_API_REPO)');
  const errors = collect(page);
  await open(page);
  await setKey(page, api.key);
  const plan = await page.evaluate(() => {
    const st = window.radarApp.getState();
    const c = st.charts.find((x) => x.id === st.activeChartId);
    for (let k = 200; k < c.bars.length; k += 1) {
      if (c.bars[k].close > c.bars[k - 1].close + 1) return { chartId: c.id, k, level: (c.bars[k - 1].close + c.bars[k].close) / 2, armed: c.bars[k - 1].time, barTime: c.bars[k].time, symbol: c.symbol };
    }
    return null;
  });
  expect(plan).not.toBeNull();
  await page.evaluate(({ chartId, k }) => window.radarApp.startReplay(chartId, k - 1), plan);
  await page.click('#w2-tab-alerts');
  await expect(page.locator('#alert-server-section')).toBeVisible({ timeout: 15_000 });
  await page.selectOption('#alert-kind', 'price');
  await page.selectOption('#alert-condition', 'cross-up');
  await page.fill('#alert-value', String(plan.level));
  await page.check('#alert-server');
  const createdP = page.waitForResponse((r) => r.url().endsWith('/v1/alerts') && r.request().method() === 'POST');
  await page.click('#alert-create');
  const created = await (await createdP).json();
  expect(created.armed_at).toBe(plan.armed);
  expect(created.channels).toEqual(['in_app']);
  await expect(page.locator('#alert-server-list li')).toHaveCount(1);
  // evaluate at the cutoff: nothing beyond the armed bar yet
  await page.click('#alert-server-evaluate');
  await expect(page.locator('#alert-server-status')).toContainText('۰ رویداد');
  // one replay step → the crossing bar is shown → server evaluation fires exactly once on it
  await page.click('#replay-forward');
  const evP = page.waitForResponse((r) => r.url().endsWith('/v1/alerts/evaluate'));
  await page.click('#alert-server-evaluate');
  const ev = await (await evP).json();
  expect(ev.events.length).toBe(1);
  expect(ev.events[0].bar_time).toBe(plan.barTime);
  expect(ev.events[0].trust).toBe('SYNTHETIC_OR_PAPER');
  expect(ev.events[0].delivery).toEqual([{ channel: 'in_app', state: 'delivered' }]);
  await expect(page.locator('#alert-server-inbox li')).toHaveCount(1);
  await expect(page.locator('#alert-server-inbox li').first()).toHaveAttribute('data-trust', 'SYNTHETIC_OR_PAPER');
  await expect(page.locator('#alert-server-list li').first()).toHaveAttribute('data-status', 'fired');
  // the local in-browser alert fired on the same bar too
  await expect(page.locator('#alert-log li')).toHaveCount(1);
  expectOnly(errors);
});
