/**
 * D19 in the backtest panel: WFE (per fold + aggregate, "undefined" when IS <= 0),
 * per-fold execution/timing/OOS-count, cost assumptions (PROVISIONAL TSE fees),
 * robustness grid + Monte Carlo — rendered from a captured real /v1/walkforward response.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApiClient } from '../src/api-client.js';
import { mountBacktestPanel } from '../src/backtest-panel.js';
import { StubDocument, StubElement } from './dom-stub.js';
import { WF_D19 } from './wf-d19.fixture.js';

StubElement.prototype.append ??= function append(...nodes) { for (const n of nodes.flat()) if (n) this.appendChild(n); };
StubDocument.prototype.createTextNode ??= function createTextNode(t) { const n = new StubElement('#text', this); n.textContent = String(t); return n; };

const KEY = 'author-key-0123456789abcdef';
const DAY = 86400000;
const text = (el) => [el.textContent, ...el.children.map(text)].join(' ');
const reply = (status, body) => ({ status, ok: status < 300, headers: { get: (k) => (k.toLowerCase() === 'x-api-version' ? '1' : null) }, text: async () => JSON.stringify(body) });
const CATALOG = { templates: { ma_cross: { nameFa: 'تقاطع', params: { fast: { type: 'int', min: 1, max: 400, default: 10 }, slow: { type: 'int', min: 2, max: 500, default: 30 } } } }, cost_presets: { none: {}, tse: {} } };

function harness(wf) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    calls.push({ path, body: init.body ? JSON.parse(init.body) : undefined });
    if (path === '/openapi.json') return { ...reply(200, { openapi: '3.1.0', paths: Object.fromEntries(['/v1/strategies', '/v1/backtest', '/v1/walkforward'].map((p) => [p, {}])) }), headers: { get: () => null } };
    if (path === '/v1/strategies') return reply(200, CATALOG);
    if (path === '/v1/walkforward') return reply(200, wf);
    return reply(404, { api_version: '1', error: { code: 'NOT_FOUND', message: path } });
  };
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const bars = Array.from({ length: 300 }, (_, i) => ({ time: Date.UTC(2026, 0, 1) + i * DAY, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 10 }));
  const app = { getState: () => ({ charts: [{ id: 'c1', symbol: 'فولاد', timeframe: '1D' }], activeChartId: 'c1' }), visibleBars: () => bars, subscribe: () => () => {}, getPrefs: () => ({}) };
  const ctl = mountBacktestPanel({ root, doc, app, client: createApiClient({ fetch, apiKey: KEY }), dock: { adapter: { apiIdFor: () => 'IR_TSE:FOLD' } } });
  return { doc, ctl, calls };
}

test('walk-forward panel shows WFE per fold and aggregate, OOS count, timing, costs and robustness', async () => {
  const { doc, ctl } = harness(WF_D19);
  await ctl.probe();
  await ctl.runWalkForward();
  const folds = doc.getElementById('wf-folds').findAll((e) => e.classList.contains('wf-fold'));
  assert.equal(folds.length, WF_D19.folds.length);
  const wfeCells = doc.getElementById('wf-folds').findAll((e) => e.dataset.metric === 'wfe');
  assert.equal(wfeCells.length, WF_D19.folds.length);
  assert.ok(wfeCells.every((c) => /[۰-۹]/.test(c.textContent)), 'a defined WFE is shown as a number');
  assert.ok(doc.getElementById('wf-folds').findAll((e) => e.dataset.metric === 'oos_eval_count').every((c) => c.textContent === '۱'));
  const summary = doc.getElementById('wf-summary');
  assert.match(text(summary.findAll((e) => e.dataset.metric === 'wfe')[0]), /[۰-۹]/);
  assert.equal(doc.getElementById('wf-digest').textContent, WF_D19.result_digest.slice(0, 16));
  assert.match(text(doc.getElementById('wf-wfe-def')), /سالانه‌شده OOS ÷ بازده سالانه‌شده IS/);
  const assumptions = doc.getElementById('wf-assumptions');
  assert.equal(assumptions.findAll((e) => e.dataset.fee === 'PROVISIONAL').length, 1);
  assert.match(text(assumptions), /موقت \(PROVISIONAL/);
  const rob = doc.getElementById('wf-robustness');
  assert.equal(rob.findAll((e) => e.classList.contains('wf-robust-row')).length, WF_D19.robustness.grid.length);
  assert.match(text(doc.getElementById('wf-mc')), WF_D19.robustness.monte_carlo_oos_trades.refused ? /اجرا نشد/ : /مونت‌کارلو/);
});

test('WFE is shown as undefined (never a number) when the in-sample annualised return is <= 0', async () => {
  const wf = structuredClone(WF_D19);
  wf.folds[0].wfe = null;
  wf.summary.wfe = null;
  const { doc, ctl } = harness(wf);
  await ctl.probe();
  await ctl.runWalkForward();
  const cell = doc.getElementById('wf-folds').findAll((e) => e.dataset.metric === 'wfe')[0];
  assert.match(cell.textContent, /تعریف‌نشده/);
  assert.match(text(doc.getElementById('wf-summary').findAll((e) => e.dataset.metric === 'wfe')[0]), /تعریف‌نشده/);
});
