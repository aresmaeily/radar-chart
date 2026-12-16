/**
 * D16 screener custom columns — web unit tests (pure validator + panel with a fake fetch
 * shaped like the real /v1/screener responses). The real-API path is e2e/d16-screener-columns.spec.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLUMN_CATALOG, ColumnError, SCREENER_CONFIG_KEY, addColumn, columnRefs, displayFa, normalizeConfig, parseExpression, removeColumn, requestColumns, validateColumns,
} from '../src/screener-columns.js';
import { createApiClient } from '../src/api-client.js';
import { mountScreenerPanel } from '../src/screener-panel.js';
import { StubDocument, StubElement } from './dom-stub.js';

StubElement.prototype.append ??= function append(...nodes) { for (const n of nodes.flat()) if (n) this.appendChild(n); };
StubDocument.prototype.createTextNode ??= function createTextNode(t) { const n = new StubElement('#text', this); n.textContent = String(t); return n; };

/* ------------------------------------------------------------------ validator (same table as tests/quant/test_screener_columns.py) */

const BAD = [
  [[{ name: 'x1', expr: 'foo(3)' }], 'INVALID_INPUT', 'UNKNOWN_FUNCTION', 'تابع ناشناخته'],
  [[{ name: 'x1', expr: 'sma(3, 4)' }], 'INVALID_INPUT', 'ARITY', 'دقیقاً یک آرگومان'],
  [[{ name: 'x1', expr: 'sma()' }], 'INVALID_INPUT', 'ARITY', 'دقیقاً یک آرگومان'],
  [[{ name: 'x1', expr: 'sma + 1' }], 'INVALID_INPUT', 'ARITY', 'با پرانتز'],
  [[{ name: 'x1', expr: 'sma(400)' }], 'PARAM_OUT_OF_BOUNDS', 'PARAM_RANGE', 'خارج از محدوده'],
  [[{ name: 'x1', expr: 'rsi(1)' }], 'PARAM_OUT_OF_BOUNDS', 'PARAM_RANGE', '2 تا 100'],
  [[{ name: 'x1', expr: 'sma(2.5)' }], 'INVALID_INPUT', 'PARAM_TYPE', 'عدد صحیح'],
  [[{ name: 'x1', expr: 'sma(close)' }], 'INVALID_INPUT', 'PARAM_TYPE', 'عدد صحیح'],
  [[{ name: 'close', expr: 'sma(3)' }], 'INVALID_INPUT', 'NAME_COLLISION', 'تداخل'],
  [[{ name: 'buy_power', expr: 'sma(3)' }], 'INVALID_INPUT', 'NAME_COLLISION', 'تداخل'],
  [[{ name: 'and', expr: 'sma(3)' }], 'INVALID_INPUT', 'NAME_COLLISION', 'رزرو'],
  [[{ name: 'x1', expr: 'sma(3)' }, { name: 'x1', expr: 'sma(4)' }], 'INVALID_INPUT', 'NAME_COLLISION', 'تکراری'],
  [[{ name: 'Bad-Name', expr: 'close' }], 'INVALID_INPUT', 'NAME_INVALID', 'نامعتبر'],
  [[{ name: '۱ستون', expr: 'close' }], 'INVALID_INPUT', 'NAME_INVALID', 'نامعتبر'],
  [Array.from({ length: 11 }, (_, i) => ({ name: `c${i}x`, expr: 'close' })), 'INVALID_INPUT', 'TOO_MANY_COLUMNS', 'حداکثر'],
  [[{ name: 'x1', expr: `${'close + '.repeat(30)}1` }], 'INVALID_INPUT', 'EXPR_TOO_LONG', 'حداکثر 160'],
  [[{ name: 'x1', expr: '   ' }], 'INVALID_INPUT', 'EXPR_EMPTY', 'خالی'],
  [[{ name: 'x1', expr: 'symbol', type: 'number' }], 'INVALID_INPUT', 'TYPE_MISMATCH', 'سازگار نیست'],
  [[{ name: 'x1', expr: 'close > 1', type: 'percent' }], 'INVALID_INPUT', 'TYPE_MISMATCH', 'سازگار نیست'],
  [[{ name: 'x1', expr: 'sma(5)', type: 'bool' }], 'INVALID_INPUT', 'TYPE_MISMATCH', 'سازگار نیست'],
  [[{ name: 'x1', expr: 'close', type: 'text' }], 'INVALID_INPUT', 'TYPE_MISMATCH', 'سازگار نیست'],
  [[{ name: 'x1', expr: 'symbol + 1', type: 'number' }], 'INVALID_INPUT', 'TYPE_MISMATCH', 'متنی'],
  [[{ name: 'x1', expr: 'close', type: 'date' }], 'INVALID_INPUT', 'TYPE_INVALID', 'مجاز نیست'],
  [[{ name: 'x1', expr: 'close', decimals: 9 }], 'INVALID_INPUT', 'DECIMALS_RANGE', 'اعشار'],
  [[{ name: 'x1', expr: 'close', decimals: -1 }], 'INVALID_INPUT', 'DECIMALS_RANGE', 'اعشار'],
  [[{ name: 'x1', expr: 'close', sort: 'up' }], 'INVALID_INPUT', 'SORT_INVALID', 'asc'],
  [[{ name: 'x1', expr: 'close', sort: 'asc' }, { name: 'x2', expr: 'close', sort: 'desc' }], 'INVALID_INPUT', 'SORT_INVALID', 'فقط یک ستون'],
  [[{ name: 'x1', expr: 'nope_field * 2' }], 'INVALID_INPUT', 'UNKNOWN_FIELD', 'فیلد ناشناخته'],
  [[{ name: 'x1', expr: 'close' }, { name: 'x2', expr: 'x1 * 2' }], 'INVALID_INPUT', 'UNKNOWN_FIELD', 'ستون دیگر'],
  [[{ name: 'x1', expr: 'buy_power' }], 'INPUT_UNAVAILABLE', 'INPUT_UNAVAILABLE', 'Owner-gated'],
  [[{ name: 'x1', expr: "__import__('os')" }], 'INVALID_INPUT', 'UNKNOWN_FUNCTION', 'تابع ناشناخته'],
  [[{ name: 'x1', expr: 'close.real' }], 'INVALID_INPUT', 'SYNTAX', 'غیرمجاز'],
  [[{ name: 'x1', expr: '[1][0]' }], 'INVALID_INPUT', 'SYNTAX', 'غیرمجاز'],
  [[{ name: 'x1', expr: 'close >' }], 'INVALID_INPUT', 'SYNTAX', 'نحوی'],
  [[{ name: 'x1', expr: "contains(close, 'x')", type: 'bool' }], 'INVALID_INPUT', 'ARITY', 'contains'],
];

test('client validator refuses the same columns as the server, with the same rule and code', () => {
  for (const [columns, code, rule, needle] of BAD) {
    assert.throws(() => validateColumns(columns), (e) => {
      assert.ok(e instanceof ColumnError, `${JSON.stringify(columns)}: ${e}`);
      assert.equal(e.rule, rule, `${JSON.stringify(columns).slice(0, 80)} → ${e.message}`);
      assert.equal(e.code, code);
      assert.ok(e.message.includes(needle), `${e.message} ∌ ${needle}`);
      assert.match(e.message, /[\u0600-\u06ff]/);
      return true;
    });
  }
});

test('valid columns normalise: case-insensitive functions, defaults, Persian digits in periods', () => {
  const cols = validateColumns([
    { name: 'rsi14', expr: 'RSI(14)', decimals: 1 },
    { name: 'sma_ratio', expr: 'SMA(۵۰)/Close', decimals: 4, sort: 'desc' },
    { name: 'chg', expr: 'change_pct(5)', type: 'percent' },
    { name: 'above', expr: 'close > sma(20) and not in_buy_queue', type: 'bool' },
    { name: 'steel', expr: "contains(name, 'فولاد')", type: 'bool' },
    { name: 'sym', expr: 'symbol', type: 'text', label: 'نماد' },
  ]);
  assert.deepEqual(cols.map((c) => [c.name, c.type, c.decimals]), [['rsi14', 'number', 1], ['sma_ratio', 'number', 4], ['chg', 'percent', 2], ['above', 'bool', 2], ['steel', 'bool', 2], ['sym', 'text', 2]]);
  assert.equal(parseExpression('a and (b or not c)').type, 'bool');
  assert.deepEqual(requestColumns({ columns: cols })[1], { name: 'sma_ratio', label: null, expr: 'SMA(۵۰)/Close', type: 'number', decimals: 4, sort: 'desc' });
});

test('filter ↔ column: references found outside strings and calls; removal refused unless cascade', () => {
  const cfg = normalizeConfig({ columns: [{ name: 'rsi14', expr: 'rsi(14)' }, { name: 'gap', expr: 'close - sma(20)' }], expression: "rsi14 < 30 and name contains 'gap'", sort: { by: 'rsi14', descending: false } });
  assert.deepEqual(columnRefs(cfg.expression, cfg.columns), ['rsi14']);
  assert.throws(() => removeColumn(cfg, 'rsi14'), (e) => e.rule === 'COLUMN_REFERENCED' && /حذف و پاک‌کردن عبارت/.test(e.message));
  const free = removeColumn(cfg, 'gap');
  assert.deepEqual(free.effects, []);
  assert.equal(free.config.expression, cfg.expression);
  const cascaded = removeColumn(cfg, 'rsi14', { cascade: true });
  assert.deepEqual(cascaded.effects, ['expression-cleared', 'sort-reset']);
  assert.equal(cascaded.config.expression, '');
  assert.deepEqual(cascaded.config.sort, { by: null, descending: true });
  assert.throws(() => addColumn(cfg, { name: 'rsi14', expr: 'rsi(7)' }), (e) => e.rule === 'NAME_COLLISION');
  assert.throws(() => normalizeConfig({ columns: [], sort: { by: 'gone' } }), (e) => e.rule === 'SORT_UNKNOWN');
  assert.throws(() => normalizeConfig({ version: 9 }), (e) => e.rule === 'VERSION');
});

test('display: server fixed decimals kept, Persian digits, null is an explicit dash', () => {
  assert.equal(displayFa({ value: 12.5, display: '12.50' }), '۱۲٫۵۰');
  assert.equal(displayFa({ value: -1.2, display: '-1.20%' }), '−۱٫۲۰٪');
  assert.equal(displayFa({ value: true, display: 'true' }), 'بله');
  assert.equal(displayFa({ value: null, display: null, reason: 'داده کافی نیست' }), '—');
  assert.equal(COLUMN_CATALOG.max_columns, 10);
});

/* ------------------------------------------------------------------ panel with fake fetch */

const text = (el) => [el.textContent, ...el.children.map(text)].join(' ');

function response(status, body) {
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => (k.toLowerCase() === 'x-api-version' ? '1' : null) }, text: async () => JSON.stringify(body) };
}
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body });
    const handler = routes[`${init.method} ${path}`];
    return handler ? handler(body) : response(404, { api_version: '1', error: { code: 'NOT_FOUND', message: path, detail: null } });
  };
  fn.calls = calls;
  return fn;
}
const PATHS = ['/v1/screener', '/v1/screener/fields', '/v1/screener/columns/validate', '/v1/indicators'];
const openapi = () => response(200, { openapi: '3.1.0', paths: Object.fromEntries(PATHS.map((p) => [p, {}])) });
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
function fakeApp() {
  const app = {
    persisted: 0,
    section: null,
    getState: () => ({ charts: [], symbols: [] }),
    chooseSymbol: () => {},
    persist() { app.persisted += 1; },
    getScreenerConfig: () => (app.provider ? app.provider.get() : app.section),
    registerScreenerConfig(p) { app.provider = p; },
  };
  return app;
}
const ROWS = (cols) => ({
  expression: 'x', universe: 3, matched: 2, rejected: 0, trust: 'SYNTHETIC_OR_PAPER', as_of: '2026-12-15', columns: cols, column_refs: [],
  sort: { by: 'rsi14', descending: true, ties: 'symbol', nulls: 'last' },
  rows: [
    { instrument_id: 'A', symbol: 'شپنا', close: 10, change_pct: 1, evidence: { pl: 10 }, columns: { rsi14: { value: 61.2, display: '61.2', reason: null }, s200: { value: null, display: null, reason: 'داده کافی نیست: sma(200) به 200 کندل نیاز دارد؛ 41 کندل موجود است' } } },
    { instrument_id: 'B', symbol: 'اخابر', close: 11, change_pct: -1, evidence: { pl: 11 }, columns: { rsi14: { value: 40, display: '40.0', reason: null }, s200: { value: null, display: null, reason: 'داده کافی نیست' } } },
  ],
  not_evaluable: [{ instrument_id: 'C', symbol: 'فولاد', reason: 'ستون «rsi14» مقدار ندارد: داده کافی نیست' }],
});

function harness({ storage = memStorage(), routes = {}, app = fakeApp() } = {}) {
  const f = fakeFetch({ 'GET /openapi.json': openapi, 'GET /v1/screener/fields': () => response(200, { fields: {}, functions: [], presets: [], columns: COLUMN_CATALOG }), ...routes });
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const adapter = { listSymbols: () => [], getSeries: async () => ({ bars: [], dataSource: 'synthetic' }) };
  const ctl = mountScreenerPanel({ root, doc, app, client: createApiClient({ fetch: f }), adapter, storage });
  return { f, doc, ctl, storage, app };
}

function typeColumn(doc, { name, label = '', expr, type = 'number', decimals = '2' }) {
  doc.getElementById('screener-col-name').value = name;
  doc.getElementById('screener-col-label').value = label;
  doc.getElementById('screener-col-expr').value = expr;
  doc.getElementById('screener-col-type').value = type;
  doc.getElementById('screener-col-decimals').value = decimals;
  doc.getElementById('screener-col-add').fire('click');
}

test('panel: add columns through the form, run sends columns + sort, cells render fixed decimals and explicit nulls', async () => {
  const s200 = { name: 's200', expr: 'sma(200)', type: 'number', decimals: 2 };
  const { f, doc, ctl, storage, app } = harness({ routes: { 'POST /v1/screener': (body) => response(200, ROWS(body.columns)) } });
  typeColumn(doc, { name: 'rsi14', label: 'RSI', expr: 'RSI(14)', decimals: '1' });
  typeColumn(doc, { name: s200.name, expr: s200.expr });
  assert.equal(doc.getElementById('screener-col-error').textContent, '');
  assert.deepEqual(doc.getElementById('screener-columns').children.map((li) => li.dataset.name), ['rsi14', 's200']);
  doc.getElementById('screener-sort').value = 'rsi14';
  doc.getElementById('screener-sort').fire('change');
  doc.getElementById('screener-expr').value = 'rsi14 > 0';
  await ctl.run();
  const call = f.calls.find((c) => c.path === '/v1/screener');
  assert.deepEqual(call.body.columns, [{ name: 'rsi14', label: 'RSI', expr: 'RSI(14)', type: 'number', decimals: 1 }, { name: 's200', label: null, expr: 'sma(200)', type: 'number', decimals: 2 }]);
  assert.equal(call.body.sort_by, 'rsi14');
  assert.equal(call.body.descending, true);
  assert.equal(call.body.expression, 'rsi14 > 0');
  const heads = doc.getElementById('screener-head').findAll((e) => e.classList.contains('screener-col-head'));
  assert.deepEqual(heads.map((th) => th.dataset.col), ['rsi14', 's200']);
  const cells = doc.getElementById('screener-rows').findAll((e) => e.classList.contains('screener-cell'));
  assert.deepEqual(cells.map((c) => c.textContent), ['۶۱٫۲', '—', '۴۰٫۰', '—']);
  const nul = cells[1];
  assert.equal(nul.dataset.null, 'true');
  assert.match(nul.getAttribute('title'), /داده کافی نیست: sma\(200\)/);
  assert.match(text(doc.getElementById('screener-notes').children[0]), /فولاد: ستون «rsi14» مقدار ندارد/);
  // persisted locally and pushed to the workspace (app.persist)
  const saved = JSON.parse(storage.getItem(SCREENER_CONFIG_KEY));
  assert.deepEqual(saved.columns.map((c) => c.name), ['rsi14', 's200']);
  assert.equal(saved.expression, 'rsi14 > 0');
  assert.deepEqual(saved.sort, { by: 'rsi14', descending: true });
  assert.ok(app.persisted >= 3);
  assert.deepEqual(app.getScreenerConfig().columns.map((c) => c.name), ['rsi14', 's200']);
});

test('panel: an invalid column is refused in the browser with a Persian message and no request', async () => {
  const { f, doc, ctl } = harness({ routes: { 'POST /v1/screener': (body) => response(200, ROWS(body.columns)) } });
  typeColumn(doc, { name: 'x1', expr: 'macd(3)' });
  assert.equal(doc.getElementById('screener-col-error').dataset.rule, 'UNKNOWN_FUNCTION');
  assert.match(doc.getElementById('screener-col-error').textContent, /تابع ناشناخته «macd»/);
  typeColumn(doc, { name: 'x1', expr: 'sma(0)' });
  assert.equal(doc.getElementById('screener-col-error').dataset.rule, 'PARAM_RANGE');
  typeColumn(doc, { name: 'close', expr: 'sma(5)' });
  assert.equal(doc.getElementById('screener-col-error').dataset.rule, 'NAME_COLLISION');
  assert.equal(doc.getElementById('screener-columns').children.length, 0);
  // a config made invalid behind the form's back (e.g. set by api) is refused before any request
  assert.equal(ctl.applyConfig({ columns: [{ name: 'ok1', expr: 'sma(5)' }] }).ok, true);
  ctl.state.config.columns.push({ name: 'bad', expr: 'sma(9999)', type: 'number', decimals: 2 });
  await ctl.run();
  assert.equal(f.calls.filter((c) => c.path === '/v1/screener').length, 0);
  assert.equal(doc.getElementById('screener-status').dataset.side, 'client');
});

test('panel: a server refusal with detail.column marks that column and shows the envelope', async () => {
  const env = { api_version: '1', error: { code: 'INVALID_INPUT', message: 'ستون «r1»: نوع «number» با عبارت متنی سازگار نیست', detail: { rule: 'TYPE_MISMATCH', column: 'r1' } } };
  const { doc, ctl } = harness({ routes: { 'POST /v1/screener': () => response(422, env) } });
  ctl.applyConfig({ columns: [{ name: 'r1', expr: 'rsi(14)' }] });
  doc.getElementById('screener-expr').value = 'close > 0';
  await ctl.run();
  assert.equal(doc.getElementById('screener-status').findAll((e) => e.classList.contains('w2-refusal')).length, 1);
  assert.equal(doc.getElementById('screener-col-error').dataset.rule, 'TYPE_MISMATCH');
  assert.equal(doc.getElementById('screener-columns').children[0].dataset.invalid, 'true');
  assert.equal(doc.getElementById('screener-rows').children.length, 0);
});

test('panel: removing a referenced column is refused; the explicit cascade clears the filter and resets sort', () => {
  const { doc, ctl, storage } = harness();
  ctl.applyConfig({ columns: [{ name: 'rsi14', expr: 'rsi(14)' }, { name: 'gap', expr: 'close - sma(5)' }], expression: 'rsi14 < 30', sort: { by: 'rsi14', descending: false } });
  const li = doc.getElementById('screener-columns').children[0];
  assert.equal(li.dataset.referenced, 'true');
  li.findAll((e) => e.classList.contains('screener-col-remove'))[0].fire('click');
  assert.equal(doc.getElementById('screener-col-error').dataset.rule, 'COLUMN_REFERENCED');
  assert.equal(doc.getElementById('screener-columns').children.length, 2);
  doc.getElementById('screener-col-cascade').fire('click');
  assert.deepEqual(doc.getElementById('screener-columns').children.map((x) => x.dataset.name), ['gap']);
  assert.equal(doc.getElementById('screener-expr').value, '');
  assert.match(doc.getElementById('screener-col-error').textContent, /عبارت غربال که به آن ارجاع داشت پاک شد/);
  const saved = JSON.parse(storage.getItem(SCREENER_CONFIG_KEY));
  assert.deepEqual(saved, { version: 1, columns: [{ name: 'gap', label: null, expr: 'close - sma(5)', type: 'number', decimals: 2, sort: null }], expression: '', sort: { by: null, descending: true } });
});

test('panel: restores from the workspace section first, else the local key; a corrupt saved config is reported, not half-applied', () => {
  const local = { version: 1, columns: [{ name: 'loc1', expr: 'close' }], expression: 'loc1 > 0', sort: { by: null, descending: true } };
  const a = harness({ storage: memStorage({ [SCREENER_CONFIG_KEY]: JSON.stringify(local) }) });
  assert.deepEqual(a.ctl.getConfig().columns.map((c) => c.name), ['loc1']);
  assert.equal(a.doc.getElementById('screener-expr').value, 'loc1 > 0');

  const app = fakeApp();
  app.section = { version: 1, columns: [{ name: 'ws1', expr: 'rsi(14)', type: 'number', decimals: 1 }], expression: 'ws1 < 30', sort: { by: 'ws1', descending: false } };
  const b = harness({ storage: memStorage({ [SCREENER_CONFIG_KEY]: JSON.stringify(local) }), app });
  assert.deepEqual(b.ctl.getConfig().columns.map((c) => c.name), ['ws1']);
  assert.equal(b.doc.getElementById('screener-sort').value, 'ws1');
  assert.equal(b.doc.getElementById('screener-sort-dir').value, 'asc');
  // api setter (what D13 import / app.setScreenerConfig calls) validates
  const bad = app.provider.set({ columns: [{ name: 'x', expr: 'close' }] });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.rule, 'NAME_INVALID');
  assert.deepEqual(b.ctl.getConfig().columns.map((c) => c.name), ['ws1'], 'refused config leaves the current one');
  assert.equal(app.provider.set({ columns: [{ name: 'ok2', expr: 'ema(9)' }] }).ok, true);
  assert.deepEqual(app.getScreenerConfig().columns.map((c) => c.name), ['ok2']);

  const c = harness({ storage: memStorage({ [SCREENER_CONFIG_KEY]: JSON.stringify({ columns: [{ name: 'zz', expr: 'evil(1)' }] }) }) });
  assert.deepEqual(c.ctl.getConfig().columns, []);
  assert.equal(c.doc.getElementById('screener-col-error').dataset.rule, 'UNKNOWN_FUNCTION');
});

test('panel: columns are server-only; the local fallback says so instead of inventing values', async () => {
  const { doc, ctl } = harness({ routes: { 'GET /openapi.json': () => response(200, { openapi: '3.1.0', paths: { '/v1/bars': {} } }) } });
  ctl.applyConfig({ columns: [{ name: 'r1', expr: 'rsi(14)' }] });
  await ctl.run();
  assert.equal(doc.getElementById('screener-path').dataset.path, 'local');
  assert.match(text(doc.getElementById('screener-notes')), /فقط در غربال سمت سرور/);
  assert.equal(doc.getElementById('screener-rows').findAll((e) => e.classList?.contains('screener-cell')).length, 0);
});
