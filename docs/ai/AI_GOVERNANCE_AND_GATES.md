# AI Governance and Gates

## Gates (all closed; `services/chart_api/governance.py`, checked by `scripts/check_governance.py`)
| Gate | Effect on the brain while 0 | Refusal (`error.detail.ai_code`, v1 code) |
|---|---|---|
| LLM_PROVIDER_ENABLED | no model call; deterministic templates only; free-form questions answered with an uncertainty item | `LLM_PROVIDER_DISABLED` → 503 ENGINE_UNAVAILABLE |
| AI2_ENABLED | research loop runs only `data_mode=synthetic`; real data refused | `AI2_DISABLED_G2_NOT_PASSED` → 503 |
| SCHEDULER_ENABLED | monitoring is spec + dry-run; no scheduler start | `SCHEDULER_DISABLED` → 503 |
| EXTERNAL_NOTIFICATIONS_ENABLED | no outbound alerts | `EXTERNAL_NOTIFICATIONS_DISABLED` → 503 |
| LIVE_MARKET_DATA_ENABLED | no live data, no external fetch | `LIVE_MARKET_DATA_DISABLED` / `EXTERNAL_FETCH_DISABLED` → 503 |
| BROKER_ORDERS_ENABLED | no orders — and `place_order` is **always forbidden** for the brain regardless of the gate | `BROKER_ORDERS_FORBIDDEN` → 409 LIFECYCLE_REFUSED |

Even with a gate open, the governor refuses with `*_NOT_PROVISIONED` until an owner-approved runtime is wired (none is).

## Always forbidden (no gate opens them; directive A4)
place_order, promote_strategy, mutate_production, spawn_agent, modify_budget, escalate_permission, open_gate, release,
execute_generated_code (no eval/exec — RSL-1 is compiled by the upstream compiler; AST scan test over the package).

## Human-only actions (named human, `actor_kind=human`)
approve_candidate, reject_candidate, curate_semantic_lesson, release_kill_switch, verify_external_fact, resolve_fact_conflict,
decide_improvement, approve_generation → otherwise `HUMAN_APPROVAL_REQUIRED` / `HUMAN_ONLY` (409 LIFECYCLE_REFUSED).

## Budgets and kill switch
* Orchestrator ceilings: calls ≤ 32, wall ≤ 120 s, iterations ≤ 10, parallel ≤ 4, depth ≤ 2, specialists ≤ 12.
* Research-loop ceilings: iterations ≤ 5, backtests ≤ 8 (incl. reproduction re-runs), wall ≤ 60 s, prediction horizon ≤ 365 d.
  Above ceiling → `BUDGET_ABOVE_CEILING` / `RESEARCH_BUDGET_ABOVE_CEILING` (422 PARAM_OUT_OF_BOUNDS). Exhaustion mid-run →
  `status=budget_exhausted` with partial, labelled results.
* Kill switch: engaging is open to anyone; release needs a named human. Checked before every stage/step;
  engaged → 503 ENGINE_UNAVAILABLE (`KILL_SWITCH_ENGAGED`).

## Trust
`verified=False` ⇒ `SYNTHETIC_OR_PAPER` (requested HISTORICAL without verified is downgraded and says so). A backtest hook
cannot upgrade trust (`normalize_result` + research-loop downgrade). Every analysis carries `trust` and an uncertainty item
stating synthetic/user-imported data says nothing about a real market.

## Claim discipline
* Categories separated: observed_fact / calculated_metric (no confidence) vs interpretation / scenario (confidence ≤ 0.65,
  analyzers use ≤ 0.60).
* `provisional=True` marks heuristics whose rule is not validated (queue risk, derived band, provisional calendars).
* `educational=True` marks illustrations (risk/sizing) — "Not advice" is in the statement itself.
* The output model refuses: unknown evidence ids, evidence after the cutoff, level prices or pattern coordinates not present in
  their evidence, narrative lines rendering unknown items.

## Memory never changes behaviour
Episodes are append-only (SQLite triggers + hash chain, tamper detection Tested). Lessons are *proposed* by the brain and only a
human curates them; nothing reads lessons to alter analyzers or thresholds.
