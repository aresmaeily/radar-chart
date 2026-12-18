// RADAR CHART independent browser acceptance suite (Agent 6).
// Each test drives the served static build through real user actions in
// Chromium and checks user-visible outcomes: canvas pixels, DOM state,
// console cleanliness. Failures are product findings, not test bugs; see
// docs/qa/INDEPENDENT_ACCEPTANCE_REPORT.md for the defect each maps to.
import { test, expect } from '@playwright/test';
import {
  watchErrors, openApp, canvasStats, statusText, overlayState,
  RENDER_MIN_NONBG, RENDER_MIN_COLORS, SERIES_MIN_CHROMA,
  chooseLayout, openToolsTab, openReplayBar, persistedDrawings,
} from './helpers.js';

const ERROR_WORD = /خطا|error/i;

async function expectRenderedChart(page, selector = '#chart-grid') {
  const s = await canvasStats(page, selector);
  expect(s.canvases, `canvases under ${selector}`).toBeGreaterThan(0);
  expect(s.nonBg, `non-background pixels under ${selector}`).toBeGreaterThan(RENDER_MIN_NONBG);
  expect(s.colors).toBeGreaterThanOrEqual(RENDER_MIN_COLORS);
  expect(s.chroma, `series ink (saturated pixels) under ${selector}`).toBeGreaterThan(SERIES_MIN_CHROMA);
  return s;
}

async function expectNoErrorState(page) {
  expect(await statusText(page)).not.toMatch(ERROR_WORD);
  const o = await overlayState(page);
  expect(o.cls, `overlay message: ${o.msg}`).not.toMatch(/error/);
}

test.describe('boot and rendering', () => {
  test('E2E-01 app boots with zero console errors and no error state', async ({ page }) => {
    const errors = watchErrors(page);
    await openApp(page);
    await expectNoErrorState(page);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('E2E-02 chart canvas shows non-blank pixels with a drawn price series', async ({ page }) => {
    test.info().annotations.push({ type: 'defect', description: 'DEF-A6-001 if failing: addSeries is v5 API, vendored lib is v4.2.0' });
    await openApp(page);
    await expectRenderedChart(page);
  });

  test('E2E-03 every chart type renders without error and changes the picture', async ({ page }) => {
    const errors = watchErrors(page);
    await openApp(page);
    const types = await page.locator('#chart-type-select option').evaluateAll((os) => os.map((o) => o.value));
    expect(types.length).toBeGreaterThanOrEqual(7);
    const failures = [];
    let prev = (await canvasStats(page)).hash;
    for (const t of types) {
      await page.selectOption('#chart-type-select', t);
      await page.waitForTimeout(250);
      const s = await canvasStats(page);
      const st = await statusText(page);
      if (ERROR_WORD.test(st) || s.chroma <= SERIES_MIN_CHROMA) failures.push(`${t}: status="${st}" chroma=${s.chroma}`);
      if (t !== 'candlestick' && s.hash === prev) failures.push(`${t}: picture unchanged after switch`);
      prev = s.hash;
    }
    expect(failures, failures.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('E2E-04 timeframe change reloads data and repaints', async ({ page }) => {
    await openApp(page);
    const before = await canvasStats(page);
    const current = await page.inputValue('#timeframe-select');
    const options = await page.locator('#timeframe-select option').evaluateAll((os) => os.map((o) => o.value));
    const target = options.find((o) => o !== current && /^(1h|4h|1D|15m)$/.test(o)) ?? options.find((o) => o !== current);
    await page.selectOption('#timeframe-select', target);
    await page.waitForTimeout(800);
    await expect(page.locator('#timeframe-select')).toHaveValue(target);
    await expectNoErrorState(page);
    const after = await expectRenderedChart(page);
    expect(after.hash, 'canvas must change after timeframe switch').not.toBe(before.hash);
  });
});

test.describe('analysis interactions', () => {
  test('E2E-05 adding an indicator shows a chip and draws an extra line', async ({ page }) => {
    await openApp(page);
    const before = await canvasStats(page);
    await openToolsTab(page);
    const first = await page.locator('#indicator-select option').first().getAttribute('value');
    await page.selectOption('#indicator-select', first);
    await page.click('#indicator-add');
    await page.waitForTimeout(400);
    await expect(page.locator('#indicator-list .chip')).toHaveCount(1);
    await expectNoErrorState(page);
    const after = await expectRenderedChart(page);
    expect(after.hash, 'indicator must change the picture').not.toBe(before.hash);
  });

  test('E2E-06 mouse trend line: two clicks create a visible, persisted drawing', async ({ page }) => {
    await openApp(page);
    await page.click('#drawing-toolbar button[data-tool="trend-line"]');
    await expect(page.locator('#drawing-toolbar button[data-tool="trend-line"]')).toHaveAttribute('aria-pressed', 'true');
    const slot = page.locator('.chart-slot').first();
    const box = await slot.boundingBox();
    expect(box).not.toBeNull();
    // Park the pointer outside the chart for both snapshots so the crosshair
    // and toasts cannot be mistaken for the drawing.
    const park = async () => { await page.mouse.move(2, 2); await page.waitForTimeout(3300); };
    await park();
    const before = await canvasStats(page);
    await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.6);
    await page.waitForTimeout(150);
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.35);
    await page.waitForTimeout(400);
    await park();
    const saved = await page.evaluate(() => localStorage.getItem('radar-chart:workspace'));
    expect(saved, 'workspace document must be persisted').toBeTruthy();
    const drawings = persistedDrawings(JSON.parse(saved));
    expect(drawings.filter((d) => d.type === 'trend-line').length, 'trend-line drawings saved').toBe(1);
    const after = await canvasStats(page);
    expect(after.hash, 'trend line must be visible on the canvas').not.toBe(before.hash);
  });

  for (const [layout, count] of [['1', 1], ['2v', 2], ['2h', 2], ['4', 4]]) {
    test(`E2E-07 layout ${layout} shows ${count} rendered chart(s)`, async ({ page }) => {
      await openApp(page);
      await chooseLayout(page, layout);
      await page.waitForTimeout(900);
      await expect(page.locator(`#layout-${layout}`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.chart-slot')).toHaveCount(count);
      const ids = await page.locator('.chart-slot').evaluateAll((els) => els.map((e) => `#${e.id}`));
      for (const id of ids) await expectRenderedChart(page, id);
    });
  }

  test('E2E-08 replay: start, step forward/back, play advances the cursor', async ({ page }) => {
    await openApp(page);
    const cursor = async () => {
      // Wave 2 shows the cursor in Persian digits (۷۵۱/۱۵۰۰); normalise before parsing.
      const t = ((await page.locator('#replay-status').textContent()) ?? '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
      // the status also carries a Jalali date (1403/08/30): the cursor is the LAST n/m pair
      const m = [...t.matchAll(/(\d+)\/(\d+)(?!\/)/g)].pop();
      return m ? { at: Number(m[1]), total: Number(m[2]), text: t } : { at: NaN, total: NaN, text: t };
    };
    await openReplayBar(page);
    await page.click('#replay-start');
    await page.waitForTimeout(300);
    const c0 = await cursor();
    expect(Number.isFinite(c0.at), `replay status: ${c0.text}`).toBe(true);
    expect(c0.total).toBeGreaterThan(c0.at);
    const pic0 = await canvasStats(page);
    await page.click('#replay-forward');
    await page.waitForTimeout(200);
    expect((await cursor()).at).toBe(c0.at + 1);
    expect((await canvasStats(page)).hash, 'stepping must repaint').not.toBe(pic0.hash);
    await page.click('#replay-back');
    await page.waitForTimeout(200);
    expect((await cursor()).at).toBe(c0.at);
    await page.selectOption('#replay-speed', '10x');
    await page.click('#replay-toggle');
    await page.waitForTimeout(1500);
    await page.click('#replay-toggle');
    expect((await cursor()).at).toBeGreaterThan(c0.at);
    await expectRenderedChart(page);
  });

  test('E2E-09 workspace survives a reload (layout, timeframe, indicator)', async ({ page }) => {
    await openApp(page);
    await chooseLayout(page, '2v');
    const options = await page.locator('#timeframe-select option').evaluateAll((os) => os.map((o) => o.value));
    const tf = options.includes('1h') ? '1h' : options[1];
    await page.selectOption('#timeframe-select', tf);
    await page.waitForTimeout(600);
    await openToolsTab(page);
    const first = await page.locator('#indicator-select option').first().getAttribute('value');
    await page.selectOption('#indicator-select', first);
    await page.click('#indicator-add');
    await page.waitForTimeout(300);
    await page.reload();
    await page.waitForTimeout(1000);
    await expect(page.locator('#layout-2v')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#timeframe-select')).toHaveValue(tf);
    await expect(page.locator('#indicator-list .chip')).toHaveCount(1);
    await expectNoErrorState(page);
  });
});

test.describe('Persian UI and mobile width', () => {
  test('E2E-10 document is RTL Persian and the top bar lays out right-to-left', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
    const dir = await page.locator('.topbar').evaluate((el) => getComputedStyle(el).direction);
    expect(dir).toBe('rtl');
    // brand (first in DOM) must sit to the right of the actions block in RTL
    const brand = await page.locator('.brand').boundingBox();
    // wave 2 renamed the trailing actions block .actions → .tb-end
    const actions = await page.locator('.actions, .tb-end').first().boundingBox();
    expect(brand.x).toBeGreaterThan(actions.x);
  });

  test('E2E-11 at 390px width there is no horizontal overflow', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await openApp(page);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, iw: window.innerWidth }));
    expect(Math.max(m.sw, m.bw), JSON.stringify(m)).toBeLessThanOrEqual(m.iw);
    await ctx.close();
  });

  test('E2E-12 zero console errors across a full interaction tour', async ({ page }) => {
    const errors = watchErrors(page);
    await openApp(page);
    await page.selectOption('#chart-type-select', 'line');
    await chooseLayout(page, '4');
    await page.waitForTimeout(500);
    await openToolsTab(page);
    await page.click('#indicator-add');
    await openReplayBar(page);
    await page.click('#replay-start');
    await page.click('#replay-forward');
    await page.click('#locale-toggle');
    await page.waitForTimeout(500);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
