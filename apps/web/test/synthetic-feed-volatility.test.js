// DEF-W4-003 (found by agent6 D05, 2026-12-17): `(symbolHash >> 8) % 10` went
// negative for hashes >= 2^31, so some sample symbols got a non-positive
// volatility and a completely flat series. Every sample symbol must move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SyntheticFeedAdapter, SAMPLE_SYMBOLS } from '../src/synthetic-feed.js';

test('every sample symbol has a non-flat synthetic daily series', async () => {
  const feed = new SyntheticFeedAdapter({ now: () => Date.UTC(2026, 11, 10) });
  for (const sym of SAMPLE_SYMBOLS) {
    const res = await feed.getSeries({ symbol: sym.id, timeframe: '1D', limit: 200 });
    const bars = Array.isArray(res) ? res : res.bars;
    assert.ok(bars.length > 50, `${sym.id}: bars`);
    const closes = new Set(bars.map((b) => b.close));
    assert.ok(closes.size > 10, `${sym.id}: series is flat (${closes.size} distinct closes)`);
    assert.ok(bars.some((b) => b.high > b.low), `${sym.id}: no bar has range`);
  }
});
