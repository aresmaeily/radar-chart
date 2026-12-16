/**
 * Wave-2 backend wiring (Agent 4 quant routes, Agent 8 auth) — fake fetch shaped
 * exactly like the real responses captured from services/quant + chart_api
 * (agent4/data-quant at 05b860f + working tree, 2026-12-16). No network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_KEY_SESSION_KEY, SETTINGS_KEY, createApiClient, describeApiError, detectFeatures, isAuthRefusal,
  loadApiKey, saveApiKey, saveDataSettings,
} from '../src/api-client.js';
import {
  buildBacktestRequest, coerceParam, defaultGrid, displayTrust, equityPath, mountBacktestPanel, walkForwardWindows,
} from '../src/backtest-panel.js';
import { conditionsToExpression, evaluateWithValues, lastFinite, mountScreenerPanel } from '../src/screener-panel.js';
import { makeAlert, mountAlertsPanel, toServerAlert } from '../src/alerts-panel.js';
import { StubDocument, StubElement } from './dom-stub.js';

// The panels use Element.append (a real DOM method); the shared stub only has appendChild.
StubElement.prototype.append ??= function append(...nodes) { for (const n of nodes.flat()) if (n) this.appendChild(n); };
StubDocument.prototype.createTextNode ??= function createTextNode(t) { const n = new StubElement('#text', this); n.textContent = String(t); return n; };

const KEY = 'author-key-0123456789abcdef';
const DAY = 86400000;

function response(status, body, { version = '1', headers = {} } = {}) {
  const h = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
  if (version !== null) h.set('x-api-version', version);
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => h.get(k.toLowerCase()) ?? null }, text: async () => JSON.stringify(body) };
}
const refusal = (status, code, message = '') => response(status, { api_version: '1', error: { code, message, detail: null } });

/** Fake fetch: route table `METHOD /path` → handler(url, init, body); records calls. */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, path, method: init.method, headers: init.headers, body });
    const handler = routes[`${init.method} ${path}`];
    if (!handler) return response(404, { api_version: '1', error: { code: 'NOT_FOUND', message: path, detail: null } });
    return handler(url, init, body);
  };
  fn.calls = calls;
  return fn;
}

const QUANT_PATHS = ['/v1/meta', '/v1/bars', '/v1/indicators', '/v1/indicators/{indicator_id}', '/v1/strategies', '/v1/backtest', '/v1/backtest/{run_id}', '/v1/walkforward',
  '/v1/alerts', '/v1/alerts/evaluate', '/v1/alerts/inbox', '/v1/alerts/{alert_id}', '/v1/screener', '/v1/screener/fields', '/v1/ai/research/hook', '/v1/ai/strategy/candidates/{cid}/backtest'];
const openapi = (paths) => () => response(200, { openapi: '3.1.0', paths: Object.fromEntries(paths.map((p) => [p, {}])) }, { version: null });

const CATALOG = {
  templates: {
    ma_cross: { nameFa: 'تقاطع میانگین متحرک', params: { ma: { type: 'enum', values: ['SMA', 'EMA'], default: 'SMA' }, fast: { type: 'int', min: 1, max: 400, default: 10 }, slow: { type: 'int', min: 2, max: 500, default: 30 } } },
    buy_and_hold: { nameFa: 'خرید و نگهداری', params: {} },
  },
  cost_presets: { none: {}, tse: { buy_commission_pct: 0.3712, sell_commission_pct: 0.88 } },
};
const BT = {
  engine_version: 'radar-quant/bt@1.0.0', trust: 'SYNTHETIC_OR_PAPER', costs: { preset: 'tse', source: { status: 'PROVISIONAL' } },
  strategy: { kind: 'template', name: 'ma_cross', params: { ma: 'SMA', fast: 10, slow: 30 } }, bars: 470,
  metrics: { total_return: -0.166, cagr: -0.09, max_drawdown: 0.28, sharpe: -0.66, sortino: -0.9, profit_factor: 0.43, win_rate: 0.2857, trades: 2, exposure: 0.42, fees_and_costs: 8083783.19, benchmark_buy_and_hold_return: -0.018 },
  trades: [
    { side: 'LONG', entry_price: 1107, exit_price: 1053, net_pnl: -6042646.6, return_pct: -6.06, holding_bars: 12, exit_reason: 'SIGNAL' },
    { side: 'LONG', entry_price: 1000, exit_price: 1100, net_pnl: 9000000, return_pct: 9.0, holding_bars: 20, exit_reason: 'END_OF_DATA' },
  ],
  equity: [{ time: 1, equity: 100 }, { time: 2, equity: 110 }, { time: 3, equity: 90 }, { time: 4, equity: 95 }],
  limitations: ['Bar-based simulation; no tick/queue-position modelling.'], result_digest: '175d21ed593e98277641', run_id: 'bt-175d21ed593e9827',
};
const WF = {
  mode: 'rolling', objective: 'sharpe', grid_points: 4, trust: 'SYNTHETIC_OR_PAPER', run_id: 'wf-e70ec56f99db9391',
  folds: [
    { fold: 0, selected_params: { ma: 'SMA', fast: 10, slow: 20 }, is_metrics: { total_return: 0.042 }, oos_metrics: { total_return: -0.049, sharpe: -2.67 } },
    { fold: 1, selected_params: { ma: 'SMA', fast: 5, slow: 30 }, is_metrics: { total_return: 0.03 }, oos_metrics: { total_return: 0.01, sharpe: 0.4 } },
  ],
  summary: { oos_chained_return: -0.104, oos_positive_folds: 1, wfo_efficiency: -2.63, multiple_testing_note: '4 parameter sets were tried per fold; IS metrics are selection-biased upward. Judge by OOS only.' },
};

function chartBars(n, t0 = Date.UTC(2026, 0, 1)) {
  return Array.from({ length: n }, (_, i) => ({ time: t0 + i * DAY, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 10 }));
}
function fakeApp(barsFor = () => chartBars(200)) {
  const charts = [{ id: 'c1', symbol: 'اخابر', timeframe: '1D' }];
  return {
    getState: () => ({ charts, activeChartId: 'c1', symbols: [{ id: 'اخابر', name: 'مخابرات' }] }),
    visibleBars: (id) => barsFor(id),
    chooseSymbol: () => {},
    subscribe: () => () => {},
    getPrefs: () => ({ calendar: 'gregorian', digits: 'latin' }),
  };
}
const fakeDock = { adapter: { apiIdFor: (s) => (s === 'اخابر' ? 'IR_TSE:KHABR' : s) }, controllers: {} };
const text = (el) => [el.textContent, ...el.children.map(text)].join(' ');
const tick = () => new Promise((r) => setTimeout(r, 0));

/* ------------------------------------------------------------------ client */

test('features are detected from the published OpenAPI paths (no 404 probes)', async () => {
  const f = fakeFetch({ 'GET /openapi.json': openapi(QUANT_PATHS) });
  const c = createApiClient({ fetch: f });
  const feats = await c.features();
  assert.deepEqual(Object.entries(feats).filter(([, v]) => !v).map(([k]) => k), ['strategyLab']);
  assert.equal(f.calls.length, 1);
  await c.features();
  assert.equal(f.calls.length, 1, 'route list is cached');
  const none = detectFeatures(new Set(['/v1/bars']));
  assert.ok(Object.values(none).every((v) => v === false));
  assert.equal(detectFeatures(null).backtest, false);
});

test('X-API-Key goes only to guarded routes; reads never carry it', async () => {
  const ok = () => response(200, {});
  const routes = {};
  for (const r of ['GET /v1/strategies', 'POST /v1/backtest', 'POST /v1/walkforward', 'GET /v1/alerts', 'POST /v1/alerts', 'DELETE /v1/alerts/al-1', 'POST /v1/alerts/evaluate', 'GET /v1/alerts/inbox',
    'POST /v1/screener', 'GET /v1/screener/fields', 'GET /v1/indicators', 'POST /v1/indicators/RSI', 'POST /v1/ai/orchestrate', 'POST /v1/ai/narrate', 'POST /v1/ai/research/run',
    'POST /v1/ai/strategy/design', 'POST /v1/ai/strategy/candidates/c1/backtest', 'POST /v1/ai/strategy/candidates/c1/review', 'POST /v1/ai/strategy/candidates/c1/decision',
    'POST /v1/ai/kill-switch', 'POST /v1/ai/memory/lessons', 'POST /v1/ai/predictions', 'POST /v1/ai/analyze', 'POST /v1/ai/why', 'GET /v1/ai/gates']) routes[r] = ok;
  const f = fakeFetch(routes);
  const c = createApiClient({ fetch: f, apiKey: KEY });
  await Promise.all([
    c.strategies(), c.backtest({}), c.walkforward({}), c.alerts.list(), c.alerts.create({}), c.alerts.remove('al-1'), c.alerts.evaluate({}), c.alerts.inbox(5),
    c.screener({ expression: 'x' }), c.screenerFields(), c.indicators(), c.indicator('RSI', {}), c.ai.orchestrate({}), c.ai.narrate({}), c.ai.researchRun({}),
    c.ai.strategyDesign({}), c.ai.candidateBacktest('c1'), c.ai.candidateReview('c1'), c.ai.candidateDecision('c1', {}), c.ai.setKillSwitch({}), c.ai.addLesson({}), c.ai.predict({}),
    c.ai.analyze({}), c.ai.why({}), c.ai.gates(),
  ]);
  const withKey = f.calls.filter((x) => x.headers['X-API-Key'] === KEY).map((x) => `${x.method} ${x.path}`).sort();
  assert.deepEqual(withKey, ['DELETE /v1/alerts/al-1', 'POST /v1/ai/kill-switch', 'POST /v1/ai/memory/lessons', 'POST /v1/ai/narrate', 'POST /v1/ai/orchestrate', 'POST /v1/ai/predictions',
    'POST /v1/ai/research/run', 'POST /v1/ai/strategy/candidates/c1/backtest', 'POST /v1/ai/strategy/candidates/c1/decision', 'POST /v1/ai/strategy/candidates/c1/review',
    'POST /v1/ai/strategy/design', 'POST /v1/alerts', 'POST /v1/alerts/evaluate', 'POST /v1/backtest', 'POST /v1/walkforward']);
  const leaked = f.calls.filter((x) => !withKey.includes(`${x.method} ${x.path}`) && 'X-API-Key' in x.headers);
  assert.deepEqual(leaked, []);
  // clearing the key: guarded routes go out without it (the server then refuses)
  c.setApiKey('  ');
  assert.equal(c.hasApiKey(), false);
  await c.backtest({});
  assert.equal('X-API-Key' in f.calls.at(-1).headers, false);
});

test('the key is never readable back: not on the client, in stats, or in an error', async () => {
  const f = fakeFetch({ 'POST /v1/backtest': () => refusal(403, 'FORBIDDEN', 'role author required') });
  const c = createApiClient({ fetch: f, apiKey: KEY });
  await assert.rejects(c.backtest({}), (e) => {
    assert.equal(JSON.stringify({ ...e, message: e.message }).includes(KEY), false);
    return true;
  });
  assert.equal(JSON.stringify(c).includes(KEY), false);
  assert.equal(JSON.stringify(c.stats).includes(KEY), false);
  assert.equal(Object.values(c).some((v) => v === KEY), false);
});

test('auth refusals are typed refusals (not "unreachable") and point at the key setting', async () => {
  const f = fakeFetch({
    'POST /v1/backtest': () => refusal(401, 'AUTH_INVALID', 'missing or invalid API key'),
    'POST /v1/walkforward': () => refusal(503, 'AUTH_NOT_CONFIGURED', 'no API keys configured'),
    'POST /v1/alerts': () => refusal(403, 'FORBIDDEN', 'role'),
  });
  const c = createApiClient({ fetch: f });
  for (const [call, code, status] of [[() => c.backtest({}), 'AUTH_INVALID', 401], [() => c.walkforward({}), 'AUTH_NOT_CONFIGURED', 503], [() => c.alerts.create({}), 'FORBIDDEN', 403]]) {
    await assert.rejects(call(), (e) => {
      assert.equal(e.kind, 'refusal', code);
      assert.equal(e.code, code);
      assert.equal(e.status, status);
      assert.equal(isAuthRefusal(e), true);
      assert.match(describeApiError(e), /کلید API/);
      return true;
    });
  }
  assert.equal(isAuthRefusal({ kind: 'refusal', code: 'INVALID_INPUT', status: 422 }), false);
  assert.equal(isAuthRefusal({ kind: 'unreachable', code: 'TIMEOUT' }), false);
});

test('API key persists in sessionStorage only — never in the localStorage data settings', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
  const session = mem();
  const local = mem();
  assert.equal(loadApiKey(session), null);
  saveApiKey(session, `  ${KEY} `);
  assert.equal(session.m.get(API_KEY_SESSION_KEY), KEY);
  assert.equal(loadApiKey(session), KEY);
  saveDataSettings(local, { source: 'api', baseUrl: 'http://x', timeoutMs: 5000, apiKey: KEY });
  assert.equal(local.m.get(SETTINGS_KEY).includes(KEY), false);
  saveApiKey(session, null);
  assert.equal(loadApiKey(session), null);
  assert.equal(loadApiKey({ getItem() { throw new Error('denied'); } }), null);
});

/* ------------------------------------------------------------------ backtest helpers */

test('backtest request/param helpers match the /v1 BacktestRequest shape', () => {
  const tpl = buildBacktestRequest({ template: 'ma_cross', params: { fast: 5 }, costs: 'tse', bars: [{ time: 1 }] });
  assert.deepEqual(tpl, { strategy: { template: 'ma_cross', params: { fast: 5 } }, config: { costs: { preset: 'tse' } }, input_trust: 'SYNTHETIC_OR_PAPER', bars: [{ time: 1 }] });
  const rsl = buildBacktestRequest({ rsl: 'ENTRY x', costs: 'none', source: { instrument: 'IR_TSE:KHABR' } });
  assert.deepEqual(rsl.strategy, { rsl: 'ENTRY x' });
  assert.equal('bars' in rsl, false);
  assert.equal(rsl.source.instrument, 'IR_TSE:KHABR');
  const fast = CATALOG.templates.ma_cross.params.fast;
  assert.equal(coerceParam(fast, '7.6'), 8);
  assert.equal(coerceParam(fast, '9999'), 400);
  assert.equal(coerceParam(fast, 'abc'), 10);
  assert.equal(coerceParam(CATALOG.templates.ma_cross.params.ma, 'WMA'), 'SMA');
  assert.deepEqual(defaultGrid(CATALOG.templates.ma_cross.params), { fast: [5, 10, 15], slow: [15, 30, 45] });
  assert.deepEqual(defaultGrid({}), {});
  const w = walkForwardWindows(470);
  assert.ok(w.fits && w.train_bars >= 30 && w.test_bars >= 10, JSON.stringify(w));
  assert.ok(w.train_bars + w.n_splits * w.test_bars + w.warmup_bars <= 470);
  assert.equal(walkForwardWindows(60).fits, false, 'too few bars is reported, the server then refuses');
});

test('trust shown is never upgraded: only SYNTHETIC_OR_PAPER or USER_IMPORTED', () => {
  for (const t of ['VERIFIED', 'LIVE', 'HISTORICAL', undefined, null, 'SYNTHETIC_OR_PAPER']) assert.equal(displayTrust(t), 'SYNTHETIC_OR_PAPER');
  assert.equal(displayTrust('USER_IMPORTED'), 'USER_IMPORTED');
});

test('equity path spans the canvas and maps the max to the top', () => {
  const p = equityPath(BT.equity, 100, 50, 0);
  assert.equal(p.length, 4);
  assert.deepEqual(p[0], [0, 25]);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  assert.ok(near(p[1], [100 / 3, 0]), 'max equity at the top');
  assert.ok(near(p[2], [200 / 3, 50]), 'min equity at the bottom');
  assert.deepEqual(equityPath([{ equity: 1 }], 100, 50), []);
});

/* ------------------------------------------------------------------ backtest panel */

function backtestHarness(extra = {}) {
  const f = fakeFetch({
    'GET /openapi.json': openapi(QUANT_PATHS),
    'GET /v1/strategies': () => response(200, CATALOG),
    'GET /v1/ai/research/hook': () => response(200, { hook: { hook: 'not_connected', reason: 'no engine' } }),
    'POST /v1/backtest': (u, init) => (init.headers['X-API-Key'] === KEY ? response(200, BT) : refusal(401, 'AUTH_INVALID', 'missing or invalid API key')),
    'POST /v1/walkforward': (u, init) => (init.headers['X-API-Key'] === KEY ? response(200, WF) : refusal(401, 'AUTH_INVALID')),
    ...extra,
  });
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const client = createApiClient({ fetch: f, apiKey: KEY });
  const ctl = mountBacktestPanel({ root, doc, app: fakeApp(), client, dock: fakeDock });
  return { f, doc, root, client, ctl };
}

test('backtest panel: /v1 surface found → template form, run posts chart bars with key, renders metrics/equity/trades labelled SYNTHETIC_OR_PAPER', async () => {
  const { f, doc, ctl } = backtestHarness();
  await ctl.probe();
  assert.equal(doc.getElementById('backtest-v1').hidden, false);
  assert.equal(doc.getElementById('backtest-availability').findAll((e) => e.dataset.surface === 'v1')[0].dataset.available, 'true');
  assert.deepEqual(doc.getElementById('bt-template').children.map((o) => o.value), ['ma_cross', 'buy_and_hold', '__rsl__']);
  assert.equal(doc.getElementById('bt-costs').children.find((o) => o.selected)?.value, 'tse');
  assert.equal(doc.getElementById('backtest-lab').hidden, true, 'legacy lab hidden when /v1 exists and the lab route does not');
  doc.getElementById('bt-param-fast').value = '12';
  const r = await ctl.runBacktest();
  assert.equal(r.run_id, BT.run_id);
  const call = f.calls.find((c) => c.path === '/v1/backtest');
  assert.equal(call.headers['X-API-Key'], KEY);
  assert.deepEqual(call.body.strategy, { template: 'ma_cross', params: { ma: 'SMA', fast: 12, slow: 30 } });
  assert.equal(call.body.bars.length, 200, 'the active chart bars, not a server-side series');
  assert.equal(call.body.input_trust, 'SYNTHETIC_OR_PAPER');
  assert.equal(doc.getElementById('backtest-trust').dataset.trust, 'SYNTHETIC_OR_PAPER');
  const metrics = doc.getElementById('backtest-metrics');
  assert.equal(metrics.dataset.runId, BT.run_id);
  assert.match(text(metrics.findAll((e) => e.dataset.metric === 'total_return')[0]), /−۱۶٫۶٪/);
  assert.equal(doc.getElementById('bt-trades').findAll((e) => e.tagName === 'TR' && e.classList.contains('bt-trade')).length, 2);
  assert.equal(doc.getElementById('bt-equity').dataset.points, '4');
  assert.equal(doc.getElementById('backtest-limitations').children.length, 1);
});

test('backtest panel: server data option sends a seeded source for the API instrument id', async () => {
  const { f, doc, ctl } = backtestHarness();
  await ctl.probe();
  doc.getElementById('bt-data').value = 'server';
  await ctl.runBacktest();
  const body = f.calls.find((c) => c.path === '/v1/backtest').body;
  assert.equal('bars' in body, false);
  assert.equal(body.source.instrument, 'IR_TSE:KHABR');
  assert.equal(body.source.timeframe, '1D');
});

test('backtest panel: walk-forward posts template + grid + windows and renders OOS folds', async () => {
  const { f, doc, ctl } = backtestHarness();
  await ctl.probe();
  assert.equal(doc.getElementById('bt-grid').value, JSON.stringify({ fast: [5, 10, 15], slow: [15, 30, 45] }));
  doc.getElementById('bt-grid').value = '{"fast":[5,10],"slow":[20,30]}';
  await ctl.runWalkForward();
  const body = f.calls.find((c) => c.path === '/v1/walkforward').body;
  assert.equal(body.template, 'ma_cross');
  assert.deepEqual(body.grid, { fast: [5, 10], slow: [20, 30] });
  assert.ok(body.train_bars >= 30 && body.test_bars >= 10 && body.n_splits === 3);
  assert.equal(doc.getElementById('wf-folds').findAll((e) => e.classList.contains('wf-fold')).length, 2);
  assert.match(text(doc.getElementById('wf-note')), /Judge by OOS only/);
  assert.equal(doc.getElementById('backtest-trust').dataset.trust, 'SYNTHETIC_OR_PAPER');
  // RSL strategies cannot walk-forward (server takes a template)
  doc.getElementById('bt-template').value = '__rsl__';
  doc.getElementById('bt-template').fire('change');
  assert.equal(doc.getElementById('bt-run-walkforward').disabled, true);
  assert.equal(doc.getElementById('backtest-rsl').hidden, false);
});

test('backtest panel: without a key the server refusal is shown with the settings hint; bad grid is refused locally', async () => {
  const { f, doc, client, ctl } = backtestHarness();
  client.setApiKey(null);
  await ctl.probe();
  ctl.onShow();
  assert.equal(doc.getElementById('backtest-auth-note').dataset.key, 'false');
  assert.equal(await ctl.runBacktest(), null);
  const box = doc.getElementById('backtest-result').findAll((e) => e.classList.contains('w2-refusal'))[0];
  assert.equal(box.dataset.code, 'AUTH_INVALID');
  assert.match(text(box), /تنظیمات/);
  doc.getElementById('bt-grid').value = '{not json';
  const before = f.calls.filter((c) => c.path === '/v1/walkforward').length;
  await ctl.runWalkForward();
  assert.equal(f.calls.filter((c) => c.path === '/v1/walkforward').length, before, 'no request with an invalid grid');
  assert.equal(doc.getElementById('backtest-result').findAll((e) => e.classList.contains('w2-refusal'))[0].dataset.code, 'INVALID_GRID');
});

test('backtest panel: no /v1 backtest → says so and keeps the legacy lab', async () => {
  const { doc, ctl } = backtestHarness({ 'GET /openapi.json': openapi(['/v1/bars', '/api/v10/strategylab/backtest']) });
  await ctl.probe();
  assert.equal(doc.getElementById('backtest-v1').hidden, true);
  assert.equal(doc.getElementById('backtest-lab').hidden, false);
  assert.equal(doc.getElementById('backtest-run').disabled, false);
  assert.match(text(doc.getElementById('backtest-availability')), /وجود ندارد/);
  assert.equal(await ctl.runBacktest(), null);
});

/* ------------------------------------------------------------------ screener */

test('conditions translate to the server filter DSL only when every indicator exists there', () => {
  assert.equal(conditionsToExpression([{ indicator: 'RSI', period: 14, op: '<', compare: 'value', value: 30 }, { indicator: 'SMA', period: 50, op: '>', compare: 'close' }]), 'rsi(14) < 30 and close > sma(50)');
  assert.equal(conditionsToExpression([{ indicator: 'CCI', period: 20, op: '<', compare: 'value', value: -100 }]), null);
  assert.equal(conditionsToExpression([]), null);
  assert.equal(conditionsToExpression([{ indicator: 'RSI', period: 0, op: '<', compare: 'value', value: 3 }]), null);
  assert.equal(lastFinite([1, 2, null, NaN]), 2);
  assert.deepEqual(evaluateWithValues([{ close: 10 }], [{ op: '<', compare: 'close' }], [12]).pass, true);
  assert.deepEqual(evaluateWithValues([{ close: 10 }], [{ op: '<', compare: 'value', value: 5 }], [null]).pass, false);
});

const SCREEN = { expression: 'rsi(14) < 50', normalized: 'rsi(14) < 50', universe: 9, matched: 2, trust: 'SYNTHETIC_OR_PAPER', as_of: '2026-12-15',
  rows: [{ instrument_id: 'IR_TSE:PNES', symbol: 'شپنا', name: 'پالایش', close: 10516, change_pct: -2.19, evidence: { rsi_14: 25.9 } },
    { instrument_id: 'IR_TSE:KHABR', symbol: 'اخابر', name: 'مخابرات', close: 11306, change_pct: -0.78, evidence: { rsi_14: 45.4 } }] };
const FIELDS = { fields: { close: 'آخرین قیمت' }, functions: ['rsi', 'sma'], presets: [{ id: 'rsi_oversold', nameFa: 'RSI زیر ۳۰', expr: 'rsi(14) < 30' }] };

function screenerHarness(routes) {
  const f = fakeFetch({ 'GET /openapi.json': openapi(QUANT_PATHS), 'GET /v1/screener/fields': () => response(200, FIELDS), ...routes });
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const adapter = { listSymbols: () => [{ id: 'اخابر', name: 'مخابرات' }], getSeries: async () => ({ bars: chartBars(60), dataSource: 'api' }) };
  const ctl = mountScreenerPanel({ root, doc, app: fakeApp(), client: createApiClient({ fetch: f }), adapter });
  return { f, doc, ctl };
}

test('screener prefers the server: conditions → DSL, server order kept, path labelled', async () => {
  const { f, doc, ctl } = screenerHarness({ 'POST /v1/screener': () => response(200, SCREEN) });
  const rows = await ctl.run();
  const call = f.calls.find((c) => c.path === '/v1/screener');
  assert.equal(call.body.expression, 'rsi(14) < 50');
  assert.equal('X-API-Key' in call.headers, false, 'screening is a read');
  assert.deepEqual(rows.map((r) => r.symbol), ['شپنا', 'اخابر']);
  assert.equal(doc.getElementById('screener-path').dataset.path, 'server');
  assert.match(doc.getElementById('screener-status').textContent, /۲ از ۹/);
  assert.equal(doc.getElementById('screener-presets').hidden, false);
  // a typed expression wins over the conditions
  doc.getElementById('screener-expr').value = 'close > sma(50)';
  await ctl.run();
  assert.equal(f.calls.filter((c) => c.path === '/v1/screener').at(-1).body.expression, 'close > sma(50)');
});

test('screener: a server refusal is shown, not replaced by a local run', async () => {
  const { f, doc, ctl } = screenerHarness({ 'POST /v1/screener': () => refusal(422, 'INVALID_INPUT', 'unknown field foo') });
  doc.getElementById('screener-expr').value = 'foo > 1';
  const rows = await ctl.run();
  assert.deepEqual(rows, []);
  assert.equal(ctl.state.error.code, 'INVALID_INPUT');
  assert.equal(doc.getElementById('screener-status').findAll((e) => e.classList.contains('w2-refusal')).length, 1);
  assert.equal(f.calls.filter((c) => c.path.startsWith('/v1/indicators/')).length, 0);
});

test('screener: unreachable server → local run with /v1/indicators values, and says so', async () => {
  const rsi = Array.from({ length: 60 }, (_, i) => (i < 14 ? null : 42));
  const { f, doc, ctl } = screenerHarness({
    'POST /v1/screener': () => response(502, 'bad gateway', { version: null }),
    'POST /v1/indicators/RSI': () => response(200, { id: 'RSI', outputs: { RSI: rsi }, trust: 'SYNTHETIC_OR_PAPER' }),
  });
  const rows = await ctl.run();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pass, true);
  assert.deepEqual(rows[0].values, [42]);
  const ind = f.calls.find((c) => c.path === '/v1/indicators/RSI');
  assert.deepEqual(ind.body.params, { period: 14 });
  assert.equal(ind.body.bars.length, 60);
  assert.equal(doc.getElementById('screener-path').dataset.path, 'server-indicators');
  assert.match(doc.getElementById('screener-path').textContent, /در دسترس نبود/);
});

test('screener: no server routes → chart-core locally (unchanged behaviour)', async () => {
  const { doc, ctl } = screenerHarness({ 'GET /openapi.json': openapi(['/v1/bars']) });
  const rows = await ctl.run();
  assert.equal(rows.length, 1);
  assert.equal(doc.getElementById('screener-path').dataset.api, 'false');
  assert.match(doc.getElementById('screener-path').textContent, /\/v1\/indicators/);
  assert.equal(doc.getElementById('screener-server').hidden, true);
});

/* ------------------------------------------------------------------ alerts */

test('panel alerts map to the server rule shape (direction flip for price-vs-line)', () => {
  const price = makeAlert({ symbol: 'اخابر', kind: 'price', condition: 'cross-up', value: 11000, now: 1 });
  assert.deepEqual(toServerAlert(price, { instrument: 'IR_TSE:KHABR', armedAt: 5 }), {
    instrument: 'IR_TSE:KHABR', timeframe: '1D', trigger: 'once', channels: ['in_app'], note: 'اخابر: قیمت عبور به بالا ۱۱٬۰۰۰', armed_at: 5, kind: 'price', params: { level: 11000, direction: 'up' },
  });
  const lvl = makeAlert({ symbol: 'x', kind: 'indicator', indicator: 'RSI', period: 14, condition: 'cross-down', value: 30, now: 2 });
  assert.deepEqual(toServerAlert(lvl, { instrument: 'X' }).params, { indicator: { id: 'RSI', params: { period: 14 } }, level: 30, direction: 'down' });
  assert.equal('armed_at' in toServerAlert(lvl, { instrument: 'X' }), false);
  const line = makeAlert({ symbol: 'x', kind: 'indicator', indicator: 'SMA', period: 20, target: 'price', condition: 'cross-up', now: 3 });
  assert.deepEqual(toServerAlert(line, { instrument: 'X' }).params, { indicator: { id: 'SMA', params: { period: 20 } }, other: 'close', direction: 'down' });
  assert.deepEqual(toServerAlert(price, { instrument: 'X' }).channels, ['in_app'], 'never an external channel');
});

test('alerts panel: server rules are created armed at the last shown bar and evaluated on the chart bars', async () => {
  const bars = chartBars(50);
  const rules = [];
  const inbox = [];
  const f = fakeFetch({
    'GET /openapi.json': openapi(QUANT_PATHS),
    'GET /v1/ai/gates': () => response(200, { gates: { external_notifications: false } }),
    'GET /v1/alerts': () => response(200, { count: rules.length, alerts: rules, external_notifications: false }),
    'GET /v1/alerts/inbox': () => response(200, { count: inbox.length, events: inbox }),
    'POST /v1/alerts': (u, init, body) => {
      if (init.headers['X-API-Key'] !== KEY) return refusal(401, 'AUTH_INVALID');
      const rule = { ...body, id: 'al-1', status: 'active', fired_count: 0 };
      rules.push(rule);
      return response(201, rule);
    },
    'POST /v1/alerts/evaluate': (u, init, body) => {
      const ev = { alert_id: 'al-1', event: 'cross_up', bar_time: bars[49].time, instrument: 'IR_TSE:KHABR', trust: 'SYNTHETIC_OR_PAPER', message_fa: 'هشدار قیمت IR_TSE:KHABR: عبور به بالا' };
      inbox.push(ev);
      rules[0].fired_count = 1;
      rules[0].status = 'fired';
      return response(200, { evaluated: body.ids.length, events: [ev], trust: 'SYNTHETIC_OR_PAPER' });
    },
  });
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const announced = [];
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const ctl = mountAlertsPanel({ root, doc, app: fakeApp(() => bars), client: createApiClient({ fetch: f, apiKey: KEY }), storage, announce: (t) => announced.push(t), dock: fakeDock });
  await ctl.probeServer();
  assert.equal(doc.getElementById('alert-server-section').hidden, false);
  assert.equal(doc.getElementById('alert-server').parentNode.hidden, false);
  doc.getElementById('alert-symbol').value = 'اخابر';
  doc.getElementById('alert-kind').value = 'price';
  doc.getElementById('alert-condition').value = 'cross-up';
  doc.getElementById('alert-value').value = '140';
  doc.getElementById('alert-server').checked = true;
  ctl.create();
  for (let i = 0; i < 5; i += 1) await tick();
  const created = f.calls.find((c) => c.method === 'POST' && c.path === '/v1/alerts').body;
  assert.equal(created.instrument, 'IR_TSE:KHABR');
  assert.equal(created.armed_at, bars[49].time);
  assert.deepEqual(created.params, { level: 140, direction: 'up' });
  assert.equal(ctl.alerts[0].serverId, 'al-1');
  assert.equal(doc.getElementById('alert-server-list').children.length, 1);
  const out = await ctl.evaluateServer();
  assert.equal(out.events.length, 1);
  const ev = f.calls.find((c) => c.path === '/v1/alerts/evaluate').body;
  assert.deepEqual(ev.ids, ['al-1']);
  assert.equal(ev.bars['IR_TSE:KHABR'].length, 50, 'the bars the chart shows (replay cutoff respected)');
  assert.equal(doc.getElementById('alert-server-inbox').children[0].dataset.trust, 'SYNTHETIC_OR_PAPER');
  assert.ok(announced.some((t) => t.includes('عبور به بالا')));
});

test('alerts panel: server create without a key shows AUTH_INVALID; no server routes → section hidden', async () => {
  const f = fakeFetch({ 'GET /openapi.json': openapi(QUANT_PATHS), 'GET /v1/alerts': () => response(200, { alerts: [] }), 'GET /v1/alerts/inbox': () => response(200, { events: [] }), 'POST /v1/alerts': () => refusal(401, 'AUTH_INVALID') });
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const ctl = mountAlertsPanel({ root, doc, app: fakeApp(), client: createApiClient({ fetch: f }), storage: null, dock: fakeDock });
  await ctl.probeServer();
  assert.equal(await ctl.createServer(makeAlert({ symbol: 'اخابر', value: 1, now: 9 })), null);
  assert.equal(doc.getElementById('alert-server-status').findAll((e) => e.classList.contains('w2-refusal'))[0].dataset.code, 'AUTH_INVALID');
  const f2 = fakeFetch({ 'GET /openapi.json': openapi(['/v1/bars']) });
  const doc2 = new StubDocument();
  const root2 = doc2.createElement('section');
  doc2.body.appendChild(root2);
  const ctl2 = mountAlertsPanel({ root: root2, doc: doc2, app: fakeApp(), client: createApiClient({ fetch: f2 }), storage: null });
  await ctl2.probeServer();
  assert.equal(doc2.getElementById('alert-server-section').hidden, true);
  assert.equal(f2.calls.some((c) => c.path === '/v1/alerts'), false);
});
