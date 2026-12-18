import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiFeedAdapter, ApiRefusal, ApiUnreachable, DataSource, createApiClient, dataSourceLabel,
  loadDataSettings, normalizeRefusal, saveDataSettings, windowFor, SETTINGS_KEY,
} from '../src/api-client.js';
import { SyntheticFeedAdapter } from '../src/synthetic-feed.js';
import { loadSeries } from '../../../packages/chart-core/src/data/adapter.js';

/** A fake fetch that records calls and answers from a route table. */
function fakeFetch(routes, { version = '1' } = {}) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const handler = routes[`${init.method} ${path}`] ?? routes[path];
    if (!handler) return response(404, { detail: 'Not Found' }, version);
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

function response(status, body, version = '1') {
  const headers = new Map();
  if (version !== null) headers.set('x-api-version', version);
  headers.set('x-contract-version', 'chart-api-v1.0.0');
  return { status, ok: status >= 200 && status < 300, headers: { get: (k) => headers.get(k.toLowerCase()) ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
}

const BARS = [
  { time: 1767504600000, open: 990, high: 1000, low: 970, close: 973, volume: 5, tradingDay: '2026-01-04', reference: 1000 },
  { time: 1767591000000, open: 971, high: 973, low: 965, close: 970, volume: 6, tradingDay: '2026-01-05', reference: 973 },
];
const barsBody = { instrument_id: 'IR_TSE:FOLD', label: { trust: 'SYNTHETIC_OR_PAPER', provenance: 'SEEDED_FIXTURE', verified: false, note: 'seeded' }, bars: BARS };

test('normalizeRefusal handles every envelope the server uses', () => {
  assert.deepEqual(normalizeRefusal(404, { api_version: '1', error: { code: 'UNKNOWN_INSTRUMENT', message: 'nope', detail: null } }), { code: 'UNKNOWN_INSTRUMENT', message: 'nope', detail: null });
  const llm = normalizeRefusal(403, { detail: { code: 'LLM_PROVIDER_DISABLED', message: 'gate closed', deterministic_alternative: '/v1/ai/analyze' } });
  assert.equal(llm.code, 'LLM_PROVIDER_DISABLED');
  assert.deepEqual(llm.detail, { deterministic_alternative: '/v1/ai/analyze' });
  const v = normalizeRefusal(422, { detail: [{ loc: ['body', 'bars'], msg: 'Field required' }] });
  assert.equal(v.code, 'INVALID_INPUT');
  assert.match(v.message, /body\.bars: Field required/);
  assert.equal(normalizeRefusal(404, { detail: 'Not Found' }).code, 'NOT_FOUND');
  assert.equal(normalizeRefusal(500, 'boom').code, 'SERVER_ERROR');
  assert.equal(normalizeRefusal(418, null).code, 'HTTP_418');
});

test('client sends version header, builds URLs and parses success', async () => {
  const f = fakeFetch({ 'GET /v1/bars': () => response(200, barsBody) });
  const c = createApiClient({ baseUrl: 'http://api.test/', fetch: f });
  const out = await c.bars({ instrument: 'فولاد', timeframe: '1D', from: '2026-01-01', to: '2026-02-01', seed: 3 });
  assert.equal(out.bars.length, 2);
  const { url, init } = f.calls[0];
  assert.ok(url.startsWith('http://api.test/v1/bars?instrument=%D9%81'), url);
  assert.match(url, /timeframe=1D&from=2026-01-01&to=2026-02-01&seed=3/);
  assert.equal(init.headers['X-API-Version'], '1');
  assert.equal(init.method, 'GET');
});

test('typed refusals: v1 envelope and FastAPI detail both become ApiRefusal', async () => {
  const f = fakeFetch({
    'GET /v1/bars': () => response(404, { api_version: '1', error: { code: 'UNKNOWN_INSTRUMENT', message: 'x' } }),
    'POST /v1/ai/narrate': () => response(403, { detail: { code: 'LLM_PROVIDER_DISABLED', message: 'gate closed' } }),
  });
  const c = createApiClient({ fetch: f });
  await assert.rejects(c.bars({ instrument: 'X' }), (e) => e instanceof ApiRefusal && e.code === 'UNKNOWN_INSTRUMENT' && e.status === 404);
  await assert.rejects(c.ai.narrate({}), (e) => e instanceof ApiRefusal && e.code === 'LLM_PROVIDER_DISABLED' && e.status === 403);
  assert.equal(c.stats.refusals, 2);
  assert.equal(f.calls[1].init.body, '{}');
  assert.equal(f.calls[1].init.headers['Content-Type'], 'application/json');
});

test('version check: mismatch and missing header are refused', async () => {
  const c1 = createApiClient({ fetch: fakeFetch({ '/v1/meta': () => response(200, {}, '2') }) });
  await assert.rejects(c1.meta(), (e) => e.code === 'VERSION_MISMATCH' && e.detail.server === '2');
  const c2 = createApiClient({ fetch: fakeFetch({ '/v1/meta': () => response(200, {}, null) }) });
  await assert.rejects(c2.meta(), (e) => e.code === 'VERSION_HEADER_MISSING');
  const c3 = createApiClient({ fetch: fakeFetch({ '/v1/meta': () => response(502, 'bad gateway', null) }) });
  await assert.rejects(c3.meta(), (e) => e instanceof ApiUnreachable);
  const c4 = createApiClient({ fetch: fakeFetch({ '/v1/meta': () => response(404, 'not found', null) }) });
  await assert.rejects(c4.meta(), (e) => e instanceof ApiUnreachable && e.code === 'NO_API_AT_BASE_URL');
});

test('timeouts and network errors are ApiUnreachable, ENGINE_UNAVAILABLE too', async () => {
  const hang = () => new Promise(() => {});
  const c = createApiClient({ fetch: hang, timeoutMs: 30 });
  const t0 = Date.now();
  await assert.rejects(c.meta(), (e) => e instanceof ApiUnreachable && e.code === 'TIMEOUT');
  assert.ok(Date.now() - t0 < 1000);
  const c2 = createApiClient({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(c2.meta(), (e) => e instanceof ApiUnreachable && e.code === 'NETWORK');
  const c3 = createApiClient({ fetch: fakeFetch({ '/v1/bars': () => response(503, { api_version: '1', error: { code: 'ENGINE_UNAVAILABLE', message: 'worker down' } }) }) });
  await assert.rejects(c3.bars({ instrument: 'A' }), (e) => e instanceof ApiUnreachable && e.code === 'ENGINE_UNAVAILABLE');
});

test('windowFor respects API span limits', () => {
  const now = Date.UTC(2026, 11, 15);
  const d = windowFor('1D', 1500, now);
  assert.equal(d.to, '2026-12-15');
  const days = (now - Date.parse(d.from)) / 86400000;
  assert.ok(days <= 3660 && days >= 1500, String(days));
  const m = windowFor('1m', 1500, now);
  assert.ok((now - Date.parse(m.from)) / 86400000 <= 31);
  const h = windowFor('1h', 100, now);
  assert.ok((now - Date.parse(h.from)) / 86400000 >= 30 / 3.5 * 7 / 5 - 1);
});

test('adapter: API series passes through loadSeries with SYNTHETIC_OR_PAPER label', async () => {
  const f = fakeFetch({ '/v1/bars': () => response(200, barsBody) });
  const statuses = [];
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: f }), fallback: new SyntheticFeedAdapter(), settings: { source: 'api' }, onStatus: (s) => statuses.push(s.source), now: () => Date.UTC(2026, 11, 15) });
  const s = await loadSeries(a, { symbol: 'فولاد', timeframe: '1D', limit: 10 });
  assert.equal(s.bars.length, 2);
  assert.equal(s.trust, 'SYNTHETIC_OR_PAPER');
  assert.equal(Object.keys(s.bars[0]).sort().join(','), 'close,high,low,open,time,volume');
  assert.deepEqual(statuses, ['api']);
});

test('adapter: verified=true from a non-verified provenance can never upgrade trust', async () => {
  const body = { ...barsBody, label: { provenance: 'SEEDED_FIXTURE', verified: true } };
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: fakeFetch({ '/v1/bars': () => response(200, body) }) }), fallback: new SyntheticFeedAdapter(), settings: { source: 'api' } });
  const s = await loadSeries(a, { symbol: 'فولاد', timeframe: '1D', limit: 10 });
  assert.equal(s.trust, 'SYNTHETIC_OR_PAPER');
});

test('adapter: unreachable API falls back to the synthetic feed and says so', async () => {
  const statuses = [];
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: async () => { throw new TypeError('Failed to fetch'); } }), fallback: new SyntheticFeedAdapter(), settings: { source: 'api' }, onStatus: (s) => statuses.push(s) });
  const s = await loadSeries(a, { symbol: 'فولاد', timeframe: '1D', limit: 50 });
  assert.equal(s.bars.length, 50);
  assert.equal(s.trust, 'SYNTHETIC_OR_PAPER');
  assert.equal(statuses.at(-1).source, 'synthetic-fallback');
  assert.match(dataSourceLabel(statuses.at(-1)), /API در دسترس نیست/);
  const calls = [];
  const b = new ApiFeedAdapter({ client: createApiClient({ fetch: async (u) => { calls.push(u); throw new TypeError('Failed to fetch'); } }), fallback: new SyntheticFeedAdapter(), settings: { source: 'api' } });
  assert.equal(await b.prefetch(), false);
  assert.equal(b.status.source, 'synthetic-fallback');
  const n = calls.length;
  await b.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 5 });
  assert.equal(calls.length, n, 'after a failed handshake series come from the fallback without new requests');
});

test('adapter: honest refusals propagate (no silent fallback), unknown local symbol falls back', async () => {
  const f = fakeFetch({ '/v1/bars': (url) => (url.includes('TEST')
    ? response(404, { api_version: '1', error: { code: 'UNKNOWN_INSTRUMENT', message: 'x' } })
    : response(422, { api_version: '1', error: { code: 'INPUT_UNAVAILABLE', message: '10R needs tick data' } })) });
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: f }), fallback: new SyntheticFeedAdapter(), settings: { source: 'api' } });
  await assert.rejects(a.getSeries({ symbol: 'فولاد', timeframe: '10R' }), (e) => e.code === 'INPUT_UNAVAILABLE' && /رد کرد/.test(e.message));
  const s = await a.getSeries({ symbol: 'TEST', timeframe: '1D', limit: 20 });
  assert.equal(s.bars.length, 20);
  assert.equal(a.status.source, 'local-symbol');
});

test('adapter: synthetic mode never calls the API; prefetch maps instruments', async () => {
  const f = fakeFetch({
    '/v1/meta': () => response(200, { api_version: '1', contract_version: 'chart-api-v1.0.0', data_class: 'SYNTHETIC_OR_PAPER' }),
    '/v1/instruments': () => response(200, { instruments: [{ id: 'IR_TSE:FOLD', symbol: 'فولاد', nameFa: 'فولاد مبارکه', market: 'IR_TSE' }, { id: 'IR_TSE:KHABR', symbol: 'اخابر', nameFa: 'مخابرات', market: 'IR_TSE' }] }),
  });
  const settings = { source: DataSource.SYNTHETIC, baseUrl: '', timeoutMs: 100 };
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: f }), fallback: new SyntheticFeedAdapter(), settings });
  await a.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 5 });
  assert.equal(f.calls.length, 0);
  settings.source = DataSource.API;
  assert.equal(await a.prefetch(), true);
  assert.equal(a.status.contractVersion, 'chart-api-v1.0.0');
  const syms = a.listSymbols().map((s) => s.id);
  assert.ok(syms.includes('اخابر') && syms.includes('TEST'));
  assert.equal(a.apiIdFor('فولاد'), 'IR_TSE:FOLD');
});

test('settings: query string overrides storage; invalid values sanitised', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveDataSettings(storage, { source: 'synthetic', baseUrl: 'http://x', timeoutMs: 500 });
  assert.ok(mem.has(SETTINGS_KEY));
  assert.deepEqual(loadDataSettings(storage, ''), { source: 'synthetic', baseUrl: 'http://x', timeoutMs: 500 });
  const q = loadDataSettings(storage, '?api=http://127.0.0.1:9&source=api');
  assert.equal(q.baseUrl, 'http://127.0.0.1:9');
  assert.equal(q.source, 'api');
  mem.set(SETTINGS_KEY, '{"source":"evil","timeoutMs":-3}');
  assert.deepEqual(loadDataSettings(storage, ''), { source: 'synthetic', baseUrl: '', timeoutMs: 8000 });
  assert.equal(loadDataSettings({ getItem: () => null }, '?api=http://h:1').source, 'api', '?api= opts in to the API');
  assert.equal(loadDataSettings({ getItem: () => null }, '').source, 'synthetic', 'API is opt-in by default');
});

test('AI refusal envelope (contract 1.1): ai_code kept; capability-off 503 is a refusal, worker-down 503 is unreachable; 429 Retry-After', async () => {
  const f = fakeFetch({
    'POST /v1/ai/narrate': () => response(503, { api_version: '1', error: { code: 'ENGINE_UNAVAILABLE', message: 'gate closed', detail: { ai_code: 'LLM_PROVIDER_DISABLED', deterministic_alternative: '/v1/ai/analyze' } } }),
    'POST /v1/ai/strategy/candidates/c1/decision': () => response(409, { api_version: '1', error: { code: 'LIFECYCLE_REFUSED', message: 'needs envelope', detail: { ai_code: 'BACKTEST_EVIDENCE_REQUIRED' } } }),
    'POST /v1/ai/analyze': () => response(503, { api_version: '1', error: { code: 'ENGINE_UNAVAILABLE', message: 'worker down', detail: null } }),
    'GET /v1/meta': () => {
      const r = response(429, { api_version: '1', error: { code: 'RATE_LIMITED', message: 'slow down' } });
      const get = r.headers.get;
      r.headers = { get: (k) => (k.toLowerCase() === 'retry-after' ? '7' : get(k)) };
      return r;
    },
  });
  const c = createApiClient({ fetch: f });
  await assert.rejects(c.ai.narrate({}), (e) => e instanceof ApiRefusal && e.code === 'ENGINE_UNAVAILABLE' && e.aiCode === 'LLM_PROVIDER_DISABLED' && e.reason === 'LLM_PROVIDER_DISABLED' && e.status === 503);
  await assert.rejects(c.ai.candidateDecision('c1', {}), (e) => e instanceof ApiRefusal && e.status === 409 && e.reason === 'BACKTEST_EVIDENCE_REQUIRED');
  await assert.rejects(c.ai.analyze({}), (e) => e instanceof ApiUnreachable && e.code === 'ENGINE_UNAVAILABLE');
  await assert.rejects(c.meta(), (e) => e instanceof ApiRefusal && e.status === 429 && e.retryAfter === 7);
});

test('DEF-W4-004: an API response that lands after a switch to the synthetic feed cannot restore the api status', async () => {
  const settings = { source: 'api' };
  const statuses = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const f = fakeFetch({ '/v1/bars': async () => { await gate; return response(200, barsBody); } });
  const a = new ApiFeedAdapter({ client: createApiClient({ fetch: f }), fallback: new SyntheticFeedAdapter(), settings, onStatus: (s) => statuses.push(s.source), now: () => Date.UTC(2026, 11, 15) });
  const inflight = a.getSeries({ symbol: 'فولاد', timeframe: '1D', limit: 10 });
  settings.source = 'synthetic';
  await a.prefetch();
  release();
  const s = await inflight;
  assert.equal(s.dataSource, 'synthetic-selected');
  assert.equal(statuses.at(-1), 'synthetic-selected');
  assert.equal(statuses.includes('api'), false);
});
