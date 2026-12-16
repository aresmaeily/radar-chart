/**
 * D13 — workspace file import/export in a real Chromium on the built app.
 *
 *  1. import a rich 16-chart workspace (every chart type, every drawing tool,
 *     indicator params, link groups, sync, light theme) through the file picker,
 *     export it with the menu button (real download), reload with clean storage,
 *     import the downloaded file, and assert the rendered state is identical
 *     (app state, drawings, theme attribute, every slot painted);
 *  2. corrupted / truncated / wrong-type / oversized / binary / future-version
 *     files are refused with Persian messages and change nothing (state,
 *     localStorage);
 *  3. every layout id (incl. 16) round-trips through the picker;
 *  4. a legacy v1 document is migrated; drag-and-drop imports a JSON file and
 *     refuses a non-JSON file.
 */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openApp, expectNoErrors, frames, waitReady, slotPixelStats } from './helpers.mjs';
import { createWorkspace, defaultChartConfig, LAYOUTS } from '../../../packages/chart-core/src/workspace.js';
import { exportWorkspaceFile } from '../../../packages/chart-core/src/workspace-io.js';
import { DRAWING_TYPES, pointsRequired } from '../../../packages/chart-core/src/drawings.js';

const CHART_TYPES = ['candlestick', 'hollow-candles', 'volume-candles', 'ohlc-bars', 'line', 'area', 'baseline', 'heikin-ashi', 'renko', 'range', 'line-break', 'kagi', 'point-and-figure'];
const SYMBOLS = ['فولاد', 'خودرو', 'شپنا', 'فملی', 'وبملت', 'شستا'];
const TFS = ['1m', '5m', '15m', '1h', '4h', '1D', '1W'];
const KEY = 'radar-chart:workspace';

function richWorkspace() {
  const charts = Array.from({ length: 16 }, (_, i) => defaultChartConfig({
    id: `chart-${i + 1}`,
    symbol: SYMBOLS[i % SYMBOLS.length],
    timeframe: TFS[i % TFS.length],
    chartType: CHART_TYPES[i % CHART_TYPES.length],
    indicators: i % 3 === 0 ? [{ id: 'RSI', params: { period: 9 + i } }, { id: 'SMA', params: { period: 50 } }] : i % 3 === 1 ? [{ id: 'BOLLINGER', params: { period: 30, mult: 2.5 } }] : [],
    linkSymbol: [null, 'A', 'B', 'C'][i % 4],
    linkTimeframe: [null, 'D', 'A', 'B'][i % 4],
  }));
  const drawings = DRAWING_TYPES.map((type, k) => ({
    id: `d${k + 1}`,
    type,
    points: Array.from({ length: type === 'brush' ? 5 : pointsRequired(type) }, (_, j) => ({ time: 1_700_000_000 + j * 86400 * 3, price: 1000 + k * 10 + j * 5 })),
    style: { color: '#ff9800', width: 2, dash: k % 2 ? 'dashed' : 'solid', fillOpacity: 0.25 },
    text: type === 'text' ? 'حمایت کلیدی' : '',
    locked: k === 3,
    hidden: false,
    groupId: k < 2 ? 'g1' : null,
    createdAt: '2026-12-01T00:00:00.000Z',
  }));
  const ws = createWorkspace({
    layout: '16',
    title: 'میزکار آزمون D13',
    charts,
    sync: { crosshair: false, timeRange: true, symbol: true, timeframe: false, indicators: true },
    drawingsBySymbol: { 'فولاد': drawings, 'خودرو': drawings.slice(0, 4) },
    prefs: { theme: 'light', locale: 'fa', digits: 'latin', calendar: 'gregorian', magnet: true },
  });
  return { ...ws, activeChartId: 'chart-5' };
}

async function allPainted(page, count) {
  await page.waitForFunction((n) => {
    const app = window.radarApp;
    const charts = app.getState().charts;
    return charts.length === n && charts.every((c) => c.bars.length > 0 && app.getView(c.id)?.renderedBars.length > 0);
  }, count, { timeout: 45_000 });
  await frames(page, 3);
}

async function rendered(page) {
  return page.evaluate(() => {
    const app = window.radarApp;
    const s = app.getState();
    return {
      layout: s.layout,
      active: s.activeChartId,
      sync: s.sync,
      prefs: app.getPrefs(),
      theme: document.getElementById('app').getAttribute('data-theme'),
      gridClass: document.getElementById('chart-grid').className,
      charts: s.charts.map((c) => ({ id: c.id, symbol: c.symbol, timeframe: c.timeframe, chartType: c.chartType, indicators: c.indicators, linkSymbol: c.linkSymbol, linkTimeframe: c.linkTimeframe })),
      drawings: Object.fromEntries(s.charts.map((c) => [c.symbol, app.drawingStoreFor(c.id).list().map((d) => ({ id: d.id, type: d.type, points: d.points, style: d.style, text: d.text, locked: d.locked, hidden: d.hidden, groupId: d.groupId }))])),
    };
  });
}

async function pick(page, name, body) {
  await page.locator('#workspace-import-input').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.isBuffer(body) ? body : Buffer.from(body) });
}

async function reloadClean(page) {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitReady(page);
}

test('export → reload clean → import reproduces the rendered 16-chart workspace exactly', async ({ page }) => {
  test.setTimeout(180_000);
  const { errors } = await openApp(page);
  await pick(page, 'rich.json', exportWorkspaceFile(richWorkspace(), { appVersion: '0.2.0' }));
  await expect(page.locator('#toast')).toContainText('میزکار وارد شد');
  await allPainted(page, 16);
  const before = await rendered(page);
  expect(before.layout).toBe('16');
  expect(before.active).toBe('chart-5');
  expect(before.theme).toBe('light');
  expect(new Set(before.charts.map((c) => c.chartType)).size).toBe(CHART_TYPES.length);
  expect(before.drawings['فولاد'].map((d) => d.type).sort()).toEqual([...DRAWING_TYPES].sort());

  await page.locator('#layout-button').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#workspace-export').click()]);
  expect(download.suggestedFilename()).toBe('radar-chart-workspace.json');
  const text = await readFile(await download.path(), 'utf8');
  const doc = JSON.parse(text);
  expect(doc.$schema).toBe('urn:radar-chart:workspace-file:v3');
  expect(doc.kind).toBe('radar-chart/workspace');
  expect(doc.version).toBe(3);
  expect(doc.app_version).toMatch(/^\d+\.\d+\.\d+/);
  expect(Number.isNaN(Date.parse(doc.created_at))).toBe(false);
  expect(doc.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);

  await reloadClean(page);
  const clean = await rendered(page);
  expect(clean.layout).toBe('1');
  expect(clean.theme).toBe('dark');

  await pick(page, 'radar-chart-workspace.json', text);
  await expect(page.locator('#toast')).toContainText('میزکار وارد شد');
  await allPainted(page, 16);
  expect(await rendered(page)).toEqual(before);
  for (const c of before.charts) expect((await slotPixelStats(page, `#chart-slot-${c.id}`)).nonBackground, c.id).toBeGreaterThan(200);

  // persisted: a plain reload (no clean) keeps the imported workspace
  await page.reload();
  await waitReady(page);
  await allPainted(page, 16);
  expect(await rendered(page)).toEqual(before);
  expectNoErrors(errors);
});

test('corrupted, truncated, wrong-type, oversized, binary and future files are refused; nothing changes', async ({ page }) => {
  test.setTimeout(120_000);
  const { errors } = await openApp(page);
  const ws = createWorkspace({ layout: '4', charts: Array.from({ length: 4 }, (_, i) => defaultChartConfig({ id: `chart-${i + 1}`, symbol: SYMBOLS[i], timeframe: '1D', chartType: CHART_TYPES[i] })) });
  const good = exportWorkspaceFile(ws, { appVersion: '0.2.0' });
  await pick(page, 'good.json', good);
  await allPainted(page, 4);
  const before = await rendered(page);
  const stored = await page.evaluate((k) => localStorage.getItem(k), KEY);
  const future = JSON.parse(good);
  future.version = 4;
  future.$schema = 'urn:radar-chart:workspace-file:v4';

  const cases = [
    ['truncated.json', good.slice(0, Math.floor(good.length / 2)), 'ناقص'],
    ['tampered.json', good.replace('"فولاد"', '"فولاذ"'), 'چک‌سام'],
    ['drawings.json', JSON.stringify({ kind: 'radar-chart/drawings', version: 1, symbol: 'فولاد', drawings: [] }), 'ترسیم'],
    ['data.json', 'time,open,high,low,close\n1,2,3,1,2\n', 'CSV'],
    ['future.json', JSON.stringify(future), 'پشتیبانی نمی‌شود'],
    ['bad-layout.json', '{"schemaVersion":3,"layout":"5"}', 'میزکار نامعتبر'],
    ['binary.json', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0xff]), 'UTF-8'],
    ['empty.json', '', 'خالی'],
    ['huge.json', Buffer.alloc(9 * 1048576, 0x20), 'حجم فایل'],
  ];
  for (const [name, body, phrase] of cases) {
    await pick(page, name, body);
    await expect(page.locator('#toast'), name).toContainText('میزکار نامعتبر');
    await expect(page.locator('#toast'), name).toContainText(phrase);
    expect(await rendered(page), name).toEqual(before);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY), name).toBe(stored);
  }
  for (const c of before.charts) expect((await slotPixelStats(page, `#chart-slot-${c.id}`)).nonBackground).toBeGreaterThan(200);
  expectNoErrors(errors);
});

// Time-based chart types only here: sequence constructions (renko, line-break, …) can
// legitimately yield zero bricks for some symbol/timeframe pairs of the synthetic
// feed, which says nothing about the workspace file. All 13 types are covered by
// the 16-chart round-trip above.
const TIME_TYPES = CHART_TYPES.slice(0, 8);

test('every layout id (1, 2v, 2h, 3, 4, 6, 8, 12, 16) round-trips through the picker', async ({ page }) => {
  test.setTimeout(240_000);
  const { errors } = await openApp(page);
  for (const layout of Object.keys(LAYOUTS)) {
    const n = LAYOUTS[layout];
    const ws = createWorkspace({ layout, charts: Array.from({ length: n }, (_, i) => defaultChartConfig({ id: `c${i + 1}`, symbol: SYMBOLS[(i + n) % SYMBOLS.length], timeframe: TFS[i % TFS.length], chartType: TIME_TYPES[(i + n) % TIME_TYPES.length] })) });
    await pick(page, `${layout}.json`, exportWorkspaceFile(ws, { appVersion: '0.2.0' }));
    await allPainted(page, n);
    const exported = JSON.parse(await page.evaluate(() => window.radarApp.workspaceIO.exportText()));
    expect(exported.layout).toBe(layout);
    expect(exported.charts.map((c) => [c.id, c.symbol, c.timeframe, c.chartType])).toEqual(ws.charts.map((c) => [c.id, c.symbol, c.timeframe, c.chartType]));
    expect(await page.locator('#chart-grid').getAttribute('class')).toContain(`layout-${layout}`);
  }
  expectNoErrors(errors);
});

test('a legacy v1 document is migrated; drag-and-drop imports JSON and refuses other files', async ({ page }) => {
  test.setTimeout(120_000);
  const { errors } = await openApp(page);
  const v1 = { version: 1, layout: '2h', charts: [{ id: 'a', symbol: 'فملی', timeframe: '1h', chartType: 'line' }, { id: 'b', symbol: 'شستا', timeframe: '1D' }] };
  await pick(page, 'legacy.json', JSON.stringify(v1));
  await expect(page.locator('#toast')).toContainText('ارتقا از نسخهٔ 1');
  await allPainted(page, 2);
  expect((await rendered(page)).charts.map((c) => [c.id, c.symbol, c.chartType])).toEqual([['a', 'فملی', 'line'], ['b', 'شستا', 'candlestick']]);

  const drop = async (name, type, text) => page.evaluate(({ name, type, text }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], name, { type }));
    const target = document.getElementById('app');
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, { name, type, text });

  const before = await rendered(page);
  await drop('prices.csv', 'text/csv', 'a,b\n1,2');
  await expect(page.locator('#toast')).toContainText('فقط فایل JSON');
  expect(await rendered(page)).toEqual(before);

  const ws3 = createWorkspace({ layout: '3', charts: Array.from({ length: 3 }, (_, i) => defaultChartConfig({ id: `x${i}`, symbol: SYMBOLS[i + 2], timeframe: '4h' })), prefs: { theme: 'light' } });
  await drop('dropped.json', 'application/json', exportWorkspaceFile(ws3, { appVersion: '0.2.0' }));
  await expect(page.locator('#toast')).toContainText('میزکار وارد شد');
  await allPainted(page, 3);
  const after = await rendered(page);
  expect(after.layout).toBe('3');
  expect(after.theme).toBe('light');
  expect(await page.locator('#app').getAttribute('data-workspace-import')).toBe('ok');
  expectNoErrors(errors);
});
