# Research Loop Integration (D17 / E2) and the BacktestHook contract with Agent 4

## Flow (`services/ai_brain/research_loop.py`)
```
POST /v1/ai/research/run {text, answers, data_mode=synthetic, budget, horizon_days, force}
  governor: data_mode=real → refuse (AI2_DISABLED_G2_NOT_PASSED); budget ceilings; mint immutable run (run_id, provenance)
  1 design      DesignerService.design(text) → needs_clarification (stop, return questions) | candidate (RSL-1 validated upstream)
  2 duplicate   same RSL digest already challenged with a completed backtest → skip (unless force)
  3 evaluate    DesignerService.request_backtest → BacktestHook.submit(BacktestHookRequest(data_mode="synthetic", run_id, seed))
  4 challenge   skeptic.critique(result, rsl, variants_in_loop) → findings + verdict
  5 reproduce   survives_challenge → re-submit once; dataset_hash + metrics must match, else inconclusive (NOT_REPRODUCED)
  6 learn       episodes: challenge_report, failed_hypothesis (rejected), research_loop (summary);
                prediction registered (best non-rejected, completed) BEFORE any outcome; lesson PROPOSED for a rejection
  7 next        variants generated only from skeptic findings (relax entry on too-few-trades; simplify on OOS/overfit),
                run while iterations/backtests remain; otherwise listed in next_hypotheses
  → comparison table, best_candidate_id, trace, approval_state=awaiting_human_review
```
Kill switch / cancellation / wall time are checked before every stage. Status words: `completed`, `needs_clarification`,
`design_failed`, `budget_exhausted`, `stopped`.

## BacktestHook contract (what Agent 4 implements in `services/quant`)
Interface (`services/ai_brain/strategy_designer.py`):
```python
class BacktestHook(Protocol):
    def submit(self, request: BacktestHookRequest) -> BacktestHookResult | Mapping | object: ...

BacktestHookRequest(candidate_id, rsl_source, source_digest, dsl_version, timeframe, risk,
                    data_mode="synthetic", oos_fraction=0.3, seed=42, run_id=None)
BacktestHookResult(status: not_connected|queued|completed|failed, envelope_id, dataset_hash, trust, metrics, message)
```
Auto-detection order (`services/ai_brain/backtest_hooks.py`): `services.quant.backtest_hook:get_backtest_hook` (factory) →
`services.quant.backtest_hook:QuantBacktestHook` → `services.quant.backtest_hook:BacktestHookImpl` →
`services.quant.hooks:get_backtest_hook` → `services.quant:get_backtest_hook`. `RADAR_AI_BACKTEST_HOOK=none` forces
not-connected. `GET /v1/ai/research/hook` reports the choice. Import errors in a candidate module are recorded, never raised.

`metrics` keys the skeptic reads (missing ⇒ "unverifiable" warning, never assumed fine):

| key | meaning |
|---|---|
| `trades` | closed trades in the evaluated sample |
| `sharpe`, `net_return_pct`, `max_drawdown_pct` | whole-sample, after costs |
| `in_sample` / `out_of_sample` (aliases `is` / `oos`) | `{sharpe, net_return_pct, trades}` per segment |
| `variants_tested` | parameter combinations the engine itself tried (multiple-testing count) |
| `look_ahead_check` | `"passed"` / `"failed"` from the engine's own check |
| `cost_model` | description of commissions/slippage applied |

Agent 4's hook (`services/quant/backtest_hook.py`, seen read-only in their worktree on 2026-12-15) emits a **flat** shape:
`is_sharpe`, `is_total_return` (fraction), `is_max_drawdown` (fraction), `is_trades`, `oos_*` likewise, `costs_preset`.
`skeptic.canonical_metrics` maps it: segments → `in_sample`/`out_of_sample` (fractions ×100 → `_pct`), `trades` = IS + OOS,
`sharpe` = IS sharpe, `cost_model` = `costs_preset`. It reports no `look_ahead_check`, so every real run carries the
`LOOK_AHEAD_UNVERIFIED` warning until Agent 4 adds one.

Trust: the loop only requests synthetic data and downgrades any other trust a hook claims.

## Status
* Loop, skeptic, hook seam, endpoints: Implemented, Tested (fake hooks; 15 tests).
* Real Agent 4 hook: **not integrated in this branch → Unverified as integrated**. A manual cross-tree smoke (Agent 4's
  `services/quant` mounted read-only as `services.quant`, see AI_ACCEPTANCE_EVIDENCE.md §4) auto-detected
  `services.quant.backtest_hook:get_backtest_hook`, ran 3 deterministic backtests on seeded synthetic IR_TSE:FOLD 1D, and the
  skeptic rejected the EMA 20/50 idea for TOO_FEW_TRADES (lesson proposed, chain verified). After integration,
  `test_hook_auto_detection` takes its real-hook branch automatically.
* G2 / real-data execution: **Owner-gated**.
* Prediction outcomes from research runs: registered; maturation uses the existing `/v1/ai/predictions/{id}/mature`.
