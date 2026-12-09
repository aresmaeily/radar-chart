/**
 * Indicator kernels.
 *
 * Contracts that every function in this file honours:
 *   1. Output length always equals input length.
 *   2. Warm-up positions are `null`, never 0, never a partial value.
 *   3. No function mutates its input.
 *   4. No function reads a bar it should not see: the value at index i is a
 *      function of bars[0..i] only. This is the no-lookahead contract and it is
 *      tested by truncation (see test/no-lookahead.test.js).
 *
 * The independent reference implementations used to validate these kernels
 * live in reference.js and are deliberately written in a different style.
 */

export const INDICATOR_CATALOG = Object.freeze([
  { id: 'SMA', name: 'Simple Moving Average', nameFa: 'میانگین متحرک ساده', pane: 'overlay', params: { period: 20 } },
  { id: 'EMA', name: 'Exponential Moving Average', nameFa: 'میانگین متحرک نمایی', pane: 'overlay', params: { period: 20 } },
  { id: 'RSI', name: 'Relative Strength Index', nameFa: 'شاخص قدرت نسبی', pane: 'separate', params: { period: 14 } },
  { id: 'ATR', name: 'Average True Range', nameFa: 'میانگین دامنه واقعی', pane: 'separate', params: { period: 14 } },
  { id: 'ADX', name: 'Average Directional Index', nameFa: 'شاخص میانگین جهت‌دار', pane: 'separate', params: { period: 14 } },
  { id: 'CCI', name: 'Commodity Channel Index', nameFa: 'شاخص کانال کالا', pane: 'separate', params: { period: 20 } },
  { id: 'WILLIAMS_R', name: 'Williams %R', nameFa: 'ویلیامز %R', pane: 'separate', params: { period: 14 } },
  { id: 'MACD', name: 'MACD', nameFa: 'مکدی', pane: 'separate', params: { fast: 12, slow: 26, signal: 9 } },
  { id: 'BOLLINGER', name: 'Bollinger Bands', nameFa: 'باندهای بولینگر', pane: 'overlay', params: { period: 20, mult: 2 } },
  { id: 'STOCHASTIC', name: 'Stochastic Oscillator', nameFa: 'نوسان‌گر استوکاستیک', pane: 'separate', params: { period: 14, smooth: 3 } },
]);

export class IndicatorError extends Error {
  constructor(message) {
    super(message);
    this.name = 'IndicatorError';
  }
}

function requirePeriod(period, name = 'period') {
  if (!Number.isInteger(period) || period <= 0) throw new IndicatorError(`${name} must be a positive integer`);
}

function closes(bars) {
  return bars.map((b) => b.close);
}

export function sma(values, period) {
  requirePeriod(period);
  const out = new Array(values.length).fill(null);
  if (period > values.length) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  requirePeriod(period);
  const out = new Array(values.length).fill(null);
  if (period > values.length) return out;
  const k = 2 / (period + 1);
  // Seed with the SMA of the first `period` values: deterministic and
  // independent of any value before index 0.
  let seed = 0;
  for (let i = 0; i < period; i += 1) seed += values[i];
  out[period - 1] = seed / period;
  for (let i = period; i < values.length; i += 1) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function trueRange(bars) {
  const out = new Array(bars.length).fill(null);
  for (let i = 0; i < bars.length; i += 1) {
    const { high, low } = bars[i];
    if (i === 0) {
      out[i] = high - low;
    } else {
      const prevClose = bars[i - 1].close;
      out[i] = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    }
  }
  return out;
}

/** Wilder smoothing, used by ATR, RSI and ADX. */
function wilder(values, period) {
  const out = new Array(values.length).fill(null);
  if (period > values.length) return out;
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i += 1) {
    out[i] = (out[i - 1] * (period - 1) + values[i]) / period;
  }
  return out;
}

export function atr(bars, period = 14) {
  requirePeriod(period);
  return wilder(trueRange(bars), period);
}

export function rsi(bars, period = 14) {
  requirePeriod(period);
  const gains = new Array(bars.length).fill(0);
  const losses = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i += 1) {
    const change = bars[i].close - bars[i - 1].close;
    gains[i] = Math.max(change, 0);
    losses[i] = Math.max(-change, 0);
  }
  const avgGain = wilder(gains.slice(1), period);
  const avgLoss = wilder(losses.slice(1), period);
  const out = new Array(bars.length).fill(null);
  for (let i = 0; i < avgGain.length; i += 1) {
    if (avgGain[i] === null) continue;
    const g = avgGain[i];
    const l = avgLoss[i];
    out[i + 1] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}

/** Directional movement components, exposed because ADX alone hides the DI pair. */
export function directionalMovement(bars, period = 14) {
  requirePeriod(period);
  const plusDM = new Array(bars.length).fill(0);
  const minusDM = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i += 1) {
    const up = bars[i].high - bars[i - 1].high;
    const down = bars[i - 1].low - bars[i].low;
    plusDM[i] = up > down && up > 0 ? up : 0;
    minusDM[i] = down > up && down > 0 ? down : 0;
  }
  const tr = trueRange(bars);
  // ATR as displayed starts at index `period - 1`.
  const atrSeries = wilder(tr, period);
  // DIs, however, must be smoothed over the same window as DM. DM is undefined
  // on the first bar, so both DM and TR are smoothed from index 1; mixing in an
  // earlier TR seed shifts +DI/-DI on the first computed bar and drags ADX with
  // it. That is a real numerical defect, caught by the reference comparison.
  const trSmoothed = wilder(tr.slice(1), period);
  const plusSmooth = wilder(plusDM.slice(1), period);
  const minusSmooth = wilder(minusDM.slice(1), period);

  const plusDI = new Array(bars.length).fill(null);
  const minusDI = new Array(bars.length).fill(null);
  for (let i = 0; i < plusSmooth.length; i += 1) {
    const idx = i + 1;
    const range = trSmoothed[i];
    if (plusSmooth[i] === null || range === null || range === 0) continue;
    plusDI[idx] = (100 * plusSmooth[i]) / range;
    minusDI[idx] = (100 * minusSmooth[i]) / range;
  }
  return { plusDI, minusDI, atr: atrSeries };
}

export function adx(bars, period = 14) {
  requirePeriod(period);
  const { plusDI, minusDI } = directionalMovement(bars, period);
  const dx = new Array(bars.length).fill(null);
  for (let i = 0; i < bars.length; i += 1) {
    if (plusDI[i] === null || minusDI[i] === null) continue;
    const sum = plusDI[i] + minusDI[i];
    dx[i] = sum === 0 ? 0 : (100 * Math.abs(plusDI[i] - minusDI[i])) / sum;
  }
  // The DX series starts at index `period`; smoothing restarts from there.
  const firstIdx = dx.findIndex((v) => v !== null);
  const out = new Array(bars.length).fill(null);
  if (firstIdx === -1 || firstIdx + period > bars.length) return out;
  const slice = dx.slice(firstIdx, firstIdx + period);
  let seed = 0;
  for (const v of slice) seed += v;
  let prev = seed / period;
  out[firstIdx + period - 1] = prev;
  for (let i = firstIdx + period; i < bars.length; i += 1) {
    prev = (prev * (period - 1) + dx[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** Typical price — the shared input of CCI and several other oscillators. */
export function typicalPrice(bars) {
  return bars.map((b) => (b.high + b.low + b.close) / 3);
}

export function meanDeviation(values, period, mean) {
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += Math.abs(values[i] - mean);
  return sum / period;
}

export function cci(bars, period = 20) {
  requirePeriod(period);
  const tp = typicalPrice(bars);
  const out = new Array(bars.length).fill(null);
  if (period > bars.length) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i += 1) {
    sum += tp[i];
    if (i >= period) sum -= tp[i - period];
    if (i >= period - 1) {
      const window = tp.slice(i - period + 1, i + 1);
      const mean = sum / period;
      const md = meanDeviation(window, period, mean);
      out[i] = md === 0 ? 0 : (tp[i] - mean) / (0.015 * md);
    }
  }
  return out;
}

export function williamsR(bars, period = 14) {
  requirePeriod(period);
  const out = new Array(bars.length).fill(null);
  if (period > bars.length) return out;
  for (let i = period - 1; i < bars.length; i += 1) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      highest = Math.max(highest, bars[j].high);
      lowest = Math.min(lowest, bars[j].low);
    }
    const span = highest - lowest;
    out[i] = span === 0 ? -50 : (-100 * (highest - bars[i].close)) / span;
  }
  return out;
}

export function macd(bars, { fast = 12, slow = 26, signal = 9 } = {}) {
  requirePeriod(fast, 'fast');
  requirePeriod(slow, 'slow');
  requirePeriod(signal, 'signal');
  if (fast >= slow) throw new IndicatorError('fast period must be shorter than slow period');
  const price = closes(bars);
  const fastLine = ema(price, fast);
  const slowLine = ema(price, slow);
  const line = price.map((_, i) => (fastLine[i] === null || slowLine[i] === null ? null : fastLine[i] - slowLine[i]));

  const firstIdx = line.findIndex((v) => v !== null);
  const signalLine = new Array(bars.length).fill(null);
  if (firstIdx !== -1) {
    const tail = line.slice(firstIdx);
    const smoothed = ema(tail.map((v) => v ?? 0), signal);
    smoothed.forEach((v, i) => {
      if (v !== null) signalLine[firstIdx + i] = v;
    });
  }
  const histogram = line.map((v, i) => (v === null || signalLine[i] === null ? null : v - signalLine[i]));
  return { macd: line, signal: signalLine, histogram };
}

export function stdev(values, period) {
  requirePeriod(period);
  const out = new Array(values.length).fill(null);
  if (period > values.length) return out;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    sumSq += values[i] * values[i];
    if (i >= period) {
      sum -= values[i - period];
      sumSq -= values[i - period] * values[i - period];
    }
    if (i >= period - 1) {
      const mean = sum / period;
      const variance = Math.max(sumSq / period - mean * mean, 0);
      out[i] = Math.sqrt(variance);
    }
  }
  return out;
}

export function bollinger(bars, { period = 20, mult = 2 } = {}) {
  requirePeriod(period);
  const price = closes(bars);
  const mid = sma(price, period);
  const sd = stdev(price, period);
  return {
    middle: mid,
    upper: price.map((_, i) => (mid[i] === null ? null : mid[i] + mult * sd[i])),
    lower: price.map((_, i) => (mid[i] === null ? null : mid[i] - mult * sd[i])),
  };
}

export function stochastic(bars, { period = 14, smooth = 3 } = {}) {
  requirePeriod(period);
  const raw = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i += 1) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      highest = Math.max(highest, bars[j].high);
      lowest = Math.min(lowest, bars[j].low);
    }
    const span = highest - lowest;
    raw[i] = span === 0 ? 50 : (100 * (bars[i].close - lowest)) / span;
  }
  const firstIdx = raw.findIndex((v) => v !== null);
  const k = new Array(bars.length).fill(null);
  if (firstIdx !== -1) {
    const smoothed = sma(raw.slice(firstIdx).map((v) => v ?? 0), smooth);
    smoothed.forEach((v, i) => {
      if (v !== null) k[firstIdx + i] = v;
    });
  }
  const d = new Array(bars.length).fill(null);
  const kFirst = k.findIndex((v) => v !== null);
  if (kFirst !== -1) {
    const smoothed = sma(k.slice(kFirst).map((v) => v ?? 0), smooth);
    smoothed.forEach((v, i) => {
      if (v !== null) d[kFirst + i] = v;
    });
  }
  return { k, d };
}

/** Compute by catalog id with default parameters merged in. */
export function compute(id, bars, params = {}) {
  switch (id) {
    case 'SMA': return { SMA: sma(closes(bars), params.period ?? 20) };
    case 'EMA': return { EMA: ema(closes(bars), params.period ?? 20) };
    case 'RSI': return { RSI: rsi(bars, params.period ?? 14) };
    case 'ATR': return { ATR: atr(bars, params.period ?? 14) };
    case 'ADX': {
      const dmi = directionalMovement(bars, params.period ?? 14);
      return { ADX: adx(bars, params.period ?? 14), plusDI: dmi.plusDI, minusDI: dmi.minusDI };
    }
    case 'CCI': return { CCI: cci(bars, params.period ?? 20) };
    case 'WILLIAMS_R': return { 'WILLIAMS_R': williamsR(bars, params.period ?? 14) };
    case 'MACD': return macd(bars, params);
    case 'BOLLINGER': return bollinger(bars, params);
    case 'STOCHASTIC': return stochastic(bars, params);
    default: throw new IndicatorError(`unknown indicator "${id}"`);
  }
}

/** Metadata lookup, used by the UI to build settings panels from one source. */
export function describe(id) {
  const found = INDICATOR_CATALOG.find((i) => i.id === id);
  if (!found) throw new IndicatorError(`unknown indicator "${id}"`);
  return found;
}
