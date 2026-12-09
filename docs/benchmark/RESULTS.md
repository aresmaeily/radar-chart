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
27 passed
```

Composition: 6 import-integrity tests, 6 independence tests, 5 trust-rule tests, 10 chart-data tests (5 of them parametrised over derived constructions).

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
