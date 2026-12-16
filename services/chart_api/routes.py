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

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from services.chart_api.ai_analysis import AnalysisDisabled, AnalysisRequest, analyse, audit_record
from services.chart_api.backtest_envelope import (
    BacktestRequest,
    CostModel,
    EnvelopeError,
    build_envelope,
    verify_envelope,
)
from services.chart_api import lifecycle_guard
from services.chart_api.auth import peek_principal
from services.chart_api.governance import Gates
from services.chart_api.lifecycle import REGISTRY, Evidence, LifecycleError, LifecycleState
from services.chart_api.security_policy import ClientTrustRefused, check_client_trust_fields, server_trust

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
    reviewer: str | None = None  # must equal the authenticated principal when given (SEC-001)
    decision: Literal["approve", "reject", "request-changes"]


class ApprovalPayload(BaseModel):
    approver: str | None = None  # must equal the authenticated principal when given (SEC-001)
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
    strategy_id: str = Field(min_length=1, max_length=128)
    # SEC-001: a claim only; the author is the authenticated principal.
    author: str | None = Field(default=None, max_length=128)


class TransitionPayload(BaseModel):
    target: LifecycleState
    # SEC-001: a claim only; the actor is the authenticated principal.
    actor: str | None = Field(default=None, max_length=128)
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


def _guard_http(err: lifecycle_guard.GuardError) -> HTTPException:
    return HTTPException(status_code=err.status, detail={"code": err.code, "message": err.message})


@router.post("/lifecycle", status_code=201)
async def create_strategy(payload: CreateStrategyPayload, x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> dict[str, Any]:
    principal = lifecycle_guard.authenticate_for("create", payload.strategy_id, x_api_key, payload.author)
    try:
        lifecycle = lifecycle_guard.create_strategy(principal, payload.strategy_id, payload.author)
    except lifecycle_guard.GuardError as err:
        raise _guard_http(err) from err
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


@router.get("/lifecycle/{strategy_id}/audit")
async def lifecycle_audit(strategy_id: str) -> dict[str, Any]:
    """Append-only, hash-chained audit entries for one strategy (principal ids, never keys)."""
    return {"strategy_id": strategy_id, "entries": lifecycle_guard.audit_entries(strategy_id)}


@router.post("/lifecycle/{strategy_id}/transition")
async def transition(strategy_id: str, payload: TransitionPayload, x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> dict[str, Any]:
    principal = lifecycle_guard.authenticate_for(f"transition:{payload.target.value}", strategy_id, x_api_key, payload.actor)
    try:
        record, lifecycle, issued = lifecycle_guard.transition(
            principal,
            strategy_id,
            payload.target,
            claimed_actor=payload.actor,
            actor_kind=payload.actor_kind,
            evidence=payload.evidence.model_dump(exclude_none=True),
            note=payload.note,
        )
    except lifecycle_guard.GuardError as err:
        raise _guard_http(err) from err
    return {
        "issued": issued,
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


class ValidationReportRequest(BaseModel):
    source: str = Field(min_length=1, max_length=20_000, description="RSL-1 program text (compiled, never executed)")


@router.post("/lifecycle/{strategy_id}/validation-report", status_code=201)
async def issue_validation_report(strategy_id: str, payload: ValidationReportRequest,
                                  x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> dict[str, Any]:
    """SEC-002: server-issued validation report (author only). Pass its ``id`` as
    ``evidence.validation_report.id`` on the VALIDATED transition."""
    principal = lifecycle_guard.authenticate_for("validation-report", strategy_id, x_api_key)
    try:
        return lifecycle_guard.issue_validation_report(principal, strategy_id, payload.source)
    except lifecycle_guard.GuardError as err:
        raise _guard_http(err) from err


def _server_owned_trust(payload: "EnvelopePayload") -> tuple[str, bool]:
    """SEC-003: refuse client trust claims; the server assigns SYNTHETIC_OR_PAPER."""
    try:
        check_client_trust_fields(payload.verified, payload.trust_level)
    except ClientTrustRefused as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
    return server_trust()


@router.post("/backtest/envelope")
async def create_envelope(payload: EnvelopePayload, x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> dict[str, Any]:
    trust_level, verified = _server_owned_trust(payload)
    try:
        envelope = build_envelope(
            request=payload.request.to_request(),
            bars=[b.model_dump() for b in payload.bars],
            metrics=payload.metrics,
            verified=verified,
            trust_level=trust_level,
        )
    except EnvelopeError as exc:
        raise HTTPException(status_code=422, detail={"code": exc.code, "message": str(exc)}) from exc
    body = envelope.as_dict()
    # SEC-002: only an envelope built by an authenticated author is issued evidence.
    body["issued"] = lifecycle_guard.issue_envelope(peek_principal(x_api_key), body, payload.request.strategy_id)
    return body


class VerifyPayload(EnvelopePayload):
    envelope_id: str


@router.post("/backtest/envelope/verify")
async def check_envelope(payload: VerifyPayload) -> dict[str, Any]:
    """Re-derive the envelope id from the inputs and report whether it still matches."""
    trust_level, verified = _server_owned_trust(payload)
    try:
        rebuilt = build_envelope(
            request=payload.request.to_request(),
            bars=[b.model_dump() for b in payload.bars],
            metrics=payload.metrics,
            verified=verified,
            trust_level=trust_level,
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
