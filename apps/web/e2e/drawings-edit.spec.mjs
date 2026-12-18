/**
 * D4 — editing, history, coordinate stability and persistence of drawings,
 * through the real mouse/keyboard on the built app, verified on overlay pixels.
 */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openApp, expectNoErrors, frames, waitReady } from './helpers.mjs';
import { at, drag, click, pickTool, drawings, project, overlayPixels, around, lineCoverage, DRAW } from './drawing-helpers.mjs';

async function trendLine(page, fa = [0.3, 0.6], fb = [0.6, 0.35]) {
  const a = await at(page, ...fa);
  const b = await at(page, ...fb);
  await pickTool(page, 'trend-line');
  await drag(page, a, b);
  const list = await drawings(page);
  return { a, b, d: list.at(-1) };
}

const ctxBtn = (page, action) => page.locator(`#chart-slot-chart-1 .drawing-ctx [data-action="${action}"]`);

test.describe('drawing editing', () => {
  let ctx;
  test.beforeEach(async ({ page }) => { ctx = await openApp(page); });
  test.afterEach(() => expectNoErrors(ctx.errors));

  test('select by click, move by dragging the body, reshape by dragging a handle', async ({ page }) => {
    const { a, b, d } = await trendLine(page);
    await click(page, await at(page, 0.9, 0.9)); // deselect on empty space
    expect((await page.evaluate(() => window.radarApp.getSelection())).ids).toEqual([]);
    await expect(page.locator('#chart-slot-chart-1 .drawing-ctx')).toBeHidden();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    await click(page, mid);
    expect((await page.evaluate(() => window.radarApp.getSelection())).ids).toEqual([d.id]);
    await expect(page.locator('#chart-slot-chart-1 .drawing-ctx')).toBeVisible();
    // handles are painted white at the anchors when selected
    expect(await overlayPixels(page, { x: a.x - 3, y: a.y - 3, w: 7, h: 7 }, { rgb: [255, 255, 255], tol: 10 })).toBeGreaterThan(5);

    // body drag moves both anchors by the same data delta
    const range0 = await page.evaluate(() => window.radarApp.getView('chart-1').chart.timeScale().getVisibleLogicalRange());
    await drag(page, mid, { x: mid.x + 60, y: mid.y + 40 });
    const range1 = await page.evaluate(() => window.radarApp.getView('chart-1').chart.timeScale().getVisibleLogicalRange());
    expect(range1.from).toBeCloseTo(range0.from, 3); // the chart did not pan
    const moved = (await drawings(page))[0];
    const a2 = await project(page, moved.points[0]);
    const b2 = await project(page, moved.points[1]);
    expect(a2.x - a.x).toBeGreaterThan(50);
    expect(b2.x - b.x).toBeGreaterThan(50);
    expect(Math.abs((a2.y - a.y) - 40)).toBeLessThan(3);
    expect(await lineCoverage(page, a2, b2)).toBeGreaterThan(0.9);
    expect(await lineCoverage(page, a, b)).toBeLessThan(0.15); // old place is clear

    // handle drag moves one anchor only
    const target = await at(page, 0.75, 0.2);
    await drag(page, b2, target);
    const reshaped = (await drawings(page))[0];
    const a3 = await project(page, reshaped.points[0]);
    const b3 = await project(page, reshaped.points[1]);
    expect(Math.hypot(a3.x - a2.x, a3.y - a2.y)).toBeLessThan(2);
    expect(Math.hypot(b3.x - target.x, b3.y - target.y)).toBeLessThan(1);
    // two drags = two undo steps
    await page.keyboard.press('Control+z');
    const undone = (await drawings(page))[0];
    expect(Math.hypot((await project(page, undone.points[1])).x - b2.x, (await project(page, undone.points[1])).y - b2.y)).toBeLessThan(2);
  });

  test('context bar: lock, hide, clone, colour, delete; Delete key; object tree', async ({ page }) => {
    const { a, b, d } = await trendLine(page);
    await expect(ctxBtn(page, 'lock')).toBeVisible();
    // lock: dragging does not move it, delete is refused
    await ctxBtn(page, 'lock').click();
    expect((await drawings(page))[0].locked).toBe(true);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    await drag(page, mid, { x: mid.x + 50, y: mid.y });
    expect((await drawings(page))[0].points).toEqual(d.points);
    await page.keyboard.press('Delete');
    expect((await drawings(page)).length).toBe(1);
    await expect(page.locator('#toast')).toContainText('قفل');
    await ctxBtn(page, 'lock').click();
    expect((await drawings(page))[0].locked).toBe(false);

    // colour change repaints in the new colour
    await ctxBtn(page, 'color').evaluate((input) => { input.value = '#ff9800'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    await frames(page, 2);
    expect(await lineCoverage(page, a, b, { rgb: [255, 152, 0], tol: 40 })).toBeGreaterThan(0.9);

    // clone: a second drawing, offset in time, selected
    await ctxBtn(page, 'clone').click();
    let list = await drawings(page);
    expect(list.length).toBe(2);
    expect(list[1].points[0].time).toBeGreaterThan(list[0].points[0].time);
    expect(list[1].points[0].price).toBeCloseTo(list[0].points[0].price, 6);
    expect((await page.evaluate(() => window.radarApp.getSelection())).ids).toEqual([list[1].id]);

    // hide: not painted, but kept; object tree shows it and can show it again
    await ctxBtn(page, 'hide').click();
    list = await drawings(page);
    expect(list[1].hidden).toBe(true);
    const c0 = await project(page, list[1].points[0]);
    const c1 = await project(page, list[1].points[1]);
    expect(await lineCoverage(page, c0, c1, { rgb: [255, 152, 0], tol: 40 })).toBeLessThan(0.5);
    await page.locator('#tab-objects').click();
    await expect(page.locator('#object-tree li.obj')).toHaveCount(2);
    await page.locator(`#object-tree li[data-drawing-id="${list[1].id}"] [data-action="visibility"]`).click();
    expect((await drawings(page))[1].hidden).toBe(false);

    // Delete key removes the selection; object-tree delete removes the other
    await page.locator(`#object-tree li[data-drawing-id="${list[1].id}"] .obj-name`).click();
    await page.locator('#chart-slot-chart-1').focus();
    await page.keyboard.press('Delete');
    expect((await drawings(page)).map((x) => x.id)).toEqual([list[0].id]);
    await page.locator(`#object-tree li[data-drawing-id="${list[0].id}"] [data-action="delete"]`).click();
    expect(await drawings(page)).toEqual([]);
    await frames(page, 2);
    expect(await overlayPixels(page, around([a, b]), { anyOpaque: true })).toBe(0);
  });

  test('group with Shift+click: grouped drawings select and move together; ungroup', async ({ page }) => {
    const one = await trendLine(page, [0.2, 0.6], [0.4, 0.4]);
    const two = await trendLine(page, [0.55, 0.6], [0.75, 0.4]);
    await click(page, await at(page, 0.9, 0.95));
    await click(page, { x: (one.a.x + one.b.x) / 2, y: (one.a.y + one.b.y) / 2 });
    await page.keyboard.down('Shift');
    await click(page, { x: (two.a.x + two.b.x) / 2, y: (two.a.y + two.b.y) / 2 });
    await page.keyboard.up('Shift');
    expect((await page.evaluate(() => window.radarApp.getSelection())).ids.length).toBe(2);
    await ctxBtn(page, 'group').click();
    const grouped = await drawings(page);
    expect(grouped[0].groupId).toBeTruthy();
    expect(grouped[1].groupId).toBe(grouped[0].groupId);
    // clicking one selects both; dragging moves both
    await click(page, await at(page, 0.9, 0.95));
    const m1 = { x: (one.a.x + one.b.x) / 2, y: (one.a.y + one.b.y) / 2 };
    await click(page, m1);
    expect((await page.evaluate(() => window.radarApp.getSelection())).ids.length).toBe(2);
    await drag(page, m1, { x: m1.x, y: m1.y + 50 });
    const after = await drawings(page);
    for (let i = 0; i < 2; i += 1) expect(after[i].points[0].price).toBeLessThan(grouped[i].points[0].price);
    await ctxBtn(page, 'ungroup').click();
    expect((await drawings(page)).every((x) => x.groupId === null)).toBe(true);
  });

  test('magnet snaps anchors to the nearest bar OHLC', async ({ page }) => {
    await page.locator('#magnet-toggle').click();
    await expect(page.locator('#magnet-toggle')).toHaveAttribute('aria-pressed', 'true');
    const a = await at(page, 0.5, 0.5);
    await pickTool(page, 'horizontal-line');
    await click(page, a);
    const d = (await drawings(page))[0];
    const snapped = await page.evaluate(({ time, price }) => {
      const v = window.radarApp.getView('chart-1');
      const bar = v.renderedBars[v.nearestBarIndex(time)];
      return { barTime: bar.time, ohlc: [bar.open, bar.high, bar.low, bar.close], price, time };
    }, d.points[0]);
    expect(snapped.time).toBe(snapped.barTime);
    // the price is one of OHLC when within the magnet radius, otherwise left as is
    const onOhlc = snapped.ohlc.some((v) => Math.abs(v - snapped.price) < 1e-9);
    const py = await project(page, d.points[0]);
    expect(onOhlc || Math.abs(py.y - a.y) < 1).toBe(true);
  });

  test('undo/redo: toolbar buttons, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; tool shortcuts', async ({ page }) => {
    await expect(page.locator('#undo-button')).toBeDisabled();
    await page.keyboard.press('Alt+t');
    expect(await page.evaluate(() => window.radarApp.getTool())).toBe('trend-line');
    await page.keyboard.press('Escape');
    for (const [key, tool] of [['Alt+h', 'horizontal-line'], ['Alt+v', 'vertical-line'], ['Alt+f', 'fibonacci'], ['Alt+Shift+R', 'rectangle'], ['Alt+j', 'horizontal-ray']]) {
      await page.keyboard.press(key);
      expect(await page.evaluate(() => window.radarApp.getTool()), key).toBe(tool);
    }
    await page.keyboard.press('Escape');
    const { a, b } = await trendLine(page);
    await pickTool(page, 'horizontal-line');
    await click(page, await at(page, 0.5, 0.8));
    expect((await drawings(page)).length).toBe(2);
    await page.locator('#undo-button').click();
    expect((await drawings(page)).length).toBe(1);
    await page.keyboard.press('Control+z');
    expect((await drawings(page)).length).toBe(0);
    expect(await lineCoverage(page, a, b)).toBeLessThan(0.05);
    await expect(page.locator('#undo-button')).toBeDisabled();
    await page.keyboard.press('Control+y');
    expect((await drawings(page)).length).toBe(1);
    expect(await lineCoverage(page, a, b)).toBeGreaterThan(0.9);
    await page.keyboard.press('Control+Shift+z');
    expect((await drawings(page)).length).toBe(2);
    await page.locator('#undo-button').click();
    await page.locator('#redo-button').click();
    expect((await drawings(page)).length).toBe(2);
  });
});

test.describe('coordinate stability', () => {
  let ctx;
  test.beforeEach(async ({ page }) => { ctx = await openApp(page); });
  test.afterEach(() => expectNoErrors(ctx.errors));

  async function expectAnchoredAndPainted(page, d, label) {
    const now = (await drawings(page)).find((x) => x.id === d.id);
    expect(now.points, `${label}: data anchors unchanged`).toEqual(d.points);
    const a = await project(page, d.points[0]);
    const b = await project(page, d.points[1]);
    // project → pixel → back gives the same time/price (to a bar-fraction)
    const back = await page.evaluate(({ a, time }) => {
      const slot = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
      const v = window.radarApp.getView('chart-1');
      return Math.abs(v.xToTime(a.x - slot.left) - time) / v.barStep();
    }, { a, time: d.points[0].time });
    expect(back, `${label}: x maps back to the anchor time`).toBeLessThan(0.6);
    const pane = await page.evaluate(() => window.radarApp.getView('chart-1').chart.paneSize());
    const slot = await page.locator('#chart-slot-chart-1').boundingBox();
    const inside = (p) => p.x > slot.x + 2 && p.x < slot.x + pane.width - 2 && p.y > slot.y + 2 && p.y < slot.y + pane.height - 2;
    if (inside(a) && inside(b)) expect(await lineCoverage(page, a, b), `${label}: painted where projected`).toBeGreaterThan(0.85);
    return { a, b };
  }

  test('zoom (wheel), pan (drag), resize, layout change and timeframe change keep the drawing on its time/price', async ({ page }) => {
    const { a, b, d } = await trendLine(page, [0.35, 0.6], [0.6, 0.4]);
    await click(page, await at(page, 0.95, 0.95));
    const p0 = await expectAnchoredAndPainted(page, d, 'initial');

    // zoom in with the wheel around the centre
    const centre = await at(page, 0.5, 0.5);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.wheel(0, -400);
    await frames(page, 3);
    const p1 = await expectAnchoredAndPainted(page, d, 'zoom');
    expect(Math.abs((p1.b.x - p1.a.x) - (p0.b.x - p0.a.x))).toBeGreaterThan(10); // zoom actually changed scale

    // pan by dragging empty chart space
    const empty = await at(page, 0.5, 0.9);
    await drag(page, empty, { x: empty.x - 120, y: empty.y });
    await frames(page, 3);
    const p2 = await expectAnchoredAndPainted(page, d, 'pan');
    expect(Math.abs(p2.a.x - p1.a.x)).toBeGreaterThan(60);

    // resize the window
    await page.setViewportSize({ width: 1100, height: 760 });
    await frames(page, 4);
    await expectAnchoredAndPainted(page, d, 'resize');
    await page.setViewportSize({ width: 1440, height: 900 });
    await frames(page, 4);

    // timeframe change 1D → 1W → 1D: the anchor time stays inside the same week bar
    await page.locator('#timeframe-quick [data-tf="1W"]').click();
    await page.waitForFunction(() => window.radarApp.getView('chart-1').renderedBars.length > 0 && window.radarApp.getState().charts[0].timeframe === '1W');
    await frames(page, 3);
    const weekly = await page.evaluate((time) => {
      const v = window.radarApp.getView('chart-1');
      const i = v.nearestBarIndex(time);
      return { step: v.barStep(), dist: Math.abs(v.renderedBars[i].time - time) };
    }, d.points[0].time);
    expect(weekly.step).toBe(7 * 86400000);
    expect(weekly.dist).toBeLessThanOrEqual(7 * 86400000);
    await page.evaluate((time) => {
      const v = window.radarApp.getView('chart-1');
      const i = v.nearestBarIndex(time);
      v.chart.timeScale().setVisibleLogicalRange({ from: i - 40, to: i + 40 });
    }, d.points[0].time);
    await frames(page, 3);
    await expectAnchoredAndPainted(page, d, 'weekly');
    await page.locator('#timeframe-quick [data-tf="1D"]').click();
    await page.waitForFunction(() => window.radarApp.getState().charts[0].timeframe === '1D');
    await frames(page, 3);
    expect((await drawings(page))[0].points).toEqual(d.points);
  });
});

test.describe('drawing persistence', () => {
  test('per-symbol library: drawings follow the symbol, survive reload and are painted after it', async ({ page }) => {
    const { errors } = await openApp(page);
    const { a, b, d } = await trendLine(page);
    await click(page, await at(page, 0.95, 0.95));
    expect(await lineCoverage(page, a, b)).toBeGreaterThan(0.9);
    await page.evaluate(() => window.radarApp.chooseSymbol('فولاد'));
    await page.waitForFunction(() => window.radarApp.getState().charts[0].symbol === 'فولاد' && window.radarApp.getView('chart-1').renderedBars.length > 0);
    await frames(page, 3);
    expect(await drawings(page)).toEqual([]);
    expect(await overlayPixels(page, around([a, b]))).toBe(0);
    await page.evaluate(() => window.radarApp.chooseSymbol('TEST'));
    await page.waitForFunction(() => window.radarApp.getState().charts[0].symbol === 'TEST');
    await frames(page, 3);
    expect((await drawings(page)).map((x) => x.id)).toEqual([d.id]);

    await page.reload();
    await waitReady(page);
    await frames(page, 3);
    const after = await drawings(page);
    expect(after.map((x) => [x.id, x.type])).toEqual([[d.id, 'trend-line']]);
    expect(after[0].points).toEqual(d.points);
    const a2 = await project(page, after[0].points[0]);
    const b2 = await project(page, after[0].points[1]);
    // QA defect "trend lines saved but never drawn": the reloaded line is painted
    expect(await lineCoverage(page, a2, b2)).toBeGreaterThan(0.9);
    expectNoErrors(errors);
  });

  test('JSON export downloads the drawings; import restores and paints them', async ({ page }) => {
    const { errors } = await openApp(page);
    const { a, b } = await trendLine(page);
    await pickTool(page, 'rectangle');
    await drag(page, await at(page, 0.7, 0.7), await at(page, 0.85, 0.8));
    await page.locator('#tab-objects').click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#drawings-export').click()]);
    const path = await download.path();
    const text = await readFile(path, 'utf8');
    const doc = JSON.parse(text);
    expect(doc.kind).toBe('radar-chart/drawings');
    expect(doc.symbol).toBe('TEST');
    expect(doc.drawings.map((x) => x.type)).toEqual(['trend-line', 'rectangle']);
    await page.locator('#drawings-clear').click();
    expect(await drawings(page)).toEqual([]);
    await page.locator('#drawings-import-input').setInputFiles({ name: 'd.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.waitForFunction(() => window.radarApp.drawingStoreFor('chart-1').list().length === 2);
    await frames(page, 3);
    expect(await lineCoverage(page, a, b)).toBeGreaterThan(0.9);
    await expect(page.locator('#toast')).toContainText('وارد شد');
    // a broken file is refused with a message, nothing changes
    await page.locator('#drawings-import-input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"kind":"nope"}') });
    await expect(page.locator('#toast')).toContainText('not a RADAR CHART drawings document');
    expect((await drawings(page)).length).toBe(2);
    expectNoErrors(errors);
  });

  test('a saved workspace with a derived chart type reloads without "Value is null"', async ({ page }) => {
    const { errors } = await openApp(page);
    await trendLine(page);
    for (const type of ['renko', 'range', 'line-break', 'kagi', 'point-and-figure']) {
      await page.evaluate((t) => window.radarApp.dispatch({ type: 'chart/set-type', chartType: t }), type);
      await page.evaluate(() => window.radarApp.persist());
      await page.reload();
      await waitReady(page);
      await frames(page, 3);
      const info = await page.evaluate(() => ({ type: window.radarApp.getState().charts[0].chartType, n: window.radarApp.getView('chart-1').renderedBars.length }));
      expect(info.type).toBe(type);
      expect(info.n).toBeGreaterThan(5);
    }
    expectNoErrors(errors);
  });
});
