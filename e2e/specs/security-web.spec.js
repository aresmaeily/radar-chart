// Independent web-app security checks (Agent 6): untrusted strings must never
// become markup, and a poisoned or corrupt saved workspace must not brick the app.
import { test, expect } from '@playwright/test';
import { watchErrors, openToolsTab } from './helpers.js';

const PAYLOAD = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';

test('SECW-01 CSV file name used as symbol is rendered as text, not HTML', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForTimeout(500);
  const csv = 'time,open,high,low,close,volume\n2024-01-01,1,2,0.5,1.5,10\n2024-01-02,1.5,2,1,1.8,12\n';
  await page.setInputFiles('#import-input', { name: `${PAYLOAD}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('#symbol-select img, #chart-grid img, #toast img').count()).toBe(0);
});

test('SECW-02 indicator-package name/id with markup is not interpreted', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForTimeout(500);
  const pkg = { id: PAYLOAD, name: PAYLOAD, version: '1.0.0', inputs: [], steps: [] };
  await openToolsTab(page); // wave 2: the package panel lives in the side panel's tools tab
  await page.fill('#package-input', JSON.stringify(pkg));
  await page.click('#package-install');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('#package-panel img').count()).toBe(0);
});

test('SECW-03 text-drawing content from the prompt is not interpreted', async ({ page }) => {
  page.on('dialog', (d) => d.accept(PAYLOAD));
  await page.goto('/index.html');
  await page.waitForTimeout(600);
  await page.click('#drawing-toolbar button[data-tool="text"]');
  const box = await page.locator('.chart-slot').first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // wave 2 replaced window.prompt with an in-page editor: type the payload there too,
  // so the untrusted text really reaches the drawing (otherwise this check is vacuous).
  const editor = page.locator('input.text-editor');
  await expect(editor).toHaveCount(1);
  await editor.fill(PAYLOAD);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('#app img').count()).toBe(0);
});

test('SECW-04 poisoned saved workspace (markup in symbol/drawing text) does not execute', async ({ page }) => {
  await page.addInitScript((p) => {
    localStorage.setItem('radar-chart:workspace', JSON.stringify({
      version: 1, layout: '1', title: p, sync: { crosshair: true, timeRange: true },
      charts: [{ id: 'chart-1', symbol: p, timeframe: '1D', chartType: 'candlestick', indicators: [],
        drawings: [{ id: 'd1', type: 'text', points: [{ time: 1704067200000, price: 1000 }], text: p }] }],
    }));
  }, PAYLOAD);
  const errors = watchErrors(page);
  await page.goto('/index.html');
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.locator('#app img').count()).toBe(0);
  expect(errors.filter((e) => e.startsWith('pageerror')), errors.join('\n')).toEqual([]);
});

test('SECW-05 corrupt saved workspace does not brick the app', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('radar-chart:workspace', '{not json'));
  const errors = watchErrors(page);
  await page.goto('/index.html');
  await page.waitForTimeout(800);
  await expect(page.locator('#symbol-select option')).not.toHaveCount(0);
  expect(errors.filter((e) => e.startsWith('pageerror')), errors.join('\n')).toEqual([]);
});

test('SECW-06 page loads no third-party origin', async ({ page }) => {
  const origins = new Set();
  page.on('request', (r) => origins.add(new URL(r.url()).origin));
  await page.goto('/index.html');
  await page.waitForTimeout(800);
  const base = new URL(page.url()).origin;
  expect([...origins].filter((o) => o !== base && !o.startsWith('data:'))).toEqual([]);
});
