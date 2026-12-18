# RADAR CHART — Feature Checklist vs TradingView and Faraz Chart (acceptance edition)

> **Reconciliation 2026-12-17 (Agent 2).** `1c4d0b5` is now published as an ancestor of `exec/master-directive-2026-12-11` @ `717abe684185a107eae2ef4289b0a4f203d47e80` (draft PR #3 <https://github.com/aresmaeily/radar-chart/pull/3>; CI push `49900976172`, pull_request `49901006442`, 5/5 success). Statements below that "nothing is CI verified / not pushed" are superseded for the suites CI runs (pytest, chart-core and web unit tests, governance, root `e2e/`); `apps/web/e2e` browser specs are not a CI job and stay local evidence on a published SHA. Status words here are evidence qualifiers; canonical statuses = `docs/benchmark/STATUS.md` §1, mapping §1a. Feature counts: `docs/benchmark/FEATURE_INVENTORY.md` (note: 64 implemented indicators exist in chart-core/`/v1/indicators`; the web indicator dialog offers 10).

| Field | Value |
| --- | --- |
| Date | 2026-12-16 (Asia/Tehran) |
| Author | Agent 2 (acceptance / docs) |
| RADAR tree | `exec/master-directive-2026-12-11` @ `1c4d0b5` (local; not pushed, not CI verified) |
| Competitor facts | **Only** those already documented in `docs/benchmark/COMPETITIVE.md` v2.0.0 (17 official pages, all accessed 2026-12-12; source IDs S-TV-n / S-FZ-n defined there). No new competitor research was done for this edition. |
| Supersedes | Row statuses of `docs/benchmark/FEATURE_CHECKLIST.md` v1.0.0 (tree `2ca488f`, 2026-12-12), which is kept unchanged as the wave-1 baseline |

## Legend and rules

- Competitor cells: **✔** stated on an official page · **✗** stated as not available · **~** partial / plan-gated / inconsistent · **?** not found on the pages read = **Unverified** (never evidence of absence).
- RADAR cells use the charter vocabulary. *Browser-device verified* = headless Chromium 1259 on linux-aarch64 (no physical device). Nothing is CI verified.
- **Position** column:
  - **RADAR ahead (documented)** — RADAR has it with test evidence, and a competitor's own page states it lacks it (✗) or states a weaker form.
  - **RADAR differentiator (competitor Unverified)** — RADAR has it with evidence; competitor pages read say nothing (?). This is a design property, not a measured superiority.
  - **Comparable (documented)** — both sides have it per documents; no quality comparison implied.
  - **RADAR trails** — a competitor documents it and RADAR lacks it or has less.
  - **Unverified** — not enough documented on either side.
- No row claims overall parity or superiority. Open defects DEF-W3-003…009 are under a parallel fix pass; affected rows say so.

## A. Where RADAR documents something the competitors do not (highlights)

| # | Capability | TradingView | Faraz | RADAR at `1c4d0b5` | RADAR evidence | Position |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | **Bar Replay on Renko / Kagi / P&F / Range / Line Break** (forward replay, no brick built from beyond the replay point; backward step refused with typed `NOT_BACKTRACKABLE`) | ✗ "The following chart types don't work with Bar Replay — Renko, Kagi, PnF, Range, Line Break…" (S-TV-4) | ? | Implemented, Tested, Browser-device verified | `apps/web/e2e/replay.spec.mjs`; `packages/chart-core/src/replay.js` `BACKTRACKABLE` | RADAR ahead of TradingView (documented); vs Faraz Unverified |
| A2 | **Governed AI chart analysis: every claim carries evidence ids within the data cutoff**; invented geometry refused; FA/EN explanation where every sentence maps to one claim; «چرا؟» drill-down; honest refusal when LLM/inputs unavailable | ~ AI Copilot paid add-on, quota'd (S-TV-1); grounding/evidence model not documented (?) | ? | Implemented, Tested, Browser-device verified (deterministic analyzers; LLM Owner-gated) | `tests/ai/test_chart_analysis.py`, `test_deep_analysis.py`, `test_explain.py`; `apps/web/e2e/wave2-ai.spec.mjs` | RADAR differentiator (competitor Unverified) |
| A3 | **AI analysis respects the replay cutoff** (no look-ahead during replay) | ? | ? | Implemented, Tested, Browser-device verified | `wave2-ai.spec.mjs` "AI analysis respects the replay cutoff"; future-perturbation property tests | RADAR differentiator (competitor Unverified) |
| A4 | **Look-ahead-checked backtests** (enforced invariance at 8 cut points; a peeking strategy is caught) and enforced no-look-ahead MTF | ~ `request.security` `lookahead_on` can leak future data — advisory "exercise extreme caution", not enforced (S-TV-8); strategies on non-standard charts "typically produce unrealistic results" (S-TV-9) | ? | Implemented, Tested | `tests/quant/test_research.py`, `test_no_lookahead.py`; `packages/chart-core/test/mtf.test.js`, `no-lookahead.test.js` | RADAR ahead of TradingView on enforcement (documented); vs Faraz Unverified |
| A5 | **Separation-of-duties strategy lifecycle** (author ≠ reviewer ≠ approver, server-bound identities, server-minted approval ids, hash-chained audit) | ? | ? | Implemented, Tested, Browser-device verified | `tests/security/test_sec001_lifecycle_authz.py`, `test_sec016_ai_routes_authz.py`; `docs/qa/evidence/w3/secprobe-lifecycle.json`, `strategy-lifecycle.png` | RADAR differentiator (competitor Unverified) |
| A6 | **Jalali time axis + crosshair + Persian digits** and Jalali tick marks (e.g. Nowruz 1405) | ? | ~ Jalali only on hover; "محور زمان نمودار همچنان به صورت میلادی است" (S-FZ-6); Go-To date input Gregorian only (S-FZ-7) | Implemented, Tested, Browser-device verified | `apps/web/e2e/persian.spec.mjs`; `tests/reference/test_jalali_reference.py` | RADAR ahead of Faraz (documented); vs TradingView Unverified |
| A7 | **Tehran market rules in the product**: IR_TSE / IR_IFB session phases (status chip), دامنه نوسان-aware backtest (buy-queue entries refused, sell-queue exits deferred), asymmetric TSE/IFB fees | ? | ? (TSE data ✔ S-FZ-4/5; rules in tools not documented) | Implemented, Tested, Browser-device verified (session chip); holidays and fees **Provisional** | `persian.spec.mjs`; `tests/quant/test_engine.py`; `docs/data/CALENDARS.md`; `docs/quant/BACKTEST_METHODOLOGY.md` | RADAR differentiator (competitor Unverified) |
| A8 | **16 charts per layout with no plan tier**; layouts 1/2h/2v/3/4/6/8/12/16, link groups, multi-chart replay across timeframes | ~ 1/2/4/8/16 by plan (S-TV-1) | ~ 8 Classic / 16 Pro (S-FZ-2) | Implemented, Tested, Browser-device verified | `apps/web/e2e/layouts.spec.mjs`, `replay.spec.mjs`; `docs/qa/FINAL_QA_REPORT.md` §4 (16-layout p50 505 ms synthetic) | Comparable count (documented); RADAR not plan-gated. DEF-W3-007 (API mode) open, fix in progress |
| A9 | **Replay step backward** (where the construction allows) | ? "no backward step documented" (S-TV-4) | ? | Implemented, Tested, Browser-device verified | `replay.spec.mjs`; `packages/chart-core/test/replay.test.js` | RADAR differentiator (competitor Unverified) |
| A10 | **Published indicator contracts** (formula, warm-up, repaint, look-ahead per output, tolerance, reference) checked against independent references | ? | ? | Implemented, Tested | `docs/data/INDICATORS.md`; `tests/reference/test_indicators_reference.py` (579) | RADAR differentiator (competitor Unverified) |
| A11 | **Research memory and AI research loop with provenance**: hash-chained append-only episodes, predictions registered before outcome, skeptic verdicts never "validated", human-curated lessons, bounded multi-agent orchestration with kill switch | ? (TV MCP / Copilot quotas only, S-TV-1) | ? | Implemented, Tested (API/unit, synthetic only); real data Owner-gated (G2) | `tests/ai/test_memory.py`, `test_research_loop.py`, `test_orchestrator.py` | RADAR differentiator (competitor Unverified) |
| A12 | **Trust labelling of every dataset/result** (`SYNTHETIC_OR_PAPER`; client `verified:true` refused) and honest refusals (no invented results when the API is down) | ? | ? | Implemented, Tested, Browser-device verified | `tests/security/test_sec003_envelope_trust.py`; `wave2-ai.spec.mjs` "API down…"; `wave2-quant.spec.mjs` | RADAR differentiator (competitor Unverified) |

## B. Row-level checklist by owner dimension

| OD | Feature | TradingView | Faraz | RADAR at `1c4d0b5` | RADAR evidence | Position |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | Chart types count | 21 (S-TV-2) | 17 (S-FZ-3) | 13: candles, hollow, volume candles, OHLC bars, line, area, baseline, Heikin-Ashi, renko, range, line break, kagi, P&F — Implemented, Tested, Browser-device verified | `apps/web/e2e/chart-types.spec.mjs`; FINAL_QA_REPORT §3 | RADAR trails |
| 01 | Step line, line with markers, HLC area, columns, high-low | ✔ (S-TV-2) | ✔ (S-FZ-3) | Not implemented | — | RADAR trails |
| 01 | Volume footprint, TPO | ✔ Plus+ (S-TV-1/2) | ? | Not implemented | — | RADAR trails (vs TV) |
| 01 | Derived constructions with reference-tested semantics | ✔ types exist (S-TV-2) | ✔ (S-FZ-3) | Implemented, Tested (98 reference cases incl. upstream parity) | `tests/reference/test_constructions_reference.py` | Comparable (existence); semantics tests RADAR-side only |
| 01 | 10R / 100R / 1000R original construction | ? | ? | Honestly refused without tick data (`TICK_DATA_REQUIRED`); semantics Owner-gated (OD-Q3) | FINAL_QA_REPORT §3 | Unverified |
| 02 | Custom intervals | ✔ Essential+ (S-TV-1) | ✔ (S-FZ-3) | Implemented, Tested, Browser-device verified — DEF-W3-003 (no upper bound) open, fix in progress | root E2E-04 | Comparable (documented), with open defect |
| 02 | Second intervals with real data | ~ Plus+/Ultimate (S-TV-1) | ✔ 1–45 s + custom (S-FZ-3) | Catalog only; refused without second/tick data (no data source) | `docs/data/CONSTRUCTIONS.md` | RADAR trails |
| 02 | Tick intervals | ~ Ultimate (S-TV-1) | ? | Refused without tick data | — | RADAR trails (vs TV) |
| 02 | Jalali display / navigation | ? | ~ hover only; Go-To Gregorian (S-FZ-6/7) | See A6 | `persian.spec.mjs` | See A6 |
| 02 | TSE/IFB session + holiday calendar | ? | ? | Implemented, Tested; holidays Provisional | `calendar.test.js`; `persian.spec.mjs` | RADAR differentiator (competitor Unverified) |
| 03 | Charts per layout | ~ up to 16 by plan | ~ 8 / 16 by plan | 16, no tier | See A8 | Comparable count |
| 03 | Sync symbol / interval / crosshair / time; link groups | ✔ (S-TV-6) | ✔ (S-FZ-3) | Implemented, Tested, Browser-device verified (pixel-checked crosshair/time sync, link groups A/B) | `layouts.spec.mjs` | Comparable (documented) |
| 03 | Named saved layouts (several) | ~ 1/5/10/∞ (S-TV-1) | ✔ templates/autosave (S-FZ-3) | One autosaved workspace + JSON export/import | `layouts.spec.mjs` | RADAR trails |
| 03 | Multi-monitor / detach | ✔ desktop (S-TV-1) | ? | Not implemented (Unverified) | REPORT_agent3.md | RADAR trails (vs TV) |
| 04 | Drawing tool count | 90+ (S-TV-1/3) | ? | 17 tools, real-mouse E2E | `drawings-tools.spec.mjs` | RADAR trails (vs TV) |
| 04 | Lock / undo-redo / groups / magnet | ✔ (S-TV-3) | ? | Implemented, Tested, Browser-device verified | `drawings-edit.spec.mjs` | Comparable vs TV (documented) |
| 04 | Drawing import/export (JSON) | ? | ? | Implemented, Tested, Browser-device verified — DEF-W3-008 (O(n²), no cap) open, fix in progress | `drawings-edit.spec.mjs` | RADAR differentiator (competitor Unverified) |
| 04 | Drawing sync across layouts / devices | ✔ (S-TV-6) | ✔ autosave synced to account (S-FZ-3) | Per-symbol local library; no account sync | `drawings-edit.spec.mjs` | RADAR trails |
| 05 | Built-in indicators | 400+ (S-TV-1) | 200+ (S-FZ-3) | 64 implemented + 1 Owner-gated placeholder in chart-core / `/v1/indicators`; web indicator dialog offers 10 (`FEATURE_INVENTORY.md` §6) | `docs/data/INDICATORS.md` | RADAR trails |
| 05 | Community / proprietary indicators | 150K+ community (S-TV-1) | exclusive indicators (S-FZ-3) | Declarative custom packages (no marketplace); signing open (SEC-013) | `indicator-package.test.js` | RADAR trails |
| 05 | Pattern recognition | ✔ candlestick + auto chart patterns (S-TV-2) | ? | Inside AI analysis (8 pattern families, 14 candle kinds) with evidence; predictive value Unverified | `tests/ai/test_deep_analysis.py` | Comparable vs TV (existence); see A2 |
| 05 | Volume profile | ✔ (S-TV-1/3) | ? | VP spec in indicator catalog (reference-tested); chart overlay UI Unverified | `test_indicators_reference.py` | Unverified |
| 06 / 11 | Scripting language + editor/IDE | ✔ Pine v6 + editor, profiler, version control (S-TV-2/7) | ? | RSL-1 (upstream compiler, no eval/exec); AI designer produces RSL preview; no IDE | `tests/ai/test_strategy_designer.py` | RADAR trails (vs TV) |
| 07 | Replay speeds | 9 (S-TV-2) | 9 (S-FZ-3) | 9 — Browser-device verified | `replay.spec.mjs` | Comparable (documented) |
| 07 | Synchronised multi-chart replay | ✔ (S-TV-2/4) | ✔ (S-FZ-3) | Implemented, Tested, Browser-device verified (other symbol + coarser TF) | `replay.spec.mjs` | Comparable (documented) |
| 07 | Replay on derived constructions | ✗ (S-TV-4) | ? | ✔ forward | See A1 | RADAR ahead of TV (documented) |
| 07 | Replay start modes (bar / date / first / random) | ✔ 4 modes (S-TV-4) | ✔ 4 modes (S-FZ-3) | Start bar picked with mouse + seek slider; date/random modes not found | `replay.spec.mjs` | RADAR trails |
| 07 | Replay session save/restore | ~ auto-save (S-TV-4) | ? | Not implemented | REPORT_agent3.md | RADAR trails (vs TV) |
| 08 | Price alerts | ✔ quotas (S-TV-1) | ✔ 1 000 (S-FZ-3) | Local + server, fire on closed/replayed bars, Browser-device verified — DEF-W3-004 open, fix in progress | `wave2-ai.spec.mjs`, `wave2-quant.spec.mjs` | Comparable (existence), with open defect |
| 08 | Indicator alerts | ✔ (S-TV-1) | ✔ 10 (S-FZ-3) | Implemented, Tested, Browser-device verified | same | Comparable (existence) |
| 08 | Drawing alerts | ✔ (S-TV-2) | ? | Not implemented (alert kinds: price, indicator) | `apps/web/src/alerts-panel.js` | RADAR trails (vs TV) |
| 08 | Economic-event alerts / calendar | ? | ✔ (S-FZ-1) | Not implemented | — | RADAR trails (vs Faraz) |
| 08 | External delivery (SMS / Telegram / push / email / webhook) | ✔ app/email/webhook (S-TV-5) | ✔ SMS/Telegram/push/in-app (S-FZ-3) | In-app inbox only; external delivery **Owner-gated** (EXTERNAL_NOTIFICATIONS_ENABLED=0) | `tests/product/test_api_v1_signals.py` | RADAR trails (by owner gate) |
| 09 | Watchlists | ✔ (S-TV-1) | ✔ folders/tags/sort (S-FZ-3) | Multiple lists, Persian sort, persistence — Browser-device verified; DEF-W3-005 open, fix in progress | `wave2-ai.spec.mjs` | Comparable (existence), with open defect; folders/tags RADAR trails vs Faraz |
| 09 | Screener | ✔ 6 screeners, 400+ fields (S-TV-2) | ? | Server DSL screener with typed refusal; field count far smaller | `wave2-quant.spec.mjs` | RADAR trails (vs TV) |
| 10 | Multi-timeframe in scripts / analysis | ✔ (S-TV-1/8), look-ahead advisory | ? | Enforced no-look-ahead MTF (Tested); AI MTF confluence (Tested); MTF panel browser flow Unverified | `mtf.test.js`; `test_deep_analysis.py` | See A4 |
| 12 | Strategy tester: metrics, trades, equity, export | ✔ + XLSX (S-TV-1/9) | ? | Metrics, equity-curve canvas, trades table — Browser-device verified; spreadsheet export not found | `wave2-quant.spec.mjs` | RADAR trails on export (vs TV) |
| 12 | Upstream-parity, look-ahead-checked engine; TSE price-limit and fee model | ? | ? | Implemented, Tested; fees Provisional | `tests/quant/*` | See A4, A7 |
| 12 | Deep backtesting | ✔ Premium+ (S-TV-1) | ? | Not implemented | — | RADAR trails (vs TV) |
| 13 | Walk-forward / OOS | ? (not found) | ? | Rolling + anchored WF, IS-only selection, holdout, WFO efficiency — Tested, Browser-device verified (3 OOS folds) | `tests/quant/test_research.py`; FINAL_QA_REPORT §3 | RADAR differentiator (competitor Unverified) |
| 14 | Monte Carlo / bootstrap; multiple-testing haircut | ? | ? | Monte Carlo Tested (API, not in UI); skeptic √(2 ln N) haircut Tested | `tests/quant/test_research.py`; `tests/ai/test_research_loop.py` | RADAR differentiator (competitor Unverified) |
| 15 | AI analysis | ~ Copilot add-on (S-TV-1) | ? | See A2/A3 | — | See A2 |
| 16 | AI strategy designer with sandbox + human approval | ? | ? | Implemented, Tested, Browser-device verified | `test_strategy_designer.py`; `wave2-ai.spec.mjs` | RADAR differentiator (competitor Unverified) |
| 17 | Research loop + memory | ? | ? | See A11 | — | See A11 |
| 18 | Android app | ✔ native (S-TV-1) | ~ PWA (S-FZ-3) | PWA Browser-device verified (installability, offline shell); Capacitor project Implemented; APK Blocked; device Owner-gated | `apps/web/e2e/pwa.spec.mjs`; `REPORT_agent7.md` | RADAR trails (no installable APK yet) |
| 19 | Windows desktop | ✔ Essential+ (S-TV-1) | ~ PWA (S-FZ-3) | Electron Tested on Linux arm64; portable exe cross-built, never run on Windows; installer/signing Owner-gated | `apps/desktop/test/*`; `REPORT_agent7.md` | RADAR trails vs TV (not accepted on Windows); vs Faraz Unverified |
| 20 | Performance | ? | ? | Measured on 2-CPU sandbox; thresholds Provisional | `docs/benchmark/PERFORMANCE_RESULTS.md` | Unverified (no comparable published numbers) |
| 21 | Security model (API keys/roles, SoD, CSP, rate limits) | ? | ? | Implemented, Tested, Browser-device verified | `tests/security/*`; `e2e/specs/security-*.spec.js` | Unverified (competitor internals not public) |
| 22 | Persian UI / RTL | ? | ✔ site in Persian | Implemented, Tested, Browser-device verified (RTL geometry, WCAG AA contrast) | `persian.spec.mjs`, `a11y.spec.mjs` | Comparable vs Faraz (existence) |
| 22 | TSE / IME real market data | ? | ✔ (S-FZ-4/5), "۶,۰۰۰+ نماد" (S-FZ-1) | Synthetic fixtures only; real source **Owner-gated** (OD-Q4) | `docs/data/INSTRUMENTS.md` | RADAR trails |
| 22 | Adjusted TSE series (capital increase / dividend) | ? | ✔ (S-FZ-8) | Not implemented (R-1 / T-048) | — | RADAR trails (vs Faraz) |
| 22 | دامنه نوسان in analysis/backtest | ? | ? | Implemented, Tested (band derived = Provisional) | `test_deep_analysis.py`; `tests/quant/test_engine.py` | See A7 |
| 24 | Chart data export | ✔ Plus+ / CSV (S-TV-1/6) | ✔ 100 000 candles (S-FZ-3) | CSV import (user-imported trust), PNG snapshot, drawings/workspace JSON; chart-data CSV export not found | `docs/product/USER_GUIDE.fa.md` §10; `layouts.spec.mjs` | RADAR trails |

## C. Summary

- **Documented leads** (competitor page itself states the weaker form): replay on derived constructions vs TradingView (A1); enforced look-ahead checking vs TradingView's advisory (A4); Jalali time axis vs Faraz's hover-only Jalali and Gregorian Go-To (A6).
- **Differentiators with competitor Unverified**: governed evidence-grounded AI and replay-cutoff awareness (A2, A3), SoD lifecycle (A5), Tehran market rules (A7), no-tier 16-chart layouts (A8), backward replay step (A9), published indicator contracts (A10), provenance-preserving research memory (A11), trust labelling (A12), walk-forward/Monte Carlo (OD-13/14).
- **Where RADAR trails**: indicator count (64 vs 400+/200+), chart types (13 vs 21/17), drawing tools (17 vs 90+), scripting IDE/community, real TSE/IME data and adjusted series, second/tick data, replay start modes and session save, drawing and economic-event alerts, external alert delivery (owner gate), multiple named layouts and account sync, chart-data export, screener breadth, installable Android/Windows apps accepted on target hardware.
- Rows touched by DEF-W3-003/004/005/007/008 carry the open defect; fixes are in progress in parallel and not yet credited.
