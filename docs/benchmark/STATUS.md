# Benchmark Matrix v1.1 — D01–D24

Status of this document: **checkpoint `717abe6` on `exec/master-directive-2026-12-11`** (`717abe684185a107eae2ef4289b0a4f203d47e80`), **published 2026-12-17** as draft PR #3 (<https://github.com/aresmaeily/radar-chart/pull/3>, not merged); CI on `717abe6`: push `49900976172`, pull_request `49901006442`, 5/5 jobs success each. `main` is still `f4728c6` (CI `48503788309`). Reconciled 2026-12-17 by Agent 2 (wave 4) — see `docs/execution/RECONCILIATION_2026-12-17.md`. Rule kept: a status moves up only with a feature-specific test that passes on a pushed SHA. Evidence that is CI-run on `717abe6` (pytest, chart-core/web unit tests, root `e2e/`) is cited as **CI on published SHA**; evidence from `apps/web/e2e/*.spec.mjs` (not a CI job) is cited as **local evidence on published SHA**; anything on an unpublished SHA would be **local evidence, unpublished** (none is cited below).

> **Reconciliation notice (2026-12-12).** (1) The repository IDs D01–D24 below are **internal** and do **not** match the owner's 24-dimension Benchmark Matrix v1.0.0; every row now carries the owner dimension(s) it serves in §3a, and all new reporting is keyed by owner dimension (OD-01…OD-24) in [`OWNER_MATRIX_MAPPING.md`](OWNER_MATRIX_MAPPING.md). (2) Labels were **not** changed by this reconciliation (no new evidence was produced), but rows D01, D08, D09, D14 and D17 carry an annotation: their tests run against a stub DOM and recording chart; in a real browser the web app fails with `this.chart.addSeries is not a function` (DEF-A6-001), so none of them is browser-verified. (3) Part J of the 2026-12-11 directive defines the reporting vocabulary going forward (Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified); owner decision OD-Q1 asks which set is canonical.

Language rule: identifiers `D01`…`D24` are byte-identical in the English and Persian columns. Persian numbering uses Persian-Indic digits in prose only, never in identifiers.

## 1. The nine status values

| # | Status | وضعیت | Definition |
| --- | --- | --- | --- |
| 1 | `IMPLEMENTED_TESTED` | پیاده‌سازی و آزمون‌شده | Working functionality with a feature-specific automated test that passes on a pushed commit. |
| 2 | `IMPLEMENTED_PARTIALLY_TESTED` | پیاده‌سازی‌شده، آزمون ناکامل | Working functionality exists, but at least one required behaviour of the dimension has no automated test. |
| 3 | `PARTIAL` | ناقص | Some required behaviour is missing or works only under narrower conditions than required. |
| 4 | `PLANNED` | برنامه‌ریزی‌شده | Not built; a concrete task exists with a phase assignment. |
| 5 | `NOT_IMPLEMENTED` | پیاده‌سازی‌نشده | Not built and no task queued yet. |
| 6 | `BLOCKED` | مسدود | Cannot proceed without a decision, credential, platform or approval that is not available. |
| 7 | `NOT_APPLICABLE` | نامرتبط | The requirement does not apply to this product. |
| 8 | `UNVERIFIED` | تأییدنشده | A claim — usually about a competitor — that has not been checked against current public evidence. |
| 9 | `PROVISIONAL` | موقت و مشروط | A number or threshold measured or carried under assumptions that the owner has not yet approved. |

### Provenance of these nine labels

`IMPLEMENTED_TESTED`, `IMPLEMENTED_PARTIALLY_TESTED`, `PARTIAL`, `PLANNED`, `NOT_IMPLEMENTED`, `BLOCKED`, `NOT_APPLICABLE` are quoted from the execution order's Phase 3.8 list.

`UNVERIFIED` is required by the same order ("TradingView competitor claims must remain UNVERIFIED until checked against current public evidence").

`PROVISIONAL` is required by the order's treatment of the 40,000-bar / 2 s and 1,000-bar / 100 ms figures ("provisional… do not treat them as owner-approved mandatory acceptance thresholds").

**Open item for the owner (2026-12-12 update: the source matrix exists in the project record; its status symbols are ✅/🔶/🔲 for targets and ✔/✗/~/? for evidence, and the 2026-12-08 directive listed nine statuses `IMPLEMENTED, TESTED, INTEGRATION-VERIFIED, RUNTIME-VERIFIED, OPERATIONALLY-VERIFIED, OWNER-GATED, PARTIAL, NOT-IMPLEMENTED, BLOCKED` — see `OWNER_MATRIX_MAPPING.md` §0; original note follows):** the order forbids inventing the nine names and meanings of the source matrix, but the source matrix text was not supplied. The nine above are the nine the order itself defines or explicitly uses. If the source matrix used different labels, this table must be corrected against it before Phase 3 benchmarking — recorded in `HANDOFF.md` as `H-01`.

### 1a. Mapping of other status words to these nine (added 2026-12-17)

Other documents (Part J of the 2026-12-11 directive, the 2026-12-08 directive, the acceptance dashboard, `FINAL_REPORT.fa.md`, QA reports) use different words. They are **evidence qualifiers or reasons**, not additional statuses. Canonical mapping used everywhere in `docs/benchmark/` from now on:

| Word used elsewhere | Canonical status here | Rule |
| --- | --- | --- |
| Implemented (no automated test) | `PARTIAL` or `IMPLEMENTED_PARTIALLY_TESTED` | `PARTIAL` if required behaviour is missing; otherwise `IMPLEMENTED_PARTIALLY_TESTED` |
| Implemented + Tested (feature-specific test, pushed SHA) | `IMPLEMENTED_TESTED` | only when every required behaviour of the row has a test; else `IMPLEMENTED_PARTIALLY_TESTED` |
| Tested on an unpublished SHA | capped at `PARTIAL` | rule §5.1 (no such cases after 2026-12-17: `717abe6` is published) |
| CI verified / INTEGRATION-VERIFIED | qualifier only | recorded in the evidence column ("CI on published SHA"), never a label |
| Browser-device verified / RUNTIME-VERIFIED | qualifier only | headless Chromium is **not** device acceptance; recorded in §3a |
| OPERATIONALLY-VERIFIED | qualifier only | no row has operational evidence |
| Blocked | `BLOCKED` | — |
| Owner-gated / OWNER-GATED | `BLOCKED` (reason: owner decision/approval) | the gate or owner item is named in the evidence column |
| Provisional | `PROVISIONAL` | thresholds or datasets not owner-approved |
| Unverified | `UNVERIFIED` | competitor claims (`COMPETITIVE.md`) or unchecked capability |
| NOT-IMPLEMENTED | `NOT_IMPLEMENTED` | — |
| DONE (old HANDOFF gate table) | not a status | historical wording; read through the row's status here |

## 2. Dimension identifiers

The D01–D24 identifiers below follow the requirement clusters named in the Master Product Build Directive as restated in this order. The order requires `D06` to carry two separate tracks (declarative JSON indicator packages, and RSL strategy programs); both are shown, and neither is allowed to absorb the other. Recorded in `HANDOFF.md` as `H-02`: the exact source wording of each dimension must be confirmed against the original matrix. **Resolved 2026-12-12:** confirmed that they do not match — see §3a and `OWNER_MATRIX_MAPPING.md`.

## 3. Matrix

Status column reflects Phase 3 (advanced analysis, replay/MTF UX, lifecycle governance, platform reality), verified on the Phase 3 checkpoint SHA recorded in `HANDOFF.md`. Tests named are in `packages/chart-core/test/`, `apps/web/test/` and `tests/product/`; counts below are from the checkpoint run recorded in `HANDOFF.md`.

| ID | Dimension (EN) | بُعد (FA) | Phase 1 status | Evidence |
| --- | --- | --- | --- | --- |
| D01 | Standard chart types — candlesticks, hollow candles, volume candles, OHLC bars, line, area, Heikin-Ashi | انواع نمودار استاندارد — کندل، کندل توخالی، کندل حجمی، میله OHLC، خطی، ناحیه‌ای، هیکین‌آشی | `IMPLEMENTED_TESTED` | `packages/chart-core/test/constructions.test.js` (render styles do not alter data; Heikin-Ashi closed form) and `apps/web/test/app.test.js` (type picker swaps to a Line series). |
| D02 | Derived constructions — Renko, Kagi, Point & Figure, Line Break | ساخت‌های مشتق — رنکو، کاگی، نقطه‌و‌شکل، شکست خط | `IMPLEMENTED_TESTED` | `constructions.test.js`: Renko whole-brick and reversal cases, Kagi shoulders, P&F columns, Line Break, range bars span-check. |
| D03 | Volume-based and tick-based bars | میله‌های حجمی و تیک‌محور | `IMPLEMENTED_TESTED` | `constructions.test.js`: `validateTicks`, volume-bar threshold split, exact N-tick grouping with trailing partial bar labelled `tickCount`. Fixed a defect where tick streams were validated as OHLC bars. |
| D04 | Timeframes, second-based and tick intervals, conversions | تایم‌فریم‌ها، بازه‌های ثانیه‌ای و تیکی، تبدیل‌ها | `IMPLEMENTED_TESTED` | 26 presets + bounded custom intervals (`timeframe.js:164-174`, `:206`); `timeframe.test.js` (11 tests at `717abe6`): s/m/h/D/W/M, T/R/V families, bare-minute convention, Monday week buckets, `isFiner`, catalog self-check. |
| D05 | Scaling, zoom, pan, crosshair, time and price axes, historical navigation | مقیاس، زوم، جابه‌جایی، کراس‌هیر، محور زمان و قیمت، ناوبری تاریخی | `PARTIAL` | Crosshair and visible-range sync wired and tested in `apps/web/test/app.test.js`; zoom/pan/scaling behaviour is delegated to the library and has no browser-level test in this environment. |
| D06a | Declarative JSON indicator packages — schema, validation, sandbox, versioning, install/remove | بسته‌های شاخص JSON اعلانی — طرح‌واره، اعتبارسنجی، سندباکس، نسخه‌بندی، نصب/حذف | `IMPLEMENTED_TESTED` | `indicator-package.test.js` (11 tests): schema, limits, no-eval op whitelist, parameter bounds, install/upgrade/remove, frozen copies. No package browser UI yet. |
| D06b | RSL strategy programs — lexer, parser, AST, validator, runtime, budgets, versioning | برنامه‌های استراتژی RSL — واژه‌شناس، تجزیه‌گر، AST، اعتبارسنج، زمان‌اجرا، بودجه منابع، نسخه‌بندی | `IMPLEMENTED_TESTED` | `engines/strategy_dsl/*` with parser/validator/runtime/sandbox/MTF tests, all passing. |
| D07 | Independent reference calculations and numerical validation (ADX, CCI, Williams %R) | محاسبات مرجع مستقل و اعتبارسنجی عددی (ADX، CCI، ویلیامز %R) | `IMPLEMENTED_TESTED` | `indicators.test.js` compares SMA, EMA, ATR, ADX (+DI/−DI), CCI and Williams %R against independent implementations in `reference.js`. This comparison found and fixed a real DI warm-up defect. |
| D08 | Drawings and annotations — create, select, edit, delete, persist, coordinate stability | ابزارهای رسم و یادداشت — ایجاد، انتخاب، ویرایش، حذف، ماندگاری، پایداری مختصات | `IMPLEMENTED_TESTED` | `drawings.test.js` (21 tests at `717abe6`): create/move/translate/lock/hit-test/serialise/dangling projection/Fibonacci, groups, export/import, undo/redo; **17 drawing tools** (`packages/chart-core/src/drawings.js:15-33`); local evidence on published SHA: `apps/web/e2e/drawings-tools.spec.mjs` (19/19, real mouse, pixels); `app.test.js` creates lines from toolbar clicks and persists them. |
| D09 | Multi-chart workspace — 1/2/4 layouts, synchronized crosshair and time | محیط چند-نموداری — چیدمان ۱/۲/۴، کراس‌هیر و زمان همگام | `IMPLEMENTED_TESTED` | `workspace.test.js` (layouts ~~1/2v/2h/4~~ **nine: 1, 2v, 2h, 3, 4, 6, 8, 12, 16** — corrected 2026-12-17, `packages/chart-core/src/workspace.js:13-25`; test `the nine layouts map to 1, 2, 3, 4, 6, 8, 12 and 16 charts`; sync policy, no id duplication); local evidence on published SHA `717abe6`: `apps/web/e2e/layouts.spec.mjs` (7/7, pixel-checked crosshair/time sync, link groups) and `app.test.js` (4 containers and 4 chart instances, no rebuild of existing panes). |
| D10 | Detachable windows, multi-monitor behaviour | پنجره‌های جداشدنی، رفتار چند-مانیتوری | `NOT_IMPLEMENTED` | No detachable window or multi-monitor handling. Phase 3. |
| D11 | Workspace persistence and independent chart configuration | ماندگاری محیط کار و پیکربندی مستقل نمودار | `IMPLEMENTED_TESTED` | `workspace.test.js`: schema v2, explicit v1 migration, injected-storage round trip, corrupt document raises a typed error; `app.test.js` rehydrates layout, indicators and drawings. |
| D12 | Trust and data-provenance layer | لایه اعتماد و منشأ داده | `IMPLEMENTED_TESTED` | `services/chart_api/trust.py` + `tests/product/test_trust_rules.py` (5 tests): `verified=False` ⇒ `SYNTHETIC_OR_PAPER`, user import retained, no automatic upgrade. |
| D13 | Import and export of series and workspaces | ورود و خروجی سری‌ها و محیط‌ها | `IMPLEMENTED_PARTIALLY_TESTED` | CSV import implemented and tested end-to-end (`adapter.test.js`, `app.test.js` including malformed file); workspace serialisation exists but there is no workspace-file import UI yet. |
| D14 | Replay — deterministic, speed control, seek, forward/backward stepping, event records | بازپخش — قطعی، کنترل سرعت، جست‌وجو، گام جلو/عقب، رکورد رویداد | `IMPLEMENTED_TESTED` | `replay.test.js` (14 tests) for the engine, `apps/web/test/panels.test.js` (29 tests) for the controller and `phase3-wiring.test.js` for the DOM wiring: play/pause, forward, backward, seek, ~~five~~ ~~four~~ **nine** speeds (`0.25x, 0.5x, 1x, 1.5x, 2x, 3x, 5x, 7x, 10x`; corrected 2026-12-17, `packages/chart-core/src/replay.js:30`, re-exported `apps/web/src/panels.js:32`; four was true at `f4728c6`/`2ca488f`), local evidence on published SHA `apps/web/e2e/replay.spec.mjs` (nine speeds, multi-chart replay, typed refusal pass; the keyboard-step spec fails — DEF-W4-001), audit records, and an explicit refusal to rewind non-backtrackable constructions. |
| D15 | Alerts — creation, dedup, audit trail, MTF conditions, provenance | هشدارها — ساخت، حذف تکراری، ردّ حسابرسی، شرایط چند-تایم‌فریمی، منشأ | `PARTIAL` | `domain/governed_alerts.py`, `engines/strategy_alerts.py`, `api/alert_ops.py` migrated with tests; MTF conditions absent. |
| D16 | Watchlists and screening with custom columns | دیده‌بان و غربالگری با ستون‌های سفارشی | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/screener.py`, `filter_dsl.py`, `api/excellent.py` migrated; custom-column configuration untested. |
| D17 | Multi-timeframe analysis — alignment, resampling, no-lookahead | تحلیل چند-تایم‌فریمی — هم‌ترازی، بازنمونه‌برداری، بدون نگاه به آینده | `IMPLEMENTED_TESTED` | `mtf.test.js` and `no-lookahead.test.js` for resampling and alignment, plus `panels.test.js` (MTF controller: base-timeframe mismatch refused, closed-bucket-only rows) and the DOM wiring test. |
| D18 | Backtesting — deterministic, costs, slippage, same-bar policy, metrics, risk analytics | بک‌تست — قطعی، هزینه‌ها، لغزش، سیاست کندل هم‌زمان، سنجه‌ها، تحلیل ریسک | `IMPLEMENTED_TESTED` | Migrated `engines/backtest.py` with its tests, plus `tests/product/test_backtest_envelope.py` (20 tests): bars digest, cost model, same-bar policy, payload digest, and a raised `TRUST_CONTRADICTION` when a run claims verification without historical provenance. |
| D19 | Optimization and walk-forward evaluation, robustness, leakage prevention | بهینه‌سازی و آزمون گام‌به‌گام، استحکام، جلوگیری از نشت داده | `IMPLEMENTED_PARTIALLY_TESTED` | `tests/product/test_walk_forward_reuse.py` (8 tests) exercises the migrated walk-forward engine directly: rolling disjoint test windows, per-fold seed derivation, out-of-sample confirmed exactly once per fold, reproducibility digest stability, and an envelope binding the fold table to the exact bars. Walk-forward efficiency reporting is still not computed. |
| D20 | Strategy lifecycle governance DRAFT→…→PAPER-ELIGIBLE with no auto-promotion | حاکمیت چرخه عمر استراتژی بدون ارتقای خودکار | `IMPLEMENTED_TESTED` | `services/chart_api/lifecycle.py` + `tests/product/test_lifecycle.py` (21 tests) and `test_product_routes.py`: six ordered states, skip and backwards transitions refused, human-only approval, self-approval refused, evidence required per state, no automatic promotion, and refusals recorded in the audit trail. |
| D21 | AI chart analysis, Golden Set evaluation, bounded research memory | تحلیل نمودار با هوش مصنوعی، ارزیابی Golden Set، حافظه پژوهشی کرانمند | `IMPLEMENTED_PARTIALLY_TESTED` | `services/chart_api/ai_analysis.py` + `tests/product/test_ai_analysis.py` (10 tests): the advisory-only seam refuses with `AI2_DISABLED` while the gate is closed and with `AI2_NO_PROVIDER` even if the gate were opened, produces an audit record either way, and contains no network or execution surface. No provider is implemented, by decision. |
| D22 | Windows application — packaging, installer, multi-window, monitor behaviour | برنامه ویندوز — بسته‌بندی، نصب‌کننده، چند-پنجره، رفتار مانیتور | `BLOCKED` | No Windows host, installer toolchain or signing key in this environment; the order forbids inventing platform builds. Recorded as `H-04` for the owner. Only the migrated `electron/` shell exists. |
| D23 | Android application — real app, gestures, lifecycle, APK/AAB | برنامه اندروید — اپ واقعی، اشاره‌ها، چرخه عمر، APK/AAB | `BLOCKED` | No Android SDK, device or keystore in this environment. The source repository holds a Capacitor config and a README only. Recorded as `H-04`. |
| D24 | Security, performance and competitive benchmark | امنیت، کارایی و بنچمارک رقابتی | `PARTIAL` | Governance gates enforced and tested; five benchmark families measured with p50/p95 over 120 samples (still `PROVISIONAL`); competitor claims are dated and cited in `docs/benchmark/COMPETITIVE.md`; ~~two claims still `UNVERIFIED`~~ C-08 and C-09 were re-checked 2026-12-17 and the exact plan-row/existence claims were found on the live TradingView pricing page (COMPETITIVE §0); depth/quality of competitor backtesting and apps stays `UNVERIFIED`. No platform binaries, so the dimension cannot close. |


## 3a. Owner-dimension cross-reference (added 2026-12-12; browser column and annotations re-checked 2026-12-17 at `717abe6`)

"Browser" = headless Chromium 1259 via Playwright on a linux-aarch64 sandbox (local evidence on published SHA `717abe6`; `apps/web/e2e` is not a CI job). It is not device acceptance.

| Repo ID | Owner dimension(s) | Browser evidence at `717abe6` | Annotation (2026-12-17) |
| --- | --- | --- | --- |
| D01 | OD-01 | Yes — `apps/web/e2e/chart-types.spec.mjs` (3/3, 2026-12-17) | DEF-A6-001 fixed (real rendering). 13 UI chart types. Owner rows HLC area, Step line, Line+markers, Columns, High-low still not implemented |
| D02 | OD-01 | Yes — same spec (derived constructions) | 10R/100R/1000R: refused without tick data (`TICK_DATA_REQUIRED`); final semantics owner-gated (OD-Q3) |
| D03 | OD-01, OD-02 | No (no tick data source; refused in UI) | — |
| D04 | OD-02 | Yes — `apps/web/e2e/shell.spec.mjs` timeframe spec | 26 presets; Jalali/TSE/IFB calendars now in chart-core (`calendar.test.js`) |
| D05 | OD-01, OD-03, OD-20 (cross-cutting) | Partial — zoom/pan/resize keep drawings anchored (`drawings-edit.spec.mjs`), crosshair/time sync pixels (`layouts.spec.mjs`) | No dedicated D05 spec on `717abe6` (axis scaling, price-scale modes, historical navigation); execution order item (3) |
| D06a | OD-06 | No package UI spec | Registry in-memory; signing SEC-013 open |
| D06b | OD-06, OD-11 | n/a | Upstream engine; no editor |
| D07 | OD-05 | Partial — indicator dialog spec (10 legacy indicators) | 65 specs = 64 implemented + 1 owner-gated, independent Python references (`tests/reference`, 668 passed); web dialog exposes 10 |
| D08 | OD-04 | Yes — `drawings-tools.spec.mjs` (19/19), `drawings-edit.spec.mjs` | 17 tools; the horizontal-line one-click and in-page text-editor specs pass, which supersedes the DEF-A2-002 / DEF-A2-003 symptoms (no formal closure entry in `docs/qa/DEFECTS.md`) |
| D09 | OD-03 | Yes — `layouts.spec.mjs` (7/7) | 9 layouts up to 16 charts; link groups A–D |
| D10 | OD-03, OD-19 | — | Not on `717abe6`; execution order item (8) |
| D11 | OD-03, OD-23, OD-24 | Yes — `layouts.spec.mjs` "workspace: restored on reload…" | Workspace schema v3 |
| D12 | OD-23 | Yes — trust fields asserted in root `e2e/specs/api.spec.js` (CI on published SHA) | — |
| D13 | OD-24 | Yes — workspace JSON export/import (`layouts.spec.mjs`), drawings import/export (`drawings-edit.spec.mjs`), CSV import | Chart-data export not found; execution order item (4) |
| D14 | OD-07 | Yes, with one failing spec — `replay.spec.mjs` 3/4 (DEF-W4-001) | 9 speeds; multi-chart replay present |
| D15 | OD-08 | Yes (price/indicator alerts) — `wave2-ai.spec.mjs` | MTF alert conditions absent; execution order item (5) |
| D16 | OD-09 | Yes (watchlist/screener) — `wave2-ai.spec.mjs` | Custom columns absent; execution order item (6) |
| D17 | OD-10 | No (MTF panel has no browser spec) | Calendars exist; MTF UI flow unverified |
| D18 | OD-12 (+ part of OD-14) | Yes — `wave2-quant.spec.mjs` | Cost presets `PROVISIONAL` |
| D19 | OD-13 (+ part of OD-14) | Yes (WF OOS folds) — `wave2-quant.spec.mjs` | WFE computed in `services/quant/research.py:120` (`wfo_efficiency`) but **no test asserts it**; execution order item (7) |
| D20 | OD-16, OD-11 | Yes — lifecycle panel in `wave2-ai.spec.mjs` | Persisted (`test_lifecycle_persistence.py`); principals authenticated (`tests/security/test_sec016_ai_routes_authz.py`) |
| D21 | OD-15, OD-17 | Yes (refusal + evidence-grounded deterministic analysis) — `wave2-ai.spec.mjs` | LLM/AI-2 gated closed |
| D22 | OD-19 | — | Electron shell tested on Linux; installer/target machine blocked (H-04) |
| D23 | OD-18 | — | Capacitor project; APK/AAB blocked (no JDK/SDK, H-04) |
| D24 | OD-20, OD-21 | n/a | Should be split; perf thresholds `PROVISIONAL` (H-03); C-08/C-09 exact claims found 2026-12-17 (COMPETITIVE §0); competitor quality claims `UNVERIFIED` |
| — | **OD-22 Persian and Iran-Market Support** | Yes — `apps/web/e2e/persian.spec.mjs` | **No repository row exists.** Jalali axis, TSE/IFB sessions, price band (دامنه نوسان) in the engine now exist; holiday dataset `PROVISIONAL`; real TSE data owner-gated; adjusted series not implemented |
| — | OD-14, OD-16, OD-17 | — | No dedicated row (fragments under D18/D19/D20/D21). |

## 3b. Wave-4 re-evaluation at `717abe6` (2026-12-17) — no label changed

Each row was re-checked against evidence that now sits on the published SHA. A label moves only when the row's *missing* behaviour gained a feature-specific passing test; new evidence for behaviour already credited does not move a label.

| Row | Label | Re-evaluation |
| --- | --- | --- |
| D05 | `PARTIAL` (kept) | Browser evidence exists for parts (zoom/pan anchoring, sync pixels) but not for axis scaling, price-scale modes or historical navigation as a feature; dedicated D05 work is order item (3). |
| D10 | `NOT_IMPLEMENTED` (kept) | No detach/multi-monitor code on `717abe6`. A task now exists (order item 8), but that alone is not evidence; kept rather than moved to `PLANNED` to avoid a move without code. |
| D13 | `IMPLEMENTED_PARTIALLY_TESTED` (kept) | Workspace and drawings JSON export/import now browser-tested; chart-data export and integrity checksum still missing. |
| D15 | `PARTIAL` (kept) | Price and indicator alerts tested in API and browser; MTF conditions still absent. |
| D16 | `IMPLEMENTED_PARTIALLY_TESTED` (kept) | Watchlist/screener UI tested; custom columns absent. |
| D19 | `IMPLEMENTED_PARTIALLY_TESTED` (kept) | WFE is computed but unasserted; robustness analysis incomplete. |
| D22, D23 | `BLOCKED` (kept) | Build hosts/signing (H-04). |
| D24 | `PARTIAL` (kept) | Perf `PROVISIONAL`, no platform binaries, D24 not split. C-08/C-09 moved out of `UNVERIFIED` for their exact claims (COMPETITIVE §0, access 2026-12-17) — this does not lift D24, which is capped by the other two. |
| all `IMPLEMENTED_TESTED` rows | kept | Their feature tests run in CI on `717abe6` (runs `49900976172`, `49901006442`). D14 carries open DEF-W4-001 (keyboard step spec fails 3/3 locally); its unit and controller tests pass. |

## 4. Status distribution — unchanged from the Phase 3 checkpoint (`f4728c6`) to the published checkpoint `717abe6`

25 rows: 24 identifiers, with `D06` split into its two mandated tracks.

| Status | Count | Rows |
| --- | --- | --- |
| `IMPLEMENTED_TESTED` | 15 | D01, D02, D03, D04, D06a, D06b, D07, D08, D09, D11, D12, D14, D17, D18, D20 |
| `IMPLEMENTED_PARTIALLY_TESTED` | 3 | D13, D16, D19 |
| `PARTIAL` | 3 | D05, D15, D24 |
| `PLANNED` | 0 | — |
| `NOT_IMPLEMENTED` | 1 | D10 |
| `BLOCKED` | 2 | D22, D23 |
| `NOT_APPLICABLE` | 0 | — |
| `UNVERIFIED` | 0 rows | Competitor claims moved into `docs/benchmark/COMPETITIVE.md`; C-08 and C-09 were `UNVERIFIED` until 2026-12-17; their exact claims were found then (COMPETITIVE §0); competitor-quality claims remain `UNVERIFIED` |
| `PROVISIONAL` | 0 rows | The provisional thresholds are carried inside D24 |

D21 moved from `PARTIAL` to `IMPLEMENTED_PARTIALLY_TESTED`; D16 and D13 stayed where Phase 2 left them because no Phase 3 work touched them.
### Phase 3 movement and why

| Dimension | Phase 2 → Phase 3 | Reason |
| --- | --- | --- |
| D14 | `IMPLEMENTED_PARTIALLY_TESTED` → `IMPLEMENTED_TESTED` | The replay engine gained a real UI: play/pause, forward, backward, seek, speed control, audit records, and a tested refusal to rewind constructions that cannot be reconstructed backwards. |
| D17 | `IMPLEMENTED_PARTIALLY_TESTED` → `IMPLEMENTED_TESTED` | MTF moved from library-only to a controller and a panel, with the base-timeframe mismatch refused in a test rather than silently resampled. |
| D18 | `IMPLEMENTED_PARTIALLY_TESTED` → `IMPLEMENTED_TESTED` | The reproducibility envelope is now emitted and re-verified: bars digest, cost model, payload digest, and a trust contradiction raised when a claim outruns its provenance. |
| D20 | `IMPLEMENTED_TESTED` (no move) | Phase 2 credited the migrated lifecycle; Phase 3 added a product-owned state machine with the stricter rules the order requires (human-only approval, self-approval refused, evidence per state). The status did not change, the evidence did. |
| D21 | `PARTIAL` → `IMPLEMENTED_PARTIALLY_TESTED` | The advisory-only seam exists, refuses in two distinct ways, and audits both. It remains partial because no provider is implemented — deliberately, with `AI2_ENABLED=0`. |
| D22 | `NOT_IMPLEMENTED` → `BLOCKED` | The move is a correction of honesty, not of progress: the work cannot be done in this environment and is now recorded against the owner item `H-04`. |
| D23 | `NOT_IMPLEMENTED` → `BLOCKED` | As D22. |

### Phase 2 movement and why

Eleven dimensions moved up. Each move cites a test file executed in the checkpoint run recorded in `HANDOFF.md`; none was moved because a file now exists.

| Dimension | Phase 1 → Phase 2 | Reason |
| --- | --- | --- |
| D01 | `PLANNED` → `IMPLEMENTED_TESTED` | Seven render styles implemented over one OHLC series (code at `717abe6`: 8 UI styles incl. baseline + 5 derived = 13 UI chart types, `FEATURE_INVENTORY.md` §1), with a test that the data is not silently altered. |
| D02 | `IMPLEMENTED_PARTIALLY_TESTED` → `IMPLEMENTED_TESTED` | All four derived constructions plus range bars now have behavioural tests, including reversal and whole-brick cases. |
| D03 | `PLANNED` → `IMPLEMENTED_TESTED` | Volume and tick bars implemented; the tick validator defect found by the test was fixed in source. |
| D04 | `IMPLEMENTED_PARTIALLY_TESTED` → `IMPLEMENTED_TESTED` | Second, tick, range and volume frames parse, bucket and compare; the whole catalog is validated. |
| D06a | `NOT_IMPLEMENTED` → `IMPLEMENTED_TESTED` | Declarative package core, still separate from D06b. |
| D07 | `PARTIAL` → `IMPLEMENTED_TESTED` | Reference comparison now covers ADX, CCI and Williams %R; it found a genuine DI warm-up defect. |
| D08 | `NOT_IMPLEMENTED` → `IMPLEMENTED_TESTED` | Drawing model, hit-testing, persistence and dangling-anchor handling all tested. |
| D09 | `PARTIAL` → `IMPLEMENTED_TESTED` | Layout, sync policy and no-rebuild behaviour tested in Node against the real wiring. |
| D11 | `PARTIAL` → `IMPLEMENTED_TESTED` | Versioned workspace document with explicit v1 migration and rehydration. |
| D13 | `NOT_IMPLEMENTED` → `IMPLEMENTED_PARTIALLY_TESTED` | Import tested; workspace-file import UI missing. |
| D14 | `NOT_IMPLEMENTED` → `IMPLEMENTED_PARTIALLY_TESTED` | Replay engine tested and deterministic; UI is Phase 3. |

Dimensions that did **not** move are listed above with the specific missing behaviour, not with a general caveat.

## 5. Rules for changing a status

1. A status may only move up with a feature-specific test that passes on a pushed SHA; the SHA goes in the evidence column.
2. `IMPLEMENTED_TESTED` requires the test to exercise the behaviour, not the existence of a file.
3. Competitor cells stay `UNVERIFIED` until Phase 3 re-checks them against current public evidence, with URL and access date recorded.
4. The provisional performance thresholds stay `PROVISIONAL` until the owner approves them.

## History

- Until 2026-12-12 the header of this file read: "Status of this document: **Phase 2 checkpoint** (chart core + primary UX). Phase 1 remains the baseline for the Python service. …" while §3 and §4 already described Phase 3 movement. The label was corrected; the matrix rows and their labels are unchanged.
- Until 2026-12-12 §4 was titled "Status distribution at the Phase 2 checkpoint" although its counts include the Phase 3 moves (e.g. D14, D17, D18 at `IMPLEMENTED_TESTED`).
- Until 2026-12-12 row D14 stated "five speeds"; the code at `f4728c6` and `2ca488f` offers four.
- Until 2026-12-17 the header read: "Status of this document: **Phase 3 checkpoint on `main` `f4728c6`** (CI run `48503788309`), reconciled 2026-12-12 by Agent 2. …". Replaced by the `717abe6` header after the exec branch was published (draft PR #3).
- Until 2026-12-17 row D14 stated "four speeds" and D09 "layouts 1/2v/2h/4"; the code at `717abe6` has nine of each (`replay.js:30`, `workspace.js:13-25`). D08 cited "16 tests" (now 21) and D04 "12 tests" (11 at `717abe6`; the count was not re-verified for `f4728c6`).
- Until 2026-12-17 §3a marked every UI row "No (DEF-A6-001)"; DEF-A6-001 is fixed on `717abe6` and §3a now cites the browser specs.

## Wave 4 status update — 2026-12-17, published SHA `36cf125e6cb9c7e9b0881f62b6b31ed2cbc5bb77`

Supersedes the older row text above for the rows listed. CI on this SHA: push run `50130749568`, PR run `50130763791` (5/5 jobs green each: backend-tests, chart-core-tests, web-build-and-test, governance-gates, e2e-acceptance). The apps/web Playwright e2e is **not** part of CI; its results below are local evidence on this SHA.

| D-id | Status | Evidence on `36cf125` |
|---|---|---|
| D05 | `IMPLEMENTED_PARTIALLY_TESTED` | `apps/web/e2e/d05-real-render.spec.mjs` (real browser, 9 expected / 0 unexpected); gaps D05-GAP-1 (no zoom buttons) and D05-GAP-2 (no go-to-date) recorded as expected-fail tests |
| D10 | `IMPLEMENTED_PARTIALLY_TESTED` | `apps/web/src/detach.js`, `d10-detach.spec.mjs` 9/9 in 7 of 8 isolated runs (DEF-W4-005 intermittent, open); multi-monitor simulated only (`d10-probe.js`), no real second display |
| D13 | `IMPLEMENTED_TESTED` | workspace file export/import (picker + drop), checksum, migrations, strict schema incl. D16 `screener` section (DEF-W4-003 fixed); `workspace-io.test.js`, `d13-workspace-io.spec.mjs` 4/4 |
| D15 | `IMPLEMENTED_TESTED` | MTF alerts lifecycle created→armed→triggered→acknowledged/expired/disabled, hash-chained audit, crash/restart recovery without double-fire; pytest + chart-core tests; CI backend/chart-core green |
| D16 | `IMPLEMENTED_TESTED` | screener custom columns (client validator mirroring server DSL), filter/sort on columns, persistence and workspace import; `d16-screener-columns.spec.mjs` 5/5 |
| D19 | `IMPLEMENTED_TESTED` | walk-forward with OOS confirmed once per fold, one-at-a-time robustness; pytest; CI backend green |
| D24 | `PARTIAL` (`PROVISIONAL` thresholds) | Security: SEC closure matrix `docs/security/SEC_CLOSURE_MATRIX.md` (SEC-W4-001/002 fixed). Performance: wave-4 run, 5 families ≥100 samples, raw JSON `docs/benchmark/evidence/wave4/`, noisy host (load 5.6–15 on 2 CPUs) — quiet-host rerun owed. No platform binaries |
| D22, D23 | `BLOCKED` | unchanged (H-04) |
| D21 | `IMPLEMENTED_PARTIALLY_TESTED` | unchanged; live LLM provider not implemented, `LLM_PROVIDER_ENABLED=0` |
