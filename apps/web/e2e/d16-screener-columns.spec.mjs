/**
 * D16 screener custom columns — the built web app in Chromium, driven through the real
 * UI (form fields, buttons, selects, file input) against a REAL chart_api
 * (services.chart_api, Node engine worker). No mocks, no route interception.
 *
 * Covers: catalog parity client↔server, client-side refusal (no request sent),
 * server-side refusal envelope, typed fixed-decimal cells, explicit null + reason for
 * insufficient bars, filter referencing a column, sort by column (ties by symbol, nulls
 * last), refused/cascaded removal, persistence across reload (local key + workspace
 * key) and restoration through the workspace import file input.
 */
import { test, expect } from '@playwright/test';
import { startChartApi, rebuildServedDist } from './wave2-api.mjs';
import { COLUMN_CATALOG, SCREENER_CONFIG_KEY, displayFa } from '../src/screener-columns.js';

let api;
const WEB_PORT = Number(process.env.E2E_PORT ?? 4733);
const API_PORT = Number(process.env.E2E_D16_API_PORT ?? 8971);

test.beforeAll(async () => {
  api = await startChartApi({ port: API_PORT, webOrigin: `http://127.0.0.1:${WEB_PORT}` });
  process.env.RADAR_CSP_CONNECT_SRC = api.base;
  await rebuildServedDist();
  await fetch(`${api.base}/openapi.json`); // warm the schema so the page's first route probe is not the slow one
});
test.afterAll(async () => {
  await api?.stop();
});
// Each server screen evaluates every column over the whole synthetic universe in the Node
// worker; on the shared 2-CPU host that can take tens of seconds under load.
test.beforeEach(() => test.setTimeout(240_000));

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

async function open(page) {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('__e2e_cleared')) {
      localStorage.clear();
      sessionStorage.setItem('__e2e_cleared', '1');
    }
  });
  await page.goto(`/index.html?api=${encodeURIComponent(api.base)}`);
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
  if (await page.locator('#ai-dock').isHidden()) await page.click('#ai-toggle');
  await showScreener(page);
}

/** Opening the tab probes the server's routes; a probe that timed out on a loaded host is retried on the next show. */
async function showScreener(page) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.click('#w2-tab-screener');
    try {
      await expect(page.locator('#screener-expr')).toBeVisible({ timeout: 20_000 });
      return;
    } catch {
      await page.click('#w2-tab-settings');
    }
  }
  await expect(page.locator('#screener-expr')).toBeVisible();
}

async function addColumn(page, { name, label = '', expr, type = 'number', decimals = 2 }) {
  await page.fill('#screener-col-name', name);
  await page.fill('#screener-col-label', label);
  await page.fill('#screener-col-expr', expr);
  await page.selectOption('#screener-col-type', type);
  await page.fill('#screener-col-decimals', String(decimals));
  await page.click('#screener-col-add');
}

function screenerRequests(page) {
  const log = [];
  page.on('request', (req) => { if (new URL(req.url()).pathname === '/v1/screener' && req.method() === 'POST') log.push(req.postDataJSON()); });
  return log;
}

test('catalog published by the server equals the client validator catalog', async ({ page }) => {
  const errors = collect(page);
  await open(page);
  const served = await page.evaluate(async (base) => (await (await fetch(`${base}/v1/screener/fields`)).json()).columns, api.base);
  expect(served).toEqual(JSON.parse(JSON.stringify(COLUMN_CATALOG)));
  expectOnly(errors);
});

test('invalid columns are refused in the browser with Persian messages; nothing is sent', async ({ page }) => {
  const errors = collect(page);
  const sent = screenerRequests(page);
  await open(page);
  const err = page.locator('#screener-col-error');
  const cases = [
    [{ name: 'x1', expr: 'macd(3)' }, 'UNKNOWN_FUNCTION', /تابع ناشناخته «macd»/],
    [{ name: 'x1', expr: 'rsi(14, 2)' }, 'ARITY', /دقیقاً یک آرگومان/],
    [{ name: 'x1', expr: 'sma(301)' }, 'PARAM_RANGE', /خارج از محدوده مجاز 1 تا 300/],
    [{ name: 'close', expr: 'sma(5)' }, 'NAME_COLLISION', /تداخل/],
    [{ name: 'x1', expr: 'symbol', type: 'percent' }, 'TYPE_MISMATCH', /سازگار نیست/],
    [{ name: 'x1', expr: `${'close+'.repeat(30)}1` }, 'EXPR_TOO_LONG', /حداکثر 160 نویسه/],
    [{ name: 'x1', expr: 'close', decimals: 9 }, 'DECIMALS_RANGE', /اعشار/],
  ];
  for (const [col, rule, msg] of cases) {
    await addColumn(page, col);
    await expect(err).toHaveAttribute('data-rule', rule);
    await expect(err).toHaveText(msg);
  }
  await expect(page.locator('#screener-columns li')).toHaveCount(0);
  for (let i = 0; i < COLUMN_CATALOG.max_columns; i += 1) await addColumn(page, { name: `c${i}x`, expr: 'close' });
  await expect(page.locator('#screener-columns li')).toHaveCount(COLUMN_CATALOG.max_columns);
  await addColumn(page, { name: 'one_more', expr: 'close' });
  await expect(err).toHaveAttribute('data-rule', 'TOO_MANY_COLUMNS');
  await addColumn(page, { name: 'c0x', expr: 'close' });
  await expect(err).toHaveAttribute('data-rule', 'TOO_MANY_COLUMNS');
  expect(sent).toEqual([]);
  expectOnly(errors);
});

test('typed columns over the real API: filter on a column, sort by it, fixed decimals, explicit nulls, deterministic', async ({ page }) => {
  const errors = collect(page);
  const sent = screenerRequests(page);
  await open(page);
  await addColumn(page, { name: 'rsi14', label: 'RSI ۱۴', expr: 'RSI(14)', decimals: 1 });
  await addColumn(page, { name: 'ratio', expr: 'SMA(50)/close', decimals: 4 });
  await addColumn(page, { name: 'chg5', expr: 'change_pct(5)', type: 'percent', decimals: 2 });
  await addColumn(page, { name: 'up', expr: 'close > sma(20)', type: 'bool' });
  await addColumn(page, { name: 's300', expr: 'sma(300)', decimals: 2 });
  await expect(page.locator('#screener-columns li')).toHaveCount(5);
  await page.fill('#screener-expr', 'rsi14 > 0 and ratio > 0');
  await page.selectOption('#screener-sort', 'rsi14');
  await page.selectOption('#screener-sort-dir', 'desc');
  const respP = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-run');
  const res = await (await respP).json();
  expect(sent.at(-1).columns.map((c) => c.name)).toEqual(['rsi14', 'ratio', 'chg5', 'up', 's300']);
  expect(sent.at(-1).sort_by).toBe('rsi14');
  expect(res.column_refs).toEqual(['ratio', 'rsi14']);
  expect(res.rows.length).toBeGreaterThan(1);
  await expect(page.locator('#screener-path')).toHaveAttribute('data-path', 'server');
  // header in definition order
  await expect(page.locator('#screener-head th.screener-col-head')).toHaveText(['RSI ۱۴', 'ratio', 'chg5', 'up', 's300']);
  // DOM rows = server order; server order sorted desc with ties by symbol
  await expect(page.locator('#screener-rows tr')).toHaveCount(res.rows.length);
  const domSymbols = await page.locator('#screener-rows tr').evaluateAll((trs) => trs.map((tr) => tr.dataset.symbol));
  expect(domSymbols).toEqual(res.rows.map((r) => r.symbol));
  for (let i = 1; i < res.rows.length; i += 1) {
    const a = res.rows[i - 1].columns.rsi14.value;
    const b = res.rows[i].columns.rsi14.value;
    expect(a).toBeGreaterThanOrEqual(b);
    if (a === b) expect(res.rows[i - 1].symbol <= res.rows[i].symbol).toBe(true);
  }
  // cells: exact server display in Persian digits; fixed decimals; null with reason (300 > available bars)
  const first = page.locator('#screener-rows tr').first();
  for (const name of ['rsi14', 'ratio', 'chg5', 'up', 's300']) {
    await expect(first.locator(`td[data-col="${name}"]`)).toHaveText(displayFa(res.rows[0].columns[name]));
  }
  expect(res.rows.every((r) => r.columns.rsi14.display.split('.')[1].length === 1 && r.columns.ratio.display.split('.')[1].length === 4)).toBe(true);
  expect(res.rows.every((r) => r.columns.s300.value === null && /داده کافی نیست: sma\(300\) به 300 کندل نیاز دارد/.test(r.columns.s300.reason))).toBe(true);
  const nullCell = first.locator('td[data-col="s300"]');
  await expect(nullCell).toHaveAttribute('data-null', 'true');
  await expect(nullCell).toHaveAttribute('title', res.rows[0].columns.s300.reason);
  await expect(nullCell).toHaveText('—');
  // a filter on the null column → every row not evaluable, listed with the reason (never 0)
  await page.fill('#screener-expr', 's300 > 0');
  const resP2 = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-run');
  const res2 = await (await resP2).json();
  expect(res2.matched).toBe(0);
  await expect(page.locator('#screener-rows tr')).toHaveCount(0);
  await expect(page.locator('#screener-notes li.screener-not-evaluable')).toHaveCount(res2.universe);
  await expect(page.locator('#screener-notes li').first()).toContainText('ستون «s300» مقدار ندارد');
  // determinism: same request twice → identical rows
  await page.fill('#screener-expr', 'rsi14 > 0 and ratio > 0');
  const p3 = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-run');
  const res3 = await (await p3).json();
  expect(JSON.stringify(res3.rows)).toBe(JSON.stringify(res.rows));
  // header click toggles sort direction and re-runs: ascending now
  const p4 = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-head th[data-col="rsi14"]');
  const res4 = await (await p4).json();
  expect(sent.at(-1).descending).toBe(false);
  expect(res4.rows.map((r) => r.columns.rsi14.value)).toEqual([...res.rows.map((r) => r.columns.rsi14.value)].sort((x, y) => x - y));
  expectOnly(errors);
});

test('server refusal (unknown name in filter) is shown as the envelope; removal of a referenced column is refused, cascade is explicit', async ({ page }) => {
  const errors = collect(page);
  await open(page);
  await addColumn(page, { name: 'rsi14', expr: 'rsi(14)', decimals: 1 });
  await addColumn(page, { name: 'gap', expr: 'close - sma(10)', decimals: 2 });
  await page.fill('#screener-expr', 'ghost_col > 1');
  const respP = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-run');
  const resp = await respP;
  expect(resp.status()).toBe(422);
  expect((await resp.json()).error.detail).toEqual({ rule: 'UNKNOWN_FIELD_OR_COLUMN', name: 'ghost_col' });
  await expect(page.locator('#screener-status .w2-refusal')).toBeVisible();
  await expect(page.locator('#screener-status .w2-refusal')).toContainText('فیلد یا ستون ناشناخته');
  await expect(page.locator('#screener-rows tr')).toHaveCount(0);

  await page.fill('#screener-expr', 'rsi14 < 101');
  await page.locator('#screener-expr').dispatchEvent('change');
  await expect(page.locator('#screener-columns li[data-name="rsi14"]')).toHaveAttribute('data-referenced', 'true');
  await page.click('#screener-columns li[data-name="rsi14"] .screener-col-remove');
  await expect(page.locator('#screener-col-error')).toHaveAttribute('data-rule', 'COLUMN_REFERENCED');
  await expect(page.locator('#screener-columns li')).toHaveCount(2);
  await page.click('#screener-columns li[data-name="gap"] .screener-col-remove'); // unreferenced → removed
  await expect(page.locator('#screener-columns li')).toHaveCount(1);
  await page.click('#screener-columns li[data-name="rsi14"] .screener-col-remove');
  await page.click('#screener-col-cascade');
  await expect(page.locator('#screener-columns li')).toHaveCount(0);
  await expect(page.locator('#screener-expr')).toHaveValue('');
  await expect(page.locator('#screener-col-error')).toContainText('عبارت غربال که به آن ارجاع داشت پاک شد');
  expectOnly(errors, { 422: 1 });
});

test('config persists across reload (local key + workspace key) and is restored by a workspace import file', async ({ page }) => {
  const errors = collect(page);
  await open(page);
  await addColumn(page, { name: 'rsi14', label: 'RSI', expr: 'rsi(14)', decimals: 1 });
  await addColumn(page, { name: 'chg5', expr: 'change_pct(5)', type: 'percent', decimals: 3 });
  await page.fill('#screener-expr', 'rsi14 > 0');
  await page.selectOption('#screener-sort', 'chg5');
  await page.selectOption('#screener-sort-dir', 'asc');
  const stored = await page.evaluate((k) => ({ local: JSON.parse(localStorage.getItem(k)), ws: JSON.parse(localStorage.getItem('radar-chart:workspace')) }), SCREENER_CONFIG_KEY);
  const expected = { version: 1, columns: [{ name: 'rsi14', label: 'RSI', expr: 'rsi(14)', type: 'number', decimals: 1, sort: null }, { name: 'chg5', label: null, expr: 'change_pct(5)', type: 'percent', decimals: 3, sort: null }],
    expression: 'rsi14 > 0', sort: { by: 'chg5', descending: false } };
  expect(stored.local).toEqual(expected);
  expect(stored.ws.screener).toEqual(expected);
  expect(await page.evaluate(() => window.radarApp.getScreenerConfig())).toEqual(expected);

  await page.reload();
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready' && window.radarWave2, null, { timeout: 20_000 });
  if (await page.locator('#ai-dock').isHidden()) await page.click('#ai-toggle');
  await showScreener(page);
  await expect(page.locator('#screener-columns li')).toHaveCount(2);
  await expect(page.locator('#screener-expr')).toHaveValue('rsi14 > 0');
  await expect(page.locator('#screener-sort')).toHaveValue('chg5');
  await expect(page.locator('#screener-sort-dir')).toHaveValue('asc');

  // the public api setter validates (what D13 import code calls)
  const refused = await page.evaluate(() => window.radarApp.setScreenerConfig({ columns: [{ name: 'bad', expr: 'sma(0)' }] }));
  expect(refused.ok).toBe(false);
  expect(refused.error.rule).toBe('PARAM_RANGE');
  await expect(page.locator('#screener-columns li')).toHaveCount(2);

  // a workspace document whose `screener` section differs → imported via the real file input
  const doc = JSON.parse(await page.evaluate(() => localStorage.getItem('radar-chart:workspace')));
  doc.screener = { version: 1, columns: [{ name: 'atr_pct', label: 'ATR٪', expr: 'atr(14) / close * 100', type: 'percent', decimals: 2 }], expression: 'atr_pct > 0', sort: { by: 'atr_pct', descending: true } };
  await page.setInputFiles('#workspace-import-input', { name: 'ws.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)) });
  await expect(page.locator('#screener-columns li')).toHaveCount(1);
  await expect(page.locator('#screener-columns li').first()).toHaveAttribute('data-name', 'atr_pct');
  await expect(page.locator('#screener-expr')).toHaveValue('atr_pct > 0');
  const after = await page.evaluate((k) => ({ local: JSON.parse(localStorage.getItem(k)), ws: JSON.parse(localStorage.getItem('radar-chart:workspace')) }), SCREENER_CONFIG_KEY);
  expect(after.local.columns.map((c) => c.name)).toEqual(['atr_pct']);
  expect(after.ws.screener.columns.map((c) => c.name)).toEqual(['atr_pct']);
  const respP = page.waitForResponse((r) => r.url().endsWith('/v1/screener') && r.request().method() === 'POST', { timeout: 120_000 });
  await page.click('#screener-run');
  const res = await (await respP).json();
  expect(res.rows.length).toBeGreaterThan(0);
  expect(res.rows.every((r) => r.columns.atr_pct.display.endsWith('%'))).toBe(true);
  await expect(page.locator('#screener-rows tr').first().locator('td[data-col="atr_pct"]')).toHaveText(displayFa(res.rows[0].columns.atr_pct));
  expectOnly(errors);
});
