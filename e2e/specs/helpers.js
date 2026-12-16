// Shared helpers. Everything here reads the product from the outside:
// DOM, console, and the actual pixels on the chart canvases.

function test_info_note() { /* diagnostic run: results are not product evidence */ }

/** Collect console errors and uncaught page errors from the moment of creation. */
export function watchErrors(page) {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

/**
 * DIAGNOSTIC ONLY: test-side v5->v4 addSeries shim (see DEF-A6-001). Never part
 * of `make e2e`; enabled with E2E_DIAG_SHIM=1 to find defects masked by DEF-A6-001.
 */
export const SHIM = () => {
  let lib;
  Object.defineProperty(window, 'LightweightCharts', {
    configurable: true,
    get: () => lib,
    set: (v) => {
      const orig = v.createChart;
      lib = { ...v, createChart: (el, o) => {
        const c = orig(el, o);
        const map = { Candlestick: 'addCandlestickSeries', Bar: 'addBarSeries', Line: 'addLineSeries', Area: 'addAreaSeries', Histogram: 'addHistogramSeries', Baseline: 'addBaselineSeries' };
        c.addSeries = (kind, opts) => c[map[kind] ?? 'addLineSeries'](opts);
        return c;
      } };
    },
  });
};

export async function openApp(page, { clear = true } = {}) {
  if (process.env.E2E_DIAG_SHIM === '1') {
    test_info_note(page);
    await page.addInitScript(SHIM);
  }
  if (clear) {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('__e2e_cleared')) { localStorage.clear(); sessionStorage.setItem('__e2e_cleared', '1'); }
    });
  }
  await page.goto('/index.html');
  await page.waitForFunction(() => window.radarApp !== undefined || document.readyState === 'complete');
  // let the fixture adapter resolve and the chart paint
  await page.waitForTimeout(800);
}

/**
 * Pixel statistics over every canvas inside `selector` (default: whole grid).
 * nonBg = pixels that differ from the dominant colour of each canvas;
 * colors = distinct quantised colours; chroma = saturated pixels (series ink,
 * as opposed to grey axes/grid/text) sampled every 4th pixel; hash = cheap content signature.
 */
export async function canvasStats(page, selector = '#chart-grid') {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const canvases = root ? [...root.querySelectorAll('canvas')] : [];
    let nonBg = 0, total = 0, chroma = 0, hash = 2166136261 >>> 0;
    const colors = new Set();
    for (const c of canvases) {
      if (!c.width || !c.height) continue;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const counts = new Map();
      for (let i = 0; i < data.length; i += 16) {
        const key = (data[i] >> 3) << 15 | (data[i + 1] >> 3) << 10 | (data[i + 2] >> 3) << 5 | (data[i + 3] >> 3);
        counts.set(key, (counts.get(key) || 0) + 1);
        hash = Math.imul(hash ^ key, 16777619) >>> 0;
        const mx = Math.max(data[i], data[i + 1], data[i + 2]), mn = Math.min(data[i], data[i + 1], data[i + 2]);
        if (data[i + 3] > 128 && mx - mn > 60) chroma += 1;
      }
      let bgKey = null, best = -1;
      for (const [k, n] of counts) if (n > best) { best = n; bgKey = k; }
      for (const [k, n] of counts) { total += n; if (k !== bgKey) { nonBg += n; colors.add(k); } }
    }
    return { canvases: canvases.length, nonBg, chroma, total, colors: colors.size, hash };
  }, selector);
}

export async function statusText(page) {
  return (await page.locator('#status-line').textContent()) ?? '';
}

export async function overlayState(page) {
  return page.evaluate(() => {
    const o = document.getElementById('state-overlay');
    return { cls: o.className, msg: document.getElementById('state-message').textContent };
  });
}

/** A chart is "rendered" when its canvases carry real content (axes + series). */
export const RENDER_MIN_NONBG = 2000;
export const RENDER_MIN_COLORS = 4;
/** Saturated pixels required to say a price series (not just axes) is drawn. */
export const SERIES_MIN_CHROMA = 150;

// ---- Wave 3 navigation helpers (UI redesign by Agent 3a, wave 2) ----------------
// The controls the wave-1 specs drive still exist with the same ids, but several
// moved behind a menu, a side-panel tab or a toolbar toggle. These helpers only
// make a control reachable; they assert nothing about the product.

/** Layout buttons live in the #layout-button popup menu. */
export async function chooseLayout(page, layout) {
  if (!(await page.locator(`#layout-${layout}`).isVisible())) await page.click('#layout-button');
  await page.click(`#layout-${layout}`);
  if (await page.locator('#layout-menu').isVisible()) await page.keyboard.press('Escape');
}

/** The per-chart indicator select/add/chips panel lives in the side panel's "tools" tab. */
export async function openToolsTab(page) {
  if (!(await page.locator('#indicator-add').isVisible())) await page.click('#tab-tools');
}

/** Replay controls appear after the toolbar's replay toggle. */
export async function openReplayBar(page) {
  if (!(await page.locator('#replay-start').isVisible())) await page.click('#replay-button');
}

/**
 * Drawings in the persisted workspace document. Wave 2 moved drawings from
 * charts[].drawings to a per-symbol library (drawingsBySymbol); read both.
 */
export function persistedDrawings(doc) {
  return [
    ...(doc.charts ?? []).flatMap((c) => c.drawings ?? []),
    ...Object.values(doc.drawingsBySymbol ?? {}).flat(),
  ];
}
