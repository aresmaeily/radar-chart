# RADAR CHART — Threat Model (STRIDE) and Security Findings

Author: Agent 6 (independent QA/security). Baseline under review: commit `2ca488f` (branch exec/master-directive-2026-12-11), reviewed in worktree `agent6/qa-baseline`, 2026-12-12.
Status vocabulary: **Confirmed** = reproduced against a running process with the repro below; **Suspected** = code-read only; **Mitigated** = control observed working with a test; **Fixed** = code change on branch `agent8/security` (wave 2, base ad17914) with a regression test that drives the real app (Agent 8, 2026-12-15). "Fixed" is Tested in this worktree, not CI verified. Fix details: `docs/security/SECURITY_FIXES.md`.
Executable evidence: `e2e/specs/security-api.spec.js` (SEC-001…008, real uvicorn) and `e2e/specs/security-web.spec.js` (SECW-01…06, real Chromium). Run: `make e2e` (or `cd e2e && npx playwright test specs/security-*.spec.js`). Failing tests are open findings, not test bugs.

## 1. Scope and trust boundaries

| # | Component | Entry points | Trust boundary |
|---|---|---|---|
| B1 | `services/chart_api` (FastAPI, uvicorn) | 60+ HTTP routes (`/health`, `/governance`, `/api/v10/chart/*` product routes, 10 migrated upstream routers) | Any network caller → server process, sqlite in `RADAR_DATA_DIR` |
| B2 | Web app `apps/web` (static, served dist) | DOM controls, CSV file import, indicator-package JSON textarea, text drawing (`window.prompt`), `localStorage['radar-chart:workspace']` | User/imported content → DOM + canvas |
| B3 | Workspace & indicator-package import | `WorkspaceStore.load`, `createPackageController.install` (JSON.parse), CSV adapter | Untrusted files/JSON → app state |
| B4 | RSL (strategy DSL) | `/api/v10/strategylab/*`, `/api/v10/user-indicators/*` | Untrusted source text → parser/validator/evaluator (no eval) |
| B5 | AI analysis seam | `POST /api/v10/chart/analysis` (AI2 gate closed) | Untrusted question/bars → (future) LLM prompt |
| B6 | Future Electron shell | IPC between renderer and main | Renderer (untrusted content) → privileged main |
| B7 | Future Android app | WebView / local storage | Other apps / device backup → app data |

Assets: integrity of strategy lifecycle state (APPROVED/PAPER_ELIGIBLE), trust labels (SYNTHETIC_OR_PAPER vs HISTORICAL/verified), the six governance gates, kill switches, user workspaces, owner secrets (none should be in repo), service availability.

## 2. STRIDE per component

### B1 chart_api
| STRIDE | Threat | Current control | Result |
|---|---|---|---|
| S | Caller claims any identity (`actor`, `reviewer`, `approver` are body strings) | Principals with roles; identity bound server-side (wave 2) | **SEC-001 Fixed** |
| S/E | Anonymous caller releases the AI kill switch, approves AI strategy candidates, curates lessons, writes research memory (`/v1/ai/*` POSTs) | `ai_authz.require_ai_role` per route, principal-bound actor, SoD, audit (wave 2 follow-up) | **SEC-016 Fixed** |
| T | Forged evidence ids advance lifecycle; client sets `verified=true` | Issued-evidence registry; server-owned trust (wave 2) | **SEC-002 Fixed (incl. server-issued validation reports), SEC-003 Fixed** |
| R | No authenticated actor ⇒ audit history attributes actions to self-asserted names | Hash-chained append-only `audit_log` (SQLite triggers block UPDATE/DELETE) with principal ids and claimed names | Fixed with SEC-001 |
| I | Error leakage | Generic 500 handler, validation errors sanitised | **Mitigated** (SEC-007 passes) |
| I | `/docs` and `/openapi.json` public | none | SEC-010 (Low) |
| D | Unbounded request bodies (16.6 MB / 200k bars accepted, processed in ~1 s) | 1 MiB body limit middleware (wave 2) | **SEC-005 Fixed** |
| D | Request flooding of mutating / AI routes | token bucket per principal/IP (wave 2) | SEC-015 Fixed |
| D | Query limits (`?limit=1000000`) | server caps output (~98 KB returned) | Mitigated (observed) |
| D | RSL deep nesting / huge source | `max_length=8192` (pydantic), `BUDGET_SOURCE_LEN` 4096, parser depth 80, 512 nodes | Mitigated for tried inputs (422/200 with typed error, no 500) |
| E | Sensitive alert-ops routes (`/ops/dispatch`, `/ops/kill-switch`, `/ops/dead-letter`) open when `API_KEY` unset (fail-open) | chart_api `OpsGuardMiddleware` requires an `operator` principal (wave 2) | **SEC-004 Fixed** |
| E | Governance gates opened at runtime | `assert_safe(Gates.from_env())` at startup; CI scanners | Mitigated (API-02, SEC-008 pass) |
| T | Default run writes into the checksummed upstream tree | chart data dir defaults to `<repo>/var` before upstream import (wave 2) | **SEC-009 Fixed** |

### B2 Web app
| STRIDE | Threat | Control | Result |
|---|---|---|---|
| T/E | XSS via symbol name (CSV filename becomes symbol) | `textContent`/`option.textContent` | **Mitigated** — SECW-01 passes |
| T/E | XSS via indicator-package id/name | `textContent` chips | **Mitigated** — SECW-02 |
| T/E | XSS via text drawing (prompt) | text only reaches canvas price-line title | **Mitigated** — SECW-03 |
| T/E | XSS via poisoned saved workspace | hydrate → reducer → textContent | **Mitigated** — SECW-04 |
| D | Corrupt saved workspace bricks app | try/catch in `hydrate` | **Mitigated** — SECW-05 |
| I | Third-party requests / exfiltration | fully self-hosted static build | **Mitigated** — SECW-06 (no foreign origin) |
| T | No Content-Security-Policy; inline `<script type="module">` in index.html would need `'unsafe-inline'` or a hash | build-time hash CSP (wave 2) | SEC-011 Fixed |
| D | CSV import has no size/row cap; whole file read into memory | none | SEC-012 (Low/Medium, Suspected — not load-tested) |
| — | No `innerHTML`, `insertAdjacentHTML`, `eval`, `new Function` in `apps/web/src` or `packages/chart-core/src` (grep, 2ca488f) | — | Code-read |

### B3 Workspace & indicator-package import
- Package validation limits exist (`LIMITS`: 32 steps, 12 inputs, period ≤ 5000, id ≤ 64, name ≤ 120). No eval. Workspace documents have a version field; unknown versions handled by WorkspaceStore. No signature/provenance on imported packages: a package is trusted as soon as it parses (directive D21: "no package is trusted merely because it was retrieved") — **SEC-013 (Medium, design gap)**.

### B4 RSL sandbox
- Implemented as lexer → parser → validator → evaluator, no `eval/exec` (repo-wide grep of `services/` and upstream `app/`: only `__import__("logging")` in store.py). Budgets observed: source ≤ 4096 chars (BUDGET_SOURCE_LEN), body ≤ 8192 (pydantic), parser depth 80, validator 512 nodes / depth 64. `__import__("os").system("id")` → `PARSE_UNEXPECTED_TOKEN`. CPU-time budget for evaluation over long bar series not verified (Unverified).

### B5 AI prompt injection
- AI2 gate closed ⇒ `/analysis` refuses (`AI2_DISABLED`) regardless of question content; gates unchanged afterwards (SEC-008 passes). `question` is unbounded in length (part of SEC-005). No prompt template is exercised, so injection resistance of a future LLM path is **Unverified**; required controls when AI2 opens: untrusted-content delimiting, no tool/mutation capability from model output (seam is advisory-only by construction), output schema validation, provenance on retrieved documents.

### B6 Electron IPC (future) — not implemented in this repo
Required: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, preload exposing a minimal typed `contextBridge` API, IPC channel allow-list with argument schema validation, no `shell.openExternal` on untrusted URLs, CSP, signed installer + update signature check, data dir outside install dir (upstream already uses `RADAR_DATA_DIR`/%APPDATA%). Status: **Unverified / not built**.

### B7 Android storage (future) — not implemented
Required: app-private storage only, `android:allowBackup="false"` or encrypted backup rules, EncryptedSharedPreferences/Keystore for any token, WebView with `setAllowFileAccess(false)`, no JS bridge to untrusted content, cleartext traffic disabled. Status: **Unverified / not built**.

## 3. Findings

| ID | Sev | Title | Status (wave 2, Agent 8) | Test |
|---|---|---|---|---|
| SEC-001 | **Critical** | Anonymous caller walks a strategy DRAFT→APPROVED→PAPER_ELIGIBLE with self-asserted reviewer/approver | **Fixed** — keys map to principals with roles; actor/author/reviewer/approver bound to the authenticated principal; no self-review/self-approval; reviewer ≠ approver; hash-chained append-only audit log of every attempt | `tests/security/test_sec001_lifecycle_authz.py` (15, incl. exact repro anonymous and with a valid author key); e2e SEC-001 passes against real uvicorn |
| SEC-002 | **High** | Lifecycle accepts never-issued evidence ids (`backtest_envelope_id: "forged-envelope"`, `validation_report.id: "forged"`) | **Fixed** — backtest envelope ids (+ dataset hash + strategy binding), approval ids (server-minted at APPROVED) and, since 2026-12-16, validation reports: issued by `POST …/lifecycle/{sid}/validation-report` (author; upstream RSL-1 compiler, no execution), VALIDATED needs an issued id for that strategy and uses the issued findings | `tests/security/test_sec002_evidence_registry.py` (12). e2e SEC-002 still fails on its own precondition (anonymous create refused) — spec needs an authenticated author; not a regression |
| SEC-003 | **High** | Client-supplied `verified:true, trust_level:"HISTORICAL"` mints a `verified/HISTORICAL` envelope | **Fixed** — server assigns `SYNTHETIC_OR_PAPER`/`verified=False`; `verified:true` → 422 `TRUST_CONTRADICTION`, any other client `trust_level` → 422 `CLIENT_TRUST_REFUSED` (create and verify routes) | `tests/security/test_sec003_envelope_trust.py` (6); e2e SEC-003 passes |
| SEC-004 | **High** | Sensitive alert-ops routes fail open without API_KEY | **Fixed** — `OpsGuardMiddleware` in front of the migrated router: `operator` principal required for every `/api/alerts/ops/*` except `GET status`; no key configured ⇒ 401 | `tests/security/test_sec004_alert_ops_fail_closed.py` (9); e2e SEC-004 passes |
| SEC-005 | Medium | No request size limit | **Fixed** — `BodyLimitMiddleware`: 1 MiB default (`CHART_MAX_BODY_BYTES`), 413 `PAYLOAD_TOO_LARGE` before parsing, also for chunked / lying Content-Length | `tests/security/test_sec005_body_limit.py` (6); e2e SEC-005 passes |
| SEC-006 | Medium | orjson 3.11.9 advisories PYSEC-2026-4403/4405/4406, no fixed release | **Fixed** (dependency removed) — product `requirements.txt` = upstream pins minus orjson; the verbatim upstream `strategy_lab` gets the stdlib encoder upstream itself adopted (shekar-saham 3808ef8) bound as `orjson`. pip-audit on product requirements and on the installed set minus orjson: no known vulnerabilities. Residual: the shared `.venv` still physically contains orjson (not imported) | `tests/security/test_sec006_orjson.py` (4); `docs/security/evidence/pip-audit-wave2.txt` |
| SEC-009 | Medium | Default run mutates tracked files in `upstream/shekar-saham/data/` | **Fixed** — runtime data dir `CHART_DATA_DIR` > `RADAR_DATA_DIR` > `<repo>/var` (gitignored), set before any upstream import; refuses a dir inside the snapshot; lifecycle + security sqlite stores default there too | `tests/security/test_sec009_runtime_data_dir.py` (3: fresh interpreter with defaults, sha256 of every upstream file before/after, verify_import ok=True) |
| SEC-010 | Low | `/docs` and `/openapi.json` exposed unauthenticated | **Fixed for /docs** (opt-in `CHART_API_DOCS=1`). **Open by decision**: `/openapi.json` stays public — it is the published v1 contract and is asserted by contract tests | — |
| SEC-011 | Low | No CSP on the web app | **Fixed** — build injects a CSP meta tag: `script-src 'self'` + sha256 of each inline script, `style-src 'self'` + sha256 of the one attribution `<style>` lightweight-charts injects, `object-src 'none'`, `base-uri 'none'`; no `unsafe-inline`/`unsafe-eval`. API responses carry `default-src 'none'; frame-ancestors 'none'`, `nosniff`, `no-referrer`, `X-Frame-Options: DENY` | `tests/security/test_rate_limit_and_headers.py`; `e2e/specs/csp-security-web.spec.js` (real Chromium: zero violations + painted canvas; injected inline script refused) |
| SEC-012 | Low | CSV import has no size/row cap | Open — web app (A3a ownership); not in Agent 8's wave-2 scope | — |
| SEC-013 | Medium | Indicator packages/workspaces have no signature or provenance | Open — design gap, owner decision on signing model needed | — |
| SEC-014 | Info | Vendored `lightweight-charts` not covered by npm audit | Open (Info) | npm-audit.txt |
| SEC-016 | **High** | (new, wave 2 follow-up) Mutating `/v1/ai/*` routes unauthenticated: kill-switch release, candidate approval (incl. self-approval), lesson curation and memory writes by anyone naming any actor | **Fixed** — `X-API-Key` + role per route (author / reviewer / approver / operator), fail closed (401 `AUTH_NOT_CONFIGURED`), principal-bound identity, SoD over the candidate parent chain, no self-curation, governor human-only kept for machine principals, audit `ai:<route>`. Open by decision: analyze/explain/why/strategy/validate (pure computation) + GETs | `tests/security/test_sec016_ai_routes_authz.py` (46) |
| SEC-015 | Medium | (new, wave 2) No rate limiting on mutating / AI routes | **Fixed** — in-memory token bucket per principal (or client IP; junk keys share the IP bucket); 429 `RATE_LIMITED` + `Retry-After`. Limitation: single-process memory only | `tests/security/test_rate_limit_and_headers.py` |

Controls verified working: CORS refuses foreign origin (SEC-006 test), sanitised errors (SEC-007), AI2 refusal + gates closed (SEC-008, API-02), `verified=true` with `trust_level=LIVE` refused with `TRUST_CONTRADICTION`, web XSS vectors SECW-01..04, corrupt workspace resilience SECW-05, no third-party origins SECW-06, RSL budgets.

### Repro snippets (server: `RADAR_DATA_DIR=/tmp/x .venv/bin/python -m uvicorn services.chart_api.app:app --port 46765`)
```
# SEC-001
curl -XPOST :46765/api/v10/chart/lifecycle -d '{"strategy_id":"s1","author":"mallory"}' -H 'content-type: application/json'
for t in VALIDATED BACKTESTED REVIEWED APPROVED PAPER_ELIGIBLE; do
  curl -XPOST :46765/api/v10/chart/lifecycle/s1/transition -H 'content-type: application/json' \
   -d '{"target":"'$t'","actor":"mallory","evidence":{"validation_report":{"id":"v","blocking_problems":[]},"backtest_envelope_id":"e","dataset_hash":"h","review":{"reviewer":"mallory2","decision":"approve"},"approval":{"approver":"mallory3","rationale":"ok"},"approval_id":"a"}}'
done            # observed: 200 for every step, final state PAPER_ELIGIBLE
# SEC-003
curl -XPOST :46765/api/v10/chart/backtest/envelope -H 'content-type: application/json' \
 -d '{"request":{"strategy_id":"s","strategy_source":"x","symbol":"TEST","timeframe":"1m","seed":1},"bars":[{"time":1700000000,"open":1,"high":2,"low":0.5,"close":1.5}],"verified":true,"trust_level":"HISTORICAL"}'
                # observed: 200 … "trust":"HISTORICAL","verified":true
# SEC-004
curl -XPOST :46765/api/alerts/ops/dispatch     # observed: 200 {"ok":true,"result":{…}}
# SEC-009
uvicorn without RADAR_DATA_DIR; curl :PORT/api/v10/chartpro/TEST; git status → M upstream/shekar-saham/data/shekar.db, market_cache.json
```

### Recommended fixes (for implementers; Agent 6 does not change product code)
1. Authn middleware on every mutating route of chart_api (fail closed when no secret configured, i.e. call `validate_security_configuration` or refuse to start), and derive `actor` from the authenticated principal, not the body. Enforce distinct authenticated principals for author/reviewer/approver.
2. Lifecycle: look up `backtest_envelope_id` / `validation_report.id` in server-side stores and refuse unknown ids.
3. Envelope: ignore client `verified`; set it only from a server-side provider record.
4. Body-size limit middleware (e.g. 2 MB default, 413) and per-route bar caps (`MAX_BARS_IN_PROMPT` exists but is applied after parsing).
5. Default `RADAR_DATA_DIR` to a user data dir outside the repo for chart_api.
6. Track orjson advisories; pin to a fixed release when published or replace `orjson.dumps` with stdlib json on export routes.

## 4. Dependency audit (real output)

### pip-audit (installed set from requirements-dev.txt, 43 packages; `pip-audit -r frozen.txt --no-deps --disable-pip`, pip-audit 2.10.1, 2026-12-12)
```
Found 3 known vulnerabilities in 1 package
Name   Version ID              Fix Versions
------ ------- --------------- ------------
orjson 3.11.9  PYSEC-2026-4405
orjson 3.11.9  PYSEC-2026-4403
orjson 3.11.9  PYSEC-2026-4406
```
Note: the upstream requirements.txt header claims "pip-audit -r requirements.txt → No known vulnerabilities"; that is no longer true as of this run. Full output: `docs/security/evidence/pip-audit.txt`; audited freeze: `docs/security/evidence/pip-freeze-audited.txt`.

### npm audit
```
### e2e            found 0 vulnerabilities
### apps/web       npm error code ENOLOCK (package has no dependencies, no lockfile)
### packages/chart-core  npm error code ENOLOCK (package has no dependencies, no lockfile)
### vendored apps/web/vendor/lightweight-charts.standalone.production.js  sha256 46fc69534ec098f095bbcd1d9a26d693d39a8b9eeff7343536765b3dd28c2bdf (v4.2.0)
```
Full output: `docs/security/evidence/npm-audit.txt`.

## 5. Wave 2 re-run (Agent 8, 2026-12-15, branch agent8/security)

`e2e/specs/security-api.spec.js` + `api.spec.js` against real uvicorn with default config (no keys): **11 passed / 1 failed**. SEC-001, 003, 004, 005, 006, 007, 008 and API-01..04 pass. SEC-002 fails because its precondition can no longer be met: anonymous `POST /lifecycle` is refused (503 `AUTH_NOT_CONFIGURED`), so the strategy it inspects never exists (`state` undefined ≠ `VALIDATED`). The intent (forged envelope id refused) is covered by `tests/security/test_sec002_evidence_registry.py::test_sec002_exact_repro_forged_envelope_id_is_refused` with an authenticated author. The spec was not edited (Agent 6 ownership; no test weakened).
`security-web.spec.js`: SECW-02 fails identically on base ad17914 (`#package-input` not visible — UI change from wave 1, unrelated to security); SECW-01, 03–06 pass. `csp-security-web.spec.js` CSP-01/02 pass.

Remaining required controls when gates open (unchanged): see B5 (AI prompt-injection), B6 (Electron IPC), B7 (Android storage).

## 6. Wave 4 independent review (Agent 8, 2026-12-17)

Full closure matrix with fix SHAs, tests and re-run evidence: `docs/security/SEC_CLOSURE_MATRIX.md`.

| ID | Sev | Title | Status | Test |
|---|---|---|---|---|
| SEC-W4-001 | **High** | Upstream strategy version registry mounted unauthenticated: anonymous `POST /api/v10/strategylab/versions {"approve":true}` → APPROVED, then `/promote` → PROMOTED (ungoverned approval path beside the lifecycle) | **Fixed** (`c41aaf1`) — `MigratedMutationGuardMiddleware` refuses every mutating request there for everyone (403 `LIFECYCLE_GOVERNED`, audited); governed path is `/v1/lifecycle` | `tests/security/test_route_authz_inventory.py` |
| SEC-W4-002 | Medium | Upstream user-indicator install/import/uninstall/enable/disable unauthenticated with body-claimed author | **Fixed** (`c41aaf1`) — `author` principal required; `validate` open; audited | same |
| SEC-W4-003 | Medium | Desktop build toolchain npm advisories (13; 1 high `tar`) | Open (A7; build-time) | `evidence/2026-12-17/npm-audit.txt` |
| SEC-W4-004 | Low | Meta CSP cannot carry `frame-ancestors`; static hosting headers undocumented | Open (owner/hosting) | — |
| SEC-W4-005 | Low | 225 request fields without schema bounds (1 MiB cap + rate limit are the only bounds) | Open | `evidence/2026-12-17/input-limits-*.txt` |
| SEC-W4-006 | Low | Android FileProvider `external-path "."`, no `dataExtractionRules` | Open (Android Blocked) | — |
| SEC-W4-007 | Info | Legacy lifecycle routes validate body before auth (field names in 422) | Accepted | — |
| SEC-W4-008 | Info | Desktop per-launch machine principal holds `operator`, proxied for every renderer request | Open (A7) | — |

Independent D20/D21 suite: `tests/security/test_lifecycle_separation.py` (separation, self-approval, evidence per transition, audit refusals, no auto-promotion, AI advisory-only, AI-2/LLM refused, no outbound client/socket with gates 0).
