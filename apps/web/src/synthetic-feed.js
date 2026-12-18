/**
 * Synthetic market feed for the standalone web app.
 *
 * Everything this adapter returns is SYNTHETIC: deterministic random walks with
 * provenance SEEDED_FIXTURE and verified=false, so the trust label can only
 * ever read "synthetic/paper". The symbol list uses familiar TSE tickers purely
 * as labels for the demo; no price here is a market price.
 *
 * Unlike the core FixtureAdapter (which always emits daily bars), this one
 * spaces bars by the requested timeframe, seeds each symbol differently and
 * refuses tick/range/volume intervals instead of inventing tick data.
 */

import { syntheticSeries } from '../../../packages/chart-core/src/data/adapter.js';
import { parseTimeframe } from '../../../packages/chart-core/src/timeframe.js';
import { Provenance } from '../../../packages/chart-core/src/trust.js';

export const SAMPLE_SYMBOLS = Object.freeze([
  { id: 'TEST', name: 'نمونه / Sample', market: 'SYN' },
  { id: 'فولاد', name: 'فولاد مبارکه اصفهان', market: 'TSE' },
  { id: 'خودرو', name: 'ایران خودرو', market: 'TSE' },
  { id: 'شپنا', name: 'پالایش نفت اصفهان', market: 'TSE' },
  { id: 'فملی', name: 'ملی صنایع مس ایران', market: 'TSE' },
  { id: 'وبملت', name: 'بانک ملت', market: 'TSE' },
  { id: 'شستا', name: 'سرمایه‌گذاری تأمین اجتماعی', market: 'TSE' },
  { id: 'خساپا', name: 'سایپا', market: 'TSE' },
  { id: 'کگل', name: 'معدنی و صنعتی گل‌گهر', market: 'TSE' },
  { id: 'ذوب', name: 'ذوب آهن اصفهان', market: 'TSE' },
  { id: 'تاپیکو', name: 'سرمایه‌گذاری نفت و گاز تأمین', market: 'TSE' },
  { id: 'کیمیاتک', name: 'آریان کیمیا تک', market: 'IFB' },
]);

export class TimeframeUnavailableError extends Error {
  constructor(timeframe, kind) {
    super(`تایم‌فریم ${timeframe} به داده تیک نیاز دارد و داده تیک در دسترس نیست (${kind}); داده ساختگی برای آن ساخته نمی‌شود`);
    this.name = 'TimeframeUnavailableError';
    this.code = 'TICK_DATA_REQUIRED';
  }
}

/** DEF-W3-003: a bucket so long that not even one closed bar fits after the history floor. */
export class TimeframeTooCoarseError extends Error {
  constructor(timeframe) {
    super(`تایم‌فریم ${timeframe} برای بازه داده ساختگی (از ۱۹۹۰) بیش از حد بزرگ است؛ تاریخ ناممکن ساخته نمی‌شود`);
    this.name = 'TimeframeTooCoarseError';
    this.code = 'PARAM_OUT_OF_BOUNDS';
  }
}

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * DEF-W3-003: the synthetic history never reaches back before this instant
 * (1990-01-01 UTC). Coarse timeframes therefore get fewer bars instead of a
 * walk that runs into negative epoch / BCE timestamps.
 */
export const SYNTHETIC_HISTORY_FLOOR_MS = Date.UTC(1990, 0, 1);

// 1970-01-03 was a Saturday, the first day of the Iranian week.
const SATURDAY_OFFSET_MS = 2 * 86400000;

/** Bucket length and alignment for a time timeframe. */
export function bucketFor(timeframe) {
  const tf = parseTimeframe(timeframe);
  if (tf.kind !== 'time') throw new TimeframeUnavailableError(timeframe, tf.kind);
  if (tf.unit === 'M') return { stepMs: 30 * 86400000 * (tf.amount ?? 1), offsetMs: 0, approx: 'month≈30d' };
  const stepMs = tf.seconds * 1000;
  // weekly bars open on Saturday; everything else aligns to the epoch grid
  const offsetMs = tf.unit === 'W' ? SATURDAY_OFFSET_MS : 0;
  return { stepMs, offsetMs, approx: null };
}

export class SyntheticFeedAdapter {
  /**
   * @param {object} [o]
   * @param {number} [o.seed]
   * @param {Array} [o.symbols]
   * @param {number} [o.end] latest moment the feed may cover (ms). Clamped to
   *   `now()` so no bar is ever dated in the future.
   * @param {() => number} [o.now] clock (injectable for tests)
   */
  constructor({ seed = 20240501, symbols = SAMPLE_SYMBOLS, end = Date.UTC(2026, 11, 10), now = () => Date.now() } = {}) {
    this.seed = seed;
    this.symbols = symbols;
    this.end = end;
    this.now = now;
    this.sourceKind = 'fixture';
  }

  listSymbols() {
    return this.symbols;
  }

  /**
   * One deterministic series per (symbol, timeframe): the random walk is
   * seeded by both, bars are spaced and aligned by the timeframe's bucket, and
   * the last bar is the last bucket that has fully closed by min(end, now).
   * The price level is seeded by the symbol alone, so the same instrument sits
   * at a comparable level on every timeframe.
   */
  getSeries({ symbol = this.symbols[0].id, timeframe = '1D', limit = 1000 } = {}) {
    const { stepMs, offsetMs } = bucketFor(timeframe);
    const symbolHash = hash(symbol);
    const seriesHash = hash(`${symbol}|${timeframe}`);
    const end = Math.min(this.end, this.now());
    // open time of the last bucket that has closed by `end`
    const lastOpen = Math.floor((end - offsetMs) / stepMs) * stepMs + offsetMs - stepMs;
    // never earlier than the plausible-history floor (DEF-W3-003)
    if (!Number.isFinite(lastOpen) || lastOpen < SYNTHETIC_HISTORY_FLOOR_MS) throw new TimeframeTooCoarseError(timeframe);
    const fit = Math.floor((lastOpen - SYNTHETIC_HISTORY_FLOOR_MS) / stepMs) + 1;
    const count = Math.max(1, Math.min(limit, fit));
    const start = lastOpen - stepMs * (count - 1);
    const bars = syntheticSeries({
      symbol,
      timeframe,
      count,
      seed: (this.seed ^ seriesHash) >>> 0,
      start,
      stepMs,
      startPrice: 500 + (symbolHash % 9500),
      volatility: (0.008 + ((symbolHash >>> 8) % 10) / 1000) * Math.min(4, Math.max(0.15, Math.sqrt(stepMs / 86400000))),
    });
    return { symbol, timeframe, bars, provenance: Provenance.SEEDED_FIXTURE, verified: false, providerId: null, note: 'synthetic random walk (demo only)' };
  }
}
