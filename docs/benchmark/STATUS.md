# Benchmark Matrix v1.1 — D01–D24

Status of this document: **Phase 2 checkpoint** (chart core + primary UX). Phase 1 remains the baseline for the Python service. Every status below is evidence-backed; anything without a passing test on a pushed SHA is capped at `PARTIAL`.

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

**Open item for the owner:** the order forbids inventing the nine names and meanings of the source matrix, but the source matrix text was not supplied. The nine above are the nine the order itself defines or explicitly uses. If the source matrix used different labels, this table must be corrected against it before Phase 3 benchmarking — recorded in `HANDOFF.md` as `H-01`.

## 2. Dimension identifiers

The D01–D24 identifiers below follow the requirement clusters named in the Master Product Build Directive as restated in this order. The order requires `D06` to carry two separate tracks (declarative JSON indicator packages, and RSL strategy programs); both are shown, and neither is allowed to absorb the other. Recorded in `HANDOFF.md` as `H-02`: the exact source wording of each dimension must be confirmed against the original matrix.

## 3. Matrix

Status column reflects Phase 2 (chart core and primary UX), verified on pushed commit `c6a15cb` in CI run 48272563340 and in a fresh clone (see `RESULTS.md` R-10, R-11). Tests named are in `packages/chart-core/test/` and `apps/web/test/`; counts below are from the checkpoint run recorded in `HANDOFF.md`.

| ID | Dimension (EN) | بُعد (FA) | Phase 1 status | Evidence |
| --- | --- | --- | --- | --- |
| D01 | Standard chart types — candlesticks, hollow candles, volume candles, OHLC bars, line, area, Heikin-Ashi | انواع نمودار استاندارد — کندل، کندل توخالی، کندل حجمی، میله OHLC، خطی، ناحیه‌ای، هیکین‌آشی | `IMPLEMENTED_TESTED` | `packages/chart-core/test/constructions.test.js` (render styles do not alter data; Heikin-Ashi closed form) and `apps/web/test/app.test.js` (type picker swaps to a Line series). |
| D02 | Derived constructions — Renko, Kagi, Point & Figure, Line Break | ساخت‌های مشتق — رنکو، کاگی، نقطه‌و‌شکل، شکست خط | `IMPLEMENTED_TESTED` | `constructions.test.js`: Renko whole-brick and reversal cases, Kagi shoulders, P&F columns, Line Break, range bars span-check. |
| D03 | Volume-based and tick-based bars | میله‌های حجمی و تیک‌محور | `IMPLEMENTED_TESTED` | `constructions.test.js`: `validateTicks`, volume-bar threshold split, exact N-tick grouping with trailing partial bar labelled `tickCount`. Fixed a defect where tick streams were validated as OHLC bars. |
| D04 | Timeframes, second-based and tick intervals, conversions | تایم‌فریم‌ها، بازه‌های ثانیه‌ای و تیکی، تبدیل‌ها | `IMPLEMENTED_TESTED` | `timeframe.test.js` (12 tests): s/m/h/D/W/M, T/R/V families, bare-minute convention, Monday week buckets, `isFiner`, catalog self-check. |
| D05 | Scaling, zoom, pan, crosshair, time and price axes, historical navigation | مقیاس، زوم، جابه‌جایی، کراس‌هیر، محور زمان و قیمت، ناوبری تاریخی | `PARTIAL` | Crosshair and visible-range sync wired and tested in `apps/web/test/app.test.js`; zoom/pan/scaling behaviour is delegated to the library and has no browser-level test in this environment. |
| D06a | Declarative JSON indicator packages — schema, validation, sandbox, versioning, install/remove | بسته‌های شاخص JSON اعلانی — طرح‌واره، اعتبارسنجی، سندباکس، نسخه‌بندی، نصب/حذف | `IMPLEMENTED_TESTED` | `indicator-package.test.js` (11 tests): schema, limits, no-eval op whitelist, parameter bounds, install/upgrade/remove, frozen copies. No package browser UI yet. |
| D06b | RSL strategy programs — lexer, parser, AST, validator, runtime, budgets, versioning | برنامه‌های استراتژی RSL — واژه‌شناس، تجزیه‌گر، AST، اعتبارسنج، زمان‌اجرا، بودجه منابع، نسخه‌بندی | `IMPLEMENTED_TESTED` | `engines/strategy_dsl/*` with parser/validator/runtime/sandbox/MTF tests, all passing. |
| D07 | Independent reference calculations and numerical validation (ADX, CCI, Williams %R) | محاسبات مرجع مستقل و اعتبارسنجی عددی (ADX، CCI، ویلیامز %R) | `IMPLEMENTED_TESTED` | `indicators.test.js` compares SMA, EMA, ATR, ADX (+DI/−DI), CCI and Williams %R against independent implementations in `reference.js`. This comparison found and fixed a real DI warm-up defect. |
| D08 | Drawings and annotations — create, select, edit, delete, persist, coordinate stability | ابزارهای رسم و یادداشت — ایجاد، انتخاب، ویرایش، حذف، ماندگاری، پایداری مختصات | `IMPLEMENTED_TESTED` | `drawings.test.js` (16 tests): create/move/translate/lock/hit-test/serialise/dangling projection/Fibonacci; `app.test.js` creates lines from toolbar clicks and persists them. |
| D09 | Multi-chart workspace — 1/2/4 layouts, synchronized crosshair and time | محیط چند-نموداری — چیدمان ۱/۲/۴، کراس‌هیر و زمان همگام | `IMPLEMENTED_TESTED` | `workspace.test.js` (layouts 1/2v/2h/4, sync policy, no id duplication) and `app.test.js` (4 containers and 4 chart instances, no rebuild of existing panes). |
| D10 | Detachable windows, multi-monitor behaviour | پنجره‌های جداشدنی، رفتار چند-مانیتوری | `NOT_IMPLEMENTED` | No detachable window or multi-monitor handling. Phase 3. |
| D11 | Workspace persistence and independent chart configuration | ماندگاری محیط کار و پیکربندی مستقل نمودار | `IMPLEMENTED_TESTED` | `workspace.test.js`: schema v2, explicit v1 migration, injected-storage round trip, corrupt document raises a typed error; `app.test.js` rehydrates layout, indicators and drawings. |
| D12 | Trust and data-provenance layer | لایه اعتماد و منشأ داده | `IMPLEMENTED_TESTED` | `services/chart_api/trust.py` + `tests/product/test_trust_rules.py` (5 tests): `verified=False` ⇒ `SYNTHETIC_OR_PAPER`, user import retained, no automatic upgrade. |
| D13 | Import and export of series and workspaces | ورود و خروجی سری‌ها و محیط‌ها | `IMPLEMENTED_PARTIALLY_TESTED` | CSV import implemented and tested end-to-end (`adapter.test.js`, `app.test.js` including malformed file); workspace serialisation exists but there is no workspace-file import UI yet. |
| D14 | Replay — deterministic, speed control, seek, forward/backward stepping, event records | بازپخش — قطعی، کنترل سرعت، جست‌وجو، گام جلو/عقب، رکورد رویداد | `IMPLEMENTED_PARTIALLY_TESTED` | `replay.test.js` (14 tests): deterministic fingerprints, audit trail, seek, speed, replay-equals-full-series check, and honest refusal to rewind non-backtrackable constructions. No replay UI yet (Phase 3). |
| D15 | Alerts — creation, dedup, audit trail, MTF conditions, provenance | هشدارها — ساخت، حذف تکراری، ردّ حسابرسی، شرایط چند-تایم‌فریمی، منشأ | `PARTIAL` | `domain/governed_alerts.py`, `engines/strategy_alerts.py`, `api/alert_ops.py` migrated with tests; MTF conditions absent. |
| D16 | Watchlists and screening with custom columns | دیده‌بان و غربالگری با ستون‌های سفارشی | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/screener.py`, `filter_dsl.py`, `api/excellent.py` migrated; custom-column configuration untested. |
| D17 | Multi-timeframe analysis — alignment, resampling, no-lookahead | تحلیل چند-تایم‌فریمی — هم‌ترازی، بازنمونه‌برداری، بدون نگاه به آینده | `IMPLEMENTED_PARTIALLY_TESTED` | `mtf.test.js` and `no-lookahead.test.js`: resampling drops the open bucket, alignment maps only closed buckets, truncation proves no forward reads. Strategy-runtime integration remains in the Python layer. |
| D18 | Backtesting — deterministic, costs, slippage, same-bar policy, metrics, risk analytics | بک‌تست — قطعی، هزینه‌ها، لغزش، سیاست کندل هم‌زمان، سنجه‌ها، تحلیل ریسک | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/backtest.py`, `execution_model.py`, `metrics.py` with migrated tests; reproducibility metadata envelope not yet emitted. |
| D19 | Optimization and walk-forward evaluation, robustness, leakage prevention | بهینه‌سازی و آزمون گام‌به‌گام، استحکام، جلوگیری از نشت داده | `IMPLEMENTED_PARTIALLY_TESTED` | `backtest_optimizer.py`, `walk_forward.py`, `holdout.py` with tests; walk-forward efficiency reporting untested. |
| D20 | Strategy lifecycle governance DRAFT→…→PAPER-ELIGIBLE with no auto-promotion | حاکمیت چرخه عمر استراتژی بدون ارتقای خودکار | `IMPLEMENTED_TESTED` | `services/strategy_lab_service.py` + `api/strategy_lab.py`; migrated lifecycle tests pass. |
| D21 | AI chart analysis, Golden Set evaluation, bounded research memory | تحلیل نمودار با هوش مصنوعی، ارزیابی Golden Set، حافظه پژوهشی کرانمند | `PARTIAL` | Golden Set v1/v2 + evaluation harness migrated and tested; AI-2 seam disabled (`AI2_ENABLED=0`), advisory-only path unbuilt. |
| D22 | Windows application — packaging, installer, multi-window, monitor behaviour | برنامه ویندوز — بسته‌بندی، نصب‌کننده، چند-پنجره، رفتار مانیتور | `NOT_IMPLEMENTED` | Only the website `electron/` shell migrated. Phase 3. |
| D23 | Android application — real app, gestures, lifecycle, APK/AAB | برنامه اندروید — اپ واقعی، اشاره‌ها، چرخه عمر، APK/AAB | `NOT_IMPLEMENTED` | Source repository holds a Capacitor config and a README only. Phase 3. |
| D24 | Security, performance and competitive benchmark | امنیت، کارایی و بنچمارک رقابتی | `PARTIAL` | Governance gates enforced and tested; one endpoint measured with p50/p95 in `RESULTS.md`; competitor claims remain `UNVERIFIED`. |

## 4. Status distribution at the Phase 2 checkpoint

25 rows: 24 identifiers, with `D06` split into its two mandated tracks.

| Status | Count | Rows |
| --- | --- | --- |
| `IMPLEMENTED_TESTED` | 12 | D01, D02, D03, D04, D06a, D06b, D07, D08, D09, D11, D12, D20 |
| `IMPLEMENTED_PARTIALLY_TESTED` | 6 | D13, D14, D16, D17, D18, D19 |
| `PARTIAL` | 4 | D05, D15, D21, D24 |
| `PLANNED` | 0 | — |
| `NOT_IMPLEMENTED` | 3 | D10, D22, D23 |
| `BLOCKED` | 0 | — |
| `NOT_APPLICABLE` | 0 | — |
| `UNVERIFIED` | 0 | Competitor comparisons are collected in Phase 3, with URL and access date |
| `PROVISIONAL` | 0 rows | The provisional thresholds are carried inside D24 |

### Phase 2 movement and why

Eleven dimensions moved up. Each move cites a test file executed in the checkpoint run recorded in `HANDOFF.md`; none was moved because a file now exists.

| Dimension | Phase 1 → Phase 2 | Reason |
| --- | --- | --- |
| D01 | `PLANNED` → `IMPLEMENTED_TESTED` | Seven render styles implemented over one OHLC series, with a test that the data is not silently altered. |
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
