# RADAR CHART — Independent Acceptance Report (Agent 6)

Commit under test: **2ca488f** (exec/master-directive-2026-12-11), worktree agent6/qa-baseline, 2026-12-12. Agent 3's DEF-A6-001 fix is in a different worktree and is **not** part of this verdict.
Dimension names follow the owner's Benchmark Matrix v1.0.0 (D01–D24, files/uploads/2026-11-17_رادار-بورس-3-9a0cddaddc8e.md ~line 18870), not the internal docs/benchmark/STATUS.md numbering.

**QA sign-off: no dimension is QA-accepted at 2ca488f.** The web chart renders nothing in a real browser (DEF-A6-001), so every chart-interaction dimension is Blocked at the user level. No global completion % is given.

Legend — Verified = independent QA check passes on a running product; Partial = some independent checks pass, others fail/missing; Failed = independent check fails; Not verified = no independent check yet; Blocked = cannot be verified for an external reason.

## Run summary
- `make e2e`: **8 passed / 12 failed** (acceptance + api projects); security specs: API 3 pass / 5 fail, web 6/6 pass. Evidence: docs/qa/evidence/e2e-baseline-2ca488f.txt, e2e/results/results.json (local).
- Charter suites in this worktree: verify_import ok=True (258); chart-core 131/131; apps/web build ok + 86/86; governance scanner "gates closed"; pytest — see REPORT_agent6.md for the exact tail.

## Defects found by QA (functional)
| ID | Sev | Defect | Evidence |
|---|---|---|---|
| DEF-A6-001 | P0 | `chart.addSeries` (v5 API) against vendored v4.2.0 → status "خطا: this.chart.addSeries is not a function"; no chart renders | E2E-01..09 ✘ |
| DEF-A6-005 | P1 | renko and range chart types throw `Value is null` inside the library (masked by 001) | diag run (E2E_DIAG_SHIM=1) E2E-03 |
| DEF-A6-006 | P1 (data integrity) | FixtureAdapter ignores timeframe: `syntheticSeries` uses fixed `stepMs=86400000`; 1h and 1D return identical 1500 daily bars, labelled as the selected timeframe | diag E2E-04; adapter.js:50 |
| DEF-A6-007 | P1 | Switching to layout 2v/2h/4 creates new chart slots with 0 bars (no load for new charts) | diag E2E-07 (`chart-2 n=0`) |
| DEF-A6-008 | P2 (data integrity) | Fixture bars dated 2024-01-01 → 2028-02-08 (future relative to now) | radarApp state dump |
| DEF-A6-009 | P1 | Trend line is persisted but never drawn (only horizontal lines reach the canvas, via createPriceLine) | diag E2E-06 "trend line must be visible" |
| DEF-A6-010 | P2 (data integrity) | `syntheticSeries` ignores `symbol` — every symbol shows the same series | adapter.js:50–70 (code-read) |
| DEF-A6-011 | P2 | Workspace reload with saved state throws `Value is null` (masked by 001) | diag E2E-09 |

## Security findings (see docs/security/THREAT_MODEL.md)
SEC-001 Critical (anonymous lifecycle → APPROVED/PAPER_ELIGIBLE), SEC-002 High (forged evidence ids accepted), SEC-003 High (client-asserted verified/HISTORICAL envelope), SEC-004 High (alert-ops fail-open), SEC-005 Medium (no body size limit), SEC-006 Medium (orjson advisories), SEC-009 Medium (default run dirties upstream tree).

## The 24 owner dimensions

| # | Owner dimension | QA status | Independent evidence | Gaps / blockers |
|---|---|---|---|---|
| D01 | Chart Types | **Failed** | E2E-02/03 ✘ (no pixels; DEF-A6-001). Diag: 11/13 types draw, renko/range throw (DEF-A6-005) | 001, 005 |
| D02 | Timeframes | **Failed** | E2E-04 ✘; 26 TF labels present in UI; data ignores TF (DEF-A6-006) | 001, 006; 10R/100R/1000R only labels |
| D03 | Multi-Chart Layouts | **Failed** | E2E-07 ✘ ×4; diag: extra slots empty (DEF-A6-007); max 4 charts vs Faraz 8/16, TradingView 2–16 | 001, 007 |
| D04 | Drawing Tools | **Failed** | E2E-06 ✘; diag: trend line saved, not drawn (DEF-A6-009); text via window.prompt | 001, 009; no undo/redo, channels, fib ext, import/export |
| D05 | Indicators | **Failed** (UI) | E2E-05 ✘. API `/api/v10/indicators` 200 (catalog, 7.4 KB). 10 in core vs 14 upstream | 001 |
| D06 | Custom Indicators / Scripting | **Partial** | SECW-02 (package markup inert) ✓; RSL validator budgets observed (source ≤4096, depth 80, 512 nodes), `__import__` rejected | no package signing/provenance (SEC-013); UI render blocked |
| D07 | Bar Replay | **Failed** (UI) | E2E-08 ✘ at baseline; diag run ✓ (cursor, step±, play) once rendering works | 001; 4 speeds vs owner 9 |
| D08 | Alerts and Monitoring | **Partial / Security-failed** | `/api/alerts/ops/status` reports SYNTHETIC_OR_PAPER + in-product inbox; ops routes fail open (SEC-004 ✘) | SEC-004; no UI alerts |
| D09 | Watchlists and Screener | **Not verified** | `/api/v10/analytics/screener` returns 50 rows (smoke only, values not reconciled) | no UI watchlist; data provenance unchecked |
| D10 | Multi-Timeframe Analysis | **Not verified** | UI panel exists; not reachable while chart load fails | 001 |
| D11 | Strategy Scripting Language | **Partial** | RSL validate: typed errors, no 500 on hostile input (deep nesting, oversized, `__import__`) | evaluation CPU budget unverified |
| D12 | Backtesting | **Partial** | `/api/v10/strategylab/backtest` twice with same input → identical sha256 of result (`58e01dab…`), deterministic; SEC-003 lets clients self-label envelopes verified | SEC-002/003; numbers not reconciled with an external reference by QA |
| D13 | Walk-Forward and Out-of-Sample | **Not verified** | route exists (`/strategylab/walkforward` requires folds/space/budget) | QA reproduction pending |
| D14 | Robustness and Risk Analytics | **Not verified** | `/api/v07/risk/*` routes exist | — |
| D15 | AI Chart Analysis | **Verified (refusal path only)** | SEC-008 ✓: AI2 closed ⇒ `analysis:null, code AI2_DISABLED`, gates unchanged after injection prompt | Owner-gated (AI2); evidence-grounding untestable while gated |
| D16 | AI Strategy Designer | **Owner-gated / Not verified** | — | AI2 gate |
| D17 | AI Research Loop and Research Memory | **Owner-gated / Not verified** | lifecycle registry in-memory; SEC-001 shows lifecycle state is not protected | SEC-001 |
| D18 | Android | **Blocked** | E2E-11 ✓ (390 px web, no horizontal overflow) is a web proxy only, not Android acceptance | no SDK/device |
| D19 | Windows Desktop | **Blocked** | — | no Windows host; Electron IPC controls listed in threat model, unbuilt |
| D20 | Performance | **Partial (library-only)** | API p50 5.8 ms HTTP / 6.8 ms in-process; library-only render 40k p95 218 ms; pan/zoom at 2-vsync floor. docs/benchmark/PERFORMANCE_RESULTS.md | app-level Blocked (001); targets Provisional |
| D21 | Security | **Failed** | 5 confirmed API findings (1 Critical, 3 High); web XSS controls ✓ (SECW-01..06); CORS ✓; error hygiene ✓ | SEC-001..005, 009 |
| D22 | Persian and Iran-Market Support | **Partial** | E2E-10 ✓ (dir=rtl, lang=fa, RTL geometry); Persian symbol names in fixture | no Jalali, no دامنه نوسان (charter); typography not checked |
| D23 | Reliability and Data Integrity | **Failed** | ✓ SECW-05 corrupt workspace, API-04, SEC-007, E2E-12 (no console errors). ✘ DEF-A6-006/008/010 mislabelled/future/identical data; SEC-009 dirty tree; E2E-01 error state | see defects |
| D24 | Import, Export and Research Artifacts | **Partial** | SECW-01 CSV import name inert ✓; SECW-04 poisoned workspace inert ✓; E2E-09 workspace reload ✘ (001) | no export in app; no round-trip test yet |

## What would flip the verdict
1. Fix DEF-A6-001, then re-run `make e2e` on that commit: expected to unmask DEF-A6-005/006/007/009/011 (they are already failing in the shim diagnostic).
2. Close SEC-001..004 (authn + server-side evidence lookup + ignore client `verified` + fail-closed ops routes).
3. Owner decisions: AI2 gate (D15–D17), provisional performance targets (D20), Windows/Android hardware/toolchain (D18/D19), GitHub push for CI evidence.
