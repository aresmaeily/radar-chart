# REPORT — Agent 8 (Security hardening, wave 2) — branch agent8/security, base ad17914

Status vocabulary per charter. Everything below is **Implemented + Tested in this worktree** unless marked otherwise; nothing is CI verified (no push). Details per finding: `docs/security/SECURITY_FIXES.md`; statuses: `docs/security/THREAT_MODEL.md` §3 and §5.

## Progress log (one line per item)
- SEC-001 (Critical): verified Agent 4's fail-closed key against the exact repro — anonymous walk already refused, but a *valid* key could still self-assert reviewer/approver (reproduced by a test). Fixed: principals with roles, identities bound server-side, no self-review/approval, reviewer ≠ approver, server-minted approval id, hash-chained append-only audit log. Tested (15).
- SEC-002 (High): issued-evidence registry for backtest envelopes (strategy + dataset bound) and approval ids. Tested (7). **Open (partial)**: validation-report ids remain client-asserted (no issuer exists in chart_api).
- SEC-003 (High): server-owned trust; `verified:true` → 422 TRUST_CONTRADICTION, other client trust labels → 422 CLIENT_TRUST_REFUSED. Tested (6).
- SEC-004 (High): OpsGuard middleware, `operator` role for alert-ops; unconfigured ⇒ 401. Tested (9).
- SEC-005 (Medium): 1 MiB body limit (configurable), 413 before parsing incl. chunked/lying Content-Length. Tested (6).
- SEC-009 (Medium): runtime data dir `CHART_DATA_DIR` > `RADAR_DATA_DIR` > `<repo>/var` (gitignored), set before upstream import. Tested (3) incl. byte-for-byte upstream tree check + verify_import ok=True.
- SEC-006 orjson: needed by verbatim upstream strategy_lab (3 dumps calls); no fixed release (latest 3.13.0). Dropped from product requirements; upstream's own stdlib encoder (3808ef8) bound as `orjson`. pip-audit: product requirements and installed set minus orjson → no known vulnerabilities. Tested (4).
- Rate limiting (SEC-015 new), API security headers, strict CORS (wildcard = startup error), `/docs` opt-in (SEC-010), web build hash CSP (SEC-011). Tested (11) + real Chromium CSP-01/02 pass.
- Docs: THREAT_MODEL.md statuses, SECURITY_FIXES.md, evidence `docs/security/evidence/pip-audit-wave2.txt`, `pip-freeze-wave2.txt`.

## Commits (branch agent8/security)
| SHA | What |
|---|---|
| e76f693 | SEC-001/002/003: principals, lifecycle guard, evidence registry, audit log, envelope trust, v1 FORBIDDEN/RATE_LIMITED, test_product_routes fixture |
| ef4ead6 | SEC-009 + SEC-006: data dir, orjson → stdlib encoder, requirements.txt |
| 3b7681e | SEC-004/005/010 + rate limiting + security headers + strict CORS (middleware, app wiring, conftest ceiling) |
| 2b0a584 | SEC-011 web build CSP + e2e CSP spec + rate-limit/header tests |
| 3a2d0ac | SEC-006 evidence (pip-audit wave 2) + real strategy-lab export test |
| 5806056 | docs: THREAT_MODEL statuses, SECURITY_FIXES.md, this report |

Judgment call: fixes share `routes.py`/`app.py`, so SEC-001/002/003 landed in one commit and the middleware items in another, instead of one commit per finding.

## Files
New: `services/chart_api/{auth.py (rewritten, API-compatible), lifecycle_guard.py, security_store.py, security_policy.py, security_middleware.py, rate_limit.py, data_dir.py, json_export.py}`, `requirements.txt`, `tests/security/{conftest.py, test_sec001_lifecycle_authz.py, test_sec002_evidence_registry.py, test_sec003_envelope_trust.py, test_sec004_alert_ops_fail_closed.py, test_sec005_body_limit.py, test_sec006_orjson.py, test_sec009_runtime_data_dir.py, test_rate_limit_and_headers.py}`, `e2e/specs/csp-security-web.spec.js`, `docs/security/SECURITY_FIXES.md`, `docs/security/evidence/pip-audit-wave2.txt`, `pip-freeze-wave2.txt`.
Minimal edits elsewhere: `services/chart_api/app.py` (data dir + orjson binding before imports, CORS validation, docs opt-in, 4 middleware), `routes.py` (lifecycle + envelope handlers only), `v1/router.py` (lifecycle handlers only), `v1/errors.py` (+FORBIDDEN 403, +RATE_LIMITED 429), `lifecycle.py` (default store path only), `apps/web/build.mjs` (CSP injection), `conftest.py` (rate-limit ceiling for the harness), `requirements-dev.txt`, `.gitignore` (`var/`), `tests/product/test_product_routes.py` (fixture only: per-role keys + server-issued evidence; every assertion unchanged).

## Commands and real output tails
- Baseline at ad17914 (before changes): `pytest tests upstream/shekar-saham/backend/tests` → 1196 passed, 2 failed (known contract tests), 2 skipped.
- Red check: `tests/security` copied onto an archive of ad17914 (`/tmp/a8base`) → all 61 red (fixture imports of the new modules fail at setup, so this proves nothing beyond "not present" for most; the exact-repro behaviours were confirmed red by Agent 6's e2e and by the valid-key SEC-001 variant).
- `pytest -o addopts="" -q tests/security` → `61 passed, 1 warning in 8.58s`.
- Charter suite, this worktree:
  - `scripts/verify_import.py` → `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True`
  - `pytest tests upstream/shekar-saham/backend/tests` → `3 failed, 1256 passed, 2 skipped, 1 warning in 40.15s`. Failures: `test_every_v1_route_documents_the_refusal_envelope` and `test_published_contract_snapshot_matches_the_running_app` (known at ad17914, A4/A5 ownership; my new v1 error codes add to the snapshot diff), `test_a_hung_engine_times_out_and_recovers` (listed known in charter; timing-sensitive under concurrent agents — passes alone: `1 passed in 0.29s`).
  - `packages/chart-core npm test` → `# tests 170 # pass 170 # fail 0`
  - `apps/web npm run build && npm test` → `built 33 files, 555.5 KiB` / `# tests 99 # pass 99 # fail 0`
  - `scripts/check_governance.py .` → `gates closed: scanned 159 source files, no gate opened`
  - `git status --short upstream` → empty.
- e2e (real uvicorn, defaults, ports 47865/47873): `security-api.spec.js + api.spec.js` → 11 passed / 1 failed (SEC-002 — see blocker 1). `csp-security-web.spec.js` → 2 passed. `security-web.spec.js` → 5 passed / SECW-02 failed, identical failure on base ad17914 (`#package-input` not visible; wave-1 UI change).
- `pip-audit -r requirements.txt --no-deps --disable-pip` → `No known vulnerabilities found`.

## Blockers / notes for integration
1. **e2e SEC-002 (Agent 6 spec)** now fails on its precondition: it creates a strategy anonymously, which is refused (503), so `state` is undefined. Not edited (not mine, no weakening). Suggest Agent 6 authenticate the author in that spec; intent is covered by `test_sec002_exact_repro_forged_envelope_id_is_refused`.
2. **Contract snapshot**: `v1/errors.py` gained FORBIDDEN/RATE_LIMITED; regenerate `docs/contracts/chart-api-v1.openapi.json` at integration (already stale at ad17914).
3. **build.mjs overlap**: Agent 7 is also editing `apps/web/build.mjs` (PWA). My change is two small blocks (`contentSecurityPolicy`, `withContentSecurityPolicy`, one call site). After merge, rerun `e2e/specs/csp-security-web.spec.js`; any `<style>` element or `style=` attribute added by A3b/A7 must become a stylesheet (do not add `unsafe-inline`). A3b's api-client origin must be in `RADAR_CSP_CONNECT_SRC` if not `:8000`.
4. **Clients of lifecycle routes** (A3b strategy-panel, any script) must now send per-role keys; reviewer/approver names in bodies must match the key's principal or be omitted. Approval id for PAPER_ELIGIBLE comes from the APPROVED response (`issued.approval_id`).
5. The shared `.venv` still contains orjson 3.11.9 (read-only for agents); the service never imports it. Owner may `pip uninstall orjson` when rebuilding the venv from `requirements-dev.txt`.
6. Lifecycle store default moved from `~/.radar-chart/` to `<repo>/var/` (an existing `~/.radar-chart/chart_lifecycle.sqlite` is not migrated; set `CHART_LIFECYCLE_DB` to keep it).

## Owner decisions needed
- Principal provisioning for real use (who holds author/reviewer/approver/operator keys; key rotation).
- SEC-002 remainder: add a server-side validate route that issues validation-report ids?
- SEC-013 package/workspace signing model.
- Rate-limit defaults (120/min burst 60 mutating; 30/min burst 10 AI) and whether a proxy deployment should trust `X-Forwarded-For`.


## Wave 2 follow-up (2026-12-16, base 0162231) — SEC-016 + SEC-002 remainder

### Progress log
- SEC-016 (High, new): mutating `/v1/ai/*` routes were anonymous (kill-switch release naming "owner", candidate self-approval, lesson curation, memory writes). Fixed in `services/chart_api/ai_authz.py` (APIKeyHeader `X-API-Key` → OpenAPI `ApiKeyAuth`; `require_ai_role`/`guard(role)` yield dependency, scope=function; v1 refusal envelope: unconfigured 401 AUTH_INVALID/ai_code AUTH_NOT_CONFIGURED, bad key 401, role 403 FORBIDDEN/ROLE_REQUIRED; identity binding; SoD over the candidate parent chain via `originators()`; no self-curation incl. research-loop lessons via issued `ai_lesson_origin`; audit `ai:<route>`), wired into `services/ai_brain/api.py` (actor optional on kill-switch/curate/decision; claim-only on orchestrate/design/research). One-line change in `services/ai_brain/strategy_designer.py`: candidates store `parent_id`. Implemented, Tested (`tests/security/test_sec016_ai_routes_authz.py` 46/46; was 44 fail/2 pass).
- tests/ai keys fixture: `tests/ai/conftest.py` (principals qa author+operator, owner reviewer+approver+operator, bot machine reviewer+approver+operator; header injected per route role / body actor). No tests/ai assertion or request body changed; 171/171.
- SEC-002 remainder: `POST /v1/lifecycle/{sid}/validation-report` + legacy `POST /api/v10/chart/lifecycle/{sid}/validation-report` (strategy author only; upstream RSL-1 compiler via `validate_rsl`, no execution) issue evidence kind `validation_report`; VALIDATED requires an issued id for that strategy and uses the issued findings (body `blocking_problems` ignored). v1 lifecycle POSTs now declare `ApiKeyAuth`. Implemented, Tested (+5 tests; sec002 file 12/12). Fixtures only updated in `tests/product/test_product_routes.py`, `tests/product/test_api_v1_contract.py`, `tests/security/{conftest,test_sec001_lifecycle_authz,test_sec002_evidence_registry}.py`.
- CORS `expose_headers` += `Retry-After` (so a browser client can read 429 back-off).
- Docs: contract regenerated (`docs/contracts/chart-api-v1.openapi.json`, 42 /v1 paths), `CHART_API_V1.md` (auth table, validation reports, AI authz), `SECURITY_FIXES.md`, `THREAT_MODEL.md` (SEC-016 row, SEC-002 Fixed).

### Commits
| SHA | What |
|---|---|
| 38bdad9 | SEC-016 ai_authz + api.py wiring + tests/ai keys fixture + test file |
| 321e77c | SEC-002 remainder: server-issued validation reports; fixtures |
| 05ca23f | docs + regenerated v1 contract; CORS exposes Retry-After |

### Commands and real output tails (this worktree, separate commands — 120 s sandbox limit)
- `scripts/verify_import.py` → `entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True`
- `pytest -o addopts=--strict-markers -q tests/ai tests/security tests/governance tests/migration tests/reference` → `406 passed, 1 warning in 42.84s`
- `pytest … tests/product` → `115 passed, 1 warning in 20.16s`
- `pytest … upstream/shekar-saham/backend/tests` → `848 passed, 2 skipped, 1 warning in 5.91s`
- `packages/chart-core npm test` → `# tests 170 # pass 170 # fail 0`; `apps/web npm run build && npm test` → `built 33 files, 555.5 KiB` / `# tests 99 # pass 99 # fail 0`
- `scripts/check_governance.py .` → `gates closed: scanned 172 source files, no gate opened`; `git status --short upstream` → empty.
- Known flake, not new: `test_a_hung_engine_times_out_and_recovers` (engine_bridge, A4 ownership) failed in 1 of 3 isolated runs on an untouched archive of 0162231 and intermittently here (3 of 4 isolated runs at one point; passed in the final product run). Not touched.

### What a web client needs (A3b api-client)
- Header `X-API-Key: <principal key>` on: every guarded `/v1/ai/*` POST (orchestrate, narrate, research/run, strategy/design, candidates/{cid}/backtest|review|decision, memory/lessons, lessons/{id}/curate, predictions, predictions/{pid}/mature, kill-switch POST) and lifecycle POSTs (`/v1/lifecycle`, `/v1/lifecycle/{id}/validation-report`, `/v1/lifecycle/{id}/transition`). No key needed for GETs and analyze/explain/why/strategy/validate.
- Drop `actor` from bodies (or send the principal id); read `error.code` + `error.detail.ai_code` (401 → prompt for a key; 403 `ROLE_REQUIRED` → show `detail.required_role`; 429 → honour `Retry-After`).
- Server env: `CHART_API_PRINCIPALS` (or `CHART_API_PRINCIPALS_FILE`) JSON `[{"id","roles":[author|reviewer|approver|operator],"key"(>=16),"kind":"human"|"machine"}]`; `CHART_CORS_ORIGINS` must list the web origin (CORS already allows `X-API-Key`, `X-API-Version`, `Content-Type`, `X-Request-ID`). Web build: `RADAR_CSP_CONNECT_SRC` must include the API origin if it is not `:8000`.
- The key must be entered by the user at runtime (memory/session storage), never baked into the static build.

### Blockers / notes
- e2e `security-api.spec.js` SEC-001/SEC-002 (Agent 6) still use anonymous/forged evidence; SEC-002 fails on its precondition as before. Not edited.
- Residual (documented): `predictions/{pid}/mature` uses caller-supplied bars (any author); designer candidates are in-process only.

### Owner decisions needed
- Real principal provisioning and key rotation (same as before; now also covers AI operators/reviewers/approvers).
- Whether `/v1/ai/strategy/validate` and analyze/explain/why should stay open (currently: open by decision, rate limited).
