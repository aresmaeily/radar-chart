/**
 * DEF-A6-001 regression: the shipped build must render real candles with the
 * vendored Lightweight Charts v4.2.0 and produce no console errors.
 */
import { test, expect } from '@playwright/test';
import { openApp, slotPixelStats, expectNoErrors } from './helpers.mjs';

test('the built app renders non-blank candle pixels with no console errors', async ({ page }) => {
  const { errors } = await openApp(page);
  const status = await page.locator('#status-line').textContent();
  expect(status).not.toContain('خطا');
  expect(status).not.toContain('addSeries');
  const stats = await slotPixelStats(page);
  expect(stats.canvases).toBeGreaterThan(0);
  expect(stats.up).toBeGreaterThan(200);
  expect(stats.down).toBeGreaterThan(200);
  expect(stats.distinct).toBeGreaterThan(10);
  expectNoErrors(errors);
});

test('the library is v4.2.0 and the v5 addSeries API is absent', async ({ page }) => {
  await openApp(page);
  const info = await page.evaluate(() => {
    const chart = window.radarApp.getView('chart-1').chart;
    return { hasAddSeries: typeof chart.addSeries === 'function', version: window.LightweightCharts.version?.() ?? null };
  });
  expect(info.hasAddSeries).toBe(false);
  expect(info.version).toBe('4.2.0');
});
