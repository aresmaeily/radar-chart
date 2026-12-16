/**
 * Product screenshots for docs/product/screenshots/. Every run renders the
 * four views under a fixed clock and checks they are real (charts painted, no
 * console errors); the PNGs are written ONLY when UPDATE_SCREENSHOTS=1, so a
 * normal test run never touches the committed images.
 *
 *   UPDATE_SCREENSHOTS=1 E2E_PORT=4741 npx playwright test e2e/screenshots.spec.mjs
 *
 * Fixed clock: Sunday 2026-12-13 10:30 Asia/Tehran (07:00 UTC), a TSE
 * continuous-trading minute, so the synthetic feed's last bar and the session
 * chip are the same on every run. Data is SYNTHETIC (the trust badge says so).
 */
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp, expectNoErrors, frames, countColor, UP, DOWN } from './helpers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', '..', 'docs', 'product', 'screenshots');
const FIXED_NOW = new Date('2026-12-13T07:00:00Z');
const WRITE = process.env.UPDATE_SCREENSHOTS === '1';

const VIEWS = [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
];

for (const view of VIEWS) {
  for (const theme of ['dark', 'light']) {
    test.describe(`${view.name} ${theme}`, () => {
      test.use({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: view.mobile ? 2 : 1, isMobile: view.mobile, hasTouch: view.mobile });

      test(`screenshot ${view.name}-${theme}-${view.width}x${view.height}`, async ({ page }) => {
        await page.clock.setFixedTime(FIXED_NOW);
        const { errors } = await openApp(page);
        if (theme === 'light') await page.locator('#theme-toggle').click();
        await expect(page.locator('#app')).toHaveAttribute('data-theme', theme);
        // a representative chart: EMA + RSI pane on the default symbol, daily
        await page.evaluate(() => {
          window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'EMA' });
          window.radarApp.dispatch({ type: 'indicator/add', indicatorId: 'RSI' });
        });
        await frames(page, 4);
        await page.mouse.move(-10, -10); // no hover/crosshair in the picture
        await page.evaluate(() => document.activeElement?.blur());
        await frames(page, 2);
        const painted = (await countColor(page, 'chart-1', UP)) + (await countColor(page, 'chart-1', DOWN));
        expect(painted).toBeGreaterThan(500);
        await expect(page.locator('#trust-badge')).toContainText('ساختگی');
        const png = await page.screenshot({ animations: 'disabled', caret: 'hide' });
        expect(png.length).toBeGreaterThan(20_000);
        if (WRITE) {
          mkdirSync(OUT, { recursive: true });
          writeFileSync(join(OUT, `${view.name}-${theme}-${view.width}x${view.height}.png`), png);
        }
        expectNoErrors(errors);
      });
    });
  }
}
