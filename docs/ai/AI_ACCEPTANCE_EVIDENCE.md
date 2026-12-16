# AI Acceptance Evidence (wave 2, 2026-12-15, worktree work/team/agent5, branch agent5/ai-brain)

Only what was actually run here. Nothing is CI verified (no CI/push) and nothing is Browser-device verified from this worktree.

## 1. Charter full suite (run in this worktree after the last code commit)
```
$ .venv/bin/python scripts/verify_import.py
entries=258 text=249 binary=9 bytes=3797691 source_rehashed=0 ok=True
$ .venv/bin/python -m pytest tests            → 409 passed in 54.96s
$ .venv/bin/python -m pytest upstream/shekar-saham/backend/tests → 848 passed, 2 skipped in 10.41s
$ (cd packages/chart-core && npm test)       → # tests 170 / # pass 170 / # fail 0
$ (cd apps/web && npm run build && npm test)  → built 33 files, 555.1 KiB into apps/web/dist; # tests 99 / # pass 99 / # fail 0
$ .venv/bin/python scripts/check_governance.py . → gates closed: scanned 152 source files, no gate opened
```
(The suite was run as separate commands because of the sandbox's 120 s per-command limit; the commands are the charter's.)

Intermittent, not Agent 5's file: `tests/product/test_api_v1_contract.py::test_a_hung_engine_times_out_and_recovers` failed in 3 of
~7 runs during the session under load from parallel agents (`EngineUnavailable: engine exited`) and passed in the final full run.
`services/chart_api/engine_bridge.py` belongs to Agent 4/8; Agent 4's commit 446007b addresses it.

## 2. AI test inventory (`tests/ai`, 171 passed in 6.38s)
| File | Tests | What it proves |
|---|---|---|
| test_chart_analysis.py | 27 | contract, grounding, no-look-ahead (60-series property), analyzers, upstream parity |
| test_deep_analysis.py | 27 | 8 chart patterns + flag on constructed series, invented-geometry refusal, candles, divergence, confluence, regime class, educational risk maths, Iran band/queue/session (real chart-core calendar), 50-series grounding property, 30-series future-perturbation property, API |
| test_explain.py | 6 | 25 series × 2 depths × 2 languages: every sentence = one item's statement (after allowed prefixes); text has nothing else; why-chains grounded and within cutoff; tampered output refused |
| test_research_loop.py | 16 | survive+reproduce+prediction, too-few-trades→reject→lesson proposed→relaxed variant, OOS/overfit/look-ahead blocks, unverifiable metrics, not-connected, non-reproducible, hook failure isolation, trust downgrade, budgets/real-data/kill switch, duplicates, hook auto-detection, quant flat metrics, API |
| test_ai_refusal_envelope.py | 10 | brain code → closed v1 code mapping; every /v1/ai route documents 422/503 `RefusalEnvelope` |
| test_orchestrator.py | 33 | AI-MA budgets, isolation, kill switch, gate refusals, API (now v1 envelope) |
| test_memory.py | 12 | hash chain, tamper detection, lessons, predictions, calibration |
| test_strategy_designer.py | 22 | NL→RSL-1, upstream validation, no eval/exec, human approval |
| test_ai4_to_ai7_seams.py | 18 | AI-4..AI-7 seams |

## 3. Contract
`docs/contracts/chart-api-v1.openapi.json` regenerated (41 `/v1` paths, 26 under `/v1/ai`) with
`.venv/bin/python -m services.chart_api.export_v1_contract`; `test_published_contract_snapshot_matches_the_running_app` and
`test_every_v1_route_documents_the_refusal_envelope` pass.

## 4. Cross-tree smoke with Agent 4's real BacktestHook (manual, not integrated)
Agent 4's `work/team/agent4/services/quant` mounted read-only as the `services.quant` package inside this worktree's interpreter
(no file copied or edited):
```
hook: {'hook': 'services.quant.backtest_hook:get_backtest_hook', 'reason': 'auto-detected'}
status budget_exhausted ITERATION_BUDGET_EXHAUSTED
initial hypothesis | completed deterministic bar backtest (radar-quant/bt@1.0.0) on seeded synthetic IR_TSE:FOLD 1D | rejected ['TOO_FEW_TRADES'] [TOO_FEW_TRADES, LOOK_AHEAD_UNVERIFIED, SYNTHETIC_ONLY]
relax entry … | completed … | rejected ['TOO_FEW_TRADES'] …
relax entry … | completed … | rejected ['TOO_FEW_TRADES'] …
prediction: False lesson: True verify: True
```
Status: the seam works end-to-end against the real engine in that tree — **Unverified as integrated** until the orchestrator merges
both branches. Observed gap: the quant hook reports no look-ahead check (→ LOOK_AHEAD_UNVERIFIED on every run).

## 5. Not evidenced (honest)
* Predictive value of patterns/candles/divergences/confluence — never measured; confidences are capped, not calibrated.
* Queue-risk heuristic and derived price band — Provisional.
* UI consumption of `/v1/ai/*` — Agent 3b's scope.
* Real-data research (G2), LLM narration — Owner-gated.
