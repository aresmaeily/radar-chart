# Reconciliation — `exec/master-directive-2026-12-11` vs GitHub `main` (2026-12-17)

Author: Agent 2 (docs/reconciliation), wave 4. Documentation only; no code changed.
Execution order followed: `docs/execution/EXECUTION_ORDER_2026-12-17.md` item (1) "publish & reconcile".
All times Asia/Tehran unless marked.

## 1. Exact SHAs (`git rev-parse`)

| Ref | Full SHA | Notes |
| --- | --- | --- |
| `exec/master-directive-2026-12-11` (tip) | `717abe684185a107eae2ef4289b0a4f203d47e80` | "docs: record owner execution order 2026-12-17" |
| tip parent (single parent, not a merge) | `5c233275c9695d5ecdb74f424a09ec29006b4756` | "docs: final report + dashboard reflect DEF-W3-003..010 fixes" |
| `origin/main` | `f4728c67943b9cfea92d98c2371ff413d85d9151` | PR #1/#2 merged 2026-12-10; Phase 3 code `6eac61c96d44da0fe982e52e675db0eafd3c7ebc` |
| `git merge-base origin/main exec` | `f4728c67943b9cfea92d98c2371ff413d85d9151` | = `main`: the exec branch descends from `main` |
| Commits `main..exec` / `exec..main` | **118 / 0** | exec is a pure fast-forward candidate (22 of the 118 are merge commits of agent branches) |
| Wave-3 checkpoint the owner looked for | `1c4d0b5bee4745c12e87d04235f1f5e372d21718` | ancestor of `717abe6` (`git merge-base --is-ancestor` true); acceptance docs commit `1b65d7c9435bdeaaad1276df6a0541daacee6180` |
| Directive baseline | `2ca488f` | first commit after `main` on exec |

Why the owner could not find `1c4d0b5` before 2026-12-17: the exec branch existed only in the local integration repository; push access for `aresmaeily2` was pull-only (owner item H-05).

## 2. Publication state (updated 2026-12-17 00:17)

| Item | State | Evidence |
| --- | --- | --- |
| Branch on GitHub | **Published**: `refs/heads/exec/master-directive-2026-12-11` = `717abe684185a107eae2ef4289b0a4f203d47e80` | `git ls-remote origin` (2026-12-17) |
| Push access | `aresmaeily2` granted write 2026-12-17 → **H-05 resolved for push** | owner notice relayed by orchestrator |
| Pull request | **Draft PR #3** <https://github.com/aresmaeily/radar-chart/pull/3>, head `717abe6` → base `main` `f4728c6`; `state=open, draft=true, merged=false` | `api.github.com/repos/aresmaeily/radar-chart/pulls/3` |
| `main` | unchanged at `f4728c6`; nothing merged; no history rewrite | `git ls-remote origin` |
| CI on `717abe6` | push run **`49900976172`** — success, 5/5 jobs; pull_request run **`49901006442`** — success, 5/5 jobs | `docs/execution/evidence/ci-pr3-runs-2026-12-17.txt` |

CI job IDs on `717abe6`:

| Job | push run 49900976172 | pull_request run 49901006442 |
| --- | --- | --- |
| backend-tests (verify_import + upstream pytest + product pytest + governance) | 153787558314 ✓ | 153787672646 ✓ |
| chart-core-tests | 153787558556 ✓ | 153787672842 ✓ |
| web-build-and-test (build + node unit tests) | 153787557901 ✓ | 153787671975 ✓ |
| governance-gates | 153787558771 ✓ | 153787672435 ✓ |
| e2e-acceptance (independent QA: root `e2e/` Playwright + API) | 153787558776 ✓ | 153787672621 ✓ |

What CI on `717abe6` does **not** cover: the `apps/web/e2e/*.spec.mjs` Playwright suite (not a CI job), Windows/Android builds, device tests, performance thresholds. Those remain local evidence even though the SHA is now published.

## 3. Clean tree

`git status --porcelain` in the agent-2 worktree after `git merge exec/master-directive-2026-12-11` (fast-forward to `717abe6`): **empty** (clean). The only untracked paths afterwards are the evidence files this reconciliation produced (`docs/execution/evidence/`, `docs/benchmark/evidence/inventory-2026-12-17/`), now committed. `.venv` is not tracked on exec (`git ls-tree 717abe6 .venv` → empty; it was untracked by `b5addd0`). `upstream/shekar-saham/` is untouched: 0 of the 420 changed paths are under `upstream/`, and `scripts/verify_import.py` → `entries=258 … ok=True`.

## 4. What changed relative to `main` (`git diff --name-status origin/main...exec`)

420 files: **382 added (A), 38 modified (M)**, 0 deleted; `+65 922 / −1 100` lines. Full list: [`evidence/changed-files-vs-main.txt`](evidence/changed-files-vs-main.txt).

| Area | A | M | Why |
| --- | --- | --- | --- |
| `(root)` | 12 | 5 | `VERSION` single product version (DEF-W3-009), `CHANGELOG.md`, `README.fa.md`, `requirements.txt`, per-agent `REPORT_agent*.md`; `Makefile` (e2e/release targets), `conftest.py`, `requirements-dev.txt`, `.gitignore`, `README.md` |
| `.github/workflows` | 0 | 1 | `ci.yml` gains the `e2e-acceptance` job (root Playwright harness) |
| `packages/chart-core` | 18 | 12 | indicator spec registry (65 specs), calendars/Jalali/sessions, market/instrument master, constructions declared + reference parity, 17 drawing tools + history/import/export, 9 layouts + schema v3, 9 replay speeds, custom timeframe bounds |
| `apps/web` | 51 | 12 | DEF-A6-001 fix (real Chromium rendering), Playwright `e2e/` specs (chart types, drawings, layouts, replay, a11y, Persian, PWA, wave-2 AI/quant panels), API client and wave-2 panels, Jalali, synthetic feed |
| `apps/desktop` | 32 | 0 | Electron 45 shell + sidecar + tests (Windows target; installer/target machine owner-gated) |
| `apps/android` | 71 | 0 | Capacitor 8 project + config tests (APK/AAB blocked: no JDK/SDK) |
| `services/chart_api` | 19 | 4 | `/v1` API (bars, indicators, quant, signals, AI routes), auth/principals, limits, version, lifecycle persistence |
| `services/quant` | 13 | 0 | backtest/WFO/screener/alerts product engine with authz |
| `services/ai_brain` | 26 | 0 | evidence-grounded AI analysis, strategy designer, memory, orchestrator, AI-4..7 seams (all gated) |
| `tests/{product,quant,ai,security,reference}` | 41 | 1 | API contract, quant parity/no-lookahead, AI properties, SEC-xxx security tests, independent Python reference implementations |
| `e2e/`, `e2e/specs` | 13 | 0 | independent QA harness (browser + API, auth model) |
| `scripts`, `scripts/perf`, `scripts/release` | 6 | 0 | perf benches (render/app/API), release artifacts, version single-source check |
| `docs/**` | 80 | 3 | execution directive/register/order, acceptance dashboard, QA reports + evidence, security threat model, AI/quant/data/release docs, benchmark mapping/perf; `STATUS.md`, `HANDOFF.md`, `COMPETITIVE.md` modified |

## 5. New, not duplicate

The work is **new relative to `main`**: merge-base = `main` tip, `main..exec` = 118 commits, `exec..main` = 0, and none of the 382 added paths exists on `main` (`--name-status` reports them as `A`). The 38 `M` paths are edits of Phase 1–3 files that `main` already carries; no file is re-imported or copied under a second name. Nothing on exec repeats PR #1/#2 content.

## 6. Re-run on `717abe6` (this worktree, 2026-12-17, local)

| Command | Result | Evidence file |
| --- | --- | --- |
| `.venv/bin/python scripts/verify_import.py` | `entries=258 … ok=True` | `docs/benchmark/evidence/inventory-2026-12-17/suite-verify-import.txt` |
| `pytest upstream/shekar-saham/backend/tests` | 848 passed, 2 skipped | `…/suite-pytest-upstream.txt` |
| `pytest tests/<dir>` per directory | ai 171, governance 12, migration 9, product 140, quant 38, security 112, reference 668 → **1150 passed** | `…/suite-pytest-tests.txt`, `…/pytest-reference.txt` |
| Python total | **1998 passed, 2 skipped** (848 + 1150) | — |
| `(cd packages/chart-core && npm test)` | 181/181 | `…/suite-chart-core.txt` |
| `(cd apps/web && npm run build && npm test)` | build ok; 167/167 | `…/web-unit.txt` |
| `scripts/check_governance.py .` | `gates closed: scanned 273 source files, no gate opened` | `…/suite-governance.txt` |
| root `e2e/` (`npx playwright test`) | 36/36 passed | `…/root-e2e.txt` |
| `apps/web` Playwright, feature specs only (`E2E_PORT=4743`) | 34 passed, **1 failed** (see §7) | `…/e2e-*.txt` |

Test counts are not feature counts; feature counts are in `docs/benchmark/FEATURE_INVENTORY.md`.

## 7. Finding raised by this reconciliation

**DEF-W4-001 (open, unfixed — docs-only agent):** `apps/web/e2e/replay.spec.mjs:61` "pick the start bar … Shift+arrows …" fails 3 of 3 runs on `717abe6`: after `body.click({x:5,y:5})` + `Shift+ArrowRight` ×2 the replay cursor is `-1` (expected `index+2`, e.g. 1408). The other three replay specs (nine speeds, multi-chart replay, typed refusal) pass. Wave-3 report `acdb13d` recorded web E2E 97 passed / 1 skipped, so this is either a regression from the wave-3 fix pass or an environment-sensitive test; owner of `apps/web` must triage. Evidence: `docs/benchmark/evidence/inventory-2026-12-17/e2e-drawings-replay.txt`, `e2e-replay-rerun.txt`.

## 8. Open owner items after this reconciliation

- H-05: **resolved for push** (2026-12-17). Merging PR #3 into `main` remains an owner decision.
- H-01/H-02 (status vocabulary / matrix wording), H-03 (perf thresholds), H-04 (Windows/Android hosts and signing), OD-Q2 (truncated owner matrix), OD-Q6 (root LICENSE) unchanged.
