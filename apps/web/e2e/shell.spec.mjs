/**
 * Item 1 — product shell: Persian-first RTL, toolbar, search, timeframes,
 * menus, indicators dialog, theme, digits, Jalali, status bar, screenshot.
 * Every step uses the real mouse/keyboard against the built app.
 */
import { test, expect } from '@playwright/test';
import { openApp, waitReady, appState, slotBox, countColor, frames, expectNoErrors, UP, DOWN, BLUE } from './helpers.mjs';

test('the page is Persian RTL and the trust label is synthetic, never live', async ({ page }) => {
  const { errors } = await openApp(page);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  const badge = page.locator('#trust-badge');
  await expect(badge).toHaveText('داده ساختگی/کاغذی');
  await expect(badge).toHaveClass(/synthetic/);
  await expect(page.locator('.chart-legend .legend-trust').first()).toHaveText('ساختگی');
  const text = (await page.locator('body').innerText()).toLowerCase();
  expect(text).not.toContain('live');
  expect(text).not.toContain('زنده');
  // the drawing toolbar sits on the left, the side panel on the right (RTL shell)
  const tools = await page.locator('#drawing-toolbar').boundingBox();
  const panel = await page.locator('#right-panel').boundingBox();
  const grid = await page.locator('#chart-grid').boundingBox();
  expect(tools.x).toBeLessThan(grid.x);
  expect(panel.x).toBeGreaterThan(grid.x + grid.width - 1);
  expectNoErrors(errors);
});

test('symbol search normalises Arabic/Persian letters and selects with the keyboard', async ({ page }) => {
  const { errors } = await openApp(page);
  const before = await page.evaluate(() => window.radarApp.getView('chart-1').renderedBars.at(-1).close);
  await page.locator('#symbol-search').click();
  // Arabic Yeh (ي) and Kaf (ك) must match the Persian ی / ک in "ملی صنایع مس" / "کگل"
  await page.keyboard.type('ملي صنايع');
  await expect(page.locator('#symbol-results')).toBeVisible();
  await expect(page.locator('#symbol-results li').first()).toContainText('فملی');
  await page.keyboard.press('Enter');
  await waitReady(page);
  const s = await appState(page);
  expect(s.charts[0].symbol).toBe('فملی');
  const after = await page.evaluate(() => window.radarApp.getView('chart-1').renderedBars.at(-1).close);
  expect(after).not.toBe(before);
  await page.locator('#symbol-search').click();
  await page.keyboard.type('كگل');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await waitReady(page);
  expect((await appState(page)).charts[0].symbol).toBe('کگل');
  expectNoErrors(errors);
});

test('timeframe buttons, the full list and a custom interval reload with the right bar spacing', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.locator('#timeframe-quick button[data-tf="1h"]').click();
  await waitReady(page);
  let step = await page.evaluate(() => { const b = window.radarApp.getView('chart-1').renderedBars; return b[1].time - b[0].time; });
  expect(step).toBe(3600000);
  await expect(page.locator('#timeframe-quick button[data-tf="1h"]')).toHaveAttribute('aria-pressed', 'true');
  // custom 7m typed with Persian digits
  await page.locator('#tf-custom-input').fill('۷m');
  await page.keyboard.press('Enter');
  await waitReady(page);
  step = await page.evaluate(() => { const b = window.radarApp.getView('chart-1').renderedBars; return b[1].time - b[0].time; });
  expect(step).toBe(7 * 60000);
  expect((await appState(page)).charts[0].timeframe).toBe('7m');
  // an invalid interval is refused in place
  await page.locator('#tf-custom-input').fill('7q');
  await page.locator('#tf-custom-apply').click();
  await expect(page.locator('#tf-custom-input')).toHaveAttribute('aria-invalid', 'true');
  expect((await appState(page)).charts[0].timeframe).toBe('7m');
  // a tick interval has no tick data: an honest error, not invented bars
  await page.locator('#timeframe-select').selectOption('100T');
  await expect(page.locator('#state-overlay')).toHaveClass(/error/);
  await expect(page.locator('#state-message')).toContainText('تیک');
  await page.locator('#timeframe-quick button[data-tf="1D"]').click();
  await waitReady(page);
  expectNoErrors(errors);
});

test('chart-type menu opens with the mouse and switches the rendered series', async ({ page }) => {
  const { errors } = await openApp(page);
  expect(await countColor(page, 'chart-1', UP)).toBeGreaterThan(300);
  await page.locator('#chart-type-button').click();
  await expect(page.locator('#chart-type-menu')).toBeVisible();
  await expect(page.locator('#chart-type-button')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#chart-type-menu [data-type="line"]').click();
  await expect(page.locator('#chart-type-menu')).toBeHidden();
  await frames(page, 3);
  expect((await appState(page)).charts[0].chartType).toBe('line');
  expect(await countColor(page, 'chart-1', BLUE, { tol: 25 })).toBeGreaterThan(300);
  expect(await countColor(page, 'chart-1', DOWN, { tol: 12 })).toBeLessThan(2500); // only volume bars stay red-ish
  await expect(page.locator('#chart-type-label')).toHaveText('خطی');
  expectNoErrors(errors);
});

test('indicators dialog: search, categories, add to its own pane, Escape returns focus', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.locator('#indicators-button').click();
  await expect(page.locator('#indicators-dialog')).toBeVisible();
  await expect(page.locator('#indicator-search')).toBeFocused();
  await page.keyboard.type('قدرت');
  await expect(page.locator('#indicator-results .indicator-item')).toHaveCount(1);
  await page.locator('#indicator-results .indicator-item').first().click();
  await page.locator('#indicator-search').fill('');
  await page.locator('#indicator-categories [data-category="momentum"]').click();
  await expect(page.locator('#indicator-results .indicator-item[data-indicator="SMA"]')).toHaveCount(0);
  await page.locator('#indicator-results .indicator-item[data-indicator="MACD"]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#indicators-dialog')).toBeHidden();
  await expect(page.locator('#indicators-button')).toBeFocused();
  const s = await appState(page);
  expect(s.charts[0].indicators).toEqual(['RSI', 'MACD']);
  const panes = await page.evaluate(() => window.radarApp.getView('chart-1').panes.map((p) => ({ id: p.id, top: p.band.top })));
  expect(panes.length).toBe(2);
  expect(panes[0].top).toBeGreaterThan(0.4);
  // the RSI line is drawn inside its pane band (palette blue below the price pane)
  const box = await slotBox(page);
  const paneTop = Math.round(panes[0].top * (box.height - 28));
  expect(await countColor(page, 'chart-1', BLUE, { rect: { x: 0, y: paneTop, w: box.width - 70, h: Math.round(0.2 * (box.height - 28)) } })).toBeGreaterThan(50);
  await expect(page.locator('.chart-legend .legend-chip')).toHaveCount(2);
  expectNoErrors(errors);
});

test('theme, Persian digits and Jalali calendar toggles change what is painted', async ({ page }) => {
  const { errors } = await openApp(page);
  const dark = await countColor(page, 'chart-1', [19, 23, 34], { tol: 2 });
  await page.locator('#theme-toggle').click();
  await frames(page, 3);
  const white = await countColor(page, 'chart-1', [255, 255, 255], { tol: 2 });
  expect(dark).toBeGreaterThan(10000);
  expect(white).toBeGreaterThan(10000);
  await expect(page.locator('#app')).toHaveAttribute('data-theme', 'light');

  const box = await slotBox(page);
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await frames(page, 2);
  const jalali = await page.locator('#status-crosshair').innerText();
  expect(jalali).toMatch(/[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}/);
  expect(jalali.startsWith('۱۴')).toBe(true);
  await page.locator('#digits-toggle').click();
  await page.mouse.move(box.x + box.width * 0.5 + 3, box.y + box.height * 0.4);
  await frames(page, 2);
  expect(await page.locator('#status-crosshair').innerText()).toMatch(/14\d\d\/\d\d\/\d\d/);
  await page.locator('#calendar-toggle').click();
  await page.mouse.move(box.x + box.width * 0.5 + 6, box.y + box.height * 0.4);
  await frames(page, 2);
  expect(await page.locator('#status-crosshair').innerText()).toMatch(/20\d\d-\d\d-\d\d/);
  await expect(page.locator('#status-line')).toContainText(/\d+ کندل/);
  expectNoErrors(errors);
});

test('data window, watchlist and screenshot work from the real UI', async ({ page }) => {
  const { errors } = await openApp(page);
  const box = await slotBox(page);
  await page.locator('#tab-data').click();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  await frames(page, 2);
  await expect(page.locator('#data-window dt')).toHaveCount(8);
  await expect(page.locator('#data-window')).toContainText('پایانی');
  await page.locator('#tab-watchlist').click();
  await expect(page.locator('#watchlist tr')).toHaveCount(12);
  await page.locator('#watchlist tr[data-symbol="شپنا"] button').click();
  await waitReady(page);
  expect((await appState(page)).charts[0].symbol).toBe('شپنا');
  await expect(page.locator('#watchlist tr.current')).toHaveAttribute('data-symbol', 'شپنا');
  const download = page.waitForEvent('download');
  await page.locator('#screenshot-button').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^radar-chart-.*\.png$/);
  const shot = await page.evaluate(() => window.radarApp.lastScreenshot);
  expect(shot.width).toBeGreaterThan(800);
  expect(shot.bytes).toBeGreaterThan(20000);
  await expect(page.locator('#undo-button')).toBeDisabled();
  expectNoErrors(errors);
});

// DEF-W4-001 regression: when the host's fallback fonts render the Persian
// labels wider, the desktop toolbar must still fit — no horizontal overflow,
// no control pushed past the viewport edge (the workspace-reset button ended
// up at x = -25 under the page corner), no icon button squeezed below 32 px.
for (const width of [1440, 1366]) {
  test(`desktop toolbar fits at ${width}px: every control on screen, nothing squeezed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { errors } = await openApp(page);
    const r = await page.evaluate(() => {
      const bar = document.querySelector('.topbar');
      const vw = document.documentElement.clientWidth;
      const controls = [...bar.querySelectorAll('button, input:not([type="file"]), select:not(.sr-only), label.file-button')]
        .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.popup') && !el.classList.contains('sr-only'))
        .map((el) => { const b = el.getBoundingClientRect(); return { id: el.id || el.className, left: b.left, right: b.right, width: b.width, iconOnly: el.classList.contains('icon-only') }; })
        .filter((c) => c.width > 0);
      return { vw, scrollWidth: bar.scrollWidth, clientWidth: bar.clientWidth, controls };
    });
    expect(r.scrollWidth, 'toolbar overflows horizontally').toBeLessThanOrEqual(r.clientWidth);
    expect(r.controls.map((c) => c.id)).toContain('reset-button');
    for (const c of r.controls) {
      expect(c.left, `${c.id} starts off-screen`).toBeGreaterThanOrEqual(0);
      expect(c.right, `${c.id} ends off-screen`).toBeLessThanOrEqual(r.vw);
      if (c.iconOnly) expect(c.width, `${c.id} squeezed`).toBeGreaterThanOrEqual(31.5);
    }
    expectNoErrors(errors);
  });
}
