#!/usr/bin/env node
/**
 * LIBRARY-ONLY in-browser render benchmark (Agent 6).
 *
 * Measures the vendored TradingView Lightweight Charts v4.2.0 directly in
 * headless Chromium, NOT the RADAR CHART app (the app cannot render at 2ca488f,
 * DEF-A6-001). Numbers are an upper bound on what the app could achieve with
 * this library, not app performance.
 *
 *   node scripts/perf/render-bench.mjs --bars 1000,10000,40000 --samples 100 --out docs/benchmark/evidence/render-library-only.json
 *
 * render  = createChart + addCandlestickSeries + setData + two animation frames
 *           (the second rAF fires after the first paint that includes the data).
 * pan     = timeScale().scrollToPosition(step) then two rAFs, 100 steps.
 * zoom    = timeScale().setVisibleLogicalRange(widening/narrowing) then two rAFs.
 * One warm-up iteration per measurement is discarded. Fixture: deterministic
 * seeded random walk (mulberry32, seed 20240501), 1-minute spacing.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const require = createRequire(resolve(REPO, 'e2e/package.json'));
const { chromium } = require('@playwright/test');
process.env.PLAYWRIGHT_BROWSERS_PATH ||= resolve(os.homedir(), '.cache/ms-playwright');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith('--') ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const BARS = (args.bars ?? '1000,10000,40000').split(',').map(Number);
const SAMPLES = Number(args.samples ?? 100);
const PAN_STEPS = Number(args.pan ?? 100);
const LIB = readFileSync(resolve(REPO, 'apps/web/vendor/lightweight-charts.standalone.production.js'), 'utf8');

const stats = (v) => {
  const s = [...v].sort((a, b) => a - b);
  const q = (p) => { const k = (s.length - 1) * p, lo = Math.floor(k), hi = Math.min(lo + 1, s.length - 1); return +(s[lo] + (s[hi] - s[lo]) * (k - lo)).toFixed(2); };
  return { n: s.length, p50: q(0.5), p95: q(0.95), min: +s[0].toFixed(2), max: +s.at(-1).toFixed(2), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2) };
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.setContent('<!doctype html><html><body style="margin:0"><div id="c" style="width:1280px;height:720px"></div></body></html>');
await page.addScriptTag({ content: LIB });
const gpu = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'no webgl';
});
const version = await page.evaluate(() => window.LightweightCharts.version?.() ?? 'unknown');

const results = {};
for (const n of BARS) {
  const r = await page.evaluate(async ({ n, samples, panSteps }) => {
    const raf2 = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    let seed = 20240501;
    const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const data = []; let p = 1000;
    for (let i = 0; i < n; i++) { const o = p, c = Math.max(1, o * (1 + (rand() - 0.5) * 0.02)); const w = Math.abs(c - o) * (0.3 + rand()); data.push({ time: 1600000000 + i * 60, open: o, high: Math.max(o, c) + w, low: Math.max(0.5, Math.min(o, c) - w), close: c }); p = c; }
    const el = document.getElementById('c');
    const render = [];
    for (let i = 0; i <= samples; i++) {
      const t0 = performance.now();
      const chart = LightweightCharts.createChart(el, { width: 1280, height: 720 });
      chart.addCandlestickSeries().setData(data);
      await raf2();
      const dt = performance.now() - t0;
      if (i > 0) render.push(dt); // i==0 is warm-up
      chart.remove();
    }
    const chart = LightweightCharts.createChart(el, { width: 1280, height: 720 });
    chart.addCandlestickSeries().setData(data);
    await raf2();
    const ts = chart.timeScale();
    const pan = [], zoom = [];
    for (let i = 0; i <= panSteps; i++) {
      const t0 = performance.now(); ts.scrollToPosition(-((i * 7) % 200), false); await raf2();
      if (i > 0) pan.push(performance.now() - t0);
    }
    for (let i = 0; i <= panSteps; i++) {
      const width = 50 + ((i * 37) % Math.max(60, Math.min(n, 5000)));
      const t0 = performance.now(); ts.setVisibleLogicalRange({ from: n - width, to: n }); await raf2();
      if (i > 0) zoom.push(performance.now() - t0);
    }
    // idle double-rAF baseline: the floor any "frame time" above can reach
    const idle = [];
    for (let i = 0; i < 50; i++) { const t0 = performance.now(); await raf2(); idle.push(performance.now() - t0); }
    chart.remove();
    return { render, pan, zoom, idle, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
  }, { n, samples: SAMPLES, panSteps: PAN_STEPS });
  results[n] = { render_ms: stats(r.render), pan_frame_ms: stats(r.pan), zoom_frame_ms: stats(r.zoom), idle_double_raf_ms: stats(r.idle), js_heap_mb_after: r.heapMB };
  console.error(`bars=${n} render p50=${results[n].render_ms.p50} p95=${results[n].render_ms.p95} pan p50=${results[n].pan_frame_ms.p50} zoom p50=${results[n].zoom_frame_ms.p50}`);
}
await browser.close();

const report = {
  label: 'LIBRARY-ONLY (vendored lightweight-charts v4.2.0 in headless Chromium; the app itself is measured by app-bench.mjs / app-interaction-bench.mjs)',
  library_version: version,
  samples: SAMPLES, pan_zoom_steps: PAN_STEPS, warmup: 1,
  results,
  environment: {
    timestamp_utc: new Date().toISOString(), os: `${os.type()} ${os.release()}`, arch: os.arch(),
    cpu: os.cpus()[0]?.model || 'unknown', cpu_count: os.cpus().length, ram_gib: +(os.totalmem() / 2 ** 30).toFixed(1),
    node: process.version, playwright: require('@playwright/test/package.json').version, browser: `chromium ${browser.version?.() ?? ''} headless-shell`, gpu_renderer: gpu, viewport: '1280x720 @1x',
  },
  threshold_status: 'PROVISIONAL — 40,000 bars < 2 s and 1,000-bar pan < 100 ms are not owner-approved; reported, not judged',
};
if (args.out) { mkdirSync(dirname(resolve(REPO, args.out)), { recursive: true }); writeFileSync(resolve(REPO, args.out), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2));
