"""HTTP surface of the AI Brain, mounted by ``services/chart_api/app.py``.

All endpoints are advisory and deterministic. None calls a language model,
none touches a strategy lifecycle registry, none places an order.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException

from services.ai_brain.analysis import AnalysisRefused, analyze
from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.versions import ANALYZER_VERSION, CONTRACT_VERSION

router = APIRouter(prefix="/v1/ai", tags=["ai-brain"])


@router.get("/contract")
async def contract() -> dict[str, Any]:
    """Versions and JSON schemas of the chart-analysis contract (for UI codegen)."""
    from services.ai_brain.contracts import AnalysisOutput

    return {
        "contract_version": CONTRACT_VERSION,
        "analyzer_version": ANALYZER_VERSION,
        "input_schema": AnalysisInput.model_json_schema(),
        "output_schema": AnalysisOutput.model_json_schema(),
    }


@router.post("/analyze")
async def analyze_endpoint(payload: AnalysisInput) -> dict[str, Any]:
    try:
        return analyze(payload).model_dump(mode="json")
    except AnalysisRefused as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc


# --------------------------------------------------------------------------- AI-MA (item 2)

from typing import Literal  # noqa: E402

from pydantic import BaseModel, Field  # noqa: E402

from services.ai_brain.governor import KILL_SWITCH, Budget, GovernanceRefusal, Governor  # noqa: E402
from services.ai_brain.llm import GatedLLMClient, LLMRequest  # noqa: E402
from services.ai_brain.orchestrator import Orchestrator  # noqa: E402
from services.ai_brain.specialists import default_registry, deterministic_synthesis  # noqa: E402
from services.chart_api.governance import Gates  # noqa: E402


def _governor() -> Governor:
    return Governor(Gates.from_env(), KILL_SWITCH)


class BudgetPayload(BaseModel):
    max_specialist_calls: int = 12
    max_wall_seconds: float = 30.0
    max_iterations: int = 3
    max_parallel: int = 3
    max_depth: int = 2


class OrchestratePayload(BaseModel):
    analysis_input: AnalysisInput
    actor: str = Field(default="chart-ui", max_length=80)
    specialists: list[str] | None = None
    budget: BudgetPayload = Field(default_factory=BudgetPayload)


@router.get("/gates")
async def gates() -> dict[str, Any]:
    g = Gates.from_env()
    return {"gates": g.as_dict(), "kill_switch_engaged": KILL_SWITCH.engaged,
            "mode": "deterministic", "llm": "interface wired; refused while LLM_PROVIDER_ENABLED=0",
            "ai2": "real-data research loop refused while AI2_ENABLED=0 (G2 not passed)"}


@router.get("/capabilities")
async def capabilities() -> dict[str, Any]:
    reg = default_registry()
    return {
        "max_depth": 2,
        "specialists": [{"id": s.id, "name": s.name, "capability": s.capability, "version": s.version,
                         "consumes": list(s.consumes), "produces": s.produces, "allowed_tools": list(s.allowed_tools),
                         "timeout_s": s.timeout_s, "authority": s.authority, "description": s.description}
                        for s in reg.specs()],
        "tools": sorted(reg.tools),
    }


@router.post("/orchestrate")
async def orchestrate(payload: OrchestratePayload) -> dict[str, Any]:
    gov = _governor()
    inp = payload.analysis_input
    try:
        ctx = gov.mint_run(purpose="chart-analysis-orchestration", actor=payload.actor,
                           budget=Budget(**payload.budget.model_dump()),
                           dataset=inp.model_dump(mode="json"), data_trust=inp.primary.effective_trust,
                           data_cutoff=inp.data_cutoff if inp.data_cutoff is not None else inp.primary.bars[-1].time)
    except GovernanceRefusal as exc:
        raise HTTPException(status_code=403, detail={"code": exc.code, "message": str(exc)}) from exc
    result = Orchestrator(gov, default_registry()).run(
        ctx, {"analysis_input": inp.model_dump(mode="json")}, wanted=payload.specialists,
        synthesize=deterministic_synthesis)
    return result.as_dict()


class KillSwitchPayload(BaseModel):
    engaged: bool
    actor: str = Field(min_length=1, max_length=80)
    actor_kind: Literal["human", "machine"] = "human"
    reason: str = Field(default="", max_length=300)


@router.get("/kill-switch")
async def kill_switch_state() -> dict[str, Any]:
    return {"engaged": KILL_SWITCH.engaged, "history": KILL_SWITCH.history[-20:]}


@router.post("/kill-switch")
async def kill_switch(payload: KillSwitchPayload) -> dict[str, Any]:
    if payload.engaged:
        KILL_SWITCH.engage(payload.actor, payload.reason)
    else:
        try:
            KILL_SWITCH.release(payload.actor, payload.actor_kind)
        except GovernanceRefusal as exc:
            raise HTTPException(status_code=403, detail={"code": exc.code, "message": str(exc)}) from exc
    return {"engaged": KILL_SWITCH.engaged}


class NarratePayload(BaseModel):
    text: str = Field(default="", max_length=2000)
    evidence_ids: list[str] = Field(default_factory=list)


@router.post("/narrate")
async def narrate(payload: NarratePayload) -> dict[str, Any]:
    """LLM narration seam. Refused while LLM_PROVIDER_ENABLED=0 (and unprovisioned regardless)."""
    client = GatedLLMClient(_governor())
    try:
        client.generate(LLMRequest("narrate_analysis", "narrate/0-unreleased", tuple(payload.evidence_ids), payload.text))
    except GovernanceRefusal as exc:
        raise HTTPException(status_code=403, detail={"code": exc.code, "message": str(exc),
                                                     "deterministic_alternative": "/v1/ai/analyze"}) from exc
    raise HTTPException(status_code=500, detail={"code": "UNREACHABLE"})  # pragma: no cover
