# RADAR CHART — Threat Model (STRIDE) and Security Findings

Author: Agent 6 (independent QA/security). Baseline under review: commit `2ca488f` (branch exec/master-directive-2026-12-11), reviewed in worktree `agent6/qa-baseline`, 2026-12-12.
Status vocabulary: **Confirmed** = reproduced against a running process with the repro below; **Suspected** = code-read only; **Mitigated** = control observed working with a test.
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
| S | Caller claims any identity (`actor`, `reviewer`, `approver` are body strings) | None — no authn on product routes | **SEC-001 Confirmed** |
| T | Forged evidence ids advance lifecycle; client sets `verified=true` | Envelope id not checked against issued envelopes; `verified` accepted from body | **SEC-002, SEC-003 Confirmed** |
| R | No authenticated actor ⇒ audit history attributes actions to self-asserted names | history records `actor` string | Part of SEC-001 |
| I | Error leakage | Generic 500 handler, validation errors sanitised | **Mitigated** (SEC-007 passes) |
| I | `/docs` and `/openapi.json` public | none | SEC-010 (Low) |
| D | Unbounded request bodies (16.6 MB / 200k bars accepted, processed in ~1 s) | none | **SEC-005 Confirmed** |
| D | Query limits (`?limit=1000000`) | server caps output (~98 KB returned) | Mitigated (observed) |
| D | RSL deep nesting / huge source | `max_length=8192` (pydantic), `BUDGET_SOURCE_LEN` 4096, parser depth 80, 512 nodes | Mitigated for tried inputs (422/200 with typed error, no 500) |
| E | Sensitive alert-ops routes (`/ops/dispatch`, `/ops/kill-switch`, `/ops/dead-letter`) open when `API_KEY` unset (fail-open) | `require_api_key` only enforces when API_KEY/AUTH_REQUIRED/PRIVATE_MODE set; chart_api never calls `validate_security_configuration` | **SEC-004 Confirmed** |
| E | Governance gates opened at runtime | `assert_safe(Gates.from_env())` at startup; CI scanners | Mitigated (API-02, SEC-008 pass) |
| T | Default run writes into the checksummed upstream tree | `RADAR_DATA_DIR` unset ⇒ `upstream/shekar-saham/data/shekar.db` and `market_cache.json` modified | **SEC-009 Confirmed** (git status shows ` M upstream/shekar-saham/data/...` after one request) |

### B2 Web app
| STRIDE | Threat | Control | Result |
|---|---|---|---|
| T/E | XSS via symbol name (CSV filename becomes symbol) | `textContent`/`option.textContent` | **Mitigated** — SECW-01 passes |
| T/E | XSS via indicator-package id/name | `textContent` chips | **Mitigated** — SECW-02 |
| T/E | XSS via text drawing (prompt) | text only reaches canvas price-line title | **Mitigated** — SECW-03 |
| T/E | XSS via poisoned saved workspace | hydrate → reducer → textContent | **Mitigated** — SECW-04 |
| D | Corrupt saved workspace bricks app | try/catch in `hydrate` | **Mitigated** — SECW-05 |
| I | Third-party requests / exfiltration | fully self-hosted static build | **Mitigated** — SECW-06 (no foreign origin) |
| T | No Content-Security-Policy; inline `<script type="module">` in index.html would need `'unsafe-inline'` or a hash | none | SEC-011 (Low, defence in depth) |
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

| ID | Sev | Title | Status | Test |
|---|---|---|---|---|
| SEC-001 | **Critical** | Anonymous caller walks a strategy DRAFT→APPROVED→PAPER_ELIGIBLE with self-asserted reviewer/approver | Confirmed | SEC-001 ✘ |
| SEC-002 | **High** | Lifecycle accepts never-issued evidence ids (`backtest_envelope_id: "forged-envelope"`) | Confirmed | SEC-002 ✘ |
| SEC-003 | **High** | Client-supplied `verified:true, trust_level:"HISTORICAL"` mints an envelope labelled `verified: true, trust: HISTORICAL` from client bars (silent trust upgrade by assertion) | Confirmed | SEC-003 ✘ |
| SEC-004 | **High** | Sensitive alert-ops routes fail open without API_KEY (anonymous `POST /api/alerts/ops/dispatch` → 200 and runs a dispatch cycle) | Confirmed | SEC-004 ✘ |
| SEC-005 | Medium | No request size limit: 16.6 MB JSON with 200,000 bars accepted on `/api/v10/chart/analysis` (200, 1.06 s) | Confirmed | SEC-005 ✘ |
| SEC-006 | Medium | orjson 3.11.9 has 3 advisories (PYSEC-2026-4403 key-hash collision in `loads`, PYSEC-2026-4405 use-after-free on released memoryview, PYSEC-2026-4406 heap overflow in `dumps` of nested arrays); `orjson.dumps` is used for strategy-lab export responses (strategy_lab.py:768/904/933). pip-audit lists no fix version | Confirmed (advisory); exploitability Unverified | pip-audit |
| SEC-009 | Medium | Running chart_api with defaults mutates tracked files in `upstream/shekar-saham/data/` (checksummed import tree); verify_import still ok=True because data files are not in the manifest, but git tree becomes dirty | Confirmed | manual repro below |
| SEC-010 | Low | `/docs` and `/openapi.json` exposed unauthenticated | Confirmed | — |
| SEC-011 | Low | No CSP on the web app | Confirmed (code-read) | — |
| SEC-012 | Low | CSV import has no size/row cap | Suspected | — |
| SEC-013 | Medium | Indicator packages/workspaces have no signature or provenance; trusted on parse | Design gap | — |
| SEC-014 | Info | Vendored `lightweight-charts` v4.2.0 (sha256 46fc6953…2bdf) has no package manifest, so `npm audit` cannot cover it; apps/web and chart-core have zero npm deps (no lockfile ⇒ `npm audit` ENOLOCK) | Confirmed | npm-audit.txt |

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
