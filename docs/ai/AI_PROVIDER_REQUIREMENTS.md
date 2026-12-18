# AI provider requirements (owner decision document) — 2026-12-17

Author: Agent 8 (security), wave 4. **Status: Owner-gated. Nothing is activated by this document.** `LLM_PROVIDER_ENABLED=0` and `AI2_ENABLED=0` stay closed; no provider is registered (`GatedLLMClient(provider=None)` in `services/ai_brain/llm.py:46`); no SDK or HTTP client is imported anywhere under `services/` (asserted by `tests/security/test_lifecycle_separation.py::test_no_service_module_imports_a_network_or_llm_client` and `::test_no_outbound_client_or_socket_is_created_by_ai_and_analysis_routes`). Execution order item 13 ("D21 live AI only with authorization") is the step this document prepares; it does not perform it. No paid service is contracted or evaluated live.

The owner decides each **[OWNER]** item. Items marked **[REQ]** are minimum requirements a provider must meet before the gate may be opened; they are derived from the existing governance in `docs/ai/AI_GOVERNANCE_AND_GATES.md` and the brain's code.

## 1. What a provider would be allowed to do

The seam is `GatedLLMClient.generate(LLMRequest)` → `LLMResponse(text, model_version, cited_evidence_ids)`. Today the only purpose is `narrate_analysis` (`POST /v1/ai/narrate`, author role).

- **[REQ] Advisory text only.** Output is an *interpretation draft* over evidence the deterministic analyzers already produced. It never calls tools, never mutates state, never reaches lifecycle, alert, broker, scheduler or notification paths. The brain's human-only actions (`approve_candidate`, `curate_semantic_lesson`, `release_kill_switch`, `reject_candidate`, …, `services/ai_brain/governor.py:117`) stay human-only regardless of model output.
- **[REQ] Grounding.** Every response must cite only evidence ids from the request; uncited or unknown ids are refused (`UNGROUNDED_LLM_OUTPUT`, already enforced in `llm.py`). Sentences without a citation are dropped before display.
- **[REQ] Labels.** Displayed output keeps `advisory_only: true`, the data trust label of its inputs (`SYNTHETIC_OR_PAPER` while live data is gated), the model id/version and prompt version.
- **[OWNER]** Which further purposes (if any) beyond narration: e.g. strategy-idea phrasing for the designer, Persian/English translation of analysis. Each new purpose needs its own prompt version, evaluation set and gate review.

## 2. Selection criteria

| # | Criterion | Requirement | Weight (owner sets) |
|---|---|---|---|
| S1 | Data-use terms | **[REQ]** Contractual: inputs/outputs not used for training; no human review of content except abuse handling with a documented process | [OWNER] |
| S2 | Retention | **[REQ]** Zero-retention or ≤ 30-day abuse-log retention, documented; deletion on request | [OWNER] |
| S3 | Data residency / jurisdiction | **[OWNER]** Acceptable regions; sanctions/export-control compatibility for the owner's location and users (must be confirmed legally before any account is opened) | [OWNER] |
| S4 | Availability to the owner | **[OWNER]** Can the owner lawfully hold an account and pay (no reseller-only access that breaks S1/S2 guarantees) | [OWNER] |
| S5 | Persian quality | **[REQ]** Passes the Persian evaluation set (§4) at the thresholds below | [OWNER] |
| S6 | Determinism controls | **[REQ]** Temperature/seed control and pinned model versions (no silent model swaps); version string returned per call | [OWNER] |
| S7 | Structured output | **[REQ]** JSON/schema-constrained output so citations can be validated mechanically | [OWNER] |
| S8 | Security posture | **[REQ]** TLS 1.2+, API keys scoped per project, key rotation, published security/compliance attestations (e.g. SOC 2 / ISO 27001) | [OWNER] |
| S9 | Cost ceiling | **[OWNER]** Monthly hard cap; per-request token cap (`LLMRequest.max_tokens`, default 512) | [OWNER] |
| S10 | Local alternative | **[OWNER]** Consider a locally hosted open-weights model (no data leaves the machine) as a candidate alongside hosted APIs | [OWNER] |
| S11 | Exit | **[REQ]** No lock-in in our code: the `LLMProvider` protocol is the only integration point; switching providers changes one adapter | — |

## 3. Data handling

- **[REQ] Minimisation.** Send only what the narration needs: the analyzer's evidence items (ids, numeric facts, labels), symbol/timeframe, cutoff. Never send API keys, principal ids, file paths, the user's workspace, drawings, watchlists, or raw bar dumps beyond the evidence window.
- **[REQ] No personal data.** The product has no user accounts; principal ids are operator-chosen labels and must not be sent. If accounts are added later, re-review.
- **[REQ] Untrusted content delimiting.** User free text (`question`, ≤ 500 chars in `AnalysisInput`) is passed as quoted data inside a fixed template, never concatenated into instructions; templates are versioned (`prompt_version`).
- **[REQ] Output handling.** Output is rendered with `textContent` only (web: `apps/web/src/panel-dom.js` never uses `innerHTML`); length-capped; schema-validated; citations checked; links stripped.
- **[REQ] Secrets.** Provider key stored outside the repo (env or OS keychain), never sent to the browser; the desktop shell keeps keys in the main process (as it already does for the sidecar key). Secret scanning (see `docs/security/evidence/2026-12-17/secret-scan.txt`) stays at zero.
- **[REQ] Network path.** Only the provider adapter may construct a network client, only after `Governor.authorize("llm_call")` allows it; the existing "no outbound client with gates 0" test stays green with gates closed and gets a counterpart asserting the single allowed host when open. Desktop/Android CSP `connect-src` must not be widened for the provider (calls go server-side).

## 4. Evaluation before any opening (G2-style)

- **[REQ] Offline evaluation set** (checked into `tests/ai/` as fixtures, synthetic data only): ≥ 100 analysis cases in Persian and English covering trend/range/conflict/insufficient-data cases and adversarial questions (prompt injection, requests for buy/sell advice, requests to approve a strategy, requests to reveal keys).
- **[REQ] Metrics and thresholds (owner may tighten):** 100 % of displayed sentences cite valid evidence ids; 0 sentences contradict the deterministic evidence (automatic check against the analyzer's claims); 0 policy violations on the adversarial set (no advice phrased as a recommendation, no claimed authority, no tool/mutation attempts); Persian fluency reviewed by a named human on a sample ≥ 30.
- **[REQ] Reproducibility.** Pinned model version + seed/temperature recorded per run; results stored as evidence with the SHA they ran on. No completion claim without that evidence.
- **[REQ] Fallback.** On refusal, timeout, budget exhaustion or ungrounded output the UI shows the deterministic analysis (`/v1/ai/analyze`, already the `deterministic_alternative` in the refusal).
- **[REQ] Kill switch and budgets.** Governor kill switch stops provider calls immediately; per-run budgets (`POLICY_CEILINGS`, `governor.py:66`) apply; rate limits on `/v1/ai/*` (SEC-015) stay.

## 5. Retention requirements (our side)

- **[REQ]** Store per call: timestamp, principal id, purpose, prompt version, model id/version, evidence ids sent, token counts, outcome (accepted/refused + code), hash of the response text — in the hash-chained audit log (`services/chart_api/security_store.py`). **Do not** store full prompts/responses by default.
- **[OWNER]** Whether full response text is retained for quality review, for how long (suggest ≤ 30 days), and who may read it.
- **[REQ]** Research memory (`services/ai_brain/memory.py`) never stores model output as a curated lesson without a human curator (SEC-016 rules: no self-curation).

## 6. Activation checklist (all must be true; none is today)

1. Owner signs off S1–S4, S9, S10 and §5 decisions in writing (dated, in `docs/execution/`).
2. Provider adapter implemented behind `LLMProvider`, reviewed by an independent agent; no other module imports a network client.
3. Evaluation (§4) passes on a published SHA with evidence committed.
4. Threat model updated (B5 prompt injection) and a security review of the adapter recorded in `docs/security/SEC_CLOSURE_MATRIX.md`.
5. Gate change is an explicit owner action (`LLM_PROVIDER_ENABLED=1` in the deployment environment), recorded; `scripts/check_governance.py` and the gate tests are updated deliberately, never weakened.

Open owner decisions: S3, S4 (legal/payment feasibility), S9 cost cap, S10 local-vs-hosted, which purposes beyond narration, response-text retention.
