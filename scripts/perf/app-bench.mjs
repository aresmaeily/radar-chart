#!/usr/bin/env node
/**
 * App-level timings of the SHIPPED web build in headless Chromium (Agent 6, wave 3).
 * Measures, per sample in a fresh browser context (cold storage, warm HTTP cache off):
 *   boot_ready_ms   navigation start → window.radarApp status 'ready' + two rAFs
 *   layout16_ms     click layout-16 → all 16 slots carry series ink (saturated pixels)
 * Wave 4: adds mean, raw samples and fuller environment metadata (method unchanged).
 * Usage: node scripts/perf/app-bench.mjs --url http://127.0.0.1:46183/index.html?source=synthetic --samples 20 --out docs/benchmark/evidence/x.json
 * Targets are PROVISIONAL (not owner-approved). SwiftShader (no GPU); 2 CPU sandbox.
 */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(REPO, 'e2e/package.json'));
const { chromium } = require('@playwright/test');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve(os.homedir(), '.cache/ms-playwright');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const URL_ = args.url; const N = Number(args.samples ?? 20);
if (!URL_) { console.error('--url required'); process.exit(2); }
const stats = (v) => { const s = [...v].sort((a, b) => a - b); const q = (p) => { const k = (s.length - 1) * p, lo = Math.floor(k), hi = Math.min(lo + 1, s.length - 1); return +(s[lo] + (s[hi] - s[lo]) * (k - lo)).toFixed(1); }; return { n: s.length, p50: q(0.5), p95: q(0.95), min: +s[0].toFixed(1), max: +s.at(-1).toFixed(1), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1) }; };
const browser = await chromium.launch();
const boot = []; const l16 = []; let barsRequests = 0;
for (let i = 0; i < N + 1; i++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('request', (r) => { if (i > 0 && r.url().includes('/v1/bars')) barsRequests += 1; });
  const t0 = Date.now();
  await page.goto(URL_);
  await page.waitForFunction(() => window.radarApp?.getState().status === 'ready', null, { timeout: 30000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const tb = Date.now() - t0;
  await page.click('#layout-button'); const t1 = Date.now(); await page.click('#layout-16');
  await page.waitForFunction(() => { const s = [...document.querySelectorAll('.chart-slot')]; return s.length === 16 && s.every((slot) => { let ink = 0; for (const c of slot.querySelectorAll('canvas')) { if (!c.width) continue; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let j = 0; j < d.length; j += 64) { const mx = Math.max(d[j], d[j + 1], d[j + 2]), mn = Math.min(d[j], d[j + 1], d[j + 2]); if (d[j + 3] > 128 && mx - mn > 60) { ink++; if (ink > 20) return true; } } } return false; }); }, null, { timeout: 30000, polling: 50 });
  const t16 = Date.now() - t1;
  if (i > 0) { boot.push(tb); l16.push(t16); } // first sample = warm-up
  await ctx.close();
}
const browserVersion = browser.version();
await browser.close();
const report = { label: 'app-level (shipped build, headless Chromium, SwiftShader)', url: URL_, samples: N, warmup: 1, boot_ready_ms: stats(boot), layout16_all_painted_ms: stats(l16), v1_bars_requests_total: barsRequests, raw: { boot_ready_ms: boot, layout16_all_painted_ms: l16 }, timer: 'node Date.now() around Playwright calls (includes CDP round-trips), same method as wave 3', environment: { machine: os.arch(), os: `${os.type()} ${os.release()}`, cpus: os.cpus().length, cpu: os.cpus()[0]?.model || 'unknown', ram_mib: Math.round(os.totalmem() / 2 ** 20), node: process.version, browser: `chromium ${browserVersion} headless-shell`, playwright: require('@playwright/test/package.json').version, viewport: '1440x900 @1x', timestamp: new Date().toISOString() }, threshold_status: 'PROVISIONAL — no owner-approved app-level targets' };
console.log(JSON.stringify(report, null, 2));
if (args.out) { mkdirSync(dirname(resolve(REPO, args.out)), { recursive: true }); writeFileSync(resolve(REPO, args.out), JSON.stringify(report, null, 2) + '\n'); }
