/**
 * Usability at a phone (390x844, touch) and a desktop (1440x900) viewport, on
 * the built app in a real browser. Measures geometry and pixels, not markup:
 * nothing overflows the page, the chart gets most of the screen and paints
 * readable candles, every primary control is reachable and big enough to hit,
 * and the side panel (watchlist, objects, data, tools) is usable at both sizes.
 */
import { test, expect } from '@playwright/test';
import { openApp, expectNoErrors, frames, countColor, UP, DOWN } from './helpers.mjs';

/** Elements whose box escapes the viewport horizontally (excluding ones inside a scroll container). */
async function overflowReport(page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out = [];
    const scrollsX = (el) => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
    for (const el of document.querySelectorAll('#app *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('[hidden]') || getComputedStyle(el).visibility === 'hidden') continue;
      if ((r.right > vw + 1 || r.left < -1) && !scrollsX(el)) out.push(`${el.tagName.toLowerCase()}#${el.id}.${el.className}`.slice(0, 80));
    }
    return { scrollWidth: document.documentElement.scrollWidth, vw, offenders: out.slice(0, 10) };
  });
}

/** Bar spacing (CSS px per bar) and visible bar count of a chart. */
async function barGeometry(page, chartId = 'chart-1') {
  return page.evaluate((id) => {
    const v = window.radarApp.getView(id);
    const ts = v.chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    return { width: ts.width(), visible: Math.round(range.to - range.from), spacing: ts.width() / (range.to - range.from) };
  }, chartId);
}

test.describe('phone 390x844 (touch)', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });

  test('no horizontal overflow, chart dominates the screen and paints readable candles', async ({ page }) => {
    const { errors } = await openApp(page);
    const report = await overflowReport(page);
    expect(report.scrollWidth, JSON.stringify(report)).toBeLessThanOrEqual(report.vw);
    expect(report.offenders).toEqual([]);
    const slot = await page.locator('#chart-slot-chart-1').boundingBox();
    expect(slot.width).toBeGreaterThan(370);
    expect(slot.height / 844).toBeGreaterThan(0.6);
    const geo = await barGeometry(page);
    expect(geo.spacing, JSON.stringify(geo)).toBeGreaterThanOrEqual(5);
    expect(geo.visible).toBeGreaterThanOrEqual(30);
    const painted = (await countColor(page, 'chart-1', UP)) + (await countColor(page, 'chart-1', DOWN));
    expect(painted).toBeGreaterThan(800);
    // status bar and drawing toolbar stay on screen, below the chart, not on top of it
    const status = await page.locator('.statusbar').boundingBox();
    const tools = await page.locator('#drawing-toolbar').boundingBox();
    expect(status.y + status.height).toBeLessThanOrEqual(844 + 1);
    expect(tools.y).toBeGreaterThanOrEqual(slot.y + slot.height - 1);
    await expect(page.locator('#trust-badge')).toBeInViewport();
    expectNoErrors(errors);
  });

  test('primary controls are reachable and at least 40 px tall; drawing tools are 40x40', async ({ page }) => {
    const { errors } = await openApp(page);
    for (const sel of ['#symbol-search', '#chart-type-button', '#indicators-button', '#layout-button', '#replay-button', '#panel-toggle', '#theme-toggle']) {
      const el = page.locator(sel);
      await el.scrollIntoViewIfNeeded();
      await expect(el, sel).toBeVisible();
      await expect(el, sel).toBeInViewport();
      const box = await el.boundingBox();
      if (sel !== '#symbol-search') expect(box.height, sel).toBeGreaterThanOrEqual(40);
    }
    const tools = await page.locator('#drawing-toolbar [data-tool]').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.tool, Math.round(r.width), Math.round(r.height)]; }));
    expect(tools.length).toBeGreaterThanOrEqual(17);
    for (const [tool, w, h] of tools) { expect(w, tool).toBeGreaterThanOrEqual(40); expect(h, tool).toBeGreaterThanOrEqual(40); }
    // the drawing toolbar scrolls sideways inside itself to reach the last tool
    const last = page.locator('#drawing-toolbar [data-tool]').last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    expect((await overflowReport(page)).scrollWidth).toBeLessThanOrEqual(390);
    expectNoErrors(errors);
  });

  test('side panel opens as a bottom sheet: tap a watchlist row changes the symbol, Escape closes it', async ({ page }) => {
    const { errors } = await openApp(page);
    await expect(page.locator('#right-panel')).toBeHidden();
    const toggle = page.locator('#panel-toggle');
    await expect(toggle).toBeVisible();
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const sheet = await page.locator('#right-panel').boundingBox();
    expect(sheet.width).toBeGreaterThanOrEqual(389);
    expect(sheet.y + sheet.height).toBeGreaterThanOrEqual(843);
    expect(sheet.height).toBeGreaterThan(300);
    const before = await page.evaluate(() => window.radarApp.getState().charts[0].symbol);
    const row = page.locator('#watchlist tr:not(.current)').nth(1);
    const target = await row.getAttribute('data-symbol');
    expect(target).not.toBe(before);
    await row.locator('.wl-symbol').tap();
    await page.waitForFunction((s) => window.radarApp.getState().charts[0].symbol === s, target);
    await page.keyboard.press('Escape');
    await expect(page.locator('#right-panel')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    expectNoErrors(errors);
  });

  test('chart-type menu and indicators dialog fit the phone screen', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.locator('#chart-type-button').tap();
    const menu = await page.locator('#chart-type-menu').boundingBox();
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(390);
    await page.locator('#chart-type-menu [data-type="line"]').tap();
    await page.waitForFunction(() => window.radarApp.getState().charts[0].chartType === 'line');
    await page.locator('#indicators-button').tap();
    const dlg = await page.locator('#indicators-dialog [role="dialog"]').boundingBox();
    expect(dlg.x).toBeGreaterThanOrEqual(0);
    expect(dlg.x + dlg.width).toBeLessThanOrEqual(390);
    expect(dlg.y + dlg.height).toBeLessThanOrEqual(844);
    await page.keyboard.press('Escape');
    expectNoErrors(errors);
  });

  test('a stacked multi-chart layout scrolls vertically with every chart at least 220 px tall', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.evaluate(() => window.radarApp.dispatch({ type: 'layout/set', layout: '4' }));
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 4);
    await frames(page, 3);
    const boxes = await page.locator('.chart-slot').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; }));
    expect(boxes.length).toBe(4);
    for (const b of boxes) { expect(b.h).toBeGreaterThanOrEqual(220); expect(b.w).toBeGreaterThan(370); }
    expect((await overflowReport(page)).scrollWidth).toBeLessThanOrEqual(390);
    expectNoErrors(errors);
  });
});

test.describe('desktop 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('three-column shell: tools, chart, side panel; no overflow; readable candles', async ({ page }) => {
    const { errors } = await openApp(page);
    const report = await overflowReport(page);
    expect(report.scrollWidth).toBeLessThanOrEqual(1440);
    expect(report.offenders).toEqual([]);
    await expect(page.locator('#panel-toggle')).toBeHidden();
    const tools = await page.locator('#drawing-toolbar').boundingBox();
    const slot = await page.locator('#chart-slot-chart-1').boundingBox();
    const panel = await page.locator('#right-panel').boundingBox();
    // RTL grid "panel charts tools": side panel at the right edge, drawing
    // tools at the left edge, chart in between with no overlap
    expect(panel.x + panel.width).toBeGreaterThan(1430);
    expect(tools.x).toBeLessThan(2);
    expect(slot.x).toBeGreaterThanOrEqual(tools.x + tools.width - 1);
    expect(slot.x + slot.width).toBeLessThanOrEqual(panel.x + 1);
    expect(slot.width).toBeGreaterThan(900);
    expect(slot.height).toBeGreaterThan(700);
    const geo = await barGeometry(page);
    expect(geo.spacing).toBeGreaterThanOrEqual(5);
    expect(geo.visible).toBeGreaterThanOrEqual(120);
    // the whole top bar is on one row and every control is in view
    const top = await page.locator('.topbar').boundingBox();
    expect(top.height).toBeLessThanOrEqual(48);
    for (const sel of ['#symbol-search', '#timeframe-select', '#chart-type-button', '#indicators-button', '#layout-button', '#replay-button', '#undo-button', '#screenshot-button', '#theme-toggle', '#locale-toggle', '#reset-button']) {
      await expect(page.locator(sel), sel).toBeInViewport({ ratio: 1 });
    }
    expectNoErrors(errors);
  });

  test('core flow with the mouse only: search a symbol, change timeframe, add an indicator, toggle theme', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.locator('#symbol-search').click();
    await page.keyboard.type('فولاد');
    await page.locator('#symbol-results [role="option"]').first().click();
    await page.waitForFunction(() => window.radarApp.getState().charts[0].symbol === 'فولاد');
    await page.locator('#timeframe-quick [data-tf="1W"]').click();
    await page.waitForFunction(() => window.radarApp.getState().charts[0].timeframe === '1W');
    await page.locator('#indicators-button').click();
    await page.locator('#indicator-search').fill('EMA');
    await page.locator('#indicator-results [data-indicator="EMA"]').click();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.radarApp.getState().charts[0].indicators.map((i) => i.id))).toContain('EMA');
    await page.locator('#theme-toggle').click();
    await expect(page.locator('#app')).toHaveAttribute('data-theme', 'light');
    await frames(page, 2);
    const painted = (await countColor(page, 'chart-1', UP)) + (await countColor(page, 'chart-1', DOWN));
    expect(painted).toBeGreaterThan(800);
    await expect(page.locator('#chart-slot-chart-1 .chart-legend')).toContainText('فولاد');
    expectNoErrors(errors);
  });

  test('the price axis labels only the price band, not the volume/oscillator bands', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.evaluate(() => window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'RSI' }));
    await frames(page, 3);
    const r = await page.evaluate(() => {
      const v = window.radarApp.getView('chart-1');
      const h = v.chart.paneSize().height;
      const fmt = v.priceSeries.options().priceFormat.formatter;
      const rsi = v.series.find((s) => s.indicatorId === 'RSI').series;
      const at = (y) => fmt(v.priceSeries.coordinateToPrice(y));
      return { inPrice: at(h * 0.3), inRsi: at(h * 0.9), rsiLabel: rsi.options().priceFormat.formatter(50.81) };
    });
    expect(r.inPrice).not.toBe('');
    expect(r.inRsi).toBe('');
    expect(r.rsiLabel).toMatch(/^(50[.]81|۵۰[.٫]۸۱)$/);
    expectNoErrors(errors);
  });
});
