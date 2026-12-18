"""/v1 routes. Transport only: every computation runs in chart-core via the
engine bridge, every trust label comes from services/chart_api/trust.py."""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Query
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from services.chart_api.ai_authz import API_KEY_SCHEME
from services.chart_api.auth import check_api_key
from services.chart_api.engine_bridge import EngineRefusal, EngineUnavailable, get_engine
from services.chart_api.governance import Gates
from services.chart_api.lifecycle import REGISTRY, Evidence, LifecycleError, LifecycleState
from services.chart_api.trust import Provenance, SeriesProvenance
from services.chart_api.v1 import API_VERSION, CONTRACT_VERSION
from services.chart_api.v1 import models as m
from services.chart_api.v1.errors import REFUSAL_RESPONSES, Refusal, RefusalCode
from services.chart_api.version import PRODUCT_VERSION

router = APIRouter(prefix="/v1", tags=["chart-api-v1"], responses=REFUSAL_RESPONSES)

MAX_DAILY_SPAN_DAYS = 3660
MAX_INTRADAY_SPAN_DAYS = 31


async def engine(op: str, args: dict[str, Any] | None = None) -> Any:
    try:
        return await run_in_threadpool(get_engine().call, op, args or {})
    except EngineUnavailable as exc:
        raise Refusal(RefusalCode.ENGINE_UNAVAILABLE, str(exc)) from exc
    except EngineRefusal as exc:
        raise Refusal(exc.code, str(exc), exc.detail) from exc


async def require_key(x_api_key: str | None = Header(default=None, alias="X-API-Key")) -> None:
    from fastapi import HTTPException

    try:
        check_api_key(x_api_key)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        raise Refusal(detail.get("code", "AUTH_INVALID"), detail.get("message", "unauthorized")) from exc


# ---------------------------------------------------------------- meta

@router.get("/meta", response_model=m.Meta)
async def meta() -> dict[str, Any]:
    gates = Gates.from_env()
    info = await engine("meta")
    return {
        "api_version": API_VERSION,
        "contract_version": CONTRACT_VERSION,
        "product_version": PRODUCT_VERSION,
        "engine": f"{info['engine']}@{info['version']}",
        "data_class": "SYNTHETIC_OR_PAPER",
        "live_market_data": gates.live_market_data,
        "gates": gates.as_dict(),
    }


# ---------------------------------------------------------------- instruments & search

Market = Literal["IR_TSE", "IR_IFB", "FOREX", "US_INDEX"]


@router.get("/instruments", response_model=m.InstrumentList)
async def list_instruments(market: Market | None = None) -> dict[str, Any]:
    items = await engine("instruments.list", {"market": market})
    return {"count": len(items), "instruments": items}


@router.get("/instruments/{instrument_id}", response_model=m.Instrument)
async def get_instrument(instrument_id: str) -> dict[str, Any]:
    return await engine("instruments.get", {"id": instrument_id})


@router.get("/search", response_model=m.SearchResult)
async def search(q: str = Query(min_length=1, max_length=64), market: Market | None = None, limit: int = Query(20, ge=1, le=100)) -> dict[str, Any]:
    hits = await engine("instruments.search", {"q": q, "market": market, "limit": limit})
    return {"query": q, "count": len(hits), "hits": hits}


# ---------------------------------------------------------------- calendars

@router.get("/calendars", response_model=m.CalendarList)
async def calendars() -> dict[str, Any]:
    return {"calendars": await engine("calendars.list")}


@router.get("/calendars/{calendar_id}", response_model=m.CalendarDetail)
async def calendar(calendar_id: str) -> dict[str, Any]:
    return await engine("calendars.get", {"id": calendar_id})


@router.get("/calendars/{calendar_id}/days", response_model=m.TradingDays, response_model_by_alias=True)
async def trading_days(calendar_id: str, from_: date = Query(alias="from"), to: date = Query()) -> dict[str, Any]:
    if (to - from_).days > MAX_DAILY_SPAN_DAYS:
        raise Refusal(RefusalCode.RANGE_TOO_LARGE, f"range exceeds {MAX_DAILY_SPAN_DAYS} days")
    if to < from_:
        raise Refusal(RefusalCode.INVALID_INPUT, "'to' precedes 'from'")
    days = await engine("calendars.days", {"id": calendar_id, "from": from_.isoformat(), "to": to.isoformat()})
    return {"calendar_id": calendar_id, "from": from_.isoformat(), "to": to.isoformat(), "count": len(days), "days": days}


@router.get("/calendars/{calendar_id}/sessions", response_model=m.TradingDayStatus)
async def sessions(calendar_id: str, day: date = Query(alias="date")) -> dict[str, Any]:
    return await engine("calendars.status", {"id": calendar_id, "date": day.isoformat()})


@router.get("/jalali", response_model=m.JalaliConversion)
async def jalali(gregorian: str | None = Query(None, max_length=10), jalali: str | None = Query(None, max_length=12)) -> dict[str, Any]:
    if (gregorian is None) == (jalali is None):
        raise Refusal(RefusalCode.INVALID_INPUT, "pass exactly one of 'gregorian' (YYYY-MM-DD) or 'jalali' (YYYY/MM/DD)")
    if gregorian is not None:
        return await engine("jalali.fromGregorian", {"date": gregorian})
    return await engine("jalali.toGregorian", {"date": jalali})


# ---------------------------------------------------------------- bars

INTRADAY_UNITS = ("s", "m", "h")


@router.get("/bars", response_model=m.BarSeries)
async def bars(
    instrument: str = Query(max_length=64),
    timeframe: str = Query("1D", max_length=12),
    from_: date = Query(alias="from"),
    to: date = Query(),
    source: Literal["synthetic", "provider"] = "synthetic",
    seed: int = Query(7, ge=0, le=2**31 - 1),
    start_price: float = Query(1000.0, gt=0, le=1e12),
) -> dict[str, Any]:
    if source == "provider":
        gates = Gates.from_env()
        raise Refusal(
            RefusalCode.LIVE_DATA_GATED,
            "provider data is unavailable: LIVE_MARKET_DATA_ENABLED is closed and no provider is admitted",
            {"live_market_data": gates.live_market_data},
        )
    if to < from_:
        raise Refusal(RefusalCode.INVALID_INPUT, "'to' precedes 'from'")
    span = (to - from_).days
    intraday = timeframe[-1:] in INTRADAY_UNITS
    limit = MAX_INTRADAY_SPAN_DAYS if intraday else MAX_DAILY_SPAN_DAYS
    if span > limit:
        raise Refusal(RefusalCode.RANGE_TOO_LARGE, f"{'intraday' if intraday else 'daily'} range is limited to {limit} days")
    result = await engine(
        "bars.series",
        {"instrument": instrument, "timeframe": timeframe, "from": from_.isoformat(), "to": to.isoformat(), "seed": seed, "startPrice": start_price},
    )
    label = SeriesProvenance(Provenance.SEEDED_FIXTURE, verified=False)
    return {
        "instrument_id": result["instrumentId"],
        "timeframe": timeframe,
        "timeframe_label": result["timeframeLabel"],
        "base_timeframe": result["baseTimeframe"],
        "calendar_id": result["calendarId"],
        "count": len(result["bars"]),
        "label": {
            "trust": label.resolve_trust().value,
            "provenance": label.provenance.value,
            "verified": label.verified,
            "source": "synthetic",
            "note": "seeded synthetic series inside the instrument's price-limit band — not market data",
        },
        "bars": result["bars"],
        "generator": result.get("generator"),
    }


# ---------------------------------------------------------------- lifecycle (mutating routes need an API key)

class V1CreateStrategy(BaseModel):
    strategy_id: str = Field(min_length=1, max_length=128)
    author: str | None = Field(None, min_length=1, max_length=128)  # claim only; principal is the author (SEC-001)


class V1Transition(BaseModel):
    target: LifecycleState
    actor: str | None = Field(None, min_length=1, max_length=128)  # claim only; principal is the actor (SEC-001)
    actor_kind: Literal["human", "machine"] = "human"
    evidence: dict[str, Any] = Field(default_factory=dict)
    note: str = Field("", max_length=2000)


_EVIDENCE_FIELDS = set(Evidence.__dataclass_fields__)


@router.get("/lifecycle")
async def v1_list_strategies() -> dict[str, Any]:
    return {"strategies": REGISTRY.list(), "persistent": REGISTRY.store is not None}


@router.get("/lifecycle/{strategy_id}")
async def v1_get_strategy(strategy_id: str) -> dict[str, Any]:
    try:
        return REGISTRY.get(strategy_id).snapshot()
    except LifecycleError as exc:
        raise Refusal(RefusalCode.NOT_FOUND, str(exc), {"lifecycle_code": exc.code}) from exc


def _v1_principal(action: str, strategy_id: str, key: str | None, claimed: str | None):
    """Authenticate via the lifecycle guard (audits failures) and map to the v1 envelope."""
    from fastapi import HTTPException

    from services.chart_api import lifecycle_guard

    try:
        return lifecycle_guard.authenticate_for(action, strategy_id, key, claimed)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        raise Refusal(detail.get("code", "AUTH_INVALID"), detail.get("message", "unauthorized")) from exc


def _v1_guard_refusal(err) -> Refusal:
    code = {403: RefusalCode.FORBIDDEN, 404: RefusalCode.NOT_FOUND}.get(err.status)
    if code is None:
        code = RefusalCode.CONFLICT if err.code == "DUPLICATE" else RefusalCode.LIFECYCLE_REFUSED
    return Refusal(code, err.message, {"lifecycle_code": err.code})


@router.post("/lifecycle", status_code=201)
async def v1_create_strategy(payload: V1CreateStrategy, x_api_key: str | None = Depends(API_KEY_SCHEME)) -> dict[str, Any]:
    from services.chart_api import lifecycle_guard

    principal = _v1_principal("create", payload.strategy_id, x_api_key, payload.author)
    try:
        return lifecycle_guard.create_strategy(principal, payload.strategy_id, payload.author).snapshot()
    except lifecycle_guard.GuardError as err:
        raise _v1_guard_refusal(err) from err


@router.post("/lifecycle/{strategy_id}/transition")
async def v1_transition(strategy_id: str, payload: V1Transition, x_api_key: str | None = Depends(API_KEY_SCHEME)) -> dict[str, Any]:
    from services.chart_api import lifecycle_guard

    unknown = set(payload.evidence) - _EVIDENCE_FIELDS
    if unknown:
        raise Refusal(RefusalCode.INVALID_INPUT, f"unknown evidence fields: {sorted(unknown)}")
    principal = _v1_principal(f"transition:{payload.target.value}", strategy_id, x_api_key, payload.actor)
    try:
        record, lifecycle, issued = lifecycle_guard.transition(
            principal, strategy_id, payload.target, claimed_actor=payload.actor, actor_kind=payload.actor_kind,
            evidence=payload.evidence, note=payload.note,
        )
    except lifecycle_guard.GuardError as err:
        raise _v1_guard_refusal(err) from err
    return {
        "transition": {"seq": record.seq, "from": record.from_state.value, "to": record.to_state.value, "actor": record.actor},
        "issued": issued,
        "strategy": lifecycle.snapshot(),
    }


class V1ValidationReportRequest(BaseModel):
    source: str = Field(min_length=1, max_length=20_000, description="RSL-1 program text (compiled, never executed)")


@router.post("/lifecycle/{strategy_id}/validation-report", status_code=201)
async def v1_issue_validation_report(strategy_id: str, payload: V1ValidationReportRequest,
                                     x_api_key: str | None = Depends(API_KEY_SCHEME)) -> dict[str, Any]:
    """SEC-002: the server compiles the RSL-1 source (upstream compiler) and issues the
    validation report (author of the strategy only). VALIDATED accepts only an issued id."""
    from services.chart_api import lifecycle_guard

    principal = _v1_principal("validation-report", strategy_id, x_api_key, None)
    try:
        return lifecycle_guard.issue_validation_report(principal, strategy_id, payload.source)
    except lifecycle_guard.GuardError as err:
        raise _v1_guard_refusal(err) from err


# ---------------------------------------------------------------- constructions (D1)

@router.get("/constructions", response_model=m.ConstructionCatalog)
async def constructions_catalog() -> dict[str, Any]:
    items = await engine("constructions.catalog")
    return {"version": items[0]["version"] if items else "", "constructions": items}


@router.post("/constructions/{construction_id}", response_model=m.ConstructionResult)
async def construct(construction_id: str, payload: m.ConstructionRequest) -> dict[str, Any]:
    result = await engine(
        "constructions.build",
        {
            "id": construction_id,
            "bars": [b.model_dump() for b in payload.bars] if payload.bars is not None else None,
            "ticks": payload.ticks,
            "params": payload.params,
        },
    )
    core_keys = {"id", "version", "output", "params", "count", "data", "declaration"}
    return {
        **{k: result[k] for k in core_keys},
        # A derived series never carries more trust than its input; HISTORICAL cannot be asserted by a caller.
        "trust": payload.input_trust,
        "extra": {k: v for k, v in result.items() if k not in core_keys},
    }


# ---------------------------------------------------------------- AGENT4 wave-2 data/quant routers (indicators, backtest, walk-forward, alerts, screener)
from services.chart_api.v1.indicator_routes import router as _indicator_router  # noqa: E402

router.include_router(_indicator_router)
from services.quant.api import router as _quant_router  # noqa: E402

router.include_router(_quant_router)
from services.quant.signal_api import router as _signal_router  # noqa: E402

router.include_router(_signal_router)
