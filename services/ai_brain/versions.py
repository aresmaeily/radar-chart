"""Single source of truth for every version string the brain stamps on output.

A run's provenance records these so a result can be reproduced or invalidated
when any of them changes.
"""

CONTRACT_VERSION = "radar.ai.chart-analysis/1.1.0"  # 1.1: patterns, candles, divergence, confluence, Iran context, regime class, risk
ANALYZER_VERSION = "ai-brain-analyzers/1.1.0"
NARRATIVE_TEMPLATE_VERSION = "narrative-templates/1.1.0"
ORCHESTRATOR_VERSION = "ai-ma-orchestrator/1.0.0"
POLICY_VERSION = "ai-governor-policy/1.0.0"
MEMORY_SCHEMA_VERSION = "ai-memory/1.0.0"
STRATEGY_GRAMMAR_VERSION = "strategy-nl-grammar/1.0.0"
# Deterministic mode: there is no model and no prompt. These constants are what
# provenance records instead of inventing a model name.
MODEL_VERSION_DETERMINISTIC = "none:deterministic-rules"
PROMPT_VERSION_DETERMINISTIC = "none:template-only"
GENERATED_BY = "deterministic-rules (no LLM call; LLM_PROVIDER_ENABLED=0)"
RESEARCH_LOOP_VERSION = "ai-research-loop/1.0.0"
SKEPTIC_VERSION = "skeptic-checks/1.0.0"
COMPOSER_VERSION = "narrative-composer/1.0.0"
