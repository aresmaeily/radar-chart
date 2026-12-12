"""LLM provider interface — wired, versioned, and refused by the Governor.

The interface exists so a future, owner-approved provider can be added
without touching the brain's call sites. Today every call goes through
``GatedLLMClient.generate``, which asks the Governor for ``llm_call`` and is
refused (``LLM_PROVIDER_DISABLED`` while the gate is closed;
``LLM_PROVIDER_NOT_PROVISIONED`` even if it were open, because no provider is
registered). No SDK is imported and no network client is constructed here.

Any future provider output must be treated as an *interpretation draft*: it
would be re-grounded against the deterministic evidence (every sentence must
cite an evidence id the analyzers produced) before it could be shown.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

from services.ai_brain.governor import GovernanceRefusal, Governor


@dataclass(frozen=True)
class LLMRequest:
    purpose: str  # e.g. "narrate_analysis"
    prompt_version: str
    evidence_ids: tuple[str, ...]
    text: str
    max_tokens: int = 512


@dataclass(frozen=True)
class LLMResponse:
    text: str
    model_version: str
    cited_evidence_ids: tuple[str, ...]


class LLMProvider(Protocol):
    name: str
    model_version: str

    def generate(self, request: LLMRequest) -> LLMResponse: ...


class GatedLLMClient:
    def __init__(self, governor: Governor, provider: LLMProvider | None = None) -> None:
        self._governor = governor
        self._provider = provider  # None: nothing is provisioned

    def generate(self, request: LLMRequest, *, actor: str = "ai-brain", run_id: str | None = None) -> LLMResponse:
        decision = self._governor.authorize("llm_call", actor=actor, run_id=run_id)
        if not decision.allowed:
            raise GovernanceRefusal(decision.code, f"LLM call refused: {decision.reason}")
        if self._provider is None:  # unreachable while the policy refuses open-gate calls too
            raise GovernanceRefusal("LLM_PROVIDER_NOT_PROVISIONED", "no provider registered")
        response = self._provider.generate(request)
        unknown = set(response.cited_evidence_ids) - set(request.evidence_ids)
        if unknown or not response.cited_evidence_ids:
            raise GovernanceRefusal("UNGROUNDED_LLM_OUTPUT", "provider output cites no or unknown evidence")
        return response
