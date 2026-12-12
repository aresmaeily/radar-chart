# REPORT — Agent 6 (Independent QA, Security, Reliability & Release Auditor)

Worktree: work/team/agent6, branch agent6/qa-baseline, base 2ca488f. Baseline under test = 2ca488f (Agent 3's DEF-A6-001 fix is NOT in this worktree).

## Environment notes (differ from charter baseline)
- Host is linux **aarch64**; `~/.cache/ms-playwright` was empty at start of this run. Ran `npx playwright install chromium` (chromium-1259 + headless shell) and `sudo npx playwright install-deps chromium` (libatk etc. were missing). `make` was not installed; installed via apt.
- Sandbox sets an HTTP proxy; Playwright's webServer readiness probe got HTTP 407 until NO_PROXY=127.0.0.1,localhost (now set in e2e/playwright.config.js).
- Ports 4173/8765 collide with other agents' harnesses; e2e uses 46173 (web) / 46765 (api).

## Progress log (one line per item)
- Item 1 (E2E): `make e2e` on 2ca488f → **8 passed / 12 failed** (53 s). Passing: CONTROL-01 (harness self-check), E2E-10 RTL, E2E-11 390px no overflow, E2E-12 zero console errors in tour, API-01..04. Failing: E2E-01..09 (all chart rendering/interaction) — root cause DEF-A6-001 status "خطا: this.chart.addSeries is not a function". Diagnostic run with test-only shim (E2E_DIAG_SHIM=1, not product evidence) unmasks further defects: DEF-A6-005 renko/range "Value is null"; DEF-A6-006 timeframe ignored by FixtureAdapter (1D and 1h give identical 1500 bars); DEF-A6-007 extra layout charts get no data; DEF-A6-008 fixture bars dated into 2028 (future); DEF-A6-009 trend line persisted but never drawn. Evidence: docs/qa/evidence/e2e-baseline-2ca488f.txt.
- Item 2 (security): docs/security/THREAT_MODEL.md (STRIDE B1–B7, 14 findings). Security tests: e2e/specs/security-api.spec.js → 3 pass / **5 fail** (SEC-001 anonymous lifecycle to APPROVED [Critical], SEC-002 forged evidence id accepted, SEC-003 client-asserted verified=true → HISTORICAL envelope, SEC-004 alert-ops fail-open without API_KEY, SEC-005 16.6 MB body accepted); security-web.spec.js → 6/6 pass (XSS via CSV name, package name, text drawing, poisoned workspace; corrupt workspace; no 3rd-party origins). pip-audit: 3 orjson advisories (PYSEC-2026-4403/4405/4406, no fix version). npm audit: e2e 0; apps/web & chart-core ENOLOCK (no deps). SEC-009: default chart_api run dirties upstream/shekar-saham/data.
