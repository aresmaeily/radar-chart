/**
 * Independent reference implementations.
 *
 * These exist to validate `indicators.js`, not to serve the product. They are
 * written in a different style on purpose: literal textbook formulas, explicit
 * running accumulators, no shared helpers. If both agree across fixtures and
 * across random walks, the kernel is not "probably right" — it is checked
 * against a second derivation of the same definition.
 *
 * They are O(n·period) where the product versions are O(n). That is deliberate:
 * the slow version is easier to read against the definition.
 */

/** Wilder accumulation written as the classic recursive form:
 *  S_t = S_{t-1} - S_{t-1}/n + X_t, with S_n = sum(X_1..X_n). */
function wilderAccumulate(series, period) {
  const out = new Array(series.length).fill(null);
  if (series.length < period) return out;
  let acc = 0;
  for (let i = 0; i < period; i += 1) acc += series[i];
  out[period - 1] = acc;
  for (let i = period; i < series.length; i += 1) {
    acc = acc - acc / period + series[i];
    out[i] = acc;
  }
  return out;
}

export function refSma(values, period) {
  return values.map((_, i) => {
    if (i + 1 < period) return null;
    let total = 0;
    for (let j = i - period + 1; j <= i; j += 1) total += values[j];
    return total / period;
  });
}

export function refEma(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let seed = 0;
  for (let j = 0; j < period; j += 1) seed += values[j];
  out[period - 1] = seed / period;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  }
  return out;
}

function refTrueRange(bars) {
  const tr = [];
  for (let i = 0; i < bars.length; i += 1) {
    if (i === 0) {
      tr.push(bars[0].high - bars[0].low);
      continue;
    }
    const a = bars[i].high - bars[i].low;
    const b = Math.abs(bars[i].high - bars[i - 1].close);
    const c = Math.abs(bars[i].low - bars[i - 1].close);
    tr.push(Math.max(a, b, c));
  }
  return tr;
}

export function refAtr(bars, period) {
  const tr = refTrueRange(bars);
  const smoothed = wilderAccumulate(tr, period);
  return smoothed.map((v) => (v === null ? null : v / period));
}

/**
 * ADX from the definition:
 *   +DM_t = H_t - H_{t-1} if that exceeds L_{t-1} - L_t and is positive, else 0
 *   -DM_t symmetric
 *   +DI = 100 * smoothed(+DM) / smoothed(TR)
 *   DX  = 100 * |+DI - -DI| / (+DI + -DI)
 *   ADX = Wilder average of DX
 */
export function refAdx(bars, period) {
  const n = bars.length;
  const plusDM = new Array(n).fill(0);
  const minusDM = new Array(n).fill(0);
  for (let t = 1; t < n; t += 1) {
    const upMove = bars[t].high - bars[t - 1].high;
    const downMove = bars[t - 1].low - bars[t].low;
    plusDM[t] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[t] = downMove > upMove && downMove > 0 ? downMove : 0;
  }
  const tr = refTrueRange(bars);

  // Skip index 0: directional movement is undefined for the first bar.
  const trSm = wilderAccumulate(tr.slice(1), period);
  const plusSm = wilderAccumulate(plusDM.slice(1), period);
  const minusSm = wilderAccumulate(minusDM.slice(1), period);

  const plusDI = new Array(n).fill(null);
  const minusDI = new Array(n).fill(null);
  for (let i = 0; i < trSm.length; i += 1) {
    const at = i + 1;
    if (trSm[i] === null || trSm[i] === 0) continue;
    plusDI[at] = (100 * plusSm[i]) / trSm[i];
    minusDI[at] = (100 * minusSm[i]) / trSm[i];
  }

  const dx = [];
  for (let i = 0; i < n; i += 1) {
    if (plusDI[i] === null) {
      dx.push(null);
      continue;
    }
    const denominator = plusDI[i] + minusDI[i];
    dx.push(denominator === 0 ? 0 : (100 * Math.abs(plusDI[i] - minusDI[i])) / denominator);
  }

  const first = dx.findIndex((v) => v !== null);
  const out = new Array(n).fill(null);
  if (first === -1) return { adx: out, plusDI, minusDI };
  const usable = dx.slice(first);
  const adxSmoothed = wilderAccumulate(usable, period);
  for (let i = 0; i < adxSmoothed.length; i += 1) {
    if (adxSmoothed[i] !== null) out[first + i] = adxSmoothed[i] / period;
  }
  return { adx: out, plusDI, minusDI };
}

/** CCI = (TP - SMA(TP)) / (0.015 * mean absolute deviation), deviations literal. */
export function refCci(bars, period) {
  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  return tp.map((value, i) => {
    if (i + 1 < period) return null;
    let mean = 0;
    for (let j = i - period + 1; j <= i; j += 1) mean += tp[j];
    mean /= period;
    let deviation = 0;
    for (let j = i - period + 1; j <= i; j += 1) deviation += Math.abs(tp[j] - mean);
    deviation /= period;
    if (deviation === 0) return 0;
    return (value - mean) / (0.015 * deviation);
  });
}

/** Williams %R = -100 * (highest high - close) / (highest high - lowest low). */
export function refWilliamsR(bars, period) {
  return bars.map((bar, i) => {
    if (i + 1 < period) return null;
    let highest = Number.NEGATIVE_INFINITY;
    let lowest = Number.POSITIVE_INFINITY;
    for (let j = i - period + 1; j <= i; j += 1) {
      highest = Math.max(highest, bars[j].high);
      lowest = Math.min(lowest, bars[j].low);
    }
    const span = highest - lowest;
    return span === 0 ? -50 : (-100 * (highest - bar.close)) / span;
  });
}

/** RSI from the definition, with Wilder averages expanded per index. */
export function refRsi(bars, period) {
  const n = bars.length;
  const gains = [];
  const losses = [];
  for (let i = 1; i < n; i += 1) {
    const delta = bars[i].close - bars[i - 1].close;
    gains.push(Math.max(delta, 0));
    losses.push(Math.max(0, -delta));
  }
  const avgGain = wilderAccumulate(gains, period);
  const avgLoss = wilderAccumulate(losses, period);
  const out = new Array(n).fill(null);
  for (let i = 0; i < avgGain.length; i += 1) {
    if (avgGain[i] === null) continue;
    const g = avgGain[i] / period;
    const l = avgLoss[i] / period;
    out[i + 1] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l);
  }
  return out;
}
