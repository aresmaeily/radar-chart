# AI Capability Matrix (honest statuses, 2026-12-15, branch agent5/ai-brain)

Legend: Implemented / Tested / CI verified / Browser-device verified / Blocked / Owner-gated / Provisional / Unverified.
"Tested" = exercised by `tests/ai/**` (and `tests/product/test_api_v1_contract.py` for the envelope) in this worktree.
No row is CI verified or Browser-device verified.

| Directive | Capability | Status | Evidence (tests) |
|---|---|---|---|
| D15 | Chart structure (confirmed swings, HH/HL) | Implemented, Tested | test_chart_analysis.py |
| D15 | Trend/momentum/volatility/volume interpretation | Implemented, Tested | test_chart_analysis.py (upstream RSI/EMA parity) |
| D15 | Support/resistance from data only (level price must be in evidence) | Implemented, Tested | test_chart_analysis.py |
| D15 | Chart patterns: double top/bottom, H&S (+inverse), triangles ×3, wedges ×2, channels ×3, flags ×2, with geometry | Implemented, Tested (detection on constructed series); predictive value Unverified | test_deep_analysis.py |
| D15 | Candlestick patterns (14 kinds) | Implemented, Tested; predictive value Unverified | test_deep_analysis.py |
| D15 | Divergence (regular/hidden, RSI & MACD-hist) + conflict with structure | Implemented, Tested | test_deep_analysis.py |
| D15/D10 | Multi-timeframe comparison + confluence score | Implemented, Tested | test_chart_analysis.py, test_deep_analysis.py |
| D15 | Regime classification (ADX/ER/ATR percentile) | Implemented, Tested | test_deep_analysis.py |
| D15 | Scenarios with invalidation levels | Implemented, Tested | test_chart_analysis.py |
| D15 | Conflicts & uncertainty items | Implemented, Tested | both |
| D15 | Every claim → evidence + cutoff; no future data | Implemented, Tested (property tests) | test_chart_analysis.py, test_deep_analysis.py |
| E1 | Risk context (ATR stop, structural invalidation, sizing illustration) | Implemented, Tested; **educational only** | test_deep_analysis.py |
| D22 | دامنه نوسان band position (bar limits) | Implemented, Tested | test_deep_analysis.py |
| D22 | Band derived from `price_limit_pct` (tick rounding ignored) | Implemented, Tested, **Provisional** | test_deep_analysis.py |
| D22 | Buy/sell queue risk heuristic | Implemented, Tested, **Provisional** (rule not validated on real queues) | test_deep_analysis.py |
| D22 | Session phase at cutoff from chart-core calendars | Implemented, Tested (real engine); calendar itself **Provisional** (IR_TSE status PROVISIONAL) | test_deep_analysis.py |
| D15 | Explainability: FA/EN composer, every sentence ↔ one item | Implemented, Tested | test_explain.py |
| D15 | "Why" drill-down evidence chain | Implemented, Tested | test_explain.py |
| D15 | Free-form Q&A / LLM narration | Owner-gated (LLM_PROVIDER_ENABLED=0; no provider provisioned) | test_orchestrator.py (refusal) |
| D16 | NL (FA/EN) → clarification → hypothesis → RSL-1 → upstream validation → synthetic sandbox | Implemented, Tested | test_strategy_designer.py |
| D16 | Deterministic backtest of candidates | Seam Implemented, Tested with fakes; real engine **Unverified** (Agent 4 `services/quant`) | test_research_loop.py |
| D16 | WFO/OOS/robustness evaluation | Consumed via hook metrics (`in_sample`/`out_of_sample`); computation is Agent 4's — Unverified here | test_research_loop.py |
| D16 | Human approval (named human, envelope required) | Implemented, Tested | test_strategy_designer.py |
| D17 | Research loop (design→backtest→challenge→compare→learn→next) | Implemented, Tested (synthetic dry-run, fake hooks) | test_research_loop.py |
| D17 | Skeptic critiques (few trades, OOS degradation, overfitting/multiple testing, look-ahead, costs, suspicious Sharpe, drawdown) | Implemented, Tested | test_research_loop.py |
| D17 | Immutable run identity, provenance, budgets, kill switch, duplicate detection, independent reproduction | Implemented, Tested | test_orchestrator.py, test_research_loop.py |
| D17 / E2 | Real-data AI-2 execution | **Owner-gated** (AI2_ENABLED=0, G2 not passed) — refused | test_research_loop.py |
| E3 | AI-MA orchestrator (≤2 levels, sealed registry, bounded parallelism, failure isolation) | Implemented, Tested | test_orchestrator.py |
| E4 | Episodic (hash-chained, append-only) + semantic (versioned, human-curated) memory | Implemented, Tested | test_memory.py |
| E9 | Prediction registration before outcome, maturation, calibration | Implemented, Tested | test_memory.py, test_research_loop.py |
| E5 | AI-4 governed generation | Seam Implemented, Tested; capability Provisional | test_ai4_to_ai7_seams.py |
| E6 | AI-5 proactive monitoring | Spec + dry-run Implemented, Tested; execution **Owner-gated** (SCHEDULER/NOTIFICATIONS off) | test_ai4_to_ai7_seams.py |
| E7 | AI-6 external/company intelligence | Source registry + Two-Key rule Implemented, Tested; fetching **Owner-gated** (no external fetch) | test_ai4_to_ai7_seams.py |
| E8 | AI-7 continuous learning / product intelligence | Proposal schema Implemented, Tested; autonomous change **forbidden** | test_ai4_to_ai7_seams.py |
| — | Fundamentals / company dossier | Not implemented (no data source; uncertainty item emitted instead) | — |
| — | UI rendering of AI outputs | Agent 3b scope — not verified here | — |
