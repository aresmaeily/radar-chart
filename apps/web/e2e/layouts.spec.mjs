/**
 * D3 — multi-chart layouts on the built app: every layout paints every chart
 * with its own symbol's data, crosshair/time sync, link groups, workspace
 * persistence/export/import and multi-chart drawings. Real clicks, real pixels.
 */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openApp, expectNoErrors, frames, waitReady, slotPixelStats } from './helpers.mjs';
import { at, drag, pickTool, drawings, project, lineCoverage } from './drawing-helpers.mjs';

const LAYOUTS = { '1': 1, '2h': 2, '2v': 2, '3': 3, '4': 4, '6': 6, '8': 8, '12': 12, '16': 16 };

async function chooseLayout(page, layout) {
  await page.locator('#layout-button').click();
  await page.locator(`#layout-${layout}`).click();
  await page.keyboard.press('Escape');
}

async function allPainted(page, count) {
  await page.waitForFunction((n) => {
    const app = window.radarApp;
    const charts = app.getState().charts;
    return charts.length === n && charts.every((c) => c.bars.length > 0 && app.getView(c.id)?.renderedBars.length > 0);
  }, count, { timeout: 30_000 });
  await frames(page, 3);
}

async function chartSummary(page) {
  return page.evaluate(() => window.radarApp.getState().charts.map((c) => ({
    id: c.id, symbol: c.symbol, timeframe: c.timeframe, bars: c.bars.length,
    lastTime: c.bars.at(-1)?.time, lastClose: c.bars.at(-1)?.close, firstClose: c.bars[0]?.close,
    step: c.bars.length > 1 ? c.bars[1].time - c.bars[0].time : null,
  })));
}

test('every layout (1, 2h, 2v, 3, 4, 6, 8, 12, 16) paints every chart with its own symbol data', async ({ page }) => {
  test.setTimeout(120_000);
  const { errors } = await openApp(page);
  const timings = {};
  for (const [layout, count] of Object.entries(LAYOUTS)) {
    const t0 = Date.now();
    await chooseLayout(page, layout);
    await allPainted(page, count);
    timings[layout] = Date.now() - t0;
    await expect(page.locator('#chart-grid')).toHaveClass(new RegExp(`layout-${layout}\\b`));
    await expect(page.locator(`#layout-${layout}`)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#chart-grid .chart-slot')).toHaveCount(count);
    const summary = await chartSummary(page);
    // distinct symbols while the watchlist has enough (12 sample symbols)
    expect(new Set(summary.map((c) => c.symbol)).size, `layout ${layout} symbols`).toBe(Math.min(count, 12));
    // distinct series: a chart's data is its own symbol's, not a copy
    const bySymbol = new Map();
    for (const c of summary) {
      const sig = `${c.firstClose}/${c.lastClose}`;
      if (bySymbol.has(c.symbol)) expect(bySymbol.get(c.symbol)).toBe(sig);
      bySymbol.set(c.symbol, sig);
    }
    expect(new Set(bySymbol.values()).size).toBe(bySymbol.size);
    // no bar dated in the future
    const now = await page.evaluate(() => Date.now());
    for (const c of summary) expect(c.lastTime + c.step, `${layout}/${c.id}`).toBeLessThanOrEqual(now);
    // slots tile the grid without overlap and each one has candle pixels
    const boxes = [];
    for (const c of summary) {
      const box = await page.locator(`#chart-slot-${c.id}`).boundingBox();
      expect(box.width, `${layout}/${c.id} width`).toBeGreaterThan(count >= 12 ? 150 : 250);
      expect(box.height, `${layout}/${c.id} height`).toBeGreaterThan(count >= 12 ? 100 : 180);
      for (const o of boxes) {
        const overlapX = Math.min(box.x + box.width, o.x + o.width) - Math.max(box.x, o.x);
        const overlapY = Math.min(box.y + box.height, o.y + o.height) - Math.max(box.y, o.y);
        expect(overlapX <= 1 || overlapY <= 1, `${layout}: ${c.id} overlaps`).toBe(true);
      }
      boxes.push(box);
      const px = await slotPixelStats(page, `#chart-slot-${c.id}`);
      expect(px.up + px.down, `${layout}/${c.id} candle pixels`).toBeGreaterThan(count >= 12 ? 40 : 150);
    }
  }
  const heap = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
  test.info().annotations.push({ type: 'layout-timings-ms', description: JSON.stringify(timings) });
  test.info().annotations.push({ type: 'heap-mb-after-16', description: String(heap) });
  console.log(`LAYOUT_TIMINGS ${JSON.stringify(timings)} HEAP_MB ${heap}`);
  // performance budget for keeping 12/16: switching to 16 charts paints in < 8 s on this 2-CPU host
  expect(timings['16']).toBeLessThan(8000);
  expectNoErrors(errors);
});

test('shrinking and growing the layout keeps existing charts and their symbols', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '4');
  await allPainted(page, 4);
  const four = await chartSummary(page);
  await chooseLayout(page, '2h');
  await allPainted(page, 2);
  await chooseLayout(page, '4');
  await allPainted(page, 4);
  const again = await chartSummary(page);
  expect(again.slice(0, 2).map((c) => c.symbol)).toEqual(four.slice(0, 2).map((c) => c.symbol));
  expectNoErrors(errors);
});

test('crosshair sync: hovering one chart draws the crosshair on the others (pixels), and stops when disabled', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '2h');
  await allPainted(page, 2);
  // give chart-2 the same timeframe so the times align bar-for-bar
  const stripHash = async (chartId, x) => page.evaluate(({ chartId, x }) => {
    const slot = document.querySelector(`#chart-slot-${chartId}`);
    const sr = slot.getBoundingClientRect();
    let h = 0;
    let n = 0;
    for (const c of slot.querySelectorAll('canvas')) {
      if (c.classList.contains('drawing-overlay') || !c.width) continue;
      const cr = c.getBoundingClientRect();
      const ratio = c.width / cr.width;
      const cx = Math.round((sr.left + x - cr.left) * ratio);
      if (cx < 1 || cx >= c.width - 1) continue;
      const d = c.getContext('2d').getImageData(cx - 1, 0, 3, c.height).data;
      for (let i = 0; i < d.length; i += 1) h = (h * 31 + d[i]) >>> 0;
      n += d.length;
    }
    return `${h}:${n}`;
  }, { chartId, x });
  const p = await at(page, 0.5, 0.5, 'chart-1');
  const target = await page.evaluate((px) => {
    const s1 = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
    const v1 = window.radarApp.getView('chart-1');
    const v2 = window.radarApp.getView('chart-2');
    const time = v1.renderedBars[v1.nearestBarIndex(v1.xToTime(px.x - s1.left))].time;
    const bar2 = v2.renderedBars[v2.nearestBarIndex(time)];
    return { x2: v2.timeToX(bar2.time) };
  }, p);
  await page.mouse.move(10, 10);
  await frames(page, 2);
  const before = await stripHash('chart-2', target.x2);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await frames(page, 3);
  const during = await stripHash('chart-2', target.x2);
  expect(during).not.toBe(before);
  // status bar shows the crosshair bar
  await expect(page.locator('#status-crosshair')).not.toHaveText('');
  // disable crosshair sync from the layout menu
  await page.mouse.move(10, 10);
  await page.locator('#layout-button').click();
  await page.locator('#sync-crosshair').uncheck();
  await page.keyboard.press('Escape');
  await frames(page, 2);
  const off0 = await stripHash('chart-2', target.x2);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await frames(page, 3);
  expect(await stripHash('chart-2', target.x2)).toBe(off0);
  expectNoErrors(errors);
});

test('time sync: panning one chart scrolls the others to the same time range', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '2v');
  await allPainted(page, 2);
  const range = (id) => page.evaluate((id) => window.radarApp.getView(id).chart.timeScale().getVisibleRange(), id);
  const a = await at(page, 0.5, 0.8, 'chart-1');
  await drag(page, a, { x: a.x + 300, y: a.y }, 10);
  await frames(page, 4);
  const r1 = await range('chart-1');
  const r2 = await range('chart-2');
  expect(Math.abs(r1.from - r2.from)).toBeLessThanOrEqual(86400 * 2);
  expect(Math.abs(r1.to - r2.to)).toBeLessThanOrEqual(86400 * 2);
  // with time sync off, chart-2 stays put
  await page.locator('#layout-button').click();
  await page.locator('#sync-time-range').uncheck();
  await page.keyboard.press('Escape');
  const before2 = await range('chart-2');
  await drag(page, a, { x: a.x + 300, y: a.y }, 10);
  await frames(page, 4);
  expect(await range('chart-2')).toEqual(before2);
  expect((await range('chart-1')).from).toBeLessThan(r1.from);
  expectNoErrors(errors);
});

test('link groups: joining a group adopts its symbol; a symbol or timeframe change follows the group only', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '4');
  await allPainted(page, 4);
  const start = await chartSummary(page);
  const link = async (chartId, channel, group) => {
    await page.locator(`#chart-slot-${chartId}`).click({ position: { x: 30, y: 60 } });
    await page.locator('#layout-button').click();
    await page.locator(`#link-${channel}`).selectOption(group);
    await page.keyboard.press('Escape');
  };
  await link('chart-1', 'symbol', 'A');
  await link('chart-2', 'symbol', 'A');
  await page.waitForFunction(() => window.radarApp.getState().charts[1].symbol === window.radarApp.getState().charts[0].symbol);
  let s = await chartSummary(page);
  expect(s[1].symbol).toBe(start[0].symbol);
  await expect(page.locator('#chart-slot-chart-2 .legend-link')).toHaveText('A');
  // choose a symbol on chart-1 through the search box: chart-2 follows, 3 and 4 don't
  await page.locator('#chart-slot-chart-1').click({ position: { x: 30, y: 60 } });
  await page.locator('#symbol-search').fill('ذوب');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.radarApp.getState().charts[1].symbol === 'ذوب' && window.radarApp.getView('chart-2').renderedBars.length > 0);
  s = await chartSummary(page);
  expect(s.map((c) => c.symbol)).toEqual(['ذوب', 'ذوب', start[2].symbol, start[3].symbol]);
  expect(s[0].lastClose).toBe(s[1].lastClose);
  // timeframe link group B on charts 3 and 4
  await link('chart-3', 'timeframe', 'B');
  await link('chart-4', 'timeframe', 'B');
  await page.locator('#chart-slot-chart-3').click({ position: { x: 30, y: 60 } });
  await page.locator('#timeframe-quick [data-tf="1h"]').click();
  await page.waitForFunction(() => window.radarApp.getState().charts[3].timeframe === '1h' && window.radarApp.getState().charts[3].bars.length > 0);
  await allPainted(page, 4);
  s = await chartSummary(page);
  expect(s.map((c) => c.timeframe)).toEqual(['1D', '1D', '1h', '1h']);
  expect(s[2].step).toBe(3600000);
  expectNoErrors(errors);
});

test('workspace: restored on reload, exported as JSON, imported after a reset', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '3');
  await allPainted(page, 3);
  await page.locator('#chart-slot-chart-2').click({ position: { x: 30, y: 60 } });
  await page.evaluate(() => window.radarApp.dispatch({ type: 'chart/set-type', chartType: 'line' }));
  await page.evaluate(() => window.radarApp.dispatch({ type: 'indicator/add', chartId: 'chart-3', indicatorId: 'RSI' }));
  await page.evaluate(() => window.radarApp.persist());
  const before = await chartSummary(page);
  await page.reload();
  await waitReady(page);
  await allPainted(page, 3);
  const after = await chartSummary(page);
  expect(after.map((c) => [c.id, c.symbol, c.timeframe])).toEqual(before.map((c) => [c.id, c.symbol, c.timeframe]));
  expect(await page.evaluate(() => window.radarApp.getState().charts.map((c) => [c.chartType, c.indicators.map((i) => i.id)]))).toEqual([['candlestick', []], ['line', []], ['candlestick', ['RSI']]]);
  for (const c of after) expect((await slotPixelStats(page, `#chart-slot-${c.id}`)).nonBackground).toBeGreaterThan(500);

  await page.locator('#layout-button').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#workspace-export').click()]);
  const text = await readFile(await download.path(), 'utf8');
  const doc = JSON.parse(text);
  expect(doc.schemaVersion).toBe(3);
  expect(doc.layout).toBe('3');
  expect(doc.charts.map((c) => c.symbol)).toEqual(before.map((c) => c.symbol));

  await page.locator('#reset-button').click();
  await waitReady(page);
  expect(await page.evaluate(() => window.radarApp.getState().layout)).toBe('1');
  await page.locator('#workspace-import-input').setInputFiles({ name: 'ws.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await allPainted(page, 3);
  const imported = await chartSummary(page);
  expect(imported.map((c) => c.symbol)).toEqual(before.map((c) => c.symbol));
  await expect(page.locator('#toast')).toContainText('میزکار وارد شد');
  // a broken workspace is refused with a typed message and the current one stays
  await page.locator('#workspace-import-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"schemaVersion":3,"layout":"5"}') });
  await expect(page.locator('#toast')).toContainText('میزکار نامعتبر');
  expect(await page.evaluate(() => window.radarApp.getState().layout)).toBe('3');
  expectNoErrors(errors);
});

test('multi-chart drawings: a drawing on one chart appears on every chart showing that symbol', async ({ page }) => {
  const { errors } = await openApp(page);
  await chooseLayout(page, '2h');
  await allPainted(page, 2);
  // put chart-2 on chart-1's symbol
  const sym = await page.evaluate(() => window.radarApp.getState().charts[0].symbol);
  await page.locator('#chart-slot-chart-2').click({ position: { x: 30, y: 60 } });
  await page.evaluate((s) => window.radarApp.chooseSymbol(s), sym);
  await allPainted(page, 2);
  await page.locator('#chart-slot-chart-1').click({ position: { x: 30, y: 60 } });
  await pickTool(page, 'trend-line');
  const a = await at(page, 0.3, 0.6, 'chart-1');
  const b = await at(page, 0.7, 0.4, 'chart-1');
  await drag(page, a, b);
  const d = (await drawings(page, 'chart-1'))[0];
  expect((await drawings(page, 'chart-2')).map((x) => x.id)).toEqual([d.id]);
  await frames(page, 3);
  const a2 = await project(page, d.points[0], 'chart-2');
  const b2 = await project(page, d.points[1], 'chart-2');
  expect(await lineCoverage(page, a2, b2, { chartId: 'chart-2' })).toBeGreaterThan(0.85);
  expectNoErrors(errors);
});
