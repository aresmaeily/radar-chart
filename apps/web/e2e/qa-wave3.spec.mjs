/**
 * Wave-3 QA regressions (docs/qa/DEFECTS.md) in the built app, in-page synthetic
 * feed (no API): DEF-W3-003 custom-timeframe bounds + no impossible dates + no
 * uncaught Jalali error, DEF-W3-004 alert level validation, DEF-W3-005
 * watchlist refuses unknown symbols, DEF-W3-008 large drawings import.
 */
import { test, expect } from '@playwright/test';
import { openApp, waitReady, appState, expectNoErrors as expectNoErrorsAll, frames } from './helpers.mjs';

// Without an API the dock's same-origin /v1 probes 404 on the static server (the app then
// labels itself "API unreachable"); only those resource 404s are tolerated, page errors never.
const expectNoErrors = (errors) => expectNoErrorsAll(errors.filter((e) => !/^Failed to load resource: the server responded with a status of 404/.test(e)));

test('DEF-W3-003: out-of-range custom timeframes are refused in place; no impossible dates, no page errors', async ({ page }) => {
  const { errors } = await openApp(page);
  for (const tf of ['400D', '5000D', '20000D', '99999D', '1200M']) {
    await page.locator('#tf-custom-input').fill(tf);
    await page.locator('#tf-custom-apply').click();
    await expect(page.locator('#tf-custom-input')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#toast')).toContainText('خارج از بازه مجاز');
    expect((await appState(page)).charts[0].timeframe).not.toBe(tf);
  }
  // the largest accepted daily interval paints with plausible dates only
  await page.locator('#tf-custom-input').fill('365D');
  await page.keyboard.press('Enter');
  await waitReady(page);
  const s = await page.evaluate(() => { const b = window.radarApp.getView('chart-1').renderedBars; return { tf: window.radarApp.getState().charts[0].timeframe, first: b[0].time, n: b.length }; });
  expect(s.tf).toBe('365D');
  expect(s.first).toBeGreaterThanOrEqual(Date.UTC(1990, 0, 1));
  // and 30D no longer reaches back to 1903 (negative epoch)
  await page.locator('#tf-custom-input').fill('30D');
  await page.keyboard.press('Enter');
  await waitReady(page);
  expect(await page.evaluate(() => window.radarApp.getView('chart-1').renderedBars[0].time)).toBeGreaterThanOrEqual(Date.UTC(1990, 0, 1));
  await frames(page, 3);
  expectNoErrors(errors);
});

test('DEF-W3-004: an alert with an empty or non-finite level is refused inline and never stored', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-alerts');
  await page.fill('#alert-symbol', 'TEST');
  for (const v of ['', '1e400', '-1e309']) {
    await page.fill('#alert-value', v);
    await page.click('#alert-create');
    await expect(page.locator('#alert-error')).toContainText('سطح قیمت لازم است');
    await expect(page.locator('#alert-value')).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(page.locator('#alert-list li')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('radar.wave2.alerts') ?? '[]').length)).toBe(0);
  await page.fill('#alert-value', '1000');
  await page.click('#alert-create');
  await expect(page.locator('#alert-list li')).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('radar.wave2.alerts')).map((a) => a.value))).toEqual([1000]);
  expectNoErrors(errors);
});

test('DEF-W3-005: the watchlist refuses unknown symbols and never shows a price for one', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.click('#ai-toggle');
  await page.click('#w2-tab-watchlists');
  await expect(page.locator('#wl-rows tr')).toHaveCount(5);
  for (const bad of ['NOPE_SYMBOL', '<img src=x onerror=window.__xss=1>']) {
    await page.fill('#wl-add-symbol', bad);
    await page.click('#wl-add');
    await expect(page.locator('#wl-error')).toContainText('در فهرست نمادها نیست');
    await expect(page.locator('#wl-add-symbol')).toHaveAttribute('aria-invalid', 'true');
  }
  await expect(page.locator('#wl-rows tr')).toHaveCount(5);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  // a known symbol typed partially still resolves
  await page.fill('#wl-add-symbol', 'کیمیا');
  await page.click('#wl-add');
  await expect(page.locator('#wl-rows tr[data-symbol="کیمیاتک"]')).toHaveCount(1);
  // a row persisted by an older build for a non-instrument is shown as unknown, without a price
  await page.evaluate(() => localStorage.setItem('radar.wave2.watchlists', JSON.stringify({ active: 'L', lists: { L: ['فولاد', 'NOPE_SYMBOL'] } })));
  await page.reload();
  await waitReady(page);
  if (!(await page.locator('#ai-dock').isVisible())) await page.click('#ai-toggle'); // the dock may reopen by itself
  await page.click('#w2-tab-watchlists');
  const unknown = page.locator('#wl-rows tr[data-symbol="NOPE_SYMBOL"]');
  await expect(unknown).toHaveAttribute('data-unknown', '1');
  await expect(unknown.locator('.wl-last')).toHaveText('—');
  await expect(unknown.locator('.wl-change')).toHaveText('ناشناخته');
  await expect(page.locator('#wl-rows tr[data-symbol="فولاد"] .wl-last')).toHaveText(/[۰-۹]/);
  expectNoErrors(errors);
});

function drawingsDoc(n, symbol = 'TEST', t0 = Date.UTC(2025, 0, 1)) {
  return JSON.stringify({ kind: 'radar-chart/drawings', version: 1, symbol, drawings: Array.from({ length: n }, (_, i) => ({ id: `h${i}`, type: 'horizontal-line', points: [{ time: t0, price: 500 + (i % 9000) }], style: {}, text: '' })) });
}

test('DEF-W3-008: 5 000 drawings import without freezing the page; more than the cap is refused with a clear message', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.locator('#tab-objects').click();
  // long-task observer: the longest main-thread block during the import
  await page.evaluate(() => { window.__longest = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration); }).observe({ type: 'longtask', buffered: false }); });
  const t0 = Date.now();
  await page.locator('#drawings-import-input').setInputFiles({ name: 'd.json', mimeType: 'application/json', buffer: Buffer.from(drawingsDoc(5000)) });
  await page.waitForFunction(() => window.radarApp.drawingStoreFor('chart-1').list().length === 5000, null, { timeout: 30_000 });
  const importMs = Date.now() - t0;
  await frames(page, 3);
  // one wheel-zoom frame with 5 000 drawings on the chart
  const box = await page.locator('#chart-slot-chart-1').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const z0 = Date.now();
  await page.mouse.wheel(0, -300);
  await frames(page, 2);
  const zoomMs = Date.now() - z0;
  const longest = await page.evaluate(() => window.__longest);
  console.log(`[DEF-W3-008] import 5000 → store ready ${importMs} ms; longest main-thread task ${Math.round(longest)} ms; wheel+2 frames ${zoomMs} ms`);
  await expect(page.locator('#toast')).toContainText('وارد شد');
  expect(importMs).toBeLessThan(3000);
  expect(longest).toBeLessThan(1500); // was ~2 500 ms before the fix (same harness)
  await expect(page.locator('#object-tree li.obj')).toHaveCount(300);
  await expect(page.locator('#object-tree .obj-more')).toContainText('ترسیم قدیمی‌تر');
  // over the cap: refused, nothing added
  await page.locator('#drawings-import-input').setInputFiles({ name: 'more.json', mimeType: 'application/json', buffer: Buffer.from(drawingsDoc(1).replace('"h0"', '"extra"')) });
  await expect(page.locator('#toast')).toContainText('سقف');
  expect(await page.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list().length)).toBe(5000);
  expectNoErrors(errors);
});
