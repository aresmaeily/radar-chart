# RADAR CHART — Defect log (Independent QA, Agent 6)

Severity: **P0** blocks release / data-honesty or security breach · **P1** core workflow broken or test gate unreliable · **P2** wrong behaviour with a workaround / honesty-adjacent · **P3** polish, performance, consistency.
Build under test (wave 3): exec tip `0e96f27` merged into `agent6/qa-baseline`, plus the harness fixes below. Browser = headless Chromium 1259 (Playwright 1.66), SwiftShader, 1440×900 and 390×844 (mobile emulation). No physical device. Exploratory env: web build `/tmp/a6w3/xdist` (CSP connect-src → API) on :46183, real `uvicorn services.chart_api.app:app` on :46782 with test-only principals `qa-author`(author+operator), `qa-reviewer`, `qa-approver`, `qa-selfie`(author+reviewer+approver), `qa-dual`(reviewer+approver); default rate limits.

## Wave 3 defects

| ID | Sev | Area | Title | Status |
|---|---|---|---|---|
| DEF-W3-001 | P1 | QA harness | apps/web wave-2 E2E rebuilt the default dist while global-setup served `E2E_DIST` | **Fixed** (ba1f8a5) + regression test |
| DEF-W3-002 | P2 | QA harness | root `e2e/` suite stale vs wave-2 auth model and UI shell | **Fixed** (f5aa968), setup only |
| DEF-W3-003 | P2 | Timeframes / Jalali | Custom timeframe has no upper bound; synthetic feed fabricates 1500 bars back to negative/BCE timestamps; Jalali formatter throws uncaught for ≥5000D | Fixed (A3b 22a6d54) — Tested |
| DEF-W3-004 | P2 | Alerts | Price alert is created and armed with an empty / non-finite level (`value: null`) | Fixed (A3b 22a6d54) — Tested |
| DEF-W3-005 | P2 | Watchlists | Watchlist accepts any string as a symbol; some unknown strings get a synthetic "price" row | Fixed (A3b 22a6d54) — Tested |
| DEF-W3-006 | P3 | AI dock UI | Every refusal banner says «تلاش دوباره پس از 0 ثانیه» (retry after 0 s), also for 401/403/422 | Fixed (A3b 22a6d54) — Tested |
| DEF-W3-007 | P3 | Layouts (API mode) | 16-chart layout: each `/v1/bars` fetched twice; slots blank with no loading cue for ~2.5 s | Fixed (A3b f7d8f7d) — Tested |
| DEF-W3-008 | P3 | Drawings import | Import is O(n²): 1 000 drawings 333 ms, 5 000 drawings 4.3 s main-thread freeze; no size cap | Fixed (A3b 753c121) — Tested |
| DEF-W3-009 | P3 | Release metadata | Version strings disagree: `/health` + OpenAPI 1.0.0, CHANGELOG/desktop 0.2.0, apps/web 0.1.0 | Fixed (A3b 34e370e) — Tested |
| DEF-W3-010 | P3 (info) | API limits | Early 413 closes the socket mid-upload; Python `urllib` clients see ECONNRESET instead of the 413 body (curl/Playwright get 413) | Documented (A3b) — informational, no code change |

No P0 found in wave 3. The only P1 (DEF-W3-001) was small and in QA scope, so it was fixed with a regression test; P2/P3 product defects are outside QA's write scope (owners: A3a/A3b/A4/A7) and are left documented, per the assignment.

### DEF-W3-001 (P1, Fixed) — E2E rebuild wrote the wrong dist
- Repro (pre-fix, 0e96f27): `cd apps/web && E2E_DIST=/tmp/a6w3/dist2 E2E_PORT=4853 E2E_QUANT_API_PORT=8954 npx playwright test --config playwright.config.mjs wave2-quant` → 3 failed (API key / backtest / screener). `wave2-{ai,quant}.spec.mjs` called `build({quiet:true})` (writes `apps/web/dist`) to widen the CSP for their test API, but `global-setup.mjs` serves `E2E_DIST`, so the page kept the old CSP and every API call was blocked.
- Fix: `apps/web/e2e/wave2-api.mjs` `rebuildServedDist()` builds into `E2E_DIST` when set; both specs use it. Regression test `wave2-ai.spec.mjs` "DEF-W3-001: the SERVED build carries this run's CSP connect-src" fetches the served `index.html` and asserts the CSP contains this run's API origin.
- Evidence: `docs/qa/evidence/web-e2e-wave3.txt` (full suite with `E2E_DIST` set: 92 passed, 1 skipped).

### DEF-W3-002 (P2, Fixed) — root QA harness stale
- Symptom at 0e96f27: SEC-002 failed on its precondition (anonymous create now 401/503), E2E-05..10 and SECW-02 timed out on controls that moved (layout menu, tools tab, replay bar, `.tb-end`), E2E-06 read drawings from `charts[].drawings` (now `drawingsBySymbol`), E2E-08 parsed ASCII digits (status now Persian digits + a Jalali date), SECW-03 had become vacuous (window.prompt replaced by an in-page editor, so the payload was never entered).
- Fix (setup only, no assertion weakened): test-only principals in `e2e/specs/auth.js` → `CHART_API_PRINCIPALS_FILE` in `playwright.config.js` and `serve.sh`; SEC-001/002 create as author and VALIDATE with a server-issued report; SEC-002 attacker now holds a *valid* author key (stricter); navigation helpers in `e2e/specs/helpers.js`; SECW-03 types the payload into the editor and asserts the editor exists (added assertion).
- Evidence: `docs/qa/evidence/root-e2e-wave3.txt` (36/36).

### DEF-W3-003 (P2) — unbounded custom timeframe, implausible synthetic history, uncaught Jalali error
- Repro (synthetic feed, `?source=synthetic`): open the timeframe "more" control → type `400D` → apply. State: `timeframe=400D`, 1 500 bars, first bar `time=-50077440000000` (year ≈ −1617). `5000D`/`20000D`/`99999D`/`1200M` additionally raise uncaught `pageerror: Jalali year 40121 outside supported range 1..3177` (`chart-core/src/calendar/jalali.js:44 yearInfo ← nowruzEpochDay ← epochDayToJalali`), twice per apply. `30D` already starts in 1903 (negative epoch). The header shows the TF and the bars are labelled «ساختگی», so this is not a live-data claim, but the history is impossible and the error is unhandled.
- Expected: cap custom amounts per unit (or reject with the existing typed `invalid timeframe` toast) and/or bound the synthetic history to a plausible window; Jalali formatting should not throw out of a tick/crosshair formatter (fallback to ISO).
- Evidence: `docs/qa/evidence/w3/def-w3-003-99999D.png`, `explore1-chart-layout-replay-mobile.log` (custom-timeframe-fuzz). Owner: A3a (app) / A4 (chart-core calendar, synthetic feed).

### DEF-W3-004 (P2) — alert armed with no level
- Repro: AI dock → «هشدارها» → leave «سطح» empty (or type `-1e309` / `1e400`, which the number input turns into empty) → «ایجاد». No `#alert-error`; `localStorage['radar.wave2.alerts']` gets `{"kind":"price","value":null,"active":true}`; 4 such alerts were created in a row.
- Expected: refuse a non-finite level with an inline error (the server-side `/v1/alerts` validates; the local path does not).
- Owner: A3b (`apps/web/src/alerts-panel.js`).

### DEF-W3-005 (P2) — watchlist accepts unknown symbols
- Repro: AI dock → «دیده‌بان‌ها» → add `NOPE_SYMBOL` → row added with «—»; add `<img src=x onerror=...>` → row added, rendered as text (no XSS, `window.__xss` undefined, 0 `<img>`), **and shown with a synthetic price `۷٬۵۵۲٫۳۵ +۰٫۰۷٪`**. Persisted in `radar.wave2.watchlists`. The list footer says prices are SYNTHETIC_OR_PAPER, but a non-instrument row looking like a quote is honesty-adjacent.
- Expected: validate against the instrument catalogue (API `/v1/instruments` or the local fixture list) and refuse unknown symbols.
- Owner: A3b (`watchlist-panel.js`).

### DEF-W3-006 (P3) — "retry after 0 s" on non-retryable refusals
- Repro: any refusal in the dock (e.g. backtest without key → 401 AUTH_INVALID; strategy self-review → 403 SELF_REVIEW_REFUSED; screener syntax error → 422) renders «تلاش دوباره پس از 0 ثانیه». Only 429 carries `Retry-After` (verified: `retry-after: 2`).
- Owner: A3b (refusal renderer in `ai-panel.js`/`panel-dom.js`).

### DEF-W3-007 (P3) — API-mode 16-chart layout: duplicate fetches, no loading cue
- Repro: `?api=http://127.0.0.1:46782` → layout 16. Network log: 32 `/v1/bars` GETs in 6 s — every symbol of charts 2–16 requested twice. All 16 slots painted at p50 2 500 ms / p95 2 735 ms (n=10) vs 505/546 ms with the in-page feed (n=20); until then 7 slots are empty with no spinner or text.
- Evidence: `docs/benchmark/evidence/wave3-app-{api,synthetic}.json`, `docs/qa/evidence/w3/layout-16.png` (captured 1.5 s after the switch).
- Owner: A3b (`ApiFeedAdapter`) / A3a (slot loading state).

### DEF-W3-008 (P3) — drawings import is quadratic
- Repro: «اشیا» → «ورود JSON» with a valid `radar-chart/drawings` document of N horizontal lines: N=1 000 → 333 ms, N=5 000 → 4 325 ms (13× for 5×; `importDrawings` re-creates the immutable store per drawing). With ~6 000 drawings a wheel-zoom frame took 342 ms. Robustness is otherwise good: `__proto__` keys do not pollute, unknown types / non-finite points / non-JSON are refused with typed toasts, markup in text is inert.
- Owner: A3a/A4 (`chart-core/src/drawings.js` `importDrawings`).

### DEF-W3-009 (P3) — version strings disagree
- `/health` → `"version":"1.0.0"`, OpenAPI `info.version` 1.0.0 (`services/chart_api/app.py:94,173`), `/v1/meta` `contract_version: chart-api-v1.0.0`, `engine: @radar/chart-core@0.1.0`, `apps/web/package.json` 0.1.0, `apps/desktop/package.json` and CHANGELOG `[0.2.0]`.
- Owner: A7 (release) — single source of truth for the product version.

### DEF-W3-010 (P3, informational) — 413 vs connection reset
- `curl` and Playwright receive `413 PAYLOAD_TOO_LARGE` for a 2.4 MB body; Python `urllib` gets `ECONNRESET` because the server answers and closes before the upload finishes. The limit itself works (also for a lying Content-Length). Rate limiting is applied before the size check (a 2.4 MB body inside an exhausted bucket gets 429 first) — acceptable, noted.

## Wave-1 defects re-verified on the merged build

| ID | Wave-1 finding | Wave-3 result |
|---|---|---|
| DEF-A6-001 (P0) | app renders nothing (`addSeries` v5 on v4 lib) | **Resolved** — E2E-01..09 pass; 13 chart types paint (explore1 `chart-types`, `bad: []`) |
| DEF-A6-005 | renko/range "Value is null" | **Resolved** — renko, range, line-break, kagi, P&F paint without error |
| DEF-A6-006 | timeframe ignored by fixture | **Resolved** — E2E-04 repaints on TF change |
| DEF-A6-007 | extra layout charts get no data | **Resolved** — E2E-07 (1/2v/2h/4) and 16-chart layout all paint |
| DEF-A6-008 | fixture bars dated into 2028 | **Resolved** for built-in TFs (last bar 1405/09/18 = 2026-12-09 < today); see DEF-W3-003 for custom TFs |
| DEF-A6-009 | trend line saved but not drawn | **Resolved** — E2E-06 |
| SEC-001..005 | lifecycle authz, forged evidence, client trust, alert-ops fail-open, body limit | **Resolved** — root e2e SEC-001..008 pass on the wave-2 auth model; browser SoD verified (see FINAL_QA_REPORT §Security) |

## Wave-3 fix pass (Agent 3b, 2026-12-16)

Every fix has a regression test. Verified failing on the pre-fix source by reverting it: the Python tests (W3-004 server, auth alignment), W3-007 (e2e: 15 duplicate fetches, no cue) and W3-008 (e2e/bench timings). The other web unit tests import helpers the fix adds, so they cannot run on the old source.

| ID | Fix | Regression tests | Evidence |
|---|---|---|---|
| DEF-W3-003 | Every timeframe (picker or typed) is checked with chart-core `parseCustomTimeframe` (`CUSTOM_INTERVAL_BOUNDS`: D ≤ 365, W ≤ 52, M ≤ 12, h ≤ 24, m ≤ 1440, s ≤ 3600); refusal = Persian toast «خارج از بازه مجاز… بین 1 و 365» + `aria-invalid`. Synthetic feed never dates a bar before 1990-01-01 (`SYNTHETIC_HISTORY_FLOOR_MS`); an interval where not one closed bar fits is refused with typed `PARAM_OUT_OF_BOUNDS`. `formatDate` / `chartFormatters` catch out-of-range Jalali years and fall back to ISO (`+040000-01-01`). | `apps/web/test/qa-wave3.test.js` (3 tests); `apps/web/e2e/qa-wave3.spec.mjs` "DEF-W3-003" (no `pageerror`, first bar ≥ 1990 at 365D and 30D) | e2e run below |
| DEF-W3-004 | `finiteLevel()`: null / '' / NaN / ±Infinity / booleans are not a level (`Number(null)===0` was the hole). Inline `#alert-error` + `aria-invalid`; old null-level alerts dropped on load. Server `validate_rule`: level must be a finite number → `422 INVALID_INPUT` (also for JSON `NaN`/`Infinity` tokens and indicator levels). | `qa-wave3.test.js` (2); e2e "DEF-W3-004"; `tests/product/test_api_v1_signals.py::test_def_w3_004_price_alert_without_a_finite_level_is_refused_422` | — |
| DEF-W3-005 | `resolveSymbol()` accepts only catalogue instruments (`app.getState().symbols` = `/v1/instruments` + local list): exact id/name, or the top search hit when the typed text is part of its id/name. Unknown → `#wl-error` «…در فهرست نمادها نیست» + `aria-invalid`, nothing persisted. Rows saved by older builds for non-instruments show «ناشناخته» and are never sent to the adapter (no demo price). | `qa-wave3.test.js` (2); e2e "DEF-W3-005" (incl. markup payload, `window.__xss` undefined) | — |
| DEF-W3-006 | `parseRetryAfter()`: absent/blank/garbage → `null`; delta-seconds or HTTP-date → `ceil`, min 1 s. `refusalBox` / `describeApiError` show the hint only when a value exists (Persian digits). 401/403/422 carry no hint. | `qa-wave3.test.js` (2) | — |
| DEF-W3-007 | App-level shared series requests: identical concurrent (adapter source, symbol, timeframe, limit) loads share one promise (+5 s memo, key includes the adapter's source mode/API state; cleared on data-source apply). Slot without data shows «در حال بارگذاری داده…» (`role=status`, `aria-busy=true`, spinner, reduced-motion safe). | `qa-wave3.test.js` "DEF-W3-007"; `apps/web/e2e/qa-wave3-api.spec.mjs` (real chart_api) | `docs/qa/evidence/w3-fixes/def-w3-007.txt`: boot+layout-16 33 → 18 `/v1/bars`, dupes 15 → 0, all 16 painted 5.4 s → 1.2 s (n=1) |
| DEF-W3-008 | `importDrawings` builds one store in one pass (was 2 store copies per drawing). Caps: `MAX_IMPORT_DRAWINGS`=5 000 per symbol (typed `TOO_MANY_DRAWINGS`, Persian toast naming the cap), files > 5 MB refused before reading. Object tree lists the newest 300 (+ selected) with a «و N ترسیم قدیمی‌تر» note. | `packages/chart-core/test/drawings-import-scale.test.js` (3); e2e "DEF-W3-008" (longest main-thread task < 1.5 s, cap message) | `docs/qa/evidence/w3-fixes/def-w3-008.txt`: core 5 000: 4 499 → 21 ms; app longest task 2 468 → 169 ms (n=1) |
| DEF-W3-009 | Repo-root `VERSION` (0.2.0) is the single source: `scripts/release/version.mjs --write/--check` (web/desktop/android packages + locks, android `versionName`, CHANGELOG heading); API `/health.version`, OpenAPI `info.version`, new `/v1/meta.product_version` read it (`services/chart_api/version.py`). Contract (`chart-api-v1.0.0`) and engine (`@radar/chart-core@0.1.0`) stay component versions (docs/release/VERSIONING.md). `make release-artifacts` refuses on drift. | `tests/product/test_version_single_source.py` (5) | contract snapshot re-exported (adds `product_version`) |
| DEF-W3-010 | Documented in `docs/contracts/CHART_API_V1.md` (body limit / early 413 / client advice). No code change. | — | — |
| (alignment) | Quant mutating routes with no principal configured: `503 AUTH_NOT_CONFIGURED` → `401 AUTH_INVALID`, `detail.ai_code=AUTH_NOT_CONFIGURED` (same as `/v1/ai/*`); role refusals carry `ai_code=ROLE_REQUIRED`, `required_role`. Lifecycle routes unchanged (503). | `tests/product/test_api_v1_quant.py` (2 new); `qa-wave3.test.js` (client treats it as an auth refusal) | `docs/contracts/CHART_API_V1.md` auth table |

## Wave 4 (2026-12-17) — found by D05 real-browser verification (`apps/web/e2e/d05-real-render.spec.mjs`)

### DEF-W4-001 (P2, Fixed 2026-12-17) — three sample symbols have a perfectly flat synthetic series
- Observed in the 16-chart layout screenshot (`docs/qa/evidence/d05/07-layout-16.png`): شستا, کگل, کیمیاتک draw a flat line, legend change `+۰٫۰۰%`. All 1 500 daily bars have the same price (9491 / 2175 / 7415) and high = low (checked in Node with `SyntheticFeedAdapter.getSeries`, clock 2026-12-15).
- Root cause (verified by computation): `apps/web/src/synthetic-feed.js` `getSeries` computes `volatility: (0.008 + ((symbolHash >> 8) % 10) / 1000) * …`. `hash()` returns an unsigned 32-bit value (`>>> 0`); for hashes ≥ 2³¹ the signed shift `>> 8` is negative, so `% 10` is in −9..0. For these three symbols it is −8 → volatility exactly 0. Other symbols get a silently reduced volatility (e.g. TEST −1 → 0.007); a −9 would give a negative volatility.
- Impact: demo data only (SYNTHETIC_OR_PAPER), but 3 of 12 sample instruments look broken and any feature exercised on them (indicators, alerts, screener, replay) sees a constant series. Fix: `>>> 8` in `apps/web/src/synthetic-feed.js` (orchestrator, wave 4). Regression test `apps/web/test/synthetic-feed-volatility.test.js`: red on the old code (`شستا: series is flat (1 distinct closes)`), green after. Note: other symbols' synthetic volatility changes slightly (seeded data, SYNTHETIC_OR_PAPER).
- The D05 layout test does not depend on it: it asserts each candle colour is painted exactly when the visible data contains candles of that direction.

### DEF-W4-002 (P1, Fixed 2026-12-17, 57882b7) — desktop toolbar overflowed in RTL; replay and usability e2e failed
- Symptoms: `apps/web/e2e/replay.spec.mjs` "pick the start bar…" cursor −1 (3/3); `usability` spec `#reset-button` not in view. Both also failed on 5c23327 and 717abe6 — not a code regression.
- Root cause: fallback fonts installed on the host at 2026-12-16 20:33 UTC render Persian labels wider; `.topbar` (no wrap) reached 1473 px in a 1440 px window, overflowed past the left edge in RTL, put `#reset-button` at x=−25 and squeezed icon buttons to 15 px. The replay test's focus click at (5,5) hit Reset workspace, ending replay. A real user with those fonts would see the same clipped toolbar.
- Fix: `apps/web/styles.css` — controls keep natural size, only brand text and symbol search shrink; 761–1400 px collapses indicator/replay/AI labels to icons (title kept as accessible name). Regression e2e in `apps/web/e2e/shell.spec.mjs` (no overflow at 1440/1366 px, every control on screen, icon buttons ≥ 32 px): red on old CSS, green after. No assertion changed.

### DEF-W4-003 (P2, Fixed 2026-12-17) — workspace file with a screener section could not be imported (D13 × D16 integration)
- Found by the full web e2e on the integrated exec (`d16-screener-columns.spec.mjs` "…restored by a workspace import file": 2 columns stayed instead of 1). Each branch passed alone.
- Root cause: D16 keeps the screener config in the workspace document under `screener`; D13's strict schema (`packages/chart-core/src/workspace-io.js` `WORKSPACE_KEYS`) did not know the key, so validation refused the file with `UNKNOWN_KEY` (and export would have dropped it).
- Fix: optional `screener` section with structural validation and bounds (≤10 columns, name ≤32, label ≤40, expr ≤160, filter ≤500, decimals 0..8, version 1, unknown keys refused); expressions are still compiled by the screener panel and the server DSL on apply. Test: `packages/chart-core/test/workspace-io.test.js` "D16 screener section…" (red on old code, green after); d16 e2e 5/5, d13 e2e 4/4.

### DEF-W4-004 (P2, Fixed 2026-12-17) — switching to the synthetic feed was overwritten by late API responses
- Symptom: `wave2-ai.spec.mjs` "settings: switching the data source…" — status stayed `api` (the long-open "wave2-ai shard 2/2" failure). Deterministic on the integrated build.
- Root cause (traced in a real browser by instrumenting `setStatus`): the switch called `prefetch()` → `synthetic-selected`, but `/v1/bars` requests started earlier in API mode (16-chart load) resolved afterwards and `getSeries` set the status back to `api` and returned API bars. A real user switching source during loading would see the wrong source label and API data.
- Fix: `apps/web/src/api-client.js` `getSeries` re-checks the mode after the await and answers from the source in force. Unit test `api-client.test.js` "DEF-W4-004…" (red before, green after); wave2-ai e2e 10/10.

### DEF-W4-005 (P3, Open — intermittent) — d10 "closing the child reattaches…" e2e flake
- Full web e2e on the integrated build: failed once ("Target page, context or browser has been closed" on the child window's own return button, which closes that window). Test harness race fixed (click with `noWaitAfter`, only the page-closed error tolerated; close and reattach still asserted). After that fix: 1 failure in 8 isolated runs of `d10-detach.spec.mjs` (9 tests), cause not captured. Treated as open; D10 stays IMPLEMENTED_PARTIALLY_TESTED.

### D05-GAP-1 (Open, feature gap) — no on-screen zoom controls
- Zoom works by mouse wheel (verified: visible range 164 → 123 bars, bar spacing 6.35 → 8.45 px, pixels change, axes stay consistent). There is no zoom-in/zoom-out button in the toolbar. Recorded as an expected-fail test (`test.fail`), which turns red when such controls ship.

### D05-GAP-2 (Open, feature gap) — no go-to-date control
- Historical navigation works by dragging (19 drags reach bar 0 = 2022-11-01, painted and labelled correctly). There is no go-to-date control. Expected-fail test as above.

### D05 observation (not a defect) — drag origin
- Lightweight Charts v4.2.0 takes the first pointer move after mousedown as the drag origin (1 move → 0 px pan, 2 moves of 150 px → 150 px, 60 moves of 5 px → 290 px), then tracks the pointer 1:1. The pan test allows exactly that (≤ 2 move steps).
