# RADAR CHART — Independent Test Strategy (Agent 6)

Owner: Agent 6 (Independent QA). Applies to every agent's deliverable; binding source: MASTER_EXECUTION_DIRECTIVE Parts C (Agent 6), D20/D21/D23, I4, I5, K.

## 1. Principles
1. **Independence.** QA tests are written against product interfaces (served build, DOM, canvas pixels, HTTP API, CLI), never by importing implementers' recorders/stubs or re-running their assertions as proof. Implementer unit tests are inputs to review, not acceptance evidence.
2. **Real interface acceptance (I5).** UI = real user actions in Chromium (Playwright). Rendering = pixel statistics on the chart canvases (non-background pixels, distinct colours, saturated "series ink", content hash change). A test that only checks that a file/string/function exists is never acceptance.
3. **Honest red.** Failing checks stay failing and are recorded with a DEF/SEC id. `test.fail`/`xfail(strict=True)` only for a *confirmed* defect, with its id, so the marker breaks when the defect is fixed. No skips to get green. No global completion %.
4. **Harness self-check.** Each pixel/latency threshold has a control proving it is reachable (`e2e/specs/acceptance-control.spec.js`), so a red product test means a product defect, not an impossible assertion.
5. **Determinism.** Fixed seeds, fixed viewport (1280×720 @1x desktop; 390×844 @2x mobile), temp `RADAR_DATA_DIR`, no network beyond loopback, no live/LLM providers, six gates closed.
6. **Governance-safe test content.** Test strings must not contain literal gate assignments (the governance scanner correctly flags them, e.g. an injection payload `…=1`).

## 2. Test layers (I4) and where they live

| Layer | Location | Runner | Owner / independence |
|---|---|---|---|
| Unit (JS core, web wiring) | packages/chart-core/test, apps/web/test | `node --test` | Implementers; reviewed by QA |
| Unit/integration (Python) | tests/, upstream/shekar-saham/backend/tests | pytest | Implementers + migrated |
| Numerical reference | tests/reference (Agent 4), chart-core reference.js | pytest/node | Implementers; QA spot-reproduces |
| API contract + smoke | e2e/specs/api.spec.js | Playwright `request` vs real uvicorn | **QA** |
| Browser E2E + real rendering | e2e/specs/acceptance.spec.js | Playwright Chromium | **QA** |
| Security | e2e/specs/security-api.spec.js, security-web.spec.js | Playwright | **QA** |
| Governance | tests/governance, scripts/check_governance.py, CI grep | pytest/CI | Shared; QA verifies runtime via API-02 |
| Import/export round-trip | (gap) — workspace hydrate covered by E2E-09/SECW-04/05 | Playwright | **QA**, to extend |
| Performance | scripts/bench_chart_api.py, scripts/perf/* | python/node+Chromium | **QA** (docs/benchmark/PERFORMANCE_RESULTS.md) |
| Recovery/failure path | SECW-05 corrupt workspace; API-04 404; SEC-007 malformed JSON | Playwright | **QA**, to extend (kill/restart, offline) |
| Windows / Android | — | — | **Blocked**: no Windows host, no Android SDK/device in sandbox |

## 3. Acceptance suite map (e2e/)
| ID | Checks (user-visible) | Dimension |
|---|---|---|
| E2E-01 | boot: no console errors, no error overlay/status | D23 |
| E2E-02 | canvas non-blank + series ink present | D01/D20 |
| E2E-03 | every chart type: no error, series ink, picture changes | D01 |
| E2E-04 | timeframe change repaints with different data | D02 |
| E2E-05 | add indicator → chip + picture change | D05 |
| E2E-06 | two mouse clicks → trend line persisted AND visible | D04 |
| E2E-07 | layouts 1/2v/2h/4 → N slots, each rendered | D03 |
| E2E-08 | replay start/step±/play advances cursor and repaints | D07 |
| E2E-09 | workspace (layout, timeframe, indicator) survives reload | D23/D24 |
| E2E-10 | `<html dir=rtl lang=fa>`, RTL layout geometry | D22 |
| E2E-11 | 390 px: no horizontal overflow | D18 (web proxy only) |
| E2E-12 | zero console errors across an interaction tour | D23 |
| API-01..04 | /health, /governance gates closed, bars route labelled SYNTHETIC & not live, clean 404 | D21/D23 |
| SEC-001..008 | authz on lifecycle, forged evidence, client trust upgrade, alert-ops fail-closed, body size, CORS, error hygiene, AI2 refusal under injection | D21 |
| SECW-01..06 | XSS via CSV name / package / text drawing / poisoned workspace; corrupt workspace; no third-party origin | D21/D24 |
| CONTROL-01 | thresholds reachable with a matching series API (harness only) | — |

Diagnostic mode: `E2E_DIAG_SHIM=1` injects a test-only v5→v4 `addSeries` shim to expose defects masked by DEF-A6-001. Its results are never product evidence and it is not part of `make e2e`.

## 4. How to run
```
make e2e-setup            # npm ci in e2e/, install Chromium (CI: --with-deps)
make e2e                  # builds apps/web, serves dist on :46173 and chart_api on :46765 (RADAR_DATA_DIR in tmp), runs Chromium + API projects
# chunked (sandbox with 120 s command limit):
e2e/serve.sh start && (cd e2e && E2E_REUSE_SERVERS=1 npx playwright test --project=api) && e2e/serve.sh stop
```
CI: `.github/workflows/ci.yml` job `e2e` (not pushed — GitHub push is an owner blocker).
Charter full suite (must stay green in every worktree):
`.venv/bin/python scripts/verify_import.py && .venv/bin/python -m pytest -q tests upstream/shekar-saham/backend/tests && (cd packages/chart-core && npm test) && (cd apps/web && npm run build && npm test) && .venv/bin/python scripts/check_governance.py .`

## 5. Entry/exit criteria per dimension
A dimension is **QA-accepted** only when: (a) its E2E/API checks are green on a clean checkout, (b) pixel checks pass for any rendering claim, (c) no open P0/P1 DEF or Critical/High SEC applies, (d) evidence is linked in INDEPENDENT_ACCEPTANCE_REPORT.md, (e) owner-gated items have owner approval. Otherwise it is reported with the honest vocabulary (Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified).

## 6. Defect workflow
DEF-A6-xxx (functional) and SEC-xxx (security) ids are assigned by QA with repro and failing test. Fix owners: Agent 3 (chart/UX), Agent 4 (data/API), Agent 5 (AI). QA re-verifies by re-running its own suite on the fixed commit; the implementer's own tests do not close a QA defect.

## 7. Open gaps in this strategy
- Import/export round-trip of workspace files and indicator packages (needs an export path in the app).
- Crash/restart and offline tests for chart_api (kill -9 mid-write, sqlite integrity).
- Accessibility (axe-core) and Persian typography checks beyond dir/lang.
- Windows installer/upgrade/rollback and Android device tests — Blocked (no toolchain/hardware).
