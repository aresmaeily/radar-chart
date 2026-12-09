/**
 * Chart data adapters.
 *
 * The chart core never talks to a provider directly. It talks to an adapter
 * that returns a labelled series. This is the seam that lets the chart product
 * run with fixtures, with user-owned files, or — only with owner approval —
 * with a live provider, without any of those paths leaking into the renderer.
 *
 * An adapter contract:
 *   listSymbols()                 -> [{id, name}]
 *   getSeries({symbol, timeframe, limit}) -> {symbol, timeframe, bars, provenance, verified, providerId, note}
 *   sourceKind                    -> 'fixture' | 'user-import' | 'provider'
 */

import { validateBars } from '../constructions.js';
import { labelSeries, Provenance } from '../trust.js';

export class AdapterContractError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AdapterContractError';
  }
}

function assertShape(result) {
  if (!result || typeof result !== 'object') throw new AdapterContractError('adapter returned no result');
  const { bars } = result;
  const { ok, problems } = validateBars(bars);
  if (!ok) throw new AdapterContractError(`adapter returned invalid bars: ${problems[0]}`);
  if (!result.provenance) throw new AdapterContractError('adapter returned no provenance');
  return result;
}

/** Deterministic PRNG so fixtures never depend on Math.random's implementation. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a deterministic synthetic series. Same seed, same output, forever —
 * which is what makes chart tests meaningful.
 */
export function syntheticSeries({ symbol = 'TEST', timeframe = '1D', count = 500, seed = 42, start = Date.UTC(2024, 0, 1), stepMs = 86400000, startPrice = 1000, volatility = 0.012 } = {}) {
  const rand = mulberry32(seed);
  const bars = [];
  let price = startPrice;
  for (let i = 0; i < count; i += 1) {
    const drift = (rand() - 0.5) * 2 * volatility;
    const open = price;
    const close = Math.max(1, open * (1 + drift));
    const wick = Math.abs(close - open) * (0.3 + rand());
    bars.push({
      time: start + i * stepMs,
      open: round(open),
      high: round(Math.max(open, close) + wick),
      low: round(Math.max(1, Math.min(open, close) - wick)),
      close: round(close),
      volume: Math.round(1000 + rand() * 9000),
    });
    price = close;
  }
  return bars;
}

function round(v) {
  return Math.round(v * 10000) / 10000;
}

/** Fixture adapter: the default in an unconfigured install. */
export class FixtureAdapter {
  constructor({ seed = 42, symbols = [{ id: 'TEST', name: 'نمونه / Sample' }] } = {}) {
    this.seed = seed;
    this.symbols = symbols;
    this.sourceKind = 'fixture';
  }

  listSymbols() {
    return this.symbols;
  }

  getSeries({ symbol = this.symbols[0].id, timeframe = '1D', limit = 1000 } = {}) {
    const bars = syntheticSeries({ symbol, timeframe, count: limit, seed: this.seed });
    return {
      symbol,
      timeframe,
      bars,
      provenance: Provenance.SEEDED_FIXTURE,
      verified: false,
      providerId: null,
      note: 'deterministic fixture',
    };
  }
}

/**
 * CSV import adapter. Accepts `time,open,high,low,close,volume` with epoch
 * milliseconds or ISO dates. Validation is strict: a malformed file is
 * rejected with the offending line number rather than silently repaired.
 */
export class CsvImportAdapter {
  constructor({ csv, symbol = 'IMPORTED', timeframe = '1D' } = {}) {
    this.csv = csv ?? '';
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.sourceKind = 'user-import';
  }

  listSymbols() {
    return [{ id: this.symbol, name: this.symbol }];
  }

  static parse(csv) {
    const lines = String(csv).split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) throw new AdapterContractError('CSV is empty');
    const header = lines[0].toLowerCase();
    if (!header.includes('time') || !header.includes('close')) {
      throw new AdapterContractError('CSV header must contain time and close columns');
    }
    const cols = header.split(',').map((c) => c.trim());
    const idx = Object.fromEntries(cols.map((c, i) => [c, i]));
    const bars = [];
    for (let i = 1; i < lines.length; i += 1) {
      const cells = lines[i].split(',').map((c) => c.trim());
      const timeRaw = cells[idx.time];
      const time = /^\d+$/.test(timeRaw) ? Number(timeRaw) : Date.parse(timeRaw);
      if (!Number.isFinite(time)) throw new AdapterContractError(`line ${i + 1}: unparseable time "${timeRaw}"`);
      const close = Number(cells[idx.close]);
      if (!Number.isFinite(close)) throw new AdapterContractError(`line ${i + 1}: unparseable close "${cells[idx.close]}"`);
      const open = Number(cells[idx.open] ?? close);
      const high = Number(cells[idx.high] ?? Math.max(open, close));
      const low = Number(cells[idx.low] ?? Math.min(open, close));
      if (![open, high, low].every(Number.isFinite)) throw new AdapterContractError(`line ${i + 1}: non-numeric OHLC`);
      if (high < low) throw new AdapterContractError(`line ${i + 1}: high < low`);
      bars.push({ time, open, high, low, close, volume: Number(cells[idx.volume] ?? 0) || 0 });
    }
    if (bars.length === 0) throw new AdapterContractError('CSV contains no data rows');
    return bars;
  }

  getSeries() {
    return {
      symbol: this.symbol,
      timeframe: this.timeframe,
      bars: CsvImportAdapter.parse(this.csv),
      provenance: Provenance.USER_IMPORT,
      verified: false,
      providerId: null,
      note: 'user-imported file',
    };
  }
}

/**
 * Thin contract wrapper used by the application. It validates the adapter's
 * answer and attaches the trust label; it never rewrites bars.
 */
export async function loadSeries(adapter, request) {
  if (!adapter || typeof adapter.getSeries !== 'function') {
    throw new AdapterContractError('adapter must implement getSeries()');
  }
  const raw = assertShape(await adapter.getSeries(request));
  return labelSeries(
    { symbol: raw.symbol, timeframe: raw.timeframe, bars: raw.bars },
    raw.provenance,
    { verified: raw.verified, providerId: raw.providerId, note: raw.note },
  );
}
