#!/usr/bin/env node
/**
 * App-level interaction benchmarks of the SHIPPED web build in headless
 * Chromium (Agent 6, wave 4). Two cases, measured separately:
 *
 *   render40k   A deterministic 40,000-bar CSV is imported through the app's
 *               own CSV control (#import-input, the real user path: file read,
 *               CsvImportAdapter.parse, reducer, ChartView.setData, overlay).
 *               import_to_paint_ms = the input's `change` event → the chart
 *               holds 40,000 rendered bars → two animation frames (first
 *               painted frame with the data). full_range_repaint_ms = then
 *               setVisibleLogicalRange over all 40,000 bars → two frames.
 *               Fresh browser context (clean storage) per sample.
 *
 *   pan1k       A deterministic 1,000-bar CSV is imported, the whole series is
 *               put on screen, then real mouse drags (page.mouse down/move/up,
 *               5 px per move) pan it. Per pointer move:
 *               input_to_next_frame_ms = pointermove timestamp (capturing
 *               listener on window) → second animation frame after it, i.e.
 *               the frame after the one in which the library repainted.
 *               Each sample is checked to have actually moved the visible
 *               logical range. An idle double-rAF baseline is recorded: the
 *               method cannot resolve below it.
 *
 * Usage: node scripts/perf/app-interaction-bench.mjs --url http://127.0.0.1:4745/index.html?source=synthetic \
 *          --render-samples 100 --pan-samples 300 --out docs/benchmark/evidence/wave4/app-interaction.json
 * Fixture: seeded random walk (mulberry32, seed 20240501), 1-hour spacing
 * from 2021-12-01T00:00Z. The page clock is NOT faked: Playwright's page.clock
 * replaces performance.now() with 1 ms integer steps, which would coarsen the
 * timings; the CSV fixture does not depend on the clock.
 * Thresholds are PROVISIONAL (not owner-approved).
 */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(resolve(REPO, 'apps/web/package.json'));
const { chromium } = require('@playwright/test');
const pwVersion = require('@playwright/test/package.json').version;
process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve(os.homedir(), '.cache/ms-playwright');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const URL_ = args.url;
const RENDER_N = Number(args['render-samples'] ?? 100);
const PAN_N = Number(args['pan-samples'] ?? 300);
const CASES = (args.cases ?? 'render40k,pan1k').split(',');
if (!URL_) { console.error('--url required'); process.exit(2); }

const stats = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const q = (p) => { const k = (s.length - 1) * p, lo = Math.floor(k), hi = Math.min(lo + 1, s.length - 1); return +(s[lo] + (s[hi] - s[lo]) * (k - lo)).toFixed(2); };
  return { n: s.length, p50: q(0.5), p95: q(0.95), min: +s[0].toFixed(2), max: +s.at(-1).toFixed(2), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2) };
};

function csv(n) {
  let seed = 20240501;
  const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const start = Date.UTC(2021, 11, 1);
  const lines = ['time,open,high,low,close,volume'];
  let p = 1000;
  for (let i = 0; i < n; i += 1) {
    const o = p; const c = Math.max(1, o * (1 + (rand() - 0.5) * 0.02)); const w = Math.abs(c - o) * (0.3 + rand());
    lines.push(`${start + i * 3600000},${o.toFixed(4)},${(Math.max(o, c) + w).toFixed(4)},${Math.max(0.5, Math.min(o, c) - w).toFixed(4)},${c.toFixed(4)},${Math.round(1000 + rand() * 9000)}`);
    p = c;
  }
  return Buffer.from(lines.join('\n') + '\n');
}

const browser = await chromium.launch();
const ctxOpts = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'fa-IR', timezoneId: 'Asia/Tehran' };

async function freshApp() {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.goto(URL_);
  await page.waitForFunction(() => window.radarApp?.getState().status === 'ready', null, { timeout: 30000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return { ctx, page };
}

/** Arm an in-page timer on the CSV input, import, and resolve with timings. */
async function importAndTime(page, buffer, name, n) {
  await page.evaluate((n) => {
    const input = document.getElementById('import-input');
    window.__bench = new Promise((resolve) => {
      input.addEventListener('change', () => {
        const t0 = performance.now();
        const raf = () => new Promise((r) => requestAnimationFrame(r));
        (async () => {
          for (;;) {
            await raf();
            const v = window.radarApp.getView(window.radarApp.getState().activeChartId);
            if (v && v.renderedBars.length === n) break;
          }
          await raf(); await raf();
          resolve(performance.now() - t0);
        })();
      }, { once: true });
    });
  }, n);
  await page.setInputFiles('#import-input', { name, mimeType: 'text/csv', buffer });
  return page.evaluate(() => window.__bench);
}

const results = {};
const env = {};

if (CASES.includes('render40k')) {
  const buf = csv(40000);
  const importMs = []; const fullMs = []; let bars = null; let ink = null;
  for (let i = 0; i <= RENDER_N; i += 1) {
    const { ctx, page } = await freshApp();
    const t = await importAndTime(page, buf, 'BENCH40K.csv', 40000);
    const full = await page.evaluate(async () => {
      const v = window.radarApp.getView(window.radarApp.getState().activeChartId);
      const t0 = performance.now();
      v.chart.timeScale().setVisibleLogicalRange({ from: 0, to: v.renderedBars.length - 1 });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    });
    if (i === RENDER_N) {
      // sanity on the last sample: 40,000 bars and candle ink on the canvas
      ({ bars, ink } = await page.evaluate(() => {
        const id = window.radarApp.getState().activeChartId;
        const v = window.radarApp.getView(id);
        let n = 0;
        for (const c of document.querySelectorAll(`#chart-slot-${id} canvas`)) {
          if (!c.width) continue;
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          for (let j = 0; j < d.length; j += 16) if (d[j + 3] > 100 && Math.max(d[j], d[j + 1], d[j + 2]) - Math.min(d[j], d[j + 1], d[j + 2]) > 60) n += 1;
        }
        return { bars: v.renderedBars.length, ink: n };
      }));
    }
    if (i > 0) { importMs.push(t); fullMs.push(full); } // i == 0: warm-up
    await ctx.close();
    if (i % 10 === 0) console.error(`render40k sample ${i}/${RENDER_N}: import→paint ${t.toFixed(1)} ms, full-range ${full.toFixed(1)} ms`);
  }
  results.render40k = {
    bars: 40000, csv_bytes: buf.length,
    import_to_paint_ms: stats(importMs), full_range_repaint_ms: stats(fullMs),
    sanity_last_sample: { rendered_bars: bars, saturated_pixels_sampled: ink },
    raw: { import_to_paint_ms: importMs.map((x) => +x.toFixed(2)), full_range_repaint_ms: fullMs.map((x) => +x.toFixed(2)) },
  };
}

if (CASES.includes('pan1k')) {
  const { ctx, page } = await freshApp();
  await importAndTime(page, csv(1000), 'BENCH1K.csv', 1000);
  const geo = await page.evaluate(() => {
    const id = window.radarApp.getState().activeChartId;
    const v = window.radarApp.getView(id);
    v.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 999 });
    const slot = document.getElementById(`chart-slot-${id}`);
    const c = [...slot.querySelectorAll('canvas')].filter((k) => !k.classList.contains('drawing-overlay')).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const r = c.getBoundingClientRect();
    // per-move latency recorder
    window.__pan = [];
    window.addEventListener('pointermove', (e) => {
      if (!(e.buttons & 1)) return;
      const t0 = performance.now();
      const ts = v.chart.timeScale();
      const before = ts.getVisibleLogicalRange().from;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        window.__pan.push({ ms: performance.now() - t0, moved: Math.abs(ts.getVisibleLogicalRange().from - before) });
      }));
    }, { capture: true });
    return { left: r.left, top: r.top, width: r.width, height: r.height, bars: v.renderedBars.length };
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const y = geo.top + geo.height * 0.4;
  let dir = 1;
  // drags of 60 moves × 5 px, alternating direction so the range stays inside the data
  while ((await page.evaluate(() => window.__pan.length)) < PAN_N + 60) {
    const x0 = dir > 0 ? geo.left + geo.width * 0.25 : geo.left + geo.width * 0.75;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    for (let i = 1; i <= 60; i += 1) await page.mouse.move(x0 + dir * 5 * i, y);
    await page.mouse.up();
    await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
    dir = -dir;
  }
  await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
  const raw = await page.evaluate(() => window.__pan);
  const idle = await page.evaluate(async () => {
    const out = [];
    for (let i = 0; i < 100; i += 1) { const t0 = performance.now(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); out.push(performance.now() - t0); }
    return out;
  });
  // the first move of each drag only sets the drag origin (library behaviour): keep moves that panned
  const moved = raw.filter((s) => s.moved > 0);
  const sample = moved.slice(0, PAN_N).map((s) => s.ms);
  results.pan1k = {
    bars: geo.bars, visible_bars: 1000, move_px: 5,
    input_to_next_frame_ms: stats(sample),
    idle_double_raf_ms: stats(idle),
    moves_recorded: raw.length, moves_that_panned: moved.length,
    raw: { input_to_next_frame_ms: sample.map((x) => +x.toFixed(2)) },
  };
  await ctx.close();
}

env.browser = `chromium ${browser.version()} headless-shell`;
{
  const p = await (await browser.newContext()).newPage();
  env.gpu_renderer = await p.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl'); const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'no webgl'; });
}
await browser.close();

const report = {
  label: 'app-level interaction (shipped build, headless Chromium, SwiftShader)',
  url: URL_, warmup: 1, results,
  environment: {
    ...env, playwright: pwVersion, timestamp_utc: new Date().toISOString(), os: `${os.type()} ${os.release()}`, arch: os.arch(),
    cpu: os.cpus()[0]?.model || 'unknown', cpu_count: os.cpus().length, ram_mib: Math.round(os.totalmem() / 2 ** 20), node: process.version,
    viewport: '1440x900 @1x',
    clock: 'real clock on purpose: Playwright page.clock patches performance.now() to 1 ms integer steps; data is clock-independent (CSV fixture)',
  },
  threshold_status: 'PROVISIONAL — 40,000 bars < 2 s and 1,000-bar pan < 100 ms are not owner-approved; reported, not judged',
};
if (args.out) { mkdirSync(dirname(resolve(REPO, args.out)), { recursive: true }); writeFileSync(resolve(REPO, args.out), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify({ ...report, results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, { ...v, raw: '(in file)' }])) }, null, 2));
