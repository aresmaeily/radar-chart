"""HTTP surface of the AI Brain, mounted by ``services/chart_api/app.py``.

All endpoints are advisory and deterministic. None calls a language model,
none touches a strategy lifecycle registry, none places an order.

SEC-016 (Agent 8): every mutating route except the pure computations
(analyze / explain / why / strategy/validate) requires ``X-API-Key`` and a role
(``services/chart_api/ai_authz.py``); the acting identity is the principal.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from services.ai_brain.analysis import AnalysisRefused, analyze
from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.http_errors import ai_refusal
from services.ai_brain.versions import ANALYZER_VERSION, CONTRACT_VERSION
from services.chart_api.ai_authz import AICaller, guard
from services.chart_api.v1.errors import REFUSAL_RESPONSES

# Same shared refusal envelope models as every other /v1 route.
router = APIRouter(prefix="/v1/ai", tags=["ai-brain"], responses=REFUSAL_RESPONSES)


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
    """Deterministic evidence-grounded analysis (contract radar.ai.chart-analysis/1.1).

    When ``market_context.calendar_id`` is given, the session phase at the cutoff
    is read from chart-core's versioned calendars through the engine bridge."""
    from fastapi.concurrency import run_in_threadpool

    from services.ai_brain.analysis.deep import engine_session_lookup

    lookup = engine_session_lookup() if payload.market_context and payload.market_context.calendar_id else None
    try:
        out = await run_in_threadpool(analyze, payload, lookup)
        return out.model_dump(mode="json")
    except AnalysisRefused as exc:
        raise ai_refusal(exc.code, str(exc)) from exc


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
    actor: str | None = Field(default=None, max_length=80, description="Claim only; the principal is the actor (SEC-016)")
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
async def orchestrate(payload: OrchestratePayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    actor = caller.bind(payload.actor, strict=False)  # body actor is a claim (audit only)
    gov = _governor()
    inp = payload.analysis_input
    try:
        ctx = gov.mint_run(purpose="chart-analysis-orchestration", actor=actor,
                           budget=Budget(**payload.budget.model_dump()),
                           dataset=inp.model_dump(mode="json"), data_trust=inp.primary.effective_trust,
                           data_cutoff=inp.data_cutoff if inp.data_cutoff is not None else inp.primary.bars[-1].time)
    except GovernanceRefusal as exc:
        raise ai_refusal(exc.code, str(exc)) from exc
    result = Orchestrator(gov, default_registry()).run(
        ctx, {"analysis_input": inp.model_dump(mode="json")}, wanted=payload.specialists,
        synthesize=deterministic_synthesis)
    out = result.as_dict()
    try:
        out["episode"] = memory().record_run(out) | {"actor": actor}
    except GovernanceRefusal as exc:  # e.g. kill switch engaged mid-run: result still returned, not persisted
        out["episode"] = {"recorded": False, "code": exc.code}
    return out


class KillSwitchPayload(BaseModel):
    engaged: bool
    actor: str | None = Field(default=None, min_length=1, max_length=80,
                              description="Optional; must equal the authenticated principal (SEC-016)")
    actor_kind: Literal["human", "machine"] = "human"
    reason: str = Field(default="", max_length=300)


@router.get("/kill-switch")
async def kill_switch_state() -> dict[str, Any]:
    return {"engaged": KILL_SWITCH.engaged, "history": KILL_SWITCH.history[-20:]}


@router.post("/kill-switch")
async def kill_switch(payload: KillSwitchPayload, caller: AICaller = guard("operator")) -> dict[str, Any]:
    actor = caller.bind(payload.actor, strict=True)
    if payload.engaged:
        KILL_SWITCH.engage(actor, payload.reason)
    else:
        try:
            KILL_SWITCH.release(actor, caller.kind(payload.actor_kind))
        except GovernanceRefusal as exc:
            raise ai_refusal(exc.code, str(exc)) from exc
    return {"engaged": KILL_SWITCH.engaged}


class NarratePayload(BaseModel):
    text: str = Field(default="", max_length=2000)
    evidence_ids: list[str] = Field(default_factory=list)


@router.post("/narrate")
async def narrate(payload: NarratePayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    """LLM narration seam. Refused while LLM_PROVIDER_ENABLED=0 (and unprovisioned regardless)."""
    client = GatedLLMClient(_governor())
    try:
        client.generate(LLMRequest("narrate_analysis", "narrate/0-unreleased", tuple(payload.evidence_ids), payload.text))
    except GovernanceRefusal as exc:
        raise ai_refusal(exc.code, str(exc), deterministic_alternative="/v1/ai/analyze") from exc
    raise ai_refusal("UNREACHABLE", "unreachable")  # pragma: no cover


# --------------------------------------------------------------------------- AI-3 memory (item 3)

import threading as _threading  # noqa: E402

from services.ai_brain.memory import ResearchMemory  # noqa: E402

_MEM: dict[str, ResearchMemory] = {}
_MEM_LOCK = _threading.RLock()


def memory() -> ResearchMemory:
    from services.ai_brain.memory import default_db_path

    key = str(default_db_path())
    with _MEM_LOCK:
        if key not in _MEM:
            _MEM[key] = ResearchMemory(key, governor=_governor())
        _MEM[key].governor = _governor()
        return _MEM[key]


def _refuse(exc: GovernanceRefusal, status: int = 409):  # status kept for call-site readability only
    return ai_refusal(exc.code, str(exc))


@router.get("/memory/verify")
async def memory_verify() -> dict[str, Any]:
    return memory().verify()


@router.get("/memory/episodes")
async def memory_episodes(kind: str | None = None, run_id: str | None = None, q: str | None = None,
                          limit: int = 50) -> dict[str, Any]:
    return {"episodes": memory().search(kind=kind, run_id=run_id, text=q, limit=limit)}


class LessonPayload(BaseModel):
    statement: str = Field(min_length=3, max_length=2000)
    scope: str = Field(min_length=1, max_length=200)
    evidence_episode_ids: list[str] = Field(min_length=1)


class CuratePayload(BaseModel):
    actor: str | None = Field(default=None, min_length=1, max_length=80,
                              description="Optional; must equal the authenticated principal (SEC-016)")
    actor_kind: Literal["human", "machine"] = "human"
    status: Literal["curated", "retired"] = "curated"


@router.post("/memory/lessons", status_code=201)
async def propose_lesson(payload: LessonPayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    try:
        return memory().propose_lesson(payload.statement, scope=payload.scope,
                                       evidence_episode_ids=payload.evidence_episode_ids, actor=caller.id)
    except GovernanceRefusal as exc:
        raise _refuse(exc, 422) from exc


@router.post("/memory/lessons/{lesson_id}/curate")
async def curate_lesson(lesson_id: str, payload: CuratePayload, caller: AICaller = guard("reviewer")) -> dict[str, Any]:
    from services.chart_api.ai_authz import check_curator, lesson_proposers

    actor = caller.bind(payload.actor, strict=True)
    m = memory()
    first = m.lesson(lesson_id, version=1)
    if first is not None:
        check_curator(caller, lesson_proposers(lesson_id, first))
    try:
        return m.curate_lesson(lesson_id, actor=actor, actor_kind=caller.kind(payload.actor_kind),
                               status=payload.status)
    except GovernanceRefusal as exc:
        raise _refuse(exc, 403 if exc.code == "HUMAN_APPROVAL_REQUIRED" else 404) from exc


class PredictionPayload(BaseModel):
    subject: str = Field(min_length=1, max_length=80)
    hypothesis: str = Field(min_length=3, max_length=1000)
    expected_direction: Literal["up", "down", "flat"]
    confidence: float = Field(ge=0, le=1)
    evidence_ids: list[str] = Field(min_length=1)
    evidence_cutoff: float
    dataset_version: str = Field(min_length=1)
    horizon_end: float
    flat_band: float = Field(default=0.0, ge=0)
    run_id: str | None = None


class MaturePayload(BaseModel):
    bars: list[dict[str, Any]]
    as_of: float | None = None


@router.post("/predictions", status_code=201)
async def register_prediction(payload: PredictionPayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    try:
        return memory().register_prediction(**payload.model_dump(), actor=caller.id)
    except GovernanceRefusal as exc:
        raise _refuse(exc, 422) from exc


@router.get("/predictions/calibration")
async def calibration(as_of: float | None = None) -> dict[str, Any]:
    return memory().calibration(as_of=as_of)


@router.get("/predictions/{pid}")
async def get_prediction(pid: str) -> dict[str, Any]:
    m = memory()
    rec = m.prediction(pid)
    if rec is None:
        raise ai_refusal("UNKNOWN_PREDICTION", f"unknown prediction {pid}")
    return {"prediction": rec, "outcome": m.outcome(pid)}


@router.post("/predictions/{pid}/mature")
async def mature(pid: str, payload: MaturePayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    try:
        return memory().mature_from_bars(pid, payload.bars, as_of=payload.as_of, actor=caller.id)
    except GovernanceRefusal as exc:
        raise _refuse(exc, 404) from exc


# --------------------------------------------------------------------------- D16 strategy designer (item 4)

from services.ai_brain.strategy_designer import DesignerService, validate_rsl  # noqa: E402

_DESIGNER: dict[str, DesignerService] = {}


_HOOK_INFO: dict[str, Any] = {}


def designer() -> DesignerService:
    from services.ai_brain.backtest_hooks import resolve_backtest_hook

    with _MEM_LOCK:
        if "d" not in _DESIGNER:
            hook, info = resolve_backtest_hook()  # auto-detects Agent 4's services.quant hook when importable
            _HOOK_INFO.clear()
            _HOOK_INFO.update(info)
            _DESIGNER["d"] = DesignerService(_governor(), memory(), hook=hook)
        _DESIGNER["d"].governor = _governor()
        _DESIGNER["d"].memory = memory()
        return _DESIGNER["d"]


class DesignPayload(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    answers: dict[str, str] = Field(default_factory=dict)
    actor: str | None = Field(default=None, max_length=80, description="Claim only; the principal is the author (SEC-016)")


class RslPayload(BaseModel):
    source: str = Field(min_length=1, max_length=20_000)


class DecisionPayload(BaseModel):
    decision: Literal["approve", "reject"]
    actor: str | None = Field(default=None, min_length=1, max_length=80,
                              description="Optional; must equal the authenticated principal (SEC-016)")
    actor_kind: Literal["human", "machine"] = "human"
    rationale: str = Field(default="", max_length=2000)


def _cand_error(exc: GovernanceRefusal):
    return ai_refusal(exc.code, str(exc))


@router.post("/strategy/design")
async def strategy_design(payload: DesignPayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    actor = caller.bind(payload.actor, strict=False)
    try:
        return designer().design(payload.text, answers=payload.answers, actor=actor)
    except GovernanceRefusal as exc:
        raise _cand_error(exc) from exc


@router.post("/strategy/validate")
async def strategy_validate(payload: RslPayload) -> dict[str, Any]:
    return validate_rsl(payload.source)


@router.get("/strategy/candidates/{cid}")
async def strategy_candidate(cid: str) -> dict[str, Any]:
    try:
        return designer().get(cid)
    except GovernanceRefusal as exc:
        raise _cand_error(exc) from exc


def _owners(d: DesignerService, cid: str) -> set[str]:
    from services.chart_api.ai_authz import originators

    return originators(d.get(cid), lambda x: d.candidates.get(x))


@router.post("/strategy/candidates/{cid}/backtest")
async def strategy_backtest(cid: str, caller: AICaller = guard("author")) -> dict[str, Any]:
    from services.chart_api.ai_authz import check_candidate_author

    try:
        d = designer()
        check_candidate_author(caller, _owners(d, cid))
        return d.request_backtest(cid, actor=caller.id)
    except GovernanceRefusal as exc:
        raise _cand_error(exc) from exc


@router.post("/strategy/candidates/{cid}/review")
async def strategy_review(cid: str, caller: AICaller = guard("reviewer")) -> dict[str, Any]:
    from services.chart_api.ai_authz import check_reviewer

    try:
        d = designer()
        check_reviewer(caller, _owners(d, cid))
        return d.submit_for_review(cid, actor=caller.id)
    except GovernanceRefusal as exc:
        raise _cand_error(exc) from exc


@router.post("/strategy/candidates/{cid}/decision")
async def strategy_decision(cid: str, payload: DecisionPayload, caller: AICaller = guard("approver")) -> dict[str, Any]:
    from services.chart_api.ai_authz import check_approver, reviewer_of

    actor = caller.bind(payload.actor, strict=True)
    try:
        d = designer()
        check_approver(caller, _owners(d, cid), reviewer_of(d.get(cid)))
        return d.decide(cid, decision=payload.decision, actor=actor,
                        actor_kind=caller.kind(payload.actor_kind), rationale=payload.rationale)
    except GovernanceRefusal as exc:
        raise _cand_error(exc) from exc


# --------------------------------------------------------------------------- research loop (wave 2)

from services.ai_brain.research_loop import ResearchBudget, ResearchLoop  # noqa: E402


class ResearchBudgetPayload(BaseModel):
    max_iterations: int = 2
    max_backtests: int = 4
    max_wall_seconds: float = 30.0


class ResearchPayload(BaseModel):
    text: str = Field(min_length=1, max_length=1000, description="Hypothesis / strategy idea (Persian or English)")
    answers: dict[str, str] = Field(default_factory=dict)
    actor: str | None = Field(default=None, max_length=80, description="Claim only; the principal runs the loop (SEC-016)")
    data_mode: Literal["synthetic", "real"] = "synthetic"
    budget: ResearchBudgetPayload = Field(default_factory=ResearchBudgetPayload)
    horizon_days: int = 30
    force: bool = False


@router.get("/research/hook")
async def research_hook() -> dict[str, Any]:
    """Which BacktestHook implementation the research loop is using (auto-detected)."""
    d = designer()
    return {"hook": dict(_HOOK_INFO) or {"hook": type(d.hook).__name__}}


@router.post("/research/run")
async def research_run(payload: ResearchPayload, caller: AICaller = guard("author")) -> dict[str, Any]:
    """Bounded research loop: hypothesis → RSL → backtest (hook) → skeptic → memory + prediction.

    Synthetic dry-run only; ``data_mode=real`` is refused while AI2_ENABLED=0 (503, ai_code
    AI2_DISABLED_G2_NOT_PASSED). Budgets above ceilings → 422; kill switch → stops the run."""
    from fastapi.concurrency import run_in_threadpool

    from services.chart_api.ai_authz import record_lesson_origin

    actor = caller.bind(payload.actor, strict=False)
    d = designer()
    loop = ResearchLoop(_governor(), memory(), d, hook_info=dict(_HOOK_INFO))
    try:
        out = await run_in_threadpool(lambda: loop.run(
            payload.text, answers=payload.answers, actor=actor,
            budget=ResearchBudget(**payload.budget.model_dump()), data_mode=payload.data_mode,
            horizon_days=payload.horizon_days, force=payload.force))
    except GovernanceRefusal as exc:
        raise ai_refusal(exc.code, str(exc)) from exc
    lesson = out.get("lesson_proposal") if isinstance(out, dict) else None
    if isinstance(lesson, dict) and lesson.get("lesson_id"):  # the loop proposed it on this principal's behalf
        record_lesson_origin(lesson["lesson_id"], actor)
    return out


@router.get("/research/runs/{run_id}")
async def research_run_get(run_id: str) -> dict[str, Any]:
    eps = memory().search(run_id=run_id, limit=200)
    if not eps:
        raise ai_refusal("UNKNOWN_RUN", f"no research episodes for {run_id}")
    return {"run_id": run_id, "episodes": list(reversed(eps))}


# --------------------------------------------------------------------------- explainability (wave 2)

from pydantic import model_validator  # noqa: E402

from services.ai_brain.contracts import AnalysisOutput as _AnalysisOutput  # noqa: E402
from services.ai_brain.explain import UnknownItem, compose, why  # noqa: E402


class _AnalysisRef(BaseModel):
    """Either the analysis input (recomputed deterministically) or a previously returned output
    (re-validated by the contract's grounding rules before use)."""

    analysis_input: AnalysisInput | None = None
    analysis: _AnalysisOutput | None = None

    @model_validator(mode="after")
    def _one(self) -> "_AnalysisRef":
        if (self.analysis_input is None) == (self.analysis is None):
            raise ValueError("send exactly one of analysis_input or analysis")
        return self

    def resolve(self) -> _AnalysisOutput:
        if self.analysis is not None:
            return self.analysis
        try:
            return analyze(self.analysis_input)
        except AnalysisRefused as exc:
            raise ai_refusal(exc.code, str(exc)) from exc


class ExplainPayload(_AnalysisRef):
    lang: Literal["fa", "en", "both"] = "fa"
    depth: Literal["summary", "full"] = "full"


class WhyPayload(_AnalysisRef):
    item_id: str = Field(min_length=1, max_length=200)


@router.post("/explain")
async def explain(payload: ExplainPayload) -> dict[str, Any]:
    """Bilingual narrative where every sentence renders exactly one contract item (ref = claim/scenario/
    conflict/uncertainty id). No sentence adds a number or a claim of its own."""
    out = payload.resolve()
    langs = ["fa", "en"] if payload.lang == "both" else [payload.lang]
    return {"analysis_digest": out.output_digest, **{lg: compose(out, lg, payload.depth) for lg in langs}}


@router.post("/why")
async def why_endpoint(payload: WhyPayload) -> dict[str, Any]:
    """Evidence chain behind one item: the item, the claims it rests on, every evidence record and,
    when analysis_input was sent, the input bars those records point at."""
    out = payload.resolve()
    try:
        return why(out, payload.item_id, payload.analysis_input)
    except UnknownItem as exc:
        raise ai_refusal("UNKNOWN_CLAIM", f"no item {payload.item_id!r} in this analysis") from exc
