// HARNESS SELF-CHECK (not product evidence). Proves the pixel thresholds used
// by acceptance.spec.js are reachable by a working renderer, so a red product
// test means a product defect rather than an impossible assertion.
// It injects a test-only v5->v4 `addSeries` shim before the app loads. A green
// result here says nothing about the product; the product must pass
// acceptance.spec.js without any shim.
import { test, expect } from '@playwright/test';
import { SHIM, canvasStats, RENDER_MIN_NONBG, RENDER_MIN_COLORS, SERIES_MIN_CHROMA } from './helpers.js';

test('CONTROL-01 thresholds are reachable when the series API matches the library', async ({ page }) => {
  await page.addInitScript(SHIM);
  await page.goto('/index.html');
  await page.waitForTimeout(1000);
  const s = await canvasStats(page);
  test.info().annotations.push({ type: 'stats', description: JSON.stringify(s) });
  expect(s.nonBg).toBeGreaterThan(RENDER_MIN_NONBG);
  expect(s.colors).toBeGreaterThanOrEqual(RENDER_MIN_COLORS);
  expect(s.chroma).toBeGreaterThan(SERIES_MIN_CHROMA);
});
