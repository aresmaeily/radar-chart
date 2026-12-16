# HANDOFF — resume point

> Read this file before doing anything else. Never infer completion from an earlier report.

## Current state (reconciled 2026-12-17, Agent 2, wave 4)

| Field | Value |
| --- | --- |
| `aresmaeily/radar-chart@main` | `f4728c67943b9cfea92d98c2371ff413d85d9151` (unchanged since 2026-12-10) |
| PR #1 / PR #2 | **merged** 2026-12-10 11:51 Tehran by `aresmaeily` (fast-forward to `f4728c6`); Phase 3 code commit `6eac61c96d44da0fe982e52e675db0eafd3c7ebc` |
| CI on `main` | push `48503788309` ✓ (4/4); pull_request `48503786728` ✓; push branch `48503032767` ✓ |
| Work branch | `exec/master-directive-2026-12-11` @ **`717abe684185a107eae2ef4289b0a4f203d47e80`** — **published 2026-12-17** (`aresmaeily2` granted write; H-05 resolved for push) |
| Delivery route | **Draft PR #3** <https://github.com/aresmaeily/radar-chart/pull/3> (`exec/master-directive-2026-12-11` → `main`, head `717abe6`, base `f4728c6`, open, draft, not merged). Merge = owner decision. |
| Obsolete route | The fork route (`aresmaeily2/radar-chart` → draft PR, ZIP + patch) described in the history section below is **obsolete**: branches are now pushed directly to `aresmaeily/radar-chart`. |
| CI on `717abe6` | push `49900976172` ✓ (5/5: backend, chart-core, web build+unit, governance, e2e-acceptance); pull_request `49901006442` ✓ (5/5). Job IDs in `docs/execution/RECONCILIATION_2026-12-17.md` §2 |
| Relation to `main` | merge-base = `f4728c6`; 118 commits ahead, 0 behind; 420 files (382 A / 38 M); new work, not a duplicate |
| Checkpoint SHAs on the exec branch | `2ca488f` directive + DEF-001 · `1c4d0b5bee4745c12e87d04235f1f5e372d21718` wave-3 final QA merge (the SHA the owner looked for; local-only until 2026-12-17) · `1b65d7c9435bdeaaad1276df6a0541daacee6180` wave-3 acceptance docs · `6bbbcba` DEF-W3-003..010 fixes merge · `5c23327` · **`717abe6`** owner execution order 2026-12-17 |
| Re-measured at `717abe6` (2026-12-17) | `verify_import ok=True` (258); pytest **1998 passed, 2 skipped** (848 upstream + 1150 product/ai/quant/security/reference/…); chart-core **181/181**; web **167/167**; governance clean (273 files); root e2e **36/36**; apps/web feature e2e 34 pass / 1 fail (DEF-W4-001). Details `RESULTS.md` R-19 |
| Feature counts (code truth) | 13 UI chart types · 17 drawing tools · 9 layouts · 9 replay speeds · 26 timeframe presets · 65 indicator specs (64 implemented + 1 owner-gated; web dialog 10) — `FEATURE_INVENTORY.md` |
| Status matrix | `STATUS.md` (header = `717abe6`); no label changed in wave 4, see §3b |
| Known P0 | none. DEF-A6-001 fixed on the exec branch (real Chromium rendering). Open: DEF-W4-001 (replay keyboard-step spec fails 3/3) |
| Next actions | `docs/execution/EXECUTION_ORDER_2026-12-17.md` items (3) D05 → (14) |

### Corrections to the historical record below
- "Merged: Never. No PR merged" — **superseded**: both PRs were merged on 2026-12-10 (fast-forward). The statement was true when written (before the merge).
- "Delivered via … draft PR, unmerged" and "How to resume: `git fetch fork`" — superseded: the fork route is obsolete; fetch `origin` and check out `exec/master-directive-2026-12-11` (or PR #3).
- Test counts "132 passed" (chart-core), "87 passed" (web) and "combined 963 passed, 2 skipped" — re-measurement on the same product code gives 131, 86 and 965 + 2 skipped; the recorded figures were recording errors.
- "five speeds" (replay) — four at `f4728c6`/`2ca488f`; **nine** at `717abe6` (`packages/chart-core/src/replay.js:30`).
- The 2026-12-12 block said the exec branch was "local only, not pushed (push access = owner item H-05)" — true then; published 2026-12-17.
- H-01/H-02 "source matrix was not supplied" — the owner matrix v1.0.0 is in the project record; see `OWNER_MATRIX_MAPPING.md`.

### How to resume (current)

```bash
git fetch origin
git checkout exec/master-directive-2026-12-11     # = PR #3 head 717abe6
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python scripts/verify_import.py
.venv/bin/python -m pytest upstream/shekar-saham/backend/tests && .venv/bin/python -m pytest tests
(cd packages/chart-core && npm test)
(cd apps/web && npm ci && npm run build && npm test && E2E_PORT=4743 npx playwright test)
make e2e                                          # root independent QA harness
.venv/bin/python scripts/check_governance.py .
```

### State as reconciled 2026-12-12 (preserved)


| Field | Value |
| --- | --- |
| `aresmaeily/radar-chart@main` | `f4728c67943b9cfea92d98c2371ff413d85d9151` |
| PR #1 (`aresmaeily2:feat/radar-chart-three-phase-build`, draft) | **merged** 2026-12-10 11:51 Tehran, merged_by `aresmaeily`, merge commit `f4728c6` (fast-forward) |
| PR #2 (`aresmaeily:feat/radar-chart-three-phase-build`) | **merged** 2026-12-10 11:51 Tehran, merged_by `aresmaeily`, merge commit `f4728c6` |
| CI on `f4728c6` | push `main` `48503788309` ✓; pull_request `48503786728` ✓; push branch `48503032767` ✓ (4/4 jobs each) |
| Completed phase on `main` | Phase 3 (the "Phase 2 checkpoint" header in `STATUS.md` was a stale label; corrected there) |
| Work in progress | Master Execution Directive (2026-12-11): integration branch `exec/master-directive-2026-12-11` at `2ca488f` (directive + DEF-001 fix) and agent branches — **local only, not pushed** (push access = owner item H-05) |
| Re-measured tests on `2ca488f` | `verify_import ok=True` (258); pytest **965 passed, 2 skipped** (848 migrated + 117 product); chart-core **131/131**; web build 19 files 319.8 KiB, web **86/86**; governance scanner clean (64 files) |
| Known P0 | DEF-A6-001 — web app throws `this.chart.addSeries is not a function` in real Chromium (LWC v4.2.0 vendored, v5 API used) |
| Owner matrix | Exists in the project record; mapped in `docs/benchmark/OWNER_MATRIX_MAPPING.md` (answers H-01 in part and H-02); record is truncated after Dimension 15 (OD-Q2) |
| Next actions | `docs/execution/MASTER_TASK_REGISTER.md` (T-010 browser rendering fix, T-006 E2E harness, T-011 timeframe-aware fixtures, T-020 exact 10R semantics, T-012 API v1) |

#### Corrections as written 2026-12-12
- "Merged: Never. No PR merged" — **superseded**: both PRs were merged on 2026-12-10 (fast-forward). The statement was true when written (before the merge).
- "Delivered via … draft PR, unmerged" — superseded as above.
- Test counts "132 passed" (chart-core), "87 passed" (web) and "combined 963 passed, 2 skipped" — re-measurement on the same product code gives 131, 86 and 965 + 2 skipped (848 + 117 = 965); the recorded figures were recording errors.
- "five speeds" (replay) — the code offers four (`1x, 2x, 5x, 10x`, `apps/web/src/panels.js:31`).
- H-01/H-02 "source matrix was not supplied" — the owner matrix v1.0.0 is in the project record; see `OWNER_MATRIX_MAPPING.md`.

---

## History — handoff as written at the Phase 3 checkpoint (preserved verbatim)

### Current state

| Field | Value |
| --- | --- |
| Branch | `feat/radar-chart-three-phase-build` (fork `aresmaeily2/radar-chart`) |
| HEAD SHA | `6eac61c` — the Phase 3 feature commit; later docs-only commits may sit on top |
| Phase 1 commit | `c0a6ba4` — migration, audit, foundation |
| Phase 2 commit | `531055b` — chart core and primary UX |
| Gate hardening | `bfee9fe`, `c6a15cb` — governance scan strengthened, CI job split |
| Phase 2 docs checkpoint | `c034347` |
| Base | `aresmaeily/radar-chart@main` = `1f95d7adcc83b49c2ec31191f953f1c9ee2a8054` |
| Completed phase | **Phase 3 — advanced analysis, platforms, acceptance evidence** (platforms blocked, see below) |
| Delivered via | `aresmaeily2/radar-chart` (fork) → draft PR to `aresmaeily/radar-chart` |
| Merged | Never. No PR merged, no release, no deployment, no settings change. |

### Delivery route and its constraint

The connected GitHub account is `aresmaeily2`, which has **read-only** permission
on `aresmaeily/radar-chart` (`pull: true`, `push: false`). Delivery is therefore:

1. commits on `feat/radar-chart-three-phase-build` in the fork;
2. a **draft** pull request into `aresmaeily/radar-chart:main`, unmerged;
3. a ZIP plus a `git apply`-able patch against `1f95d7a` for manual application.

### Phase 3 gate — evidence

| Gate item | State | Evidence |
| --- | --- | --- |
| Replay with speed, seek, forward/backward, audit | DONE | `apps/web/src/panels.js`, `apps/web/test/panels.test.js` (29), `phase3-wiring.test.js` (11) |
| Backward stepping refused where the construction cannot be reconstructed | DONE | `NOT_BACKTRACKABLE` refusal tested in `panels.test.js` and `replay.test.js` |
| Multi-timeframe alignment / resampling / no-lookahead in the UI | DONE | MTF controller in `panels.js`; mismatch refused, not silently resampled |
| Indicator packages (D06a) vs strategy programs (D06b) kept separate | DONE | separate tracks in `panels.js`; `/api/v10/chart/programs` returns the program track with `execution: disabled`, and the package registry never executes code |
| Lifecycle DRAFT→…→PAPER-ELIGIBLE, no auto-promotion | DONE | `services/chart_api/lifecycle.py`, `test_lifecycle.py` (21), `test_product_routes.py` (16) |
| Human-only approval, self-approval refused, evidence per state | DONE | same files; `HUMAN_REQUIRED`, `SELF_APPROVAL_REFUSED`, `EVIDENCE_MISSING` |
| Backtest reproducibility envelope | DONE | `backtest_envelope.py`, `test_backtest_envelope.py` (20) |
| Walk-forward reuses the migrated engine, out-of-sample confirmed once | DONE | `test_walk_forward_reuse.py` (8) against `app.engines.walk_forward` |
| AI chart analysis with AI-2 disabled | DONE (refusal) | `ai_analysis.py`, `test_ai_analysis.py` (10): `AI2_DISABLED`, `AI2_NO_PROVIDER`, audit record, no network surface |
| Windows application | **BLOCKED** | no Windows host, installer toolchain or signing key; `H-04` |
| Android application | **BLOCKED** | no Android SDK, device or keystore; `H-04` |
| Security gates still closed and enforced | DONE | `scripts/check_governance.py` (AST + JS scan), six-gate CI grep, runtime defaults check; scanned 63 files clean |
| Performance p50/p95 over ≥100 samples | `PROVISIONAL` | R-08, 120 samples, five families; thresholds unapproved (`H-03`) |
| Competitive evidence with URL and access date | DONE | `COMPETITIVE.md`, ten claims, access date 2026-12-09, two still `UNVERIFIED` |
| Evidence-backed D01–D24 | DONE | `STATUS.md` |

### D01–D24 at this checkpoint

15 `IMPLEMENTED_TESTED` (D01, D02, D03, D04, D06a, D06b, D07, D08, D09, D11, D12, D14, D17, D18, D20) ·
3 `IMPLEMENTED_PARTIALLY_TESTED` (D13, D16, D19) ·
3 `PARTIAL` (D05, D15, D24) ·
1 `NOT_IMPLEMENTED` (D10) ·
2 `BLOCKED` (D22, D23).

`D22` and `D23` moved from `NOT_IMPLEMENTED` to `BLOCKED`: that is a correction of
honesty about a hard environmental limit, not progress. Full table with evidence
in `STATUS.md`; the movement rationale is in section 4 of the same file.

### Tests run and exact results

Run on the working tree at this checkpoint:

| Command | Result |
| --- | --- |
| `python3 scripts/verify_import.py --source ../shekar-saham` | `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=258 ok=True` |
| `.venv/bin/python -m pytest upstream/shekar-saham/backend/tests` | `848 passed, 2 skipped` |
| `.venv/bin/python -m pytest tests` | `117 passed` |
| combined | `963 passed, 2 skipped` |
| `npm test` in `packages/chart-core` | 132 passed, 0 failed |
| `npm test` in `apps/web` | 87 passed, 0 failed |
| `npm run build` in `apps/web` | `built 19 files, 319.8 KiB` |
| `.venv/bin/python scripts/check_governance.py .` | `gates closed: scanned 63 source files, no gate opened` |

Failing tests: none. Skips: 2, both website-only endpoints, reason visible in the
pytest summary.

### Defects found by tests in this phase, and fixed

| Defect | Where it showed up | Fix |
| --- | --- | --- |
| Replay could not step backward because the checkpoint was taken at the wrong cursor | `panels.test.js` | `createReplayController` marks a checkpoint at the current cursor before stepping |
| MTF silently accepted a higher timeframe that was not a multiple of the base | `panels.test.js` | explicit refusal with a typed reason instead of an approximate resample |
| Lifecycle snapshot dropped refusal records, hiding them from the audit trail | `test_product_routes.py` | `snapshot()` now emits a `refusals` list |
| The self-approval rule had been written as "approver ≠ actor" instead of "approver ≠ strategy author" | `test_lifecycle.py` | rule corrected, with a test for the exact case |
| Package install accepted a step list with no `source` step | `panels.test.js` | schema now requires a leading `{op:'source'}` step |
| A full test run wrote the backend's market cache and SQLite file into the verbatim snapshot, dirtying files the provenance manifest calls untouched | `git status` after the run | the harness points `RADAR_DATA_DIR` at a temp directory before importing `app`, and `tests/migration/test_runtime_data_isolation.py` keeps it there |

### Data and trust limitations

- Every series served today is deterministic seeded synthetic data
  (`trust_level: synthetic`, `data_trust.state: mock`). No live provider, no
  verified historical provider. The UI shows this rather than hiding it.
- No browser or GPU is available in this environment. The web app is exercised
  against a stub DOM and a recording chart factory. That proves state, wiring and
  generated markup; it proves nothing about pixels. D05 stays `PARTIAL` and must
  not be upgraded without a real browser run.
- `AI2_ENABLED=0`, `SCHEDULER_ENABLED=0`. No AI provider client exists in this
  repository. The analysis endpoint refuses; it does not pretend to work.
- No Windows or Android build was produced. A binary claim would be a lie, so the
  dimensions are `BLOCKED`.
- Performance figures are `PROVISIONAL`: p50/p95 over 120 samples, no owner
  approval of the thresholds.

### Open items requiring owner decisions

| ID | Item |
| --- | --- |
| `H-01` | The nine status labels were reconstructed from the order's own wording because the source matrix was not supplied. Confirm or correct them. |
| `H-02` | The D01–D24 wording was derived from the requirement clusters. Confirm against the original matrix. |
| `H-03` | Decide whether 40,000 bars / 2 s and 1,000 bars / 100 ms become mandatory acceptance thresholds. They stay `PROVISIONAL` until then. |
| `H-04` | Windows and Android need a build host and signing material. Decide signed installable artefacts versus unsigned local builds, and provide access. |
| `H-05` | Grant `aresmaeily2` write access to `aresmaeily/radar-chart` if direct branch pushes are preferred over the fork+PR route. |

### Next three concrete actions

1. Run the web app in a real Chromium instance (or on a machine that has one) and
   record pixel-level evidence for zoom, pan, crosshair and renderer parity; only
   then may D05 move.
2. Build the Windows and Android deliverables once `H-04` is answered; the
   Capacitor scaffold and the migrated `electron/` shell are the starting points,
   and neither is currently a working application.
3. Replace the `PROVISIONAL` performance thresholds with owner-approved ones and
   re-measure on the merge candidate, keeping p50/p95 over at least 100 samples.

### How to resume

```bash
git fetch fork
git checkout feat/radar-chart-three-phase-build
git log --oneline -10
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
python3 scripts/verify_import.py
.venv/bin/python -m pytest
(cd packages/chart-core && npm test)
(cd apps/web && npm test && npm run build)
.venv/bin/python scripts/check_governance.py .
```

Do not assume any status is higher than `STATUS.md` records.
