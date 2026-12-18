/**
 * D15 multi-timeframe alert rows in the alerts panel: chart-core semantics in the
 * browser (closed higher buckets only), row builder UI, server rule mapping.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlert, makeMtfAlert, mountAlertsPanel, toServerMtfAlert, describeAlert, loadAlerts, saveAlerts } from '../src/alerts-panel.js';
import { createApiClient } from '../src/api-client.js';
import { StubDocument, StubElement } from './dom-stub.js';

StubElement.prototype.append ??= function append(...nodes) { for (const n of nodes.flat()) if (n) this.appendChild(n); };
StubDocument.prototype.createTextNode ??= function createTextNode(t) { const n = new StubElement('#text', this); n.textContent = String(t); return n; };

const H = 3600000;
const T0 = Date.UTC(2026, 0, 5);
const jump = (n = 72) => Array.from({ length: n }, (_, i) => { const c = i >= 30 ? 200 : 100; return { time: T0 + i * H, open: c, high: c + 1, low: c - 1, close: c, volume: 10 }; });

const ROWS = [
  { timeframe: '1D', left: 'close', op: '>', right: 'level', rightLevel: '150' },
  { timeframe: 'base', left: 'close', op: '>', right: 'level', rightLevel: '150' },
];

test('MTF alert: fires on the close of the higher bucket, never inside it (streaming bar by bar)', () => {
  const a = makeMtfAlert({ symbol: 'X', base: '1h', logic: 'all', rows: ROWS, now: 1 });
  const bars = jump();
  let lastSeen = null;
  const fired = [];
  for (let k = 2; k <= bars.length; k += 1) {
    const r = evaluateAlert(a, bars.slice(0, k), lastSeen);
    if (r.barTime !== undefined) lastSeen = r.barTime;
    if (r.fire) { fired.push(k - 1); a.fired.push({ barTime: r.barTime }); }
  }
  assert.deepEqual(fired, [47], 'hourly close is above 150 from bar 30, but the daily bucket only closes at bar 47');
});

test('MTF builder: validation, description, storage round trip and server mapping', () => {
  assert.throws(() => makeMtfAlert({ symbol: 'X', base: '1D', rows: [{ timeframe: '1h', left: 'close', op: '>', right: 'level', rightLevel: '1' }] }), /درشت‌تر/);
  assert.throws(() => makeMtfAlert({ symbol: 'X', base: '1h', rows: [{ timeframe: '1D', left: 'close', op: '>', right: 'level', rightLevel: '' }] }), /سطح/);
  assert.throws(() => makeMtfAlert({ symbol: 'X', base: '1h', rows: [] }), /ردیف/);
  const a = makeMtfAlert({ symbol: 'X', base: '1h', logic: 'all', rows: [
    { timeframe: '1D', left: 'close', op: '>', right: 'SMA', rightPeriod: '50' },
    { timeframe: 'base', left: 'RSI', leftPeriod: '14', op: '<', right: 'level', rightLevel: '30' },
  ] });
  assert.match(describeAlert(a), /\[1D\] بسته > SMA\(50\) و \[1h\] RSI\(14\) < 30/);
  const mem = new Map();
  const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  saveAlerts(st, [a]);
  assert.equal(loadAlerts(st)[0].mtf.legs.length, 2);
  const body = toServerMtfAlert(a, { instrument: 'IR_TSE:FOLD', armedAt: 123 });
  assert.deepEqual(body.params, { logic: 'all', legs: [
    { timeframe: '1D', left: 'close', op: '>', right: { kind: 'indicator', id: 'SMA', params: { period: 50 } } },
    { timeframe: '1h', left: { kind: 'indicator', id: 'RSI', params: { period: 14 } }, op: '<', right: 30 },
  ] });
  assert.equal(body.kind, 'mtf');
  assert.equal(body.timeframe, '1h');
  assert.equal(body.armed_at, 123);
});

test('alerts panel: MTF condition rows add/remove and create a local + server MTF alert', async () => {
  const bars = jump(40);
  const charts = [{ id: 'c1', symbol: 'فولاد', timeframe: '1h' }];
  const app = { getState: () => ({ charts, activeChartId: 'c1' }), visibleBars: () => bars, subscribe: () => () => {}, getPrefs: () => ({}) };
  const posted = [];
  const fetch = async (url, init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const reply = (status, body) => ({ status, ok: status < 300, headers: { get: (k) => (k.toLowerCase() === 'x-api-version' ? '1' : null) }, text: async () => JSON.stringify(body) });
    if (path === '/openapi.json') return reply(200, { openapi: '3.1.0', paths: Object.fromEntries(['/v1/alerts', '/v1/alerts/evaluate', '/v1/alerts/inbox', '/v1/alerts/{alert_id}'].map((p) => [p, { get: {}, post: {} }])) });
    if (path === '/v1/alerts' && init.method === 'POST') { const b = JSON.parse(init.body); posted.push(b); return reply(201, { ...b, id: 'al-m', status: 'active', lifecycle: 'armed', fired_count: 0 }); }
    if (path === '/v1/alerts') return reply(200, { alerts: posted.map((b) => ({ ...b, id: 'al-m', status: 'active', lifecycle: 'armed' })) });
    if (path === '/v1/alerts/inbox') return reply(200, { events: [] });
    return reply(404, { api_version: '1', error: { code: 'NOT_FOUND', message: '' } });
  };
  const doc = new StubDocument();
  const root = doc.createElement('section');
  doc.body.appendChild(root);
  const ctl = mountAlertsPanel({ root, doc, app, client: createApiClient({ fetch, apiKey: 'k-0123456789abcdef' }), storage: null, dock: { adapter: { apiIdFor: () => 'IR_TSE:FOLD' } } });
  assert.equal(doc.getElementById('alert-mtf-rows').children.length, 1, 'one default row');
  ctl.addMtfRow({ timeframe: 'base', left: 'close', op: '>', right: 'level', rightLevel: 150 });
  assert.equal(ctl.mtfRows.length, 2);
  // default row: [1D] close > SMA(50); replace with a level for this test
  ctl.mtfRows[0].right.value = 'level';
  ctl.mtfRows[0].rightLevel.value = '150';
  await ctl.probeServer();
  doc.getElementById('alert-server').checked = true;
  const a = ctl.createMtf();
  assert.ok(a, doc.getElementById('alert-mtf-error').textContent);
  assert.equal(a.mtf.base, '1h');
  assert.deepEqual(a.mtf.legs.map((l) => l.timeframe), ['1D', '1h']);
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
  assert.equal(posted[0].kind, 'mtf');
  assert.equal(posted[0].instrument, 'IR_TSE:FOLD');
  assert.equal(posted[0].armed_at, bars.at(-1).time);
  // a bad row is refused in Persian, nothing created
  ctl.mtfRows[1].tf.value = '1m';
  assert.equal(ctl.createMtf(), null);
  assert.match(doc.getElementById('alert-mtf-error').textContent, /درشت‌تر/);
  ctl.mtfRows[1].li.children.at(-1).fire('click'); // the row's ✕
  assert.equal(ctl.mtfRows.length, 1);
  assert.equal(doc.getElementById('alert-mtf-rows').children.length, 1);
});
