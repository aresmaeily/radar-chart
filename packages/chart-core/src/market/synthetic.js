/**
 * Price-limit-aware synthetic bars (SYNTHETIC_OR_PAPER).
 *
 * For a banded instrument every bar of a trading day stays inside the band
 * computed from that day's reference price (the previous day's close in this
 * generator — the real TSE reference is the prior "final" volume-weighted
 * price, which a synthetic series does not have). All prices sit on the tick
 * grid. Bars are stamped only inside the calendar's trading windows, so a
 * holiday or weekend never carries a bar.
 */

import { mulberry32 } from '../data/adapter.js';
import { listTradingDays, sessionWindows } from '../calendar/sessions.js';
import { priceLimits, roundToTick, InstrumentError } from './instruments.js';
import { parseTimeframe, TimeframeKind } from '../timeframe.js';

/**
 * @param {object} instrument  an InstrumentMaster record
 * @param {{from:string, to:string, timeframe?:string, seed?:number, startPrice:number, volatility?:number}} opts
 */
export function priceLimitedSeries(instrument, { from, to, timeframe = '1D', seed = 7, startPrice, volatility = 0.02 } = {}) {
  if (!(startPrice > 0)) throw new InstrumentError('startPrice must be positive');
  const tf = parseTimeframe(timeframe);
  if (tf.kind !== TimeframeKind.TIME || tf.unit === 'W' || tf.unit === 'M' || (tf.unit === 'D' && tf.amount !== 1)) {
    throw new InstrumentError(`synthetic generator supports intraday or 1D, got ${timeframe}`, 'UNSUPPORTED_TIMEFRAME');
  }
  const rand = mulberry32(seed);
  const tick = instrument.tickSize;
  const days = listTradingDays(instrument.sessionCalendarId, from, to);
  const bars = [];
  let reference = roundToTick(startPrice, tick);

  for (const day of days) {
    const windows = sessionWindows(instrument.sessionCalendarId, day).filter((w) => w.trades);
    const { upper, lower } = priceLimits(instrument, reference);
    const clamp = (p) => {
      let v = roundToTick(Math.max(p, tick), tick);
      if (upper !== null) v = Math.min(Math.max(v, lower), upper);
      return v;
    };
    if (tf.unit === 'D') {
      const open = clamp(reference * (1 + (rand() - 0.5) * volatility));
      const close = clamp(open * (1 + (rand() - 0.5) * 2 * volatility));
      const high = clamp(Math.max(open, close) * (1 + rand() * volatility * 0.5));
      const low = clamp(Math.min(open, close) * (1 - rand() * volatility * 0.5));
      bars.push({ time: windows[0].startMs, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, volume: Math.round(1e5 + rand() * 9e5), tradingDay: day, reference, upperLimit: upper, lowerLimit: lower });
      reference = close;
      continue;
    }
    const stepMs = tf.seconds * 1000;
    let price = clamp(reference * (1 + (rand() - 0.5) * volatility * 0.5));
    let lastClose = reference;
    for (const w of windows) {
      for (let t = w.startMs; t < w.endMs; t += stepMs) {
        const open = price;
        const close = clamp(open * (1 + (rand() - 0.5) * volatility * 0.2));
        const high = clamp(Math.max(open, close) * (1 + rand() * volatility * 0.05));
        const low = clamp(Math.min(open, close) * (1 - rand() * volatility * 0.05));
        bars.push({ time: t, open, high: Math.max(high, open, close), low: Math.min(low, open, close), close, volume: Math.round(100 + rand() * 900), tradingDay: day, reference, upperLimit: upper, lowerLimit: lower });
        price = close;
        lastClose = close;
      }
    }
    reference = lastClose;
  }
  return {
    instrumentId: instrument.id,
    timeframe,
    bars,
    provenance: 'SEEDED_FIXTURE',
    verified: false,
    trust: 'SYNTHETIC_OR_PAPER',
    generator: { name: 'priceLimitedSeries', version: 1, seed, calendarId: instrument.sessionCalendarId },
  };
}

/** Bars that break their own band — used by tests and by data-quality checks. */
export function priceLimitViolations(bars) {
  return bars.filter((b) => b.upperLimit !== null && b.upperLimit !== undefined && (b.high > b.upperLimit + 1e-9 || b.low < b.lowerLimit - 1e-9)).map((b) => b.time);
}
