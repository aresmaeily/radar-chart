# RADAR CHART — Defect log (Independent QA, Agent 6)

Severity: **P0** blocks release / data-honesty or security breach · **P1** core workflow broken or test gate unreliable · **P2** wrong behaviour with a workaround / honesty-adjacent · **P3** polish, performance, consistency.
Build under test (wave 3): exec tip `0e96f27` merged into `agent6/qa-baseline`, plus the harness fixes below. Browser = headless Chromium 1259 (Playwright 1.66), SwiftShader, 1440×900 and 390×844 (mobile emulation). No physical device. Exploratory env: web build `/tmp/a6w3/xdist` (CSP connect-src → API) on :46183, real `uvicorn services.chart_api.app:app` on :46782 with test-only principals `qa-author`(author+operator), `qa-reviewer`, `qa-approver`, `qa-selfie`(author+reviewer+approver), `qa-dual`(reviewer+approver); default rate limits.

## Wave 3 defects

| ID | Sev | Area | Title | Status |
|---|---|---|---|---|
| DEF-W3-001 | P1 | QA harness | apps/web wave-2 E2E rebuilt the default dist while global-setup served `E2E_DIST` | **Fixed** (ba1f8a5) + regression test |
| DEF-W3-002 | P2 | QA harness | root `e2e/` suite stale vs wave-2 auth model and UI shell | **Fixed** (f5aa968), setup only |
| DEF-W3-003 | P2 | Timeframes / Jalali | Custom timeframe has no upper bound; synthetic feed fabricates 1500 bars back to negative/BCE timestamps; Jalali formatter throws uncaught for ≥5000D | Open |
| DEF-W3-004 | P2 | Alerts | Price alert is created and armed with an empty / non-finite level (`value: null`) | Open |
| DEF-W3-005 | P2 | Watchlists | Watchlist accepts any string as a symbol; some unknown strings get a synthetic "price" row | Open |
| DEF-W3-006 | P3 | AI dock UI | Every refusal banner says «تلاش دوباره پس از 0 ثانیه» (retry after 0 s), also for 401/403/422 | Open |
| DEF-W3-007 | P3 | Layouts (API mode) | 16-chart layout: each `/v1/bars` fetched twice; slots blank with no loading cue for ~2.5 s | Open |
| DEF-W3-008 | P3 | Drawings import | Import is O(n²): 1 000 drawings 333 ms, 5 000 drawings 4.3 s main-thread freeze; no size cap | Open |
| DEF-W3-009 | P3 | Release metadata | Version strings disagree: `/health` + OpenAPI 1.0.0, CHANGELOG/desktop 0.2.0, apps/web 0.1.0 | Open |
| DEF-W3-010 | P3 (info) | API limits | Early 413 closes the socket mid-upload; Python `urllib` clients see ECONNRESET instead of the 413 body (curl/Playwright get 413) | Open (informational) |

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
