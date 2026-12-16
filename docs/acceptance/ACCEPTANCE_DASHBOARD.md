# RADAR CHART — Acceptance Dashboard (directive Part K, items 1–21)

> **Reconciliation 2026-12-17 (Agent 2, wave 4).** (1) `exec/master-directive-2026-12-11` is **published** at `717abe684185a107eae2ef4289b0a4f203d47e80` (draft PR #3 <https://github.com/aresmaeily/radar-chart/pull/3>, not merged); `1c4d0b5` is its ancestor. CI on `717abe6`: push `49900976172`, pull_request `49901006442`, 5/5 jobs success each — so the rule below "CI verified: none" is **superseded** for what CI runs (pytest, chart-core/web unit tests, governance, root `e2e/`); `apps/web/e2e` browser specs remain local evidence. (2) The words in this dashboard are Part J evidence words; the **canonical statuses** are the nine in `docs/benchmark/STATUS.md` §1, mapped per §1a — see the table "Canonical status per Part K item" at the end. (3) DEF-W3-003…009 are fixed and tested (`6bbbcba`); DEF-W3-010 documented. New: DEF-W4-001 (replay keyboard-step spec fails 3/3 at `717abe6`). (4) Canonical benchmark files: `docs/benchmark/STATUS.md`, `HANDOFF.md`, `RESULTS.md` (R-19/R-20), `TEST_PROTOCOL.md`, `FEATURE_INVENTORY.md`, `COMPETITIVE.md`; reconciliation `docs/execution/RECONCILIATION_2026-12-17.md`.

| Field | Value |
| --- | --- |
| Date | 2026-12-16 (Asia/Tehran) |
| Author | Agent 2 (acceptance / docs) — documentation only, no code changed |
| Tree assessed | `exec/master-directive-2026-12-11` @ `1c4d0b5` (all waves merged, incl. wave-3 final QA), merged into `agent2/forensics` |
| Directive baseline | `2ca488f` (local); GitHub `main` = `f4728c6` (last pushed state, 2026-12-10) |
| Primary evidence | `docs/qa/FINAL_QA_REPORT.md`, `docs/qa/DEFECTS.md`, `docs/qa/evidence/*`, `REPORT_agent{2,3,3b,4,5,6,7,8}.md`, `docs/security/*`, `docs/ai/*`, `docs/release/*` |
| Evidence index | `docs/acceptance/ACCEPTANCE_EVIDENCE_INDEX.md` (T-100) |

## Rules this dashboard follows

- Status vocabulary only: **Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified**. A row may carry several (e.g. "Implemented, Tested, Browser-device verified"); they are never merged into one another.
- **Browser-device verified** here always means *headless Chromium 1259 (Playwright 1.66) on a linux-aarch64 sandbox*, desktop 1440×900 and phone emulation 390×844. No physical phone, no Windows machine, no GPU.
- **CI verified: none.** No push access exists, so no SHA produced under the directive has a CI run. The only CI runs that exist (48503788309, 48503786728, 48503032767) are on `f4728c6`, which predates the directive (`docs/architecture/REPOSITORY_FORENSICS.md`).
- No global completion percentage (no owner-approved weighting model exists).
- A defect-fix pass for **DEF-W3-003 … DEF-W3-009** is running in parallel to this document. Those defects are listed here as **open**; fixes are in progress and are not credited until they are merged and re-tested.
- Counts are quoted from the cited report at the SHA that report names; this document did not re-run the suites.

## Summary by status (Part K items)

| Status (highest reached) | Part K items |
| --- | --- |
| Browser-device verified (headless Chromium) | 1, 4, 11, 12, 13, 21 · and 5, 7, 8 for the parts named in their rows |
| Tested (automated, not browser) | 3 (semantics), 6, 14, 15, 16 (seams), 17 (seams), 18 (security/reliability) |
| Provisional | 2, 20, 18 (performance thresholds) |
| Owner-gated | 9 (installer/signing/target machine), 10 (device), parts of 12/14/16 (LLM, G2, external fetch) |
| Blocked | 10 (APK/AAB build: no JDK/SDK), 19 (no push → GitHub state unverifiable) |

## Part K items

| # | Definition-of-Done item | Status | Evidence (paths) | Gaps / open defects / owner gate |
| --- | --- | --- | --- | --- |
| 1 | RADAR CHART operates independently of the RADAR BOURSE website | Implemented, Tested, Browser-device verified | `tests/product/test_independence.py`; `apps/web/test/independence.test.js`; `e2e/specs/api.spec.js` API-01 (`/health` `website_required:false`); `e2e/specs/security-web.spec.js` SECW-06 (no third-party origin); `apps/web/e2e/wave2-ai.spec.mjs` "API down…" (boots on in-page feed); `docs/decisions/ADR-001-chart-product-independence.md`; `docs/qa/evidence/root-e2e-wave3.txt` | — |
| 2 | All 24 owner dimensions have explicit status and traceability | Provisional | `docs/benchmark/OWNER_MATRIX_MAPPING.md` (written on `2ca488f`, wave 1 — statuses there are stale); per-dimension status at `1c4d0b5` in `docs/FINAL_REPORT.fa.md` §6 and `docs/acceptance/FEATURE_CHECKLIST.md` | Owner matrix record is truncated at L264: OD-16…OD-24 owner rows missing → **Owner-gated** on OD-Q2 (re-supply matrix v1.0.0). Mapping file not re-audited against wave-3; QA did not sign off item 2 (`docs/qa/FINAL_QA_REPORT.md` §6). |
| 3 | Required chart constructions preserve their mathematical semantics | Implemented, Tested; rendering Browser-device verified | `tests/reference/test_constructions_reference.py` (98 parametrised incl. upstream parity); `packages/chart-core/test/constructions-declared.test.js`, `constructions.test.js`; `docs/data/CONSTRUCTIONS.md`; `apps/web/e2e/chart-types.spec.mjs`; root E2E-03 | 10R/100R/1000R: honestly refused without tick data (`TICK_DATA_REQUIRED`); final semantics **Owner-gated** (OD-Q3). |
| 4 | Chart validated through real browser rendering and interaction | Browser-device verified (headless Chromium, pixels/canvas) | `apps/web/e2e/render.spec.mjs` (non-blank up/down candle pixels), `library-api.spec.mjs`, all 15 apps/web spec files → `docs/qa/evidence/web-e2e-wave3.txt` (92 passed, 1 skipped); root suite → `docs/qa/evidence/root-e2e-wave3.txt` (36/36); screenshots `docs/qa/evidence/w3/*.png`, `docs/product/screenshots/*.png` | Physical device / real GPU: Unverified. |
| 5 | Core chart, drawing, workspace, replay and MTF workflows usable | Chart, drawings, workspace, replay: Implemented, Tested, Browser-device verified. MTF: Implemented, Tested (unit); browser workflow **Unverified** | `apps/web/e2e/drawings-tools.spec.mjs` (19), `drawings-edit.spec.mjs` (9), `layouts.spec.mjs` (7), `replay.spec.mjs` (4), `shell.spec.mjs` (7), `usability.spec.mjs` (8); root E2E-06..09; MTF: `packages/chart-core/test/mtf.test.js`, `no-lookahead.test.js`, AI confluence `tests/ai/test_deep_analysis.py` | No E2E spec exercises the MTF panel (`mtf-select/mtf-apply` in `apps/web/src/app.js`). Open: DEF-W3-003 (P2, custom TF), DEF-W3-007 (P3, 16-layout API mode), DEF-W3-008 (P3, drawings import O(n²)) — fixed 2026-12-16 (6bbbcba), see docs/qa/DEFECTS.md. Replay-state persistence across reload: not implemented. Detach / multi-monitor: Unverified. |
| 6 | Indicator and strategy systems are deterministic and safe | Implemented, Tested | `tests/reference/test_indicators_reference.py` (579, independent Python refs, 4 fixtures × ≥2 param sets, mutation check); `packages/chart-core/test/indicator-specs.test.js` (truncation no-look-ahead for every causal output); `packages/chart-core/test/indicator-package.test.js` (op whitelist/limits); `tests/ai/test_strategy_designer.py` (upstream RSL-1 compile, AST scan: no eval/exec); `docs/data/INDICATORS.md` | 65 specs = 64 implemented + `SUPPLY_DEMAND_HAGHIGHI` Owner-gated placeholder. Package/workspace signing: SEC-013 open (owner decision). |
| 7 | Backtest, WFO/OOS and risk calculations are reproducible | Implemented, Tested; UI Browser-device verified | `tests/quant/test_engine.py`, `test_upstream_parity.py` (identical to upstream engine to 1e-12), `test_no_lookahead.py`, `test_research.py` (look-ahead invariance, 8 cut points, peeking strategy caught), `test_backtest_hook.py`; `tests/product/test_api_v1_quant.py`; `apps/web/e2e/wave2-quant.spec.mjs` (metrics, equity-curve pixels, WF OOS folds, `SYNTHETIC_OR_PAPER`); `docs/quant/BACKTEST_METHODOLOGY.md` | TSE/IFB cost presets **Provisional** (cited broker sources, not owner-approved). Monte Carlo: Tested in API, not exposed in UI. |
| 8 | Watchlists, screener, alerts and import/export meet acceptance criteria | Implemented, Tested, Browser-device verified — **with open P2 defects** | `apps/web/e2e/wave2-ai.spec.mjs` (watchlists, alerts, screener), `wave2-quant.spec.mjs` (server screener refusal, server alert at replay cutoff); `tests/product/test_api_v1_signals.py`; drawings/workspace JSON round-trip in `drawings-edit.spec.mjs`, `layouts.spec.mjs`; CSV import inert name SECW-01 | Open: DEF-W3-004 (P2, alert armed with empty level), DEF-W3-005 (P2, watchlist accepts unknown symbols), DEF-W3-008 (P3) — fixed 2026-12-16 (6bbbcba), see docs/qa/DEFECTS.md. SEC-012 CSV size cap open. External alert delivery **Owner-gated** (EXTERNAL_NOTIFICATIONS_ENABLED=0). |
| 9 | Windows build and target-machine acceptance evidenced | Implemented; Tested on Linux arm64 (Electron 45.7.0 under Xvfb, 57/57); installer + target machine **Owner-gated** | `apps/desktop/test/*.test.js` (57 incl. real sidecar + real Electron smoke); `scripts/release/release-artifacts.mjs` (portable exe + unpacked zip cross-built, SHA256SUMS OK); `docs/release/WINDOWS_INSTALL_TEST_PLAN.md`; `REPORT_agent7.md` | NSIS installer needs Wine/Windows; code-signing certificate; install/upgrade/rollback run on a Windows machine — none done. Artifacts never executed on Windows. Open: DEF-W3-009 (P3, version strings disagree) — fix in progress. |
| 10 | Android build and device acceptance evidenced | Implemented (Capacitor 8.7.1 project, config Tested 11/11); APK/AAB **Blocked**; device **Owner-gated** | `apps/android/test/*.test.js`; `apps/android/capacitor.config.json`, `radar.android.json`; `docs/release/ANDROID_BUILD_AND_TEST_PLAN.md`; `REPORT_agent7.md` (`./gradlew --version` → `JAVA_HOME is not set`) | Needs x86_64/macOS host with JDK 21 + Android SDK 36, keystore, API allowlist, ≥1 physical device. Phone layout only verified in Chromium emulation. |
| 11 | Persian RTL and Iranian market behaviour tested | Implemented, Tested, Browser-device verified | `apps/web/e2e/persian.spec.mjs` (6: Jalali crosshair = chart-core `formatJalali`, Nowruz 1405 ticks, digit toggle pixels, session chip on IR_TSE/IR_IFB under fixed clock); root E2E-10; `packages/chart-core/test/calendar.test.js`; `tests/reference/test_jalali_reference.py` (Meeus); `tests/quant/test_engine.py` (دامنه نوسان queue locks); `docs/data/CALENDARS.md` | Holiday dataset 1404–1405 **Provisional**; TSE fees **Provisional**; real TSE/IFB data **Owner-gated** (OD-Q4). Adjusted (corporate-action) series not implemented. DEF-W3-003 includes an uncaught Jalali error at extreme custom TFs (fix in progress). |
| 12 | AI chart analysis evidence-grounded and honest about unavailable inputs | Implemented, Tested, Browser-device verified | `tests/ai/test_chart_analysis.py` (no-claim-without-evidence property, future-perturbation), `test_deep_analysis.py` (invented geometry refused), `test_explain.py` (every sentence = one item's statement); `apps/web/e2e/wave2-ai.spec.mjs` (evidence click highlights chart; replay cutoff respected; LLM refusal honest; API-down → refuses, no substitute); `docs/ai/AI_CAPABILITY_MATRIX.md` | LLM narration **Owner-gated** (LLM_PROVIDER_ENABLED=0, no provider). Predictive value of patterns/candles: Unverified (confidence capped ≤0.65, not calibrated). Queue heuristic **Provisional**. DEF-W3-006 (P3) — fix in progress. |
| 13 | AI strategy generation follows sandbox and approval gates | Implemented, Tested, Browser-device verified | `tests/ai/test_strategy_designer.py` (22); `tests/security/test_sec016_ai_routes_authz.py` (46, SoD over parent chain); `apps/web/e2e/wave2-ai.spec.mjs` (designer flow; approval refused without evidence); browser SoD probe `docs/qa/evidence/w3/strategy-lifecycle.png`, `secprobe-lifecycle.json` | Desktop build: `desktop-local` principal = author+operator only, so a single local user cannot review/approve → **Owner-gated** decision (`REPORT_agent7.md` decision 1). |
| 14 | Research Loop and memory preserve provenance and immutability | Implemented, Tested | `tests/ai/test_memory.py` (hash chain, append-only triggers, out-of-band tamper detection), `test_research_loop.py` (16: immutable run identity, prediction registered before outcome, lesson proposed not curated) | Real-data research **Owner-gated** (AI2_ENABLED=0, G2 not passed). Not exercised in a browser. |
| 15 | Multi-agent orchestration bounded, observable, recoverable | Implemented, Tested | `tests/ai/test_orchestrator.py` (33: budgets, timeouts, failure isolation, cancellation, kill switch, no self-spawning) | Not exercised in a browser; no load test. |
| 16 | External intelligence: provenance, injection defence, Two-Key Rule | Seam Implemented, Tested; capability **Owner-gated** / Provisional | `tests/ai/test_ai4_to_ai7_seams.py` (source registry, Two-Key Rule, injection-as-data); `docs/ai/AI4_TO_AI7_DESIGN.md` | No external fetching exists (by gate). |
| 17 | Product Intelligence proposes without autonomous production mutation | Seam Implemented, Tested; capability Provisional | `tests/ai/test_ai4_to_ai7_seams.py` (AI-7 proposal schema; autonomous change forbidden); `docs/ai/AI_GOVERNANCE_AND_GATES.md` | No product-intelligence runtime beyond the schema. |
| 18 | Security, reliability and performance have reproducible evidence | Security: Implemented, Tested, Browser-device verified. Reliability: Tested. Performance: measured, thresholds **Provisional** | `tests/security/*` (SEC-001..006, 009, 015, 016); `e2e/specs/security-api.spec.js`, `security-web.spec.js`, `csp-security-web.spec.js`; `docs/security/THREAT_MODEL.md`, `SECURITY_FIXES.md`, `docs/security/evidence/pip-audit-wave2.txt`; `docs/qa/evidence/w3/secprobe-candidates-429-413.txt`; reliability `tests/product/test_engine_bridge_recovery.py`, `test_lifecycle_persistence.py`; perf `scripts/perf/{api_http_bench.py,render-bench.mjs,app-bench.mjs}`, `docs/benchmark/PERFORMANCE_RESULTS.md`, `docs/benchmark/evidence/wave3-*.json` | Open security: SEC-012 (CSV cap), SEC-013 (signing, owner), SEC-014 (vendored lib audit, info), SEC-010 `/openapi.json` public by decision, DEF-W3-010 (info). Perf thresholds need owner approval (H-03); no Windows/Android hardware perf. |
| 19 | All documentation reflects the actual GitHub state | **Blocked** | `docs/architecture/REPOSITORY_FORENSICS.md` (GitHub `main` = `f4728c6`) | No push access: everything after `2ca488f` (incl. `1c4d0b5` and this commit) exists only locally. Docs describe the local integration branch, not GitHub. |
| 20 | Independent QA signs off on each accepted dimension | Provisional | `docs/qa/FINAL_QA_REPORT.md` §3 and §6 | QA sign-off is given per *area* only for rows marked browser-verified, subject to open P2s; it is not given per owner dimension, and not for item 2, 9, 10, 14–17, 19. |
| 21 | No owner-gated item represented as complete without owner approval | Implemented, Tested, Browser-device verified | `scripts/check_governance.py` ("gates closed", 265 files at `1c4d0b5` per FINAL_QA_REPORT); `tests/governance/test_gate_scanner.py`; root API-02 `/governance`; every AI panel shows the six gates «بسته» (`wave2-ai.spec.mjs`); trust badge `SYNTHETIC_OR_PAPER` everywhere, `verified:true` refused 422 (`tests/security/test_sec003_envelope_trust.py`) | This dashboard and `docs/FINAL_REPORT.fa.md` mark every gated item Owner-gated. |

## Open defects at `1c4d0b5` (from `docs/qa/DEFECTS.md`)

Updated 2026-12-17: the DEF-W3-003…009 fix pass is merged (`6bbbcba`) and tested; see `docs/qa/DEFECTS.md`.

| ID | Sev | Area | Status here |
| --- | --- | --- | --- |
| DEF-W3-003 | P2 | Custom timeframe unbounded → impossible synthetic dates; uncaught Jalali error ≥5000D | Fixed (22a6d54, merged 6bbbcba) — Tested |
| DEF-W3-004 | P2 | Alert armed with empty / non-finite level | Fixed (22a6d54, merged 6bbbcba) — Tested |
| DEF-W3-005 | P2 | Watchlist accepts unknown symbols (one shown with a synthetic price) | Fixed (22a6d54, merged 6bbbcba) — Tested |
| DEF-W3-006 | P3 | "Retry after 0 s" on non-429 refusals | Fixed (22a6d54, merged 6bbbcba) — Tested |
| DEF-W3-007 | P3 | API-mode 16-layout: duplicate `/v1/bars`, no loading cue | Fixed (f7d8f7d, merged 6bbbcba) — Tested |
| DEF-W3-008 | P3 | Drawings import O(n²), no size cap | Fixed (753c121, merged 6bbbcba) — Tested |
| DEF-W3-009 | P3 | Version strings disagree (1.0.0 / 0.2.0 / 0.1.0) | Fixed (34e370e, merged 6bbbcba) — Tested |
| DEF-W3-010 | P3 info | Early 413 resets socket for urllib clients | Open (informational; not in the fix pass) |
| SEC-012 / SEC-013 / SEC-014 | Low / Medium / Info | CSV cap; package signing; vendored-lib audit | Open (`docs/security/THREAT_MODEL.md`) |

P0: none. P1: none open (DEF-W3-001 fixed `ba1f8a5` with regression test).

## Canonical status per Part K item (added 2026-12-17; `STATUS.md` §1 / §1a)

| # | Canonical | Why (evidence words above → nine statuses) |
| --- | --- | --- |
| 1 | `IMPLEMENTED_TESTED` | independence tests in CI on `717abe6` |
| 2 | `BLOCKED` | owner matrix truncated after OD-15 (OD-Q2); mapping not re-audited |
| 3 | `IMPLEMENTED_TESTED` | reference parity tests in CI; 10R semantics owner-gated (OD-Q3) noted, constructions refuse without tick data |
| 4 | `IMPLEMENTED_TESTED` | rendering specs pass (headless Chromium, local evidence on published SHA); device/GPU `UNVERIFIED` |
| 5 | `IMPLEMENTED_PARTIALLY_TESTED` | MTF panel has no browser test; DEF-W4-001 open |
| 6 | `IMPLEMENTED_TESTED` | indicator specs + references in CI; package signing open (SEC-013) |
| 7 | `IMPLEMENTED_TESTED` | quant parity/no-lookahead tests in CI; TSE/IFB cost presets `PROVISIONAL` |
| 8 | `IMPLEMENTED_TESTED` | DEF-W3-004/005/008 fixed and tested; external delivery `BLOCKED` by gate; SEC-012 open |
| 9 | `BLOCKED` | installer, signing and Windows target machine (H-04) |
| 10 | `BLOCKED` | no JDK/SDK; no device (H-04) |
| 11 | `IMPLEMENTED_TESTED` | Persian/Jalali/session tests; holiday dataset `PROVISIONAL`; real TSE data owner-gated |
| 12 | `IMPLEMENTED_TESTED` | deterministic evidence-grounded analysis tested; LLM narration `BLOCKED` by gate |
| 13 | `IMPLEMENTED_TESTED` | designer + SoD tests in CI |
| 14 | `IMPLEMENTED_TESTED` | memory/research-loop tests; real-data research `BLOCKED` by gate |
| 15 | `IMPLEMENTED_TESTED` | orchestrator tests; no load test |
| 16 | `PARTIAL` | seams only; capability gated |
| 17 | `PARTIAL` | schema only |
| 18 | `PARTIAL` | performance thresholds `PROVISIONAL` (H-03); SEC-012/013/014 open |
| 19 | `PARTIAL` | branch published 2026-12-17 and benchmark docs reconciled to `717abe6`; `main` still `f4728c6` until PR #3 is merged; this dashboard's body is dated `1c4d0b5` |
| 20 | `PROVISIONAL` | QA sign-off per area only |
| 21 | `IMPLEMENTED_TESTED` | gate scanner + governance tests in CI on `717abe6` |
