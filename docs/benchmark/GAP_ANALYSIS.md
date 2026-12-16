# GAP ANALYSIS — per owner dimension (OD-01…OD-24)

| Field | Value |
| --- | --- |
| Version | 1.0.0 — 2026-12-12 (Asia/Tehran) |
| Author | Agent 2 |
| Tree | `2ca488f` (product code identical to `main` `f4728c6`) |
| Inputs | `OWNER_MATRIX_MAPPING.md` (owner rows and repo evidence), `REPOSITORY_FORENSICS.md` (DEF-xxx), `UPSTREAM_TRACEABILITY.md` (U-xx), `COMPETITIVE.md` (competitor evidence, accessed 2026-12-12) |
| Task IDs | `docs/execution/MASTER_TASK_REGISTER.md` (T-xxx), dependencies in `docs/execution/DEPENDENCY_GRAPH.md` |

> **Stale-count notice (2026-12-17, Agent 2).** The RADAR figures in this file describe tree `2ca488f` and are kept as that baseline. They are **not** current. Code truth at the published checkpoint `717abe6` (`docs/benchmark/FEATURE_INVENTORY.md`): replay speeds 4 → **9**; layouts 4 (1/2v/2h/4) → **9** (1, 2v, 2h, 3, 4, 6, 8, 12, 16); drawing types 7 → **17**; UI chart types 7 render styles → **13** (8 styles + 5 derived); indicators 10 → **65 specs** (64 implemented + 1 owner-gated) in chart-core and `/v1/indicators`, of which the web indicator dialog offers **10**; DEF-A6-001 (no browser rendering) is fixed. Statuses: canonical labels are in `STATUS.md` §1; "Part J" words used here map per `STATUS.md` §1a.

Reading rule: "Today" states what exists on `2ca488f` in Part J vocabulary. "Gap" lists owner-matrix rows (verbatim row names where the owner text is available, i.e. OD-01…OD-15) or directive Part D requirements (OD-16…OD-24, because the owner rows for those are missing from the record — OD-Q2). Every task has an acceptance test in the register; the key test is repeated here. No dimension is declared complete in this document.

Cross-cutting blocker for every UI-facing dimension: **DEF-A6-001** (the web app does not render in a real browser). Until T-010 passes its E2E test, no OD-01/03/04/05/07/10 item can be "Browser-device verified".

## OD-01 Chart Types
- **Today:** 7 render styles + 7 sequence constructions in `packages/chart-core/src/constructions.js` — Implemented + Tested (unit); web rendering broken (DEF-A6-001).
- **Gap (owner rows):** Baseline; Area/HLC area (HLC area missing); Step line / Line with markers / Columns / High-low; Volume candles as real encoding; "Custom derived chart types (e.g., 10R/100R/1000R range bars)" — semantics diverge from the original (DEF-A2-008); owner protocol `test_chart_type_<name>` absent.
- **Tasks:** T-010, T-020, T-021, T-022, T-023.
- **Key acceptance:** JS range bars equal upstream `build_range_bars` bar-for-bar on golden fixtures; E2E pixel assertion per chart type.

## OD-02 Timeframes
- **Today:** catalog s/m/h/D/W/M + T/R/V parsed and bucketed in UTC — Implemented + Tested; fixture adapter ignores timeframe (DEF-A2-004) so the UI mislabels data.
- **Gap:** "Custom minute/hour/day/week/month intervals" (parser supports arbitrary N but picker fixed); "Tick-based intervals" from real tick fixture tests; "Quarterly 🔶"; session/market calendar and Jalali navigation (directive D2); native/resampled labels.
- **Tasks:** T-011, T-024, T-025, T-041, T-042, T-043.
- **Key acceptance:** `getSeries('1m')` spacing 60 s; `test_timeframe_aggregation_<tf>`, `test_no_mixed_bar_modes`.

## OD-03 Multi-Chart Layouts
- **Today:** 1/2v/2h/4 with boolean sync policy — Implemented + Tested (stub DOM).
- **Gap:** "6–8 chart layouts", "12-chart layout", "User-defined grid layouts", "Chart linking groups", "Named layout save / restore across devices", detachable windows (directive D3), synchronized replay. Competitors: Faraz up to 8 (Classic) / 16 (Pro); TradingView up to 16 per tab on top tier (see `COMPETITIVE.md`).
- **Tasks:** T-036, T-037, T-038, T-039, T-051, T-063.
- **Key acceptance:** `test_multichart_sync_pan` in a real browser.

## OD-04 Drawing Tools
- **Today:** 7 types (trend, horizontal, vertical, rectangle, Fibonacci retracement, text, arrow) with data-space anchors — Implemented + Tested (model); horizontal line price bug (DEF-A2-002); `window.prompt` text (DEF-A2-003).
- **Gap:** "Basic lines (… ray, extended, … channel)"; "Fibonacci suite (… extension, fan, arc, channel, TZs)"; "Pitchfork / Schiff / Gann"; "Regression channel / Measured move / Risk-reward box"; "Shapes (… ellipse, triangle, freehand, … callout)"; "Drawing version history / undo-redo"; "Drawing export / import"; "Drawing cloud sync" (needs account model — OD-Q5); "Stable coordinate semantics" browser proof.
- **Tasks:** T-030, T-031, T-032, T-033, T-034, T-035, T-064.
- **Key acceptance:** `test_drawing_coordinate_stability` (5× zoom) in real browser.

## OD-05 Indicators
- **Today:** 10 indicators with partial independent references — Implemented + Tested.
- **Gap:** "Built-in indicator count" (owner target = full catalog; upstream had 14 — OBV, VWAP, New High Rate, A/D missing: DEF-A2-013); "Indicator-on-indicator"; "Multi-pane layout" (broken in browser); "Volume Profile"; "Auto candlestick / chart pattern recognition"; "Market structure engine (BoS, ChoCh, FVG, order blocks)"; "Indicator mathematical contracts"; "Independent reference validation for each indicator".
- **Tasks:** T-026, T-027, T-028, T-029, T-061, T-062.
- **Key acceptance:** `test_indicator_<id>_formula_correctness` on the six owner fixtures for every catalog entry; contract-schema test rejects incomplete entries.

## OD-06 Custom Indicators / Scripting
- **Today:** declarative package core (op whitelist, limits, registry) — Implemented + Tested; in-memory registry; no UI editor.
- **Gap:** "Cloud IDE / autocomplete / version control"; package persistence/export; schema unification with upstream `indicator_manager.py` (U-10); named owner tests `test_indicator_sandbox_isolation`, `test_indicator_resource_budget`.
- **Tasks:** T-014, T-027, T-034 (export pattern), T-070.
- **Key acceptance:** package cannot reach network/file/OS (test enumerates op surface); budget exceed → typed refusal.

## OD-07 Bar Replay
- **Today:** engine + controller, 4 speeds, step-back refusal for non-backtrackable constructions — Implemented + Tested (stub DOM). STATUS "five speeds" is wrong (DEF-A2-011).
- **Gap:** "9 replay speeds"; "Synchronized multi-chart replay"; "Replay with drawings" / "with strategy signals"; "Save / export replay session"; "No future-bar leakage guarantee (provable)" — partial (prefix-invariance tests exist); "Replay on Range / Volume / Renko bars".
- **Tasks:** T-050, T-051, T-052, T-053.
- **Key acceptance:** `test_replay_no_lookahead_bar_<N>` across indicators, drawings, signals.

## OD-08 Alerts and Monitoring
- **Today:** upstream governed alert engine and `/api/alerts/*` mounted — Implemented (API), no product UI, no product test; external delivery correctly gated.
- **Gap:** "Price alerts", "Technical / indicator alerts", "Drawing-level alerts", "Multi-timeframe confirmation alerts", "Market structure alerts", "Alert expiration / cooldown / snooze", "Alert audit trail" surfaced; owner tests `test_alert_fire_once`, `test_alert_no_fire_on_synthetic_data`. SMS/Telegram 🔶 remain owner-authorized only.
- **Tasks:** T-056, T-057, T-058.
- **Key acceptance:** synthetic feed crosses P → exactly one in-app alert + audit record; `EXTERNAL_NOTIFICATIONS_ENABLED=0` asserted.

## OD-09 Watchlists and Screener
- **Today:** screener + filter DSL via upstream API only; no watchlist in product UI.
- **Gap:** "Multiple watchlists", "Watchlist folders / tags", screener conditions (technical, MTF, fundamental), "Data-trust and as-of time on screener results", "Tehran Stock Exchange universe in screener" (fixtures only — no claim of coverage, OD-Q4).
- **Tasks:** T-044, T-047, T-059, T-060.
- **Key acceptance:** E2E watchlist persists across reload; every screener row shows as-of + trust.

## OD-10 Multi-Timeframe Analysis
- **Today:** resample/align/alignment matrix/no-lookahead — Implemented + Tested (UTC).
- **Gap:** "Built-in MTF summary panel" in real browser; "Trend alignment / disagreement matrix" UI; "MTF swing structure"; "MTF support/resistance confluence"; "Session calendar isolation across timeframes"; owner test `test_mtf_daily_ema_consistency`.
- **Tasks:** T-054, T-055, T-061.
- **Key acceptance:** daily EMA on 15m equals direct daily EMA on every date.

## OD-11 Strategy Scripting Language
- **Today:** RSL-1.0.0 engine upstream (parser/types/validator/runtime/sandbox) — Implemented + Tested upstream + CI verified (migrated suite); no product editor; product route lists programs with `execution: disabled`.
- **Gap:** editor with highlighting/diagnostics; "Visual no-code strategy builder"; "Natural-language → strategy" and "Persian natural-language strategy input" (AI, gated); "Strategy versioning and diff" UI. Pine compatibility must not be claimed (complied).
- **Tasks:** T-070, T-095.
- **Key acceptance:** invalid program → diagnostic at line/col, never executed.

## OD-12 Backtesting
- **Today:** upstream engine + execution model + product reproducibility envelope — Implemented + Tested.
- **Gap:** product report UI (equity/underwater/monthly P&L, ledger, rejected trades); "Downloadable report"; owner protocol (1 000 bars, 1e-6 reference; `test_backtest_no_lookahead`; `test_backtest_rejected_trades_logged`); "Deep backtesting (bar magnifier)".
- **Tasks:** T-071, T-072.

## OD-13 Walk-Forward and Out-of-Sample
- **Today:** upstream engine incl. WFE (`backtest_product.py:1708-1722`); product tests reuse it — Implemented + Tested. STATUS note "WFE not computed" is stale.
- **Gap:** surface WFE/fold table in envelope and UI; owner tests `test_wfo_window_separation`, `test_wfo_reproducibility`; exportable report.
- **Tasks:** T-073, T-071.

## OD-14 Robustness and Risk Analytics
- **Today:** optimizer with Bonferroni disclosure, regime slices, risk manager upstream — Implemented (upstream) / Unverified at product level; no repo row.
- **Gap:** "Parameter sensitivity analysis", "Monte Carlo trade-sequence analysis", "Bootstrap analysis", "Multiple-testing accounting" (disclosure only today), "Regime-conditioned results" surfaced, "Spread / slippage sensitivity", "Risk/reward box drawing".
- **Tasks:** T-074, T-032 (risk-reward box).

## OD-15 AI Chart Analysis
- **Today:** product seam refuses (`AI2_DISABLED`/`AI2_NO_PROVIDER`) — Implemented + Tested as refusal; upstream deterministic analyst mounted but not surfaced.
- **Gap (visible owner rows):** "AI Copilot (chart Q&A)", "AI Screener", "AI alert generation", "MCP server integration 🔶", "Structured market-context input (not raw LLM access)" (row truncated). Directive D15: typed evidence-linked analysis separating facts/metrics/interpretations/scenarios.
- **Tasks:** T-090, T-091, T-092.
- **Key acceptance:** a claim without an evidence id is rejected by the schema; unavailable inputs are listed.

## OD-16 AI Strategy Designer (owner rows missing — directive D16)
- **Today:** lifecycle state machine (in-memory, unauthenticated actor) — Implemented + Tested; generation Owner-gated.
- **Gap:** NL → clarification → hypothesis → RSL → validation → sandbox → backtest → WFO/OOS → robustness → human review; auth-backed approvals (DEF-A2-006); persistence (DEF-A2-007).
- **Tasks:** T-013, T-014, T-095.

## OD-17 AI Research Loop and Research Memory (directive D17)
- **Today:** upstream research memory/G2/golden set imported; research-memory router not mounted; loop/multi-agent runtime deliberately excluded — Unverified at product level; AI-2 Owner-gated.
- **Gap:** run identity, budgets, RunContext/Episodic/Semantic separation, reproduction.
- **Tasks:** T-093, T-094, T-096, T-097.

## OD-18 Mobile Usability (Android) (directive D18)
- **Today:** nothing in repo — Blocked (no SDK/JDK/device; H-04).
- **Gap:** everything in D18; first step that is possible now is the ADR (T-082) and a responsive/touch web baseline tested at 390 px in Playwright (part of T-006/T-040).
- **Tasks:** T-082.

## OD-19 Desktop Usability (Windows) (directive D19)
- **Today:** upstream Electron shell launches the website (`uvicorn app.main:app`) — not a RADAR CHART shell; Blocked for target-machine acceptance.
- **Gap:** product shell with secure IPC, multi-window, installer/upgrade/rollback.
- **Tasks:** T-080 (buildable/testable on Linux), T-081 (Blocked), T-063, T-064.

## OD-20 Performance (directive D20)
- **Today:** API + chart-core micro-benchmarks, 120 samples — Provisional; no browser render benchmark.
- **Gap:** 40k-bar render and 1 000-pan measurements in a real browser, multi-chart, memory growth, startup/recovery; thresholds owner-gated (H-03).
- **Tasks:** T-083.

## OD-21 Security (directive D21)
- **Today:** six gates closed and scanned (CI verified); no authentication on 64 API paths; orjson advisory inherited (unverified); no LICENSE.
- **Gap:** authN/authZ, threat model, input/import validation tests, XSS in drawing text, rate limits on product routes, dependency audit in CI, prompt-injection defenses for AI paths.
- **Tasks:** T-013, T-016, T-017, T-084, T-096.

## OD-22 Persian and Iran-Market Support (directive D22) — highest-value differentiation, no repo row today
- **Today:** fa/en strings and RTL direction (stub-DOM tested), Persian trust labels. No Jalali (0 hits in both repos), no TSE/IFB calendars (declared calendars dropped at import), no دامنه نوسان, no حقیقی/حقوقی panel, no Persian search normalization, system fonts only.
- **Gap:** complete RTL UI with Vazirmatn; Jalali conversion + axis + navigation; TSE/IFB versioned calendars; instrument metadata (price band, tick/lot, base volume, status); price-band overlay; individual/institutional flow; Persian search/sort; Persian digits.
- **Tasks:** T-040, T-041, T-042, T-043, T-044, T-045, T-046, T-047, T-048 (adjusted series, from COMPETITIVE R-1), T-024.
- **Key acceptance:** Jalali reference vectors; E2E fa screenshot with Jalali axis; band overlay at prior close × (1 ± limit) on a labelled fixture symbol. No claim of full TSE coverage without admitted data (OD-Q4).

## OD-23 Reliability and Data Integrity (directive D23)
- **Today:** trust resolution rules — Implemented + Tested + CI verified; workspace schema v2 with typed corrupt-document error.
- **Gap:** persistence/backup for registries; freshness/staleness labelling end-to-end through the API into the UI; duplicate/malformed/corrupted-artifact tests at product level; typed error envelope.
- **Tasks:** T-012, T-014, T-015.

## OD-24 Import, Export and Research Artifacts (directive D24)
- **Today:** CSV import (tested); workspace serialization (no file UI); backtest envelope with digests.
- **Gap:** workspace/drawing/replay/indicator-package export-import with versions and SHA-256; backtest/WFO report export; research artifact bundles.
- **Tasks:** T-034, T-038, T-053, T-060, T-071, T-073.

## Top-30 gap tasks (priority order)

| Rank | Task | OD | Owner |
| --- | --- | --- | --- |
| 1 | T-010 Fix LWC v4 API (DEF-A6-001) | 1,3,5 | A3 |
| 2 | T-006 Real-browser E2E harness | 1,3,4,7,20 | A6 |
| 3 | T-011 Timeframe-aware fixture adapter (DEF-A2-004) | 2 | A4 |
| 4 | T-020 Exact 10R/100R/1000R semantics | 1,2 | A4 |
| 5 | T-012 Versioned API v1 + ApiAdapter (web ↔ API) | 2,23 | A4 |
| 6 | T-013 AuthN/AuthZ, actor from credential | 21,16 | A4 |
| 7 | T-041 Jalali conversion library | 22 | A4 |
| 8 | T-030 Horizontal-line price fix | 4 | A3 |
| 9 | T-043 TSE/IFB versioned calendars | 22,2,10 | A4 |
| 10 | T-044 Iran instrument metadata (دامنه نوسان, tick/lot, حقیقی/حقوقی) | 22,9 | A4 |
| 11 | T-040 Complete Persian RTL + Vazirmatn | 22 | A3 |
| 12 | T-042 Jalali axis + navigation | 22,2 | A3 |
| 13 | T-026 Restore OBV/VWAP/NHR/A-D | 5 | A4 |
| 14 | T-027 Indicator contracts + ≥60 indicators | 5,6 | A4 |
| 15 | T-028 Independent references + owner fixtures | 5 | A4 |
| 16 | T-029 Indicator sub-panes in browser | 5 | A3 |
| 17 | T-032 Drawing set expansion | 4,14 | A3 |
| 18 | T-033 Drawing undo/redo + lock/group | 4 | A3 |
| 19 | T-034 Drawing export/import + persistence | 4,24 | A3 |
| 20 | T-036 Layouts 3/6/8/9/12/16 + custom grid | 3 | A3 |
| 21 | T-037 Link groups | 3 | A3 |
| 22 | T-050 Replay 9 speeds | 7 | A3 |
| 23 | T-051 Synchronized multi-chart replay | 7,3 | A3 |
| 24 | T-052 Replay no-lookahead across outputs | 7,10 | A4 |
| 25 | T-045 Price-band overlay | 22 | A3 |
| 26 | T-057 Alert engine product tests | 8 | A4 |
| 27 | T-056 In-app alerts UI | 8 | A3 |
| 28 | T-059 Watchlist panel | 9 | A3 |
| 29 | T-083 Browser performance protocol | 20 | A6 |
| 30 | T-084 Threat model + security tests | 21 | A6 |
