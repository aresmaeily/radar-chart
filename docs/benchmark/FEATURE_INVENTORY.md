# Feature inventory — counted from the code at `717abe6`

| Field | Value |
| --- | --- |
| SHA | `717abe684185a107eae2ef4289b0a4f203d47e80` (`exec/master-directive-2026-12-11`, **published** 2026-12-17, draft PR #3; CI push `49900976172` / PR `49901006442` success) |
| Date | 2026-12-17, Agent 2 |
| Rule | Count **only** what the code defines (a frozen list/enum in source). Never carried from an earlier report. Test counts are not feature counts. |
| Environment for the runs below | linux aarch64 sandbox, 2 CPU / 7 GB, Node 22.23.5, Python 3.12 (`.venv`), Playwright 1.66.0 + Chromium 1259 headless, viewport 1440×900, locale fa-IR, TZ Asia/Tehran, `E2E_PORT=4743` |
| Evidence files | `docs/benchmark/evidence/inventory-2026-12-17/*.txt` |

What "browser" evidence means here: headless Chromium driven by Playwright with real mouse/keyboard input and canvas-pixel assertions. CI on `717abe6` runs the chart-core and web **unit** tests and the root `e2e/` suite, **not** `apps/web/e2e/*.spec.mjs`, so the browser column below is local evidence on a published SHA.

## Summary (code truth)

| Family | Count | Defined at | Previously stated elsewhere (stale) |
| --- | --- | --- | --- |
| Chart types offered in the UI | **13** (8 styles + 5 derived constructions) | `apps/web/src/ui-state.js:30-45` `CHART_TYPES` | "seven render styles" (STATUS D01, Phase 2) |
| Sequence constructions in chart-core | **8** (5 of them in the UI picker) | `packages/chart-core/src/constructions.js:86-95` `SEQUENCE_CONSTRUCTIONS` | — |
| Drawing tools | **17** drawing types (+ the non-drawing Cursor = 18 toolbar entries) | `packages/chart-core/src/drawings.js:15-33` `DrawingType`; toolbar `apps/web/src/drawing-overlay.js:33-52` `TOOLS` | "7 types" (COMPETITIVE §OD-04, wave-0 charter), "Trend, horizontal, vertical only" (benchmark FEATURE_CHECKLIST) |
| Layouts | **9** (`1, 2v, 2h, 3, 4, 6, 8, 12, 16`; max 16 charts) | `packages/chart-core/src/workspace.js:13-25` `LAYOUTS` | "1/2v/2h/4" = 4 (STATUS D09/§3a, benchmark FEATURE_CHECKLIST, COMPETITIVE) |
| Replay speeds | **9** (`0.25x, 0.5x, 1x, 1.5x, 2x, 3x, 5x, 7x, 10x`) | `packages/chart-core/src/replay.js:30` `REPLAY_SPEEDS` (UI re-exports at `apps/web/src/panels.js:32`) | "four" (STATUS D14/§3a, HANDOFF, COMPETITIVE, GAP_ANALYSIS, benchmark FEATURE_CHECKLIST); "five" (pre-2026-12-12) |
| Timeframe presets | **26** in 7 groups (+ custom intervals within bounds; 7 quick buttons) | `packages/chart-core/src/timeframe.js:164-174` `timeframeCatalog`; bounds `:206` `CUSTOM_INTERVAL_BOUNDS`; quick bar `apps/web/src/app.js:99` | — |
| Indicators — specs in chart-core / served by `/v1/indicators` | **65** = **64** `implemented` + **1** `owner-gated` placeholder | `packages/chart-core/src/indicators/specs.js:67-211` (`DEFS` → `INDICATOR_SPECS` `:215`) | "10" (STATUS §3a D07, COMPETITIVE, GAP_ANALYSIS, benchmark FEATURE_CHECKLIST) |
| Indicators — offered in the web app's indicator dialog | **10** | `packages/chart-core/src/indicators.js:16-27` `INDICATOR_CATALOG`, consumed by `apps/web/src/ui-state.js:321-323` | "64" is correct for the catalog, **not** for the web dialog (FINAL_REPORT / acceptance checklist phrase it without this distinction) |

## 1. Chart types (UI: 13)

Source: `apps/web/src/ui-state.js:30-45`. Rendering: styles via `apps/web/src/chart-view.js` (baseline handled at `:358-361`, `:447`); derived via `DERIVED` `apps/web/src/chart-view.js:76-82` calling chart-core constructions.

| # | Type id | Defined | Kind | Feature test (unit) | Feature test (browser) |
| --- | --- | --- | --- | --- | --- |
| 1 | `candlestick` | ui-state.js:31; constructions.js:76 | style | `packages/chart-core/test/constructions.test.js::render styles that only change appearance do not alter the data`; `apps/web/test/chart-view.test.js::each chart type maps to the right v4 factory` | `apps/web/e2e/chart-types.spec.mjs::standard types: candles, hollow, volume candles, OHLC, line, area, baseline, Heikin-Ashi` |
| 2 | `hollow-candles` | :32; :77 | style | same | same |
| 3 | `volume-candles` | :33; :78 | style | same | same |
| 4 | `ohlc-bars` | :34; :79 | style | same | same |
| 5 | `line` | :35; :80 | style | same + `apps/web/test/app.test.js::the chart type picker re-renders the price series with the new style` | same |
| 6 | `area` | :36; :81 | style | same | same |
| 7 | `baseline` | :37 (UI only; not in `RENDER_STYLES`) | style | `apps/web/test/ui-state.test.js::every chart type the UI offers is a real render style` | same |
| 8 | `heikin-ashi` | :38; :82 | style | `constructions.test.js::Heikin-Ashi has a closed-form first bar and smoothed continuity after`; `tests/reference/test_constructions_reference.py::test_heikin_ashi_matches_reference` | same |
| 9 | `renko` | :40; constructions.js:87 | derived | `constructions.test.js::Renko prints whole bricks…`, `::Renko reverses…`; `constructions-declared.test.js::Renko: traditional 2-brick reversal…`; `test_constructions_reference.py::test_renko_fixed_box_matches_reference`, `::test_renko_atr_box_matches_reference` | `chart-types.spec.mjs::derived constructions render from chart-core and say they are display-only` |
| 10 | `range` | :41; :90 | derived | `constructions.test.js::Range bars produce bars whose span equals the requested range`; `constructions-declared.test.js::Range bars: 10R/100R/1000R map to range size…`; `test_constructions_reference.py::test_range_bars_reproduce_upstream_forex_provider_exactly` | same |
| 11 | `line-break` | :42; :91 | derived | `constructions.test.js::Line break prints a new line only on a break of the prior extreme`; `test_constructions_reference.py::test_line_break_matches_reference` | same |
| 12 | `kagi` | :43; :88 | derived | `constructions.test.js::Kagi emits a polyline that only turns after a full reversal`; `test_constructions_reference.py::test_kagi_matches_reference` | same |
| 13 | `point-and-figure` | :44; :89 | derived | `constructions.test.js::Point and Figure returns columns of boxes with a reversal threshold`; `test_constructions_reference.py::test_point_and_figure_matches_reference` | same |

Not in the UI picker but defined in chart-core `SEQUENCE_CONSTRUCTIONS`: `volume-bars` (:92), `tick-bars` (:93), `second-bars` (:94) — tested by `constructions.test.js::Volume bars split a tick stream…`, `::Tick bars group exactly N ticks per bar`, `test_constructions_reference.py::test_tick_volume_and_second_bars_match_reference`, and refused without tick data (`apps/web/src/synthetic-feed.js:37` `TICK_DATA_REQUIRED`; `test_constructions_reference.py::test_tick_constructions_refuse_bars_instead_of_inventing_trades`). They are **not** counted as UI chart types.

## 2. Drawing tools (17)

Source: `packages/chart-core/src/drawings.js:15-33` (`DrawingType`), anchor rules `:36-54`, toolbar `apps/web/src/drawing-overlay.js:33-52`.

| # | Tool id | drawings.js | toolbar (drawing-overlay.js) | Browser test (`apps/web/e2e/drawings-tools.spec.mjs`) |
| --- | --- | --- | --- | --- |
| 1 | `trend-line` | :16 | :35 | `trend-line: press-drag-release` |
| 2 | `ray` | :17 | :36 | `ray: press-drag-release` |
| 3 | `extended-line` | :18 | :37 | `extended-line: press-drag-release` |
| 4 | `horizontal-line` | :19 | :38 | `horizontal-line: one click` |
| 5 | `horizontal-ray` | :20 | :39 | `horizontal-ray: one click` |
| 6 | `vertical-line` | :21 | :40 | `vertical-line: one click` |
| 7 | `parallel-channel` | :22 | :41 | `parallel-channel: drag the first two anchors, click the third` |
| 8 | `rectangle` | :23 | :44 | `rectangle: press-drag-release` |
| 9 | `ellipse` | :24 | :45 | `ellipse: press-drag-release` |
| 10 | `triangle` | :25 | :46 | `triangle: drag the first two anchors, click the third` |
| 11 | `fibonacci` (retracement) | :26 | :42 | `fibonacci: press-drag-release` |
| 12 | `fib-extension` | :27 | :43 | `fib-extension: drag the first two anchors, click the third` |
| 13 | `text` | :28 | :49 | `text: in-page editor (no window.prompt), Persian text, edit by double click` |
| 14 | `price-label` | :29 | :50 | `price-label: one click` |
| 15 | `arrow` | :30 | :47 | `arrow: press-drag-release` |
| 16 | `brush` | :31 | :48 | `brush: press-drag-release records the stroke` |
| 17 | `measure` | :32 | :51 | `measure: press-drag-release` |

Unit tests (model): `packages/chart-core/test/drawings.test.js::create validates the point count for each drawing type`, `::every new professional drawing type validates its anchor count`, `::fib extension, parallel channel and measure are computed in data space`, `::Fibonacci levels include the two anchors and the standard ratios`, `::drawings export/import round-trips and never overwrites an existing id`, `::DrawingHistory undoes and redoes store transitions per key`; `drawings-import-scale.test.js` (3, DEF-W3-008). Toolbar entry `cursor` (`drawing-overlay.js:34`) is a mode, not a drawing, and is not counted.

## 3. Layouts (9)

Source: `packages/chart-core/src/workspace.js:13-25`; labels `apps/web/src/app.js:109`.

| # | Layout | Charts | Line |
| --- | --- | --- | --- |
| 1 | `1` | 1 | :14 |
| 2 | `2v` | 2 | :15 |
| 3 | `2h` | 2 | :16 |
| 4 | `3` | 3 | :17 |
| 5 | `4` | 4 | :18 |
| 6 | `6` | 6 | :19 |
| 7 | `8` | 8 | :20 |
| 8 | `12` | 12 | :23 |
| 9 | `16` | 16 | :24 |

Tests: `packages/chart-core/test/workspace.test.js::the nine layouts map to 1, 2, 3, 4, 6, 8, 12 and 16 charts (directive D3)`, `::setLayout preserves existing charts and pads deterministically`; browser `apps/web/e2e/layouts.spec.mjs::every layout (1, 2h, 2v, 3, 4, 6, 8, 12, 16) paints every chart with its own symbol data` (run 2026-12-17: pass; `LAYOUT_TIMINGS` ms {1:334, 2h:247, 2v:185, 3:264, 4:175, 6:274, 8:278, 12:321, 16:395}, heap 87 MB — single run, not a benchmark), plus crosshair-sync, time-sync, link-group, workspace reload/export/import and multi-chart drawing specs in the same file (7/7 pass).

## 4. Replay speeds (9)

Source: `packages/chart-core/src/replay.js:30` `REPLAY_SPEEDS = ['0.25x','0.5x','1x','1.5x','2x','3x','5x','7x','10x']`; cadence `:31` (`round(1000/speed)` ms per bar). UI: `apps/web/src/panels.js:32` re-exports the same list.

Tests: `packages/chart-core/test/replay.test.js::nine replay speeds from 0.25x to 10x, each with a proportional cadence`, `::speed is validated and recorded`; `apps/web/test/panels.test.js::speeds are validated against the supported set`; browser `apps/web/e2e/replay.spec.mjs::nine speeds advance at their declared cadence (fake clock)` (asserts 9 `<option>`s equal to the list and the interval per speed) — **pass** 2026-12-17.

Other replay browser specs on 2026-12-17: `multi-chart replay…` pass; `non-backtrackable constructions refuse…` pass; `pick the start bar with the mouse, step ±1 with buttons and Shift+arrows, play/pause, seek` **fail 3/3** (DEF-W4-001, cursor `-1` after Shift+ArrowRight; see `docs/execution/RECONCILIATION_2026-12-17.md` §7).

## 5. Timeframes (26 presets)

Source: `packages/chart-core/src/timeframe.js:164-174`.

| Group | Presets | Count |
| --- | --- | --- |
| seconds | 1s, 5s, 15s, 30s | 4 |
| minutes | 1m, 3m, 5m, 10m, 15m, 30m | 6 |
| hours | 1h, 2h, 3h, 4h | 4 |
| days | 1D, 1W, 1M | 3 |
| ticks | 10T, 100T, 1000T | 3 |
| ranges | 10R, 100R, 1000R | 3 |
| volume | 100V, 1000V, 10000V | 3 |
| **Total** | | **26** |

Custom intervals: `parseCustomTimeframe` (`:209`) within `CUSTOM_INTERVAL_BOUNDS` (`:206`: s 1–3600, m 1–1440, h 1–24, D 1–365, W 1–52, M 1–12, T/R 1–1 000 000, V 1–1e12). Quick buttons: 7 (`apps/web/src/app.js:99`: 1m 5m 15m 1h 4h 1D 1W). Tick/range/volume presets are refused without tick data (`TICK_DATA_REQUIRED`), so they are defined but not data-backed.

Tests: `packages/chart-core/test/timeframe.test.js::parses every time family with the right kind and seconds`, `::keeps tick, range and volume apart from time`, `::the shipped catalog is self-consistent`; browser `apps/web/e2e/shell.spec.mjs::timeframe buttons, the full list and a custom interval reload with the right bar spacing` (pass), `apps/web/e2e/qa-wave3.spec.mjs::DEF-W3-003: out-of-range custom timeframes are refused in place…`.

## 6. Indicators

### 6a. Spec registry (chart-core + `/v1/indicators`): 65 = 64 implemented + 1 owner-gated

Source: `packages/chart-core/src/indicators/specs.js`, one `spec('ID', …)` per line:

SMA :67 · EMA :69 · RSI :71 · ATR :73 · ADX :75 · CCI :77 · WILLIAMS_R :79 · MACD :81 · BOLLINGER :83 · STOCHASTIC :85 · OBV :89 · VWAP :91 · AD :93 · ADL :95 · NEW_HIGH_RATE :101 · WMA :105 · HMA :107 · DEMA :109 · TEMA :111 · VWMA :113 · KAMA :115 · ALMA :117 · ICHIMOKU :119 · SUPERTREND :121 · PSAR :123 · AROON :125 · LINREG :127 · ENVELOPE :129 · DONCHIAN :131 · KELTNER :133 · VORTEX :135 · CHOP :137 · MASS_INDEX :139 · ROC :143 · MOMENTUM :145 · STOCH_RSI :147 · TRIX :149 · TSI :151 · ULTIMATE :153 · AO :155 · AC :157 · CMO :159 · DPO :161 · COPPOCK :163 · KST :165 · PPO :167 · ELDER_RAY :169 · PCT_B :173 · BBW :175 · NATR :177 · STDDEV :179 · HV :181 · CMF :185 · MFI :187 · FORCE :189 · EOM :191 · PVT :193 · NVI :195 · PVI :197 · CHAIKIN_OSC :199 · VOLUME_PROFILE :201 · PIVOTS :205 · ZIGZAG :207 · FRACTALS :209 · **SUPPLY_DEMAND_HAGHIGHI :211 (`owner-gated`, always refuses `INPUT_UNAVAILABLE`; not counted as implemented)**.

Counted at runtime: `node -e "import('./src/indicators/specs.js')…"` → `65 { implemented: 64, 'owner-gated': 1 }`.

Tests: `packages/chart-core/test/indicator-specs.test.js` (8, incl. `catalog has >= 60 implemented specs, legacy ten preserved, ids unique`, `no look-ahead: every causal output at i is unchanged when bars after i are removed`); `tests/reference/test_indicators_reference.py::test_engine_matches_independent_reference` (parametrised per spec × fixture), `::test_catalog_shape_and_count`, `::test_upstream_parity_obv_vwap_adl_new_high_rate`; `tests/product/test_api_v1_indicators.py::test_catalog_lists_at_least_sixty_implemented_specs`, `::test_typed_refusals`. Runs 2026-12-17: chart-core 112/112 for the inventory files, `tests/reference` 668 passed, API indicator tests 6 passed.

### 6b. Web app indicator dialog: 10

Source: `packages/chart-core/src/indicators.js:16-27` (`INDICATOR_CATALOG`: SMA, EMA, RSI, ATR, ADX, CCI, WILLIAMS_R, MACD, BOLLINGER, STOCHASTIC), used by `apps/web/src/ui-state.js:17,221,321-323` and categorised at `apps/web/src/app.js:107`. Browser test `apps/web/e2e/shell.spec.mjs::indicators dialog: search, categories, add to its own pane, Escape returns focus` (pass). The other 54 implemented specs are reachable through chart-core and `/v1/indicators`, the screener and alerts, but **not** from the chart's indicator dialog. Any statement "64 indicators in the app" must carry this qualifier.

## 7. Runs recorded for this inventory (2026-12-17, `717abe6`)

| Command | Result | File |
| --- | --- | --- |
| `cd packages/chart-core && node --test test/constructions.test.js test/constructions-declared.test.js test/drawings.test.js test/drawings-import-scale.test.js test/workspace.test.js test/replay.test.js test/timeframe.test.js test/indicators.test.js test/indicator-specs.test.js` | 112/112 pass | `chart-core-unit.txt` |
| `cd apps/web && npm run build && node --test test/*.test.js` | 167/167 pass | `web-unit.txt` |
| `cd apps/web && E2E_PORT=4743 npx playwright test e2e/chart-types.spec.mjs e2e/layouts.spec.mjs` | 10/10 pass | `e2e-chart-types-layouts.txt` |
| `cd apps/web && E2E_PORT=4743 npx playwright test e2e/drawings-tools.spec.mjs e2e/replay.spec.mjs` | 22 pass, 1 fail (`replay.spec.mjs:61`) | `e2e-drawings-replay.txt`, rerun ×2 `e2e-replay-rerun.txt` |
| `cd apps/web && E2E_PORT=4743 npx playwright test e2e/shell.spec.mjs -g "timeframe buttons\|indicators dialog"` | 2/2 pass | `e2e-timeframes-indicators.txt` |
| `.venv/bin/python -m pytest tests/reference` | 668 passed | `pytest-reference.txt` |
| `.venv/bin/python -m pytest tests/product/test_api_v1_indicators.py tests/product/test_chart_data.py -k indicator` | 6 passed | `pytest-api-indicators.txt` |

Screenshots: this inventory produced none; browser screenshots from the wave-3 pass are in `docs/qa/evidence/w3/*.png` and `docs/product/screenshots/*.png` (taken on `1c4d0b5`-era builds, not re-taken on `717abe6`).
