# Security fixes — wave 2 (Agent 8, branch `agent8/security`, base ad17914, 2026-12-15)

Status words follow the charter: **Implemented** (code exists) / **Tested** (regression test passes in this worktree) / **CI verified** (not available — no push) / **Browser-device verified** (real Chromium in this sandbox only). Nothing here is CI verified.

Findings and their IDs come from `docs/security/THREAT_MODEL.md` (Agent 6). Each fix has a regression test under `tests/security/` that drives the real FastAPI app.

## Operator configuration (new)

| Variable | Default | Meaning |
|---|---|---|
| `CHART_API_PRINCIPALS` | unset | JSON list `[{"id","roles","key","kind"?}]`; roles ⊆ {author, reviewer, approver, operator}; key ≥ 16 chars; `kind` human (default) or machine |
| `CHART_API_PRINCIPALS_FILE` | unset | path to the same JSON (used when the env var is unset) |
| `CHART_API_KEY(S)` | unset | legacy keys → principal `key-<sha256[:8]>`, roles author+operator only (can never review/approve) |
| (client) `X-API-Key` header | — | per-principal key on every guarded lifecycle and `/v1/ai/*` route (OpenAPI `ApiKeyAuth`) |
| `CHART_DATA_DIR` | `<repo>/var` | runtime sqlite/cache dir; falls back to `RADAR_DATA_DIR`; refused if inside `upstream/shekar-saham` |
| `CHART_LIFECYCLE_DB`, `CHART_SECURITY_DB` | in data dir | explicit store paths |
| `CHART_MAX_BODY_BYTES` | 1048576 | request body cap (413 above) |
| `CHART_RATE_LIMIT_PER_MINUTE` / `_BURST` | 120 / 60 | mutating routes, per principal or IP |
| `CHART_AI_RATE_LIMIT_PER_MINUTE` / `_BURST` | general values if set, else 30 / 10 | `/v1/ai/*`, `/api/v10/chart/analysis` |
| `CHART_CORS_ORIGINS` | `http://localhost:5173` | explicit http(s) origins only; `*` is a startup error |
| `CHART_API_DOCS` | 0 | `/docs` Swagger UI opt-in (SEC-010) |
| `RADAR_CSP_CONNECT_SRC` (build) | `http://127.0.0.1:8000 http://localhost:8000` | extra `connect-src` origins for the web build CSP |

No secret is committed; tests generate throwaway keys.

## SEC-001 (Critical) — lifecycle identity — Implemented + Tested

Verified against the exact repro: Agent 4's wave-1 key check already refused the *anonymous* walk (503/401), but **any valid key could still name any reviewer/approver** (`tests/security/test_sec001_lifecycle_authz.py::test_sec001_repro_with_a_valid_key_still_cannot_self_assert_reviewer` reproduces that variant). Fix:

- `services/chart_api/auth.py` — keys → `Principal(id, roles, kind)`; constant-time compare against every key; malformed config fails closed (503).
- `services/chart_api/lifecycle_guard.py` — all lifecycle mutations (legacy `/api/v10/chart/lifecycle*` and `/v1/lifecycle*`) go through it:
  - author := principal at create; body `author`/`actor` recorded only as `claimed_actor`;
  - VALIDATED/BACKTESTED: `author` role **and** the strategy's author;
  - REVIEWED: `reviewer` role, reviewer ≠ author (`SELF_REVIEW_REFUSED`), body `review.reviewer` must equal the principal (`IDENTITY_MISMATCH`);
  - APPROVED: `approver` role, ≠ author (`SELF_APPROVAL_REFUSED`), ≠ the principal that reviewed (`DISTINCT_APPROVER_REQUIRED`), body `approval.approver` must equal the principal; server mints the approval id;
  - PAPER_ELIGIBLE: `approver` role, ≠ author, approval id must be the one issued for this strategy;
  - state-machine refusals (`SKIP_REFUSED`, `BACKWARDS`, `HUMAN_REQUIRED`, …) are checked before roles, with the same codes as before; the domain module `lifecycle.py` still enforces its own rules underneath.
- `services/chart_api/security_store.py` — `audit_log`: one row per attempt (accepted/refused, including failed authentication), principal id + roles + claimed name, never the key; `hash = sha256(prev_hash ‖ canonical row)`; SQLite triggers abort UPDATE/DELETE; `verify_chain()`. Read via `GET /api/v10/chart/lifecycle/{id}/audit`.
- v1 errors gained `FORBIDDEN` (403) and `RATE_LIMITED` (429) — **the published contract snapshot needs regeneration** (`python -m services.chart_api.export_v1_contract`; it was already stale at ad17914).

Tests: 15 in `test_sec001_lifecycle_authz.py`.

## SEC-002 (High) — evidence ids — Implemented + Tested

- Envelopes built by an authenticated `author` principal are recorded in `issued_evidence` (`issued: true` in the response); anonymous builds still work but are not evidence (`issued: false`).
- BACKTESTED: envelope id must be issued (`EVIDENCE_UNKNOWN`), for this strategy and with the same dataset hash (`EVIDENCE_MISMATCH`).
- PAPER_ELIGIBLE: approval id must be the server-minted one for this strategy.
- VALIDATED (remainder, closed 2026-12-16): `POST /v1/lifecycle/{sid}/validation-report` and `POST /api/v10/chart/lifecycle/{sid}/validation-report` (strategy author only) compile the submitted RSL-1 source with the upstream compiler (`app.engines.strategy_dsl` via `validate_rsl`; parse/compile only, never executed) and store the report as issued evidence kind `validation_report`. VALIDATED requires `evidence.validation_report.id` issued for *that* strategy (`EVIDENCE_UNKNOWN` / `EVIDENCE_MISMATCH`), and the transition uses the issued report's `blocking_problems`/`checks`, never the body's (a failing compile → `VALIDATION_FAILED`). Issue attempts are audited (`validation-report`).
- Fixtures updated (no assertion changed): `tests/product/test_product_routes.py::walk_to`, `tests/product/test_api_v1_contract.py` (VALIDATED step), `tests/security/test_sec001/002` helpers via `tests/security/conftest.py::validation_report`.

Tests: 12 in `test_sec002_evidence_registry.py` (7 + 5 for validation reports incl. the exact repro `{"id":"forged","blocking_problems":[]}`).

## SEC-016 (High, new) — anonymous mutating `/v1/ai/*` routes — Implemented + Tested

Repro (base 0162231, no key configured): anonymous `POST /v1/ai/kill-switch {"engaged":false,"actor":"owner"}` released the AI kill switch naming a human; `POST /v1/ai/strategy/candidates/{cid}/decision {"decision":"approve","actor":"anyone"}` approved a candidate (an author could approve their own); `POST /v1/ai/memory/lessons/{id}/curate {"actor":"owner"}` curated a lesson; orchestrate / research/run / design / predictions / mature wrote into the hash-chained research memory.

Fix — `services/chart_api/ai_authz.py`, wired into `services/ai_brain/api.py`:
- `APIKeyHeader` (`X-API-Key`, OpenAPI scheme `ApiKeyAuth`) + `require_ai_role(role)` dependency (`guard(role)`, scope `function`) on 12 routes (`ROLE_OF`); open: GETs + analyze/explain/why/strategy/validate (pure computation, AI rate-limit bucket).
- Refusals in the v1 envelope: unconfigured → 401 `AUTH_INVALID` (`ai_code` `AUTH_NOT_CONFIGURED`); bad/missing key → 401 (`AUTH_INVALID`); role → 403 `FORBIDDEN` (`ROLE_REQUIRED`, `required_role`).
- Identity binding: principal is the actor. Body `actor` optional; must match on kill-switch/decision/curate (`IDENTITY_MISMATCH`), claim-only on orchestrate/design/research. `actor_kind` can only downgrade to machine; machine principals stay machine, so the governor's human-only rules hold (`HUMAN_ONLY`, `HUMAN_APPROVAL_REQUIRED`).
- Separation of duties: backtest only by the candidate's author (`NOT_CANDIDATE_AUTHOR`); review not by an originator (`SELF_REVIEW_REFUSED`); decision not by an originator (`SELF_APPROVAL_REFUSED`) nor the reviewer (`DISTINCT_APPROVER_REQUIRED`); curation not by the proposer (`SELF_CURATION_REFUSED`). Originators = authors along the candidate's `parent_id` chain (`originators()`), so research-loop variants count as the runner's work; candidates now store `parent_id` (one-line change in `strategy_designer.py`). Lessons proposed by the research loop are recorded as issued evidence kind `ai_lesson_origin` for the principal who ran it.
- Audit: every attempt → hash-chained `audit_log` row, action `ai:<route>`, outcome, code (`ai_code`), principal, claimed actor.
- `tests/ai/conftest.py` supplies test keys only (principals `qa` author+operator, `owner` reviewer+approver+operator, `bot` machine); no tests/ai assertion changed.
- CORS now also exposes `Retry-After` (429) to browser clients.

Tests: 46 in `tests/security/test_sec016_ai_routes_authz.py` (route inventory, fail-closed per route, 401/403 per route, exact repros, SoD, governor human-only with machine principal, audit rows, OpenAPI scheme).
Residual: `predictions/{pid}/mature` derives the outcome from caller-supplied bars (any author may mature any prediction); outcome trust stays `SYNTHETIC_OR_PAPER`. Designer candidates remain in-process memory (lost on restart).

## SEC-003 (High) — client trust labels — Implemented + Tested

`services/chart_api/security_policy.py`: envelopes over client bars are always `SYNTHETIC_OR_PAPER`, `verified=False` (no provider record can exist while `LIVE_MARKET_DATA_ENABLED=0`). `verified:true` → 422 `TRUST_CONTRADICTION` (existing code kept, existing test unchanged); any other client `trust_level` (HISTORICAL, LIVE, USER_IMPORTED, …) → 422 `CLIENT_TRUST_REFUSED`. Applies to `/backtest/envelope` and `/backtest/envelope/verify`. `backtest_envelope.build_envelope` itself is unchanged.

Tests: 6 in `test_sec003_envelope_trust.py`.

## SEC-004 (High) — alert-ops fail-open — Implemented + Tested

`OpsGuardMiddleware` (`services/chart_api/security_middleware.py`) runs before the migrated router: every `/api/alerts/ops/*` request except `GET /api/alerts/ops/status` needs an `operator` principal. Unconfigured ⇒ 401, wrong key ⇒ 401, wrong role ⇒ 403. Paths are normalised (duplicate slashes, case, trailing slash). The verbatim upstream module is untouched.

Tests: 9 in `test_sec004_alert_ops_fail_closed.py`.

## SEC-005 (Medium) — body size — Implemented + Tested

`BodyLimitMiddleware`: declared `Content-Length` over the cap → 413 without reading; otherwise reads up to the cap and replays, so chunked or understated bodies are also refused before the app parses them. v1 paths get the v1 refusal envelope (`PAYLOAD_TOO_LARGE`).

Tests: 6 in `test_sec005_body_limit.py`.

## SEC-006 (Medium) — orjson advisories — Implemented + Tested

orjson **is** needed by the verbatim upstream `app/api/strategy_lab.py` (`import orjson`, three `orjson.dumps` export calls) and cannot be edited there. No fixed release exists (pip index: latest 3.13.0, recorded as still affected by upstream's SEC-01 note). Upstream shekar-saham removed it in 3808ef8; this repo reuses that exact stdlib encoder (`services/chart_api/json_export.py`, port of `app/core/json_export.py`) and binds it as `orjson` before routers import. Product `requirements.txt` = upstream pins minus orjson; `requirements-dev.txt` now includes it instead of the upstream file.

pip-audit (2.10.1): product requirements → "No known vulnerabilities found"; installed set minus orjson (42 pkgs) → same; upstream pins (comparison) → the 3 orjson findings. Output: `docs/security/evidence/pip-audit-wave2.txt`, freeze: `pip-freeze-wave2.txt`.

Tests: 4 in `test_sec006_orjson.py` (incl. a real `/api/v10/strategylab/walkforward/export` JSON call through the shim).

## SEC-009 (Medium) — writes into upstream — Implemented + Tested

`services/chart_api/data_dir.py` resolves `CHART_DATA_DIR` > `RADAR_DATA_DIR` > `<repo>/var` and exports it as `RADAR_DATA_DIR` before any upstream import (the migrated config reads it once at import). `var/` is gitignored. Lifecycle store default moved from `~/.radar-chart` to the same dir (shared-home collisions between worktrees also disappear).

Test: a fresh interpreter with `RADAR_DATA_DIR`/`CHART_DATA_DIR` removed imports the app, hits `/health`, `/api/v10/chartpro/TEST`, `/api/alerts/ops/status`, `/api/alerts/inbox`; sha256 of every file under `upstream/shekar-saham` is identical before/after; `scripts/verify_import.py` prints `ok=True`.

## Rate limiting (SEC-015, new) — Implemented + Tested

`services/chart_api/rate_limit.py` + `RateLimitMiddleware`: token bucket per principal (resolved key) or client IP; junk keys fall back to the IP bucket. Scope: POST/PUT/PATCH/DELETE everywhere, all methods on AI routes. 429 + `Retry-After`. Limitations: in-process memory (multi-worker deployments need a shared store); behind a reverse proxy the client IP is the proxy's (no `X-Forwarded-For` trust by design).
The root `conftest.py` raises the ceiling for the general suites (thousands of requests from one synthetic client); `tests/security` sets tight limits and asserts 429.

## Security headers / CSP / CORS (SEC-010, SEC-011) — Implemented + Tested; CSP Browser-device verified (sandbox Chromium)

- API: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` on every response incl. 401/413/429 (not on opt-in `/docs`).
- CORS stays an explicit allowlist, credentials off; `*` or a non-origin value aborts startup.
- Web build (`apps/web/build.mjs`): CSP meta tag with sha256 hashes of each inline script and of the attribution `<style>` that lightweight-charts v4.2.0 injects (found by the real-browser run: `style-src-elem` violation before the hash was added). No `unsafe-inline` / `unsafe-eval`.
- `e2e/specs/csp-security-web.spec.js`: CSP-01 app boots and paints (non-flat canvas pixels) with zero violations; CSP-02 an injected inline script does not run and raises a `script-src` violation.
- Integration note: wave-2 A3b panels (`panels.css`, `panel-dom.js`) were not on this base. If they inject `<style>` elements or `style="…"` attributes, CSP-01 will report it at integration; the fix is a stylesheet file, not `unsafe-inline`.

## Not fixed (Open)

| ID | Reason |
|---|---|
| SEC-010 (`/openapi.json`) | intentionally public: it is the published v1 contract |
| SEC-012 CSV import cap | web app ownership (A3a) |
| SEC-013 package signing | needs an owner decision on the signing/provenance model |
| SEC-014 vendored LWC audit | no package manifest for the vendored file |
