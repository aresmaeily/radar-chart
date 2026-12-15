// Agent 8 (wave 2): the built web app ships a hash-based CSP (no 'unsafe-inline').
// Real Chromium: the app must boot and paint under that policy with zero CSP
// violations, and an injected inline script must be refused by it.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push({ directive: e.violatedDirective, blocked: e.blockedURI, sample: e.sample });
    });
  });
});

test('CSP-01 the app boots and paints under its CSP with zero violations', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/index.html');
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("script-src 'self' 'sha256-");
  expect(csp).not.toContain('unsafe-inline');
  await page.waitForFunction(() => window.radarApp !== undefined, null, { timeout: 15_000 });
  await page.waitForSelector('#chart-grid canvas', { timeout: 15_000 });
  await page.waitForTimeout(500);
  // Real pixels: at least one canvas in the chart grid is not a single flat colour.
  const painted = await page.evaluate(() => {
    for (const c of document.querySelectorAll('#chart-grid canvas')) {
      if (!c.width || !c.height) continue;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      const first = d.slice(0, 4).join(',');
      for (let i = 4; i < d.length; i += 4 * 97) if (`${d[i]},${d[i + 1]},${d[i + 2]},${d[i + 3]}` !== first) return true;
    }
    return false;
  });
  expect(painted, 'chart canvas should contain drawn pixels').toBe(true);
  expect(await page.evaluate(() => window.__cspViolations)).toEqual([]);
  expect(errors.filter((e) => /Content Security Policy|Refused to/.test(e))).toEqual([]);
});

test('CSP-02 an injected inline script is refused by the policy', async ({ page }) => {
  await page.goto('/index.html');
  await page.waitForFunction(() => window.radarApp !== undefined, null, { timeout: 15_000 });
  const ran = await page.evaluate(async () => {
    window.__pwned = false;
    const s = document.createElement('script');
    s.textContent = 'window.__pwned = true;';
    document.body.appendChild(s);
    await new Promise((r) => setTimeout(r, 100));
    return window.__pwned;
  });
  expect(ran).toBe(false);
  const v = await page.evaluate(() => window.__cspViolations);
  expect(v.some((x) => x.directive.startsWith('script-src'))).toBe(true);
});
