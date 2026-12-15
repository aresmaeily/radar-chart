/**
 * Helpers for the drawing E2E suites. Every gesture goes through the real
 * mouse (page.mouse) on the real built page; every check reads either the
 * drawing store the app exposes or real overlay-canvas pixels.
 */
import { expect } from '@playwright/test';
import { frames } from './helpers.mjs';

export const DRAW = [47, 129, 247]; // DEFAULT_STYLE.color #2f81f7

/** Chart pane geometry in page coordinates (slot origin + library pane size). */
export async function paneBox(page, chartId = 'chart-1') {
  return page.evaluate((chartId) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const r = slot.getBoundingClientRect();
    const size = window.radarApp.getView(chartId).chart.paneSize();
    return { left: r.left, top: r.top, width: size.width, height: size.height };
  }, chartId);
}

/** Page point at fractions (fx, fy) of the chart pane. */
export async function at(page, fx, fy, chartId = 'chart-1') {
  const b = await paneBox(page, chartId);
  return { x: Math.round(b.left + b.width * fx), y: Math.round(b.top + b.height * fy) };
}

/** Press, move in steps, release: a real drag. */
export async function drag(page, a, b, steps = 8) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
  await frames(page, 2);
}

export async function click(page, p) {
  await page.mouse.click(p.x, p.y);
  await frames(page, 2);
}

export async function pickTool(page, tool) {
  await page.locator(`#drawing-toolbar [data-tool="${tool}"]`).click();
  await expect(page.locator(`#drawing-toolbar [data-tool="${tool}"]`)).toHaveAttribute('aria-pressed', 'true');
}

export async function drawings(page, chartId = 'chart-1') {
  return page.evaluate((chartId) => window.radarApp.drawingStoreFor(chartId).list(), chartId);
}

/** Project a data point to page coordinates through the chart's live scales. */
export async function project(page, point, chartId = 'chart-1') {
  return page.evaluate(({ point, chartId }) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`).getBoundingClientRect();
    const v = window.radarApp.getView(chartId);
    return { x: slot.left + v.timeToX(point.time), y: slot.top + v.priceToY(point.price) };
  }, { point, chartId });
}

/** Data point under a page coordinate. */
export async function unproject(page, p, chartId = 'chart-1') {
  return page.evaluate(({ p, chartId }) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`).getBoundingClientRect();
    const v = window.radarApp.getView(chartId);
    return { time: v.xToTime(p.x - slot.left), price: v.yToPrice(p.y - slot.top) };
  }, { p, chartId });
}

/**
 * Count overlay pixels matching `rgb` (±tol) inside a page-space rect. Only the
 * drawing overlay canvas is read, so candles never count.
 */
export async function overlayPixels(page, rect, { rgb = DRAW, tol = 45, chartId = 'chart-1', anyOpaque = false } = {}) {
  return page.evaluate(({ rect, rgb, tol, chartId, anyOpaque }) => {
    const c = document.querySelector(`#chart-slot-${chartId} canvas.drawing-overlay`);
    const cr = c.getBoundingClientRect();
    const ratio = c.width / cr.width;
    const x0 = Math.max(0, Math.floor((rect.x - cr.left) * ratio));
    const y0 = Math.max(0, Math.floor((rect.y - cr.top) * ratio));
    const x1 = Math.min(c.width, Math.ceil((rect.x + rect.w - cr.left) * ratio));
    const y1 = Math.min(c.height, Math.ceil((rect.y + rect.h - cr.top) * ratio));
    if (x1 <= x0 || y1 <= y0) return 0;
    const d = c.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 60) continue;
      if (anyOpaque) { n += 1; continue; }
      if (Math.abs(d[i] - rgb[0]) <= tol && Math.abs(d[i + 1] - rgb[1]) <= tol && Math.abs(d[i + 2] - rgb[2]) <= tol) n += 1;
    }
    return n;
  }, { rect, rgb, tol, chartId, anyOpaque });
}

/** Rect around a set of page points, padded. */
export function around(points, pad = 8) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) - x + pad, h: Math.max(...ys) - y + pad };
}

/** Pixels along the segment a→b (sampled), i.e. "is a line painted here". */
export async function lineCoverage(page, a, b, { rgb = DRAW, tol = 45, chartId = 'chart-1', samples = 40 } = {}) {
  let hits = 0;
  for (let i = 1; i < samples; i += 1) {
    const t = i / samples;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if ((await overlayPixels(page, { x: p.x - 2, y: p.y - 2, w: 5, h: 5 }, { rgb, tol, chartId })) > 0) hits += 1;
  }
  return hits / (samples - 1);
}

/** Remove every unlocked drawing through the toolbar button and reset history. */
export async function clearDrawings(page) {
  await page.locator('#drawings-clear').click();
  await page.evaluate(() => window.radarApp.history.clear());
  await frames(page, 2);
}
