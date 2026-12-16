/**
 * D7 — bar replay on the built app: pick the start bar with the mouse,
 * play/pause, step ±1 (buttons and Shift+arrows), all nine speeds (timed with
 * Playwright's fake clock), seek, multi-chart sync, the typed refusal for
 * non-backtrackable constructions, and the no-future-bar guarantee checked on
 * data AND on pixels after every step.
 */
import { test, expect } from '@playwright/test';
import { openApp, expectNoErrors, frames, countColor, UP, DOWN } from './helpers.mjs';
import { at } from './drawing-helpers.mjs';

const SPEEDS = ['0.25x', '0.5x', '1x', '1.5x', '2x', '3x', '5x', '7x', '10x'];

async function replayState(page) {
  return page.evaluate(() => {
    const s = window.radarApp.replay.getState();
    return { active: s.active, phase: s.phase, cursor: s.cursor, total: s.total, speed: s.speed, refusal: s.refusal, lastTime: s.visibleBars.at(-1)?.time ?? null, events: s.events.map((e) => e.type) };
  });
}

/**
 * The no-future guarantee for every chart on screen: the data each chart was
 * given ends at or before the replay clock, and no candle pixel is painted to
 * the right of the newest visible bar.
 */
async function expectNoFuture(page, label) {
  const info = await page.evaluate(() => {
    const app = window.radarApp;
    const s = app.replay.getState();
    const tfMs = (tf) => ({ '1D': 86400000, '1W': 604800000, '1h': 3600000, '4h': 14400000 })[tf];
    const charts = app.getState().charts.map((c) => {
      const v = app.getView(c.id);
      const last = v.renderedBars.at(-1);
      const slot = document.querySelector(`#chart-slot-${c.id}`).getBoundingClientRect();
      return { id: c.id, tf: c.timeframe, step: tfMs(c.timeframe), lastTime: last.time, priceLineY: v.priceToY(last.close), fullLast: c.bars.at(-1).time, lastX: v.timeToX(last.time), spacing: v.timeToX(last.time) - v.timeToX(v.renderedBars.at(-2).time), pane: v.chart.paneSize(), slot: { x: slot.left, y: slot.top } };
    });
    return { charts, replayLast: s.visibleBars.at(-1).time };
  });
  for (const c of info.charts) {
    expect(c.fullLast, `${label} ${c.id}: the chart holds bars beyond the replay point`).toBeGreaterThan(info.replayLast);
    expect(c.lastTime + c.step, `${label} ${c.id}: no bar after the replay clock`).toBeLessThanOrEqual(info.replayLast + 86400000);
    if (c.lastX !== null && c.lastX + c.spacing * 1.5 < c.pane.width - 2) {
      // The last-price line runs across the whole pane in the candle colour by
      // design; leave a 3 px band around it out of the "future" region.
      const x = Math.ceil(c.lastX + c.spacing * 1.5);
      const w = Math.floor(c.pane.width - x);
      const bottom = Math.floor(c.pane.height * 0.78);
      const ly = Math.round(c.priceLineY);
      const rects = [{ x, y: 0, w, h: Math.max(0, ly - 3) }, { x, y: ly + 4, w, h: Math.max(0, bottom - ly - 4) }].filter((r) => r.h > 0);
      let future = 0;
      for (const rect of rects) future += (await countColor(page, c.id, UP, { rect, tol: 20 })) + (await countColor(page, c.id, DOWN, { rect, tol: 20 }));
      expect(future, `${label} ${c.id}: candle pixels right of the replay bar`).toBe(0);
      // and the newest bar itself is painted (the chart is not just blank)
      const here = { x: Math.max(0, Math.floor(c.lastX - c.spacing * 8)), y: 0, w: Math.ceil(c.spacing * 9), h: Math.floor(c.pane.height * 0.78) };
      const present = (await countColor(page, c.id, UP, { rect: here, tol: 20 })) + (await countColor(page, c.id, DOWN, { rect: here, tol: 20 }));
      expect(present, `${label} ${c.id}: recent replay bars painted`).toBeGreaterThan(10);
    }
  }
}

test('pick the start bar with the mouse, step ±1 with buttons and Shift+arrows, play/pause, seek', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.locator('#replay-button').click();
  await expect(page.locator('#replay-bar')).toBeVisible();
  await expect(page.locator('#replay-pick')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#replay-status')).toContainText('کلیک');
  const p = await at(page, 0.4, 0.5);
  const expected = await page.evaluate((px) => {
    const slot = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
    const v = window.radarApp.getView('chart-1');
    const i = v.nearestBarIndex(v.xToTime(px.x - slot.left));
    return { index: i, time: v.renderedBars[i].time, total: v.renderedBars.length };
  }, p);
  await page.mouse.move(p.x, p.y);
  await frames(page, 2);
  await page.mouse.click(p.x, p.y);
  await frames(page, 3);
  let s = await replayState(page);
  expect(s.active).toBe(true);
  expect(s.cursor).toBe(expected.index);
  expect(s.lastTime).toBe(expected.time);
  expect(s.total).toBe(expected.total);
  expect(await page.evaluate(() => window.radarApp.getView('chart-1').renderedBars.length)).toBe(expected.index + 1);
  await expectNoFuture(page, 'after pick');

  await page.locator('#replay-forward').click();
  await frames(page, 2);
  expect((await replayState(page)).cursor).toBe(expected.index + 1);
  await expectNoFuture(page, 'step +1');
  await page.locator('#replay-back').click();
  await frames(page, 2);
  expect((await replayState(page)).cursor).toBe(expected.index);
  await page.locator('body').click({ position: { x: 5, y: 5 } }); // focus outside inputs
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  expect((await replayState(page)).cursor).toBe(expected.index + 2);
  await page.keyboard.press('Shift+ArrowLeft');
  expect((await replayState(page)).cursor).toBe(expected.index + 1);
  await frames(page, 2);
  await expectNoFuture(page, 'shift arrows');

  // play at 10x for ~1.2 s, then pause: the cursor advanced and stays
  await page.locator('#replay-speed').selectOption('10x');
  const c0 = (await replayState(page)).cursor;
  await page.locator('#replay-toggle').click();
  await expect(page.locator('#replay-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1200);
  await page.locator('#replay-toggle').click();
  s = await replayState(page);
  expect(s.phase).toBe('paused');
  expect(s.cursor - c0).toBeGreaterThanOrEqual(5);
  expect(s.cursor - c0).toBeLessThanOrEqual(16);
  await page.waitForTimeout(400);
  expect((await replayState(page)).cursor).toBe(s.cursor);
  await frames(page, 2);
  await expectNoFuture(page, 'after play');
  // space toggles play when focus is not on a button
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press(' ');
  expect((await replayState(page)).phase).toBe('playing');
  await page.keyboard.press(' ');
  expect((await replayState(page)).phase).toBe('paused');

  // seek forward and backward with the range slider
  const target = s.cursor + 40;
  await page.locator('#replay-seek').fill(String(target));
  await frames(page, 3);
  expect((await replayState(page)).cursor).toBe(target);
  await expectNoFuture(page, 'seek forward');
  await page.locator('#replay-seek').fill(String(expected.index - 30));
  await frames(page, 3);
  expect((await replayState(page)).cursor).toBe(expected.index - 30);
  await expectNoFuture(page, 'seek back');
  const events = (await replayState(page)).events;
  for (const e of ['session.created', 'cursor.forward', 'cursor.backward', 'session.speed', 'cursor.seek']) expect(events).toContain(e);

  // exit restores the full series
  await page.locator('#replay-stop').click();
  await frames(page, 2);
  expect((await replayState(page)).active).toBe(false);
  expect(await page.evaluate(() => window.radarApp.getView('chart-1').renderedBars.length)).toBe(expected.total);
  expectNoErrors(errors);
});

test('nine speeds advance at their declared cadence (fake clock)', async ({ page }) => {
  await page.clock.install();
  const { errors } = await openApp(page);
  // freeze time: from here on only runFor() moves the clock the replay timer sees
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2000));
  await expect(page.locator('#replay-speed option')).toHaveCount(9);
  expect(await page.locator('#replay-speed option').evaluateAll((os) => os.map((o) => o.value))).toEqual(SPEEDS);
  await page.locator('#replay-button').click();
  await page.locator('#replay-start').click();
  for (const speed of SPEEDS) {
    await page.locator('#replay-speed').selectOption(speed);
    const interval = Math.round(1000 / parseFloat(speed));
    const before = (await replayState(page)).cursor;
    await page.locator('#replay-toggle').click();
    await page.clock.runFor(interval * 6 + Math.floor(interval / 2));
    await page.locator('#replay-toggle').click();
    const s = await replayState(page);
    expect(s.speed).toBe(speed);
    expect(s.cursor - before, `speed ${speed}`).toBe(6);
  }
  expectNoErrors(errors);
});

test('multi-chart replay: every chart (other symbol, coarser timeframe) stops at the replay clock', async ({ page }) => {
  const { errors } = await openApp(page);
  await page.locator('#layout-button').click();
  await page.locator('#layout-2h').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.radarApp.getState().charts.every((c) => c.bars.length > 0));
  await page.locator('#chart-slot-chart-2').click({ position: { x: 40, y: 80 } });
  await page.locator('#timeframe-quick [data-tf="1W"]').click();
  await page.waitForFunction(() => window.radarApp.getState().charts[1].timeframe === '1W' && window.radarApp.getView('chart-2').barStep() === 604800000);
  await page.locator('#chart-slot-chart-1').click({ position: { x: 40, y: 80 } });
  await page.locator('#replay-button').click();
  await page.locator('#replay-start').click();
  await frames(page, 3);
  const check = async (label) => {
    const r = await page.evaluate(() => {
      const app = window.radarApp;
      const s = app.replay.getState();
      const now = s.visibleBars.at(-1).time + 86400000;
      const w = app.getView('chart-2').renderedBars;
      return { now, weeklyLastClose: w.at(-1).time + 604800000, weeklyFull: app.getState().charts[1].bars.length, weeklyShown: w.length };
    });
    expect(r.weeklyLastClose, `${label}: weekly bar closes after the replay clock`).toBeLessThanOrEqual(r.now);
    expect(r.now - r.weeklyLastClose, `${label}: weekly chart is not lagging more than one week`).toBeLessThan(604800000 * 2);
    expect(r.weeklyShown).toBeLessThan(r.weeklyFull);
    await expectNoFuture(page, label);
  };
  await check('start');
  for (let i = 0; i < 8; i += 1) await page.locator('#replay-forward').click();
  await frames(page, 3);
  await check('8 steps');
  await page.locator('#replay-seek').fill(String((await replayState(page)).cursor + 200));
  await frames(page, 3);
  await check('seek');
  // sync off: the other chart shows its whole series again
  await page.locator('#replay-sync').uncheck();
  await frames(page, 2);
  expect(await page.evaluate(() => window.radarApp.getView('chart-2').renderedBars.length)).toBe(await page.evaluate(() => window.radarApp.getState().charts[1].bars.length));
  expectNoErrors(errors);
});

test('non-backtrackable constructions refuse backward steps and seeks with a typed reason', async ({ page }) => {
  const { errors } = await openApp(page);
  for (const type of ['renko', 'range', 'kagi', 'point-and-figure', 'line-break']) {
    await page.evaluate((t) => window.radarApp.dispatch({ type: 'chart/set-type', chartType: t }), type);
    await page.locator('#replay-button').click();
    await page.locator('#replay-start').click();
    await page.locator('#replay-forward').click();
    await page.locator('#replay-forward').click();
    const before = await replayState(page);
    expect(before.active).toBe(true);
    await page.locator('#replay-back').click();
    const after = await replayState(page);
    expect(after.cursor, type).toBe(before.cursor);
    expect(after.refusal?.code, type).toBe('NOT_BACKTRACKABLE');
    await expect(page.locator('#replay-status')).toContainText('NOT_BACKTRACKABLE');
    await expect(page.locator('#toast')).toContainText('NOT_BACKTRACKABLE');
    await page.locator('#replay-seek').fill(String(before.cursor - 10));
    expect((await replayState(page)).cursor, `${type} seek`).toBe(before.cursor);
    // forward still works and the construction is rebuilt from the visible prefix only
    await page.locator('#replay-forward').click();
    expect((await replayState(page)).cursor).toBe(before.cursor + 1);
    const lastSource = await page.evaluate(() => {
      const v = window.radarApp.getView('chart-1');
      const s = window.radarApp.replay.getState();
      return { maxSource: Math.max(...v.renderedBars.map((b) => b.sourceTime ?? b.time)), replayLast: s.visibleBars.at(-1).time };
    });
    expect(lastSource.maxSource, `${type}: no brick from beyond the replay point`).toBeLessThanOrEqual(lastSource.replayLast + 86400000);
    await page.locator('#replay-stop').click();
  }
  // time bars do step back
  await page.evaluate(() => window.radarApp.dispatch({ type: 'chart/set-type', chartType: 'candlestick' }));
  await page.locator('#replay-button').click();
  await page.locator('#replay-start').click();
  const c = (await replayState(page)).cursor;
  await page.locator('#replay-back').click();
  expect((await replayState(page)).cursor).toBe(c - 1);
  expectNoErrors(errors);
});
