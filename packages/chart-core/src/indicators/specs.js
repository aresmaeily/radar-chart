/**
 * Declarative indicator specifications (D5) and the spec-driven compute entry.
 *
 * Every entry declares: formula, parameter schema + bounds, warm-up (formula
 * and value at defaults), missing-data behaviour, repaint behaviour, look-ahead
 * declaration (per output, with display offsets), required inputs, outputs,
 * pane, numerical tolerance and the independent reference that validates it
 * (tests/reference/indicator_refs.py — Python, written separately).
 *
 * `INDICATOR_SPECS` is JSON-serialisable (served by /v1/indicators). The
 * runtime table (`RUNTIME`) holds the compute and warm-up functions.
 */

import * as base from '../indicators.js';
import * as k from './kernels.js';

export const INDICATOR_SPEC_VERSION = 'IS-2.0.0';
const CALENDARS = ['IR_TSE', 'IR_IFB', 'FOREX_24X5', 'US_INDEX_NYSE'];
const REF = (fn) => `tests/reference/indicator_refs.py::${fn}`;
const closes = (bars) => bars.map((b) => b.close);

const int = (name, def, min, max, extra = {}) => ({ name, type: 'int', default: def, min, max, ...extra });
const num = (name, def, min, max, extra = {}) => ({ name, type: 'float', default: def, min, max, ...extra });
const choice = (name, def, values) => ({ name, type: 'enum', default: def, values });

const MISSING = {
  ohlc: 'Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.',
  volume: 'As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.',
  breadth: 'Needs two aligned integer series `advances` and `declines` (not bars); refuses INPUT_UNAVAILABLE when absent.',
};
const NO_REPAINT = 'none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).';

/**
 * Compact spec builder. `o` = outputs: array of names or {name, kind, offset, lookAhead}.
 */
function spec(id, name, nameFa, category, pane, o) {
  return {
    id,
    version: o.version ?? '1.0.0',
    name,
    nameFa,
    category,
    pane,
    status: o.status ?? 'implemented',
    inputs: o.inputs ?? ['close'],
    params: o.params ?? [],
    formula: o.formula,
    warmup: { formula: o.warmupFormula, kind: o.warmupKind ?? 'fixed' },
    missingData: o.missing ?? (o.inputs?.includes('volume') ? MISSING.volume : MISSING.ohlc),
    repaint: o.repaint ?? NO_REPAINT,
    lookAhead: o.lookAhead ?? false,
    outputs: (o.outputs ?? [id]).map((x) => (typeof x === 'string' ? { name: x, kind: 'line', offset: 0, lookAhead: false } : { kind: 'line', offset: 0, lookAhead: false, ...x })),
    tolerance: o.tolerance ?? 1e-9,
    reference: o.reference === null ? null : REF(o.reference),
    upstream: o.upstream ?? null,
    notes: o.notes ?? null,
  };
}

const P = (n = 14, min = 1, max = 500) => int('period', n, min, max);
const VOL = ['high', 'low', 'close', 'volume'];
const HLC = ['high', 'low', 'close'];

// Each runtime entry: [specObject, run(bars, params, ctx) -> outputs, warmup(params) -> int|null]
const DEFS = [
  // ---------------------------------------------------------------- legacy (indicators.js kernels)
  [spec('SMA', 'Simple Moving Average', 'میانگین متحرک ساده', 'trend', 'overlay', { params: [P(20)], formula: 'SMA[i] = mean(close[i-n+1..i])', warmupFormula: 'period-1', reference: 'ref_sma' }),
    (b, p) => ({ SMA: base.sma(closes(b), p.period) }), (p) => p.period - 1],
  [spec('EMA', 'Exponential Moving Average', 'میانگین متحرک نمایی', 'trend', 'overlay', { params: [P(20)], formula: 'alpha = 2/(n+1); EMA[n-1] = SMA(close, n)[n-1]; EMA[i] = alpha*close[i] + (1-alpha)*EMA[i-1]', warmupFormula: 'period-1', reference: 'ref_ema' }),
    (b, p) => ({ EMA: base.ema(closes(b), p.period) }), (p) => p.period - 1],
  [spec('RSI', 'Relative Strength Index', 'شاخص قدرت نسبی', 'momentum', 'separate', { params: [P(14)], formula: 'Wilder-smoothed (SMA seed) average gain/loss of close changes; RSI = 100 - 100/(1+G/L); L=0 -> 100 (50 if G=0 too)', warmupFormula: 'period', reference: 'ref_rsi' }),
    (b, p) => ({ RSI: base.rsi(b, p.period) }), (p) => p.period],
  [spec('ATR', 'Average True Range', 'میانگین دامنه واقعی', 'volatility', 'separate', { inputs: HLC, params: [P(14)], formula: 'TR[0] = high-low; TR[i] = max(h-l, |h-c[i-1]|, |l-c[i-1]|); ATR = Wilder(TR, n) seeded by SMA', warmupFormula: 'period-1', reference: 'ref_atr' }),
    (b, p) => ({ ATR: base.atr(b, p.period) }), (p) => p.period - 1],
  [spec('ADX', 'Average Directional Index', 'شاخص میانگین جهت‌دار', 'trend', 'separate', { inputs: HLC, params: [P(14, 2)], formula: '+DM/-DM (Wilder); +DI = 100*Wilder(+DM)/Wilder(TR) from bar 1; DX = 100*|+DI - -DI|/(+DI + -DI); ADX = Wilder(DX, n)', warmupFormula: '2*period-1', outputs: ['ADX', 'plusDI', 'minusDI'], reference: 'ref_adx' }),
    (b, p) => { const d = base.directionalMovement(b, p.period); return { ADX: base.adx(b, p.period), plusDI: d.plusDI, minusDI: d.minusDI }; }, (p) => 2 * p.period - 1],
  [spec('CCI', 'Commodity Channel Index', 'شاخص کانال کالا', 'momentum', 'separate', { inputs: HLC, params: [P(20, 2)], formula: 'TP = (h+l+c)/3; CCI = (TP - SMA(TP,n)) / (0.015 * meanAbsDev(TP,n)); MD=0 -> 0', warmupFormula: 'period-1', reference: 'ref_cci' }),
    (b, p) => ({ CCI: base.cci(b, p.period) }), (p) => p.period - 1],
  [spec('WILLIAMS_R', 'Williams %R', 'ویلیامز %R', 'momentum', 'separate', { inputs: HLC, params: [P(14)], formula: '%R = -100*(HH_n - close)/(HH_n - LL_n); flat window -> -50', warmupFormula: 'period-1', reference: 'ref_williams_r' }),
    (b, p) => ({ WILLIAMS_R: base.williamsR(b, p.period) }), (p) => p.period - 1],
  [spec('MACD', 'MACD', 'مکدی', 'momentum', 'separate', { params: [int('fast', 12, 1, 200), int('slow', 26, 2, 400), int('signal', 9, 1, 200)], formula: 'MACD = EMA(close,fast) - EMA(close,slow); signal = EMA(MACD, signal) from first MACD value; histogram = MACD - signal. Constraint fast < slow.', warmupFormula: 'slow-1 (signal: slow+signal-2)', outputs: ['macd', 'signal', { name: 'histogram', kind: 'histogram' }], reference: 'ref_macd' }),
    (b, p) => base.macd(b, p), (p) => p.slow - 1],
  [spec('BOLLINGER', 'Bollinger Bands', 'باندهای بولینگر', 'volatility', 'overlay', { params: [P(20), num('mult', 2, 0.1, 10)], formula: 'middle = SMA(close,n); upper/lower = middle ± mult * populationStdDev(close,n)', warmupFormula: 'period-1', outputs: ['middle', 'upper', 'lower'], reference: 'ref_bollinger' }),
    (b, p) => base.bollinger(b, p), (p) => p.period - 1],
  [spec('STOCHASTIC', 'Stochastic Oscillator', 'نوسان‌گر استوکاستیک', 'momentum', 'separate', { inputs: HLC, params: [P(14), int('smooth', 3, 1, 50)], formula: 'raw = 100*(c - LL_n)/(HH_n - LL_n) (flat -> 50); %K = SMA(raw, smooth); %D = SMA(%K, smooth)', warmupFormula: 'period+smooth-2 (%D: period+2*smooth-3)', outputs: ['k', 'd'], reference: 'ref_stochastic' }),
    (b, p) => base.stochastic(b, p), (p) => p.period + p.smooth - 2],

  // ---------------------------------------------------------------- upstream parity first
  [spec('OBV', 'On-Balance Volume', 'حجم تعادلی (OBV)', 'volume', 'separate', { inputs: ['close', 'volume'], formula: 'OBV[0] = volume[0]; OBV[i] = OBV[i-1] ± volume[i] by sign of close[i]-close[i-1] (unchanged on equal closes)', warmupFormula: '0', reference: 'ref_obv', upstream: 'builtin.obv' }),
    (b) => ({ OBV: k.obv(b) }), () => 0],
  [spec('VWAP', 'Volume Weighted Average Price (anchored)', 'میانگین وزنی حجمی (VWAP)', 'volume', 'overlay', { version: '2.0.0', inputs: VOL, params: [choice('anchor', 'session', ['session', 'week', 'month', 'none']), choice('calendarId', 'IR_TSE', CALENDARS)], formula: 'TP = (h+l+c)/3; VWAP[i] = Σ TP*v / Σ v over bars of the same anchor period as i (session = market trading day from the calendar, e.g. IR_TSE Asia/Tehran Sat–Wed; forex rolls 17:00 New York; week = Sat-start for IR_*, Mon-start otherwise; month = Jalali month for IR_*, Gregorian otherwise; none = cumulative over the input, upstream behaviour). Null while the period has zero cumulative volume.', warmupFormula: '0 (null while period volume is 0)', warmupKind: 'data-dependent', repaint: 'session-reset: closed-bar values never change; the line restarts at each anchor boundary.', reference: 'ref_vwap', upstream: 'builtin.vwap' }),
    (b, p) => ({ VWAP: k.vwap(b, p) }), () => 0],
  [spec('AD', 'Accumulation/Distribution (Chaikin)', 'انباشت/توزیع', 'volume', 'separate', { inputs: VOL, formula: 'MFM = ((c-l)-(h-c))/(h-l), 0 when h=l; AD[i] = Σ_{j<=i} MFM_j * v_j', warmupFormula: '0', reference: 'ref_ad' }),
    (b) => ({ AD: k.accumulationDistribution(b) }), () => 0],
  [spec('ADL', 'Advance-Decline Line (breadth)', 'خط پیشرو-پسرو', 'breadth', 'separate', { inputs: ['advances', 'declines'], missing: MISSING.breadth, formula: 'ADL[i] = ADL[i-1] + advances[i] - declines[i], ADL[-1] = 0', warmupFormula: '0', reference: 'ref_adl', upstream: 'builtin.advance_decline_line', notes: 'Breadth counts are provider data (Owner-gated for real markets); computable when the caller supplies the series.' }),
    (b, p, ctx) => {
      const s = ctx.series ?? {};
      if (!Array.isArray(s.advances) || !Array.isArray(s.declines)) throw Object.assign(new base.IndicatorError('ADL needs series.advances and series.declines (breadth counts); not derivable from OHLCV'), { code: 'INPUT_UNAVAILABLE' });
      return { ADL: k.advanceDeclineLine(s.advances, s.declines) };
    }, () => 0],
  [spec('NEW_HIGH_RATE', 'New High Rate', 'نرخ سقف‌های جدید', 'structure', 'separate', { params: [int('lookback', 20, 2, 250)], formula: 'isHigh[j] = close[j] >= max(close[j-19..j]) (j>=19, ties count); NHR[i] = count(isHigh[i-lookback+1..i]) / lookback', warmupFormula: '19+lookback-1', reference: 'ref_new_high_rate', upstream: 'builtin.new_high_rate', notes: 'Upstream emits 0.0 during warm-up; chart-core emits null (contract). Values after warm-up are identical (parity-tested against the upstream reference).' }),
    (b, p) => ({ NEW_HIGH_RATE: k.newHighRate(b, p.lookback) }), (p) => 19 + p.lookback - 1],

  // ---------------------------------------------------------------- moving averages / trend
  [spec('WMA', 'Weighted Moving Average', 'میانگین متحرک وزنی', 'trend', 'overlay', { params: [P(20)], formula: 'WMA = Σ_{k=0..n-1} (n-k)*close[i-k] / (n(n+1)/2)', warmupFormula: 'period-1', reference: 'ref_wma' }),
    (b, p) => ({ WMA: k.wma(closes(b), p.period) }), (p) => p.period - 1],
  [spec('HMA', 'Hull Moving Average', 'میانگین متحرک هال', 'trend', 'overlay', { params: [P(9, 2)], formula: 'HMA = WMA(2*WMA(close, floor(n/2)) - WMA(close, n), floor(sqrt(n)))', warmupFormula: 'period-1 + floor(sqrt(period))-1', reference: 'ref_hma' }),
    (b, p) => ({ HMA: k.hma(closes(b), p.period) }), (p) => p.period - 1 + Math.floor(Math.sqrt(p.period)) - 1],
  [spec('DEMA', 'Double EMA', 'میانگین نمایی دوگانه', 'trend', 'overlay', { params: [P(20)], formula: 'E1 = EMA(close,n); E2 = EMA(E1,n) from first E1; DEMA = 2*E1 - E2', warmupFormula: '2*(period-1)', reference: 'ref_dema' }),
    (b, p) => ({ DEMA: k.dema(closes(b), p.period) }), (p) => 2 * (p.period - 1)],
  [spec('TEMA', 'Triple EMA', 'میانگین نمایی سه‌گانه', 'trend', 'overlay', { params: [P(20)], formula: 'TEMA = 3*E1 - 3*E2 + E3 (E_k = EMA of E_{k-1})', warmupFormula: '3*(period-1)', reference: 'ref_tema' }),
    (b, p) => ({ TEMA: k.tema(closes(b), p.period) }), (p) => 3 * (p.period - 1)],
  [spec('VWMA', 'Volume Weighted Moving Average', 'میانگین متحرک وزنی حجمی', 'trend', 'overlay', { inputs: ['close', 'volume'], params: [P(20)], formula: 'VWMA = Σ close*v / Σ v over n bars; null when Σ v = 0', warmupFormula: 'period-1', reference: 'ref_vwma' }),
    (b, p) => ({ VWMA: k.vwma(b, p.period) }), (p) => p.period - 1],
  [spec('KAMA', 'Kaufman Adaptive Moving Average', 'میانگین متحرک تطبیقی کافمن', 'trend', 'overlay', { params: [P(10, 2), int('fast', 2, 1, 100), int('slow', 30, 2, 500)], formula: 'ER = |c[i]-c[i-n]| / Σ|c[j]-c[j-1]| (0 if flat); SC = (ER*(2/(fast+1) - 2/(slow+1)) + 2/(slow+1))^2; KAMA[n-1] = close[n-1]; KAMA[i] = KAMA[i-1] + SC*(c - KAMA[i-1])', warmupFormula: 'period-1 (needs at least period+1 bars)', reference: 'ref_kama' }),
    (b, p) => ({ KAMA: k.kama(closes(b), p) }), (p) => p.period - 1],
  [spec('ALMA', 'Arnaud Legoux Moving Average', 'میانگین متحرک آرنو لگو', 'trend', 'overlay', { params: [P(9, 1), num('offset', 0.85, 0, 1), num('sigma', 6, 0.1, 50)], formula: 'm = offset*(n-1); s = n/sigma; w_j = exp(-(j-m)^2/(2s^2)), j=0 oldest..n-1 newest; ALMA = Σ w_j*close / Σ w_j', warmupFormula: 'period-1', reference: 'ref_alma' }),
    (b, p) => ({ ALMA: k.alma(closes(b), p) }), (p) => p.period - 1],
  [spec('ICHIMOKU', 'Ichimoku Kinko Hyo', 'ابر ایچیموکو', 'trend', 'overlay', { inputs: HLC, params: [int('conversion', 9, 1, 200), int('base', 26, 1, 300), int('spanB', 52, 1, 500), int('displacement', 26, 1, 300)], formula: 'tenkan = (HH9+LL9)/2; kijun = (HH26+LL26)/2; senkouA = (tenkan+kijun)/2; senkouB = (HH52+LL52)/2; chikou = close. Values are stored at the bar where they are known; spans are displayed +displacement bars forward, chikou -displacement bars back.', warmupFormula: 'tenkan: conversion-1; kijun/senkouA: max(conversion,base)-1; senkouB: spanB-1', outputs: ['tenkan', 'kijun', { name: 'senkouA', offset: '+displacement' }, { name: 'senkouB', offset: '+displacement' }, { name: 'chikou', offset: '-displacement' }], notes: 'Display offsets are declarative; no stored value uses a future bar. Plotting chikou at i-displacement is a visual convention, not a signal input.', reference: 'ref_ichimoku' }),
    (b, p) => k.ichimoku(b, p), (p) => p.conversion - 1],
  [spec('SUPERTREND', 'SuperTrend', 'سوپرترند', 'trend', 'overlay', { inputs: HLC, params: [P(10), num('multiplier', 3, 0.1, 20)], formula: 'ATR = Wilder ATR(n); bu/bl = hl2 ± m*ATR; fu = bu if bu<fu[-1] or c[-1]>fu[-1] else fu[-1]; fl = bl if bl>fl[-1] or c[-1]<fl[-1] else fl[-1]; first bar: dir = +1 if close>=hl2 else -1; flip up when dir=-1 and c>fu, down when dir=+1 and c<fl; line = fl if up else fu', warmupFormula: 'period-1', outputs: ['supertrend', { name: 'direction', kind: 'state' }], reference: 'ref_supertrend' }),
    (b, p) => k.supertrend(b, p), (p) => p.period - 1],
  [spec('PSAR', 'Parabolic SAR', 'پارابولیک سار', 'trend', 'overlay', { inputs: HLC, params: [num('step', 0.02, 0.001, 1), num('max', 0.2, 0.01, 1)], formula: 'Bar 1: up = c1>=c0; EP = up? max(h0,h1) : min(l0,l1); SAR = up? min(l0,l1) : max(h0,h1); AF = step. Then SAR\' = SAR + AF*(EP-SAR), clamped to the prior two lows (up) / highs (down); reversal when the bar pierces SAR\' (SAR\' := EP, EP := extreme of bar, AF := step); otherwise new extreme -> EP update, AF += step (<= max).', warmupFormula: '1', outputs: [{ name: 'psar', kind: 'marker' }, { name: 'direction', kind: 'state' }], reference: 'ref_psar' }),
    (b, p) => k.psar(b, p), () => 1],
  [spec('AROON', 'Aroon', 'آرون', 'trend', 'separate', { inputs: ['high', 'low'], params: [P(25)], formula: 'over the n+1 bars i-n..i: up = 100*(n - barsSince(highest high))/n, down likewise with lowest low (ties -> most recent bar); oscillator = up - down', warmupFormula: 'period', outputs: ['up', 'down', 'oscillator'], reference: 'ref_aroon' }),
    (b, p) => k.aroon(b, p.period), (p) => p.period],
  [spec('LINREG', 'Linear Regression (value, slope, R²)', 'رگرسیون خطی', 'trend', 'overlay', { params: [P(20, 2)], formula: 'OLS of close on x = 0..n-1 over the window; value = fit at x = n-1; slope per bar; R² = Sxy²/(Sxx*Syy), null when the window is flat', warmupFormula: 'period-1', outputs: ['value', { name: 'slope', pane: 'separate' }, { name: 'r2', pane: 'separate' }], reference: 'ref_linreg' }),
    (b, p) => k.linreg(closes(b), p.period), (p) => p.period - 1],
  [spec('ENVELOPE', 'Moving Average Envelope', 'پوش میانگین متحرک', 'trend', 'overlay', { params: [P(20), num('percent', 2.5, 0.01, 50)], formula: 'middle = SMA(close,n); upper/lower = middle*(1 ± percent/100)', warmupFormula: 'period-1', outputs: ['middle', 'upper', 'lower'], reference: 'ref_envelope' }),
    (b, p) => k.envelope(closes(b), p), (p) => p.period - 1],
  [spec('DONCHIAN', 'Donchian Channel', 'کانال دانچیان', 'volatility', 'overlay', { inputs: ['high', 'low'], params: [P(20)], formula: 'upper = HH_n; lower = LL_n; middle = (upper+lower)/2', warmupFormula: 'period-1', outputs: ['upper', 'lower', 'middle'], reference: 'ref_donchian' }),
    (b, p) => k.donchian(b, p.period), (p) => p.period - 1],
  [spec('KELTNER', 'Keltner Channel', 'کانال کلتنر', 'volatility', 'overlay', { inputs: HLC, params: [P(20), int('atrPeriod', 10, 1, 500), num('multiplier', 2, 0.1, 20)], formula: 'middle = EMA(close,n); upper/lower = middle ± m*ATR(atrPeriod) (Wilder)', warmupFormula: 'max(period, atrPeriod)-1', outputs: ['middle', 'upper', 'lower'], reference: 'ref_keltner' }),
    (b, p) => k.keltner(b, p), (p) => Math.max(p.period, p.atrPeriod) - 1],
  [spec('VORTEX', 'Vortex Indicator', 'شاخص گرداب', 'trend', 'separate', { inputs: HLC, params: [P(14)], formula: 'VI+ = Σ|h - l[-1]| / Σ TR; VI- = Σ|l - h[-1]| / Σ TR over n bars ending at i', warmupFormula: 'period', outputs: ['plus', 'minus'], reference: 'ref_vortex' }),
    (b, p) => k.vortex(b, p.period), (p) => p.period],
  [spec('CHOP', 'Choppiness Index', 'شاخص تلاطم', 'volatility', 'separate', { inputs: HLC, params: [P(14, 2)], formula: 'CHOP = 100*log10(Σ TR_n / (HH_n - LL_n)) / log10(n); TR[0] = h-l; null when HH=LL', warmupFormula: 'period-1', reference: 'ref_chop' }),
    (b, p) => ({ CHOP: k.choppiness(b, p.period) }), (p) => p.period - 1],
  [spec('MASS_INDEX', 'Mass Index', 'شاخص جرم', 'volatility', 'separate', { inputs: ['high', 'low'], params: [int('emaPeriod', 9, 1, 100), int('sumPeriod', 25, 1, 200)], formula: 'R = EMA(h-l, e) / EMA(EMA(h-l, e), e); MI = Σ_{sumPeriod} R', warmupFormula: '2*(emaPeriod-1) + sumPeriod-1', reference: 'ref_mass_index' }),
    (b, p) => ({ MASS_INDEX: k.massIndex(b, p) }), (p) => 2 * (p.emaPeriod - 1) + p.sumPeriod - 1],

  // ---------------------------------------------------------------- momentum
  [spec('ROC', 'Rate of Change', 'نرخ تغییر', 'momentum', 'separate', { params: [P(12)], formula: 'ROC = 100*(c[i] - c[i-n]) / c[i-n]', warmupFormula: 'period', reference: 'ref_roc' }),
    (b, p) => ({ ROC: k.roc(closes(b), p.period) }), (p) => p.period],
  [spec('MOMENTUM', 'Momentum', 'مومنتوم', 'momentum', 'separate', { params: [P(10)], formula: 'MOM = c[i] - c[i-n]', warmupFormula: 'period', reference: 'ref_momentum' }),
    (b, p) => ({ MOMENTUM: k.momentum(closes(b), p.period) }), (p) => p.period],
  [spec('STOCH_RSI', 'Stochastic RSI', 'استوکاستیک RSI', 'momentum', 'separate', { params: [int('rsiPeriod', 14, 1, 200), int('stochPeriod', 14, 1, 200), int('k', 3, 1, 50), int('d', 3, 1, 50)], formula: 'raw = 100*(RSI - min(RSI,s))/(max - min) (flat -> 50); %K = SMA(raw, k); %D = SMA(%K, d)', warmupFormula: 'rsiPeriod+stochPeriod-1 + k-1 (%D: +d-1)', outputs: ['k', 'd'], reference: 'ref_stoch_rsi' }),
    (b, p) => k.stochRsi(b, p), (p) => p.rsiPeriod + p.stochPeriod - 1 + p.k - 1],
  [spec('TRIX', 'TRIX', 'تریکس', 'momentum', 'separate', { params: [P(15)], formula: 'E3 = EMA(EMA(EMA(close,n),n),n); TRIX = 100*(E3[i]-E3[i-1])/E3[i-1]', warmupFormula: '3*(period-1)+1', reference: 'ref_trix' }),
    (b, p) => ({ TRIX: k.trix(closes(b), p.period) }), (p) => 3 * (p.period - 1) + 1],
  [spec('TSI', 'True Strength Index', 'شاخص قدرت واقعی', 'momentum', 'separate', { params: [int('long', 25, 1, 200), int('short', 13, 1, 200), int('signal', 13, 1, 200)], formula: 'pc = c - c[-1] (from bar 1); TSI = 100*EMA(EMA(pc,long),short) / EMA(EMA(|pc|,long),short) (0 if denominator 0); signal = EMA(TSI, signal)', warmupFormula: 'long+short-1 (signal: +signal-1)', outputs: ['tsi', 'signal'], reference: 'ref_tsi' }),
    (b, p) => k.tsi(closes(b), p), (p) => p.long + p.short - 1],
  [spec('ULTIMATE', 'Ultimate Oscillator', 'نوسان‌گر نهایی', 'momentum', 'separate', { inputs: HLC, params: [int('short', 7, 1, 100), int('medium', 14, 1, 200), int('long', 28, 1, 400)], formula: 'BP = c - min(l, c[-1]); TR = max(h, c[-1]) - min(l, c[-1]) (from bar 1); A_p = ΣBP/ΣTR over p (0 if ΣTR=0); UO = 100*(4A_s + 2A_m + A_l)/7', warmupFormula: 'max(short,medium,long)', reference: 'ref_ultimate' }),
    (b, p) => ({ ULTIMATE: k.ultimateOscillator(b, p) }), (p) => Math.max(p.short, p.medium, p.long)],
  [spec('AO', 'Awesome Oscillator', 'نوسان‌گر شگفت‌انگیز', 'momentum', 'separate', { inputs: ['high', 'low'], params: [int('fast', 5, 1, 100), int('slow', 34, 2, 400)], formula: 'AO = SMA(hl2, fast) - SMA(hl2, slow)', warmupFormula: 'max(fast,slow)-1', outputs: [{ name: 'AO', kind: 'histogram' }], reference: 'ref_ao' }),
    (b, p) => ({ AO: k.awesomeOscillator(b, p) }), (p) => Math.max(p.fast, p.slow) - 1],
  [spec('AC', 'Accelerator Oscillator', 'نوسان‌گر شتاب', 'momentum', 'separate', { inputs: ['high', 'low'], params: [int('fast', 5, 1, 100), int('slow', 34, 2, 400), int('signal', 5, 1, 100)], formula: 'AC = AO - SMA(AO, signal)', warmupFormula: 'max(fast,slow)-1 + signal-1', outputs: [{ name: 'AC', kind: 'histogram' }], reference: 'ref_ac' }),
    (b, p) => ({ AC: k.acceleratorOscillator(b, p) }), (p) => Math.max(p.fast, p.slow) - 1 + p.signal - 1],
  [spec('CMO', 'Chande Momentum Oscillator', 'نوسان‌گر مومنتوم چاند', 'momentum', 'separate', { params: [P(9)], formula: 'CMO = 100*(Σup - Σdown)/(Σup + Σdown) over the last n close changes; 0 if both 0', warmupFormula: 'period', reference: 'ref_cmo' }),
    (b, p) => ({ CMO: k.cmo(closes(b), p.period) }), (p) => p.period],
  [spec('DPO', 'Detrended Price Oscillator (causal)', 'نوسان‌گر قیمت بدون روند', 'momentum', 'separate', { params: [P(20, 2)], formula: 'DPO[i] = close[i] - SMA(close,n)[i - (floor(n/2)+1)] — the non-centred form; the centred textbook form uses future bars and is not offered', warmupFormula: 'period-1 + floor(period/2)+1', reference: 'ref_dpo' }),
    (b, p) => ({ DPO: k.dpo(closes(b), p.period) }), (p) => p.period - 1 + Math.floor(p.period / 2) + 1],
  [spec('COPPOCK', 'Coppock Curve', 'منحنی کوپاک', 'momentum', 'separate', { params: [int('wmaPeriod', 10, 1, 100), int('longRoc', 14, 1, 200), int('shortRoc', 11, 1, 200)], formula: 'Coppock = WMA(ROC(close,longRoc) + ROC(close,shortRoc), wmaPeriod)', warmupFormula: 'max(longRoc,shortRoc) + wmaPeriod-1', reference: 'ref_coppock' }),
    (b, p) => ({ COPPOCK: k.coppock(closes(b), p) }), (p) => Math.max(p.longRoc, p.shortRoc) + p.wmaPeriod - 1],
  [spec('KST', 'Know Sure Thing', 'شاخص KST', 'momentum', 'separate', { params: [int('r1', 10, 1, 100), int('r2', 15, 1, 100), int('r3', 20, 1, 100), int('r4', 30, 1, 200), int('s1', 10, 1, 100), int('s2', 10, 1, 100), int('s3', 10, 1, 100), int('s4', 15, 1, 100), int('signal', 9, 1, 100)], formula: 'KST = Σ_{k=1..4} k * SMA(ROC(close, r_k), s_k); signal = SMA(KST, signal)', warmupFormula: 'max(r_k + s_k - 1) (signal: +signal-1)', outputs: ['kst', 'signal'], reference: 'ref_kst' }),
    (b, p) => k.kst(closes(b), p), (p) => Math.max(p.r1 + p.s1, p.r2 + p.s2, p.r3 + p.s3, p.r4 + p.s4) - 1],
  [spec('PPO', 'Percentage Price Oscillator', 'نوسان‌گر درصد قیمت', 'momentum', 'separate', { params: [int('fast', 12, 1, 200), int('slow', 26, 2, 400), int('signal', 9, 1, 200)], formula: 'PPO = 100*(EMA(fast) - EMA(slow))/EMA(slow); signal = EMA(PPO, signal); histogram = PPO - signal. Constraint fast < slow.', warmupFormula: 'max(fast,slow)-1 (signal: +signal-1)', outputs: ['ppo', 'signal', { name: 'histogram', kind: 'histogram' }], reference: 'ref_ppo' }),
    (b, p) => k.ppo(closes(b), p), (p) => Math.max(p.fast, p.slow) - 1],
  [spec('ELDER_RAY', 'Elder Ray (Bull/Bear Power)', 'قدرت خرس و گاو الدر', 'momentum', 'separate', { inputs: HLC, params: [P(13)], formula: 'bull = high - EMA(close,n); bear = low - EMA(close,n)', warmupFormula: 'period-1', outputs: [{ name: 'bull', kind: 'histogram' }, { name: 'bear', kind: 'histogram' }], reference: 'ref_elder_ray' }),
    (b, p) => k.elderRay(b, p.period), (p) => p.period - 1],

  // ---------------------------------------------------------------- volatility
  [spec('PCT_B', 'Bollinger %B', 'درصد B بولینگر', 'volatility', 'separate', { params: [P(20), num('mult', 2, 0.1, 10)], formula: '%B = (close - lower)/(upper - lower) using Bollinger(n, mult); zero-width band -> 0.5', warmupFormula: 'period-1', reference: 'ref_pct_b' }),
    (b, p) => ({ PCT_B: k.percentB(closes(b), p) }), (p) => p.period - 1],
  [spec('BBW', 'Bollinger Bandwidth', 'پهنای باند بولینگر', 'volatility', 'separate', { params: [P(20), num('mult', 2, 0.1, 10)], formula: 'BBW = (upper - lower)/middle (a ratio, not %); null when middle = 0', warmupFormula: 'period-1', reference: 'ref_bbw' }),
    (b, p) => ({ BBW: k.bandwidth(closes(b), p) }), (p) => p.period - 1],
  [spec('NATR', 'Normalized ATR', 'ATR نرمال‌شده', 'volatility', 'separate', { inputs: HLC, params: [P(14)], formula: 'NATR = 100*ATR(n)/close', warmupFormula: 'period-1', reference: 'ref_natr' }),
    (b, p) => ({ NATR: k.natr(b, p.period) }), (p) => p.period - 1],
  [spec('STDDEV', 'Standard Deviation', 'انحراف معیار', 'volatility', 'separate', { params: [P(20)], formula: 'population standard deviation of close over n bars', warmupFormula: 'period-1', reference: 'ref_stddev' }),
    (b, p) => ({ STDDEV: base.stdev(closes(b), p.period) }), (p) => p.period - 1],
  [spec('HV', 'Historical Volatility (annualized)', 'نوسان تاریخی', 'volatility', 'separate', { params: [P(20, 2), int('annualization', 252, 1, 400)], formula: 'r = ln(c[i]/c[i-1]); HV = 100 * sampleStd(r over n returns) * sqrt(annualization). TSE has ~240 sessions/year; set annualization accordingly (default 252 is the common convention).', warmupFormula: 'period', reference: 'ref_hv' }),
    (b, p) => ({ HV: k.historicalVolatility(closes(b), p) }), (p) => p.period],

  // ---------------------------------------------------------------- volume
  [spec('CMF', 'Chaikin Money Flow', 'جریان پول چایکین', 'volume', 'separate', { inputs: VOL, params: [P(20)], formula: 'CMF = Σ MFM*v / Σ v over n bars; null if Σ v = 0', warmupFormula: 'period-1', reference: 'ref_cmf' }),
    (b, p) => ({ CMF: k.cmf(b, p.period) }), (p) => p.period - 1],
  [spec('MFI', 'Money Flow Index', 'شاخص جریان پول', 'volume', 'separate', { inputs: VOL, params: [P(14)], formula: 'TP = (h+l+c)/3; flow = TP*v, positive if TP > TP[-1], negative if <; MFI = 100 - 100/(1 + Σpos/Σneg) over n flows; Σneg = 0 -> 100 (50 if Σpos = 0 too)', warmupFormula: 'period', reference: 'ref_mfi' }),
    (b, p) => ({ MFI: k.mfi(b, p.period) }), (p) => p.period],
  [spec('FORCE', 'Force Index', 'شاخص نیرو', 'volume', 'separate', { inputs: ['close', 'volume'], params: [P(13)], formula: 'raw = (c - c[-1]) * v (from bar 1); FI = EMA(raw, n)', warmupFormula: 'period', reference: 'ref_force' }),
    (b, p) => ({ FORCE: k.forceIndex(b, p.period) }), (p) => p.period],
  [spec('EOM', 'Ease of Movement', 'سهولت حرکت', 'volume', 'separate', { inputs: VOL, params: [P(14), num('divisor', 10000, 1, 1e12)], formula: 'emv = (hl2 - hl2[-1]) * (h-l) * divisor / v (0 if h=l or v=0), from bar 1; EOM = SMA(emv, n)', warmupFormula: 'period', reference: 'ref_eom' }),
    (b, p) => ({ EOM: k.easeOfMovement(b, p) }), (p) => p.period],
  [spec('PVT', 'Price Volume Trend', 'روند حجم-قیمت', 'volume', 'separate', { inputs: ['close', 'volume'], formula: 'PVT[0] = 0; PVT[i] = PVT[i-1] + v*(c - c[-1])/c[-1]', warmupFormula: '0', reference: 'ref_pvt' }),
    (b) => ({ PVT: k.pvt(b) }), () => 0],
  [spec('NVI', 'Negative Volume Index', 'شاخص حجم منفی', 'volume', 'separate', { inputs: ['close', 'volume'], params: [num('start', 1000, 1, 1e9)], formula: 'NVI[0] = start; NVI[i] = NVI[i-1]*(1 + (c-c[-1])/c[-1]) if v < v[-1], else NVI[i-1]', warmupFormula: '0', reference: 'ref_nvi' }),
    (b, p) => ({ NVI: k.nvi(b, p.start) }), () => 0],
  [spec('PVI', 'Positive Volume Index', 'شاخص حجم مثبت', 'volume', 'separate', { inputs: ['close', 'volume'], params: [num('start', 1000, 1, 1e9)], formula: 'PVI[0] = start; PVI[i] = PVI[i-1]*(1 + (c-c[-1])/c[-1]) if v > v[-1], else PVI[i-1]', warmupFormula: '0', reference: 'ref_pvi' }),
    (b, p) => ({ PVI: k.pvi(b, p.start) }), () => 0],
  [spec('CHAIKIN_OSC', 'Chaikin Oscillator', 'نوسان‌گر چایکین', 'volume', 'separate', { inputs: VOL, params: [int('fast', 3, 1, 100), int('slow', 10, 2, 200)], formula: 'CO = EMA(AD, fast) - EMA(AD, slow)', warmupFormula: 'max(fast,slow)-1', reference: 'ref_chaikin_osc' }),
    (b, p) => ({ CHAIKIN_OSC: k.chaikinOscillator(b, p) }), (p) => Math.max(p.fast, p.slow) - 1],
  [spec('VOLUME_PROFILE', 'Volume Profile (fixed / visible range)', 'پروفایل حجم', 'volume', 'profile', { inputs: VOL, params: [int('rows', 24, 2, 500), num('valueAreaPct', 70, 1, 100), choice('range', 'fixed', ['fixed', 'visible']), int('from', 0, 0, 10000000), int('to', -1, -1, 10000000)], formula: 'Over bars[from..to] (to=-1 -> last): rows equal-width over [min low, max high]; each bar\'s volume spread uniformly over [low, high] by overlap (h=l -> whole volume to the row containing close); POC = max-volume row (lowest on tie), price = row midpoint; value area grows from POC adding the larger neighbour row (above on tie) until >= valueAreaPct of total; VAH = top edge, VAL = bottom edge.', warmupFormula: 'n/a (window aggregate)', warmupKind: 'aggregate', repaint: 'window: a fixed range is final once its last bar closes; a visible range is recomputed whenever the viewport changes (viewport-dependent, not a signal).', outputs: [{ name: 'profile', kind: 'profile' }], reference: 'ref_volume_profile', notes: 'range=visible means the caller passes the visible window as from/to; the computation is identical, only the provenance differs.' }),
    (b, p) => ({ profile: k.volumeProfile(b, { ...p, to: p.to === -1 ? b.length - 1 : p.to }) }), () => null],

  // ---------------------------------------------------------------- market structure
  [spec('PIVOTS', 'Pivot Points (classic / fibonacci / camarilla / woodie)', 'نقاط پیوت', 'structure', 'overlay', { inputs: HLC, params: [choice('method', 'classic', ['classic', 'fibonacci', 'camarilla', 'woodie']), choice('anchor', 'session', ['session', 'week', 'month']), choice('calendarId', 'IR_TSE', CALENDARS)], formula: 'From the previous completed anchor period present in the input (H, L, C): classic P=(H+L+C)/3, R1=2P-L, S1=2P-H, R2=P+(H-L), S2=P-(H-L), R3=H+2(P-L), S3=L-2(H-P); fibonacci P=(H+L+C)/3, R/S k = P ± {0.382,0.618,1}(H-L); camarilla R/S k = C ± (H-L)*1.1/{12,6,4,2} (R4/S4), P=(H+L+C)/3; woodie P=(H+L+2C)/4 then classic R/S. R4/S4 null except camarilla.', warmupFormula: 'first bar of the second anchor period', warmupKind: 'data-dependent', outputs: ['P', 'R1', 'R2', 'R3', 'R4', 'S1', 'S2', 'S3', 'S4'], reference: 'ref_pivots' }),
    (b, p) => k.pivots(b, p), () => null],
  [spec('ZIGZAG', 'ZigZag', 'زیگزاگ', 'structure', 'overlay', { inputs: ['high', 'low'], params: [num('deviation', 5, 0.01, 100)], formula: 'Percentage-reversal state machine on highs/lows. Undecided: track running max-high / min-low; when the later extreme exceeds the earlier by deviation% the earlier becomes the first pivot. Up-leg: a new high extends the candidate; otherwise a low <= candidate*(1-d) confirms the high pivot. Down-leg symmetric. A bar that both extends and reverses is read as an extension.', warmupFormula: 'data-dependent', warmupKind: 'data-dependent', repaint: 'REPAINTS: the last (unconfirmed) leg of `zigzag` moves as bars arrive. `confirmed` never repaints.', lookAhead: true, outputs: [{ name: 'zigzag', kind: 'marker', lookAhead: true }, { name: 'confirmed', kind: 'marker', lookAhead: false }], notes: '`zigzag` places each pivot at the pivot bar, which is only known later (display look-ahead). Never feed `zigzag` into signals; use `confirmed` (value stored at the confirmation bar).', reference: 'ref_zigzag' }),
    (b, p) => { const z = k.zigzag(b, p); return { zigzag: z.zigzag, confirmed: z.confirmed }; }, () => null],
  [spec('FRACTALS', 'Williams Fractals', 'فرکتال‌های ویلیامز', 'structure', 'overlay', { inputs: ['high', 'low'], params: [int('n', 2, 1, 20)], formula: 'bar j is an up fractal if high[j] > high of the n bars on each side (strict); down likewise with lows. Stored at the confirmation bar i = j+n; displayed -n bars back.', warmupFormula: '2n (sparse markers)', warmupKind: 'sparse', outputs: [{ name: 'up', kind: 'marker', offset: '-n' }, { name: 'down', kind: 'marker', offset: '-n' }], reference: 'ref_fractals' }),
    (b, p) => k.fractals(b, p.n), () => null],
  [spec('SUPPLY_DEMAND_HAGHIGHI', 'Individual vs institutional flow (حقیقی/حقوقی)', 'قدرت خریدار و فروشنده حقیقی/حقوقی', 'volume', 'separate', { status: 'owner-gated', inputs: ['individualBuyVolume', 'individualSellVolume', 'institutionalBuyVolume', 'institutionalSellVolume', 'individualBuyCount', 'individualSellCount'], formula: 'Planned: buyerPower = (indBuyVol/indBuyCount) / (indSellVol/indSellCount); netIndividualFlow = indBuyVol - indSellVol; institutional mirror. Placeholder only.', warmupFormula: 'n/a', warmupKind: 'n/a', missing: 'Always refuses INPUT_UNAVAILABLE: needs real TSETMC client-type data from an admitted provider (LIVE_MARKET_DATA_ENABLED=0; no provider admitted). Synthetic values would be fabrication.', outputs: ['buyerPower', 'netIndividualFlow', 'netInstitutionalFlow'], reference: null, notes: 'Owner-gated: requires an owner-approved data provider and the live-data gate. Not counted as implemented.' }),
    () => { throw Object.assign(new base.IndicatorError('حقیقی/حقوقی flow needs real client-type data from an admitted provider; none is admitted (Owner-gated)'), { code: 'INPUT_UNAVAILABLE' }); }, () => null],
];

export const INDICATOR_SPECS = Object.freeze(DEFS.map(([s, , w]) => Object.freeze({
  ...s,
  warmup: { ...s.warmup, barsAtDefaults: w(defaultsOf(s)) },
})));
const RUNTIME = new Map(DEFS.map(([s, run, w]) => [s.id, { spec: s, run, warmup: w }]));

function defaultsOf(s) {
  return Object.fromEntries(s.params.map((p) => [p.name, p.default]));
}

function err(code, message, detail) {
  return Object.assign(new base.IndicatorError(message), { code, ...(detail ? { extra: detail } : {}) });
}

export function getIndicatorSpec(id) {
  const r = RUNTIME.get(id);
  if (!r) throw err('UNKNOWN_INDICATOR', `unknown indicator "${id}"`);
  return INDICATOR_SPECS.find((s) => s.id === id);
}

/** Validate and default parameters against the spec. */
export function resolveIndicatorParams(id, params = {}) {
  const s = getIndicatorSpec(id);
  if (params === null || typeof params !== 'object' || Array.isArray(params)) throw err('INVALID_INPUT', 'params must be an object');
  const known = new Set(s.params.map((p) => p.name));
  const unknown = Object.keys(params).filter((key) => !known.has(key));
  if (unknown.length) throw err('INVALID_INPUT', `unknown parameter(s) for ${id}: ${unknown.join(', ')}`, { allowed: [...known] });
  const out = {};
  for (const p of s.params) {
    const v = params[p.name] ?? p.default;
    if (p.type === 'enum') {
      if (!p.values.includes(v)) throw err('PARAM_OUT_OF_BOUNDS', `${id}.${p.name} must be one of ${p.values.join('|')}`, { param: p.name, values: p.values });
    } else {
      if (typeof v !== 'number' || !Number.isFinite(v)) throw err('INVALID_INPUT', `${id}.${p.name} must be a finite number`);
      if (p.type === 'int' && !Number.isInteger(v)) throw err('INVALID_INPUT', `${id}.${p.name} must be an integer`);
      if (v < p.min || v > p.max) throw err('PARAM_OUT_OF_BOUNDS', `${id}.${p.name}=${v} outside [${p.min}, ${p.max}]`, { param: p.name, min: p.min, max: p.max });
    }
    out[p.name] = v;
  }
  if ((id === 'MACD' || id === 'PPO' || id === 'AO' || id === 'AC' || id === 'CHAIKIN_OSC') && out.fast >= out.slow) {
    throw err('PARAM_OUT_OF_BOUNDS', `${id}: fast must be shorter than slow`, { param: 'fast' });
  }
  return out;
}

function validateBars(s, bars) {
  if (!Array.isArray(bars)) throw err('INVALID_INPUT', 'bars must be an array');
  const needsBars = s.inputs.some((x) => ['open', 'high', 'low', 'close', 'volume'].includes(x));
  if (!needsBars) return;
  const needVolume = s.inputs.includes('volume');
  let prev = -Infinity;
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    if (!b || typeof b !== 'object') throw err('INVALID_INPUT', `bar ${i} is not an object`);
    for (const f of ['open', 'high', 'low', 'close']) {
      if (typeof b[f] !== 'number' || !Number.isFinite(b[f])) throw err('INVALID_INPUT', `bar ${i}: ${f} is missing or non-finite`, { index: i, field: f });
    }
    if (b.high < b.low) throw err('INVALID_INPUT', `bar ${i}: high < low`, { index: i });
    if (typeof b.time !== 'number' || !(b.time > prev)) throw err('INVALID_INPUT', `bar ${i}: time must be strictly increasing`, { index: i });
    prev = b.time;
    if (needVolume && !(typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume >= 0)) {
      throw err('INPUT_UNAVAILABLE', `${s.id} needs volume; bar ${i} has none`, { index: i, field: 'volume' });
    }
  }
}

/**
 * Compute an indicator by spec id. Returns
 * {id, version, specVersion, params, warmup, outputs: {name: series|object}, declaration}.
 */
export function computeIndicator(id, bars, params = {}, ctx = {}) {
  const r = RUNTIME.get(id);
  if (!r) throw err('UNKNOWN_INDICATOR', `unknown indicator "${id}"`);
  const s = getIndicatorSpec(id);
  const p = resolveIndicatorParams(id, params);
  validateBars(s, bars);
  const outputs = r.run(bars, p, ctx);
  return {
    id,
    version: s.version,
    specVersion: INDICATOR_SPEC_VERSION,
    params: p,
    warmup: r.warmup(p),
    count: Array.isArray(bars) ? bars.length : 0,
    outputs,
    declaration: { repaint: s.repaint, lookAhead: s.lookAhead, outputs: s.outputs, pane: s.pane, status: s.status },
  };
}

export function indicatorWarmup(id, params = {}) {
  return RUNTIME.get(id).warmup(resolveIndicatorParams(id, params));
}
