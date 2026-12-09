import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AdapterContractError,
  mulberry32,
  syntheticSeries,
  FixtureAdapter,
  CsvImportAdapter,
  loadSeries,
} from '../src/data/adapter.js';
import { Trust, Provenance } from '../src/trust.js';

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = mulberry32(123);
  const b = mulberry32(123);
  for (let i = 0; i < 100; i += 1) {
    const value = a();
    assert.equal(value, b());
    assert.ok(value >= 0 && value < 1);
  }
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test('syntheticSeries is identical for the same seed and differs across seeds', () => {
  const a = syntheticSeries({ count: 50, seed: 9 });
  const b = syntheticSeries({ count: 50, seed: 9 });
  const c = syntheticSeries({ count: 50, seed: 10 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.length, 50);
  for (const bar of a) {
    assert.ok(bar.high >= bar.low);
    assert.ok(bar.high >= bar.open && bar.high >= bar.close);
    assert.ok(bar.low <= bar.open && bar.low <= bar.close);
    assert.ok(bar.low > 0);
  }
});

test('the fixture adapter labels its data synthetic, never historical', async () => {
  const adapter = new FixtureAdapter({ seed: 3 });
  const series = await loadSeries(adapter, { symbol: 'TEST', timeframe: '1D', limit: 30 });
  assert.equal(series.trust, Trust.SYNTHETIC_OR_PAPER);
  assert.equal(series.provenance, Provenance.SEEDED_FIXTURE);
  assert.equal(series.verified, false);
  assert.equal(series.bars.length, 30);
  assert.ok(Object.isFrozen(series));
});

test('a user-imported file keeps USER_IMPORTED even though it is unverified', async () => {
  const csv = ['time,open,high,low,close,volume', '1704067200000,10,12,9,11,100', '1704153600000,11,13,10,12,120'].join('\n');
  const adapter = new CsvImportAdapter({ csv, symbol: 'MYFILE' });
  const series = await loadSeries(adapter, {});
  assert.equal(series.trust, Trust.USER_IMPORTED);
  assert.equal(series.bars.length, 2);
  assert.equal(series.bars[1].close, 12);
});

test('CSV import accepts ISO dates and optional columns', () => {
  const csv = ['time,close', '2024-01-01,100', '2024-01-02,101.5'].join('\n');
  const bars = CsvImportAdapter.parse(csv);
  assert.equal(bars.length, 2);
  assert.equal(bars[0].time, Date.UTC(2024, 0, 1));
  assert.equal(bars[0].open, 100, 'open falls back to close');
  assert.equal(bars[0].high, 100);
  assert.equal(bars[0].volume, 0);
});

test('malformed CSVs are rejected with the offending line number', () => {
  assert.throws(() => CsvImportAdapter.parse(''), AdapterContractError);
  assert.throws(() => CsvImportAdapter.parse('foo,bar\n1,2'), /header/);
  assert.throws(() => CsvImportAdapter.parse('time,close\nnot-a-date,100'), /line 2/);
  assert.throws(() => CsvImportAdapter.parse('time,close\n2024-01-01,abc'), /line 2/);
  assert.throws(() => CsvImportAdapter.parse('time,open,high,low,close\n2024-01-01,10,9,11,10'), /high < low/);
  assert.throws(() => CsvImportAdapter.parse('time,close\n'), /no data rows/);
});

test('an adapter that breaks the contract is rejected before it reaches the renderer', async () => {
  await assert.rejects(() => loadSeries({}, {}), AdapterContractError);

  // An empty series is a legitimate state — it is what an empty or still-loading
  // symbol looks like — so the contract accepts it and labels it, rather than
  // pretending a missing series is a programming error.
  const empty = await loadSeries({ getSeries: () => ({ symbol: 'EMPTY', timeframe: '1D', bars: [], provenance: Provenance.SEEDED_FIXTURE }) }, {});
  assert.equal(empty.bars.length, 0);
  assert.equal(empty.trust, Trust.SYNTHETIC_OR_PAPER);

  const badBars = { getSeries: () => ({ symbol: 'X', timeframe: '1D', bars: [{ time: 1 }], provenance: Provenance.SEEDED_FIXTURE }) };
  await assert.rejects(() => loadSeries(badBars, {}), /invalid bars/);

  const noProvenance = { getSeries: () => ({ symbol: 'X', timeframe: '1D', bars: [] }) };
  await assert.rejects(() => loadSeries(noProvenance, {}), /provenance/);
});

test('an async adapter is awaited, not treated as a value', async () => {
  const adapter = {
    getSeries: async () => ({
      symbol: 'ASYNC',
      timeframe: '1D',
      bars: [{ time: 1, open: 1, high: 2, low: 0.5, close: 1.5, volume: 3 }],
      provenance: Provenance.SEEDED_FIXTURE,
      verified: false,
    }),
  };
  const series = await loadSeries(adapter, {});
  assert.equal(series.symbol, 'ASYNC');
  assert.equal(series.trust, Trust.SYNTHETIC_OR_PAPER);
});
