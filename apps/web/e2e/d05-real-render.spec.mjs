/**
 * D05 — real-browser rendering verification (Agent 6, wave 4).
 *
 * Runs the SHIPPED build (global-setup builds dist/ and serves it) in headless
 * Chromium and checks what is actually painted, not the DOM:
 *   - pixels are read back from the library's canvases (getImageData);
 *   - axis and crosshair label TEXT is the text the library painted, captured
 *     by a pass-through fillText probe (e2e/d05-text-probe.mjs) together with
 *     its painted position;
 *   - expected values come from the app's own series data (window.radarApp
 *     test API: view.renderedBars, view.priceSeries.priceToCoordinate, the
 *     time scale) and the app's own formatters (/src/jalali.js).
 *
 * Determinism: fixed clock (page.clock.setFixedTime), the seeded synthetic feed
 * (?source=synthetic, seed 20240501, series end 2026-12-10), clean storage,
 * viewport 1440x900 @1x, timezone Asia/Tehran.
 *
 * Screenshots go to the test output folder; with UPDATE_SCREENSHOTS=1 they are
 * written to docs/qa/evidence/d05/ (the committed evidence set).
 *
 * Environment label: Linux headless Chromium (SwiftShader). This is NOT
 * Windows or Android acceptance.
 */
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, expectNoErrors, slotPixelStats, frames } from './helpers.mjs';
import { installTextProbe } from './d05-text-probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EVIDENCE = resolve(HERE, '../../../docs/qa/evidence/d05');
const FIXED_NOW = new Date('2026-12-15T09:00:00+03:30');
const APP_PATH = '/index.html?source=synthetic';

async function boot(page) {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript(installTextProbe);
  const { errors } = await openApp(page, { path: APP_PATH });
  await frames(page, 3);
  return errors;
}

async function shot(page, testInfo, name, target = null) {
  const path = process.env.UPDATE_SCREENSHOTS === '1' ? resolve(EVIDENCE, `${name}.png`) : testInfo.outputPath(`${name}.png`);
  mkdirSync(dirname(path), { recursive: true });
  await (target ?? page).screenshot({ path });
  return path;
}

/**
 * Everything the checks need from one chart slot, read in the page:
 * canvas geometry (pane, price axis, time axis; main + top layer each), the
 * painted label texts, the visible logical range, bar spacing and the series.
 */
async function snapshot(page, chartId = 'chart-1') {
  return page.evaluate((chartId) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const view = window.radarApp.getView(chartId);
    const ts = view.chart.timeScale();
    const all = [...slot.querySelectorAll('canvas')].filter((c) => !c.classList.contains('drawing-overlay') && c.width > 0);
    const rect = (c) => { const r = c.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, cw: c.width, ch: c.height }; };
    const area = (c) => c.width * c.height;
    const paneCanvas = [...all].sort((a, b) => area(b) - area(a))[0];
    const pr = paneCanvas.getBoundingClientRect();
    const isPane = (c) => { const r = c.getBoundingClientRect(); return Math.abs(r.left - pr.left) < 1 && Math.abs(r.top - pr.top) < 1 && Math.abs(r.width - pr.width) < 1 && Math.abs(r.height - pr.height) < 1; };
    const isPriceAxis = (c) => { const r = c.getBoundingClientRect(); return r.left >= pr.right - 1 && Math.abs(r.top - pr.top) < 1 && Math.abs(r.height - pr.height) < 1; };
    const isTimeAxis = (c) => { const r = c.getBoundingClientRect(); return r.top >= pr.bottom - 1 && Math.abs(r.left - pr.left) < 1 && Math.abs(r.width - pr.width) < 1; };
    const group = (pred) => all.filter(pred);
    const texts = (c) => {
      const r = c.getBoundingClientRect();
      const k = r.width / c.width;
      // painted position in pane-local CSS px (x relative to pane left, y to pane top)
      return window.__d05Texts(c).filter((t) => t.text.trim() !== '').map((t) => ({ text: t.text, x: r.left + t.x * k - pr.left, y: r.top + t.y * k - pr.top }));
    };
    const [paneMain, paneTop] = group(isPane);
    const [priceMain, priceTop] = group(isPriceAxis);
    const [timeMain, timeTop] = group(isTimeAxis);
    const range = ts.getVisibleLogicalRange();
    const bars = view.renderedBars;
    const spacing = ts.logicalToCoordinate(bars.length - 2) !== null && ts.logicalToCoordinate(bars.length - 1) !== null
      ? ts.logicalToCoordinate(bars.length - 1) - ts.logicalToCoordinate(bars.length - 2)
      : null;
    return {
      pane: rect(paneMain), paneSize: view.chart.paneSize(), tsWidth: ts.width(), band: view.priceBandBottom,
      range, spacing, barCount: bars.length,
      firstTime: bars[0]?.time ?? null, lastTime: bars.at(-1)?.time ?? null, lastClose: bars.at(-1)?.close ?? null,
      priceLabels: priceMain ? texts(priceMain) : [], priceCross: priceTop ? texts(priceTop) : [],
      timeLabels: timeMain ? texts(timeMain) : [], timeCross: timeTop ? texts(timeTop) : [],
      hasLayers: Boolean(paneMain && paneTop && priceMain && timeMain),
      canvasSizes: all.map((c) => [c.width, c.height]),
    };
  }, chartId);
}

/** Persian/Arabic-Indic digits and separators → JS number (NaN if none). */
function parseNum(text) {
  const latin = String(text)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[٬,\s]/g, '')
    .replace(/٫/g, '.')
    .replace(/−/g, '-');
  const m = latin.match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

/** Hash of the pane's main canvas pixels (sampled), to prove the image changed. */
async function paneHash(page, chartId = 'chart-1') {
  return page.evaluate((chartId) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const c = [...slot.querySelectorAll('canvas')].filter((x) => !x.classList.contains('drawing-overlay')).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 28) { h ^= d[i] ^ (d[i + 1] << 8) ^ (d[i + 2] << 16); h = Math.imul(h, 16777619) >>> 0; }
    return h;
  }, chartId);
}

/**
 * Candle-coloured ink in the pane canvas column(s) around pane-local x, inside
 * the price band. Rows on the last-price line are ignored (that dashed line
 * spans every column in the last candle's colour). Returns {top, bottom} y.
 */
async function inkColumn(page, x, { chartId = 'chart-1', ignoreY = null } = {}) {
  return page.evaluate(({ chartId, x, ignoreY }) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const view = window.radarApp.getView(chartId);
    const c = [...slot.querySelectorAll('canvas')].filter((k) => !k.classList.contains('drawing-overlay')).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const k = c.width / c.getBoundingClientRect().width;
    const ctx = c.getContext('2d');
    const bandBottom = Math.floor(c.height * view.priceBandBottom);
    const cols = [-1, 0, 1].map((dx) => Math.round((x + dx) * k)).filter((cx) => cx >= 0 && cx < c.width);
    let top = null; let bottom = null;
    const isInk = (r, g, b, a) => a > 100 && ((Math.abs(r - 34) < 30 && Math.abs(g - 171) < 30 && Math.abs(b - 148) < 30) || (Math.abs(r - 242) < 30 && Math.abs(g - 54) < 30 && Math.abs(b - 69) < 30));
    for (const cx of cols) {
      const d = ctx.getImageData(cx, 0, 1, bandBottom).data;
      for (let y = 0; y < bandBottom; y += 1) {
        if (ignoreY !== null && Math.abs(y / k - ignoreY) <= 1.5) continue;
        if (!isInk(d[y * 4], d[y * 4 + 1], d[y * 4 + 2], d[y * 4 + 3])) continue;
        if (top === null || y < top) top = y;
        if (bottom === null || y > bottom) bottom = y;
      }
    }
    return { top: top === null ? null : top / k, bottom: bottom === null ? null : bottom / k };
  }, { chartId, x, ignoreY });
}

/** Bar data + its painted coordinates (pane-local CSS px). */
async function barAt(page, index, chartId = 'chart-1') {
  return page.evaluate(({ index, chartId }) => {
    const view = window.radarApp.getView(chartId);
    const bar = view.renderedBars[index];
    const s = view.priceSeries;
    const ts = view.chart.timeScale();
    return {
      index, ...bar,
      x: ts.timeToCoordinate(Math.floor(bar.time / 1000)),
      yHigh: s.priceToCoordinate(bar.high), yLow: s.priceToCoordinate(bar.low), yClose: s.priceToCoordinate(bar.close),
      pricePerPx: Math.abs(s.coordinateToPrice(100) - s.coordinateToPrice(101)),
    };
  }, { index, chartId });
}

/**
 * Painted time-axis labels must each sit on a bar and read exactly what the
 * app's tick formatter gives for that bar's time.
 */
async function checkTimeAxis(page, snap) {
  const verdicts = await page.evaluate(async ({ labels }) => {
    const { chartFormatters } = await import('/src/jalali.js');
    const prefs = window.radarApp.getPrefs();
    const f = chartFormatters({ calendar: prefs.calendar, digits: prefs.digits, intraday: false });
    const view = window.radarApp.getView('chart-1');
    const ts = view.chart.timeScale();
    return labels.map((l) => {
      const logical = Math.round(ts.coordinateToLogical(l.x));
      const bar = view.renderedBars[logical];
      if (!bar) return { ...l, ok: false, why: `no bar at logical ${logical}` };
      const sec = Math.floor(bar.time / 1000);
      const expected = [0, 1, 2].map((type) => f.tickMarkFormatter(sec, type));
      const bx = ts.timeToCoordinate(sec);
      return { ...l, logical, expected, barX: bx, ok: expected.includes(l.text) && Math.abs(bx - l.x) <= 2 };
    });
  }, { labels: snap.timeLabels });
  return verdicts;
}

/** Painted price-axis labels: value ↔ y consistent with priceToCoordinate. */
async function checkPriceAxis(page, snap) {
  const values = snap.priceLabels.map((l) => ({ ...l, value: parseNum(l.text) })).filter((l) => Number.isFinite(l.value));
  const ys = await page.evaluate((vals) => {
    const s = window.radarApp.getView('chart-1').priceSeries;
    return vals.map((v) => s.priceToCoordinate(v));
  }, values.map((v) => v.value));
  return values.map((v, i) => ({ ...v, expectedY: ys[i], ok: Math.abs(ys[i] - v.y) <= 2.5 }));
}

test.describe('D05 real-browser render (Linux headless Chromium)', () => {
  test('initial paint: candles on canvas, time-axis labels = bar times, price axis covers visible min/max', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const snap = await snapshot(page);
    expect(snap.hasLayers).toBe(true);
    const stats = await slotPixelStats(page, '#chart-slot-chart-1');
    expect(stats.up).toBeGreaterThan(200);
    expect(stats.down).toBeGreaterThan(200);

    // time axis
    expect(snap.timeLabels.length).toBeGreaterThanOrEqual(4);
    const tv = await checkTimeAxis(page, snap);
    expect(tv.filter((v) => !v.ok), JSON.stringify(tv.filter((v) => !v.ok))).toEqual([]);

    // price axis labels ↔ coordinates
    const pv = await checkPriceAxis(page, snap);
    expect(pv.length).toBeGreaterThanOrEqual(5);
    expect(pv.filter((v) => !v.ok), JSON.stringify(pv.filter((v) => !v.ok))).toEqual([]);

    // visible min/max lie inside the painted price band, and the axis labels span them
    const ext = await page.evaluate(() => {
      const view = window.radarApp.getView('chart-1');
      const r = view.chart.timeScale().getVisibleLogicalRange();
      const from = Math.max(0, Math.ceil(r.from)); const to = Math.min(view.renderedBars.length - 1, Math.floor(r.to));
      let hi = -Infinity; let lo = Infinity; let hiIdx = -1; let loIdx = -1;
      for (let i = from; i <= to; i += 1) { const b = view.renderedBars[i]; if (b.high > hi) { hi = b.high; hiIdx = i; } if (b.low < lo) { lo = b.low; loIdx = i; } }
      const s = view.priceSeries;
      return { hi, lo, hiIdx, loIdx, yHi: s.priceToCoordinate(hi), yLo: s.priceToCoordinate(lo), bandPx: view.chart.paneSize().height * view.priceBandBottom };
    });
    expect(ext.yHi).toBeGreaterThanOrEqual(0);
    expect(ext.yLo).toBeLessThanOrEqual(ext.bandPx);
    const labelVals = pv.map((v) => v.value).sort((a, b) => a - b);
    const step = labelVals[1] - labelVals[0];
    expect(labelVals[0]).toBeLessThanOrEqual(ext.lo + step);
    expect(labelVals.at(-1)).toBeGreaterThanOrEqual(ext.hi - step);
    // pixels: the highest wick tops out at y(high), the lowest wick bottoms at y(low)
    const lastY = (await barAt(page, snap.barCount - 1)).yClose;
    const hb = await barAt(page, ext.hiIdx);
    const lb = await barAt(page, ext.loIdx);
    const hInk = await inkColumn(page, hb.x, { ignoreY: lastY });
    const lInk = await inkColumn(page, lb.x, { ignoreY: lastY });
    expect(Math.abs(hInk.top - hb.yHigh), `max-high wick top ${hInk.top} vs y(high) ${hb.yHigh}`).toBeLessThanOrEqual(2);
    expect(Math.abs(lInk.bottom - lb.yLow), `min-low wick bottom ${lInk.bottom} vs y(low) ${lb.yLow}`).toBeLessThanOrEqual(2);

    testInfo.annotations.push({ type: 'd05', description: `time labels ${tv.length} ok; price labels ${pv.length} ok; visible lo/hi ${ext.lo}/${ext.hi}` });
    await shot(page, testInfo, '01-initial-1x1');
    expectNoErrors(errors);
  });

  test('crosshair: painted price/time labels and legend match the hovered bar; pixels at y(high)/y(low)', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const snap = await snapshot(page);
    const from = Math.ceil(snap.range.from); const to = Math.min(snap.barCount - 1, Math.floor(snap.range.to));
    const picks = [from + Math.floor((to - from) * 0.3), from + Math.floor((to - from) * 0.7)];
    for (const [n, idx] of picks.entries()) {
      const bar = await barAt(page, idx);
      await page.mouse.move(snap.pane.left + bar.x, snap.pane.top + bar.yClose);
      await frames(page, 3);
      const s2 = await snapshot(page);
      const expected = await page.evaluate(async (ms) => {
        const { chartFormatters, formatDate } = await import('/src/jalali.js');
        const p = window.radarApp.getPrefs();
        return { axis: chartFormatters({ calendar: p.calendar, digits: p.digits, intraday: false }).timeFormatter(Math.floor(ms / 1000)), status: formatDate(ms, { calendar: p.calendar, digits: p.digits }) };
      }, bar.time);
      // crosshair time label painted on the time axis
      expect(s2.timeCross.length).toBe(1);
      expect(s2.timeCross[0].text).toBe(expected.axis);
      expect(Math.abs(s2.timeCross[0].x - bar.x)).toBeLessThanOrEqual(3);
      // crosshair price label painted on the price axis: value at the pointer y (= y(close))
      const crossPrice = s2.priceCross.map((t) => ({ ...t, v: parseNum(t.text) })).find((t) => Math.abs(t.y - bar.yClose) <= 3);
      expect(crossPrice, JSON.stringify(s2.priceCross)).toBeTruthy();
      expect(Math.abs(crossPrice.v - bar.close)).toBeLessThanOrEqual(bar.pricePerPx * 1.5 + 0.5);
      // legend (OHLC of the hovered bar) and status bar
      const legend = await page.locator('#chart-slot-chart-1 .legend-ohlc .v:not(.chg)').allTextContents();
      expect(legend.map(parseNum)).toEqual([bar.open, bar.high, bar.low, bar.close].map((v) => Math.round(v)));
      const status = await page.locator('#status-crosshair').textContent();
      expect(status).toContain(expected.status);
      expect(parseNum(status.split('·').at(-1))).toBe(Math.round(bar.close));
      // pixels: crosshair lines on the pane's top layer, candle ink at y(high)..y(low)
      const cross = await page.evaluate(({ x, y }) => {
        const slot = document.querySelector('#chart-slot-chart-1');
        const cs = [...slot.querySelectorAll('canvas')].filter((c) => !c.classList.contains('drawing-overlay')).sort((a, b) => b.width * b.height - a.width * a.height);
        const top = cs[1];
        const ctx = top.getContext('2d');
        // the crosshair lines are 1 px dashed; take the best column/row within ±2 px
        let colInk = 0; let rowInk = 0; let colX = null; let rowY = null;
        for (let dx = -2; dx <= 2; dx += 1) {
          const col = ctx.getImageData(Math.round(x) + dx, 0, 1, top.height).data;
          let n = 0; for (let i = 3; i < col.length; i += 4) if (col[i] > 50) n += 1;
          if (n > colInk) { colInk = n; colX = Math.round(x) + dx; }
        }
        for (let dy = -2; dy <= 2; dy += 1) {
          const row = ctx.getImageData(0, Math.round(y) + dy, top.width, 1).data;
          let n = 0; for (let i = 3; i < row.length; i += 4) if (row[i] > 50) n += 1;
          if (n > rowInk) { rowInk = n; rowY = Math.round(y) + dy; }
        }
        return { colInk, rowInk, colX, rowY, h: top.height, w: top.width };
      }, { x: bar.x, y: bar.yClose });
      expect(cross.colInk).toBeGreaterThan(cross.h * 0.25);
      expect(cross.rowInk).toBeGreaterThan(cross.w * 0.25);
      const ink = await inkColumn(page, bar.x, { ignoreY: (await barAt(page, snap.barCount - 1)).yClose });
      expect(Math.abs(ink.top - bar.yHigh), `top ${ink.top} vs ${bar.yHigh}`).toBeLessThanOrEqual(2);
      expect(Math.abs(ink.bottom - bar.yLow), `bottom ${ink.bottom} vs ${bar.yLow}`).toBeLessThanOrEqual(2);
      testInfo.annotations.push({ type: 'd05', description: `bar ${idx} ${expected.axis}: O/H/L/C ${bar.open}/${bar.high}/${bar.low}/${bar.close}; painted time label "${s2.timeCross[0].text}" at x ${s2.timeCross[0].x.toFixed(1)} (bar x ${bar.x.toFixed(1)}); painted price label "${crossPrice.text}" at y ${crossPrice.y.toFixed(1)} (y(close) ${bar.yClose.toFixed(1)}); ink ${ink.top.toFixed(1)}..${ink.bottom.toFixed(1)} vs y(high)..y(low) ${bar.yHigh.toFixed(1)}..${bar.yLow.toFixed(1)}` });
      await shot(page, testInfo, `02-crosshair-${n + 1}`, page.locator('#chart-slot-chart-1'));
    }
    expectNoErrors(errors);
  });

  test('wheel zoom changes the visible logical range, bar spacing and canvas pixels; axes stay consistent', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const s0 = await snapshot(page);
    const h0 = await paneHash(page);
    const cx = s0.pane.left + s0.pane.width / 2; const cy = s0.pane.top + s0.pane.height / 2;
    await page.mouse.move(cx, cy);
    for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, -500); await frames(page, 2); }
    await frames(page, 2);
    const s1 = await snapshot(page);
    const w0 = s0.range.to - s0.range.from; const w1 = s1.range.to - s1.range.from;
    expect(w1).toBeLessThan(w0 * 0.9);
    expect(s1.spacing).toBeGreaterThan(s0.spacing);
    expect(await paneHash(page)).not.toBe(h0);
    expect((await checkTimeAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    expect((await checkPriceAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    await shot(page, testInfo, '03-zoomed-in', page.locator('#chart-slot-chart-1'));
    for (let i = 0; i < 6; i += 1) { await page.mouse.wheel(0, 500); await frames(page, 2); }
    await frames(page, 2);
    const s2 = await snapshot(page);
    expect(s2.range.to - s2.range.from).toBeGreaterThan(w1 * 1.1);
    expect(s2.spacing).toBeLessThan(s1.spacing);
    const stats = await slotPixelStats(page, '#chart-slot-chart-1');
    expect(stats.up + stats.down).toBeGreaterThan(200);
    testInfo.annotations.push({ type: 'd05', description: `range width ${w0.toFixed(1)} → ${w1.toFixed(1)} → ${(s2.range.to - s2.range.from).toFixed(1)} bars; spacing ${s0.spacing.toFixed(2)} → ${s1.spacing.toFixed(2)} → ${s2.spacing.toFixed(2)} px` });
    expectNoErrors(errors);
  });

  test('zoom buttons (on-screen +/− controls) exist and zoom the chart', async ({ page }) => {
    // Expected to fail at this SHA: the toolbar has no zoom-in/zoom-out control
    // (only wheel / pinch through the library). Recorded as a D05 gap; this
    // test turns red (unexpected pass) once such controls ship.
    test.fail(true, 'D05 gap: no on-screen zoom controls in apps/web (wheel only)');
    const errors = await boot(page);
    const zoomIn = page.locator('button[aria-label*="zoom" i], button[title*="zoom" i], button[aria-label*="بزرگ‌نمایی"], button[title*="بزرگ‌نمایی"], button[aria-label*="زوم"], button[title*="زوم"]').first();
    await expect(zoomIn).toBeVisible({ timeout: 2000 });
    const s0 = await snapshot(page);
    await zoomIn.click();
    await frames(page, 3);
    const s1 = await snapshot(page);
    expect(s1.range.to - s1.range.from).toBeLessThan(s0.range.to - s0.range.from);
    expectNoErrors(errors);
  });

  test('drag pan moves the visible range by the dragged distance and repaints', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const s0 = await snapshot(page);
    const h0 = await paneHash(page);
    const cx = s0.pane.left + s0.pane.width / 2; const cy = s0.pane.top + s0.pane.height * 0.4;
    // 300 px in 60 pointer moves of 5 px. The library takes the first pointer
    // move after mousedown as the drag origin (measured: 1 move → 0 px,
    // 2 moves of 150 → 150 px, 60 moves of 5 → 290 px), then tracks 1:1.
    const dx = 300; const steps = 60; const stepPx = dx / steps;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= steps; i += 1) await page.mouse.move(cx + stepPx * i, cy);
    await page.mouse.up();
    await frames(page, 4);
    const s1 = await snapshot(page);
    const shift = s0.range.from - s1.range.from; // dragging right reveals older bars
    const expectedShift = dx / s0.spacing;
    const shiftPx = shift * s0.spacing;
    expect(shiftPx, `shift ${shift} bars = ${shiftPx} px for a ${dx} px drag`).toBeGreaterThanOrEqual(dx - 2 * stepPx - 2);
    expect(shiftPx).toBeLessThanOrEqual(dx + 2);
    expect(Math.abs((s1.range.to - s1.range.from) - (s0.range.to - s0.range.from))).toBeLessThan(0.5); // pan, not zoom
    expect(await paneHash(page)).not.toBe(h0);
    expect((await checkTimeAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    expect((await checkPriceAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    testInfo.annotations.push({ type: 'd05', description: `drag ${dx}px → range.from ${s0.range.from.toFixed(2)} → ${s1.range.from.toFixed(2)} (shift ${shift.toFixed(2)} bars, expected ${expectedShift.toFixed(2)})` });
    await shot(page, testInfo, '04-panned', page.locator('#chart-slot-chart-1'));
    expectNoErrors(errors);
  });

  test('historical navigation: dragging back reaches the earliest bar, which is painted and labelled correctly', async ({ page }, testInfo) => {
    const errors = await boot(page);
    let s = await snapshot(page);
    const cx = s.pane.left + s.pane.width * 0.2; const cy = s.pane.top + s.pane.height * 0.4;
    let drags = 0;
    while (s.range.from > 0 && drags < 40) {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 8; i += 1) await page.mouse.move(cx + (s.pane.width * 0.6 * i) / 8, cy);
      await page.mouse.up();
      await frames(page, 2);
      s = await snapshot(page);
      drags += 1;
    }
    expect(s.range.from).toBeLessThanOrEqual(0);
    const first = await barAt(page, 0);
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.x).toBeLessThanOrEqual(s.pane.width);
    expect(first.time).toBe(s.firstTime);
    const lastY = (await barAt(page, s.barCount - 1)).yClose;
    const ink = await inkColumn(page, first.x, { ignoreY: lastY });
    expect(Math.abs(ink.top - first.yHigh)).toBeLessThanOrEqual(2);
    expect(Math.abs(ink.bottom - first.yLow)).toBeLessThanOrEqual(2);
    // nothing painted left of the first bar (beyond half a bar)
    const leftInk = await inkColumn(page, first.x - Math.max(3, s.spacing * 1.5), { ignoreY: lastY });
    expect(leftInk.top).toBeNull();
    expect((await checkTimeAxis(page, s)).filter((v) => !v.ok)).toEqual([]);
    expect((await checkPriceAxis(page, s)).filter((v) => !v.ok)).toEqual([]);
    // hover the earliest bar: the legend shows its OHLC
    await page.mouse.move(s.pane.left + first.x, s.pane.top + first.yClose);
    await frames(page, 3);
    const legend = await page.locator('#chart-slot-chart-1 .legend-ohlc .v:not(.chg)').allTextContents();
    expect(legend.map(parseNum)).toEqual([first.open, first.high, first.low, first.close].map((v) => Math.round(v)));
    testInfo.annotations.push({ type: 'd05', description: `${drags} drags to reach bar 0 (${new Date(first.time).toISOString().slice(0, 10)})` });
    await shot(page, testInfo, '05-earliest-history', page.locator('#chart-slot-chart-1'));
    expectNoErrors(errors);
  });

  test('go-to-date control exists and moves the chart to the chosen date', async ({ page }) => {
    // Expected to fail at this SHA: apps/web has no go-to-date control.
    test.fail(true, 'D05 gap: no go-to-date control in apps/web');
    const errors = await boot(page);
    const control = page.locator('[id*="goto" i], [id*="go-to" i], [aria-label*="go to date" i], [aria-label*="رفتن به تاریخ"], [title*="رفتن به تاریخ"]').first();
    await expect(control).toBeVisible({ timeout: 2000 });
    expectNoErrors(errors);
  });

  test('window resize changes canvas size and re-renders with consistent axes', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const s0 = await snapshot(page);
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.waitForFunction((w) => window.radarApp.getView('chart-1').chart.timeScale().width() < w - 50, s0.tsWidth);
    await frames(page, 4);
    const s1 = await snapshot(page);
    expect(s1.pane.cw).toBeLessThan(s0.pane.cw);
    expect(s1.pane.ch).toBeLessThan(s0.pane.ch);
    expect(s1.tsWidth).toBe(s1.paneSize.width);
    expect(Math.abs(s1.pane.cw - s1.paneSize.width)).toBeLessThanOrEqual(1);
    const stats = await slotPixelStats(page, '#chart-slot-chart-1');
    expect(stats.up).toBeGreaterThan(100);
    expect(stats.down).toBeGreaterThan(100);
    expect((await checkTimeAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    expect((await checkPriceAxis(page, s1)).filter((v) => !v.ok)).toEqual([]);
    await shot(page, testInfo, '06-resized-1000x700');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction((w) => window.radarApp.getView('chart-1').chart.timeScale().width() >= w - 1, s0.tsWidth);
    await frames(page, 3);
    const s2 = await snapshot(page);
    expect(s2.pane.cw).toBe(s0.pane.cw);
    testInfo.annotations.push({ type: 'd05', description: `pane canvas ${s0.pane.cw}x${s0.pane.ch} → ${s1.pane.cw}x${s1.pane.ch} → ${s2.pane.cw}x${s2.pane.ch}` });
    expectNoErrors(errors);
  });

  test('layout 1 → 4 → 16: every slot paints non-blank candle canvases', async ({ page }, testInfo) => {
    const errors = await boot(page);
    const results = {};
    for (const [layout, n, minEach] of [['1', 1, 200], ['4', 4, 40], ['16', 16, 8]]) {
      if (layout !== '1') {
        await page.click('#layout-button');
        await page.click(`#layout-${layout}`);
        await page.keyboard.press('Escape'); // the layout menu stays open after a choice
      }
      await expect(page.locator('.chart-slot')).toHaveCount(n);
      await page.waitForFunction((n) => {
        const st = window.radarApp.getState();
        return st.charts.length >= n && st.charts.slice(0, n).every((c) => c.bars.length > 0) && st.status === 'ready';
      }, n);
      await frames(page, 4);
      const ids = await page.locator('.chart-slot').evaluateAll((els) => els.map((e) => e.dataset.chartId));
      const per = [];
      for (const id of ids) {
        const st = await slotPixelStats(page, `#chart-slot-${id}`);
        // what the data says this slot must show: visible up and down candles
        const data = await page.evaluate((id) => {
          const v = window.radarApp.getView(id);
          const r = v.chart.timeScale().getVisibleLogicalRange();
          let up = 0; let down = 0;
          for (let i = Math.max(0, Math.ceil(r.from)); i <= Math.min(v.renderedBars.length - 1, Math.floor(r.to)); i += 1) {
            if (v.renderedBars[i].close >= v.renderedBars[i].open) up += 1; else down += 1;
          }
          return { up, down };
        }, id);
        per.push({ id, up: st.up, down: st.down, distinct: st.distinct, dataUp: data.up, dataDown: data.down });
      }
      results[layout] = per;
      for (const p of per) {
        expect(p.dataUp + p.dataDown, `${layout}: ${p.id} visible bars`).toBeGreaterThan(10);
        expect(p.up + p.down, `${layout}: ${p.id} candle ink`).toBeGreaterThan(minEach * 2);
        // each colour is painted exactly when the visible data has candles of that direction
        if (p.dataUp > 0) expect(p.up, `${layout}: ${p.id} up ink (${p.dataUp} up bars)`).toBeGreaterThan(minEach);
        else expect(p.up, `${layout}: ${p.id} no up bars → no up ink`).toBeLessThan(minEach);
        if (p.dataDown > 0) expect(p.down, `${layout}: ${p.id} down ink (${p.dataDown} down bars)`).toBeGreaterThan(minEach);
        else expect(p.down, `${layout}: ${p.id} no down bars → no down ink`).toBeLessThan(minEach);
        expect(p.distinct, `${layout}: ${p.id} distinct colours`).toBeGreaterThan(5);
      }
      await shot(page, testInfo, `07-layout-${layout}`);
    }
    testInfo.annotations.push({ type: 'd05', description: JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.map((p) => p.up + p.down)]))) });
    expectNoErrors(errors);
  });
});
