/**
 * D10 — detachable chart windows, in a real Chromium with a real popup window
 * (window.open + BroadcastChannel). Every check reads the live app state of
 * both windows or real canvas pixels; gestures are real mouse input.
 */
import { test, expect } from '@playwright/test';
import { openApp, waitReady } from './helpers.mjs';

async function chartOf(page, chartId) {
  return page.evaluate((id) => {
    const c = window.radarApp.getState().charts.find((x) => x.id === id);
    return c ? { id: c.id, symbol: c.symbol, timeframe: c.timeframe, chartType: c.chartType, index: window.radarApp.getState().charts.indexOf(c) } : null;
  }, chartId);
}

async function detachVia(page, chartId) {
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.locator(`#chart-slot-${chartId} > .d10-detach-btn`).click(),
  ]);
  await popup.waitForLoadState('domcontentloaded');
  await waitReady(popup);
  await expect(page.locator(`#chart-slot-${chartId} > .d10-placeholder`)).toBeVisible();
  return popup;
}

async function canvasHash(page, selector) {
  return page.evaluate((sel) => {
    let h = 0;
    for (const c of document.querySelectorAll(`${sel} canvas`)) {
      if (!c.width || !c.height) continue;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13 + d[i + 3]) >>> 0;
    }
    return h;
  }, selector);
}

test.describe('D10 detachable windows (web)', () => {
  test('detach keeps the chart id and slot, child shows the same chart with painted pixels', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2 && window.radarApp.getState().status === 'ready');
    const before = await chartOf(page, 'chart-1');
    const popup = await detachVia(page, 'chart-1');
    const child = await popup.evaluate(() => ({
      ids: window.radarApp.getState().charts.map((c) => c.id),
      symbol: window.radarApp.getState().charts[0].symbol,
      timeframe: window.radarApp.getState().charts[0].timeframe,
      detached: document.documentElement.classList.contains('radar-detached'),
      mode: window.radarDetach.mode,
    }));
    expect(child.ids).toEqual(['chart-1']);
    expect(child.symbol).toBe(before.symbol);
    expect(child.timeframe).toBe(before.timeframe);
    expect(child.detached).toBe(true);
    expect(child.mode).toBe('child');
    // the child paints a real chart
    const painted = await popup.evaluate(() => {
      let n = 0;
      for (const c of document.querySelectorAll('#chart-slot-chart-1 canvas')) {
        if (!c.width) continue;
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < d.length; i += 16) if (d[i]) n += 1;
      }
      return n;
    });
    expect(painted).toBeGreaterThan(1000);
    // the main keeps the chart in the same slot
    expect(await chartOf(page, 'chart-1')).toEqual(before);
    expect(await page.evaluate(() => window.radarDetach.host.list())).toEqual(['chart-1']);
    // the child must not have written the main workspace
    const ws = await page.evaluate(() => JSON.parse(localStorage.getItem('radar-chart:workspace')));
    expect(ws.charts.map((c) => c.id)).toEqual(['chart-1', 'chart-2']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('radar-chart:detached:v1')))).toEqual({ version: 1, charts: ['chart-1'] });
    await popup.close();
    expect(errors).toEqual([]);
  });

  test('symbol, timeframe and chart type sync both ways', async ({ page }) => {
    await openApp(page);
    const popup = await detachVia(page, 'chart-1');
    const symbols = await page.evaluate(() => window.radarApp.getState().symbols.map((s) => s.id));
    const current = (await chartOf(page, 'chart-1')).symbol;
    const target = symbols.find((s) => s !== current);
    // child → main
    await popup.evaluate((s) => window.radarApp.chooseSymbol(s), target);
    await expect.poll(() => chartOf(page, 'chart-1').then((c) => c.symbol)).toBe(target);
    await popup.evaluate(() => window.radarApp.setTimeframe('1h'));
    await expect.poll(() => chartOf(page, 'chart-1').then((c) => c.timeframe)).toBe('1h');
    // main → child
    await page.evaluate(() => window.radarApp.d10.setChart('chart-1', { timeframe: '4h', chartType: 'line' }));
    await expect.poll(() => popup.evaluate(() => window.radarApp.getState().charts[0].timeframe)).toBe('4h');
    await expect.poll(() => popup.evaluate(() => window.radarApp.getState().charts[0].chartType)).toBe('line');
    await expect(page.locator('#chart-slot-chart-1 .d10-placeholder-text')).toContainText('4h');
    // the child reloads its own bars for the new timeframe
    await expect.poll(() => popup.evaluate(() => window.radarApp.getState().charts[0].bars.length)).toBeGreaterThan(10);
    await popup.close();
  });

  test('drawings made with the mouse in the child appear in the main and vice versa', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2);
    const symbol = (await chartOf(page, 'chart-1')).symbol;
    // chart-2 in the main shows the same symbol, so it shares chart-1's drawings
    await page.evaluate((s) => window.radarApp.d10.setChart('chart-2', { symbol: s }), symbol);
    await page.waitForFunction(() => window.radarApp.getView('chart-2')?.renderedBars?.length > 0 && window.radarApp.getState().status === 'ready');
    const popup = await detachVia(page, 'chart-1');
    await popup.evaluate(() => window.radarApp.setTool('horizontal-line'));
    const box = await popup.evaluate(() => {
      const r = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
      const s = window.radarApp.getView('chart-1').chart.paneSize();
      return { x: r.left + s.width * 0.5, y: r.top + s.height * 0.4 };
    });
    await popup.mouse.click(box.x, box.y);
    await expect.poll(() => popup.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list().length)).toBe(1);
    await expect.poll(() => page.evaluate(() => window.radarApp.drawingStoreFor('chart-2').list().length)).toBe(1);
    const childDrawing = await popup.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list()[0]);
    const mainDrawing = await page.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list()[0]);
    expect(mainDrawing).toEqual(childDrawing);
    // persisted by the main window (the workspace owner)
    const saved = await page.evaluate((s) => JSON.parse(localStorage.getItem('radar-chart:workspace')).drawingsBySymbol[s]?.length ?? 0, symbol);
    expect(saved).toBe(1);
    // main → child: a vertical line drawn with the mouse in the main's chart-2
    await page.evaluate(() => window.radarApp.setTool('vertical-line'));
    const mb = await page.evaluate(() => {
      const r = document.querySelector('#chart-slot-chart-2').getBoundingClientRect();
      const s = window.radarApp.getView('chart-2').chart.paneSize();
      return { x: r.left + s.width * 0.3, y: r.top + s.height * 0.5 };
    });
    await page.mouse.click(mb.x, mb.y);
    await expect.poll(() => popup.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list().map((d) => d.type).sort().join())).toBe('horizontal-line,vertical-line');
    // undo in the main removes its line in both windows; the child's line stays
    await page.evaluate(() => window.radarApp.undo());
    await expect.poll(() => popup.evaluate(() => window.radarApp.drawingStoreFor('chart-1').list().map((d) => d.type).join())).toBe('horizontal-line');
    expect(await page.evaluate(() => window.radarApp.drawingStoreFor('chart-2').list().map((d) => d.type).join())).toBe('horizontal-line');
    await popup.close();
  });

  test('crosshair and visible time range follow between windows', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2 && window.radarApp.getView('chart-2')?.renderedBars?.length > 0);
    const popup = await detachVia(page, 'chart-1');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const quiet = await canvasHash(page, '#chart-slot-chart-2');
    const p = await popup.evaluate(() => {
      const r = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
      const s = window.radarApp.getView('chart-1').chart.paneSize();
      return { x: r.left + s.width * 0.6, y: r.top + s.height * 0.5, w: s.width };
    });
    await popup.mouse.move(p.x - 40, p.y);
    await popup.mouse.move(p.x, p.y, { steps: 5 });
    // the crosshair drawn in chart-2 of the main window changes its pixels
    await expect.poll(() => canvasHash(page, '#chart-slot-chart-2'), { timeout: 5000 }).not.toBe(quiet);
    // pan the child with a real drag → the main's chart-2 shows the same time range
    await popup.mouse.down();
    await popup.mouse.move(p.x + 200, p.y, { steps: 10 });
    await popup.mouse.up();
    const childRange = await popup.evaluate(() => window.radarApp.getView('chart-1').chart.timeScale().getVisibleRange());
    await expect.poll(async () => {
      const r = await page.evaluate(() => window.radarApp.getView('chart-2').chart.timeScale().getVisibleRange());
      return r && Math.abs(r.from - childRange.from) <= 86400 * 2 && Math.abs(r.to - childRange.to) <= 86400 * 2;
    }, { timeout: 5000 }).toBe(true);
    await popup.close();
  });

  test('closing the child reattaches the chart in its slot; it can be detached again; the main button returns it too', async ({ page }) => {
    const { errors } = await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2);
    const before = await chartOf(page, 'chart-2');
    const popup = await detachVia(page, 'chart-2');
    await popup.close();
    await expect(page.locator('#chart-slot-chart-2 > .d10-placeholder')).toHaveCount(0);
    expect(await page.evaluate(() => window.radarDetach.host.list())).toEqual([]);
    expect(await chartOf(page, 'chart-2')).toEqual(before);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('radar-chart:detached:v1')))).toEqual({ version: 1, charts: [] });
    // reopen
    const again = await detachVia(page, 'chart-2');
    expect(await again.evaluate(() => window.radarApp.getState().charts[0].id)).toBe('chart-2');
    // the main's "return here" closes the child
    const closed = again.waitForEvent('close');
    await page.locator('#chart-slot-chart-2 .d10-reattach-btn').click();
    await closed;
    await expect(page.locator('#chart-slot-chart-2 > .d10-placeholder')).toHaveCount(0);
    // the child's own return button
    const third = await detachVia(page, 'chart-2');
    const closed3 = third.waitForEvent('close');
    // The button closes its own window, so the click can lose the race with the page closing
    // ("Target page … has been closed"). Only that error is tolerated; the close and the
    // reattach are still asserted.
    await third.locator('#chart-slot-chart-2 > .d10-return-btn').click({ noWaitAfter: true })
      .catch((error) => { if (!/has been closed/.test(String(error?.message))) throw error; });
    await closed3;
    await expect(page.locator('#chart-slot-chart-2 > .d10-placeholder')).toHaveCount(0);
    // the main window resized: the reattached chart fills its slot
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForTimeout(200);
    const fit = await page.evaluate(() => {
      const slot = document.querySelector('#chart-slot-chart-2').getBoundingClientRect();
      const s = window.radarApp.getView('chart-2').chart.paneSize();
      return { slotW: slot.width, paneW: s.width };
    });
    expect(Math.abs(fit.slotW - fit.paneW)).toBeLessThan(120);
    expect(errors).toEqual([]);
  });

  test('child window resize re-lays out the chart', async ({ page }) => {
    await openApp(page);
    const popup = await detachVia(page, 'chart-1');
    await popup.setViewportSize({ width: 1000, height: 600 });
    await expect.poll(() => popup.evaluate(() => window.radarApp.getView('chart-1').chart.paneSize().width)).toBeLessThan(1000);
    const small = await popup.evaluate(() => window.radarApp.getView('chart-1').chart.paneSize().width);
    await popup.setViewportSize({ width: 1700, height: 900 });
    await expect.poll(() => popup.evaluate(() => window.radarApp.getView('chart-1').chart.paneSize().width)).toBeGreaterThan(small + 200);
    await popup.close();
  });

  test('a crashed child is detected by the heartbeat watchdog and the chart returns to its slot', async ({ page, context }) => {
    test.setTimeout(40_000);
    await openApp(page);
    const popup = await detachVia(page, 'chart-1');
    const crashed = popup.waitForEvent('crash');
    const cdp = await context.newCDPSession(popup);
    cdp.send('Page.crash').catch(() => {}); // the renderer dies; this call never answers
    await crashed;
    // the main window lives in another renderer process (noopener) and keeps working
    expect(await page.evaluate(() => window.radarApp.getState().status)).toBe('ready');
    await expect(page.locator('#chart-slot-chart-1 > .d10-placeholder')).toHaveCount(0, { timeout: 15_000 });
    const log = await page.evaluate(() => window.radarDetach.host.log.map((e) => `${e.event}:${e.detail}`));
    expect(log).toContain('reattached:unresponsive');
  });

  test('detached list is restored on the next launch of the main window', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2);
    const popup = await detachVia(page, 'chart-2');
    // reload the main window (relaunch): the old child is told to close, the list survives, the chart reopens detached
    const oldClosed = popup.waitForEvent('close');
    const next = page.waitForEvent('popup');
    await page.reload();
    await oldClosed;
    const reopened = await next;
    await waitReady(page);
    await waitReady(reopened);
    await expect(page.locator('#chart-slot-chart-2 > .d10-placeholder')).toBeVisible();
    expect(await reopened.evaluate(() => window.radarApp.getState().charts[0].id)).toBe('chart-2');
    await reopened.close();
  });

  test('a chart removed from the layout closes its child', async ({ page }) => {
    await openApp(page);
    await page.evaluate(() => document.getElementById('layout-2h').click());
    await page.waitForFunction(() => window.radarApp.getState().charts.length === 2);
    const popup = await detachVia(page, 'chart-2');
    const closed = popup.waitForEvent('close');
    await page.evaluate(() => document.getElementById('layout-1').click());
    await closed;
    expect(await page.evaluate(() => window.radarDetach.host.list())).toEqual([]);
    expect(await page.evaluate(() => window.radarDetach.host.log.at(-1))).toMatchObject({ event: 'reattached', chartId: 'chart-2', detail: 'chart-removed-from-layout' });
  });
});
