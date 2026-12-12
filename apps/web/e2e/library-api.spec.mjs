/**
 * Drift guard: every method the unit-test stub implements (STUB_API in
 * test/dom-stub.js) and every method chart-view.js requires must exist on a
 * real chart built from the vendored bundle.
 */
import { test, expect } from '@playwright/test';
import { STUB_API } from '../test/dom-stub.js';
import { REQUIRED_CHART_API } from '../src/chart-view.js';
import { openApp } from './helpers.mjs';

test('the stub and chart-view only use methods the real v4 library has', async ({ page }) => {
  await openApp(page);
  const wanted = {};
  for (const api of [STUB_API, REQUIRED_CHART_API]) {
    for (const [k, list] of Object.entries(api)) wanted[k] = [...new Set([...(wanted[k] ?? []), ...list])];
  }
  const missing = await page.evaluate((wanted) => {
    const el = document.createElement('div');
    el.style.cssText = 'width:300px;height:200px;position:absolute;left:-9999px';
    document.body.appendChild(el);
    const chart = window.LightweightCharts.createChart(el, { width: 300, height: 200 });
    const series = chart.addLineSeries({});
    const objects = { chart, series, timeScale: chart.timeScale() };
    const out = [];
    for (const [k, list] of Object.entries(wanted)) for (const m of list) if (typeof objects[k][m] !== 'function') out.push(`${k}.${m}`);
    chart.remove();
    el.remove();
    return out;
  }, wanted);
  expect(missing).toEqual([]);
});
