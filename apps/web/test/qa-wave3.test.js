/**
 * Wave-3 QA regressions (docs/qa/DEFECTS.md DEF-W3-003..006) — unit level.
 * The browser-level counterparts live in e2e/qa-wave3.spec.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mountApp, REQUIRED_IDS } from '../src/app.js';
import { SyntheticFeedAdapter, SYNTHETIC_HISTORY_FLOOR_MS } from '../src/synthetic-feed.js';
import { formatDate, chartFormatters, isoFallback } from '../src/jalali.js';
import { makeAlert, loadAlerts, mountAlertsPanel, finiteLevel, ALERTS_KEY } from '../src/alerts-panel.js';
import { resolveSymbol, mountWatchlistPanel, WATCHLIST_KEY } from '../src/watchlist-panel.js';
import { createApiClient, describeApiError, isAuthRefusal, parseRetryAfter, ApiRefusal } from '../src/api-client.js';
import { refusalBox } from '../src/panel-dom.js';
import { StubDocument, StubElement, recordingChartFactory, MemoryStorage } from './dom-stub.js';

StubElement.prototype.append ??= function append(...nodes) { for (const n of nodes.flat()) if (n) this.appendChild(n); };
StubDocument.prototype.createTextNode ??= function createTextNode(t) { const n = new StubElement('#text', this); n.textContent = String(t); return n; };

const text = (el) => [el.textContent, ...el.children.map(text)].join(' ');
const tick = () => new Promise((r) => setTimeout(r, 0));

/* ------------------------------------------------------------ DEF-W3-003 */

test('DEF-W3-003: custom timeframe has an upper bound with a Persian validation message', async () => {
  const doc = StubDocument.withIds(REQUIRED_IDS);
  const recorder = recordingChartFactory();
  const app = mountApp({ document: doc, createChart: recorder.createChart, adapters: [new SyntheticFeedAdapter()], storage: new MemoryStorage(), autoLoad: false });
  const input = doc.getElementById('tf-custom-input');
  for (const bad of ['400D', '5000D', '99999D', '1200M', '53W', '25h']) {
    input.value = bad;
    doc.getElementById('tf-custom-apply').fire('click');
    assert.equal(input.getAttribute('aria-invalid'), 'true', bad);
    assert.notEqual(app.getState().charts[0].timeframe, bad, bad);
    assert.match(doc.getElementById('toast').textContent, /خارج از بازه مجاز/, bad);
  }
  input.value = '7q';
  doc.getElementById('tf-custom-apply').fire('click');
  assert.match(doc.getElementById('toast').textContent, /نامعتبر/);
  input.value = '365D'; // the bound itself is accepted
  doc.getElementById('tf-custom-apply').fire('click');
  assert.equal(input.getAttribute('aria-invalid'), 'false');
  assert.equal(app.getState().charts[0].timeframe, '365D');
});

test('DEF-W3-003: the synthetic feed never dates a bar before its plausible-history floor', () => {
  const feed = new SyntheticFeedAdapter({ now: () => Date.UTC(2026, 11, 16) });
  for (const tf of ['99999D', '1200M', '20000D']) {
    assert.throws(() => feed.getSeries({ symbol: 'فولاد', timeframe: tf, limit: 1500 }), (e) => e.code === 'PARAM_OUT_OF_BOUNDS', tf);
  }
  for (const tf of ['1D', '30D', '365D', '400D', '5000D', '1W', '52W', '12M', '120M', '24h', '1440m']) {
    const { bars } = feed.getSeries({ symbol: 'فولاد', timeframe: tf, limit: 1500 });
    assert.ok(bars.length >= 1, tf);
    assert.ok(bars[0].time >= SYNTHETIC_HISTORY_FLOOR_MS, `${tf} starts at ${new Date(bars[0].time).toISOString()}`);
    assert.ok(bars.every((b, i) => Number.isFinite(b.time) && (i === 0 || b.time > bars[i - 1].time)), tf);
    assert.ok(bars.at(-1).time < Date.UTC(2026, 11, 16), tf);
  }
  // fine timeframes still get the full requested history
  assert.equal(feed.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 1500 }).bars.length, 1500);
});

test('DEF-W3-003: Jalali formatting never throws; out-of-range instants fall back to ISO', () => {
  const far = [-50077440000000, Date.UTC(40000, 0, 1), 8.64e15, -8.64e15, NaN, Infinity];
  for (const ms of far) {
    assert.doesNotThrow(() => formatDate(ms), String(ms));
    assert.doesNotThrow(() => formatDate(ms, { calendar: 'gregorian' }), String(ms));
    assert.equal(typeof formatDate(ms, { digits: 'latin' }), 'string');
  }
  assert.equal(formatDate(Date.UTC(40000, 0, 1), { digits: 'latin' }), '+040000-01-01');
  assert.equal(isoFallback(NaN, { digits: 'latin' }), '—');
  const f = chartFormatters({ calendar: 'jalali', digits: 'latin' });
  for (const sec of [-50077440000, Date.UTC(40000, 0, 1) / 1000]) {
    for (const type of [0, 1, 2, 3, 4]) assert.doesNotThrow(() => f.tickMarkFormatter(sec, type), `${sec}/${type}`);
    assert.doesNotThrow(() => f.timeFormatter(sec));
  }
  assert.equal(f.tickMarkFormatter(Date.UTC(40000, 0, 1) / 1000, 0), '+040000');
  // in range: unchanged Jalali output
  assert.equal(formatDate(Date.UTC(2026, 11, 12, 12), { digits: 'latin' }), '1405/09/21');
});

/* ------------------------------------------------------------ DEF-W3-004 */

test('DEF-W3-004: a price alert needs a finite numeric level', () => {
  for (const value of [null, undefined, '', '   ', 'abc', NaN, Infinity, -Infinity, '1e400', '-1e309', true]) {
    assert.throws(() => makeAlert({ symbol: 'X', kind: 'price', value }), /سطح/, String(value));
  }
  assert.throws(() => makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'RSI', period: 14, target: 'level', value: '' }), /سطح/);
  assert.equal(makeAlert({ symbol: 'X', kind: 'price', value: '0' }).value, 0);
  assert.equal(makeAlert({ symbol: 'X', kind: 'price', value: ' 105.5 ' }).value, 105.5);
  assert.equal(makeAlert({ symbol: 'X', kind: 'indicator', indicator: 'SMA', period: 5, target: 'price' }).value, null);
  assert.equal(finiteLevel(''), null);
  assert.equal(finiteLevel(-2), -2);
});

test('DEF-W3-004: the form refuses an empty level inline and stores nothing; old null-level alerts are dropped on load', () => {
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const app = { getState: () => ({ charts: [{ id: 'c1', symbol: 'X', timeframe: '1D' }], activeChartId: 'c1', symbols: [{ id: 'X' }] }), visibleBars: () => [], subscribe: () => () => {} };
  const ctl = mountAlertsPanel({ root, doc, app, client: createApiClient({ fetch: async () => { throw new Error('offline'); } }), storage });
  doc.getElementById('alert-symbol').value = 'X';
  doc.getElementById('alert-kind').value = 'price';
  doc.getElementById('alert-condition').value = 'cross-up';
  doc.getElementById('alert-value').value = '';
  for (let i = 0; i < 4; i += 1) assert.equal(ctl.create(), null);
  assert.match(doc.getElementById('alert-error').textContent, /سطح قیمت لازم است/);
  assert.equal(doc.getElementById('alert-value').getAttribute('aria-invalid'), 'true');
  assert.equal(ctl.alerts.length, 0);
  assert.equal(store.has(ALERTS_KEY), false);
  store.set(ALERTS_KEY, JSON.stringify([{ id: 'a1', symbol: 'X', kind: 'price', value: null, active: true, fired: [] }, { id: 'a2', symbol: 'X', kind: 'price', value: 10, active: true, fired: [] }]));
  assert.deepEqual(loadAlerts(storage).map((a) => a.id), ['a2']);
});

/* ------------------------------------------------------------ DEF-W3-005 */

const CATALOG = [{ id: 'فولاد', name: 'فولاد مبارکه اصفهان' }, { id: 'خودرو', name: 'ایران خودرو' }, { id: 'کگل', name: 'معدنی و صنعتی گل‌گهر' }];

test('DEF-W3-005: watchlist symbols resolve only to catalogue instruments', () => {
  assert.equal(resolveSymbol(CATALOG, 'فولاد'), 'فولاد');
  assert.equal(resolveSymbol(CATALOG, 'فول'), 'فولاد');
  assert.equal(resolveSymbol(CATALOG, 'كگل'), 'کگل'); // Arabic Kaf
  assert.equal(resolveSymbol(CATALOG, 'ایران خودرو'), 'خودرو');
  for (const bad of ['NOPE_SYMBOL', '<img src=x onerror=alert(1)>', 'x', '   ', '', null]) assert.equal(resolveSymbol(CATALOG, bad), null, String(bad));
});

test('DEF-W3-005: the panel refuses unknown symbols and never prices one (even if persisted earlier)', async () => {
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const store = new Map([[WATCHLIST_KEY, JSON.stringify({ active: 'L', lists: { L: ['فولاد', 'NOPE_SYMBOL'] } })]]);
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const asked = [];
  const adapter = { getSeries: async ({ symbol }) => { asked.push(symbol); return new SyntheticFeedAdapter().getSeries({ symbol, timeframe: '1D', limit: 30 }); } };
  const app = { getState: () => ({ symbols: CATALOG, charts: [] }), chooseSymbol: () => {} };
  const ctl = mountWatchlistPanel({ root, doc, app, adapter, storage });
  assert.equal(ctl.addSymbol('NOPE_SYMBOL2'), null);
  assert.equal(ctl.addSymbol('<img src=x onerror=alert(1)>'), null);
  assert.match(doc.getElementById('wl-error').textContent, /در فهرست نمادها نیست/);
  assert.deepEqual(ctl.data.lists.L, ['فولاد', 'NOPE_SYMBOL']);
  assert.equal(ctl.addSymbol('خودر'), 'خودرو');
  await ctl.loadQuotes();
  await tick();
  assert.equal(asked.includes('NOPE_SYMBOL'), false, 'no series is requested for a non-instrument');
  assert.equal(ctl.quotes.get('NOPE_SYMBOL').last, null);
  assert.equal(ctl.quotes.get('NOPE_SYMBOL').unknown, true);
  assert.ok(Number.isFinite(ctl.quotes.get('فولاد').last));
  const row = doc.getElementById('wl-rows').children.find((r) => r.dataset.symbol === 'NOPE_SYMBOL');
  assert.equal(row.dataset.unknown, '1');
  assert.doesNotMatch(text(row), /[۰-۹]/, 'no price digits on an unknown row');
});

/* ------------------------------------------------------------ DEF-W3-006 */

function response(status, body, headers = {}) {
  const h = new Map(Object.entries({ 'x-api-version': '1', ...headers }).map(([k, v]) => [k.toLowerCase(), String(v)]));
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => h.get(k.toLowerCase()) ?? null }, text: async () => JSON.stringify(body) };
}

test('DEF-W3-006: Retry-After parsing — absent → null, never 0; ceil ≥ 1; HTTP-date', () => {
  assert.equal(parseRetryAfter(null), null);
  assert.equal(parseRetryAfter(undefined), null);
  assert.equal(parseRetryAfter(''), null);
  assert.equal(parseRetryAfter('soon'), null);
  assert.equal(parseRetryAfter('0'), 1);
  assert.equal(parseRetryAfter('2'), 2);
  assert.equal(parseRetryAfter('1.2'), 2);
  const now = Date.UTC(2026, 11, 16, 6, 0, 0) + 300;
  assert.equal(parseRetryAfter(new Date(now - 300 + 5000).toUTCString(), now), 5); // 4.7 s → ceil 5
  assert.equal(parseRetryAfter(new Date(now - 60000).toUTCString(), now), 1);
});

test('DEF-W3-006: 401/403/422 refusals carry no retry hint; 429 shows the header value', async () => {
  const env = (code) => ({ api_version: '1', error: { code, message: code, detail: null } });
  const routes = {
    '/v1/backtest': () => response(401, env('AUTH_INVALID')),
    '/v1/alerts': () => response(403, env('FORBIDDEN')),
    '/v1/screener': () => response(422, env('INVALID_INPUT')),
    '/v1/meta': () => response(429, env('RATE_LIMITED'), { 'Retry-After': '2' }),
  };
  const c = createApiClient({ fetch: async (url) => routes[url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]]() });
  const doc = new StubDocument();
  for (const call of [() => c.backtest({}), () => c.alerts.create({}), () => c.screener({})]) {
    const e = await call().catch((x) => x);
    assert.ok(e instanceof ApiRefusal, String(e));
    assert.equal(e.retryAfter, null, e.code);
    assert.doesNotMatch(describeApiError(e), /تلاش دوباره/);
    assert.doesNotMatch(text(refusalBox(doc, e)), /تلاش دوباره|0 ثانیه/);
  }
  const rl = await c.meta().catch((x) => x);
  assert.equal(rl.retryAfter, 2);
  assert.match(describeApiError(rl), /تلاش دوباره پس از 2 ثانیه/);
  assert.match(text(refusalBox(doc, rl)), /تلاش دوباره پس از ۲ ثانیه/);
  // a stale error object with retryAfter 0 still never renders "0 s"
  assert.match(text(refusalBox(doc, { kind: 'refusal', code: 'RATE_LIMITED', retryAfter: 0 })), /۱ ثانیه/);
});

/* ------------------------------------------- auth-unconfigured alignment */

test('quant auth-not-configured (401 AUTH_INVALID / ai_code AUTH_NOT_CONFIGURED) is an auth refusal with the key hint', async () => {
  const c = createApiClient({ fetch: async () => response(401, { api_version: '1', error: { code: 'AUTH_INVALID', message: 'mutating routes are disabled until an API key is configured', detail: { ai_code: 'AUTH_NOT_CONFIGURED', header: 'X-API-Key' } } }) });
  const e = await c.backtest({}).catch((x) => x);
  assert.equal(e.status, 401);
  assert.equal(e.code, 'AUTH_INVALID');
  assert.equal(e.aiCode, 'AUTH_NOT_CONFIGURED');
  assert.equal(isAuthRefusal(e), true);
  assert.equal(e.retryAfter, null);
  assert.match(describeApiError(e), /کلید API/);
});

/* ------------------------------------------------------------ DEF-W3-007 */

test('DEF-W3-007: identical concurrent series requests share one adapter call; slots show a loading cue', async () => {
  const doc = StubDocument.withIds(REQUIRED_IDS);
  const recorder = recordingChartFactory();
  const inner = new SyntheticFeedAdapter();
  const calls = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const adapter = { sourceKind: 'fixture', listSymbols: () => inner.listSymbols(), getSeries: async (req) => { calls.push(`${req.symbol}|${req.timeframe}`); await gate; return inner.getSeries(req); } };
  const app = mountApp({ document: doc, createChart: recorder.createChart, adapters: [adapter], storage: new MemoryStorage(), autoLoad: false });
  const id = app.getState().charts[0].id;
  const p = Promise.all([app.loadFor(id), app.loadFor(id), app.loadFor(id)]);
  await tick();
  const slot = doc.getElementById(`chart-slot-${id}`);
  assert.equal(slot.getAttribute('aria-busy'), 'true');
  assert.match(text(slot), /در حال بارگذاری/);
  release();
  await p;
  assert.equal(calls.length, 1, `one adapter call, got ${calls.join(', ')}`);
  assert.equal(slot.getAttribute('aria-busy'), 'false');
  assert.doesNotMatch(text(slot), /در حال بارگذاری/);
  assert.ok(app.getState().charts[0].bars.length > 0);
  app.clearSeriesCache();
  await app.loadFor(id);
  assert.equal(calls.length, 2, 'clearSeriesCache forces a fresh request');
});
