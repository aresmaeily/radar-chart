# Indicators — declarative catalog (D5)

Generated from `packages/chart-core/src/indicators/specs.js` (spec version `IS-2.0.0`) by `node scripts/gen_indicators_doc.mjs`. Do not edit by hand.

- Specs: **65** — implemented **64**, owner-gated **1** (`SUPPLY_DEMAND_HAGHIGHI`, needs real حقیقی/حقوقی client-type data).
- Status vocabulary: every implemented indicator is **Implemented + Tested** against an independent Python reference (`tests/reference/indicator_refs.py`, naive loops written from the formula, not from the JS) on 4 fixtures × ≥2 parameter sets (`tests/reference/test_indicators_reference.py`). This is *independent numerical validation*, not a claim of parity with any vendor (TradingView/Faraz) — vendor conventions differ (seeds, smoothing) and are not tested.
- Contracts (all specs): output length = input length; warm-up = `null`; inputs never mutated; value at i depends on bars[0..i] (truncation-tested in `packages/chart-core/test/indicator-specs.test.js`) except outputs explicitly flagged ⚠look-ahead (only `ZIGZAG.zigzag`, a display series; use `ZIGZAG.confirmed` for signals).
- Missing data: non-finite OHLC or non-increasing time → `INVALID_INPUT`; a volume input with missing volume → `INPUT_UNAVAILABLE`. No interpolation or forward fill anywhere.
- Upstream parity (ported with attribution from shekar-saham `indicator_catalog.py` / `indicator_reference.py` / `indicators.py`): OBV, VWAP(`anchor=none`), ADL, NEW_HIGH_RATE — parity-tested against the upstream code. Deviation: warm-up is `null` (upstream 0.0). VWAP adds session/week/month anchoring on the market calendars (IR_TSE Sat–Wed Asia/Tehran; forex day rolls 17:00 New York).
- API: `GET /v1/indicators[?category=]`, `GET /v1/indicators/{id}`, `POST /v1/indicators/{id}` with `{bars | source:{instrument,timeframe,from,to,seed}, params, series?, input_trust}`.

| id | name (fa) | category | pane | params (default [min..max]) | warm-up | outputs | repaint | reference |
|---|---|---|---|---|---|---|---|---|
| `SMA` | Simple Moving Average (میانگین متحرک ساده) | trend | overlay | period:int=20 [1..500] | period-1 (=19) | SMA | none | `ref_sma` |
| `EMA` | Exponential Moving Average (میانگین متحرک نمایی) | trend | overlay | period:int=20 [1..500] | period-1 (=19) | EMA | none | `ref_ema` |
| `RSI` | Relative Strength Index (شاخص قدرت نسبی) | momentum | separate | period:int=14 [1..500] | period (=14) | RSI | none | `ref_rsi` |
| `ATR` | Average True Range (میانگین دامنه واقعی) | volatility | separate | period:int=14 [1..500] | period-1 (=13) | ATR | none | `ref_atr` |
| `ADX` | Average Directional Index (شاخص میانگین جهت‌دار) | trend | separate | period:int=14 [2..500] | 2*period-1 (=27) | ADX, plusDI, minusDI | none | `ref_adx` |
| `CCI` | Commodity Channel Index (شاخص کانال کالا) | momentum | separate | period:int=20 [2..500] | period-1 (=19) | CCI | none | `ref_cci` |
| `WILLIAMS_R` | Williams %R (ویلیامز %R) | momentum | separate | period:int=14 [1..500] | period-1 (=13) | WILLIAMS_R | none | `ref_williams_r` |
| `MACD` | MACD (مکدی) | momentum | separate | fast:int=12 [1..200]; slow:int=26 [2..400]; signal:int=9 [1..200] | slow-1 (signal: slow+signal-2) (=25) | macd, signal, histogram | none | `ref_macd` |
| `BOLLINGER` | Bollinger Bands (باندهای بولینگر) | volatility | overlay | period:int=20 [1..500]; mult:float=2 [0.1..10] | period-1 (=19) | middle, upper, lower | none | `ref_bollinger` |
| `STOCHASTIC` | Stochastic Oscillator (نوسان‌گر استوکاستیک) | momentum | separate | period:int=14 [1..500]; smooth:int=3 [1..50] | period+smooth-2 (%D: period+2*smooth-3) (=15) | k, d | none | `ref_stochastic` |
| `OBV` | On-Balance Volume (حجم تعادلی (OBV)) | volume | separate | — | 0 (=0) | OBV | none | `ref_obv` |
| `VWAP` | Volume Weighted Average Price (anchored) (میانگین وزنی حجمی (VWAP)) | volume | overlay | anchor∈{session,week,month,none}=session; calendarId∈{IR_TSE,IR_IFB,FOREX_24X5,US_INDEX_NYSE}=IR_TSE | 0 (null while period volume is 0) (=0) | VWAP | session-reset | `ref_vwap` |
| `AD` | Accumulation/Distribution (Chaikin) (انباشت/توزیع) | volume | separate | — | 0 (=0) | AD | none | `ref_ad` |
| `ADL` | Advance-Decline Line (breadth) (خط پیشرو-پسرو) | breadth | separate | — | 0 (=0) | ADL | none | `ref_adl` |
| `NEW_HIGH_RATE` | New High Rate (نرخ سقف‌های جدید) | structure | separate | lookback:int=20 [2..250] | 19+lookback-1 (=38) | NEW_HIGH_RATE | none | `ref_new_high_rate` |
| `WMA` | Weighted Moving Average (میانگین متحرک وزنی) | trend | overlay | period:int=20 [1..500] | period-1 (=19) | WMA | none | `ref_wma` |
| `HMA` | Hull Moving Average (میانگین متحرک هال) | trend | overlay | period:int=9 [2..500] | period-1 + floor(sqrt(period))-1 (=10) | HMA | none | `ref_hma` |
| `DEMA` | Double EMA (میانگین نمایی دوگانه) | trend | overlay | period:int=20 [1..500] | 2*(period-1) (=38) | DEMA | none | `ref_dema` |
| `TEMA` | Triple EMA (میانگین نمایی سه‌گانه) | trend | overlay | period:int=20 [1..500] | 3*(period-1) (=57) | TEMA | none | `ref_tema` |
| `VWMA` | Volume Weighted Moving Average (میانگین متحرک وزنی حجمی) | trend | overlay | period:int=20 [1..500] | period-1 (=19) | VWMA | none | `ref_vwma` |
| `KAMA` | Kaufman Adaptive Moving Average (میانگین متحرک تطبیقی کافمن) | trend | overlay | period:int=10 [2..500]; fast:int=2 [1..100]; slow:int=30 [2..500] | period-1 (needs at least period+1 bars) (=9) | KAMA | none | `ref_kama` |
| `ALMA` | Arnaud Legoux Moving Average (میانگین متحرک آرنو لگو) | trend | overlay | period:int=9 [1..500]; offset:float=0.85 [0..1]; sigma:float=6 [0.1..50] | period-1 (=8) | ALMA | none | `ref_alma` |
| `ICHIMOKU` | Ichimoku Kinko Hyo (ابر ایچیموکو) | trend | overlay | conversion:int=9 [1..200]; base:int=26 [1..300]; spanB:int=52 [1..500]; displacement:int=26 [1..300] | tenkan: conversion-1; kijun/senkouA: max(conversion,base)-1; senkouB: spanB-1 (=8) | tenkan, kijun, senkouA (display +displacement), senkouB (display +displacement), chikou (display -displacement) | none | `ref_ichimoku` |
| `SUPERTREND` | SuperTrend (سوپرترند) | trend | overlay | period:int=10 [1..500]; multiplier:float=3 [0.1..20] | period-1 (=9) | supertrend, direction | none | `ref_supertrend` |
| `PSAR` | Parabolic SAR (پارابولیک سار) | trend | overlay | step:float=0.02 [0.001..1]; max:float=0.2 [0.01..1] | 1 (=1) | psar, direction | none | `ref_psar` |
| `AROON` | Aroon (آرون) | trend | separate | period:int=25 [1..500] | period (=25) | up, down, oscillator | none | `ref_aroon` |
| `LINREG` | Linear Regression (value, slope, R²) (رگرسیون خطی) | trend | overlay | period:int=20 [2..500] | period-1 (=19) | value, slope, r2 | none | `ref_linreg` |
| `ENVELOPE` | Moving Average Envelope (پوش میانگین متحرک) | trend | overlay | period:int=20 [1..500]; percent:float=2.5 [0.01..50] | period-1 (=19) | middle, upper, lower | none | `ref_envelope` |
| `DONCHIAN` | Donchian Channel (کانال دانچیان) | volatility | overlay | period:int=20 [1..500] | period-1 (=19) | upper, lower, middle | none | `ref_donchian` |
| `KELTNER` | Keltner Channel (کانال کلتنر) | volatility | overlay | period:int=20 [1..500]; atrPeriod:int=10 [1..500]; multiplier:float=2 [0.1..20] | max(period, atrPeriod)-1 (=19) | middle, upper, lower | none | `ref_keltner` |
| `VORTEX` | Vortex Indicator (شاخص گرداب) | trend | separate | period:int=14 [1..500] | period (=14) | plus, minus | none | `ref_vortex` |
| `CHOP` | Choppiness Index (شاخص تلاطم) | volatility | separate | period:int=14 [2..500] | period-1 (=13) | CHOP | none | `ref_chop` |
| `MASS_INDEX` | Mass Index (شاخص جرم) | volatility | separate | emaPeriod:int=9 [1..100]; sumPeriod:int=25 [1..200] | 2*(emaPeriod-1) + sumPeriod-1 (=40) | MASS_INDEX | none | `ref_mass_index` |
| `ROC` | Rate of Change (نرخ تغییر) | momentum | separate | period:int=12 [1..500] | period (=12) | ROC | none | `ref_roc` |
| `MOMENTUM` | Momentum (مومنتوم) | momentum | separate | period:int=10 [1..500] | period (=10) | MOMENTUM | none | `ref_momentum` |
| `STOCH_RSI` | Stochastic RSI (استوکاستیک RSI) | momentum | separate | rsiPeriod:int=14 [1..200]; stochPeriod:int=14 [1..200]; k:int=3 [1..50]; d:int=3 [1..50] | rsiPeriod+stochPeriod-1 + k-1 (%D: +d-1) (=29) | k, d | none | `ref_stoch_rsi` |
| `TRIX` | TRIX (تریکس) | momentum | separate | period:int=15 [1..500] | 3*(period-1)+1 (=43) | TRIX | none | `ref_trix` |
| `TSI` | True Strength Index (شاخص قدرت واقعی) | momentum | separate | long:int=25 [1..200]; short:int=13 [1..200]; signal:int=13 [1..200] | long+short-1 (signal: +signal-1) (=37) | tsi, signal | none | `ref_tsi` |
| `ULTIMATE` | Ultimate Oscillator (نوسان‌گر نهایی) | momentum | separate | short:int=7 [1..100]; medium:int=14 [1..200]; long:int=28 [1..400] | max(short,medium,long) (=28) | ULTIMATE | none | `ref_ultimate` |
| `AO` | Awesome Oscillator (نوسان‌گر شگفت‌انگیز) | momentum | separate | fast:int=5 [1..100]; slow:int=34 [2..400] | max(fast,slow)-1 (=33) | AO | none | `ref_ao` |
| `AC` | Accelerator Oscillator (نوسان‌گر شتاب) | momentum | separate | fast:int=5 [1..100]; slow:int=34 [2..400]; signal:int=5 [1..100] | max(fast,slow)-1 + signal-1 (=37) | AC | none | `ref_ac` |
| `CMO` | Chande Momentum Oscillator (نوسان‌گر مومنتوم چاند) | momentum | separate | period:int=9 [1..500] | period (=9) | CMO | none | `ref_cmo` |
| `DPO` | Detrended Price Oscillator (causal) (نوسان‌گر قیمت بدون روند) | momentum | separate | period:int=20 [2..500] | period-1 + floor(period/2)+1 (=30) | DPO | none | `ref_dpo` |
| `COPPOCK` | Coppock Curve (منحنی کوپاک) | momentum | separate | wmaPeriod:int=10 [1..100]; longRoc:int=14 [1..200]; shortRoc:int=11 [1..200] | max(longRoc,shortRoc) + wmaPeriod-1 (=23) | COPPOCK | none | `ref_coppock` |
| `KST` | Know Sure Thing (شاخص KST) | momentum | separate | r1:int=10 [1..100]; r2:int=15 [1..100]; r3:int=20 [1..100]; r4:int=30 [1..200]; s1:int=10 [1..100]; s2:int=10 [1..100]; s3:int=10 [1..100]; s4:int=15 [1..100]; signal:int=9 [1..100] | max(r_k + s_k - 1) (signal: +signal-1) (=44) | kst, signal | none | `ref_kst` |
| `PPO` | Percentage Price Oscillator (نوسان‌گر درصد قیمت) | momentum | separate | fast:int=12 [1..200]; slow:int=26 [2..400]; signal:int=9 [1..200] | max(fast,slow)-1 (signal: +signal-1) (=25) | ppo, signal, histogram | none | `ref_ppo` |
| `ELDER_RAY` | Elder Ray (Bull/Bear Power) (قدرت خرس و گاو الدر) | momentum | separate | period:int=13 [1..500] | period-1 (=12) | bull, bear | none | `ref_elder_ray` |
| `PCT_B` | Bollinger %B (درصد B بولینگر) | volatility | separate | period:int=20 [1..500]; mult:float=2 [0.1..10] | period-1 (=19) | PCT_B | none | `ref_pct_b` |
| `BBW` | Bollinger Bandwidth (پهنای باند بولینگر) | volatility | separate | period:int=20 [1..500]; mult:float=2 [0.1..10] | period-1 (=19) | BBW | none | `ref_bbw` |
| `NATR` | Normalized ATR (ATR نرمال‌شده) | volatility | separate | period:int=14 [1..500] | period-1 (=13) | NATR | none | `ref_natr` |
| `STDDEV` | Standard Deviation (انحراف معیار) | volatility | separate | period:int=20 [1..500] | period-1 (=19) | STDDEV | none | `ref_stddev` |
| `HV` | Historical Volatility (annualized) (نوسان تاریخی) | volatility | separate | period:int=20 [2..500]; annualization:int=252 [1..400] | period (=20) | HV | none | `ref_hv` |
| `CMF` | Chaikin Money Flow (جریان پول چایکین) | volume | separate | period:int=20 [1..500] | period-1 (=19) | CMF | none | `ref_cmf` |
| `MFI` | Money Flow Index (شاخص جریان پول) | volume | separate | period:int=14 [1..500] | period (=14) | MFI | none | `ref_mfi` |
| `FORCE` | Force Index (شاخص نیرو) | volume | separate | period:int=13 [1..500] | period (=13) | FORCE | none | `ref_force` |
| `EOM` | Ease of Movement (سهولت حرکت) | volume | separate | period:int=14 [1..500]; divisor:float=10000 [1..1000000000000] | period (=14) | EOM | none | `ref_eom` |
| `PVT` | Price Volume Trend (روند حجم-قیمت) | volume | separate | — | 0 (=0) | PVT | none | `ref_pvt` |
| `NVI` | Negative Volume Index (شاخص حجم منفی) | volume | separate | start:float=1000 [1..1000000000] | 0 (=0) | NVI | none | `ref_nvi` |
| `PVI` | Positive Volume Index (شاخص حجم مثبت) | volume | separate | start:float=1000 [1..1000000000] | 0 (=0) | PVI | none | `ref_pvi` |
| `CHAIKIN_OSC` | Chaikin Oscillator (نوسان‌گر چایکین) | volume | separate | fast:int=3 [1..100]; slow:int=10 [2..200] | max(fast,slow)-1 (=9) | CHAIKIN_OSC | none | `ref_chaikin_osc` |
| `VOLUME_PROFILE` | Volume Profile (fixed / visible range) (پروفایل حجم) | volume | profile | rows:int=24 [2..500]; valueAreaPct:float=70 [1..100]; range∈{fixed,visible}=fixed; from:int=0 [0..10000000]; to:int=-1 [-1..10000000] | n/a (window aggregate) | profile | window | `ref_volume_profile` |
| `PIVOTS` | Pivot Points (classic / fibonacci / camarilla / woodie) (نقاط پیوت) | structure | overlay | method∈{classic,fibonacci,camarilla,woodie}=classic; anchor∈{session,week,month}=session; calendarId∈{IR_TSE,IR_IFB,FOREX_24X5,US_INDEX_NYSE}=IR_TSE | first bar of the second anchor period | P, R1, R2, R3, R4, S1, S2, S3, S4 | none | `ref_pivots` |
| `ZIGZAG` | ZigZag (زیگزاگ) | structure | overlay | deviation:float=5 [0.01..100] | data-dependent | zigzag ⚠look-ahead, confirmed | REPAINTS | `ref_zigzag` |
| `FRACTALS` | Williams Fractals (فرکتال‌های ویلیامز) | structure | overlay | n:int=2 [1..20] | 2n (sparse markers) | up (display -n), down (display -n) | none | `ref_fractals` |
| `SUPPLY_DEMAND_HAGHIGHI` | Individual vs institutional flow (حقیقی/حقوقی) (قدرت خریدار و فروشنده حقیقی/حقوقی) **[Owner-gated]** | volume | separate | — | n/a | buyerPower, netIndividualFlow, netInstitutionalFlow | none | — |

## Formulas and per-indicator declarations

### SMA — Simple Moving Average / میانگین متحرک ساده

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: SMA[i] = mean(close[i-n+1..i])
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### EMA — Exponential Moving Average / میانگین متحرک نمایی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: alpha = 2/(n+1); EMA[n-1] = SMA(close, n)[n-1]; EMA[i] = alpha*close[i] + (1-alpha)*EMA[i-1]
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### RSI — Relative Strength Index / شاخص قدرت نسبی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: Wilder-smoothed (SMA seed) average gain/loss of close changes; RSI = 100 - 100/(1+G/L); L=0 -> 100 (50 if G=0 too)
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ATR — Average True Range / میانگین دامنه واقعی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: TR[0] = high-low; TR[i] = max(h-l, |h-c[i-1]|, |l-c[i-1]|); ATR = Wilder(TR, n) seeded by SMA
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ADX — Average Directional Index / شاخص میانگین جهت‌دار

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: +DM/-DM (Wilder); +DI = 100*Wilder(+DM)/Wilder(TR) from bar 1; DX = 100*|+DI - -DI|/(+DI + -DI); ADX = Wilder(DX, n)
- Warm-up: 2*period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### CCI — Commodity Channel Index / شاخص کانال کالا

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: TP = (h+l+c)/3; CCI = (TP - SMA(TP,n)) / (0.015 * meanAbsDev(TP,n)); MD=0 -> 0
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### WILLIAMS_R — Williams %R / ویلیامز %R

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: %R = -100*(HH_n - close)/(HH_n - LL_n); flat window -> -50
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### MACD — MACD / مکدی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: MACD = EMA(close,fast) - EMA(close,slow); signal = EMA(MACD, signal) from first MACD value; histogram = MACD - signal. Constraint fast < slow.
- Warm-up: slow-1 (signal: slow+signal-2) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### BOLLINGER — Bollinger Bands / باندهای بولینگر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: middle = SMA(close,n); upper/lower = middle ± mult * populationStdDev(close,n)
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### STOCHASTIC — Stochastic Oscillator / نوسان‌گر استوکاستیک

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: raw = 100*(c - LL_n)/(HH_n - LL_n) (flat -> 50); %K = SMA(raw, smooth); %D = SMA(%K, smooth)
- Warm-up: period+smooth-2 (%D: period+2*smooth-3) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### OBV — On-Balance Volume / حجم تعادلی (OBV)

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: OBV[0] = volume[0]; OBV[i] = OBV[i-1] ± volume[i] by sign of close[i]-close[i-1] (unchanged on equal closes)
- Warm-up: 0 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9
- Upstream: `builtin.obv`

### VWAP — Volume Weighted Average Price (anchored) / میانگین وزنی حجمی (VWAP)

- Status: Implemented + Tested (independent reference); version 2.0.0; inputs: high, low, close, volume
- Formula: TP = (h+l+c)/3; VWAP[i] = Σ TP*v / Σ v over bars of the same anchor period as i (session = market trading day from the calendar, e.g. IR_TSE Asia/Tehran Sat–Wed; forex rolls 17:00 New York; week = Sat-start for IR_*, Mon-start otherwise; month = Jalali month for IR_*, Gregorian otherwise; none = cumulative over the input, upstream behaviour). Null while the period has zero cumulative volume.
- Warm-up: 0 (null while period volume is 0) (data-dependent)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: session-reset: closed-bar values never change; the line restarts at each anchor boundary.
- Look-ahead: none; tolerance 1e-9
- Upstream: `builtin.vwap`

### AD — Accumulation/Distribution (Chaikin) / انباشت/توزیع

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: MFM = ((c-l)-(h-c))/(h-l), 0 when h=l; AD[i] = Σ_{j<=i} MFM_j * v_j
- Warm-up: 0 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ADL — Advance-Decline Line (breadth) / خط پیشرو-پسرو

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: advances, declines
- Formula: ADL[i] = ADL[i-1] + advances[i] - declines[i], ADL[-1] = 0
- Warm-up: 0 (fixed)
- Missing data: Needs two aligned integer series `advances` and `declines` (not bars); refuses INPUT_UNAVAILABLE when absent.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9
- Upstream: `builtin.advance_decline_line`
- Notes: Breadth counts are provider data (Owner-gated for real markets); computable when the caller supplies the series.

### NEW_HIGH_RATE — New High Rate / نرخ سقف‌های جدید

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: isHigh[j] = close[j] >= max(close[j-19..j]) (j>=19, ties count); NHR[i] = count(isHigh[i-lookback+1..i]) / lookback
- Warm-up: 19+lookback-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9
- Upstream: `builtin.new_high_rate`
- Notes: Upstream emits 0.0 during warm-up; chart-core emits null (contract). Values after warm-up are identical (parity-tested against the upstream reference).

### WMA — Weighted Moving Average / میانگین متحرک وزنی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: WMA = Σ_{k=0..n-1} (n-k)*close[i-k] / (n(n+1)/2)
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### HMA — Hull Moving Average / میانگین متحرک هال

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: HMA = WMA(2*WMA(close, floor(n/2)) - WMA(close, n), floor(sqrt(n)))
- Warm-up: period-1 + floor(sqrt(period))-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### DEMA — Double EMA / میانگین نمایی دوگانه

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: E1 = EMA(close,n); E2 = EMA(E1,n) from first E1; DEMA = 2*E1 - E2
- Warm-up: 2*(period-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### TEMA — Triple EMA / میانگین نمایی سه‌گانه

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: TEMA = 3*E1 - 3*E2 + E3 (E_k = EMA of E_{k-1})
- Warm-up: 3*(period-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### VWMA — Volume Weighted Moving Average / میانگین متحرک وزنی حجمی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: VWMA = Σ close*v / Σ v over n bars; null when Σ v = 0
- Warm-up: period-1 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### KAMA — Kaufman Adaptive Moving Average / میانگین متحرک تطبیقی کافمن

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: ER = |c[i]-c[i-n]| / Σ|c[j]-c[j-1]| (0 if flat); SC = (ER*(2/(fast+1) - 2/(slow+1)) + 2/(slow+1))^2; KAMA[n-1] = close[n-1]; KAMA[i] = KAMA[i-1] + SC*(c - KAMA[i-1])
- Warm-up: period-1 (needs at least period+1 bars) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ALMA — Arnaud Legoux Moving Average / میانگین متحرک آرنو لگو

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: m = offset*(n-1); s = n/sigma; w_j = exp(-(j-m)^2/(2s^2)), j=0 oldest..n-1 newest; ALMA = Σ w_j*close / Σ w_j
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ICHIMOKU — Ichimoku Kinko Hyo / ابر ایچیموکو

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: tenkan = (HH9+LL9)/2; kijun = (HH26+LL26)/2; senkouA = (tenkan+kijun)/2; senkouB = (HH52+LL52)/2; chikou = close. Values are stored at the bar where they are known; spans are displayed +displacement bars forward, chikou -displacement bars back.
- Warm-up: tenkan: conversion-1; kijun/senkouA: max(conversion,base)-1; senkouB: spanB-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9
- Notes: Display offsets are declarative; no stored value uses a future bar. Plotting chikou at i-displacement is a visual convention, not a signal input.

### SUPERTREND — SuperTrend / سوپرترند

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: ATR = Wilder ATR(n); bu/bl = hl2 ± m*ATR; fu = bu if bu<fu[-1] or c[-1]>fu[-1] else fu[-1]; fl = bl if bl>fl[-1] or c[-1]<fl[-1] else fl[-1]; first bar: dir = +1 if close>=hl2 else -1; flip up when dir=-1 and c>fu, down when dir=+1 and c<fl; line = fl if up else fu
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### PSAR — Parabolic SAR / پارابولیک سار

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: Bar 1: up = c1>=c0; EP = up? max(h0,h1) : min(l0,l1); SAR = up? min(l0,l1) : max(h0,h1); AF = step. Then SAR' = SAR + AF*(EP-SAR), clamped to the prior two lows (up) / highs (down); reversal when the bar pierces SAR' (SAR' := EP, EP := extreme of bar, AF := step); otherwise new extreme -> EP update, AF += step (<= max).
- Warm-up: 1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### AROON — Aroon / آرون

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: over the n+1 bars i-n..i: up = 100*(n - barsSince(highest high))/n, down likewise with lowest low (ties -> most recent bar); oscillator = up - down
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### LINREG — Linear Regression (value, slope, R²) / رگرسیون خطی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: OLS of close on x = 0..n-1 over the window; value = fit at x = n-1; slope per bar; R² = Sxy²/(Sxx*Syy), null when the window is flat
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ENVELOPE — Moving Average Envelope / پوش میانگین متحرک

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: middle = SMA(close,n); upper/lower = middle*(1 ± percent/100)
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### DONCHIAN — Donchian Channel / کانال دانچیان

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: upper = HH_n; lower = LL_n; middle = (upper+lower)/2
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### KELTNER — Keltner Channel / کانال کلتنر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: middle = EMA(close,n); upper/lower = middle ± m*ATR(atrPeriod) (Wilder)
- Warm-up: max(period, atrPeriod)-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### VORTEX — Vortex Indicator / شاخص گرداب

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: VI+ = Σ|h - l[-1]| / Σ TR; VI- = Σ|l - h[-1]| / Σ TR over n bars ending at i
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### CHOP — Choppiness Index / شاخص تلاطم

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: CHOP = 100*log10(Σ TR_n / (HH_n - LL_n)) / log10(n); TR[0] = h-l; null when HH=LL
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### MASS_INDEX — Mass Index / شاخص جرم

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: R = EMA(h-l, e) / EMA(EMA(h-l, e), e); MI = Σ_{sumPeriod} R
- Warm-up: 2*(emaPeriod-1) + sumPeriod-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ROC — Rate of Change / نرخ تغییر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: ROC = 100*(c[i] - c[i-n]) / c[i-n]
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### MOMENTUM — Momentum / مومنتوم

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: MOM = c[i] - c[i-n]
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### STOCH_RSI — Stochastic RSI / استوکاستیک RSI

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: raw = 100*(RSI - min(RSI,s))/(max - min) (flat -> 50); %K = SMA(raw, k); %D = SMA(%K, d)
- Warm-up: rsiPeriod+stochPeriod-1 + k-1 (%D: +d-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### TRIX — TRIX / تریکس

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: E3 = EMA(EMA(EMA(close,n),n),n); TRIX = 100*(E3[i]-E3[i-1])/E3[i-1]
- Warm-up: 3*(period-1)+1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### TSI — True Strength Index / شاخص قدرت واقعی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: pc = c - c[-1] (from bar 1); TSI = 100*EMA(EMA(pc,long),short) / EMA(EMA(|pc|,long),short) (0 if denominator 0); signal = EMA(TSI, signal)
- Warm-up: long+short-1 (signal: +signal-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ULTIMATE — Ultimate Oscillator / نوسان‌گر نهایی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: BP = c - min(l, c[-1]); TR = max(h, c[-1]) - min(l, c[-1]) (from bar 1); A_p = ΣBP/ΣTR over p (0 if ΣTR=0); UO = 100*(4A_s + 2A_m + A_l)/7
- Warm-up: max(short,medium,long) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### AO — Awesome Oscillator / نوسان‌گر شگفت‌انگیز

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: AO = SMA(hl2, fast) - SMA(hl2, slow)
- Warm-up: max(fast,slow)-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### AC — Accelerator Oscillator / نوسان‌گر شتاب

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: AC = AO - SMA(AO, signal)
- Warm-up: max(fast,slow)-1 + signal-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### CMO — Chande Momentum Oscillator / نوسان‌گر مومنتوم چاند

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: CMO = 100*(Σup - Σdown)/(Σup + Σdown) over the last n close changes; 0 if both 0
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### DPO — Detrended Price Oscillator (causal) / نوسان‌گر قیمت بدون روند

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: DPO[i] = close[i] - SMA(close,n)[i - (floor(n/2)+1)] — the non-centred form; the centred textbook form uses future bars and is not offered
- Warm-up: period-1 + floor(period/2)+1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### COPPOCK — Coppock Curve / منحنی کوپاک

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: Coppock = WMA(ROC(close,longRoc) + ROC(close,shortRoc), wmaPeriod)
- Warm-up: max(longRoc,shortRoc) + wmaPeriod-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### KST — Know Sure Thing / شاخص KST

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: KST = Σ_{k=1..4} k * SMA(ROC(close, r_k), s_k); signal = SMA(KST, signal)
- Warm-up: max(r_k + s_k - 1) (signal: +signal-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### PPO — Percentage Price Oscillator / نوسان‌گر درصد قیمت

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: PPO = 100*(EMA(fast) - EMA(slow))/EMA(slow); signal = EMA(PPO, signal); histogram = PPO - signal. Constraint fast < slow.
- Warm-up: max(fast,slow)-1 (signal: +signal-1) (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ELDER_RAY — Elder Ray (Bull/Bear Power) / قدرت خرس و گاو الدر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: bull = high - EMA(close,n); bear = low - EMA(close,n)
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### PCT_B — Bollinger %B / درصد B بولینگر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: %B = (close - lower)/(upper - lower) using Bollinger(n, mult); zero-width band -> 0.5
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### BBW — Bollinger Bandwidth / پهنای باند بولینگر

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: BBW = (upper - lower)/middle (a ratio, not %); null when middle = 0
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### NATR — Normalized ATR / ATR نرمال‌شده

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: NATR = 100*ATR(n)/close
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### STDDEV — Standard Deviation / انحراف معیار

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: population standard deviation of close over n bars
- Warm-up: period-1 (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### HV — Historical Volatility (annualized) / نوسان تاریخی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close
- Formula: r = ln(c[i]/c[i-1]); HV = 100 * sampleStd(r over n returns) * sqrt(annualization). TSE has ~240 sessions/year; set annualization accordingly (default 252 is the common convention).
- Warm-up: period (fixed)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### CMF — Chaikin Money Flow / جریان پول چایکین

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: CMF = Σ MFM*v / Σ v over n bars; null if Σ v = 0
- Warm-up: period-1 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### MFI — Money Flow Index / شاخص جریان پول

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: TP = (h+l+c)/3; flow = TP*v, positive if TP > TP[-1], negative if <; MFI = 100 - 100/(1 + Σpos/Σneg) over n flows; Σneg = 0 -> 100 (50 if Σpos = 0 too)
- Warm-up: period (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### FORCE — Force Index / شاخص نیرو

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: raw = (c - c[-1]) * v (from bar 1); FI = EMA(raw, n)
- Warm-up: period (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### EOM — Ease of Movement / سهولت حرکت

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: emv = (hl2 - hl2[-1]) * (h-l) * divisor / v (0 if h=l or v=0), from bar 1; EOM = SMA(emv, n)
- Warm-up: period (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### PVT — Price Volume Trend / روند حجم-قیمت

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: PVT[0] = 0; PVT[i] = PVT[i-1] + v*(c - c[-1])/c[-1]
- Warm-up: 0 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### NVI — Negative Volume Index / شاخص حجم منفی

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: NVI[0] = start; NVI[i] = NVI[i-1]*(1 + (c-c[-1])/c[-1]) if v < v[-1], else NVI[i-1]
- Warm-up: 0 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### PVI — Positive Volume Index / شاخص حجم مثبت

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: close, volume
- Formula: PVI[0] = start; PVI[i] = PVI[i-1]*(1 + (c-c[-1])/c[-1]) if v > v[-1], else PVI[i-1]
- Warm-up: 0 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### CHAIKIN_OSC — Chaikin Oscillator / نوسان‌گر چایکین

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: CO = EMA(AD, fast) - EMA(AD, slow)
- Warm-up: max(fast,slow)-1 (fixed)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### VOLUME_PROFILE — Volume Profile (fixed / visible range) / پروفایل حجم

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close, volume
- Formula: Over bars[from..to] (to=-1 -> last): rows equal-width over [min low, max high]; each bar's volume spread uniformly over [low, high] by overlap (h=l -> whole volume to the row containing close); POC = max-volume row (lowest on tie), price = row midpoint; value area grows from POC adding the larger neighbour row (above on tie) until >= valueAreaPct of total; VAH = top edge, VAL = bottom edge.
- Warm-up: n/a (window aggregate) (aggregate)
- Missing data: As OHLC, and refuses (INPUT_UNAVAILABLE) when any bar lacks a finite, non-negative volume. Zero volume is a real value, not missing.
- Repaint: window: a fixed range is final once its last bar closes; a visible range is recomputed whenever the viewport changes (viewport-dependent, not a signal).
- Look-ahead: none; tolerance 1e-9
- Notes: range=visible means the caller passes the visible window as from/to; the computation is identical, only the provenance differs.

### PIVOTS — Pivot Points (classic / fibonacci / camarilla / woodie) / نقاط پیوت

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low, close
- Formula: From the previous completed anchor period present in the input (H, L, C): classic P=(H+L+C)/3, R1=2P-L, S1=2P-H, R2=P+(H-L), S2=P-(H-L), R3=H+2(P-L), S3=L-2(H-P); fibonacci P=(H+L+C)/3, R/S k = P ± {0.382,0.618,1}(H-L); camarilla R/S k = C ± (H-L)*1.1/{12,6,4,2} (R4/S4), P=(H+L+C)/3; woodie P=(H+L+2C)/4 then classic R/S. R4/S4 null except camarilla.
- Warm-up: first bar of the second anchor period (data-dependent)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### ZIGZAG — ZigZag / زیگزاگ

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: Percentage-reversal state machine on highs/lows. Undecided: track running max-high / min-low; when the later extreme exceeds the earlier by deviation% the earlier becomes the first pivot. Up-leg: a new high extends the candidate; otherwise a low <= candidate*(1-d) confirms the high pivot. Down-leg symmetric. A bar that both extends and reverses is read as an extension.
- Warm-up: data-dependent (data-dependent)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: REPAINTS: the last (unconfirmed) leg of `zigzag` moves as bars arrive. `confirmed` never repaints.
- Look-ahead: declared (see outputs); tolerance 1e-9
- Notes: `zigzag` places each pivot at the pivot bar, which is only known later (display look-ahead). Never feed `zigzag` into signals; use `confirmed` (value stored at the confirmation bar).

### FRACTALS — Williams Fractals / فرکتال‌های ویلیامز

- Status: Implemented + Tested (independent reference); version 1.0.0; inputs: high, low
- Formula: bar j is an up fractal if high[j] > high of the n bars on each side (strict); down likewise with lows. Stored at the confirmation bar i = j+n; displayed -n bars back.
- Warm-up: 2n (sparse markers) (sparse)
- Missing data: Refuses (INVALID_INPUT) when any bar has a non-finite open/high/low/close or times are not strictly increasing; no interpolation, no forward-fill.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9

### SUPPLY_DEMAND_HAGHIGHI — Individual vs institutional flow (حقیقی/حقوقی) / قدرت خریدار و فروشنده حقیقی/حقوقی

- Status: Owner-gated; version 1.0.0; inputs: individualBuyVolume, individualSellVolume, institutionalBuyVolume, institutionalSellVolume, individualBuyCount, individualSellCount
- Formula: Planned: buyerPower = (indBuyVol/indBuyCount) / (indSellVol/indSellCount); netIndividualFlow = indBuyVol - indSellVol; institutional mirror. Placeholder only.
- Warm-up: n/a (n/a)
- Missing data: Always refuses INPUT_UNAVAILABLE: needs real TSETMC client-type data from an admitted provider (LIVE_MARKET_DATA_ENABLED=0; no provider admitted). Synthetic values would be fabrication.
- Repaint: none: a value at a closed bar never changes when later bars arrive (only the forming last bar moves).
- Look-ahead: none; tolerance 1e-9
- Notes: Owner-gated: requires an owner-approved data provider and the live-data gate. Not counted as implemented.
