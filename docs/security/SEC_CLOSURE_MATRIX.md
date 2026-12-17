# RADAR CHART — Security closure matrix (wave 4, 2026-12-17)

Author: Agent 8 (security), branch `agent8/security`, base `exec/master-directive-2026-12-11` @ `38c5fae` (merged first). Review date 2026-12-17 (Asia/Tehran).
Scope: every `SEC-xxx` id recorded anywhere under `docs/` (grep `SEC-0`: SEC-001…SEC-016; `SEC-202` is a false grep hit inside `PYSEC-2026-4403`) plus the new wave-4 findings `SEC-W4-001…008`.

Status vocabulary (charter): **Implemented** / **Tested** (regression test re-run in this worktree on 2026-12-17) / **CI verified** / **Browser-device verified** / **Blocked** / **Owner-gated** / **Open**. Nothing below is CI verified by me (no push from this sandbox).

Publication note (checked with `git merge-base --is-ancestor`): every wave-2/3 fix commit listed here is an ancestor of the remote-tracking ref `origin/exec/master-directive-2026-12-11` (`717abe684185a107eae2ef4289b0a4f203d47e80`, as last fetched into this clone; not re-fetched live). **None is in `main` `f4728c67943b9cfea92d98c2371ff413d85d9151`** (`services/chart_api/lifecycle_guard.py`, `ai_authz.py`, `security_middleware.py` are absent there). The wave-4 commits (`c41aaf1ac1d9915c246a027f75e9b325542c17ef`, `74fcf6d76e691a91aa44a4a5110149c5ec010451`, `9ae954ecf61fc3c56834e78857ad201cdb9074b2`, `9cc48f08bc0b1f233e94cf25a7bd8beb6ca23cbb` and the docs commit after it) exist only on local branch `agent8/security`.

Regression evidence for this run: `docs/security/evidence/2026-12-17/` (`regression-*.txt`, one per test file; `regression-e2e-security-api-and-csp.txt` for the Playwright specs against real uvicorn + Chromium).

## 1. Summary

| ID | Sev | Finding (short) | Status 2026-12-17 | Fix commit (full SHA) | Regression (re-run 2026-12-17) |
|---|---|---|---|---|---|
| SEC-001 | Critical | Anonymous / self-asserted reviewer+approver walk DRAFT→PAPER_ELIGIBLE | Implemented, Tested | `e76f6939022a3225199cb02decd6322e67971aad` | 15/15 pytest; e2e SEC-001 ✓; + independent `test_lifecycle_separation.py` 19/19 |
| SEC-002 | High | Never-issued evidence ids accepted (envelope, approval, validation report) | Implemented, Tested | `e76f6939022a3225199cb02decd6322e67971aad` + remainder `321e77c36bd24c0e4c7ffdf15f841ea8a0c73da1` | 12/12 pytest; e2e SEC-002 ✓ (spec now authenticates; passes, unlike wave 2) |
| SEC-003 | High | Client `verified:true`/`HISTORICAL` minted a verified envelope | Implemented, Tested | `e76f6939022a3225199cb02decd6322e67971aad` | 6/6; e2e SEC-003 ✓ |
| SEC-004 | High | Alert-ops kill-switch/dispatch fail open without `API_KEY` | Implemented, Tested | `3b7681e1e17457d65b9e39f216feffb188006421` | 9/9; e2e SEC-004 ✓ |
| SEC-005 | Medium | No request body limit | Implemented, Tested | `3b7681e1e17457d65b9e39f216feffb188006421` | 6/6; e2e SEC-005 ✓ |
| SEC-006 | Medium | orjson 3.11.9 advisories (PYSEC-2026-4403/4405/4406), no fixed release | Implemented, Tested (dependency removed from product) | `ef4ead61dcb4a410b439dd4c3f932e213cd40dea` (+ evidence `3a2d0ac03a45e59543c2edc18487f5bf5ed26d78`) | 4/4; pip-audit product reqs: no known vulns |
| SEC-007 | (control) | Error leakage — malformed JSON must give typed 422 without internals | Mitigated since Phase 1 (control, never a defect) | handlers introduced in `c0a6ba4ad5838aafef4905d2e3a5c9b671f4fefe` | e2e SEC-007 ✓ |
| SEC-008 | (control) | AI analysis refused while AI2 gate closed, incl. injection prompt | Mitigated since Phase 3 (control) | `6eac61c96d44da0fe982e52e675db0eafd3c7ebc` | e2e SEC-008 ✓; `test_lifecycle_separation.py::test_ai2_analysis_is_refused_and_ai_analysis_is_advisory_only` ✓ |
| SEC-009 | Medium | Default run wrote into checksummed `upstream/shekar-saham/data/` | Implemented, Tested | `ef4ead61dcb4a410b439dd4c3f932e213cd40dea` | 3/3 (sha256 of whole upstream tree unchanged; verify_import ok=True) |
| SEC-010 | Low | `/docs` and `/openapi.json` public | `/docs`: Implemented, Tested (test added wave 4). `/openapi.json`: Open by decision | `3b7681e1e17457d65b9e39f216feffb188006421`; test added in `9cc48f08bc0b1f233e94cf25a7bd8beb6ca23cbb` | 3/3 `test_sec010_docs_opt_in.py` (new) |
| SEC-011 | Low | No CSP on the web app | Implemented, Tested, Browser-device verified (sandbox Chromium only) | `2b0a58484eaa38e79ec66524b9f0d01318cc9280` | `test_rate_limit_and_headers.py` 11/11; e2e CSP-01, CSP-02 ✓ |
| SEC-012 | Low | CSV import has no size/row cap | **Open** | — | none (no test exists) |
| SEC-013 | Medium | Indicator packages / workspaces have no signature or provenance | **Open — Owner-gated** (signing model decision) | — | none |
| SEC-014 | Info | Vendored lightweight-charts not covered by npm audit | **Open (Info)** | — | sha256 recorded; see `docs/legal/LICENSE_AUDIT.md` |
| SEC-015 | Medium | No rate limiting on mutating / AI routes | Implemented, Tested | `3b7681e1e17457d65b9e39f216feffb188006421` | `test_rate_limit_and_headers.py` 11/11 |
| SEC-016 | High | Mutating `/v1/ai/*` routes unauthenticated (kill switch, candidate approval, curation, memory) | Implemented, Tested | `38bdad9850f8f58b86bff7e5a7a088b1252020d3` | 46/46 |
| **SEC-W4-001** | **High** | Upstream strategy version registry mounted unauthenticated: anonymous `approve:true` + promote to PROMOTED | **Implemented, Tested (wave 4)** | `c41aaf1ac1d9915c246a027f75e9b325542c17ef` | 13/13 `test_route_authz_inventory.py`; red without the guard (8 failed) |
| **SEC-W4-002** | Medium | Upstream user-indicator install/import/uninstall/enable/disable unauthenticated, body-claimed author | **Implemented, Tested (wave 4)** | `c41aaf1ac1d9915c246a027f75e9b325542c17ef` | same file |
| SEC-W4-003 | Medium | Desktop build toolchain: npm audit 13 vulns (12 moderate, 1 high `tar`) via electron-builder | **Open** (A7 scope; build-time only) | — | `evidence/2026-12-17/npm-audit.txt` |
| SEC-W4-004 | Low | Web CSP is a `<meta>` tag: `frame-ancestors` cannot be set that way; clickjacking protection depends on the static host's headers, none documented | **Open** (hosting/owner) | — | code-read `apps/web/build.mjs:55-70` |
| SEC-W4-005 | Low | 225 request-schema fields on 26 routes lack `maxLength`/`maxItems`; the only bound is the 1 MiB body cap + rate limit | **Open** (defence in depth) | — | `evidence/2026-12-17/input-limits-openapi-scan.txt`, `input-limits-1mib-timing.txt` |
| SEC-W4-006 | Low | Android: FileProvider `external-path path="."`; no `dataExtractionRules` (Android 12+ device-to-device transfer is not disabled by `allowBackup=false`, per Android docs) | **Open** (A7 scope; Android Blocked) | — | code-read |
| SEC-W4-007 | Info | Handler-guarded legacy lifecycle routes validate the body before authenticating: anonymous malformed body → 422 with field names (same info as the public OpenAPI) | Open (Info, accepted) | — | observed while writing the inventory test |
| SEC-W4-008 | Info | Desktop per-launch machine principal holds `operator` (alert-ops kill switch/dispatch, AI kill-switch engage) and every renderer request is proxied with it | Open (Info) | — | code-read `apps/desktop/src/sidecar.js:70-78`, `protocol.js:101-140` |

New findings this wave: **High 1 (fixed) · Medium 2 (1 fixed, 1 open) · Low 3 (open) · Info 2 (open)**. Carried-over open: SEC-012 (Low), SEC-013 (Medium, owner), SEC-014 (Info), SEC-010 `/openapi.json` (by decision).

## 2. Per-finding detail

Line numbers are for HEAD of `agent8/security` after the wave-4 commits.

### SEC-001 — Critical — lifecycle identity
- Affected: `services/chart_api/lifecycle.py` (domain state machine), `services/chart_api/routes.py` and `services/chart_api/v1/router.py` lifecycle handlers. Fix code: `services/chart_api/auth.py:130` (`authenticate`, constant-time compare, fail closed), `services/chart_api/lifecycle_guard.py:24-25` (`SELF_REVIEW_REFUSED`, `SELF_APPROVAL_REFUSED`, `DISTINCT_APPROVER_REQUIRED`, `IDENTITY_MISMATCH`), `services/chart_api/security_store.py:103` (`audit`), `:64` (UPDATE/DELETE abort triggers).
- Tests: `tests/security/test_sec001_lifecycle_authz.py::test_sec001_exact_repro_anonymous_walk_never_reaches_approved`, `::test_sec001_repro_with_a_valid_key_still_cannot_self_assert_reviewer` (+13); e2e `e2e/specs/security-api.spec.js` "SEC-001".
- Fix: `e76f6939022a3225199cb02decd6322e67971aad` (2026-12-15), integrated `5f7cacbc11fe0a73520f092c78865f01991a478d`.
- Regression 2026-12-17: `regression-test_sec001_lifecycle_authz.txt` → 15 passed.
- Residual: principal provisioning/rotation is an owner decision; keys are static config (no expiry). Lifecycle registry persists in SQLite under the data dir.
- Independent review: wrote `tests/security/test_lifecycle_separation.py` without reusing SEC-001 helpers: both surfaces (legacy + `/v1`) walk only with three distinct principals; self-review/self-approval/reviewer-as-approver/identity-mismatch refused; wrong role refused at each step; every transition needs its evidence; refusals (incl. anonymous `AUTH_INVALID`) in the hash chain; audit rows cannot be UPDATEd/DELETEd; no API key appears in audit rows; no auto-advance (APPROVED stays APPROVED; `LIVE`/`BROKER`/backwards refused); no state beyond PAPER_ELIGIBLE → **19/19 pass. Confirmed closed.**

### SEC-002 — High — evidence ids
- Affected/fix: `services/chart_api/lifecycle_guard.py:173` (`EVIDENCE_UNKNOWN`/`EVIDENCE_MISMATCH`), `services/chart_api/security_store.py` (`issue`/`lookup`), validation-report issuers `services/chart_api/routes.py:233`, `services/chart_api/v1/router.py:265`.
- Tests: `tests/security/test_sec002_evidence_registry.py::test_sec002_exact_repro_forged_envelope_id_is_refused`, `::test_sec002_exact_repro_client_asserted_validation_report_is_refused` (+10).
- Fix: `e76f6939022a3225199cb02decd6322e67971aad` (envelopes, approval ids), `321e77c36bd24c0e4c7ffdf15f841ea8a0c73da1` (server-issued validation reports).
- Regression: 12 passed; e2e SEC-002 ✓ (it failed on its precondition in wave 2; the spec has since been given an authenticated author — passes now).
- Residual: anonymous envelope builds still return an envelope (marked `issued:false`, unusable as evidence) — by design.
- Independent review: `test_every_transition_requires_its_evidence` (forged/missing evidence and a dataset-hash mismatch refused at each step, state unchanged) → pass. **Confirmed closed.**

### SEC-003 — High — client trust labels
- Fix: `services/chart_api/security_policy.py:11` (`CLIENT_TRUST_REFUSED`), envelope handlers in `routes.py`.
- Tests: `tests/security/test_sec003_envelope_trust.py::test_sec003_exact_repro_verified_historical_is_refused` (+5); e2e SEC-003.
- Fix commit `e76f6939022a3225199cb02decd6322e67971aad`. Regression: 6 passed; e2e ✓.
- Residual: none while `LIVE_MARKET_DATA_ENABLED=0` (no provider record can exist). Independent review: confirmed by code-read; `/v1/ai/analyze` output trust is never VERIFIED/LIVE (`test_ai2_analysis_is_refused_and_ai_analysis_is_advisory_only`). **Closed.**

### SEC-004 — High — alert-ops fail-open
- Affected: verbatim `upstream/shekar-saham/backend/app/api/alert_ops.py` (`require_api_key` passes when upstream `API_KEY` unset). Fix: `services/chart_api/security_middleware.py:182` (`OpsGuardMiddleware`, `operator`).
- Tests: `tests/security/test_sec004_alert_ops_fail_closed.py::test_sec004_exact_repro_anonymous_with_no_key_configured_is_refused` (+8, incl. path tricks); e2e SEC-004.
- Fix `3b7681e1e17457d65b9e39f216feffb188006421`. Regression: 9 passed; e2e ✓.
- Residual: see SEC-W4-008 (desktop principal holds `operator`). Independent review: route inventory test classifies both ops POSTs as middleware-guarded and hits them anonymously/with a wrong key → refused. **Closed.**

### SEC-005 — Medium — body size
- Fix: `services/chart_api/security_middleware.py:101` (`BodyLimitMiddleware`, 1 MiB default, chunked/lying Content-Length capped).
- Tests: `tests/security/test_sec005_body_limit.py::test_sec005_exact_repro_a_10mb_analysis_body_is_413` (+5); e2e SEC-005.
- Fix `3b7681e1e17457d65b9e39f216feffb188006421`. Regression 6 passed; e2e ✓. Independent: a 1.08 MB body → 413 in 6–76 ms on four routes (`input-limits-1mib-timing.txt`). Residual → SEC-W4-005. **Closed.**

### SEC-006 — Medium — orjson advisories
- Affected: verbatim `upstream/shekar-saham/backend/app/api/strategy_lab.py` (`import orjson`). Fix: `services/chart_api/json_export.py:50` (stdlib encoder), bound in `services/chart_api/app.py:28`; `requirements.txt` without orjson.
- Tests: `tests/security/test_sec006_orjson.py::test_product_requirements_do_not_install_orjson`, `::test_strategy_lab_json_export_works_through_the_shim` (+2).
- Fix `ef4ead61dcb4a410b439dd4c3f932e213cd40dea`; evidence `3a2d0ac03a45e59543c2edc18487f5bf5ed26d78`. Regression 4 passed.
- Independent pip-audit 2.10.1 (2026-12-17, `evidence/2026-12-17/pip-audit.txt`): `requirements.txt` → "No known vulnerabilities found"; installed shared `.venv` (43 pkgs) → the 3 orjson advisories only (orjson 3.11.9 still physically installed, never imported by the service). `requirements-dev.txt` cannot be audited as-is (unpinned `pytest>=9.0.3`).
- Residual: shared venv still contains orjson until the owner rebuilds it. **Closed for the product; residual noted.**

### SEC-007 — control — sanitised errors
- Code: `services/chart_api/app.py:144` (`validation_error_handler` strips input echo) and the generic 500 handler (`unhandled_error_handler`), both since `c0a6ba4ad5838aafef4905d2e3a5c9b671f4fefe`.
- Test: `e2e/specs/security-api.spec.js` "SEC-007 malformed JSON gives a typed 422 without internals". Regression: ✓ (real uvicorn).
- Not a defect; never needed a fix. Residual: SEC-W4-007 (field names before auth). **Control verified.**

### SEC-008 — control — AI2 refusal
- Code: `services/chart_api/ai_analysis.py:40` (`AnalysisDisabled`, code `AI2_DISABLED`), since `6eac61c96d44da0fe982e52e675db0eafd3c7ebc`.
- Tests: e2e "SEC-008 …even with an injection prompt" ✓; independent `tests/security/test_lifecycle_separation.py::test_ai2_analysis_is_refused_and_ai_analysis_is_advisory_only`, `::test_llm_seam_refuses_while_gate_closed`, `::test_gates_are_closed_in_the_running_app`, `::test_no_outbound_client_or_socket_is_created_by_ai_and_analysis_routes` (patches `httpx.Client/AsyncClient.__init__`, `socket.create_connection`, `socket.socket.connect(_ex)`, `urllib.request.urlopen`, `http.client.HTTPConnection.connect`; drives narrate, analyze, orchestrate, design, research/run synthetic+real, chart analysis → zero attempts), `::test_no_service_module_imports_a_network_or_llm_client` (AST scan of `services/**`: no httpx/requests/aiohttp/urllib3/urllib.request/http.client/socket/openai/anthropic/… imports) → all pass.
- Residual: prompt-injection resistance of a future LLM path is Unverified (no provider exists) — requirements in `docs/ai/AI_PROVIDER_REQUIREMENTS.md`. **Control verified.**

### SEC-009 — Medium — writes into upstream
- Fix: `services/chart_api/data_dir.py:26` (`CHART_DATA_DIR` > `RADAR_DATA_DIR` > `<repo>/var`, refuses a dir inside the snapshot).
- Tests: `tests/security/test_sec009_runtime_data_dir.py::test_sec009_default_run_leaves_the_upstream_tree_untouched` (+2). Fix `ef4ead61dcb4a410b439dd4c3f932e213cd40dea`. Regression 3 passed. Charter `scripts/verify_import.py` ok=True (see report). **Closed.**

### SEC-010 — Low — API docs exposure
- Fix: `services/chart_api/app.py:91` (`CHART_API_DOCS` opt-in). Fix commit `3b7681e1e17457d65b9e39f216feffb188006421`.
- Test: none existed — wave 4 added `tests/security/test_sec010_docs_opt_in.py::test_docs_ui_is_off_by_default`, `::test_docs_ui_only_with_explicit_opt_in`, `::test_openapi_contract_stays_public_by_decision` → 3 passed.
- `/openapi.json`: Open by decision (published contract). **`/docs` closed; `/openapi.json` accepted risk.**

### SEC-011 — Low — CSP
- Fix: `apps/web/build.mjs:55` (`contentSecurityPolicy`, hash-only, no `unsafe-inline`/`unsafe-eval`), API `services/chart_api/security_middleware.py:73` (`SecurityHeadersMiddleware`). Fix `2b0a58484eaa38e79ec66524b9f0d01318cc9280`.
- Tests: `tests/security/test_rate_limit_and_headers.py::test_the_web_build_has_a_hash_based_csp_without_unsafe_inline`, `::test_security_headers_on_api_responses`, `::test_error_responses_carry_the_headers_too`; e2e `e2e/specs/csp-security-web.spec.js` CSP-01 (boots + paints, zero violations), CSP-02 (injected inline script refused) — both ✓ in Chromium 2026-12-17.
- Residual: SEC-W4-004 (`frame-ancestors` not expressible in a meta CSP). Desktop shell serves its own CSP header (`apps/desktop/src/protocol.js`). **Closed with residual.**

### SEC-012 — Low — CSV import cap — **Open**
- Affected: `apps/web/src/app.js:1983` (`import-input` handler reads the whole file via `readText`, no `file.size` check — the drawings import next to it does have `DRAWINGS_IMPORT_MAX_BYTES`), `packages/chart-core/src/data/adapter.js:107` (`CsvImportAdapter`, no row cap).
- Reason open: web-app ownership (A3a); not fixed by any wave; no test. Recommended: reuse the drawings-import pattern (size cap before read + row cap in the adapter) and a Playwright test with an oversized file.

### SEC-013 — Medium — package/workspace provenance — **Open, Owner-gated**
- Affected: `packages/chart-core/src/indicator-package.js:31` (`LIMITS` validation only), workspace import (`apps/web/src/workspace-io.js` in A3 branches), and server-side `/api/v10/user-indicators/import` (now author-guarded by SEC-W4-002 but still unsigned).
- Reason open: needs the owner's signing model (key custody, who signs, what is trusted). Residual: an author can import any package that passes validation; packages run only through the whitelisted op set (no eval).

### SEC-014 — Info — vendored chart library audit — **Open (Info)**
- `apps/web/vendor/lightweight-charts.standalone.production.js` = `upstream/shekar-saham/frontend/vendor/…` (sha256 `46fc69534ec098f095bbcd1d9a26d693d39a8b9eeff7343536765b3dd28c2bdf`, v4.2.0 per its header). Not visible to npm audit (no manifest). No advisory lookup performed for this exact build. Licensing in `docs/legal/LICENSE_AUDIT.md`.

### SEC-015 — Medium — rate limiting
- Fix: `services/chart_api/rate_limit.py:88`, `services/chart_api/security_middleware.py:153`. Fix `3b7681e1e17457d65b9e39f216feffb188006421`.
- Tests: `tests/security/test_rate_limit_and_headers.py::test_mutating_and_ai_routes_are_rate_limited_per_caller` (+4 rate tests). Regression 11 passed.
- Residual: in-process buckets (multi-worker needs a shared store); behind a proxy all clients share the proxy IP (no `X-Forwarded-For` trust by design). **Closed with residual.**

### SEC-016 — High — `/v1/ai/*` authz
- Fix: `services/chart_api/ai_authz.py:142` (`require_ai_role`), wired per route in `services/ai_brain/api.py` (e.g. `:149` kill switch `guard("operator")`). Fix `38bdad9850f8f58b86bff7e5a7a088b1252020d3`, integrated `8f6904905e31dcd38ba7599e0c43f7067bb5892f`.
- Tests: `tests/security/test_sec016_ai_routes_authz.py::test_repro_anonymous_kill_switch_release_is_refused`, `::test_repro_anonymous_or_self_approval_of_a_candidate_is_refused` (+44). Regression 46 passed.
- Residual: `predictions/{pid}/mature` trusts caller bars (any author); designer candidates in-process memory.
- Independent review: `test_ai_approval_does_not_create_or_advance_a_lifecycle_record` (machine principal refused `HUMAN_APPROVAL_REQUIRED`; human approval yields `approved_for_lifecycle_entry` only — no lifecycle record on either surface, registry unchanged) → pass. **Confirmed closed.**

### SEC-W4-001 — High — unauthenticated upstream strategy version registry (new) — **Fixed**
- Affected: `services/chart_api/app.py:52-63` mounts verbatim `app.api.strategy_lab`; `upstream/shekar-saham/backend/app/api/strategy_lab.py:1044-1081` (`register_version`, `promote_version`), `upstream/shekar-saham/backend/app/services/strategy_lab_service.py:432` (`register(... approve ...)` sets `APPROVED` from the body flag; no author identity).
- Repro (before fix, `evidence/2026-12-17/SEC-W4-001_002_repro_before_fix.txt`): anonymous `POST /api/v10/strategylab/versions {"approve":true}` → 200 `status:"APPROVED"`; `POST …/versions/v0001-…/promote` → 200 `status:"PROMOTED"` ("paper forward test" authorisation) — a parallel, ungoverned approval path beside SEC-001.
- Fix: `services/chart_api/security_middleware.py:212` (`MigratedMutationGuardMiddleware`) wired at `services/chart_api/app.py:220`: every mutating request under `/api/v10/strategylab/versions` → 403 `LIFECYCLE_GOVERNED` for everyone (the upstream registry cannot record an author, so separation is impossible there; the governed path is `/v1/lifecycle`); `GET /versions` stays open; refusal audited (`migrated:strategylab-versions`). Upstream files untouched.
- Tests: `tests/security/test_route_authz_inventory.py::test_sec_w4_001_exact_repro_anonymous_self_approval_and_promotion_is_refused`, `::test_sec_w4_001_no_key_or_role_reopens_the_registry`, `::test_sec_w4_001_path_tricks_do_not_bypass`, `::test_sec_w4_001_refusals_are_in_the_audit_trail`. Red check with the middleware removed: 8 failed (`evidence/2026-12-17/SEC-W4-001_002_red_check_without_guard.txt`); with it: 13 passed.
- Fix commit `c41aaf1ac1d9915c246a027f75e9b325542c17ef` (local branch only).
- Residual: no client in this repo used the route (grep of `apps/`, `tests/`, `e2e/`); upstream's own tests use `app.main`, unaffected. Feature loss: the upstream version registry is unavailable through chart_api by design.

### SEC-W4-002 — Medium — unauthenticated user-indicator mutations (new) — **Fixed**
- Affected: `upstream/shekar-saham/backend/app/api/user_indicator_api.py:150` (`install_indicator`, body `author` recorded as is), `:203` import, `:238` uninstall, `:254`/`:268` enable/disable — shared server state for every caller.
- Repro: anonymous install with `"author":"owner"` → 200, listed with `author: owner`.
- Fix: same middleware — `author` principal required (401 unconfigured/missing key, 403 wrong role); `POST /validate` stays open (compile only); accepted and refused attempts audited (`migrated:user-indicators`).
- Tests: `::test_sec_w4_002_exact_repro_anonymous_install_with_claimed_author_is_refused`, `::test_sec_w4_002_author_role_required_and_audited`, `::test_sec_w4_002_validate_stays_open`. Fix `c41aaf1ac1d9915c246a027f75e9b325542c17ef`.
- Residual: the body `author` field is still stored verbatim by upstream (now only an authenticated author can set it); unsigned packages → SEC-013.

### Route-authorization inventory (wave 4, guards against regressions)
`tests/security/test_route_authz_inventory.py` enumerates the **full** app (all routers incl. the ten migrated upstream routers; 56 mutating routes) and fails when a POST/PUT/PATCH/DELETE route is neither (a) guarded by an auth dependency (`require_ai_role`, `require_author`, `require_api_key`; 19 routes, of which the 2 alert-ops POSTs are also middleware-guarded), (b) handler-guarded by `lifecycle_guard` (6 listed), (c) middleware-guarded (9 listed), nor (d) listed in `OPEN_PURE` with a reason (24 routes: pure computation over the body or seeded synthetic data, no state change — code-read). It then calls every guarded route anonymously (no keys configured) and with missing/wrong keys (keys configured) against the real app and requires 401/403/503. Stale list entries also fail.

### SEC-W4-003 — Medium — desktop build toolchain advisories — **Open**
- `apps/desktop` `npm audit` (dev included): 13 (12 moderate, 1 high) — `tar` (high; GHSA-3wwj-8j6r-q339 and 14 more), `glob`, `minimatch`, `semver`, `@electron/asar`, `app-builder-lib`, `electron-builder`, … `npm audit --omit=dev`: 0 (runtime). Electron 45.7.0 itself: no advisory reported.
- Reason open: `apps/desktop/**` is A7's scope; build-time exposure only (archives extracted during packaging come from the Electron release download). Suggested: `npm audit fix` (non-breaking for `tar`, `rimraf`, `temp`); the reported "fix" for electron-builder is a semver-major downgrade to 24.13.3 — do not apply blindly.

### SEC-W4-004 — Low — clickjacking on static web hosting — **Open**
- `apps/web/build.mjs:55-70`: CSP is injected as `<meta http-equiv>`; browsers ignore `frame-ancestors` (and `X-Frame-Options` cannot be set) in meta. API responses already send `frame-ancestors 'none'` + `X-Frame-Options: DENY`; the desktop shell sets headers itself. Needs a hosting header config (owner deployment decision). Impact limited: the web app holds no session cookie; the API key is in sessionStorage.

### SEC-W4-005 — Low — schema-level input bounds — **Open**
- OpenAPI scan (`input-limits-openapi-scan.txt`): 225 string/array fields without `maxLength`/`maxItems` on 26 routes (largest: `/v1/ai/explain`, `/v1/ai/why` with 79 each). Effective bound = 1 MiB body (SEC-005) + rate limits (SEC-015). Timing: anonymous 0.94 MB / 10 500 bars `SMA(500)` compute 1.13 s, RSI 0.28 s (`input-limits-1mib-timing.txt`) — with 60-burst/120-per-minute per IP this is bounded but not free. Recommended: explicit `max_length` on bar arrays (e.g. ≤ 50 000) and on free-text fields.

### SEC-W4-006 — Low — Android storage config — **Open (Android Blocked)**
- `apps/android/android/app/src/main/res/xml/file_paths.xml`: `<external-path name="my_images" path="." />` (Capacitor template default; provider not exported; no plugin issues grants today). `AndroidManifest.xml`: `allowBackup="false"` but no `android:dataExtractionRules` (Android 12+). Not device-verified (no SDK/device). Positive: cleartext off, `network_security_config` system anchors only, `webContentsDebuggingEnabled:false`, `allowNavigation: []`, `allowMixedContent:false`.

### SEC-W4-007 — Info — body validated before auth on legacy lifecycle routes
- `services/chart_api/routes.py` lifecycle handlers have no auth dependency; pydantic validation runs first, so an anonymous malformed body gets a 422 listing field names before the guard's 401/503. The same schema is in the public `/openapi.json`. Accepted.

### SEC-W4-008 — Info — desktop principal holds `operator`
- `apps/desktop/src/sidecar.js:70-78` (roles `author`, `operator`, kind `machine`); the app protocol proxy adds the per-launch key to every `/v1/`, `/api/` request from the renderer (`apps/desktop/src/protocol.js:101-140`). Any code running in the renderer can call alert-ops dispatch/kill-switch and engage the AI kill switch (release needs a human — governor). Mitigated by the hash-only CSP, sandbox, context isolation, deny-all permissions; no external delivery while `EXTERNAL_NOTIFICATIONS_ENABLED=0`. Suggest dropping `operator` unless a desktop UI needs it (A7).

## 3. Independent review — other areas (read-only unless stated)

| Area | Result | Evidence |
|---|---|---|
| AuthZ on every route | 56 mutating routes classified; 2 holes found and fixed (SEC-W4-001/002) | `test_route_authz_inventory.py` 13/13 |
| Author/reviewer/approver separation, self-approval, evidence per transition, audit refusals, no auto-promotion, AI advisory-only, AI-2 disabled, no LLM network path with gates 0 | All hold | `test_lifecycle_separation.py` 19/19 |
| Input limits | Body cap + rate limit effective; schema bounds sparse | SEC-W4-005 |
| CSP / CORS | API headers on every response incl. errors; CORS allowlist, `*` is a startup error, credentials off; web hash-only CSP | `test_rate_limit_and_headers.py`, e2e CSP-01/02 |
| Electron hardening | `contextIsolation:true`, `sandbox:true`, `nodeIntegration*:false`, `webSecurity:true`, `webviewTag:false`, frozen webPreferences; `will-navigate`/`will-frame-navigate`/`will-redirect` guards, `setWindowOpenHandler` deny, https-only `openExternal`, deny-all permission handlers; IPC allowlist of 5 channels with schemas and top-frame `app://radar` sender check; API key kept in main process; fuses + asar in builder config. Tested with a fake Electron only (29/29); not run in a real Electron/Windows here | `desktop-electron-hardening-tests.txt` |
| Android config | see SEC-W4-006 | code-read |
| Secrets in repo | 0 hits for 10 high-signal patterns in tracked files (incl. upstream) and 0 in full history; no tracked env/key files | `secret-scan.txt` |
| Dependencies | npm `--omit=dev`: 0 everywhere (apps/web, apps/desktop, apps/android, e2e; chart-core has no deps/lockfile); dev: desktop 13 (SEC-W4-003). pip-audit: product reqs clean; venv orjson residual | `npm-audit.txt`, `pip-audit.txt`, `pip-freeze.txt` |
| Web DOM sinks | no `innerHTML`/`insertAdjacentHTML`/`eval`/`new Function` in `apps/web/src`, `packages/chart-core/src`, `apps/desktop/src`; API key in sessionStorage only | grep |
