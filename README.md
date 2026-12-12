# RADAR CHART

Independent charting product for Web, Windows and Android. It renders charts, computes indicators, runs RSL strategies, backtests them and replays history without needing the RADAR BOURSE website.

## What is in this repository

| Path | What it is |
| --- | --- |
| `upstream/shekar-saham/` | Verbatim, provenance-preserving import of chart-related source from `aresmaeily/shekar-saham` at `7a41563`. 258 files, checksummed. |
| `upstream/IMPORT_MANIFEST.json` | Per-file provenance: source commit, paths, Git blob ids, SHA-256, size, type, dependency reason. |
| `packages/chart-core/` | Platform-neutral chart core (constructions, timeframes, indicators, drawings, workspace, replay, MTF, trust, indicator packages). Zero runtime dependencies. |
| `apps/web/` | Standalone web application over chart-core and vendored Lightweight Charts 4.2.0 (in-page fixtures; not yet wired to the API). |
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

# Migrated chart suites (848 passed, 2 skipped) + product suites (117)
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

## Status (reconciled 2026-12-12 against GitHub and re-run tests)

| Item | Current truth | Evidence |
| --- | --- | --- |
| `main` | `f4728c6` — Phases 1–3 (migration, chart core + primary UX, replay/MTF/lifecycle/envelopes) | GitHub API `branches` |
| PR #1 (fork, draft) and PR #2 | **Both merged 2026-12-10 11:51 Tehran** by `aresmaeily` (fast-forward of `main` to `f4728c6`) | GitHub API `pulls?state=all` |
| CI on `main` | run `48503788309` — 4/4 jobs success | GitHub Actions |
| Current phase | Execution of the owner's Master Execution Directive (2026-12-11), stage 0–2 work on local agent branches (not pushed; push access is an owner item) | `docs/execution/` |
| Tests (re-run on `2ca488f`) | Python 965 passed + 2 skipped (848 migrated + 117 product); chart-core 131/131; web 86/86; governance scanner clean | `docs/architecture/REPOSITORY_FORENSICS.md` §6 |
| Known P0 | The web app does not render in a real browser (chart-view uses a v5 API on the vendored Lightweight Charts v4.2.0). Unit tests pass only through a stub. | DEF-A6-001 |
| Dimension status | Reported against the owner's 24 dimensions in [`docs/benchmark/OWNER_MATRIX_MAPPING.md`](docs/benchmark/OWNER_MATRIX_MAPPING.md); repository IDs D01–D24 in [`STATUS.md`](docs/benchmark/STATUS.md) are internal and do not match the owner numbering. Gaps: [`GAP_ANALYSIS.md`](docs/benchmark/GAP_ANALYSIS.md). | |

Persian README: [`README.fa.md`](README.fa.md).

## Licensing

MIT for the repository source. Apache-2.0 for the vendored TradingView Lightweight Charts 4.2.0. See [`NOTICE`](NOTICE). Note: there is no `LICENSE` file at the root yet (GitHub reports no licence); adding one is owner item OD-Q6 / DEF-A2-010.

## History (preserved; superseded text)

Status section as written at the Phase 1 checkpoint (stale since Phase 2/3 landed on `main`):

> ## Status
>
> Phase 1 (source migration and build foundation) is complete. Phase 2 (independent chart core) is next. Current dimension status is in [`docs/benchmark/STATUS.md`](docs/benchmark/STATUS.md) and the live checkpoint is [`docs/benchmark/HANDOFF.md`](docs/benchmark/HANDOFF.md).

Quick-start comment previously read "Migrated chart suites (848) + product suites (27)"; the product suite has 117 tests at `f4728c6`.
