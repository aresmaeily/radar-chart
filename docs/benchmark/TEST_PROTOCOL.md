# Test Protocol

## 1. Why this document exists

A number without its environment is not evidence. This protocol fixes what must be recorded before any result is written into `RESULTS.md`, and what a status in `STATUS.md` is allowed to claim.

## 2. Environment record (mandatory for every measurement)

Every result block must state, at minimum:

| Field | How to obtain it |
| --- | --- |
| Timestamp (UTC) | recorded by the harness |
| OS and kernel | `platform.system()`, `platform.release()`, `platform.version()` |
| CPU model and core count | `/proc/cpuinfo` on Linux; the equivalent on Windows/Android |
| RAM | `/proc/meminfo` or platform API |
| GPU | stated explicitly, or "not used" |
| Runtime | Python/Node version, ASGI server, browser build |
| Fixture | which dataset or generator, and its seed or content hash |
| Method | exactly what the timer wraps |

`scripts/bench_chart_api.py` emits this block automatically and refuses to print a bare latency number.

## 3. Sample protocol

- Minimum 100 samples per reported figure.
- One discarded warm-up request before sampling.
- Report **p50 and p95**, plus min, max and mean. Never report a single run.
- Report the sample count next to the figure.
- If any sample fails, the run is a failure; do not silently drop outliers.

## 4. Performance targets are provisional

The build order proposes two figures:

- 40,000 bars rendered in under 2 seconds.
- One pan gesture across 1,000 bars in under 100 ms.

Neither is an owner-approved acceptance threshold. Until the owner approves them:

- they must be labelled `PROVISIONAL`;
- the measured result must not be phrased as pass/fail against them;
- the test must still record the real number, so the owner can decide from evidence.

A performance test that only asserts "under target" is prohibited. The test asserts the measurement completed and the artefact was written; the threshold judgement is a separate, explicit decision.

## 5. What counts as a passing feature test

A test supports an `IMPLEMENTED_TESTED` status only if all of the following hold:

1. It fails when the feature is removed or broken. (Verify by mutation at least once during development.)
2. It exercises the behaviour through the product's real interface — a function call in the chart core, an HTTP request against the service, or a browser interaction — not by asserting that a string appears in a source file.
3. It is deterministic: fixed fixtures, fixed seeds, no wall-clock dependence, no network.
4. It runs on a pushed commit whose SHA is recorded in `STATUS.md` — in CI for the suites CI runs (steps 1–4 and 6 of §9); `apps/web` browser specs (step 5) are not a CI job and are cited as local evidence on that published SHA.

Static-source assertions may exist as guards, but they never raise a status above `PARTIAL`.

## 6. Determinism rules

- Series fixtures come from the seeded generator or a checked-in JSON file with a recorded SHA-256.
- Replay and backtest tests assert identical output across two runs in the same process *and* across two processes.
- Any test that reads the clock must inject the instant explicitly.
- Timezone-sensitive assertions use the market calendar, never the host timezone.

## 7. Governance assertions in tests

The following must be asserted on every run, not merely documented:

- `AI2_ENABLED=0`, `SCHEDULER_ENABLED=0`, `LIVE_MARKET_DATA_ENABLED=0`, `BROKER_ORDERS_ENABLED=0`, `EXTERNAL_NOTIFICATIONS_ENABLED=0`, `LLM_PROVIDER_ENABLED=0`.
- No website-only module is importable from the chart service's request path.
- `verified=False` never resolves to a verified trust label.
- No test may weaken, skip or delete an imported upstream assertion except the two documented website-only endpoints, and that skip must carry its reason in the report.

## 8. Import integrity

`python scripts/verify_import.py --source <checkout>` must pass before any test run in CI. It re-hashes 258 files on disk and, when given the source checkout, re-hashes the originals at the pinned commit. A failing checksum fails the build.

## 9. How to reproduce a reported result (current suites, updated 2026-12-17 at `717abe6`)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt

# 1. Import integrity (CI: backend-tests)
.venv/bin/python scripts/verify_import.py            # add --source /path/to/shekar-saham to re-hash originals

# 2. Python suites (CI: backend-tests). Expected at 717abe6: 848 passed + 2 skipped; 1150 passed
.venv/bin/python -m pytest upstream/shekar-saham/backend/tests
.venv/bin/python -m pytest tests                     # = tests/{ai,governance,migration,product,quant,reference,security}

# 3. JS unit suites (CI: chart-core-tests, web-build-and-test). Expected: 181; build ok + 167
(cd packages/chart-core && npm test)                 # node --test test/*.test.js
(cd apps/web && npm ci && npm run build && npm test)

# 4. Governance (CI: governance-gates)
.venv/bin/python scripts/check_governance.py .       # "gates closed: scanned N source files, no gate opened"

# 5. apps/web browser E2E (NOT in CI; local evidence). Playwright 1.66.0 / Chromium 1259
cd apps/web && E2E_PORT=4743 npx playwright test                       # whole suite
cd apps/web && E2E_PORT=4743 npx playwright test e2e/replay.spec.mjs    # one spec
cd apps/web && E2E_PORT=4743 npx playwright test e2e/shell.spec.mjs -g "indicators dialog"   # one test

# 6. Root independent QA harness, browser + API (CI: e2e-acceptance). Expected: 36/36
make e2e-setup   # once: npm ci + playwright install chromium in e2e/
make e2e         # = cd e2e && npx playwright test (E2E_WEB_PORT / E2E_API_PORT override ports)

# 7. Performance (PROVISIONAL; never pass/fail)
.venv/bin/python scripts/bench_chart_api.py --samples 100 --out docs/benchmark/latency.json
node scripts/perf/render-bench.mjs                   # see docs/benchmark/PERFORMANCE_RESULTS.md
```

Notes:
- `E2E_PORT` selects the `apps/web` static server port (default 4733) so parallel worktrees do not collide; `PLAYWRIGHT_BROWSERS_PATH` defaults to `~/.cache/ms-playwright`.
- In a sandbox with a 120 s command limit, run `pytest tests/<dir>` per directory; the sum must equal the single-call count.
- Record the SHA and whether it is published with every result (§10). A result on an unpublished SHA is "local evidence, unpublished"; a browser result from step 5 on a published SHA is "local evidence on published SHA" (it is not a CI result).
- Feature counts come from `FEATURE_INVENTORY.md`, never from test totals.

## 10. Evidence retention

Every run that a status depends on must leave an artefact: the JSON result for benchmarks, the pytest summary for suites, and the commit SHA for both. Artefacts are attached to the phase report and referenced from `HANDOFF.md`.
