# Chart constructions (D1) — semantics, declarations, validation

Code: `packages/chart-core/src/constructions.js` (`CONSTRUCTION_CATALOG`, `buildConstruction`, `describeConstruction`).
API: `GET /v1/constructions`, `POST /v1/constructions/{id}`.

| id | input | rule (summary) | warm-up | prefix-stable | last element forming |
|---|---|---|---|---|---|
| heikin-ashi | OHLC | HAc=(O+H+L+C)/4, HAo=(prevHAo+prevHAc)/2 | none | yes | no |
| renko | OHLC | box fixed or ATR (mean TR of first N bars, frozen); reversal 1..10 boxes (2 = traditional) | 1 bar / atrPeriod | yes | no |
| range (10R/100R/1000R) | OHLC | exact port of upstream `build_range_bars` (forex_provider.py:433): path H→L→C, close at low+r / high−r | none | yes | yes (partial) |
| kagi | OHLC | reversal absolute or % of extreme; yang above prior shoulder, yin below prior waist | first reversal-sized move | yes | yes |
| point-and-figure | OHLC | X: floor(p/box), O: ceil(p/box); n-box reversal (3 default); close or high-low | first 1-box move | yes | yes |
| line-break | OHLC | n-line break (3 default); reversal beyond extreme of last n lines | first changed close | yes | no |
| volume-bars | ticks | close when cumulative volume ≥ threshold | none | yes | yes |
| tick-bars | ticks | N trades per bar | none | yes | yes |
| second-bars | ticks | N-second buckets; empty buckets print nothing | none | yes | yes |

Typed refusals: `INPUT_UNAVAILABLE` (tick constructions without ticks — OHLC bars are never split into invented trades; empty input),
`PARAM_OUT_OF_BOUNDS` (schema bounds, unknown parameter), `UNKNOWN_CONSTRUCTION`, `UNSUPPORTED_TIMEFRAME`.

## Changes vs. the previous implementation (written comparison)
- **Range bars**: the previous product implementation walked H/L in bar-direction order, opened on the first close and did not
  bump times; it was not the original 10R/100R/1000R construction. Replaced by a faithful port of upstream; additive hardening
  could not make it equal to upstream. Volume: upstream double-counts a leg's volume when a bar closes inside the leg; default
  `volumeMode:'conserving'` fixes that, `volumeMode:'upstream'` reproduces upstream exactly (parity-tested).
- **Line break**: DEF-A4-LB-1 — the first `lineCount` closes each printed a line even without a break (e.g. 11 after 12 printed
  a black line). Fixed to the standard rule; the unit test assertion `lines.length >= 3` (which encoded the defect) was
  replaced by the exact expected lines.
- **Renko**: added `reversal` (default 1 = previous behaviour), ATR box mode (non-repainting), brick-limit refusal instead of
  silent truncation.
- **Point & Figure**: O columns now use ceil (price must reach the box value), first column waits for a 1-box move, high-low method.
- **Kagi**: percent reversal and yang/yin line weight.
- **Tick/volume bars**: refuse bar-shaped input (`INPUT_UNAVAILABLE`); trailing bar flagged `partial`. New `second-bars`.

## Validation
- `packages/chart-core/test/constructions.test.js`, `constructions-declared.test.js` (declarations, prefix stability for every
  construction at 4 cut points, determinism, refusals, renko/range specifics).
- `tests/reference/test_constructions_reference.py`: independent Python loop references for HA, renko (fixed, ATR, reversal 1–3),
  line break (n=1,2,3,5), P&F (close/high-low, 1/3-box), kagi (abs/%), tick/volume/second bars; range bars compared
  **bit-exactly** (OHLC, time, source; volume ±1e-4) with the unmodified upstream `build_range_bars` for 10R/100R/1000R.
