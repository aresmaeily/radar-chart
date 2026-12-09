# RADAR CHART

Independent charting product for Web, Windows and Android. It renders charts, computes indicators, runs RSL strategies, backtests them and replays history without needing the RADAR BOURSE website.

## What is in this repository

| Path | What it is |
| --- | --- |
| `upstream/shekar-saham/` | Verbatim, provenance-preserving import of chart-related source from `aresmaeily/shekar-saham` at `7a41563`. 258 files, checksummed. |
| `upstream/IMPORT_MANIFEST.json` | Per-file provenance: source commit, paths, Git blob ids, SHA-256, size, type, dependency reason. |
| `services/chart_api/` | The independent HTTP service. Mounts only chart-facing routers; refuses to start if a governance gate is open. |
| `scripts/` | Migration, integrity verification and latency harness — all runnable, all deterministic. |
| `tests/` | Product tests: import integrity, independence from the website, trust rules, chart data. |
| `docs/migration/` | Inventory, dependency map, Phase 1 report (Persian). |
| `docs/benchmark/` | Matrix v1.1 (D01–D24), measured results, test protocol, handoff. |

## Quick start

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt

# Proves the import is byte-identical to the pinned source commit
.venv/bin/python scripts/verify_import.py

# Migrated chart suites (848) + product suites (27)
.venv/bin/python -m pytest

# The service on its own, no website required
.venv/bin/python -m uvicorn services.chart_api.app:app --port 8100
curl -s localhost:8100/health
curl -s localhost:8100/governance
```

## Boundaries that are enforced in code, not promised in prose

- The chart service does not import `app.main`, the website router, authentication, the scheduler, AI-2 generation or the multi-agent runtime. A test asserts this in a clean interpreter.
- Six governance gates default to closed and the service refuses to start if one is opened: AI-2, scheduler, live market data, broker orders, external notifications, LLM provider.
- `verified=False` always resolves to `SYNTHETIC_OR_PAPER`. There is no code path that upgrades trust.
- The imported source is never edited; a test compares source and destination blob ids for all 258 files.

## Status

Phase 1 (source migration and build foundation) is complete. Phase 2 (independent chart core) is next. Current dimension status is in [`docs/benchmark/STATUS.md`](docs/benchmark/STATUS.md) and the live checkpoint is [`docs/benchmark/HANDOFF.md`](docs/benchmark/HANDOFF.md).

## Licensing

MIT for the repository source. Apache-2.0 for the vendored TradingView Lightweight Charts 4.2.0. See [`NOTICE`](NOTICE).
