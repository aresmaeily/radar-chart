# REPORT — Agent 3b (Web ↔ API ↔ AI integration) — branch agent3b/web-integration

Base ad17914 → merged exec tips 0162231 (9890d1a), c1af88d (91527ca), d8830f9 (3f3174a).
Status vocabulary per charter: Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified. **CI verified is not claimed** (no push). "Browser verified" below = headless Chromium (Playwright 1.66 / chromium-1259) against the real uvicorn `services.chart_api` in this worktree; no physical device.

## Progress log (one line per item)
- Item 1 api-client.js (2a91ee5): typed /v1 + /v1/ai client (timeouts, X-API-Version check, refusal normalisation, ApiRefusal vs ApiUnreachable), ApiFeedAdapter with labelled synthetic fallback, settings. Implemented, Tested.
- Items 2–4 (fe911bf): AI dock (brain panel, strategy designer, watchlists, alerts, screener, backtest, data-source settings + status bar); WAVE2 mount block in app.js. Implemented, Tested (unit).
- Item 5 (5a77a1a): Playwright E2E against the real chart_api. Browser verified (headless Chromium).
- Item 6 (a4d171e): merged AI refusal envelope (error.code + detail.ai_code; capability-off 503 = refusal; 429 Retry-After); contract 1.1 patterns/confluence/risk; «چرا؟» via /v1/ai/why; E2E builds dist with CSP connect-src for the test API.
- Item 7 (b5c174d, 9c6c8ff): wired Agent 4's quant backend (details below). Implemented, Tested (unit, fake fetch), Browser verified.
- Item 8 (cddf692): wave2-ai E2E adapts to the merged quant backend (designer hook connected, /v1/screener path); old branches kept for a backend without them.
- Item 9 (3f3174a merge, 636b233): merged d8830f9 (agent3a UX + agent4 quant + agent8 SEC-016/SEC-002); index.html conflicts resolved keeping both sides (#ai-toggle + agent3a #panel-toggle; #data-source-status + agent3a #status-session); SEC-016 client contract applied.

## What changed in this wave (files, all apps/web)
- `src/api-client.js` — `detectFeatures(routes)` / `client.features()` from `/openapi.json` (no 404 probes); quant methods `strategies, backtest, backtestResult, walkforward, walkforwardResult, alerts.{list,get,create,remove,evaluate,inbox}, screener, screenerFields, indicatorSpec`; AI extras `setKillSwitch, memoryEpisodes, addLesson, curateLesson, predict, prediction, maturePrediction, calibration`. `X-API-Key` only with `{auth:true}`: POST backtest/walkforward, POST/DELETE alerts, alerts/evaluate, and AI orchestrate, narrate, kill-switch POST, research/run, strategy/design, candidate backtest/review/decision, memory lessons(+curate), predictions(+mature). Reads (GET, screener, indicators, analyze/why/explain/validate) never carry it. Key is held in a closure: `setApiKey/hasApiKey` only, never on the client object, in stats or errors. `loadApiKey/saveApiKey` = **sessionStorage only** (`radar.wave2.api-key`); data settings in localStorage never contain it. `isAuthRefusal` + Persian hint pointing at «تنظیمات».
- `src/ai-panel.js` — settings: password field `#api-key`, save/clear, `#api-key-state`; `mountAiDock({session})`; orchestrate sends no body `actor`.
- `src/backtest-panel.js` — rewritten around feature detection: `/v1/backtest` form (template from `/v1/strategies` + typed params, or RSL-1 text; cost preset incl. `tse` PROVISIONAL; data = active chart bars or server seeded series), metrics (`total_return, cagr, max_drawdown, sharpe, sortino, profit_factor, win_rate, trades, exposure, fees, buy&hold`), equity curve on `<canvas id=bt-equity>`, trades table, engine limitations, run_id/digest; walk-forward (editable JSON grid, windows sized to the bars), fold table IS/OOS + summary + multiple-testing note. Trust banner always via `displayTrust` → `SYNTHETIC_OR_PAPER` (or USER_IMPORTED), never verified/live. Legacy `/api/v10/strategylab/backtest` kept when present; designer hook status shown.
- `src/screener-panel.js` — prefers `POST /v1/screener` (conditions → upstream DSL via `conditionsToExpression`, or typed expression, presets from `/v1/screener/fields`); server order kept; an honest refusal is SHOWN (no silent local re-run); only unreachable falls back to local, which uses `POST /v1/indicators/{id}` when published, else chart-core; `#screener-path[data-path]` says which.
- `src/alerts-panel.js` — server alerts section when `/v1/alerts` is published: optional "also on server" on create (`toServerAlert`, armed at the newest bar the chart shows; price-vs-line direction flipped to the server's indicator-vs-close form; channels `in_app` only), list/delete, evaluate on the active chart's shown bars (replay cutoff respected), inbox with trust label. Local in-browser alerts unchanged.
- `src/strategy-panel.js` — SEC-016: no `actor` input/body field (decider = key principal; note `#strategy-actor-note`), no actor on design; Persian hints for ROLE_REQUIRED, SELF_REVIEW/SELF_APPROVAL_REFUSED, DISTINCT_APPROVER_REQUIRED, IDENTITY_MISMATCH, ILLEGAL_TRANSITION.
- `index.html` — client gets `apiKey: loadApiKey(sessionStorage)`; dock gets `session`; merge-resolved containers.
- Tests: `test/wave2-quant.test.js` (21 tests, fake fetch shaped from real captured responses), `test/wave2-panels.test.js` (availability shape extended). E2E: `e2e/wave2-quant.spec.mjs` (new), `e2e/wave2-ai.spec.mjs` (adaptive), `e2e/wave2-api.mjs` (`repo`/`E2E_API_REPO`, `CHART_API_PRINCIPALS` with author/reviewer/approver test keys).

## Status per requirement
| Requirement | Status |
|---|---|
| Client against /v1/indicators, backtest, walkforward, strategies, alerts(+evaluate, inbox), screener(+fields) with feature detection | Implemented, Tested, Browser verified |
| X-API-Key on guarded routes only; key in sessionStorage only, never logged | Implemented, Tested (unit asserts exact guarded set + no leak), Browser verified (request header log; localStorage scan) |
| Screener prefers server | Implemented, Tested, Browser verified |
| Backtest panel: backtest/walk-forward, metrics + equity curve + trades, SYNTHETIC_OR_PAPER | Implemented, Tested, Browser verified (canvas pixels counted) |
| SEC-016 separation of duties in UI | Implemented, Browser verified (author→ROLE_REQUIRED 403; reviewer reviews; distinct approver approves) |
| CI verified | Not claimed (no push) |

## Commands and real output tails (worktree at 636b233, after merging d8830f9)
- `.venv/bin/python scripts/verify_import.py` → `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True`
- `.venv/bin/python -m pytest -q -p no:cacheprovider tests upstream/shekar-saham/backend/tests` → 1992 results: 1990 passed, 2 skipped (`ss`), 0 F/E, `EXIT 0` (this pytest config prints no final count line; counted from progress output).
- `(cd packages/chart-core && npm test)` → `# tests 178 # pass 178 # fail 0`
- `(cd apps/web && npm run build && npm test)` → `built 44 files, 804.6 KiB into apps/web/dist` · `# tests 153 # pass 153 # fail 0`
- `.venv/bin/python scripts/check_governance.py .` → `gates closed: scanned 226 source files, no gate opened`
- Web E2E (all 14 spec files incl. agent3a a11y/usability): `E2E_PORT=4797 E2E_API_PORT=8941 E2E_QUANT_API_PORT=8942 npx playwright test --config playwright.config.mjs` → `88 passed, 1 skipped (2.2m)`, `EXIT 0` (skip = wave2-quant "no quant routes" honesty test; backend publishes them).
- Pre-merge (cddf692) wave-2 E2E: wave2-ai 9/9 + wave2-quant 4 passed, 1 skipped ("no quant routes" honesty test, skipped because the backend publishes them; the same path is unit-tested).

## Findings fixed from live runs (real backend, not mocks)
- Walk-forward on the server series sized for 480 bars was refused (2 calendar years of TSE sessions < 477 needed); now sized for 400 (`SERVER_SERIES_BARS_ESTIMATE`).
- "Server series" for a local demo symbol (`TEST`) produced a 404 UNKNOWN_INSTRUMENT; now refused in-page (`NOT_AN_API_INSTRUMENT`) with no request.
- After the quant merge the designer hook is connected: approve straight from `backtest_attached` is ILLEGAL_TRANSITION; with SEC-016 the author's key gets ROLE_REQUIRED first. E2E now drives author → reviewer → approver.

## Backend gaps / notes for other agents
- `/v1/backtest` server series has no "N bars" parameter; the client can only estimate fold windows. A `count`/`bars_available` echo, or a walk-forward "auto windows" option, would remove the estimate (Agent 4).
- `/v1/screener` returns rows for the server's own universe; no way to restrict to the user's watchlist other than `instruments` (supported) — not yet exposed in the UI (scope note).
- Alerts evaluate uses caller bars keyed by instrument id; there is no server push (EXTERNAL_NOTIFICATIONS_ENABLED=0 and no scheduler) — evaluation is on user click only. Owner-gated.
- Quant routes return 401 `AUTH_INVALID` but SEC-016 AI routes report missing config as 401 with ai_code `AUTH_NOT_CONFIGURED` while quant `require_author` reports 503 `AUTH_NOT_CONFIGURED`: two shapes for the same condition (Agent 4/8 to align). Client handles both.
- A single browser session holds one key at a time; separation of duties means review/approval need switching keys in «تنظیمات». No per-role key slots (scope note; owner decision whether a multi-principal UI is wanted).
- `app.js` now has two `WAVE2-MOUNT` marker pairs: an empty placeholder inside `start()` (from the integrated base/agent3a) and mine at the end of `mountApp`. I did not touch the placeholder (outside my block); Agent 3a/orchestrator may remove it.

## Scope notes / not done
- Indicator catalog is used for feature detection and server-side indicator values in the screener fallback; no catalog browser UI (Agent 3a's indicator menu owns adding indicators).
- Monte Carlo (`monte_carlo` option of /v1/backtest) not exposed in the panel.
- Lifecycle writes are not made by any Agent 3b panel, so the SEC-002 lifecycle key requirement does not affect them.

## Side effects outside my worktree (disclosed)
- Ran a read-only uvicorn from `team/agent4` (port 8941, later via `E2E_API_REPO`) to capture real response shapes; the first manual run left `agent4/var/chart_lifecycle.sqlite-{wal,shm}` (gitignored, removed when the server stopped). Later runs used temp data dirs and `PYTHONDONTWRITEBYTECODE=1`. All servers I started on 8941/8942/4797 are stopped.

## Wave 3 — QA defect fixes (2026-12-16)
Merged `exec/master-directive-2026-12-11` @ 1c4d0b5. Commits: 22a6d54 (W3-003/004/005/006 + quant auth 401), f7d8f7d (W3-007), 753c121 (W3-008), 34e370e (W3-009), 529268c (DEFECTS.md, W3-010 doc), plus this report commit.

| Defect | Status | Tests |
|---|---|---|
| DEF-W3-003 TF bounds / synthetic history floor / Jalali no-throw | Fixed — Tested (unit + browser) | apps/web/test/qa-wave3.test.js; apps/web/e2e/qa-wave3.spec.mjs |
| DEF-W3-004 finite alert level (client + server 422) | Fixed — Tested | qa-wave3.test.js; qa-wave3.spec.mjs; tests/product/test_api_v1_signals.py |
| DEF-W3-005 watchlist only catalogue instruments, never priced if unknown | Fixed — Tested | qa-wave3.test.js; qa-wave3.spec.mjs |
| DEF-W3-006 Retry-After (absent → none, ceil ≥ 1 s) | Fixed — Tested (unit) | qa-wave3.test.js |
| DEF-W3-007 16-chart: shared requests + loading cue | Fixed — Tested (unit + real-API browser) | qa-wave3.test.js; apps/web/e2e/qa-wave3-api.spec.mjs; evidence def-w3-007.txt (33→18 /v1/bars, 0 dupes) |
| DEF-W3-008 linear import + caps + 300-row object tree | Fixed — Tested | packages/chart-core/test/drawings-import-scale.test.js; qa-wave3.spec.mjs; evidence def-w3-008.txt |
| DEF-W3-009 single product version (VERSION) | Fixed — Tested | tests/product/test_version_single_source.py |
| DEF-W3-010 early 413 vs ECONNRESET | Documented (docs/contracts/CHART_API_V1.md), no code change | — |
| Auth-unconfigured alignment (quant 503 → 401 AUTH_INVALID / ai_code AUTH_NOT_CONFIGURED) | Fixed — Tested | tests/product/test_api_v1_quant.py; qa-wave3.test.js; contract snapshot re-exported |

Suites (this worktree, after 529268c): verify_import ok=True (258); pytest tests+upstream 1998 passed / 2 skipped; chart-core 181/181; apps/web build 50 files + 167/167; governance gates closed (273 files); apps/web E2E (E2E_PORT=4797, run per spec file because of the 120 s tool limit) 97 passed / 1 skipped / 0 failed; root e2e 36/36 (58.4 s). Evidence: docs/qa/evidence/w3-fixes/{web-e2e,root-e2e,def-w3-007,def-w3-008}.txt.
Notes: (1) the root e2e ran with a temporary symlink e2e/node_modules → apps/web/node_modules (@playwright/test 1.66.0), removed after. (2) Pre-existing, not caused here: `tests/migration/test_runtime_data_isolation.py::test_the_imported_backend_agrees_with_the_harness` fails when run AFTER tests/product (create_app writes os.environ["RADAR_DATA_DIR"] = CHART_DATA_DIR without restore); the charter order (tests/ alphabetical: migration before product) passes. Owner: A8/A4 (data_dir.py) — not changed by me. (3) Lifecycle routes still answer 503 AUTH_NOT_CONFIGURED (not in scope).
