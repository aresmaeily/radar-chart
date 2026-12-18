/**
 * Item 2 — every chart type renders real, type-specific pixels; derived
 * constructions are labelled display-only; oscillators and volume sit in their
 * own bands. Types are chosen through the real chart-type menu.
 */
import { test, expect } from '@playwright/test';
import { openApp, countColor, frames, slotBox, expectNoErrors, UP, DOWN, BLUE } from './helpers.mjs';

async function pick(page, type) {
  await page.locator('#chart-type-button').click();
  await page.locator(`#chart-type-menu [data-type="${type}"]`).click();
  await frames(page, 3);
}

async function priceRect(page) {
  const box = await slotBox(page);
  // price band only: above the volume band, left of the price axis
  return { x: 0, y: 30, w: Math.round(box.width - 70), h: Math.round((box.height - 28) * 0.78) };
}

test('standard types: candles, hollow, volume candles, OHLC, line, area, baseline, Heikin-Ashi', async ({ page }) => {
  const { errors } = await openApp(page);
  const rect = await priceRect(page);
  const results = {};
  for (const type of ['candlestick', 'hollow-candles', 'volume-candles', 'ohlc-bars', 'line', 'area', 'baseline', 'heikin-ashi']) {
    await pick(page, type);
    const series = await page.evaluate(() => {
      const v = window.radarApp.getView('chart-1');
      return { kind: v.series[0].kind, style: v.lastRender.style };
    });
    results[type] = {
      ...series,
      up: await countColor(page, 'chart-1', UP, { rect, tol: 20 }),
      down: await countColor(page, 'chart-1', DOWN, { rect, tol: 20 }),
      blue: await countColor(page, 'chart-1', BLUE, { rect, tol: 25 }),
    };
  }
  const r = results;
  expect(r.candlestick.kind).toBe('Candlestick');
  expect(r.candlestick.up).toBeGreaterThan(500);
  expect(r.candlestick.down).toBeGreaterThan(500);
  // hollow: rising bodies are outlines only, so far fewer up-coloured pixels
  expect(r['hollow-candles'].up).toBeLessThan(r.candlestick.up * 0.8);
  expect(r['hollow-candles'].up).toBeGreaterThan(100);
  expect(r['volume-candles'].kind).toBe('Custom');
  expect(r['volume-candles'].up + r['volume-candles'].down).toBeGreaterThan(400);
  expect(r['ohlc-bars'].kind).toBe('Bar');
  expect(r['ohlc-bars'].up).toBeGreaterThan(100);
  expect(r['ohlc-bars'].up).toBeLessThan(r.candlestick.up);
  for (const t of ['line', 'area']) {
    expect(r[t].blue, t).toBeGreaterThan(300);
    expect(r[t].up, t).toBeLessThan(50);
  }
  expect(r.area.blue).toBeGreaterThan(r.line.blue); // the fill adds blue pixels
  expect(r.baseline.kind).toBe('Baseline');
  expect(r.baseline.up + r.baseline.down).toBeGreaterThan(300);
  expect(r['heikin-ashi'].style).toBe('heikin-ashi');
  expect(r['heikin-ashi'].up).toBeGreaterThan(300);
  expectNoErrors(errors);
});

test('derived constructions render from chart-core and say they are display-only', async ({ page }) => {
  const { errors } = await openApp(page);
  const rect = await priceRect(page);
  for (const type of ['renko', 'range', 'line-break', 'kagi', 'point-and-figure']) {
    await pick(page, type);
    const info = await page.evaluate(() => {
      const v = window.radarApp.getView('chart-1');
      const t = v.renderedBars.map((b) => b.time);
      return { derived: v.lastRender.derived, bars: v.renderedBars.length, ascending: t.every((x, i) => i === 0 || x > t[i - 1]) };
    });
    expect(info.derived, type).toBe(true);
    expect(info.bars, type).toBeGreaterThan(5);
    expect(info.ascending, type).toBe(true);
    await expect(page.locator('#chart-slot-chart-1 .legend-note')).toContainText('فقط نمایش');
    const painted = (await countColor(page, 'chart-1', UP, { rect, tol: 20 })) + (await countColor(page, 'chart-1', DOWN, { rect, tol: 20 })) + (await countColor(page, 'chart-1', BLUE, { rect, tol: 25 }));
    expect(painted, type).toBeGreaterThan(150);
  }
  expectNoErrors(errors);
});

test('volume and oscillator panes occupy separate vertical bands', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.evaluate(() => {
    window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'RSI' });
    window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'STOCHASTIC' });
    window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'EMA' });
  });
  await frames(page, 3);
  const layout = await page.evaluate(() => window.radarApp.getView('chart-1').paneLayout);
  expect(layout.map((b) => b.id)).toEqual(['price', 'volume', 'pane-1', 'pane-2']);
  const box = await slotBox(page);
  const h = box.height - 28;
  // the oscillator bands are painted (palette colours) and separated by the overlay line
  for (const band of layout.filter((b) => b.id.startsWith('pane'))) {
    const rect = { x: 0, y: Math.round(band.top * h) + 4, w: Math.round(box.width - 70), h: Math.round((band.bottom - band.top) * h) - 8 };
    const blue = await countColor(page, 'chart-1', BLUE, { rect, tol: 25 });
    const orange = await countColor(page, 'chart-1', [255, 152, 0], { rect, tol: 25 });
    expect(blue + orange, band.id).toBeGreaterThan(40);
  }
  // no candle pixels leak into the oscillator bands
  const oscRect = { x: 0, y: Math.round(layout[2].top * h) + 4, w: Math.round(box.width - 70), h: Math.round((1 - layout[2].top) * h) - 8 };
  expect(await countColor(page, 'chart-1', UP, { rect: oscRect, tol: 6 })).toBeLessThan(20);
  expectNoErrors(errors);
});
