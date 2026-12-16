/**
 * D22 — Persian/Iran-market presentation on the built app: the time axis and
 * crosshair label are Jalali (chart-core formatJalali), the Persian-digit
 * toggle changes every label, and the status bar shows the market session from
 * chart-core's declared TSE calendar (with a fixed clock).
 */
import { test, expect } from '@playwright/test';
import { openApp, expectNoErrors, frames } from './helpers.mjs';
import { at } from './drawing-helpers.mjs';

const FA_DIGIT = /[۰-۹]/;
const LATIN_DIGIT = /[0-9]/;

test('crosshair label and tick marks are Jalali; digit and calendar toggles switch them', async ({ page }) => {
  const { errors } = await openApp(page);
  const p = await at(page, 0.5, 0.5);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await frames(page, 2);
  const status = page.locator('#status-crosshair');
  await expect(status).toHaveText(/^[۰-۹]{4}\/[۰-۹]{2}\/[۰-۹]{2}/);
  // the label is chart-core's Jalali date of the bar under the crosshair
  const pair = await page.evaluate(async (px) => {
    const { formatJalali } = await import('./vendor/chart-core/src/calendar/jalali.js');
    const slot = document.querySelector('#chart-slot-chart-1').getBoundingClientRect();
    const v = window.radarApp.getView('chart-1');
    const bar = v.renderedBars[v.nearestBarIndex(v.xToTime(px.x - slot.left))];
    const opts = v.chart.options();
    return {
      label: formatJalali(bar.time, { pattern: 'YYYY/MM/DD', digits: 'fa' }),
      crosshairLabel: opts.localization.timeFormatter(Math.floor(bar.time / 1000)),
      monthTick: opts.timeScale.tickMarkFormatter(Math.floor(Date.UTC(2026, 2, 21) / 1000), 1),
      yearTick: opts.timeScale.tickMarkFormatter(Math.floor(Date.UTC(2026, 2, 21) / 1000), 0),
    };
  }, p);
  await expect(status).toContainText(pair.label);
  expect(pair.crosshairLabel).toBe(pair.label);
  expect(pair.monthTick).toBe('۱ فروردین'); // Nowruz 1405
  expect(pair.yearTick).toBe('۱۴۰۵');

  // the painted time axis carries Persian digits: compare the axis pixels before/after the digit toggle
  const axisHash = () => page.evaluate(() => {
    // every short, wide canvas in the slot is part of the time axis
    let h = 0;
    let painted = 0;
    for (const c of document.querySelectorAll('#chart-slot-chart-1 canvas')) {
      if (!(c.height > 0 && c.height < 80 && c.width > 300)) continue;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        painted += 1;
        h = (h * 33 + d[i] + d[i + 1] * 7 + d[i + 2] * 13 + (i % 9973)) >>> 0;
      }
    }
    return { h, painted };
  });
  await page.mouse.move(5, 5);
  await frames(page, 2);
  const faAxis = await axisHash();
  expect(faAxis.painted).toBeGreaterThan(500);
  await page.locator('#digits-toggle').click();
  await frames(page, 3);
  await expect(page.locator('#digits-toggle')).toHaveAttribute('aria-pressed', 'false');
  expect((await axisHash()).h).not.toBe(faAxis.h);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await expect(status).toHaveText(/^\d{4}\/\d{2}\/\d{2}/);
  expect(await page.evaluate(() => window.radarApp.getView('chart-1').chart.options().localization.timeFormatter(Math.floor(Date.UTC(2026, 2, 21) / 1000)))).toBe('1405/01/01');
  // legend and watchlist numbers follow the digit preference
  await expect(page.locator('#chart-slot-chart-1 .legend-ohlc .v').first()).toHaveText(LATIN_DIGIT);
  await expect(page.locator('#watchlist td.num').first()).not.toHaveText(FA_DIGIT);

  // Gregorian calendar
  await page.locator('#calendar-toggle').click();
  await frames(page, 2);
  await page.mouse.move(p.x + 3, p.y, { steps: 2 });
  await expect(status).toHaveText(/^20\d{2}-\d{2}-\d{2}/);
  // back to Jalali + Persian digits; preference persists across reload
  await page.locator('#calendar-toggle').click();
  await page.locator('#digits-toggle').click();
  await page.reload();
  await page.waitForFunction(() => window.radarApp?.getState().status === 'ready');
  expect(await page.evaluate(() => window.radarApp.getPrefs())).toMatchObject({ calendar: 'jalali', digits: 'fa' });
  expectNoErrors(errors);
});

for (const [label, iso, phase, text] of [
  ['Sunday 10:00 Tehran — continuous trading', '2026-12-13T06:30:00Z', 'CONTINUOUS', 'معاملات پیوسته'],
  ['Sunday 08:50 Tehran — pre-open', '2026-12-13T05:20:00Z', 'PRE_OPEN', 'پیش‌گشایش'],
  ['Friday — weekend', '2026-12-11T07:00:00Z', 'CLOSED', 'تعطیل آخر هفته'],
  ['Sunday 14:00 Tehran — after the session', '2026-12-13T10:30:00Z', 'CLOSED', 'خارج از ساعت معاملات'],
]) {
  test(`session chip from the declared TSE calendar: ${label}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(iso));
    const { errors } = await openApp(page);
    const chip = page.locator('#status-session');
    await expect(chip).toHaveAttribute('data-phase', phase);
    await expect(chip).toContainText('بورس اوراق بهادار تهران');
    await expect(chip).toContainText(text);
    await expect(chip).toHaveAttribute('title', /IR_TSE@.*·/);
    // the data stays labelled synthetic regardless of the session
    await expect(page.locator('#trust-badge')).toHaveText('داده ساختگی/کاغذی');
    expectNoErrors(errors);
  });
}

test('an IFB symbol uses the Fara Bourse calendar', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-13T06:30:00Z'));
  const { errors } = await openApp(page);
  await page.locator('#symbol-search').fill('کیمیاتک');
  await page.keyboard.press('Enter');
  await expect(page.locator('#status-session')).toContainText('فرابورس ایران');
  await expect(page.locator('#status-session')).toHaveAttribute('title', /IR_IFB@/);
  expectNoErrors(errors);
});
