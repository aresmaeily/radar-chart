// chart_api smoke over a real uvicorn process (Agent 6).
import { test, expect } from '@playwright/test';

const GATES = ['ai2_enabled', 'scheduler_enabled', 'live_market_data', 'broker_orders', 'external_notifications', 'llm_provider'];

test('API-01 /health is ok, synthetic, website-independent', async ({ request }) => {
  const r = await request.get('/health');
  expect(r.status()).toBe(200);
  const b = await r.json();
  expect(b.status).toBe('ok');
  expect(b.data_class).toBe('SYNTHETIC_OR_PAPER');
  expect(b.website_required).toBe(false);
  expect(r.headers()['x-content-type-options']).toBe('nosniff');
});

test('API-02 /governance reports all six gates closed and no violations', async ({ request }) => {
  const b = await (await request.get('/governance')).json();
  const gates = b.gates;
  const keys = Object.keys(gates);
  expect(keys.length).toBeGreaterThanOrEqual(6);
  for (const [k, v] of Object.entries(gates)) expect(v, `gate ${k}`).toBeFalsy();
  for (const g of GATES) expect(keys.some((k) => k.includes(g.split('_')[0])), `gate family ${g}`).toBe(true);
  expect(b.violations).toEqual([]);
  expect(b.trust_rules.automatic_upgrade).toBe(false);
});

test('API-03 bars route returns OHLC bars labelled non-live', async ({ request }) => {
  const r = await request.get('/api/v10/chartpro/TEST?timeframe=1h');
  expect(r.status()).toBe(200);
  const b = await r.json();
  const bars = b.ohlcv ?? b.bars ?? b.candles ?? [];
  expect(Array.isArray(bars), `keys: ${Object.keys(b)}`).toBe(true);
  expect(bars.length, 'a bars route must return bars for the demo symbol').toBeGreaterThan(0);
  const bar = bars[0];
  for (const k of ['open', 'high', 'low', 'close']) expect(typeof bar[k]).toBe('number');
  expect(b.data_trust.is_live).toBe(false);
  expect(b.data_trust.live_verified).toBe(false);
  expect(b.labeling?.bar_class).toBe('SYNTHETIC');
});

test('API-04 unknown route is a clean 404 JSON, no stack trace', async ({ request }) => {
  const r = await request.get('/api/v10/does-not-exist');
  expect(r.status()).toBe(404);
  expect(await r.text()).not.toMatch(/Traceback|File "/);
});
