/**
 * Extended indicator kernels (wave 2).
 *
 * Same contracts as ../indicators.js:
 *   1. Output length equals input length.
 *   2. Warm-up positions are `null`.
 *   3. Inputs are never mutated.
 *   4. Causality: the value at index i depends on bars[0..i] only. Outputs
 *      that are *displayed* shifted (Ichimoku spans, chikou, fractals) are
 *      still stored at the index where they become known, and the spec
 *      declares the display offset. The one exception is ZigZag's `zigzag`
 *      output, which places a pivot at the pivot bar and is declared
 *      repainting + look-ahead-for-display; its causal twin is `confirmed`.
 *
 * Every formula is written out in ./specs.js and independently re-derived in
 * tests/reference/indicator_refs.py (Python, naive loops, no shared code).
 *
 * Attribution: OBV, VWAP (cumulative), Advance-Decline Line and New High Rate
 * semantics are ported from upstream shekar-saham
 * backend/app/engines/{indicators.py,indicator_reference.py,indicator_catalog.py}
 * (builtin.obv, builtin.vwap, builtin.advance_decline_line,
 * builtin.new_high_rate). Deviation: warm-up positions are `null` here where
 * upstream emits 0.0 (chart-core contract 2).
 */

import { sma, ema, trueRange, atr, rsi, stdev, IndicatorError } from '../indicators.js';
import { tradingDayKey, getMarketCalendar } from '../calendar/sessions.js';
import { toJalali } from '../calendar/jalali.js';

// ------------------------------------------------------------------ helpers

const nulls = (n) => new Array(n).fill(null);
const closesOf = (bars) => bars.map((b) => b.close);
const hl2Of = (bars) => bars.map((b) => (b.high + b.low) / 2);

/** Apply `fn` to the tail of `series` starting at its first non-null value. */
export function onTail(series, fn) {
  const first = series.findIndex((v) => v !== null && v !== undefined);
  const out = nulls(series.length);
  if (first === -1) return out;
  const tail = series.slice(first);
  if (tail.some((v) => v === null || v === undefined)) throw new IndicatorError('internal: interior null in chained series');
  const res = fn(tail);
  for (let i = 0; i < res.length; i += 1) out[first + i] = res[i];
  return out;
}

const emaT = (s, p) => onTail(s, (t) => ema(t, p));
const smaT = (s, p) => onTail(s, (t) => sma(t, p));

export function wma(values, period) {
  const out = nulls(values.length);
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i += 1) {
    let acc = 0;
    for (let k = 0; k < period; k += 1) acc += values[i - k] * (period - k);
    out[i] = acc / denom;
  }
  return out;
}
const wmaT = (s, p) => onTail(s, (t) => wma(t, p));

function highest(bars, i, n, field = 'high') {
  let m = -Infinity;
  for (let j = i - n + 1; j <= i; j += 1) m = Math.max(m, bars[j][field]);
  return m;
}
function lowest(bars, i, n, field = 'low') {
  let m = Infinity;
  for (let j = i - n + 1; j <= i; j += 1) m = Math.min(m, bars[j][field]);
  return m;
}
function rollingSum(values, n) {
  const out = nulls(values.length);
  for (let i = 0; i < values.length; i += 1) {
    if (i < n - 1) continue;
    let s = 0;
    let ok = true;
    for (let j = i - n + 1; j <= i; j += 1) {
      if (values[j] === null) { ok = false; break; }
      s += values[j];
    }
    out[i] = ok ? s : null;
  }
  return out;
}
const zip2 = (a, b, f) => a.map((x, i) => (x === null || b[i] === null ? null : f(x, b[i], i)));

// ------------------------------------------------------------------ period buckets (sessions)

/**
 * Bucket key of an instant for anchored calculations (VWAP, pivots).
 * session: the market's trading day (forex rolls at 17:00 New York).
 * week: Saturday-start for Iranian calendars, Monday-start otherwise.
 * month: Jalali month for Iranian calendars, Gregorian month otherwise.
 */
export function periodKey(calendarId, ms, anchor) {
  const day = tradingDayKey(calendarId, ms);
  if (anchor === 'session') return day;
  const [y, m, d] = day.split('-').map(Number);
  const iranian = calendarId.startsWith('IR_');
  if (anchor === 'week') {
    const ed = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    const startEd = iranian ? 2 : 4; // 1970-01-03 was a Saturday, 1970-01-05 a Monday
    return `W${Math.floor((ed - startEd) / 7)}`;
  }
  if (anchor === 'month') {
    if (iranian) {
      const j = toJalali(y, m, d);
      return `J${j.jy}-${j.jm}`;
    }
    return `G${y}-${m}`;
  }
  throw new IndicatorError(`unknown anchor "${anchor}"`);
}

// ------------------------------------------------------------------ volume family

/** Upstream builtin.obv: OBV[0] = volume[0]. */
export function obv(bars) {
  const out = nulls(bars.length);
  let acc = 0;
  for (let i = 0; i < bars.length; i += 1) {
    if (i === 0) acc = bars[0].volume;
    else if (bars[i].close > bars[i - 1].close) acc += bars[i].volume;
    else if (bars[i].close < bars[i - 1].close) acc -= bars[i].volume;
    out[i] = acc;
  }
  return out;
}

/** Session/period-anchored VWAP of typical price. anchor 'none' = cumulative (upstream). */
export function vwap(bars, { anchor = 'session', calendarId = 'IR_TSE' } = {}) {
  if (anchor !== 'none') getMarketCalendar(calendarId);
  const out = nulls(bars.length);
  let key = null;
  let pv = 0;
  let vv = 0;
  for (let i = 0; i < bars.length; i += 1) {
    const k = anchor === 'none' ? 'all' : periodKey(calendarId, bars[i].time, anchor);
    if (k !== key) { key = k; pv = 0; vv = 0; }
    const b = bars[i];
    pv += ((b.high + b.low + b.close) / 3) * b.volume;
    vv += b.volume;
    out[i] = vv > 0 ? pv / vv : null;
  }
  return out;
}

function moneyFlowMultiplier(b) {
  const span = b.high - b.low;
  return span === 0 ? 0 : ((b.close - b.low) - (b.high - b.close)) / span;
}

/** Chaikin Accumulation/Distribution line. */
export function accumulationDistribution(bars) {
  let acc = 0;
  return bars.map((b) => { acc += moneyFlowMultiplier(b) * b.volume; return acc; });
}

/** Upstream builtin.advance_decline_line (breadth; inputs are not bars). */
export function advanceDeclineLine(advances, declines) {
  if (!Array.isArray(advances) || !Array.isArray(declines) || advances.length !== declines.length) {
    throw Object.assign(new IndicatorError('advances and declines must be equal-length arrays'), { code: 'INVALID_INPUT' });
  }
  let acc = 0;
  return advances.map((a, i) => { acc += a - declines[i]; return acc; });
}

export function chaikinOscillator(bars, { fast = 3, slow = 10 } = {}) {
  const ad = accumulationDistribution(bars);
  return zip2(ema(ad, fast), ema(ad, slow), (a, b) => a - b);
}

export function cmf(bars, period = 20) {
  const out = nulls(bars.length);
  for (let i = period - 1; i < bars.length; i += 1) {
    let num = 0;
    let den = 0;
    for (let j = i - period + 1; j <= i; j += 1) { num += moneyFlowMultiplier(bars[j]) * bars[j].volume; den += bars[j].volume; }
    out[i] = den === 0 ? null : num / den;
  }
  return out;
}

export function mfi(bars, period = 14) {
  const tp = bars.map((b) => (b.high + b.low + b.close) / 3);
  const out = nulls(bars.length);
  for (let i = period; i < bars.length; i += 1) {
    let pos = 0;
    let neg = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const flow = tp[j] * bars[j].volume;
      if (tp[j] > tp[j - 1]) pos += flow; else if (tp[j] < tp[j - 1]) neg += flow;
    }
    out[i] = neg === 0 ? (pos === 0 ? 50 : 100) : 100 - 100 / (1 + pos / neg);
  }
  return out;
}

export function forceIndex(bars, period = 13) {
  const raw = bars.map((b, i) => (i === 0 ? null : (b.close - bars[i - 1].close) * b.volume));
  return emaT(raw, period);
}

export function easeOfMovement(bars, { period = 14, divisor = 10000 } = {}) {
  const raw = bars.map((b, i) => {
    if (i === 0) return null;
    const span = b.high - b.low;
    if (span === 0 || b.volume === 0) return 0;
    const dm = (b.high + b.low) / 2 - (bars[i - 1].high + bars[i - 1].low) / 2;
    return (dm * span * divisor) / b.volume;
  });
  return smaT(raw, period);
}

export function pvt(bars) {
  let acc = 0;
  return bars.map((b, i) => {
    if (i > 0) { const pc = bars[i - 1].close; acc += pc === 0 ? 0 : (b.volume * (b.close - pc)) / pc; }
    return acc;
  });
}

function volumeIndex(bars, start, takeWhen) {
  let acc = start;
  return bars.map((b, i) => {
    if (i > 0 && takeWhen(b.volume, bars[i - 1].volume)) {
      const pc = bars[i - 1].close;
      if (pc !== 0) acc *= 1 + (b.close - pc) / pc;
    }
    return acc;
  });
}
export const nvi = (bars, start = 1000) => volumeIndex(bars, start, (v, pv) => v < pv);
export const pvi = (bars, start = 1000) => volumeIndex(bars, start, (v, pv) => v > pv);

export function vwma(bars, period = 20) {
  const out = nulls(bars.length);
  for (let i = period - 1; i < bars.length; i += 1) {
    let num = 0;
    let den = 0;
    for (let j = i - period + 1; j <= i; j += 1) { num += bars[j].close * bars[j].volume; den += bars[j].volume; }
    out[i] = den === 0 ? null : num / den;
  }
  return out;
}

/**
 * Volume profile over bars[from..to] (inclusive indices). Each bar's volume is
 * spread uniformly over its [low, high] range across equal-width rows; a bar
 * with high == low puts its whole volume in the row containing that price.
 */
export function volumeProfile(bars, { rows = 24, valueAreaPct = 70, from = 0, to = bars.length - 1 } = {}) {
  if (!(from >= 0 && to < bars.length && from <= to)) throw Object.assign(new IndicatorError('profile range outside the supplied bars'), { code: 'PARAM_OUT_OF_BOUNDS' });
  const win = bars.slice(from, to + 1);
  let lo = Infinity;
  let hi = -Infinity;
  for (const b of win) { lo = Math.min(lo, b.low); hi = Math.max(hi, b.high); }
  const total = win.reduce((s, b) => s + b.volume, 0);
  const span = hi - lo;
  const step = span === 0 ? 0 : span / rows;
  const vol = new Array(rows).fill(0);
  const rowOf = (p) => (step === 0 ? 0 : Math.min(rows - 1, Math.floor((p - lo) / step)));
  for (const b of win) {
    if (b.high === b.low || step === 0) { vol[rowOf(b.close)] += b.volume; continue; }
    const r0 = rowOf(b.low);
    const r1 = rowOf(b.high);
    for (let r = r0; r <= r1; r += 1) {
      const a = Math.max(b.low, lo + r * step);
      const z = Math.min(b.high, r === rows - 1 ? hi : lo + (r + 1) * step);
      if (z > a) vol[r] += (b.volume * (z - a)) / (b.high - b.low);
    }
  }
  let poc = 0;
  for (let r = 1; r < rows; r += 1) if (vol[r] > vol[poc]) poc = r;
  let a = poc;
  let z = poc;
  let acc = vol[poc];
  const target = (total * valueAreaPct) / 100;
  while (acc < target && (a > 0 || z < rows - 1)) {
    const up = z < rows - 1 ? vol[z + 1] : -1;
    const dn = a > 0 ? vol[a - 1] : -1;
    if (up >= dn) { z += 1; acc += up; } else { a -= 1; acc += dn; }
  }
  const edge = (r) => lo + r * step;
  return {
    rows: vol.map((v, r) => ({ low: edge(r), high: r === rows - 1 ? hi : edge(r + 1), volume: v })),
    poc: step === 0 ? lo : edge(poc) + step / 2,
    vah: step === 0 ? hi : (z === rows - 1 ? hi : edge(z + 1)),
    val: edge(a),
    totalVolume: total,
    from: bars[from].time,
    to: bars[to].time,
  };
}

// ------------------------------------------------------------------ breadth / structure

/** Upstream builtin.new_high_rate (20-bar close highs, ties count). */
export const NEW_HIGH_WINDOW = 20;
export function newHighRate(bars, lookback = 20) {
  const c = closesOf(bars);
  const isHigh = c.map((v, j) => {
    if (j < NEW_HIGH_WINDOW - 1) return false;
    let m = -Infinity;
    for (let k = j - NEW_HIGH_WINDOW + 1; k <= j; k += 1) m = Math.max(m, c[k]);
    return v >= m;
  });
  const out = nulls(c.length);
  for (let i = NEW_HIGH_WINDOW - 1 + lookback - 1; i < c.length; i += 1) {
    let cnt = 0;
    for (let j = i - lookback + 1; j <= i; j += 1) if (isHigh[j]) cnt += 1;
    out[i] = cnt / lookback;
  }
  return out;
}

const PIVOT_KEYS = ['P', 'R1', 'R2', 'R3', 'R4', 'S1', 'S2', 'S3', 'S4'];

export function pivotLevels(method, H, L, C) {
  const R = H - L;
  const lv = { R4: null, S4: null };
  if (method === 'camarilla') {
    Object.assign(lv, { P: (H + L + C) / 3, R1: C + (R * 1.1) / 12, R2: C + (R * 1.1) / 6, R3: C + (R * 1.1) / 4, R4: C + (R * 1.1) / 2, S1: C - (R * 1.1) / 12, S2: C - (R * 1.1) / 6, S3: C - (R * 1.1) / 4, S4: C - (R * 1.1) / 2 });
  } else if (method === 'fibonacci') {
    const P = (H + L + C) / 3;
    Object.assign(lv, { P, R1: P + 0.382 * R, R2: P + 0.618 * R, R3: P + R, S1: P - 0.382 * R, S2: P - 0.618 * R, S3: P - R });
  } else if (method === 'classic' || method === 'woodie') {
    const P = method === 'classic' ? (H + L + C) / 3 : (H + L + 2 * C) / 4;
    Object.assign(lv, { P, R1: 2 * P - L, S1: 2 * P - H, R2: P + R, S2: P - R, R3: H + 2 * (P - L), S3: L - 2 * (H - P) });
  } else {
    throw new IndicatorError(`unknown pivot method "${method}"`);
  }
  return lv;
}

/** Pivot levels for every bar from the previous completed period present in the input. */
export function pivots(bars, { method = 'classic', anchor = 'session', calendarId = 'IR_TSE' } = {}) {
  getMarketCalendar(calendarId);
  const out = Object.fromEntries(PIVOT_KEYS.map((k) => [k, nulls(bars.length)]));
  let key = null;
  let cur = null;
  let prev = null;
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    const k = periodKey(calendarId, b.time, anchor);
    if (k !== key) {
      if (cur) prev = cur;
      key = k;
      cur = { H: b.high, L: b.low, C: b.close };
    } else {
      cur.H = Math.max(cur.H, b.high);
      cur.L = Math.min(cur.L, b.low);
      cur.C = b.close;
    }
    if (prev) {
      const lv = pivotLevels(method, prev.H, prev.L, prev.C);
      for (const kk of PIVOT_KEYS) out[kk][i] = lv[kk];
    }
  }
  return out;
}

/** ZigZag with a percentage reversal threshold. See specs.js for the exact state machine. */
export function zigzag(bars, { deviation = 5 } = {}) {
  const d = deviation / 100;
  const n = bars.length;
  const zz = nulls(n);
  const confirmed = nulls(n);
  const pivots = [];
  if (n === 0) return { zigzag: zz, confirmed, pivots };
  let dir = 0;
  let cHi = 0;
  let cLo = 0;
  const h = (i) => bars[i].high;
  const l = (i) => bars[i].low;
  const confirm = (idx, price, at, kind) => { pivots.push({ index: idx, price, kind, confirmedAt: at }); zz[idx] = price; confirmed[at] = price; };
  for (let i = 1; i < n; i += 1) {
    if (dir === 0) {
      if (h(i) > h(cHi)) cHi = i;
      if (l(i) < l(cLo)) cLo = i;
      if (cLo < cHi && h(cHi) >= l(cLo) * (1 + d)) { confirm(cLo, l(cLo), i, 'low'); dir = 1; }
      else if (cHi < cLo && l(cLo) <= h(cHi) * (1 - d)) { confirm(cHi, h(cHi), i, 'high'); dir = -1; }
    } else if (dir === 1) {
      if (h(i) > h(cHi)) cHi = i;
      else if (l(i) <= h(cHi) * (1 - d)) { confirm(cHi, h(cHi), i, 'high'); dir = -1; cLo = i; }
    } else if (l(i) < l(cLo)) cLo = i;
    else if (h(i) >= l(cLo) * (1 + d)) { confirm(cLo, l(cLo), i, 'low'); dir = 1; cHi = i; }
  }
  if (dir === 1) { zz[cHi] = h(cHi); pivots.push({ index: cHi, price: h(cHi), kind: 'high', confirmedAt: null }); }
  if (dir === -1) { zz[cLo] = l(cLo); pivots.push({ index: cLo, price: l(cLo), kind: 'low', confirmedAt: null }); }
  return { zigzag: zz, confirmed, pivots };
}

/** Bill Williams fractals, stored at the confirmation bar (i = pivot + n). */
export function fractals(bars, n = 2) {
  const up = nulls(bars.length);
  const down = nulls(bars.length);
  for (let i = 2 * n; i < bars.length; i += 1) {
    const j = i - n;
    let isUp = true;
    let isDown = true;
    for (let k = 1; k <= n; k += 1) {
      if (!(bars[j].high > bars[j - k].high && bars[j].high > bars[j + k].high)) isUp = false;
      if (!(bars[j].low < bars[j - k].low && bars[j].low < bars[j + k].low)) isDown = false;
    }
    if (isUp) up[i] = bars[j].high;
    if (isDown) down[i] = bars[j].low;
  }
  return { up, down };
}

// ------------------------------------------------------------------ trend / moving averages

export function hma(values, period = 9) {
  const half = Math.max(1, Math.floor(period / 2));
  const root = Math.max(1, Math.floor(Math.sqrt(period)));
  const diff = zip2(wma(values, half), wma(values, period), (a, b) => 2 * a - b);
  return wmaT(diff, root);
}

export function dema(values, period = 20) {
  const e1 = ema(values, period);
  const e2 = emaT(e1, period);
  return zip2(e1, e2, (a, b) => 2 * a - b);
}

export function tema(values, period = 20) {
  const e1 = ema(values, period);
  const e2 = emaT(e1, period);
  const e3 = emaT(e2, period);
  return e1.map((a, i) => (a === null || e2[i] === null || e3[i] === null ? null : 3 * a - 3 * e2[i] + e3[i]));
}

export function kama(values, { period = 10, fast = 2, slow = 30 } = {}) {
  const out = nulls(values.length);
  if (values.length < period + 1) return out;
  const fsc = 2 / (fast + 1);
  const ssc = 2 / (slow + 1);
  out[period - 1] = values[period - 1];
  for (let i = period; i < values.length; i += 1) {
    let vol = 0;
    for (let j = i - period + 1; j <= i; j += 1) vol += Math.abs(values[j] - values[j - 1]);
    const er = vol === 0 ? 0 : Math.abs(values[i] - values[i - period]) / vol;
    const sc = (er * (fsc - ssc) + ssc) ** 2;
    out[i] = out[i - 1] + sc * (values[i] - out[i - 1]);
  }
  return out;
}

export function alma(values, { period = 9, offset = 0.85, sigma = 6 } = {}) {
  const m = offset * (period - 1);
  const s = period / sigma;
  const w = Array.from({ length: period }, (_, j) => Math.exp(-((j - m) ** 2) / (2 * s * s)));
  const wsum = w.reduce((a, b) => a + b, 0);
  const out = nulls(values.length);
  for (let i = period - 1; i < values.length; i += 1) {
    let acc = 0;
    for (let j = 0; j < period; j += 1) acc += w[j] * values[i - period + 1 + j];
    out[i] = acc / wsum;
  }
  return out;
}

export function ichimoku(bars, { conversion = 9, base = 26, spanB = 52, displacement = 26 } = {}) {
  void displacement; // display offset only — values stay where they become known
  const mid = (n) => bars.map((_, i) => (i < n - 1 ? null : (highest(bars, i, n) + lowest(bars, i, n)) / 2));
  const tenkan = mid(conversion);
  const kijun = mid(base);
  return {
    tenkan,
    kijun,
    senkouA: zip2(tenkan, kijun, (a, b) => (a + b) / 2),
    senkouB: mid(spanB),
    chikou: closesOf(bars),
  };
}

export function supertrend(bars, { period = 10, multiplier = 3 } = {}) {
  const a = atr(bars, period);
  const st = nulls(bars.length);
  const dirOut = nulls(bars.length);
  let fu = null;
  let fl = null;
  let dir = 0;
  for (let i = 0; i < bars.length; i += 1) {
    if (a[i] === null) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const bu = hl2 + multiplier * a[i];
    const bl = hl2 - multiplier * a[i];
    if (fu === null) {
      fu = bu; fl = bl;
      dir = bars[i].close >= hl2 ? 1 : -1;
    } else {
      const pc = bars[i - 1].close;
      fu = bu < fu || pc > fu ? bu : fu;
      fl = bl > fl || pc < fl ? bl : fl;
      if (dir === -1 && bars[i].close > fu) dir = 1;
      else if (dir === 1 && bars[i].close < fl) dir = -1;
    }
    st[i] = dir === 1 ? fl : fu;
    dirOut[i] = dir;
  }
  return { supertrend: st, direction: dirOut };
}

export function psar(bars, { step = 0.02, max = 0.2 } = {}) {
  const n = bars.length;
  const out = nulls(n);
  const dirOut = nulls(n);
  if (n < 2) return { psar: out, direction: dirOut };
  let up = bars[1].close >= bars[0].close;
  let ep = up ? Math.max(bars[0].high, bars[1].high) : Math.min(bars[0].low, bars[1].low);
  let sar = up ? Math.min(bars[0].low, bars[1].low) : Math.max(bars[0].high, bars[1].high);
  let af = step;
  out[1] = sar;
  dirOut[1] = up ? 1 : -1;
  for (let i = 2; i < n; i += 1) {
    let next = sar + af * (ep - sar);
    if (up) {
      next = Math.min(next, bars[i - 1].low, bars[i - 2].low);
      if (bars[i].low < next) { up = false; next = ep; ep = bars[i].low; af = step; }
      else if (bars[i].high > ep) { ep = bars[i].high; af = Math.min(af + step, max); }
    } else {
      next = Math.max(next, bars[i - 1].high, bars[i - 2].high);
      if (bars[i].high > next) { up = true; next = ep; ep = bars[i].high; af = step; }
      else if (bars[i].low < ep) { ep = bars[i].low; af = Math.min(af + step, max); }
    }
    sar = next;
    out[i] = sar;
    dirOut[i] = up ? 1 : -1;
  }
  return { psar: out, direction: dirOut };
}

export function aroon(bars, period = 25) {
  const up = nulls(bars.length);
  const down = nulls(bars.length);
  const osc = nulls(bars.length);
  for (let i = period; i < bars.length; i += 1) {
    let hiIdx = i - period;
    let loIdx = i - period;
    for (let j = i - period; j <= i; j += 1) {
      if (bars[j].high >= bars[hiIdx].high) hiIdx = j;
      if (bars[j].low <= bars[loIdx].low) loIdx = j;
    }
    up[i] = (100 * (period - (i - hiIdx))) / period;
    down[i] = (100 * (period - (i - loIdx))) / period;
    osc[i] = up[i] - down[i];
  }
  return { up, down, oscillator: osc };
}

export function linreg(values, period = 20) {
  const value = nulls(values.length);
  const slope = nulls(values.length);
  const r2 = nulls(values.length);
  const xm = (period - 1) / 2;
  let sxx = 0;
  for (let x = 0; x < period; x += 1) sxx += (x - xm) ** 2;
  for (let i = period - 1; i < values.length; i += 1) {
    let ym = 0;
    for (let x = 0; x < period; x += 1) ym += values[i - period + 1 + x];
    ym /= period;
    let sxy = 0;
    let syy = 0;
    for (let x = 0; x < period; x += 1) {
      const dy = values[i - period + 1 + x] - ym;
      sxy += (x - xm) * dy;
      syy += dy * dy;
    }
    const b = period === 1 ? 0 : sxy / sxx;
    slope[i] = b;
    value[i] = ym + b * (period - 1 - xm);
    r2[i] = syy === 0 || period === 1 ? null : (sxy * sxy) / (sxx * syy);
  }
  return { value, slope, r2 };
}

export function envelope(values, { period = 20, percent = 2.5 } = {}) {
  const mid = sma(values, period);
  return { middle: mid, upper: mid.map((v) => (v === null ? null : v * (1 + percent / 100))), lower: mid.map((v) => (v === null ? null : v * (1 - percent / 100))) };
}

export function donchian(bars, period = 20) {
  const upper = bars.map((_, i) => (i < period - 1 ? null : highest(bars, i, period)));
  const lower = bars.map((_, i) => (i < period - 1 ? null : lowest(bars, i, period)));
  return { upper, lower, middle: zip2(upper, lower, (a, b) => (a + b) / 2) };
}

export function keltner(bars, { period = 20, atrPeriod = 10, multiplier = 2 } = {}) {
  const mid = ema(closesOf(bars), period);
  const a = atr(bars, atrPeriod);
  return { middle: zip2(mid, a, (m) => m), upper: zip2(mid, a, (m, x) => m + multiplier * x), lower: zip2(mid, a, (m, x) => m - multiplier * x) };
}

export function vortex(bars, period = 14) {
  const tr = trueRange(bars);
  const plus = nulls(bars.length);
  const minus = nulls(bars.length);
  for (let i = period; i < bars.length; i += 1) {
    let vp = 0;
    let vm = 0;
    let t = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      vp += Math.abs(bars[j].high - bars[j - 1].low);
      vm += Math.abs(bars[j].low - bars[j - 1].high);
      t += tr[j];
    }
    plus[i] = t === 0 ? null : vp / t;
    minus[i] = t === 0 ? null : vm / t;
  }
  return { plus, minus };
}

export function choppiness(bars, period = 14) {
  const tr = trueRange(bars);
  const out = nulls(bars.length);
  for (let i = period - 1; i < bars.length; i += 1) {
    let s = 0;
    for (let j = i - period + 1; j <= i; j += 1) s += tr[j];
    const span = highest(bars, i, period) - lowest(bars, i, period);
    out[i] = span === 0 ? null : (100 * Math.log10(s / span)) / Math.log10(period);
  }
  return out;
}

export function massIndex(bars, { emaPeriod = 9, sumPeriod = 25 } = {}) {
  const range = bars.map((b) => b.high - b.low);
  const e1 = ema(range, emaPeriod);
  const e2 = emaT(e1, emaPeriod);
  const ratio = zip2(e1, e2, (a, b) => (b === 0 ? 0 : a / b));
  return onTail(ratio, (t) => rollingSum(t, sumPeriod));
}

// ------------------------------------------------------------------ momentum

export function roc(values, period = 12) {
  return values.map((v, i) => (i < period || values[i - period] === 0 ? null : (100 * (v - values[i - period])) / values[i - period]));
}
export function momentum(values, period = 10) {
  return values.map((v, i) => (i < period ? null : v - values[i - period]));
}

export function stochRsi(bars, { rsiPeriod = 14, stochPeriod = 14, k = 3, d = 3 } = {}) {
  const r = rsi(bars, rsiPeriod);
  const raw = nulls(bars.length);
  for (let i = 0; i < bars.length; i += 1) {
    if (i - stochPeriod + 1 < 0 || r[i - stochPeriod + 1] === null) continue;
    let mx = -Infinity;
    let mn = Infinity;
    for (let j = i - stochPeriod + 1; j <= i; j += 1) { mx = Math.max(mx, r[j]); mn = Math.min(mn, r[j]); }
    raw[i] = mx === mn ? 50 : (100 * (r[i] - mn)) / (mx - mn);
  }
  const kk = smaT(raw, k);
  return { k: kk, d: smaT(kk, d) };
}

export function trix(values, period = 15) {
  const e3 = emaT(emaT(ema(values, period), period), period);
  return e3.map((v, i) => (v === null || i === 0 || e3[i - 1] === null || e3[i - 1] === 0 ? null : (100 * (v - e3[i - 1])) / e3[i - 1]));
}

export function tsi(values, { long = 25, short = 13, signal = 13 } = {}) {
  const pc = values.map((v, i) => (i === 0 ? null : v - values[i - 1]));
  const ds = emaT(emaT(pc, long), short);
  const dsa = emaT(emaT(pc.map((v) => (v === null ? null : Math.abs(v))), long), short);
  const line = zip2(ds, dsa, (a, b) => (b === 0 ? 0 : (100 * a) / b));
  return { tsi: line, signal: emaT(line, signal) };
}

export function ultimateOscillator(bars, { short = 7, medium = 14, long = 28 } = {}) {
  const n = bars.length;
  const bp = nulls(n);
  const tr = nulls(n);
  for (let i = 1; i < n; i += 1) {
    const pc = bars[i - 1].close;
    bp[i] = bars[i].close - Math.min(bars[i].low, pc);
    tr[i] = Math.max(bars[i].high, pc) - Math.min(bars[i].low, pc);
  }
  const avg = (i, p) => {
    let b = 0;
    let t = 0;
    for (let j = i - p + 1; j <= i; j += 1) { b += bp[j]; t += tr[j]; }
    return t === 0 ? 0 : b / t;
  };
  const top = Math.max(short, medium, long);
  const out = nulls(n);
  for (let i = top; i < n; i += 1) out[i] = (100 * (4 * avg(i, short) + 2 * avg(i, medium) + avg(i, long))) / 7;
  return out;
}

export function awesomeOscillator(bars, { fast = 5, slow = 34 } = {}) {
  const m = hl2Of(bars);
  return zip2(sma(m, fast), sma(m, slow), (a, b) => a - b);
}

export function acceleratorOscillator(bars, { fast = 5, slow = 34, signal = 5 } = {}) {
  const ao = awesomeOscillator(bars, { fast, slow });
  return zip2(ao, smaT(ao, signal), (a, b) => a - b);
}

export function cmo(values, period = 9) {
  const out = nulls(values.length);
  for (let i = period; i < values.length; i += 1) {
    let su = 0;
    let sd = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const ch = values[j] - values[j - 1];
      if (ch > 0) su += ch; else sd -= ch;
    }
    out[i] = su + sd === 0 ? 0 : (100 * (su - sd)) / (su + sd);
  }
  return out;
}

/** Non-centred (causal) DPO: close[i] - SMA(close, n)[i - (floor(n/2) + 1)]. */
export function dpo(values, period = 20) {
  const s = sma(values, period);
  const shift = Math.floor(period / 2) + 1;
  return values.map((v, i) => (i - shift < 0 || s[i - shift] === null ? null : v - s[i - shift]));
}

export function coppock(values, { wmaPeriod = 10, longRoc = 14, shortRoc = 11 } = {}) {
  const a = roc(values, longRoc);
  const b = roc(values, shortRoc);
  return wmaT(zip2(a, b, (x, y) => x + y), wmaPeriod);
}

export function kst(values, { r1 = 10, r2 = 15, r3 = 20, r4 = 30, s1 = 10, s2 = 10, s3 = 10, s4 = 15, signal = 9 } = {}) {
  const parts = [[r1, s1, 1], [r2, s2, 2], [r3, s3, 3], [r4, s4, 4]].map(([r, s, w]) => smaT(roc(values, r), s).map((v) => (v === null ? null : v * w)));
  const line = values.map((_, i) => (parts.some((p) => p[i] === null) ? null : parts.reduce((acc, p) => acc + p[i], 0)));
  return { kst: line, signal: smaT(line, signal) };
}

export function ppo(values, { fast = 12, slow = 26, signal = 9 } = {}) {
  const line = zip2(ema(values, fast), ema(values, slow), (a, b) => (b === 0 ? null : (100 * (a - b)) / b));
  const sig = emaT(line, signal);
  return { ppo: line, signal: sig, histogram: zip2(line, sig, (a, b) => a - b) };
}

export function elderRay(bars, period = 13) {
  const e = ema(closesOf(bars), period);
  return { bull: e.map((v, i) => (v === null ? null : bars[i].high - v)), bear: e.map((v, i) => (v === null ? null : bars[i].low - v)) };
}

// ------------------------------------------------------------------ volatility

export function percentB(values, { period = 20, mult = 2 } = {}) {
  const mid = sma(values, period);
  const sd = stdev(values, period);
  return values.map((v, i) => {
    if (mid[i] === null) return null;
    const w = 2 * mult * sd[i];
    return w === 0 ? 0.5 : (v - (mid[i] - mult * sd[i])) / w;
  });
}

export function bandwidth(values, { period = 20, mult = 2 } = {}) {
  const mid = sma(values, period);
  const sd = stdev(values, period);
  return mid.map((m, i) => (m === null || m === 0 ? null : (2 * mult * sd[i]) / m));
}

export function natr(bars, period = 14) {
  const a = atr(bars, period);
  return a.map((v, i) => (v === null || bars[i].close === 0 ? null : (100 * v) / bars[i].close));
}

export function historicalVolatility(values, { period = 20, annualization = 252 } = {}) {
  const lr = values.map((v, i) => (i === 0 || v <= 0 || values[i - 1] <= 0 ? null : Math.log(v / values[i - 1])));
  const out = nulls(values.length);
  for (let i = period; i < values.length; i += 1) {
    let ok = true;
    let mean = 0;
    for (let j = i - period + 1; j <= i; j += 1) { if (lr[j] === null) { ok = false; break; } mean += lr[j]; }
    if (!ok || period < 2) continue;
    mean /= period;
    let ss = 0;
    for (let j = i - period + 1; j <= i; j += 1) ss += (lr[j] - mean) ** 2;
    out[i] = 100 * Math.sqrt(ss / (period - 1)) * Math.sqrt(annualization);
  }
  return out;
}
