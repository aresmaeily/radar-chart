# AI Brain — Architecture (RADAR CHART, Agent 5)

Status vocabulary: Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified.
Nothing here is CI verified (no push/CI available — owner blocker). Nothing is Browser-device verified from this worktree
(the UI panels that consume these endpoints are Agent 3b's).

## 1. What the brain is
A **deterministic-first, evidence-grounded** intelligence layer for the chart product (`services/ai_brain/**`, served under
`/v1/ai/*`). It works with **all six governance gates closed**: no language model is called (`LLM_PROVIDER_ENABLED=0`), no
real-data AI-2 run (`AI2_ENABLED=0`, G2 not passed), no scheduler, no live data, no orders, no external notifications.
Every output is advisory and every claim cites evidence ids that resolve inside the same output.

## 2. Control chain (directive A2)
```
Human authority
  └─ Governor (governor.py): policy table, run identity, budgets/ceilings, kill switch, gate refusals, human-only actions
       └─ Orchestrator (orchestrator.py, AI-MA): ≤2 levels, sealed specialist registry, bounded parallelism, timeouts
            ├─ deterministic analyzers (analysis/engine.py + analysis/deep.py)      → AnalysisOutput (contract 1.1)
            ├─ specialists (specialists.py): chart_structure, technical_analysis, quant_validation,
            │                                market_regime, risk_context, challenge_skeptic
            ├─ strategy designer (strategy_designer.py, D16) → RSL-1 via upstream compiler (no eval/exec)
            └─ research loop (research_loop.py, D17/E2) → BacktestHook (Agent 4) → skeptic.py
       └─ memory (memory.py, AI-3): hash-chained episodic SQLite, versioned semantic lessons, predictions
  └─ advisory result → explain.py (composer, why) → human review / approval (human-only actions)
```

## 3. Modules
| Module | Role | Status |
|---|---|---|
| `contracts.py` | `radar.ai.chart-analysis/1.1.0` input/output; grounding validator (evidence resolution, cutoff, level/pattern geometry present in evidence, confidence ≤ 0.65, narrative refs) | Implemented, Tested |
| `analysis/engine.py` | facts, structure (confirmed swings), EMA, RSI, MACD, ATR/RV, volume/OBV, S/R (swing clusters + volume POC), MTF, conflicts, regime, scenarios with invalidation | Implemented, Tested |
| `analysis/deep.py` | chart patterns w/ geometry, candles, divergence, MTF confluence, regime class, educational risk, Iran context (band, queue heuristics, session phase) | Implemented, Tested; queue heuristic **Provisional**; derived band **Provisional** |
| `explain.py` | FA/EN composer (each sentence = one contract item), why drill-down | Implemented, Tested |
| `governor.py` | policy, run identity, budgets, kill switch | Implemented, Tested |
| `orchestrator.py`, `specialists.py` | AI-MA runtime | Implemented, Tested |
| `memory.py` | AI-3 episodic/semantic/predictions | Implemented, Tested |
| `strategy_designer.py` | D16 NL→RSL-1 candidate lifecycle | Implemented, Tested |
| `research_loop.py`, `skeptic.py`, `backtest_hooks.py` | D17 loop, challenge, hook seam | Implemented, Tested with fake hooks; real hook **Unverified** (Agent 4) |
| `generation.py`, `monitoring.py`, `sources.py`, `improvement.py` | AI-4..AI-7 seams | Seams Implemented, Tested; capabilities Owner-gated / Provisional |
| `llm.py` | gated LLM client interface | Implemented (refuses); provider Owner-gated |
| `http_errors.py` | brain refusal → shared v1 envelope | Implemented, Tested |

## 4. Determinism and no look-ahead
* `analyze()` is pure: no clock, no randomness, no network; same input → same `output_digest` (Tested).
* Bars after `data_cutoff` are dropped before computation; higher-TF bars used only if closed by the end of the cutoff bar;
  swings/patterns need k=3 confirming bars inside the window; divergences sample oscillators at confirmed swings.
* Property tests perturb every bar after the cutoff (×3 price, 1e9 volume) and require identical outputs (Tested on 30 + 60
  random series).
* The session-phase lookup reads chart-core's versioned calendar (metadata, not market data) and is recorded with its
  calendar version.

## 5. HTTP surface (`/v1/ai/*`) — final list for the UI
All return the shared v1 refusal envelope on error (`error.code` ∈ closed `RefusalCode`, `error.detail.ai_code` = brain code).

| Method | Path | Purpose |
|---|---|---|
| GET | /v1/ai/contract | contract versions + JSON schemas (codegen) |
| POST | /v1/ai/analyze | deterministic analysis (contract 1.1: patterns, candles, divergence, confluence, regime class, risk, Iran context) |
| POST | /v1/ai/explain | FA/EN narrative (lang fa/en/both, depth summary/full) — every sentence carries `ref` |
| POST | /v1/ai/why | evidence chain for one item id (claim/pattern/level/scenario/conflict/uncertainty) |
| GET | /v1/ai/gates | gate states, kill switch, mode |
| GET | /v1/ai/capabilities | specialist registry |
| POST | /v1/ai/orchestrate | governed multi-specialist analysis run (+ episode) |
| GET/POST | /v1/ai/kill-switch | read / engage (anyone) / release (named human) |
| POST | /v1/ai/narrate | LLM narration seam — refused (503 ENGINE_UNAVAILABLE, ai_code LLM_PROVIDER_DISABLED) |
| POST | /v1/ai/research/run | bounded research loop (synthetic dry-run; real → 503 AI2_DISABLED_G2_NOT_PASSED) |
| GET | /v1/ai/research/runs/{run_id} | all episodes of a research run |
| GET | /v1/ai/research/hook | which BacktestHook is connected (auto-detected) |
| POST | /v1/ai/strategy/design | NL (FA/EN) → clarifications / hypothesis / RSL-1 candidate |
| POST | /v1/ai/strategy/validate | validate RSL-1 text with the upstream compiler |
| GET | /v1/ai/strategy/candidates/{cid} | candidate |
| POST | /v1/ai/strategy/candidates/{cid}/backtest | request backtest via hook |
| POST | /v1/ai/strategy/candidates/{cid}/review | submit for human review |
| POST | /v1/ai/strategy/candidates/{cid}/decision | approve/reject — named human only, backtest envelope required to approve |
| GET | /v1/ai/memory/verify | episodic hash-chain verification |
| GET | /v1/ai/memory/episodes | search episodes (kind, run_id, q) |
| POST | /v1/ai/memory/lessons | propose a semantic lesson (needs episodic evidence) |
| POST | /v1/ai/memory/lessons/{lesson_id}/curate | curate/retire — named human only |
| POST | /v1/ai/predictions | register a prediction before its outcome |
| GET | /v1/ai/predictions/calibration | Brier / hit-rate / reliability / drift (matured only) |
| GET | /v1/ai/predictions/{pid} | prediction + outcome |
| POST | /v1/ai/predictions/{pid}/mature | mature from bars at `as_of` |

## 6. Known limits (honest)
* The AI router's mutating routes do not require an API key (auth on `/v1/*` mutations is Agent 8's scope; not wired for
  `/v1/ai/*` in this branch). Owner decision / Agent 8 follow-up.
* Kill switch, designer candidates and the analysis cache are in-process; memory is SQLite (`RADAR_AI_MEMORY_DB`).
* Pattern/candle rules are classical definitions with fixed tolerances; their predictive value is **Unverified** and is not
  claimed. Confidences are bounded ≤ 0.60 by construction.
