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

function hash(text) {
  let h = 2166136261;
  for (const ch of String(text)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export class SyntheticFeedAdapter {
  constructor({ seed = 20240501, symbols = SAMPLE_SYMBOLS, end = Date.UTC(2026, 11, 10) } = {}) {
    this.seed = seed;
    this.symbols = symbols;
    this.end = end;
    this.sourceKind = 'fixture';
  }

  listSymbols() {
    return this.symbols;
  }

  getSeries({ symbol = this.symbols[0].id, timeframe = '1D', limit = 1000 } = {}) {
    const tf = parseTimeframe(timeframe);
    if (tf.kind !== 'time') throw new TimeframeUnavailableError(timeframe, tf.kind);
    const stepMs = (tf.unit === 'M' ? 30 * 86400 : tf.seconds) * 1000;
    const h = hash(symbol);
    const start = Math.floor((this.end - stepMs * limit) / stepMs) * stepMs;
    const bars = syntheticSeries({
      symbol,
      timeframe,
      count: limit,
      seed: (this.seed ^ h) >>> 0,
      start,
      stepMs,
      startPrice: 500 + (h % 9500),
      volatility: 0.008 + ((h >> 8) % 10) / 1000,
    });
    return { symbol, timeframe, bars, provenance: Provenance.SEEDED_FIXTURE, verified: false, providerId: null, note: 'synthetic random walk (demo only)' };
  }
}
