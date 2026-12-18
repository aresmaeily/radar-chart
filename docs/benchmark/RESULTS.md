# Measured Results

Only measurements that were actually executed appear here. Nothing in this file is projected, estimated or copied from a vendor page. Each block records the command, the environment and the raw figures.

## R-01 — Import integrity (Phase 1)

Command: `python3 scripts/verify_import.py --source ../shekar-saham`

```
entries=258 text=249 binary=9 bytes=3797691 source_rehashed=258 ok=True
```

Every one of the 258 files was re-hashed on disk (SHA-256 plus Git blob id), and all 258 were re-hashed in the source checkout at the pinned commit. Zero missing, zero mismatched, zero provenance gaps. Source and destination blob ids are identical for all 258 entries, which is the machine-checkable meaning of "verbatim".

## R-02 — Migrated chart suites against the independent service

Command: `python -m pytest upstream/shekar-saham/backend/tests`

```
848 passed, 2 skipped, 2 warnings in 2.55s
```

Two tests are skipped, not deleted and not edited: `test_api_propagates_data_trust_and_no_false_live` and `test_fundamental_output_labels_synthetic` target `/api/analyze` and `/api/fundamental`, which live in the website router `app.api.routes` that this product deliberately does not ship. The chart-side equivalent is covered by `tests/product/test_trust_rules.py`. The skip is applied from the harness (`conftest.py`) with the reason visible in the report.

Runtime: Python 3.14.8, pytest 9.x, `testpaths` includes both suites.

## R-03 — Product suites

Command: `python -m pytest tests`

```
39 passed
```

Composition: 6 import-integrity tests, 6 independence tests, 5 trust-rule tests,
10 chart-data tests (5 of them parametrised over derived constructions) and 12
governance-gate scanner tests added after the first Phase 2 CI run.

## R-04 — Chart API latency (Phase 1 baseline)

Command: `python scripts/bench_chart_api.py --samples 100 --out docs/benchmark/latency.json`

| Field | Value |
| --- | --- |
| Endpoint | `GET /api/v10/chartpro/فولاد?timeframe=1D&limit=3000` |
| Bars returned | 1000 (the migrated endpoint caps its window at 1000) |
| Samples | 100 after one warm-up request |
| p50 | **5.72 ms** |
| p95 | **6.11 ms** |
| min / max | 5.54 ms / 10.11 ms |
| Mean | 5.84 ms |

Reference environment, as recorded by the harness:

| Field | Value |
| --- | --- |
| Timestamp (UTC) | 2026-12-09T09:22:10Z |
| OS | Linux 6.1.155 |
| CPU | Intel(R) Xeon(R) @ 2.90 GHz, 2 vCPU |
| RAM | 7.8 GiB |
| GPU | not used |
| Python | 3.14.8 |
| Runtime | in-process ASGI (`starlette.testclient`), no network hop |
| Fixture | deterministic seeded generator, `DATA_SOURCE=mock` |

### What this does not prove

- **It is not a 40,000-bar measurement.** The migrated chart-pro endpoint caps the series at 1000 bars, so the provisional 40,000-bar / 2 s target cannot be evaluated through this endpoint at all. Phase 2 must provide a bar-count-controllable path before that threshold can be measured.
- **It is not a pan measurement.** The 1,000-bar / 100 ms target is a browser rendering gesture. This harness measures server response time only. Browser-side measurement requires a headless browser run, which Phase 2 adds.
- **It is not network-representative.** The call is in-process; a real HTTP hop adds latency that this figure excludes.
- **Thresholds remain provisional.** The build order states these targets are not owner-approved acceptance criteria. They are recorded here as context, not as pass/fail.

## R-05 — Governance gates

Command: `python -m pytest tests/product/test_independence.py::test_governance_endpoint_reports_all_gates_closed tests/product/test_independence.py::test_unsafe_gate_refuses_startup`

Result: both pass. `GET /governance` reports all six gates `false`; setting `BROKER_ORDERS_ENABLED=1` raises `GovernanceViolation` before the app is built.

## R-06 — Independence from the website

Command: `python -m pytest tests/product/test_independence.py`

Result: 6 passed. The decisive test runs a clean interpreter, builds the chart app and asserts that none of `app.main`, `app.api.routes`, `app.api.auth`, `app.api.scheduler_api`, `app.api.ai2_generation_api`, `app.api.ai_ma_api`, `app.api.product_loops_api`, `app.services.internal_scheduler`, `app.services.multi_agent_runtime` is present in `sys.modules`.

## R-07 — Competitor comparison

Not published. TradingView capability claims remain `UNVERIFIED` until Phase 3 re-checks them against current public evidence with URLs and access dates. No superiority claim is made in this document.

## R-05 — Chart-core unit suite (Phase 2)

Command: `cd packages/chart-core && npm test` (Node 20.20.2, `node --test`)

```
132 tests, 132 passed, 0 failed
```

Composition: 12 timeframe, 17 constructions, 15 indicators, 5 no-lookahead,
6 trust, 16 drawings, 14 workspace, 14 replay, 7 MTF, 11 indicator-package,
8 adapter, 5 performance, 2 public-surface.

Two defects were found by these tests and fixed in source rather than in the
tests:

1. `directionalMovement` smoothed true range from bar 0 while smoothing DM from
   bar 1, so `+DI`/`−DI` and the ADX built from them disagreed with the
   textbook definition on the first computed bar. The reference comparison
   (`test/indicators.test.js`) caught it.
2. `volumeBars` and `tickBars` validated tick streams with the OHLC validator
   and therefore rejected every legitimate tick feed. A separate
   `validateTicks` now applies.

## R-06 — Web application suite (Phase 2)

Command: `cd apps/web && npm test`

```
47 tests, 47 passed, 0 failed
```

Composition: 17 state-machine, 21 wiring/integration (DOM stub + recording chart
factory), 4 independence, 4 build-integrity, 1 build-repeatability.

Honest limitation: there is no browser in this environment, so the browser
integration is exercised against a stub DOM and a recording chart factory. That
verifies state transitions, element updates, wiring and generated markup — it
does not verify pixels, canvas output or the library's own rendering. D05
remains `PARTIAL` for exactly this reason.

## R-07 — Chart-core performance (Phase 2, PROVISIONAL)

Command: `cd packages/chart-core && npm run test:perf`

120 samples per case, p50 and p95 reported, Node 20.20.2, Linux 6.1.155,
x86_64, 2 vCPU, 7.8 GiB RAM. Synthetic deterministic series.

| Case | p50 | p95 | max | Provisional budget (p95) |
| --- | --- | --- | --- | --- |
| Indicator sweep, 100,000 bars (10 indicators round-robin) | 18.11 ms | 73.45 ms | 123.32 ms | 2500 ms |
| Aggregate 60,000 one-minute bars to daily | 9.02 ms | 9.37 ms | 23.55 ms | 400 ms |
| Heikin-Ashi, 100,000 bars | 21.90 ms | 40.07 ms | 43.96 ms | 400 ms |
| Drawing hit-test, 500 drawings | 0.05 ms | 0.18 ms | 0.47 ms | 50 ms |
| Workspace save, 4 charts | 0.01 ms | 0.09 ms | 0.24 ms | 20 ms |

These budgets are guard rails against algorithmic regressions, not
owner-approved acceptance thresholds. The 40,000-bar / 2 s and 1,000-bar /
100 ms figures from the order are **not** asserted anywhere; they stay
`PROVISIONAL` under open item `H-03`.

## R-08 — Static build (Phase 2)

Command: `cd apps/web && npm run build`

```
built 18 files, 295.1 KiB into apps/web/dist
```

The build copies the app, the chart core and the pinned
`lightweight-charts` v4.2.0 bundle, rewrites the core import path, and fails if
any emitted module still references the repository layout, if any relative
import target is missing, or if a required element disappears from
`index.html`. A build-integrity test also asserts byte-for-byte repeatability
across two runs (excluding the manifest timestamp).

## R-09 — Governance gate, strengthened after a real CI failure

The first Phase 2 push failed exactly one job. The text scan matched
`AI2_ENABLED=1` inside an error *message* in `services/chart_api/governance.py`
— a false positive that could only have been silenced by weakening the scan or
excluding the file. Neither was done.

| Change | Effect |
| --- | --- |
| Gate message composed from the gate name | The literal `NAME=1` no longer appears in prose |
| Text scan extended from 2 gates to all 6 | `LIVE_MARKET_DATA`, `BROKER_ORDERS`, `EXTERNAL_NOTIFICATIONS`, `LLM_PROVIDER` are now covered |
| `scripts/check_governance.py` added | `ast` walk plus JS text scan for writes through `os.environ`, `setdefault`, `update`, mapping literals, bracket assignment and `process.env` |
| `tests/governance/test_gate_scanner.py` added | 12 tests that plant real violations and require detection, plus a clean-tree and a runtime-defaults assertion |
| CI job split | Text scan + AST scan + runtime defaults in `governance-gates`; the self-test runs in `backend-tests` where pytest exists |

The fixture text is composed at runtime, so no `--exclude-dir` and no skip was
needed and the scan remains strict over every file in the tree.

Command: `python scripts/check_governance.py .` → `gates closed: scanned 51 source files, no gate opened`.

## R-10 — Build from a clean checkout (Phase 2 gate)

Command, in a fresh clone of `c6a15cb` at `/tmp/fresh` with a new virtualenv:

```
git clone --branch feat/radar-chart-three-phase-build https://github.com/aresmaeily2/radar-chart.git
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
```

| Step | Result |
| --- | --- |
| `python scripts/verify_import.py` | `entries=258 text=249 binary=9 bytes=3797691 ok=True` (source re-hash skipped: no source checkout in the clone) |
| `python -m pytest upstream/shekar-saham/backend/tests` | `848 passed, 2 skipped` |
| `python -m pytest tests` | `39 passed` |
| `npm test` in `packages/chart-core` | 132 passed, 0 failed |
| `npm run build` in `apps/web` | `built 18 files, 295.1 KiB` |
| `npm test` in `apps/web` | 47 passed, 0 failed |

Nothing in this run used the developer's working tree, cached `node_modules` or
the venv that produced the commit.

## R-11 — CI on the Phase 2 commit

Run [48272563340](https://github.com/aresmaeily2/radar-chart/actions/runs/48272563340) at `c6a15cb`:
`backend-tests`, `chart-core-tests`, `web-build-and-test` and
`governance-gates` all green. The earlier run `48271954197` failed only on the
governance text scan described in R-09; `48270338451` (Phase 1) failed because
the chart packages did not exist yet.

## R-12 — Phase 3 suite counts at the checkpoint

Commands, all from a clean working tree:

| Suite | Command | Result |
| --- | --- | --- |
| Product (`tests/`) | `.venv/bin/python -m pytest tests --junitxml=…` | `117` tests, 0 failures, 0 errors, 0 skipped |
| Chart core | `npm test` in `packages/chart-core` | `132` tests, 0 failures |
| Web | `npm test` in `apps/web` | `87` tests, 0 failures |
| Migrated backend | `.venv/bin/python -m pytest upstream/shekar-saham/backend/tests` | `848 passed, 2 skipped` |
| Governance scanner | `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 63 source files, no gate opened` |

The product suite grew from 39 to 117 by adding six files: `test_lifecycle.py`
(21), `test_backtest_envelope.py` (20), `test_ai_analysis.py` (10),
`test_product_routes.py` (16), `test_walk_forward_reuse.py` (8) and
`test_runtime_data_isolation.py` (3). 39 + 78 = 117. Every one of those files failed at least once
while being written; the failures are what produced the fixes listed in
`HANDOFF.md`.

## R-13 — Web build size at the Phase 3 checkpoint

`npm run build` in `apps/web`: `built 19 files, 319.8 KiB`. The increase over the
Phase 2 figure (18 files, 295.1 KiB) is `panels.js` plus the new panel markup.

## R-14 — Latency remains provisional

No new latency run was performed for Phase 3, and none of the Phase 2 figures
were re-measured on this commit. The five families in R-08 keep their Phase 2
numbers, keep the `PROVISIONAL` label, and keep the owner item `H-03`.

## R-15 — Competitive evidence

Ten claims about TradingView were checked against public pages on 2026-12-09.
Eight carry a `VERIFIED` verdict with a URL; C-08 (per-plan backtesting values)
and C-09 (mobile/desktop apps) remain `UNVERIFIED` because the pricing table did
not expose the cell values in the page text that could be read. The full table,
including the places this product is behind, is `docs/benchmark/COMPETITIVE.md`.
No superiority claim is made in this document.

## R-16 — Build from a clean checkout (Phase 3 gate)

Command, in a fresh clone of `35f348e` at `/tmp/fresh3` with a new virtualenv and
fresh `npm ci` in both packages:

| Step | Result |
| --- | --- |
| `python scripts/verify_import.py` | `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True` (source re-hash skipped: no source checkout in the clone) |
| `python -m pytest tests` | 117 passed, 0 failed |
| `python -m pytest upstream/shekar-saham/backend/tests` | 850 collected, 848 passed, 2 skipped, 0 failed |
| `python scripts/check_governance.py .` | `gates closed: scanned 64 source files, no gate opened` |
| `npm test` in `packages/chart-core` | 132 passed, 0 failed |
| `npm test` in `apps/web` | 87 passed, 0 failed |
| `npm run build` in `apps/web` | `built 19 files, 319.8 KiB` |
| `git status --porcelain` after all of the above | empty |

The last row is the Phase 3 addition: a full run in the clone leaves the working
tree clean, so the provenance promise survives a test run. Before the
`RADAR_DATA_DIR` change the migrated backend wrote its cache and SQLite file into
the snapshot (see `HANDOFF.md`).

## R-17 — CI on the Phase 3 commit

Run [48274663689](https://github.com/aresmaeily2/radar-chart/actions/runs/48274663689)
at `35f348e`: `backend-tests`, `chart-core-tests`, `web-build-and-test` and
`governance-gates` all green. An earlier run for `6eac61c` (`48274652616`) was
cancelled by the newer push rather than failing.

## R-18 — CI on `main` `f4728c6` (recorded 2026-12-17 from the 2026-12-12 reconciliation)

Push run `48503788309` on `main` at `f4728c67943b9cfea92d98c2371ff413d85d9151`: 4/4 jobs success (also pull_request `48503786728`, push branch `48503032767`). This remains **the latest CI on `main`**; nothing has been merged into `main` since.

## R-19 — Full suites re-run at `717abe6` (local run, 2026-12-17, Agent 2)

SHA: `717abe684185a107eae2ef4289b0a4f203d47e80` (`exec/master-directive-2026-12-11`, published 2026-12-17). Environment: linux aarch64 sandbox, 2 CPU / 7 GB, Python 3.12 (`.venv`), Node 22.23.5, Playwright 1.66.0 / Chromium 1259 headless. Evidence: `docs/benchmark/evidence/inventory-2026-12-17/`.

| Command | Result |
| --- | --- |
| `.venv/bin/python scripts/verify_import.py` | `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True` |
| `.venv/bin/python -m pytest upstream/shekar-saham/backend/tests` | 848 passed, 2 skipped |
| `.venv/bin/python -m pytest tests/{ai,governance,migration,product,quant,security,reference}` (one call per directory, 120 s tool limit) | 171 + 12 + 9 + 140 + 38 + 112 + 668 = **1150 passed** |
| Python total | **1998 passed, 2 skipped** (matches wave-3 report `acdb13d`) |
| `cd packages/chart-core && npm test` | 181/181 |
| `cd apps/web && npm run build && npm test` | build ok; 167/167 |
| `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 273 source files, no gate opened` |
| root `e2e/`: `cd e2e && npx playwright test` | 36/36 passed (1.5 min) |
| `apps/web` Playwright, feature specs only (`E2E_PORT=4743`): chart-types, layouts, drawings-tools, replay, shell (timeframes + indicators) | 34 passed, **1 failed**: `replay.spec.mjs:61` (DEF-W4-001, 3/3 runs) |

The full `apps/web` Playwright suite (97 + 1 skipped per `acdb13d`) was **not** re-run end-to-end here; only the feature specs above. Test counts are not feature counts (see `FEATURE_INVENTORY.md`).

## R-20 — CI on `717abe6` (exec branch / draft PR #3)

Fetched from `api.github.com` on 2026-12-17 (`docs/execution/evidence/ci-pr3-runs-2026-12-17.txt`):

| Run | Event | Jobs (id → result) |
| --- | --- | --- |
| [`49900976172`](https://github.com/aresmaeily/radar-chart/actions/runs/49900976172) | push `exec/master-directive-2026-12-11` | backend-tests 153787558314 ✓ · chart-core-tests 153787558556 ✓ · web-build-and-test 153787557901 ✓ · governance-gates 153787558771 ✓ · e2e-acceptance 153787558776 ✓ |
| [`49901006442`](https://github.com/aresmaeily/radar-chart/actions/runs/49901006442) | pull_request (PR #3) | backend-tests 153787672646 ✓ · chart-core-tests 153787672842 ✓ · web-build-and-test 153787671975 ✓ · governance-gates 153787672435 ✓ · e2e-acceptance 153787672621 ✓ |

These are the **latest CI runs on any published SHA**. CI scope: verify_import, upstream + product pytest, chart-core and web unit tests, governance scan, and the root `e2e/` Playwright acceptance suite. Not in CI: `apps/web/e2e/*.spec.mjs`, desktop/Android builds, device tests, performance. CI is not device acceptance.
