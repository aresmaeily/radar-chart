"""RADAR CHART AI Brain (product layer, Agent 5).

A deterministic, evidence-grounded intelligence layer for the independent chart
product. Everything in this package works with every governance gate closed:

* ``LLM_PROVIDER_ENABLED=0`` — no language model is ever called. The provider
  interface (:mod:`services.ai_brain.llm`) is wired but refuses.
* ``AI2_ENABLED=0`` — no real-data AI-2 research loop runs. Synthetic/paper
  dry-runs only, labelled as such.
* ``SCHEDULER_ENABLED=0`` — proactive monitoring is a specification plus a
  refusing scheduler seam.

Control chain (directive A2): Human Authority → Governor (``governor``) →
Orchestrator (``orchestrator``) → bounded specialists (``specialists``) and
deterministic analyzers (``analysis``) → artifacts / memory (``memory``) →
advisory result → human approval.

No module here performs network I/O, imports an LLM SDK, or evaluates
generated code with ``eval``/``exec``.
"""

from services.ai_brain.versions import (  # noqa: F401
    ANALYZER_VERSION,
    CONTRACT_VERSION,
    NARRATIVE_TEMPLATE_VERSION,
    POLICY_VERSION,
)
