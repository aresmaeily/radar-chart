# REPOSITORY FORENSICS — baseline report (directive B1/B3)

| Field | Value |
| --- | --- |
| Version | 1.0.0 — 2026-12-12 (Asia/Tehran) |
| Author | Agent 2, branch `agent2/forensics` (worktree of the integration repo) |
| GitHub state fetched | 2026-12-12, read-only GitHub REST API (`repos/…`, `pulls?state=all`, `branches`, `tags`, `issues?state=all`, `actions/runs`, `actions/runs/{id}/jobs`) |
| Rule | Every number below was re-measured or re-fetched in this run; nothing is copied from older reports without saying so. No global completion % (directive Part K). |

## 1. Exact HEAD SHAs

| Repository | Ref | SHA | Source |
| --- | --- | --- | --- |
| `aresmaeily/radar-chart` | `main` | `f4728c67943b9cfea92d98c2371ff413d85d9151` | GitHub API `branches` |
| `aresmaeily/radar-chart` | `feat/radar-chart-three-phase-build` (origin) | `f4728c6…` (same) | GitHub API `branches` |
| `aresmaeily/radar-chart` | tags | none | GitHub API `tags` → `[]` |
| radar-chart integration (local, unpushed) | `exec/master-directive-2026-12-11` | `2ca488f` = `f4728c6` + directive file + DEF-001 (`package.json` test globs) | local `git log` |
| radar-chart agent worktrees (local) | `agent2/forensics`, `agent2b/competitive`, `agent3/chart-ux`, `agent4/data-quant`, `agent5/ai-brain`, `agent6/qa-baseline` | all branched from `2ca488f` | local `git branch -a` |
| `aresmaeily/shekar-saham` | `main` | `7a41563968dc5ac5d57f5f3d7ac3a674e735ee58` (2026-11-14 06:10 UTC, "CLOSURE record (docs-only…)") | GitHub API `commits/main` |
| `aresmaeily/shekar-saham` | `release/web-rc1` | `84576ce4103202e4395218fd629be6fcf85a5aad` | GitHub API `branches` |
| `aresmaeily/shekar-saham` | `v0/repository-access-verification-b6f5622a` | `9b30cbd` | GitHub API `branches` |
| shekar-saham local clone (`work/repos/shekar-saham`) | `exec/six-agent-2026-12-11` | `3808ef8` (1 commit ahead of `7a41563`, **not on GitHub**: branch absent from the API branch list) | local `git log` |

## 2. Branch, PR and issue state

### radar-chart

| # | Title | Head → base | State | Created / merged (Tehran) | Merge commit |
| --- | --- | --- | --- | --- | --- |
| PR #1 | RADAR CHART: standalone chart product, Phase 1-3 checkpoint (draft) | `aresmaeily2:feat/radar-chart-three-phase-build` `f4728c6` → `main` | closed, **merged=true** (draft flag true), merged_by `aresmaeily` | 2026-12-09 13:09 / 2026-12-10 11:51 | `f4728c6` (fast-forward) |
| PR #2 | Phase 1-3: radar chart three-phase build | `aresmaeily:feat/radar-chart-three-phase-build` `f4728c6` → `main` | closed, **merged=true**, merged_by `aresmaeily` | 2026-12-10 11:51 / 2026-12-10 11:51 | `f4728c6` (fast-forward) |

Both PRs report `merged=true` because GitHub marks every open PR whose head SHA lands on the base as merged; the actual merge was a fast-forward of `main` to `f4728c6`. Issues: none besides the two PRs (`issues?state=all` returns only #1 and #2). Repository `license` field: `null` (no `LICENSE` file at root — see DEF-A2-010).

### shekar-saham

| # | Title | State |
| --- | --- | --- |
| PR #2 | RC1 Final-SHA Acceptance: release/web-rc1 (84576ce…) | **open**, unmerged |

## 3. CI results and exact run IDs

### radar-chart (`.github/workflows/ci.yml`, single workflow, `total_count` = 3)

| Run ID | Event | Branch | SHA | Conclusion | Jobs (job id → conclusion) |
| --- | --- | --- | --- | --- | --- |
| `48503788309` | push | `main` | `f4728c6` | success | web-build-and-test 149004391090 ✓ · backend-tests 149004391402 ✓ · governance-gates 149004391473 ✓ · chart-core-tests 149004391577 ✓ |
| `48503786728` | pull_request | `feat/radar-chart-three-phase-build` | `f4728c6` | success | 149004385332 ✓ · 149004385899 ✓ · 149004385908 ✓ · 149004385912 ✓ |
| `48503032767` | push | `feat/radar-chart-three-phase-build` | `f4728c6` | success | 149001840687 ✓ · 149001841203 ✓ · 149001841239 ✓ · 149001841489 ✓ |

backend-tests steps: install → `verify_import.py` → migrated suites → product suites → governance scanner + `tests/governance`. CI pins **Node 20** and Python 3.12; local env is Node 22 (cause of DEF-001). No CI exists for `2ca488f` or any agent branch (push unavailable — owner blocker H-05).

### shekar-saham (reference)

| Run ID | Workflow | SHA | Conclusion |
| --- | --- | --- | --- |
| `43565027117` | CI | `7a41563` | success |
| `43565027016` | Windows installer artifact (OA-1) | `7a41563` | success |
| `43565027096` | Windows validation | `7a41563` | success |
| `46229368197` | CI (pull_request, PR #2) | `84576ce` | success |
| `46229368225` | Windows installer artifact (pull_request) | `84576ce` | success |
| `46229368232` | Windows validation (pull_request) | `84576ce` | **failure** |
| `43927351214` / `43927351164` / `43927351390` | CI / Windows validation / installer (push) | `84576ce` | success ×3 |

## 4. Working-tree state

| Tree | State |
| --- | --- |
| `work/team/agent2` before this work | clean on `agent2/forensics` at `2ca488f` |
| `work/repos/radar-chart` (integration) | clean (untracked `.venv/`, `__pycache__/` are ignored) |
| `work/repos/shekar-saham` | on unpushed `exec/six-agent-2026-12-11` (`3808ef8`); used read-only via `git show 7a41563:<path>` for traceability |

Observation: running the suites writes `__pycache__` into `upstream/shekar-saham/backend/**` (ignored by `.gitignore`, so the checksummed tracked files stay untouched; `verify_import.py` still `ok=True`).

## 5. Imported-file integrity and provenance

```
$ ../../repos/radar-chart/.venv/bin/python scripts/verify_import.py
entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True
```

`upstream/IMPORT_MANIFEST.json`: manifest_version 1.0.0, source `aresmaeily/shekar-saham@7a41563`, target baseline `1f95d7a`, `byte_for_byte_verbatim: true`, 96 seed patterns, 258 files, 3,797,691 bytes, 0 skipped by secret policy, **29 transitive files deliberately dropped** (website shell / AI-2 / multi-agent / scheduler: `app/main.py`, `api/auth.py`, `api/routes.py`, `api/scheduler_api.py`, `api/ai2_generation_api.py`, `api/ai_ma_api.py`, `api/product_loops_api.py`, `services/ai2_*`, `services/multi_agent_runtime.py`, `services/internal_scheduler.py`, `domain/multi_agent*.py`, `domain/declared_calendars.py`, …). Per-file: source path, blob SHA (source = destination), SHA-256, size, type, `import_status = IMPORTED_AND_VERIFIED_BY_CHECKSUM`, dependency reason (`seed:chart-product-entry-point` 209, `python-import:*` 49). `source_rehashed=0` here because `--source` was not passed; the 2026-12-09 run with `--source ../shekar-saham` re-hashed all 258 (HANDOFF record). Directory split of the 258: backend 167 (api 12, core 9, data 12, domain 40, engines 44, services 15, tests 29+fixtures), frontend 67, docs 17, electron 3, root 4.

Note: `domain/declared_calendars.py` (TSE/IFB declared calendars) was dropped as transitive — relevant to OD-22 (see `UPSTREAM_TRACEABILITY.md`).

## 6. Test inventory and results (re-run 2026-12-12 on `2ca488f`, this worktree)

| Suite | Command | Result (tail) |
| --- | --- | --- |
| Import integrity | `.venv/bin/python scripts/verify_import.py` | `entries=258 … ok=True` |
| Python (product + migrated) | `.venv/bin/python -m pytest -o addopts="" -q tests upstream/shekar-saham/backend/tests` | `965 passed, 2 skipped, 1 warning in 5.36s` |
| Skips | `-rs` | `SKIPPED [2] upstream/shekar-saham/backend/tests/test_data_trust_hardening.py: website-only endpoint /api/analyze\|/api/fundamental is not part of the chart product` |
| chart-core | `cd packages/chart-core && npm test` | `# tests 131 # pass 131 # fail 0 # skipped 0 # duration_ms 6831.98` |
| web build | `cd apps/web && npm run build` | `built 19 files, 319.8 KiB into apps/web/dist` |
| web tests | `cd apps/web && npm test` | `# tests 86 # pass 86 # fail 0 # duration_ms 6726.61` |
| Governance | `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 64 source files, no gate opened` |

Per-file test counts — product Python (117): `governance/test_gate_scanner.py` 12, `migration/test_import_integrity.py` 6, `migration/test_runtime_data_isolation.py` 3, `product/test_ai_analysis.py` 10, `test_backtest_envelope.py` 20, `test_chart_data.py` 10, `test_independence.py` 6, `test_lifecycle.py` 21, `test_product_routes.py` 16, `test_trust_rules.py` 5, `test_walk_forward_reuse.py` 8. Upstream migrated: 848 passed + 2 skipped (29 files). chart-core (131): adapter 8, constructions 17, drawings 16, index 2, indicator-package 11, indicators 15, mtf 7, no-lookahead 5, perf 5, replay 14, timeframe 11, trust 6, workspace 14. web (86): app 21, build 4, independence 4, panels 29, phase3-wiring 11, ui-state 17.

**What the tests do not prove:** all web tests use `apps/web/test/dom-stub.js` and a recording chart factory. No test loads the page in a browser. In real Chromium the app throws `this.chart.addSeries is not a function` (DEF-A6-001). Hence nothing in OD-01/03/04/07 is "Browser-device verified".

Reconciliation with HANDOFF: HANDOFF records chart-core 132 / web 87 / "combined 963 passed, 2 skipped". Measured: 131 / 86 / 965 passed + 2 skipped (848 + 117 = 965). The HANDOFF figures are arithmetic/recording errors (M-07).

## 7. Product architecture and dependency map

```
apps/web (static ES modules, no npm deps)
  ├─ src/app.js ── mountApp({adapters, storage, chartFactory})        ← index.html injects FixtureAdapter (seed 20240501)
  ├─ src/chart-view.js ── vendored LWC v4.2.0 (apps/web/vendor/…)     ← DEF-A6-001: v5 API calls
  ├─ src/panels.js (replay/MTF/package controllers), src/ui-state.js (fa/en, reducers)
  └─ imports ../../../packages/chart-core/src/*  (copied into dist/vendor/chart-core by build.mjs)
packages/chart-core (pure JS, Node ≥20, zero deps)
  constructions · timeframe · indicators(+reference) · drawings · workspace · replay · mtf · trust · indicator-package · data/adapter(Fixture, CsvImport)
services/chart_api (FastAPI)  ── NOT called by apps/web (no fetch in apps/web/src)
  app.py: assert_safe(Gates) → product router /api/v10/chart/* (programs, lifecycle, backtest/envelope, analysis)
          + 10 upstream routers via CHART_ROUTERS (chart, chart_pro, indicator_api, user_indicator_api,
            strategy_lab, analyst_api, data_quality_api, alert_ops, analytics, excellent)
  sys.path → upstream/shekar-saham/backend (imported verbatim as package `app`)
upstream/shekar-saham (read-only, checksummed)
Python deps: requirements-dev.txt → -r upstream/shekar-saham/backend/requirements.txt (fastapi 0.141.1, starlette 1.3.1,
  uvicorn 0.34.0, httpx 0.28.1, pydantic 2.13.4, numpy 2.2.1, cryptography 50.0.0, orjson 3.11.9, slowapi 0.1.9, tzdata 2026.3, …) + pytest, pytest-asyncio
```

OpenAPI of the running app (generated in-process, `RADAR_DATA_DIR=/tmp`): **64 paths / 69 operations**: `/health`, `/governance`, `/api/v10/chart/*` 7, `/api/v10/strategylab/*` 12, `/api/v10/user-indicators/*` 8, `/api/v10/dataquality/*` 6, `/api/v10/analytics/*` 5, `/api/v10/chartpro/*` 4, `/api/v10/indicators/*` 3, `/api/v10/analyst` 1, `/api/v08/chart` 2, `/api/v07/*` 9, `/api/alerts/*` 5. None requires authentication.

Independence (Part A1): the service does not import `app.main`/auth/scheduler/AI-2 (asserted by `tests/product/test_independence.py` and `FORBIDDEN_MODULES`). The web app runs without the service at all (in-page fixtures), which proves independence from the website but also means **web ↔ API integration does not exist** (DEF-A2-005).

## 8. Governance and security status

| Item | Status | Evidence |
| --- | --- | --- |
| Six gates closed (`AI2_ENABLED`, `SCHEDULER_ENABLED`, `LIVE_MARKET_DATA_ENABLED`, `BROKER_ORDERS_ENABLED`, `EXTERNAL_NOTIFICATIONS_ENABLED`, `LLM_PROVIDER_ENABLED`) | Implemented + Tested + CI verified | `services/chart_api/governance.py`, `scripts/check_governance.py` (AST + JS scan), `tests/governance/test_gate_scanner.py`, CI job `governance-gates` 149004391473 |
| Service refuses to start with an open gate | Implemented + Tested | `assert_safe` in `create_app` |
| `verified=False ⇒ SYNTHETIC_OR_PAPER` | Implemented + Tested + CI verified | `services/chart_api/trust.py`, `packages/chart-core/src/trust.js`, `test_trust_rules.py`, `trust.test.js` |
| AuthN/AuthZ on API | **Not implemented** | no dependency/guard on any route; lifecycle `author`/`actor` are body fields (DEF-A2-006) |
| CORS | default origin `http://localhost:5173`, credentials off, all methods | `app.py` |
| Security headers | `nosniff`, `no-referrer`, request id; no CSP on the web app's `index.html` | `app.py`, `apps/web/index.html` |
| Dependency advisories | orjson 3.11.9 is reported vulnerable (PYSEC-2026-4403/4405/4406, "no fixed release") by upstream local commit `3808ef8`; radar-chart imports it via mounted `api/strategy_lab.py:54`. **Not independently re-verified** here (no pip-audit run). | DEF-A2-009 |
| Secrets in Git | none found by the manifest's secret policy (0 skipped); not re-scanned with a dedicated tool in this run | manifest |

## 9. Platform build status

| Platform | Status | Evidence |
| --- | --- | --- |
| Web | Builds (`built 19 files, 319.8 KiB`); unit tests pass; **real-browser rendering fails** (DEF-A6-001) | §6; charter wave-0 |
| Windows | Blocked — no product shell; upstream `electron/{main.js,backend_service.js,package.json}` imported but launches the upstream website backend, not RADAR CHART; no Windows host; owner H-04 | `upstream/shekar-saham/electron/` |
| Android | Blocked — nothing in repo (upstream `android-app/` = README + `capacitor.config.json` only, not imported); no SDK/JDK/emulator in env | `git ls-tree 7a41563 android-app` |

## 10. Defects and technical debt (DEF-xxx)

| ID | Sev | Defect | Evidence | Owner agent |
| --- | --- | --- | --- | --- |
| DEF-001 | P1 (fixed on `2ca488f`) | `node --test test/` fails on Node 22 | `2ca488f` | A1 (done) |
| DEF-A6-001 | **P0** | `chart-view.js` calls v5 `chart.addSeries(kind, opts, pane)`; vendored LWC is v4.2.0 (`addCandlestickSeries`/…; no panes API). Real Chromium: `خطا: this.chart.addSeries is not a function`. Unit tests pass only via recorder stub. | `apps/web/src/chart-view.js:153,180,198`; vendor header "v4.2.0"; grep of vendor: 0 × `addSeries` | A3 |
| DEF-A2-002 | P1 | Horizontal-line drawing passes `price: null/undefined` to `createPriceLine` | `chart-view.js:221-223` | A3 |
| DEF-A2-003 | P2 | Text annotation via blocking `window.prompt` (not testable, not mobile-friendly) | `app.js:386` | A3 |
| DEF-A2-004 | P1 | `FixtureAdapter.getSeries` ignores timeframe: `syntheticSeries` uses default `stepMs = 86400000`, so `1m`, `1s`, `10R`, `100T` all show daily bars labelled with the chosen timeframe (mislabelled data) | `packages/chart-core/src/data/adapter.js:19-20,50` | A4 |
| DEF-A2-005 | P1 | Web app never calls `services/chart_api` (no `fetch` in `apps/web/src`); no versioned client contract | grep | A4 (API) + A3 (wiring) |
| DEF-A2-006 | P1 (security) | No authentication on any API route; lifecycle "self-approval refused" relies on self-declared `author`/`actor` strings in the request body | `routes.py:83,162-210`; `lifecycle.py:147` | A6 (threat model) + A4 |
| DEF-A2-007 | P2 | Lifecycle `REGISTRY` and indicator `PackageRegistry` are in-memory; state lost on restart (no persistence/backup) | `lifecycle.py` `REGISTRY`, `indicator-package.js:277` | A4 |
| DEF-A2-008 | P1 | 10R/100R/1000R: product `rangeBars` semantics differ from the original `build_range_bars` (seed, leg order, volume), and the web renders "range" with `rangeSize = 1 % of average close`, not r | `constructions.js:200-255`, `chart-view.js:35,54-56`, `upstream/…/forex_provider.py:441-502,538-556` | A4 (semantics) + A3 (wiring) |
| DEF-A2-009 | P2 (security) | orjson 3.11.9 reported vulnerable upstream; used by mounted `strategy_lab` router | §8 | A6 |
| DEF-A2-010 | P3 | No `LICENSE` file although README/NOTICE say MIT; GitHub license `null`; NOTICE lists only the upstream LWC copy, not `apps/web/vendor/…` | root listing, GitHub API | A1 (owner-approved text) |
| DEF-A2-011 | P2 (docs) | STATUS D14 claims "five speeds" — code has 4 (`1x,2x,5x,10x`) | `panels.js:31`, `replay.js:42` | A2 (fixed in STATUS annotation) |
| DEF-A2-012 | P2 (docs) | HANDOFF says PR unmerged, test counts 132/87/963 wrong; README says "Phase 2 is next" | §2, §6 | A2 (fixed in this branch) |
| DEF-A2-013 | P2 | Indicator catalog regression vs upstream: OBV, VWAP, New High Rate, A/D Line missing; no RSI/MACD/Bollinger/Stochastic independent reference | `indicators.js:16-27` vs `upstream/…/engines/indicator_catalog.py:215-541` | A4 |
| DEF-A2-014 | P2 | Replay offers 4 speeds; owner matrix and competitors: 9 | `panels.js:31` | A3 |
| DEF-A2-015 | P2 | Layouts limited to 1/2v/2h/4; upstream already had popup detach + cross-window sync (`chart_grid.js`) | `workspace.js:13-18` | A3 |
| DEF-A2-016 | P3 | Running the Python suite writes `__pycache__` under `upstream/shekar-saham/` (ignored, harmless to checksums, but pollutes the "verbatim" directory on disk) | §4 | A6 |
| DEF-A2-017 | P2 | Upstream `domain/declared_calendars.py` dropped from import as transitive; TSE/IFB declared calendars therefore unavailable to the product | manifest `dropped_transitive_by_exclusion_policy` | A4 |

## 11. Owner-gated decisions

| ID | Decision | Source |
| --- | --- | --- |
| H-03 | Make 40,000 bars/2 s and 1,000 pans/100 ms mandatory thresholds? (stay Provisional) | HANDOFF, directive D20 |
| H-04 | Windows/Android build hosts + signing material; signed vs unsigned | HANDOFF |
| H-05 | Push access for the engineering identity to `aresmaeily/radar-chart` (all agent branches are local-only; no CI possible) | HANDOFF, charter |
| OD-Q1 | Canonical status vocabulary | OWNER_MATRIX_MAPPING §4 |
| OD-Q2 | Re-supply full owner matrix v1.0.0 (record truncated at L264) | OWNER_MATRIX_MAPPING §4 |
| OD-Q3 | 10R semantics (absolute price r; base-timeframe fallback) | OWNER_MATRIX_MAPPING §4 |
| OD-Q4 | Admit a real TSE/IFB data source (entitlement, Two-Key) — until then Iran-market features run on fixtures only | upstream capability matrix §2 (R-3/R-7) |
| OD-Q5 | Authorization model for the chart API (local single-user desktop vs multi-user server) — determines auth design for DEF-A2-006 | this report |
| OD-Q6 | Add a LICENSE file (MIT per README) | DEF-A2-010 |
| Gates | All six gates stay closed; G2 before real-data AI-2 | directive A3 |

## 12. Implementation sequence

See `docs/execution/MASTER_TASK_REGISTER.md` and `docs/execution/DEPENDENCY_GRAPH.md` (stages 0–11, task IDs, owners, acceptance tests).
