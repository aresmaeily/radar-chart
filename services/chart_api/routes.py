"""Product endpoints that belong to the chart product, not to the website.

Four surfaces, all narrow:

- ``/api/v10/chart/lifecycle`` — governance state machine, read and transition;
- ``/api/v10/chart/backtest/envelope`` — build and re-verify a reproducibility
  envelope around a run;
- ``/api/v10/chart/analysis`` — AI chart analysis, which refuses while AI-2 is off;
- ``/api/v10/chart/programs`` — read-only RSL program metadata, kept separate
  from declarative indicator packages.

The routers here are the only place where transport touches these modules. The
rules live in the modules themselves and are tested there.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from services.chart_api.ai_analysis import AnalysisDisabled, AnalysisRequest, analyse, audit_record
from services.chart_api.backtest_envelope import (
    BacktestRequest,
    CostModel,
    EnvelopeError,
    build_envelope,
    verify_envelope,
)
from services.chart_api.auth import require_api_key
from services.chart_api.governance import Gates
from services.chart_api.lifecycle import REGISTRY, Evidence, LifecycleError, LifecycleState

router = APIRouter(prefix="/api/v10/chart", tags=["chart-product"])


class BarsPayload(BaseModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float | None = 0


class ValidationReport(BaseModel):
    id: str | None = None
    blocking_problems: list[str] = Field(default_factory=list)
    checks: int | None = None


class ReviewPayload(BaseModel):
    reviewer: str
    decision: Literal["approve", "reject", "request-changes"]


class ApprovalPayload(BaseModel):
    approver: str
    rationale: str


class EvidencePayload(BaseModel):
    validation_report: ValidationReport | None = None
    backtest_envelope_id: str | None = None
    dataset_hash: str | None = None
    review: ReviewPayload | None = None
    approval: ApprovalPayload | None = None
    approval_id: str | None = None

    def to_evidence(self) -> Evidence:
        return Evidence(
            validation_report=self.validation_report.model_dump() if self.validation_report else None,
            backtest_envelope_id=self.backtest_envelope_id,
            dataset_hash=self.dataset_hash,
            review=self.review.model_dump() if self.review else None,
            approval=self.approval.model_dump() if self.approval else None,
            approval_id=self.approval_id,
        )


class CreateStrategyPayload(BaseModel):
    strategy_id: str
    author: str


class TransitionPayload(BaseModel):
    target: LifecycleState
    actor: str
    actor_kind: Literal["human", "machine"] = "human"
    evidence: EvidencePayload = Field(default_factory=EvidencePayload)
    note: str = ""


class CostModelPayload(BaseModel):
    commission_bps: float = 0
    slippage_bps: float = 0
    spread_bps: float = 0
    same_bar_policy: str = "close"

    def to_model(self) -> CostModel:
        return CostModel(**self.model_dump())


class EnvelopeRequestPayload(BaseModel):
    strategy_id: str
    strategy_source: str
    symbol: str
    timeframe: str
    params: dict[str, Any] = Field(default_factory=dict)
    cost_model: CostModelPayload = Field(default_factory=CostModelPayload)
    seed: int
    start_index: int = 0
    end_index: int | None = None

    def to_request(self) -> BacktestRequest:
        return BacktestRequest(
            strategy_id=self.strategy_id,
            strategy_source=self.strategy_source,
            symbol=self.symbol,
            timeframe=self.timeframe,
            params=self.params,
            cost_model=self.cost_model.to_model(),
            seed=self.seed,
            start_index=self.start_index,
            end_index=self.end_index,
        )


class EnvelopePayload(BaseModel):
    request: EnvelopeRequestPayload
    bars: list[BarsPayload]
    metrics: dict[str, Any] = Field(default_factory=dict)
    verified: bool = False
    trust_level: str | None = None


class AnalysisPayload(BaseModel):
    symbol: str
    timeframe: str
    bars: list[BarsPayload]
    question: str = ""


@router.get("/programs")
async def list_programs() -> dict[str, Any]:
    """Read-only RSL program metadata.

    Programs are owned by the migrated strategy service, not by this process.
    This endpoint returns an empty list with an explicit reason rather than
    pretending the registry is local.
    """
    return {
        "track": "rsl-program",
        "programs": [],
        "note": "RSL programs are registered through the migrated strategy service; "
        "this endpoint never executes program source.",
        "execution": "disabled",
        "separate_from": "indicator-packages",
    }


@router.post("/lifecycle", status_code=201, dependencies=[Depends(require_api_key)])
async def create_strategy(payload: CreateStrategyPayload) -> dict[str, Any]:
    try:
        lifecycle = REGISTRY.create(payload.strategy_id, payload.author)
    except LifecycleError as exc:
        raise HTTPException(status_code=409, detail={"code": exc.code, "message": str(exc)}) from exc
    return lifecycle.snapshot()


@router.get("/lifecycle")
async def list_strategies() -> dict[str, Any]:
    return {"strategies": REGISTRY.list()}


@router.get("/lifecycle/{strategy_id}")
async def get_strategy(strategy_id: str) -> dict[str, Any]:
    try:
        return REGISTRY.get(strategy_id).snapshot()
    except LifecycleError as exc:
        raise HTTPException(status_code=404, detail={"code": exc.code, "message": str(exc)}) from exc


@router.post("/lifecycle/{strategy_id}/transition", dependencies=[Depends(require_api_key)])
async def transition(strategy_id: str, payload: TransitionPayload) -> dict[str, Any]:
    try:
        lifecycle = REGISTRY.get(strategy_id)
    except LifecycleError as exc:
        raise HTTPException(status_code=404, detail={"code": exc.code, "message": str(exc)}) from exc
    try:
        record = lifecycle.transition(
            payload.target,
            actor=payload.actor,
            actor_kind=payload.actor_kind,
            evidence=payload.evidence.to_evidence(),
            note=payload.note,
        )
    except LifecycleError as exc:
        lifecycle.reject(actor=payload.actor, reason=str(exc))
        raise HTTPException(status_code=409, detail={"code": exc.code, "message": str(exc)}) from exc
    return {
        "transition": {
            "seq": record.seq,
            "from": record.from_state.value,
            "to": record.to_state.value,
            "actor": record.actor,
            "actor_kind": record.actor_kind,
            "at": record.at,
        },
        "strategy": lifecycle.snapshot(),
    }


@router.post("/backtest/envelope")
async def create_envelope(payload: EnvelopePayload) -> dict[str, Any]:
    try:
        envelope = build_envelope(
            request=payload.request.to_request(),
            bars=[b.model_dump() for b in payload.bars],
            metrics=payload.metrics,
            verified=payload.verified,
            trust_level=payload.trust_level,
        )
    except EnvelopeError as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
    return envelope.as_dict()


class VerifyPayload(EnvelopePayload):
    envelope_id: str


@router.post("/backtest/envelope/verify")
async def check_envelope(payload: VerifyPayload) -> dict[str, Any]:
    """Re-derive the envelope id from the inputs and report whether it still matches."""
    try:
        rebuilt = build_envelope(
            request=payload.request.to_request(),
            bars=[b.model_dump() for b in payload.bars],
            metrics=payload.metrics,
            verified=payload.verified,
            trust_level=payload.trust_level,
        )
    except EnvelopeError as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
    return {
        "matches": rebuilt.envelope_id == payload.envelope_id,
        "expected": rebuilt.envelope_id,
        "supplied": payload.envelope_id,
        "dataset_hash": rebuilt.dataset_hash,
    }


@router.post("/analysis")
async def analysis(payload: AnalysisPayload) -> dict[str, Any]:
    request = AnalysisRequest(
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        bars=[b.model_dump() for b in payload.bars],
        question=payload.question,
    )
    record = audit_record(request)
    try:
        result = analyse(request)
    except AnalysisDisabled as exc:
        return {
            "analysis": None,
            "advisory_only": True,
            "code": exc.code,
            "message": str(exc),
            "audit": {
                "requested_at": record.requested_at,
                "outcome": record.outcome,
                "trust": record.trust,
                "prompt_version": record.prompt_version,
            },
            "gates": Gates.from_env().as_dict(),
        }
    return {"analysis": result, "advisory_only": True, "audit": record.requested_at}
