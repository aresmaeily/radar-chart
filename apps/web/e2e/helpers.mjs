/**
 * Shared Playwright helpers. Everything here inspects the real page: console
 * errors are collected from the browser, pixels are read from the real canvas.
 */
import { expect } from '@playwright/test';

/** Open the app with a clean storage and collect console/page errors. */
export async function openApp(page, { clear = true, path = '/index.html' } = {}) {
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err?.message ?? err)));
  if (clear) {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('__e2e_cleared')) {
        localStorage.clear();
        sessionStorage.setItem('__e2e_cleared', '1');
      }
    });
  }
  await page.goto(path);
  await waitReady(page);
  return { errors };
}

export async function waitReady(page) {
  await page.waitForFunction(() => window.radarApp && window.radarApp.getState().status === 'ready', null, { timeout: 20_000 });
  // two animation frames so the library has painted
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/**
 * Count candle-coloured pixels inside a chart slot by compositing every canvas
 * in it (the library uses several stacked canvases).
 */
export async function slotPixelStats(page, slotSelector = '.chart-slot') {
  return page.evaluate((sel) => {
    const slot = document.querySelector(sel);
    const canvases = [...slot.querySelectorAll('canvas')];
    const stats = { canvases: canvases.length, up: 0, down: 0, nonBackground: 0, total: 0, distinct: 0 };
    const seen = new Set();
    for (const c of canvases) {
      if (!c.width || !c.height) continue;
      let ctx;
      try { ctx = c.getContext('2d'); } catch { continue; }
      if (!ctx) continue;
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        stats.total += 1;
        if (a === 0) continue;
        if (seen.size < 5000) seen.add(`${r >> 3},${g >> 3},${b >> 3}`);
        // up #22ab94 (34,171,148), down #f23645 (242,54,69)
        if (Math.abs(r - 34) < 30 && Math.abs(g - 171) < 30 && Math.abs(b - 148) < 30) stats.up += 1;
        if (Math.abs(r - 242) < 30 && Math.abs(g - 54) < 30 && Math.abs(b - 69) < 30) stats.down += 1;
        const bg = (r === 19 && g === 23 && b === 34) || (r === 255 && g === 255 && b === 255);
        if (!bg) stats.nonBackground += 1;
      }
    }
    stats.distinct = seen.size;
    return stats;
  }, slotSelector);
}

/** Pixel colour at a page coordinate inside a canvas overlay/chart. */
export async function pixelAt(page, selector, x, y) {
  return page.evaluate(({ selector, x, y }) => {
    const c = document.querySelector(selector);
    const rect = c.getBoundingClientRect();
    const ratio = c.width / rect.width;
    const d = c.getContext('2d').getImageData(Math.round((x - rect.left) * ratio), Math.round((y - rect.top) * ratio), 1, 1).data;
    return [d[0], d[1], d[2], d[3]];
  }, { selector, x, y });
}

export function expectNoErrors(errors) {
  expect(errors, `console errors: ${errors.join(' | ')}`).toEqual([]);
}

export async function appState(page) {
  return page.evaluate(() => {
    const s = window.radarApp.getState();
    return { status: s.status, layout: s.layout, active: s.activeChartId, locale: s.locale, charts: s.charts.map((c) => ({ id: c.id, symbol: c.symbol, timeframe: c.timeframe, chartType: c.chartType, indicators: c.indicators.map((i) => i.id), bars: c.bars.length, trust: c.trust, linkSymbol: c.linkSymbol, linkTimeframe: c.linkTimeframe })) };
  });
}

export async function slotBox(page, chartId = 'chart-1') {
  return page.locator(`#chart-slot-${chartId}`).boundingBox();
}

/** Count pixels of a colour (±tol) in a chart slot's canvases, optionally within a rect (slot-local CSS px). */
export async function countColor(page, chartId, rgb, { tol = 30, rect = null, overlayOnly = false } = {}) {
  return page.evaluate(({ chartId, rgb, tol, rect, overlayOnly }) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const sr = slot.getBoundingClientRect();
    let count = 0;
    const canvases = overlayOnly ? [slot.querySelector('canvas.drawing-overlay')] : [...slot.querySelectorAll('canvas')];
    for (const c of canvases) {
      if (!c || !c.width) continue;
      const cr = c.getBoundingClientRect();
      const ratio = c.width / cr.width;
      // Intersect the slot-local rect with this canvas (a canvas that starts
      // inside the rect, e.g. the price axis, must not be read from its own
      // origin as if the rect began there).
      const rx0 = rect ? Math.round((sr.left + rect.x - cr.left) * ratio) : 0;
      const ry0 = rect ? Math.round((sr.top + rect.y - cr.top) * ratio) : 0;
      const rx1 = rect ? rx0 + Math.round(rect.w * ratio) : c.width;
      const ry1 = rect ? ry0 + Math.round(rect.h * ratio) : c.height;
      const x0 = Math.max(0, rx0);
      const y0 = Math.max(0, ry0);
      const w = Math.min(c.width, rx1) - x0;
      const h = Math.min(c.height, ry1) - y0;
      if (w <= 0 || h <= 0) continue;
      const d = c.getContext('2d').getImageData(x0, y0, w, h).data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 100) continue;
        if (Math.abs(d[i] - rgb[0]) <= tol && Math.abs(d[i + 1] - rgb[1]) <= tol && Math.abs(d[i + 2] - rgb[2]) <= tol) count += 1;
      }
    }
    return count;
  }, { chartId, rgb, tol, rect, overlayOnly });
}

export async function frames(page, n = 2) {
  await page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
}

export const UP = [34, 171, 148];
export const DOWN = [242, 54, 69];
export const BLUE = [41, 98, 255];
