# OWNER MATRIX MAPPING — owner's 24 dimensions ↔ repository D01–D24

> **Stale-count notice (2026-12-17, Agent 2).** The RADAR figures in this file describe tree `2ca488f` and are kept as that baseline. They are **not** current. Code truth at the published checkpoint `717abe6` (`docs/benchmark/FEATURE_INVENTORY.md`): replay speeds 4 → **9**; layouts 4 (1/2v/2h/4) → **9** (1, 2v, 2h, 3, 4, 6, 8, 12, 16); drawing types 7 → **17**; UI chart types 7 render styles → **13** (8 styles + 5 derived); indicators 10 → **65 specs** (64 implemented + 1 owner-gated) in chart-core and `/v1/indicators`, of which the web indicator dialog offers **10**; DEF-A6-001 (no browser rendering) is fixed. Statuses: canonical labels are in `STATUS.md` §1; "Part J" words used here map per `STATUS.md` §1a.

| Field | Value |
| --- | --- |
| Document version | 1.0.0 |
| Author | Agent 2 (Repository Forensics) — branch `agent2/forensics` |
| Audited tree | `2ca488f` (= `aresmaeily/radar-chart@main` `f4728c6` + directive + DEF-001 script fix; no product code change) |
| Last CI on a pushed SHA | run `48503788309` (push, `main`, `f4728c6`, 4/4 jobs success) |
| Date | 2026-12-12 (Asia/Tehran) |
| Status vocabulary | Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified (directive Part J). Repository labels from `STATUS.md` are quoted in backticks and are **not** upgraded here. |

## 0. Why this document exists (directive B2, Part D)

There are **three** different 24-item numbering schemes in the project record. They are not equivalent and must never be treated as such:

| Scheme | Where | What it is |
| --- | --- | --- |
| **(A) Owner matrix** | "RADAR CHART — Competitive Benchmark Matrix, Version 1.0.0 — 2026-12-08", uploaded by the owner; preserved in the project record `files/uploads/2026-11-17_رادار-بورس-3-9a0cddaddc8e.md` lines 17485–17748 (file SHA-256 `802951f1…5247`) | The owner's 24 **Dimensions** with TradingView / Faraz evidence cells and RADAR target cells (✅ / 🔶 / 🔲) and per-dimension measurement protocols. **Authoritative wording.** |
| **(B) Directive D01–D24** | "Master Execution Directive" §6 (same record, lines 18853–19285) and the 2026-12-11 `MASTER_EXECUTION_DIRECTIVE.md` Part D | Restates (A) one-to-one in the same order (D01 Chart Types … D24 Import/Export). |
| **(C) Repository D01–D24** | `docs/benchmark/STATUS.md` ("Benchmark Matrix v1.1") | Re-derived from "requirement clusters" because the author did not have (A). **Different order and different scope**: e.g. repo D05 = scaling/zoom/pan, repo D22 = Windows, repo D24 = security+performance+competitive. |

Consequences:

1. **`HANDOFF.md` H-02 is answered**: the original matrix exists (scheme A) and repo D-IDs do not match it. The repo D-IDs are kept as internal identifiers (renaming them would break history and evidence links) and are mapped below. All new reporting must be keyed by owner dimension **OD-01…OD-24**.
2. **`HANDOFF.md` H-01 is answered in part**: the owner's matrix uses target symbols ✅ / 🔶 / 🔲 and evidence symbols ✔ / ✗ / ~ / ?. The nine *status* values the 2026-12-08 directive (B) mandated are `IMPLEMENTED, TESTED, INTEGRATION-VERIFIED, RUNTIME-VERIFIED, OPERATIONALLY-VERIFIED, OWNER-GATED, PARTIAL, NOT-IMPLEMENTED, BLOCKED` (record line ~18866). `STATUS.md` instead uses a reconstructed set (`IMPLEMENTED_TESTED`, `IMPLEMENTED_PARTIALLY_TESTED`, `PLANNED`, …). The 2026-12-11 directive (Part J) supersedes both with: Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified. Owner decision **OD-Q1** (below) asks which vocabulary is canonical; until then this document uses Part J.
3. **The owner matrix text in the record is truncated.** The tool output that delivered it stopped at `[L264] Structured market-context input (not raw LLM access)	✗ (TV A`, i.e. inside Dimension 15. The row tables of Dimensions 15 (rest) and 16–24 are **not present anywhere in the project record**. Their titles are known from scheme B and the 12-11 directive Part D; their row-level wording is not. This is recorded as owner request **OD-Q2** (re-supply the full v1.0.0 file). Nothing below invents rows for those dimensions; where the 12-11 directive Part D lists required behaviours, they are cited as *directive* requirements, not as owner-matrix rows.

## 1. Owner dimension titles (verbatim)

From (A) "Dimension N — Title" headings for 1–15, and from the 12-11 directive Part D list (which uses the owner's titles) for 16–24:

| OD | Owner title (verbatim) | Source |
| --- | --- | --- |
| OD-01 | Chart Types | A L24 |
| OD-02 | Timeframes | A L47 |
| OD-03 | Multi-Chart Layouts | A L63 |
| OD-04 | Drawing Tools | A L82 |
| OD-05 | Indicators | A L99 |
| OD-06 | Custom Indicators / Scripting | A L116 |
| OD-07 | Bar Replay | A L129 |
| OD-08 | Alerts and Monitoring | A L147 |
| OD-09 | Watchlists and Screener | A L169 |
| OD-10 | Multi-Timeframe Analysis | A L185 |
| OD-11 | Strategy Scripting Language | A L198 |
| OD-12 | Backtesting | A L215 |
| OD-13 | Walk-Forward and Out-of-Sample Evaluation | A L233 |
| OD-14 | Robustness and Risk Analytics | A L245 |
| OD-15 | AI Chart Analysis | A L257 (table truncated after L264) |
| OD-16 | AI Strategy Designer | Part D item 16 (A rows missing) |
| OD-17 | AI Research Loop and Research Memory | Part D item 17 (A rows missing) |
| OD-18 | Mobile Usability (Android) | Part D item 18 (A rows missing) |
| OD-19 | Desktop Usability (Windows) | Part D item 19 (A rows missing) |
| OD-20 | Performance | Part D item 20 (A rows missing) |
| OD-21 | Security | Part D item 21 (A rows missing) |
| OD-22 | Persian and Iran-Market Support | Part D item 22 (A rows missing) |
| OD-23 | Reliability and Data Integrity | Part D item 23 (A rows missing) |
| OD-24 | Import, Export and Research Artifacts | Part D item 24 (A rows missing) |

The full verbatim text of (A) as preserved is reproduced in **Appendix A** (unaltered, including the `[Lnn]` line markers of the original delivery).

## 2. Mapping table — owner dimension → repository evidence

Columns: **Repo IDs** = `STATUS.md` rows that cover (part of) the dimension. **Repo label** = label `STATUS.md` gives today (quoted, not endorsed). **Agent 2 status** = independent assessment on `2ca488f` in Part J vocabulary. **Owner protocol test** = whether the test the owner matrix names in its "Measurement protocol" exists. CI evidence for every test listed is run `48503788309` (jobs `backend-tests` 149004391402, `chart-core-tests` 149004391577, `web-build-and-test` 149004391090, `governance-gates` 149004391473), SHA `f4728c6`; no CI has run on `2ca488f` (not pushed — owner blocker).

| OD | Repo IDs | Repo label | Source files (product) | Tests (product) | Agent 2 status (Part J) | Owner protocol test | Mismatch / flag |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OD-01 Chart Types | D01, D02, D03 | `IMPLEMENTED_TESTED` ×3 | `packages/chart-core/src/constructions.js` (`RENDER_STYLES` 7, `SEQUENCE_CONSTRUCTIONS` 7, `build()`), `apps/web/src/chart-view.js` (`DERIVED`) | `packages/chart-core/test/constructions.test.js` (17) | Implemented + Tested (unit, data layer). **Not** browser verified: in real Chromium the app fails (`this.chart.addSeries is not a function`, DEF-A6-001). | Missing — owner asks `test_chart_type_<name>` in `/tests/chart_engine/` per type vs reference implementation. | Owner rows not covered: Baseline, HLC area, Step line, Line with markers, Columns, High-low. 10R/100R/1000R "DIFFERENTIATOR" row: repo `rangeBars` semantics differ from upstream `build_range_bars` (`forex_provider.py:441`: absolute-price r, open→high→low→close path, volume accumulated, 5m base with 1m fallback); repo uses close-seeded first bar, direction-ordered legs, volume 0; web renders range with `defaultRange = 1 % of average close`, not r. Volume candles is a render hint only. |
| OD-02 Timeframes | D04 (+D03) | `IMPLEMENTED_TESTED` | `packages/chart-core/src/timeframe.js` (catalog s/m/h/D/W/M, T, R, V), `constructions.js aggregateToTimeframe`, `mtf.js resample` | `timeframe.test.js` (11), `mtf.test.js` (7) | Implemented + Tested for parsing/bucketing (UTC only). Partial vs owner rows. | Missing — `test_timeframe_aggregation_<tf>` from a **tick** fixture and `test_no_mixed_bar_modes` do not exist. | **DEF-A2-004**: `FixtureAdapter.getSeries` ignores the timeframe (`syntheticSeries` default `stepMs` = 1 day), so choosing `1m` or `10R` in the web app shows daily bars labelled with the chosen timeframe. No session/market calendar, no Jalali, no Asia/Tehran semantics (upstream `domain/market_session.py`, `market_calendar.py`, `timeframe_spec.py` are imported but unused by product layers). Quarterly 🔶 not designed. Native/resampled labels exist only upstream (`timeframe_spec.py`). |
| OD-03 Multi-Chart Layouts | D09, D10, D11 | D09 `IMPLEMENTED_TESTED`, D10 `NOT_IMPLEMENTED`, D11 `IMPLEMENTED_TESTED` | `packages/chart-core/src/workspace.js` (`LAYOUTS` = 1, 2v, 2h, 4), `apps/web/src/app.js` | `workspace.test.js` (14), `app.test.js` (21, stub DOM) | Implemented + Tested for 1/2/4 state model. Not browser verified. | Missing — `test_multichart_sync_pan` (4 symbols, pan one, all linked advance). | Owner rows 6–8, 12, user-defined grid, link groups, named layout save/restore across devices: absent. Sync is a boolean policy per channel, no link groups. Upstream `frontend/js/modules/render/chart_grid.js` had popup detach + two-way sync (upstream matrix row 20) — not reused. |
| OD-04 Drawing Tools | D08 | `IMPLEMENTED_TESTED` | `packages/chart-core/src/drawings.js` (`DrawingType` 7: trend-line, horizontal-line, vertical-line, rectangle, fibonacci, text, arrow), `apps/web/src/app.js`, `chart-view.js renderDrawings` | `drawings.test.js` (16), `app.test.js` | Implemented + Tested (model). Web rendering defective. | Partially — data-space anchors exist; no named `test_drawing_coordinate_stability` with 5× zoom in a real renderer. | Missing vs owner rows: rays/extended lines, channels, Fib extension/fan/arc/channel/time zones, pitchfork/Gann, regression channel, measured move, risk-reward box, ellipse/triangle/freehand/callout, undo/redo history, export/import, cloud sync. **DEF-A2-002**: horizontal line `createPriceLine({price: null|undefined})` (`chart-view.js:221-223`) never passes the price. **DEF-A2-003**: text uses `window.prompt` (`app.js:386`). |
| OD-05 Indicators | D07 (+D06a) | `IMPLEMENTED_TESTED` | `packages/chart-core/src/indicators.js` (`INDICATOR_CATALOG` 10: SMA, EMA, RSI, ATR, ADX, CCI, WILLIAMS_R, MACD, BOLLINGER, STOCHASTIC), `reference.js` | `indicators.test.js` (15) incl. independent reference for SMA/EMA/ATR/ADX/CCI/W%R | Implemented + Tested for 10 indicators; partial independent reference (no reference for RSI, MACD, Bollinger, Stochastic). | Missing — `test_indicator_<id>_formula_correctness` with constant/rising/falling/zero-volume/missing/extreme fixtures; no pandas-ta/TA-Lib comparison. | Regression vs upstream catalog (14 in `engines/indicator_catalog.py`): OBV, VWAP, New High Rate, Advance/Decline Line not ported. No formula/warm-up/repaint/look-ahead contract fields in the JS catalog (owner "DIFFERENTIATOR" row). No volume profile (upstream `frontend/js/modules/volume_profile.js` exists), no pattern recognition, no market-structure engine (BoS/ChoCh/FVG). No indicator-on-indicator. |
| OD-06 Custom Indicators / Scripting | D06a, D06b | `IMPLEMENTED_TESTED` ×2 | `packages/chart-core/src/indicator-package.js` (`ALLOWED_OPS`, `LIMITS`, `PackageRegistry`); upstream `engines/strategy_dsl/*`, `engines/indicator_manager.py`, `engines/user_indicator_store.py` | `indicator-package.test.js` (11), upstream `test_strategy_dsl_*.py`, `test_user_indicator_*.py` | Implemented + Tested (package core; RSL upstream). No UI editor (Implemented-partial). | Partial — no test literally named `test_indicator_sandbox_isolation` / `test_indicator_resource_budget`; the package core has no network/file surface by construction (op whitelist). | No cloud IDE/autocomplete. Package registry is in-memory. Marketplace 🔶 (owner: future). |
| OD-07 Bar Replay | D14 | `IMPLEMENTED_TESTED` | `packages/chart-core/src/replay.js` (`ReplaySession`, `BACKTRACKABLE`), `apps/web/src/panels.js` (`SPEEDS`) | `replay.test.js` (14), `panels.test.js` (29), `phase3-wiring.test.js` (11) | Implemented + Tested (engine + controller, stub DOM). Not browser verified. | Partial — `no-lookahead.test.js` (5) covers prefix-invariance; no `test_replay_no_lookahead_bar_<N>` asserting indicators + signals + drawings at N. | **STATUS.md says "five speeds"; code has four** (`1x, 2x, 5x, 10x` in `panels.js:31` and `replay.js:42`). Owner row: 9 speeds. No synchronized multi-chart replay, no replay with strategy signals, no save/export replay session. Step-backward with typed refusal exists (owner "DIFFERENTIATOR" row) — keep. |
| OD-08 Alerts and Monitoring | D15 | `PARTIAL` | upstream `domain/governed_alerts.py`, `engines/strategy_alerts.py`, `api/alert_ops.py`, `domain/alert_operations.py` (mounted via `CHART_ROUTERS`) | upstream `test_strategy_alerts_engine.py` | Implemented (upstream engine, API mounted); **no product UI, no product test**; Partial. | Missing — `test_alert_fire_once`, `test_alert_no_fire_on_synthetic_data`. | No price/indicator/drawing alert UI in `apps/web`. No MTF / market-structure alerts. External delivery correctly disabled (gate). Repo label `PARTIAL` is consistent. |
| OD-09 Watchlists and Screener | D16 | `IMPLEMENTED_PARTIALLY_TESTED` | upstream `engines/screener.py`, `engines/filter_dsl.py`, `api/excellent.py` | upstream tests only | Implemented (upstream API mounted); no product watchlist UI → Partial. Repo label overstates. | n/a in visible owner text (no protocol given for D9). | No watchlist panel in `apps/web`. No TSE universe (fixtures only; upstream `data/fixture_universes.py`). No as-of/trust column on screener results in product UI. |
| OD-10 Multi-Timeframe Analysis | D17 | `IMPLEMENTED_TESTED` | `packages/chart-core/src/mtf.js` (`resample`, `alignToBase`, `mtfIndicator`, `alignmentMatrix`, `assertNoLookahead`), `apps/web/src/panels.js` | `mtf.test.js` (7), `no-lookahead.test.js` (5), `panels.test.js` | Implemented + Tested (UTC buckets). | Missing — `test_mtf_daily_ema_consistency` (daily EMA on 15m == EMA on daily). | No session-calendar isolation (owner "must be enforced"). No S/R confluence, swing-structure. |
| OD-11 Strategy Scripting Language | D06b | `IMPLEMENTED_TESTED` | upstream `engines/strategy_dsl/{lexer,parser,types,validator,runtime,versioning,indicator_program}.py` | upstream `test_strategy_dsl_{parser,types,validator,runtime,sandbox,mtf_runtime}.py` | Implemented + Tested **upstream** (reused verbatim). No product editor, no product route executes RSL (`/api/v10/chart/programs` returns `execution: disabled`). | Partial — parser/look-ahead tests exist upstream under other names (`test_rsl_parser_schema`, `test_rsl_lookahead_guard` not by name). | No editor/syntax highlight/diagnostics UI, no visual builder, no NL→RSL (AI gated). Owner: "Pine compatibility ✗ must NOT be claimed" — complied. |
| OD-12 Backtesting | D18 | `IMPLEMENTED_TESTED` | upstream `engines/backtest.py`, `backtest_product.py`, `execution_model.py`, `metrics.py`; product `services/chart_api/backtest_envelope.py` | `tests/product/test_backtest_envelope.py` (20), upstream `test_backtest_*.py`, `test_execution_model.py` | Implemented + Tested (engine + envelope). No product UI. | Partial — no `test_backtest_no_lookahead` / `test_backtest_rejected_trades_logged` by name in product suite; 1e-6 reference comparison on a 1,000-bar fixture not present. | Trust propagation into results exists (`TRUST_CONTRADICTION`). No equity/underwater chart in product UI. |
| OD-13 Walk-Forward and OOS | D19 | `IMPLEMENTED_PARTIALLY_TESTED` | upstream `engines/walk_forward.py`, `engines/holdout.py` | `tests/product/test_walk_forward_reuse.py` (8), upstream `test_walk_forward.py`, `test_holdout.py` | Implemented + Tested (engine). Repo note "Walk-forward efficiency reporting is still not computed" is **stale/inaccurate**: upstream `engines/backtest_product.py:1708-1722` computes `walk_forward_efficiency` (mean OOS Sharpe / mean IS Sharpe); the product layer just does not surface it. | Partial — window separation and reproducibility tested; not by owner names `test_wfo_window_separation` / `test_wfo_reproducibility`. | No product UI / report export. |
| OD-14 Robustness and Risk Analytics | none dedicated (fragments in D18 "risk analytics", D19 "robustness") | — | upstream `engines/backtest_optimizer.py`, `regime_slices.py`, `risk_manager.py`, `domain/evaluation_statistics.py` | upstream `test_backtest_optimizer.py` | Implemented (upstream engines) / Unverified at product level. | No protocol in visible text. | **No repo row**: owner dimension silently merged. Multiple-testing: upstream `backtest_optimizer.py:184` records a Bonferroni note (disclosure, not a correction). Monte Carlo / bootstrap: not found in imported source (grep). Risk-reward box drawing absent. |
| OD-15 AI Chart Analysis | D21 | `IMPLEMENTED_PARTIALLY_TESTED` | `services/chart_api/ai_analysis.py` (refusal seam); upstream `engines/symbol_analyst.py`, `api/analyst_api.py` (deterministic analyst, mounted) | `tests/product/test_ai_analysis.py` (10), upstream `test_symbol_analyst.py` | Product seam Implemented + Tested **as refusal** (`AI2_DISABLED`, `AI2_NO_PROVIDER`). Analysis itself: Owner-gated (LLM) / upstream deterministic analyst not surfaced in web app. | n/a (truncated). | No typed evidence-linked analysis contract in product. Owner rows (Copilot, AI screener, AI alerts, MCP 🔶) not delivered. |
| OD-16 AI Strategy Designer | none (D20 lifecycle is a fragment) | D20 `IMPLEMENTED_TESTED` | `services/chart_api/lifecycle.py` (in-memory `REGISTRY`), upstream `domain/governed_generation.py` | `tests/product/test_lifecycle.py` (21), `test_product_routes.py` (16) | Lifecycle Implemented + Tested; designer workflow Not implemented; generation Owner-gated (AI2/LLM). | Rows missing from record. | **No repo row**. Lifecycle registry is in-memory (lost on restart). `author`/`actor` are request-body strings with no authentication (DEF-A2-006) — "self-approval refused" is bypassable by sending a different name. |
| OD-17 AI Research Loop and Research Memory | D21 (fragment) | `IMPLEMENTED_PARTIALLY_TESTED` | upstream `domain/research_memory*.py`, `data/research_memory_sqlite.py`, `api/research_memory_api.py` (imported, **not** mounted in `CHART_ROUTERS`), `domain/g2_gate.py`, `domain/run_governance.py` | none in product suite | Unverified at product level; AI-2 Owner-gated (G2). | Rows missing. | **No repo row.** Research loop/multi-agent runtime intentionally excluded (`FORBIDDEN_MODULES`). |
| OD-18 Mobile Usability (Android) | D23 | `BLOCKED` | none in repo (upstream `android-app/README.md` + `capacitor.config.json` were **not** imported) | none | Blocked (no Android SDK/JDK/emulator in env; directive requires real app). | Rows missing. | Label consistent. |
| OD-19 Desktop Usability (Windows) | D22 (+D10) | `BLOCKED` / D10 `NOT_IMPLEMENTED` | upstream `electron/main.js`, `backend_service.js`, `package.json` (imported, not adapted) | none in product suite | Blocked (no Windows host). Upstream built unsigned NSIS installer in CI (shekar-saham run `43565027016`, 7a41563) — evidence for the upstream website shell, **not** for RADAR CHART. | Rows missing. | Label consistent; nuance: a Windows CI runner (GitHub-hosted) could build an unsigned artifact without a local Windows host once push access exists (owner H-05). |
| OD-20 Performance | D24 (fragment) | `PARTIAL` | `scripts/bench_chart_api.py`, `packages/chart-core/test/perf.test.js`, `docs/benchmark/latency.json`, `RESULTS.md` | `perf.test.js` (5) | Provisional (120 samples, API + core, no browser render, no 40k-bar render measurement in a browser). | Rows missing. | Merged with security+competitive in one repo row — split required. |
| OD-21 Security | D24 (fragment), D12 | `PARTIAL` | `services/chart_api/governance.py`, `scripts/check_governance.py`, `app.py` (CORS, headers) | `tests/governance/test_gate_scanner.py` (12), `test_independence.py` (6) | Gates: Implemented + Tested + CI verified. AuthN/AuthZ: **Not implemented** on any `/api/*` route (64 paths/69 ops, none authenticated). | Rows missing. | **No repo row of its own.** No threat model, no rate limit on product routes, CSRF n/a (no cookies) but CORS allows all methods. |
| OD-22 Persian and Iran-Market Support | **none** | — | `apps/web/src/ui-state.js` (fa/en strings, RTL), `packages/chart-core/src/trust.js` (`TRUST_LABELS_FA`), upstream `domain/instrument_master.py`, `market_session.py` | `ui-state.test.js` (17) | RTL strings Implemented + Tested (stub DOM). Jalali, TSE/IFB calendars, دامنه نوسان, حقیقی/حقوقی, Persian digits/search: **Not implemented** in product. | Rows missing. | **Owner dimension has no repo row at all** — most serious numbering gap. Upstream contains Iran-market data hooks (`filter_dsl.py` حقیقی fields, `mock_market.py`) but no Jalali anywhere (grep of upstream: 0 hits). |
| OD-23 Reliability and Data Integrity | D12 (trust), D11 (workspace recovery) | `IMPLEMENTED_TESTED` | `services/chart_api/trust.py`, `packages/chart-core/src/trust.js`, upstream `engines/data_quality.py`, `universe_data_quality.py`, `api/data_quality_api.py` | `tests/product/test_trust_rules.py` (5), `trust.test.js` (6), `workspace.test.js` | Trust rules Implemented + Tested + CI verified. Freshness/staleness, duplicate/malformed/corrupted-artifact tests at product level: partial. | Rows missing. | Lifecycle/package registries in-memory; no backup/restore. |
| OD-24 Import, Export and Research Artifacts | D13 | `IMPLEMENTED_PARTIALLY_TESTED` | `packages/chart-core/src/data/adapter.js` (`CsvImportAdapter`), `workspace.js serializeWorkspace/parseWorkspace`, `backtest_envelope.py` | `adapter.test.js` (8), `app.test.js` (malformed CSV) | CSV import Implemented + Tested; workspace/drawing/replay export UI Not implemented; SHA-256 manifests only for backtest envelope. | Rows missing. | Label consistent. |

### Repository rows with no owner dimension of their own

| Repo ID | Repo title | Where it belongs in the owner scheme |
| --- | --- | --- |
| D05 | Scaling, zoom, pan, crosshair, axes, historical navigation | Cross-cutting: OD-01/OD-03 usability and OD-20 performance. Repo label `PARTIAL` is correct (no browser test). |
| D12 | Trust and data-provenance layer | OD-23. |
| D20 | Strategy lifecycle governance | OD-16 (and OD-11). |
| D24 | Security, performance and competitive benchmark | Split into OD-20, OD-21; competitive evidence → `COMPETITIVE.md`. |

## 3. Mismatches that must be corrected in `STATUS.md` (handed to the integrator)

| # | Finding | Evidence | Required correction |
| --- | --- | --- | --- |
| M-01 | Repo D-IDs ≠ owner dimensions | §0, §2 | Add an `OD` column to `STATUS.md`; report by OD. Done for this branch in the STATUS reconciliation commit (labels unchanged, history kept). |
| M-02 | "five speeds" in STATUS D14 | `apps/web/src/panels.js:31` lists 4 | Correct to four. |
| M-03 | OD-22 Persian/Iran-market has no row | §2 | New row; status Not implemented except RTL strings. |
| M-04 | OD-14, OD-16, OD-17, OD-21 merged into other rows | §2 | Separate rows. |
| M-05 | `IMPLEMENTED_TESTED` for D01/D08/D09/D14/D17 although the web app does not render in a real browser (DEF-A6-001) | Charter wave-0 finding; `chart-view.js:153` calls `addSeries` on LWC v4.2.0 | Annotate: data-layer tested; browser verification pending. Agent 2 does not downgrade labels unilaterally (rule 1 of STATUS §5 concerns upgrades), but the annotation is mandatory per directive B2. |
| M-06 | D16 `IMPLEMENTED_PARTIALLY_TESTED` with no product watchlist UI | `apps/web/src` has no watchlist | Annotate "API only (upstream)". |
| M-07 | HANDOFF counts 132/87 and "combined 963" | Re-run: chart-core 131, web 86, pytest 965 passed + 2 skipped | Record measured numbers. |
| M-08 | Status vocabulary (three competing sets) | §0 point 2 | Owner decision OD-Q1. |

## 4. Owner questions raised by this mapping

| ID | Question |
| --- | --- |
| OD-Q1 | Which status vocabulary is canonical: the 12-08 nine (`IMPLEMENTED … BLOCKED`), the repo's reconstructed nine, or the 12-11 Part J eight? Agent 2 recommends Part J (latest). |
| OD-Q2 | Please re-supply the full "Competitive Benchmark Matrix v1.0.0" file: the project record holds only lines L1–L264 (through part of Dimension 15). Dimensions 15–24 row tables and their measurement protocols are missing. |
| OD-Q3 | Owner matrix row "Custom derived chart types (e.g., 10R/100R/1000R range bars)": confirm that r is in **absolute price units** as in upstream `build_range_bars` (not ticks/points/percent), and whether the 5m→1m base fallback is part of the semantics or an implementation detail. |

## Appendix A — Owner matrix v1.0.0, verbatim as preserved in the project record

Source: `files/uploads/2026-11-17_رادار-بورس-3-9a0cddaddc8e.md` lines 17485–17748 (project workspace, not in Git). Extract SHA-256: `7e72cc5464532d02c7c5e146137bb97967f5d1349b25bd943610dc85ec8cc8c6`. The text ends mid-row; the truncation is in the original record, not introduced here.

```text
[L1] RADAR CHART — Competitive Benchmark Matrix
[L2] Version: 1.0.0 — 2026-12-08
[L3] Prepared for: AI coding agent (Phase 0 / PHASE 26 of the Master Product Build Directive)
[L4] Scope: Public, lawful observation of TradingView and Faraz Chart feature sets; no proprietary code examined.
[L5] Purpose: Establish a versioned, evidence-grounded baseline against which RADAR CHART's implementation status can be measured, dimension by dimension. RADAR CHART may claim superiority on a dimension only after a repeatable, documented benchmark confirms it.

[L7] How to read this document

[L9] Each row covers one benchmark dimension drawn from Section 26 of the directive.

[L11] Status symbols used for RADAR CHART target:
[L12] • ✅ Fully specified in the directive; must be delivered.
[L13] • 🔶 Partially specified; needs design decision before coding.
[L14] • 🔲 Not in directive scope; noted for awareness only.

[L16] Evidence symbols for TradingView / Faraz:
[L17] • ✔ Confirmed from official public source (cited).
[L18] • ✗ Not offered / not found on official public source.
[L19] • ~ Partial / limited / plan-gated.
[L20] • ? Not publicly documented; needs manual verification.

[L22] Agent instruction: Before marking a RADAR CHART cell as IMPLEMENTED, run the specific verification test listed in the "Measurement protocol" column.

[L24] Dimension 1 — Chart Types

[L26] Chart type	TradingView	Faraz Chart	RADAR CHART target
[L27] Candlestick	✔ [TV-F]	✔ [FZ-H]	✅
[L28] OHLC bars	✔ [TV-F]	?	✅
[L29] Line	✔ [TV-F]	✔ [FZ-H]	✅
[L30] Area / HLC area	✔ [TV-F]	?	✅
[L31] Baseline	✔ [TV-F]	?	✅
[L32] Heikin-Ashi	✔ [TV-F]	✔ [FZ-H]	✅
[L33] Hollow candles	✔ [TV-F]	?	✅
[L34] Volume candles	✔ [TV-P] (Essential+)	?	✅
[L35] Renko	✔ [TV-F]	?	✅
[L36] Range bars	✔ [TV-P] (Essential+)	?	✅
[L37] Kagi	✔ [TV-F]	?	✅
[L38] Point and Figure	✔ [TV-F]	?	✅
[L39] Line Break	✔ [TV-F]	?	✅
[L40] Step line / Line with markers / Columns / High-low	✔ [TV-F]	?	✅
[L41] Custom derived chart types (e.g., 10R/100R/1000R range bars)	✗	✗	✅ DIFFERENTIATOR

[L43] Sources: [TV-F] = tradingview.com/features (scraped 2026-12-08). [TV-P] = tradingview.com/pricing (scraped 2026-12-08). [FZ-H] = faraz.io homepage (scraped 2026-12-08).

[L45] Measurement protocol (agent): For each chart type, load a known OHLCV fixture, construct the chart, assert pixel-independent output equals the reference implementation output. Add a test named test_chart_type_<name> in /tests/chart_engine/.

[L47] Dimension 2 — Timeframes

[L49] Timeframe class	TradingView	Faraz Chart	RADAR CHART target
[L50] Standard intraday (1m – 12h)	✔ [TV-P]	✔ [FZ-H]	✅
[L51] Daily / Weekly / Monthly	✔ [TV-P]	✔ [FZ-H]	✅
[L52] Custom minute/hour/day/week/month intervals	✔ [TV-P] (Essential+)	?	✅
[L53] Predefined second intervals	✔ [TV-P] (Essential+)	?	✅
[L54] Custom second intervals	✔ [TV-P] (Essential+)	?	✅
[L55] Tick-based intervals	✔ [TV-P] (Essential+)	?	✅
[L56] Custom range bars	✔ [TV-P] (Essential+)	?	✅
[L57] Volume bars	?	?	✅
[L58] Quarterly	~ (available via monthly aggregation)	?	🔶 (define construction algorithm first)
[L59] 10R / 100R / 1000R (RADAR-defined range bars)	✗	✗	✅ DIFFERENTIATOR

[L61] Measurement protocol (agent): For each timeframe, aggregate a known tick fixture, assert bar counts and OHLCV values match the reference formula. Test: test_timeframe_aggregation_<tf>. Ensure no silent mixing of time-based and price-based bars (test_no_mixed_bar_modes).

[L63] Dimension 3 — Multi-Chart Layouts

[L65] Layout	TradingView	Faraz Chart	RADAR CHART target
[L66] Single chart	✔	✔ [FZ-H]	✅
[L67] 2-chart layout	✔	✔ [FZ-P] (Classic: 8, Pro: 16 simultaneous)	✅
[L68] 3–4 chart layouts	✔	✔ [FZ-P]	✅
[L69] 6–8 chart layouts	✔	~ (up to 16 on Pro) [FZ-P]	✅
[L70] 12-chart layout	~ (Ultimate: 16 charts per tab) [TV-P]	?	✅
[L71] User-defined grid layouts	✔	?	✅
[L72] Synchronized time axis	✔	~ (Multi-Chart Bar Replay sync confirmed) [FZ-P]	✅
[L73] Synchronized crosshair	✔	?	✅
[L74] Chart linking groups	✔	?	✅
[L75] Independent symbol/timeframe per pane	✔	✔ [FZ-H]	✅
[L76] Named layout save / restore across devices	✔	?	✅

[L78] Sources: [FZ-P] = faraz.io/plans (scraped 2026-12-08).

[L80] Measurement protocol (agent): Instantiate a 4-chart workspace with 4 different symbols, pan one chart, assert all linked charts advance to the same time offset. Test: test_multichart_sync_pan.

[L82] Dimension 4 — Drawing Tools

[L84] Category	TradingView	Faraz Chart	RADAR CHART target
[L85] Basic lines (trend, ray, extended, horizontal, vertical, channel)	✔ (110+ smart drawing tools) [TV-F]	✔ [FZ-H] ("professional analytical tools")	✅
[L86] Fibonacci suite (retracement, extension, fan, arc, channel, TZs)	✔ [TV-F]	?	✅
[L87] Pitchfork / Schiff / Modified Schiff / Gann	✔ [TV-F]	?	✅
[L88] Regression channel / Measured move / Risk-reward box	✔ [TV-F]	?	✅
[L89] Shapes (rectangle, ellipse, triangle, freehand, arrow, text, callout)	✔ [TV-F]	?	✅
[L90] Pattern annotations (manual, non-AI)	✔ (manual markup)	?	✅
[L91] Drawing persistence per symbol/timeframe/workspace	✔	?	✅
[L92] Drawing cloud sync across devices	✔	?	✅
[L93] Drawing version history / undo-redo	✔	?	✅
[L94] Drawing export / import	✔	?	✅
[L95] Stable coordinate semantics (not screen pixels)	✔	?	✅ must be enforced

[L97] Measurement protocol (agent): Draw a trendline at bar[N], price[P]. Change zoom 5×. Assert the anchor is still at bar[N], price[P] in data coordinates. Test: test_drawing_coordinate_stability.

[L99] Dimension 5 — Indicators

[L101] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L102] Built-in indicator count	400+ [TV-F]	? (not publicly listed)	✅ — full catalog from §6.1–6.2 of directive
[L103] Indicator-on-indicator	✔ [TV-P] (Essential+)	?	✅
[L104] Multi-pane layout (RSI/MACD in separate panes)	✔	?	✅
[L105] Volume Profile (session, visible range, fixed range)	✔ [TV-P] (Essential+)	?	✅
[L106] Volume Footprint / Time Price Opportunity	✔ [TV-F]	?	✅
[L107] Auto candlestick pattern recognition	✔ [TV-P] (Essential+)	?	✅
[L108] Auto chart pattern recognition	✔ [TV-P] (Essential+)	?	✅
[L109] Market structure engine (BoS, ChoCh, FVG, order blocks)	~ (community scripts only)	?	✅ built-in DIFFERENTIATOR
[L110] Public community indicator library	✔ (100,000+) [TV-F]	✗	~ (future marketplace scope)
[L111] Indicator mathematical contracts (formula, warm-up, repainting declared)	✗ (not formally published)	✗	✅ DIFFERENTIATOR
[L112] Independent reference validation for each indicator	✗	✗	✅ DIFFERENTIATOR

[L114] Measurement protocol (agent): For every indicator in the catalog, run test_indicator_<id>_formula_correctness with fixtures: constant series, rising, falling, zero-volume, missing bars, extreme values. Compare against an independent reference (e.g., pandas-ta or TA-Lib output for standard indicators).

[L116] Dimension 6 — Custom Indicators / Scripting

[L118] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L119] Scripting language	Pine Script (proprietary) [TV-F]	✗	RSL (RADAR Strategy Language) — not claiming Pine compatibility
[L120] Cloud IDE / autocomplete / version control	✔ [TV-F]	✗	✅
[L121] JSON-metadata indicator packages	✗	✗	✅
[L122] Sandboxed execution (no arbitrary eval/exec)	~ (Pine is sandboxed but not open-spec)	✗	✅ DIFFERENTIATOR
[L123] Formal resource limits declared per indicator	✗	✗	✅ DIFFERENTIATOR
[L124] Repaint / look-ahead declarations required	✗ (advisory only)	✗	✅ DIFFERENTIATOR
[L125] Indicator marketplace with review/trust pipeline	✔ (Pine community)	✗	🔶 future phase

[L127] Measurement protocol (agent): Load a user-supplied indicator package. Assert it cannot call arbitrary network endpoints, file I/O or OS APIs. Test: test_indicator_sandbox_isolation. Assert resource limits are enforced: test_indicator_resource_budget.

[L129] Dimension 7 — Bar Replay

[L131] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L132] Bar replay (time bars)	✔ [TV-P] (Essential+)	✔ [FZ-H]	✅
[L133] 9 replay speeds	✔ [TV-F]	✔ [FZ-H] ("9 speeds")	✅
[L134] Step-by-step (bar-by-bar)	✔ [TV-F]	✔ [FZ-H]	✅
[L135] Autoplay	✔ [TV-F]	✔ [FZ-H]	✅
[L136] Synchronized multi-chart replay	✔ [TV-F]	✔ [FZ-P]	✅
[L137] Replay with indicators	✔ [TV-F]	~ (implied by bar replay)	✅
[L138] Replay with drawings	✔ [TV-F]	?	✅
[L139] Replay with strategy signals	✔ (Pine strategies)	✗	✅
[L140] Step backward	✗ (not supported in TV)	✗	✅ DIFFERENTIATOR (where deterministic reconstruction permits)
[L141] Save / export replay session	✗	✗	✅ DIFFERENTIATOR
[L142] No future-bar leakage guarantee (provable)	~ (not formally published)	~	✅ DIFFERENTIATOR
[L143] Replay on Range / Volume / Renko bars	~ (Range bars: yes; Volume/Renko: limited)	?	✅

[L145] Measurement protocol (agent): Run replay to bar N. Assert that indicator values, strategy signals and drawings reflect only bars 0…N. Assert that bar N+1 is not visible in any output. Test: test_replay_no_lookahead_bar_<N>.

[L147] Dimension 8 — Alerts and Monitoring

[L149] Dimension	TradingView (Premium plan)	Faraz Chart (Pro plan)	RADAR CHART target
[L150] Price alerts	400 [TV-P]	1,000 [FZ-F]	✅
[L151] Technical / indicator alerts	400 [TV-P]	10 indicator alerts [FZ-F]	✅
[L152] Multi-condition alerts (up to 5 conditions)	✔ [TV-F]	?	✅
[L153] Drawing-level alerts	✔ [TV-F]	?	✅
[L154] Strategy signal alerts	✔ [TV-F]	✗	✅
[L155] Watchlist alerts	2 (Premium), 15 (Ultimate) [TV-P]	?	✅
[L156] Multi-timeframe confirmation alerts	✗ (custom Pine workaround only)	✗	✅ DIFFERENTIATOR
[L157] Market structure alerts (BoS, ChoCh, etc.)	✗ (community scripts)	✗	✅ DIFFERENTIATOR
[L158] Alert expiration / cooldown / snooze	✔	?	✅
[L159] Delivery: in-app, desktop, mobile push	✔ [TV-F]	✔ [FZ-F] (SMS, Telegram bot, push, in-app)	✅
[L160] Delivery: SMS	✗	✔ [FZ-F]	🔶 (requires separate authorization per §27)
[L161] Delivery: Telegram bot	✗ (webhooks available)	✔ [FZ-F]	🔶 (requires authorization per §27)
[L162] Alert audit trail	✗	✗	✅ DIFFERENTIATOR
[L163] Data-quality / trust alerts	✗	✗	✅ DIFFERENTIATOR

[L165] Sources: [FZ-F] = faraz.io/features (scraped 2026-12-08).

[L167] Measurement protocol (agent): Create a price alert at price P for symbol S. Drive a synthetic data feed past P. Assert the alert fires exactly once. Assert no alert fires when synthetic data is used but trust level is SYNTHETIC_OR_PAPER. Test: test_alert_fire_once and test_alert_no_fire_on_synthetic_data.

[L169] Dimension 9 — Watchlists and Screener

[L171] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L172] Multiple watchlists	✔	✔ [FZ-F] ("دیده‌بان بازار")	✅
[L173] Watchlist folders / tags	✔	?	✅
[L174] Screener: Stock / ETF / Crypto	✔ (70+ exchanges, 400+ filter fields) [TV-F]	~ (market watchboard; screener not confirmed)	✅
[L175] Screener: Bond	✔ [TV-P] (Essential+)	✗	✅
[L176] Screener: Custom DSL conditions	✔ (Pine Screener)	✗	✅ (RSL-based screener)
[L177] Screener: Technical conditions / market structure	✔ (via Pine Screener)	?	✅
[L178] Screener: Multi-timeframe conditions	✔ (via Pine)	✗	✅
[L179] Screener: Fundamental conditions	✔ [TV-F]	?	✅
[L180] Data-trust and as-of time on screener results	✗	✗	✅ DIFFERENTIATOR
[L181] Tehran Stock Exchange universe in screener	✗ (TSE not in TV)	✔ [FZ-A]	✅ DIFFERENTIATOR

[L183] Sources: [FZ-A] = faraz.io/about (scraped 2026-12-08) — TSE, commodity exchange, digital assets listed.

[L185] Dimension 10 — Multi-Timeframe Analysis

[L187] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L188] MTF indicator references in scripts	✔ (Pine request.security)	✗	✅ (RSL MTF references)
[L189] Built-in MTF summary panel	✗	✗	✅ DIFFERENTIATOR
[L190] Trend alignment / disagreement matrix	✗	✗	✅ DIFFERENTIATOR
[L191] MTF swing structure display	✗ (community scripts)	✗	✅ DIFFERENTIATOR
[L192] MTF support/resistance confluence	✗	✗	✅ DIFFERENTIATOR
[L193] Historical cutoff preserved per timeframe	~ (not formally published)	?	✅ must be enforced
[L194] Session calendar isolation across timeframes	~	?	✅ must be enforced

[L196] Measurement protocol (agent): Compute a daily EMA on a 15-minute chart using MTF reference. Assert the daily EMA value at bar T is identical to computing it directly on the daily series at that date. Test: test_mtf_daily_ema_consistency.

[L198] Dimension 11 — Strategy Scripting Language

[L200] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L201] Scripting language	Pine Script v6	✗	RSL-1.0.0 (existing; audit and extend)
[L202] Grammar: entries, exits, filters, risk rules	✔	✗	✅
[L203] Grammar: MTF references	✔	✗	✅
[L204] Grammar: typed expressions	✔	✗	✅
[L205] Grammar: look-ahead protection (enforced)	~ (advisory barmerge.lookahead)	✗	✅ DIFFERENTIATOR (enforced, not advisory)
[L206] Grammar: resource budget enforcement	✗	✗	✅ DIFFERENTIATOR
[L207] Visual no-code strategy builder	✗ (Pine only)	✗	✅ DIFFERENTIATOR
[L208] Natural-language → strategy (AI → RSL)	✗	✗	✅ MAJOR DIFFERENTIATOR
[L209] Persian natural-language strategy input	✗	✗	✅ MAJOR DIFFERENTIATOR
[L210] Strategy versioning and diff	✔ (Pine version control)	✗	✅
[L211] Pine compatibility claimed	✔ (Pine is Pine)	—	✗ must NOT be claimed

[L213] Measurement protocol (agent): Parse a known RSL strategy. Assert the AST matches the reference schema. Run the type checker. Assert look-ahead violation in a strategy using Ref(close, -1) on the entry bar is rejected. Test: test_rsl_parser_schema, test_rsl_lookahead_guard.

[L215] Dimension 12 — Backtesting

[L217] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L218] Strategy Tester (basic metrics)	✔ [TV-F]	✗	✅
[L219] Deep backtesting (bar magnifier, tick-resolution)	✔ [TV-F] ("deep testing mode")	✗	✅
[L220] Execution model: next-bar fill, spread, commission	✔	✗	✅
[L221] Sharpe / Sortino / Calmar / Profit Factor / Expectancy	~ (Sharpe in TV; others via scripts)	✗	✅
[L222] Equity curve / underwater curve / monthly P&L	✔ [TV-F]	✗	✅
[L223] Benchmark comparison	✔	✗	✅
[L224] Downloadable report (CSV/spreadsheet)	✔ [TV-F]	✗	✅
[L225] Shareable performance report	✔ [TV-F]	✗	✅
[L226] Look-ahead bias protection (formally enforced)	~ (advisory)	✗	✅ DIFFERENTIATOR
[L227] Data trust propagated through backtest result	✗	✗	✅ DIFFERENTIATOR
[L228] Rejected trades recorded (not silently dropped)	✗	✗	✅ DIFFERENTIATOR
[L229] Sample-size / applicability disclosures on metrics	✗	✗	✅ DIFFERENTIATOR

[L231] Measurement protocol (agent): Run a known strategy on a fixture with 1,000 bars. Assert total return, win rate, max drawdown, Sharpe match reference values within 1e-6. Assert no future bar is used in signal generation (test_backtest_no_lookahead). Assert rejected trades appear in output with reason codes (test_backtest_rejected_trades_logged).

[L233] Dimension 13 — Walk-Forward and Out-of-Sample Evaluation

[L235] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L236] Walk-forward optimization	✗ (not in TV; external tools only)	✗	✅ MAJOR DIFFERENTIATOR
[L237] Rolling / expanding windows	✗	✗	✅
[L238] Fold-level and aggregated results	✗	✗	✅
[L239] Parameter stability analysis across folds	✗	✗	✅
[L240] Holdout / out-of-sample reporting	✗	✗	✅ MAJOR DIFFERENTIATOR
[L241] Train/test strict separation enforced	✗	✗	✅ must be enforced

[L243] Measurement protocol (agent): Run a 5-fold WFO on a known strategy/dataset. Assert the test window for fold K does not overlap any training window. Assert results are reproducible with the same seed. Test: test_wfo_window_separation, test_wfo_reproducibility.

[L245] Dimension 14 — Robustness and Risk Analytics

[L247] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L248] Parameter sensitivity analysis	✗	✗	✅ DIFFERENTIATOR
[L249] Monte Carlo trade-sequence analysis	✗	✗	✅ DIFFERENTIATOR
[L250] Bootstrap analysis	✗	✗	✅ DIFFERENTIATOR
[L251] Multiple-testing accounting	✗	✗	✅ DIFFERENTIATOR
[L252] Regime-conditioned results	✗	✗	✅ DIFFERENTIATOR
[L253] Spread / slippage sensitivity	~ (manual parameter change)	✗	✅
[L254] Portfolio / position sizing analytics	~ (basic)	✗	✅
[L255] Risk/reward box drawing	✔	?	✅

[L257] Dimension 15 — AI Chart Analysis

[L259] Dimension	TradingView	Faraz Chart	RADAR CHART target
[L260] AI Copilot (chart Q&A)	✔ (Ultimate plan; paid add-on on lower plans) [TV-P]	✗	✅
[L261] AI Screener	✔ (all paid plans, usage-limited) [TV-P]	✗	✅
[L262] AI alert generation	✔ (all paid plans, usage-limited) [TV-P]	✗	✅
[L263] MCP server integration	✔ (all paid plans, request-limited) [TV-P]	✗	🔶 (evaluate in Phase 4)
[L264] Structured market-context input (not raw LLM access)	✗ (TV A
```
