# Benchmark Matrix v1.1 — D01–D24

Status of this document: **Phase 1 checkpoint**. Every status below is evidence-backed; anything without a passing test on a pushed SHA is capped at `PARTIAL`.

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

Status column reflects Phase 1 (migration + foundation) only.

| ID | Dimension (EN) | بُعد (FA) | Phase 1 status | Evidence |
| --- | --- | --- | --- | --- |
| D01 | Standard chart types — candlesticks, hollow candles, volume candles, OHLC bars, line, area, Heikin-Ashi | انواع نمودار استاندارد — کندل، کندل توخالی، کندل حجمی، میله OHLC، خطی، ناحیه‌ای، هیکین‌آشی | `PLANNED` | Renderer migrated (`chart_pro.js`), no executed test. Phase 2. |
| D02 | Derived constructions — Renko, Kagi, Point & Figure, Line Break | ساخت‌های مشتق — رنکو، کاگی، نقطه‌و‌شکل، شکست خط | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/derived_charts.py` + `POST /api/v10/chartpro/{symbol}/derived`; migrated suites pass. Range-bar variants 10R/100R/1000R untested. |
| D03 | Volume-based and tick-based bars | میله‌های حجمی و تیک‌محور | `PLANNED` | Not present in migrated engines. Phase 2. |
| D04 | Timeframes, second-based and tick intervals, conversions | تایم‌فریم‌ها، بازه‌های ثانیه‌ای و تیکی، تبدیل‌ها | `IMPLEMENTED_PARTIALLY_TESTED` | `domain/timeframe_spec.py` + migrated tests; second/tick grids not covered. |
| D05 | Scaling, zoom, pan, crosshair, time and price axes, historical navigation | مقیاس، زوم، جابه‌جایی، کراس‌هیر، محور زمان و قیمت، ناوبری تاریخی | `PARTIAL` | UI implemented inside an untested renderer; no behavioural test. Phase 2. |
| D06a | Declarative JSON indicator packages — schema, validation, sandbox, versioning, install/remove | بسته‌های شاخص JSON اعلانی — طرح‌واره، اعتبارسنجی، سندباکس، نسخه‌بندی، نصب/حذف | `NOT_IMPLEMENTED` | Distinct from D06b; nothing exists. Phase 3. |
| D06b | RSL strategy programs — lexer, parser, AST, validator, runtime, budgets, versioning | برنامه‌های استراتژی RSL — واژه‌شناس، تجزیه‌گر، AST، اعتبارسنج، زمان‌اجرا، بودجه منابع، نسخه‌بندی | `IMPLEMENTED_TESTED` | `engines/strategy_dsl/*` with parser/validator/runtime/sandbox/MTF tests, all passing. |
| D07 | Independent reference calculations and numerical validation (ADX, CCI, Williams %R) | محاسبات مرجع مستقل و اعتبارسنجی عددی (ADX، CCI، ویلیامز %R) | `PARTIAL` | `indicator_reference.py` exists and is tested for a subset; ADX/CCI/%R equivalence not independently proven. Phase 2. |
| D08 | Drawings and annotations — create, select, edit, delete, persist, coordinate stability | ابزارهای رسم و یادداشت — ایجاد، انتخاب، ویرایش، حذف، ماندگاری، پایداری مختصات | `NOT_IMPLEMENTED` | No drawing model in migrated source. Phase 2. |
| D09 | Multi-chart workspace — 1/2/4 layouts, synchronized crosshair and time | محیط چند-نموداری — چیدمان ۱/۲/۴، کراس‌هیر و زمان همگام | `PARTIAL` | `chart_grid.js` layout only; no sync model, no test. Phase 2. |
| D10 | Detachable windows, multi-monitor behaviour | پنجره‌های جداشدنی، رفتار چند-مانیتوری | `NOT_IMPLEMENTED` | Phase 2/3. |
| D11 | Workspace persistence and independent chart configuration | ماندگاری محیط کار و پیکربندی مستقل نمودار | `PARTIAL` | `workspace.js` persists UI state only; no versioned workspace document, no test. |
| D12 | Trust and data-provenance layer | لایه اعتماد و منشأ داده | `IMPLEMENTED_TESTED` | `services/chart_api/trust.py` + `tests/product/test_trust_rules.py` (5 tests): `verified=False` ⇒ `SYNTHETIC_OR_PAPER`, user import retained, no automatic upgrade. |
| D13 | Import and export of series and workspaces | ورود و خروجی سری‌ها و محیط‌ها | `NOT_IMPLEMENTED` | Phase 2. |
| D14 | Replay — deterministic, speed control, seek, forward/backward stepping, event records | بازپخش — قطعی، کنترل سرعت، جست‌وجو، گام جلو/عقب، رکورد رویداد | `NOT_IMPLEMENTED` | `replay.js` is a UI stub. Phase 3. |
| D15 | Alerts — creation, dedup, audit trail, MTF conditions, provenance | هشدارها — ساخت، حذف تکراری، ردّ حسابرسی، شرایط چند-تایم‌فریمی، منشأ | `PARTIAL` | `domain/governed_alerts.py`, `engines/strategy_alerts.py`, `api/alert_ops.py` migrated with tests; MTF conditions absent. |
| D16 | Watchlists and screening with custom columns | دیده‌بان و غربالگری با ستون‌های سفارشی | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/screener.py`, `filter_dsl.py`, `api/excellent.py` migrated; custom-column configuration untested. |
| D17 | Multi-timeframe analysis — alignment, resampling, no-lookahead | تحلیل چند-تایم‌فریمی — هم‌ترازی، بازنمونه‌برداری، بدون نگاه به آینده | `PARTIAL` | `strategy_dsl` MTF runtime tested; no general alignment/resampling engine. Phase 3. |
| D18 | Backtesting — deterministic, costs, slippage, same-bar policy, metrics, risk analytics | بک‌تست — قطعی، هزینه‌ها، لغزش، سیاست کندل هم‌زمان، سنجه‌ها، تحلیل ریسک | `IMPLEMENTED_PARTIALLY_TESTED` | `engines/backtest.py`, `execution_model.py`, `metrics.py` with migrated tests; reproducibility metadata envelope not yet emitted. |
| D19 | Optimization and walk-forward evaluation, robustness, leakage prevention | بهینه‌سازی و آزمون گام‌به‌گام، استحکام، جلوگیری از نشت داده | `IMPLEMENTED_PARTIALLY_TESTED` | `backtest_optimizer.py`, `walk_forward.py`, `holdout.py` with tests; walk-forward efficiency reporting untested. |
| D20 | Strategy lifecycle governance DRAFT→…→PAPER-ELIGIBLE with no auto-promotion | حاکمیت چرخه عمر استراتژی بدون ارتقای خودکار | `IMPLEMENTED_TESTED` | `services/strategy_lab_service.py` + `api/strategy_lab.py`; migrated lifecycle tests pass. |
| D21 | AI chart analysis, Golden Set evaluation, bounded research memory | تحلیل نمودار با هوش مصنوعی، ارزیابی Golden Set، حافظه پژوهشی کرانمند | `PARTIAL` | Golden Set v1/v2 + evaluation harness migrated and tested; AI-2 seam disabled (`AI2_ENABLED=0`), advisory-only path unbuilt. |
| D22 | Windows application — packaging, installer, multi-window, monitor behaviour | برنامه ویندوز — بسته‌بندی، نصب‌کننده، چند-پنجره، رفتار مانیتور | `NOT_IMPLEMENTED` | Only the website `electron/` shell migrated. Phase 3. |
| D23 | Android application — real app, gestures, lifecycle, APK/AAB | برنامه اندروید — اپ واقعی، اشاره‌ها، چرخه عمر، APK/AAB | `NOT_IMPLEMENTED` | Source repository holds a Capacitor config and a README only. Phase 3. |
| D24 | Security, performance and competitive benchmark | امنیت، کارایی و بنچمارک رقابتی | `PARTIAL` | Governance gates enforced and tested; one endpoint measured with p50/p95 in `RESULTS.md`; competitor claims remain `UNVERIFIED`. |

## 4. Status distribution at the Phase 1 checkpoint

25 rows: 24 identifiers, with `D06` split into its two mandated tracks.

| Status | Count | Rows |
| --- | --- | --- |
| `IMPLEMENTED_TESTED` | 3 | D06b, D12, D20 |
| `IMPLEMENTED_PARTIALLY_TESTED` | 5 | D02, D04, D16, D18, D19 |
| `PARTIAL` | 8 | D05, D07, D09, D11, D15, D17, D21, D24 |
| `PLANNED` | 2 | D01, D03 |
| `NOT_IMPLEMENTED` | 7 | D06a, D08, D10, D13, D14, D22, D23 |
| `BLOCKED` | 0 | — |
| `NOT_APPLICABLE` | 0 | — |
| `UNVERIFIED` | 0 | Competitor comparisons are not published yet |
| `PROVISIONAL` | 0 rows | The provisional thresholds are carried inside D24 |

## 5. Rules for changing a status

1. A status may only move up with a feature-specific test that passes on a pushed SHA; the SHA goes in the evidence column.
2. `IMPLEMENTED_TESTED` requires the test to exercise the behaviour, not the existence of a file.
3. Competitor cells stay `UNVERIFIED` until Phase 3 re-checks them against current public evidence, with URL and access date recorded.
4. The provisional performance thresholds stay `PROVISIONAL` until the owner approves them.
