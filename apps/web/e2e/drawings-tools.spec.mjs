/**
 * D4 — every drawing tool, built with real mouse gestures on the built app.
 *
 * For each tool: pick it in the left toolbar, perform the gesture a user would
 * (press-drag-release, clicks, or typing into the in-page text editor), then
 * check (1) the store holds exactly one drawing of that type whose anchors are
 * the data points under the mouse, and (2) the overlay canvas actually painted
 * the drawing's colour where the drawing is — and nothing was there before.
 */
import { test, expect } from '@playwright/test';
import { openApp, expectNoErrors, frames } from './helpers.mjs';
import { at, drag, click, pickTool, drawings, project, unproject, overlayPixels, around, lineCoverage, clearDrawings, DRAW } from './drawing-helpers.mjs';

const A = [0.30, 0.62];
const B = [0.62, 0.30];
const C = [0.78, 0.55];

async function expectAnchorsUnderMouse(page, d, pagePoints) {
  for (let i = 0; i < pagePoints.length; i += 1) {
    const back = await project(page, d.points[i]);
    expect(Math.abs(back.x - pagePoints[i].x), `${d.type} anchor ${i} x`).toBeLessThanOrEqual(1);
    expect(Math.abs(back.y - pagePoints[i].y), `${d.type} anchor ${i} y`).toBeLessThanOrEqual(1);
  }
}

test.describe('every tool draws with a real mouse gesture and paints pixels', () => {
  let ctx;
  test.beforeEach(async ({ page }) => {
    ctx = await openApp(page);
    // the magnet would move anchors to OHLC; this suite checks raw anchors
    expect(await page.evaluate(() => window.radarApp.getPrefs().magnet)).toBe(false);
  });
  test.afterEach(() => expectNoErrors(ctx.errors));

  for (const tool of ['trend-line', 'ray', 'extended-line', 'arrow', 'rectangle', 'ellipse', 'fibonacci', 'measure']) {
    test(`${tool}: press-drag-release`, async ({ page }) => {
      const a = await at(page, ...A);
      const b = await at(page, ...B);
      const box = around([a, b], 6);
      expect(await overlayPixels(page, box, { anyOpaque: true })).toBe(0);
      await pickTool(page, tool);
      await drag(page, a, b);
      const list = await drawings(page);
      expect(list.map((d) => d.type)).toEqual([tool]);
      await expectAnchorsUnderMouse(page, list[0], [a, b]);
      // the tool returns to the cursor after a drawing is finished
      expect(await page.evaluate(() => window.radarApp.getTool())).toBe('cursor');
      if (tool === 'measure') {
        // measure paints up/down tinted box with a label; count either colour
        const blue = await overlayPixels(page, box, { rgb: [41, 98, 255] });
        const red = await overlayPixels(page, box, { rgb: [242, 54, 69] });
        expect(blue + red).toBeGreaterThan(200);
      } else if (['trend-line', 'ray', 'extended-line', 'arrow'].includes(tool)) {
        expect(await lineCoverage(page, a, b)).toBeGreaterThan(0.9);
        if (tool === 'ray' || tool === 'extended-line') {
          // extends past b in the a→b direction
          const past = { x: b.x + (b.x - a.x) * 0.3, y: b.y + (b.y - a.y) * 0.3 };
          expect(await lineCoverage(page, b, past)).toBeGreaterThan(0.8);
        }
        if (tool === 'extended-line') {
          const before = { x: a.x - (b.x - a.x) * 0.3, y: a.y - (b.y - a.y) * 0.3 };
          expect(await lineCoverage(page, before, a)).toBeGreaterThan(0.8);
        }
        if (tool === 'trend-line' || tool === 'arrow') {
          const past = { x: b.x + 40, y: b.y + (b.y - a.y) / (b.x - a.x) * 40 };
          expect(await lineCoverage(page, { x: b.x + 10, y: b.y + (b.y - a.y) / (b.x - a.x) * 10 }, past)).toBeLessThan(0.1);
        }
      } else {
        expect(await overlayPixels(page, box)).toBeGreaterThan(150);
      }
    });
  }

  for (const tool of ['parallel-channel', 'triangle', 'fib-extension']) {
    test(`${tool}: drag the first two anchors, click the third`, async ({ page }) => {
      const a = await at(page, ...A);
      const b = await at(page, ...B);
      const c = await at(page, ...C);
      await pickTool(page, tool);
      await drag(page, a, b);
      expect(await drawings(page)).toEqual([]); // still waiting for the third anchor
      await page.mouse.move(c.x, c.y, { steps: 4 });
      await frames(page, 2);
      // the preview follows the pointer before the third click
      expect(await overlayPixels(page, around([a, b, c]), { rgb: [41, 98, 255] })).toBeGreaterThan(50);
      await click(page, c);
      const list = await drawings(page);
      expect(list.map((d) => d.type)).toEqual([tool]);
      await expectAnchorsUnderMouse(page, list[0], [a, b, c]);
      expect(await lineCoverage(page, a, b)).toBeGreaterThan(0.85);
      if (tool === 'triangle') expect(await lineCoverage(page, b, c)).toBeGreaterThan(0.85);
    });
  }

  test('parallel-channel and fib retracement also build with three/two plain clicks', async ({ page }) => {
    const a = await at(page, ...A);
    const b = await at(page, ...B);
    const c = await at(page, ...C);
    await pickTool(page, 'fibonacci');
    await click(page, a);
    await click(page, b);
    await pickTool(page, 'parallel-channel');
    await click(page, a);
    await click(page, b);
    await click(page, c);
    expect((await drawings(page)).map((d) => d.type)).toEqual(['fibonacci', 'parallel-channel']);
  });

  for (const tool of ['horizontal-line', 'horizontal-ray', 'vertical-line', 'price-label']) {
    test(`${tool}: one click`, async ({ page }) => {
      const p = await at(page, 0.5, 0.45);
      const pane = await at(page, 0, 0);
      const far = await at(page, 0.98, 0.98);
      await pickTool(page, tool);
      await click(page, p);
      const list = await drawings(page);
      expect(list.map((d) => d.type)).toEqual([tool]);
      await expectAnchorsUnderMouse(page, list[0], [p]);
      if (tool === 'horizontal-line') {
        expect(await lineCoverage(page, { x: pane.x + 4, y: p.y }, { x: far.x, y: p.y })).toBeGreaterThan(0.95);
        // a price-axis label exists at the drawing's real price (not null)
        const lines = await page.evaluate(() => window.radarApp.getView('chart-1').priceLines.map((l) => l.options().price));
        expect(lines).toHaveLength(1);
        expect(lines[0]).toBeCloseTo(list[0].points[0].price, 6);
      } else if (tool === 'horizontal-ray') {
        expect(await lineCoverage(page, p, { x: far.x, y: p.y })).toBeGreaterThan(0.95);
        expect(await lineCoverage(page, { x: pane.x + 4, y: p.y }, { x: p.x - 10, y: p.y })).toBeLessThan(0.05);
      } else if (tool === 'vertical-line') {
        expect(await lineCoverage(page, { x: p.x, y: pane.y + 4 }, { x: p.x, y: far.y })).toBeGreaterThan(0.95);
      } else {
        expect(await overlayPixels(page, { x: p.x, y: p.y - 26, w: 90, h: 30 })).toBeGreaterThan(300);
      }
    });
  }

  test('brush: press-drag-release records the stroke', async ({ page }) => {
    const pts = [await at(page, 0.3, 0.5), await at(page, 0.4, 0.35), await at(page, 0.5, 0.6), await at(page, 0.6, 0.4)];
    await pickTool(page, 'brush');
    await page.mouse.move(pts[0].x, pts[0].y);
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y, { steps: 6 });
    await page.mouse.up();
    await frames(page, 2);
    const list = await drawings(page);
    expect(list.map((d) => d.type)).toEqual(['brush']);
    expect(list[0].points.length).toBeGreaterThan(8);
    for (let i = 1; i < pts.length; i += 1) expect(await lineCoverage(page, pts[i - 1], pts[i], { samples: 12 })).toBeGreaterThan(0.75);
  });

  test('text: in-page editor (no window.prompt), Persian text, edit by double click', async ({ page }) => {
    page.on('dialog', () => { throw new Error('a native dialog opened'); });
    const p = await at(page, 0.45, 0.4);
    await pickTool(page, 'text');
    await click(page, p);
    const editor = page.locator('#chart-slot-chart-1 input.text-editor');
    await expect(editor).toBeFocused();
    await page.keyboard.type('حمایت مهم');
    await page.keyboard.press('Enter');
    await expect(editor).toHaveCount(0);
    let list = await drawings(page);
    expect(list.map((d) => [d.type, d.text])).toEqual([['text', 'حمایت مهم']]);
    const box = { x: p.x, y: p.y - 22, w: 110, h: 26 };
    expect(await overlayPixels(page, box)).toBeGreaterThan(40);
    // double-click edits in place
    await page.mouse.dblclick(p.x + 20, p.y - 8);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('حمایت مهم');
    await editor.fill('مقاومت');
    await page.keyboard.press('Enter');
    list = await drawings(page);
    expect(list.map((d) => d.text)).toEqual(['مقاومت']);
    // Escape cancels a new text without creating anything
    await pickTool(page, 'text');
    await click(page, await at(page, 0.6, 0.6));
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    expect((await drawings(page)).length).toBe(1);
  });

  test('a drag never pans the chart while a tool is active; Escape cancels a half-built drawing', async ({ page }) => {
    const before = await page.evaluate(() => window.radarApp.getView('chart-1').chart.timeScale().getVisibleLogicalRange());
    await pickTool(page, 'trend-line');
    await drag(page, await at(page, 0.2, 0.5), await at(page, 0.7, 0.5));
    const after = await page.evaluate(() => window.radarApp.getView('chart-1').chart.timeScale().getVisibleLogicalRange());
    expect(after.from).toBeCloseTo(before.from, 3);
    await pickTool(page, 'triangle');
    await click(page, await at(page, 0.3, 0.3));
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.radarApp.getTool())).toBe('cursor');
    expect((await drawings(page)).map((d) => d.type)).toEqual(['trend-line']);
    await clearDrawings(page);
    expect(await drawings(page)).toEqual([]);
  });
});
