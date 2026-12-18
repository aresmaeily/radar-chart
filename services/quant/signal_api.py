"""/v1/alerts and /v1/screener routes (D8, D9)."""

from __future__ import annotations

import threading
from datetime import date, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from services.chart_api.engine_bridge import EngineRefusal, EngineUnavailable, get_engine
from services.chart_api.governance import Gates
from services.chart_api.v1 import models as m
from services.chart_api.v1.errors import Refusal, RefusalCode
from services.quant import screener as scr
from services.chart_api.auth import Principal
from services.quant.alerts import AlertEngine, AlertError
from services.quant.authz import require_author
from services.quant.service import engine_indicators
from services.quant.strategies import StrategyError

router = APIRouter(tags=["quant-v1-signals"])

_ENGINE: AlertEngine | None = None
_ENGINE_LOCK = threading.Lock()


def alert_engine() -> AlertEngine:
    """Process singleton; state persists as JSON under the runtime data dir (never upstream/)."""
    global _ENGINE
    with _ENGINE_LOCK:
        if _ENGINE is None:
            from services.chart_api.data_dir import ensure_runtime_data_dir

            _ENGINE = AlertEngine(Gates.from_env, persist_path=ensure_runtime_data_dir() / "quant_alerts.json")
        return _ENGINE


def reset_alert_engine_for_tests() -> None:
    global _ENGINE
    with _ENGINE_LOCK:
        _ENGINE = None


def engine_mtf(bars: list[dict], condition: dict, calendar_id: str | None) -> dict:
    """chart-core evaluateMtfCondition via the engine bridge (one implementation for server and browser)."""
    try:
        return get_engine().call("alerts.mtf", {"bars": bars, "condition": condition, "calendarId": calendar_id})
    except EngineRefusal as exc:
        raise AlertError(exc.code if exc.code in RefusalCode.__members__ else "INVALID_INPUT", str(exc), exc.detail) from exc


def _refuse(exc: Exception) -> Refusal:
    if isinstance(exc, AlertError) and exc.code == "LOOKAHEAD":
        return Refusal(RefusalCode.ENGINE_ERROR, str(exc), {"alert_code": "LOOKAHEAD"})
    if isinstance(exc, StrategyError):
        code = exc.code if exc.code in RefusalCode.__members__ else "INVALID_INPUT"
        return Refusal(code, str(exc), exc.detail)
    if isinstance(exc, EngineUnavailable):
        return Refusal(RefusalCode.ENGINE_UNAVAILABLE, str(exc))
    if isinstance(exc, EngineRefusal):
        return Refusal(exc.code, str(exc), exc.detail)
    raise exc


def _synthetic(instrument: str, timeframe: str, as_of: date, lookback_days: int, seed: int) -> list[dict]:
    res = get_engine().call("bars.series", {"instrument": instrument, "timeframe": timeframe, "from": (as_of - timedelta(days=lookback_days)).isoformat(),
                                             "to": as_of.isoformat(), "seed": seed, "startPrice": 10_000.0})
    return res["bars"]


# ------------------------------------------------------------------------------------------- alerts

class AlertCreate(BaseModel):
    instrument: str = Field(min_length=1, max_length=64)
    timeframe: str = Field("1D", max_length=12)
    kind: Literal["price", "indicator", "channel", "pct_move", "mtf"]
    params: dict[str, Any] = Field(description="kind-specific; mtf: {logic: all|any, legs: [{timeframe, left, op: > < >= <= cross_up cross_down, right}], calendar_id?} "
                                               "where left/right are 'close', a finite number, or {kind:'indicator', id, params, output?}; the rule's timeframe is the base")
    trigger: Literal["once", "every"] = "once"
    cooldown_bars: int = Field(0, ge=0, le=10_000)
    channels: list[str] = Field(default_factory=lambda: ["in_app"], max_length=6)
    expires_at: int | None = None
    armed_at: int | None = Field(None, description="bar time (ms) the alert is armed at; default: last closed bar at first evaluation")
    note: str = Field("", max_length=500)


class AlertEvaluate(BaseModel):
    ids: list[str] | None = Field(None, max_length=500)
    as_of: date = Field(default_factory=lambda: date(2026, 12, 15))
    lookback_days: int = Field(400, ge=5, le=3660)
    seed: int = Field(7, ge=0, le=2**31 - 1)
    forming_last: bool = False
    bars: dict[str, list[m.Bar]] | None = Field(None, description="optional caller bars keyed by instrument id (else seeded synthetic series)")


@router.get("/alerts")
async def list_alerts() -> dict[str, Any]:
    eng = alert_engine()
    gates = Gates.from_env()
    return {"count": len(eng.rules), "alerts": list(eng.rules.values()), "external_notifications": gates.external_notifications,
            "delivery_note": "in-app only; external channels are blocked while EXTERNAL_NOTIFICATIONS_ENABLED=0"}


@router.post("/alerts", status_code=201)
async def create_alert(payload: AlertCreate, principal: Principal = Depends(require_author)) -> dict[str, Any]:
    eng = alert_engine()
    try:
        if payload.kind == "mtf":
            # Timeframe nesting / operand rules are chart-core's (same validator the browser uses); refusals are audited.
            from services.quant.alerts import validate_rule, mtf_condition_spec

            try:
                rule = validate_rule(payload.model_dump())
                await run_in_threadpool(get_engine().call, "alerts.mtfValidate", {"condition": mtf_condition_spec(rule)})
            except EngineRefusal as exc:
                eng.record_refusal(principal.id, "create", exc.code, str(exc))
                raise Refusal(exc.code if exc.code in RefusalCode.__members__ else RefusalCode.INVALID_INPUT, str(exc), exc.detail) from None
            except AlertError:
                pass  # create() below records the refusal and raises
        return eng.create(payload.model_dump(), actor=principal.id)
    except AlertError as exc:
        raise _refuse(exc) from exc


@router.get("/alerts/audit")
async def alert_audit(alert_id: str | None = None, limit: int = 500) -> dict[str, Any]:
    """Append-only, hash-chained audit trail (every lifecycle step and refusal: who / when / what)."""
    eng = alert_engine()
    return {"chain": eng.verify_audit(), "records": eng.audit_for(alert_id, limit),
            "lifecycle": ["created", "armed", "triggered", "acknowledged", "expired", "disabled"]}


@router.get("/alerts/inbox")
async def alert_inbox(limit: int = 100) -> dict[str, Any]:
    inbox = alert_engine().inbox
    return {"count": len(inbox), "events": inbox[-max(1, min(limit, 1000)):]}


@router.get("/alerts/{alert_id}")
async def get_alert(alert_id: str) -> dict[str, Any]:
    rule = alert_engine().rules.get(alert_id)
    if rule is None:
        raise Refusal(RefusalCode.NOT_FOUND, f"no alert {alert_id!r}")
    return rule


@router.delete("/alerts/{alert_id}")
async def delete_alert(alert_id: str, principal: Principal = Depends(require_author)) -> dict[str, Any]:
    if not alert_engine().delete(alert_id, actor=principal.id):
        raise Refusal(RefusalCode.NOT_FOUND, f"no alert {alert_id!r}")
    return {"deleted": alert_id}


@router.post("/alerts/{alert_id}/acknowledge")
async def acknowledge_alert(alert_id: str, principal: Principal = Depends(require_author)) -> dict[str, Any]:
    try:
        return alert_engine().acknowledge(alert_id, actor=principal.id)
    except AlertError as exc:
        raise _refuse(exc) from exc


@router.post("/alerts/{alert_id}/disable")
async def disable_alert(alert_id: str, principal: Principal = Depends(require_author)) -> dict[str, Any]:
    try:
        return alert_engine().disable(alert_id, actor=principal.id)
    except AlertError as exc:
        raise _refuse(exc) from exc


@router.post("/alerts/evaluate")
async def evaluate_alerts(payload: AlertEvaluate, principal: Principal = Depends(require_author)) -> dict[str, Any]:
    eng = alert_engine()
    ids = payload.ids or [rid for rid, r in eng.rules.items() if r["status"] == "active"]

    def work() -> dict[str, Any]:
        events, per = [], {}
        cache: dict[tuple[str, str], list[dict]] = {}
        for rid in ids:
            rule = eng.rules.get(rid)
            if rule is None:
                raise AlertError("NOT_FOUND", f"no alert {rid!r}")
            key = (rule["instrument"], rule["timeframe"])
            if key not in cache:
                if payload.bars and rule["instrument"] in payload.bars:
                    cache[key] = ([b.model_dump(exclude_unset=True) for b in payload.bars[rule["instrument"]]], "caller_bars (unverified)")
                else:
                    cache[key] = (_synthetic(rule["instrument"], rule["timeframe"], payload.as_of, payload.lookback_days, payload.seed),
                                  f"synthetic chart-core bars.series seed={payload.seed} as_of={payload.as_of.isoformat()}")
            ev = eng.evaluate(rid, cache[key][0], engine_indicators, forming_last=payload.forming_last, mtf_provider=engine_mtf,
                              data_source=cache[key][1], actor=principal.id)
            per[rid] = {"fired": len(ev), "status": eng.rules[rid]["status"]}
            events += ev
        return {"evaluated": len(ids), "events": events, "rules": per, "trust": "SYNTHETIC_OR_PAPER"}

    try:
        return await run_in_threadpool(work)
    except Exception as exc:
        raise _refuse(exc) from exc


# ------------------------------------------------------------------------------------------- screener

class ScreenColumn(BaseModel):
    """D16 custom column. Bounds here are only hard payload caps; the Persian validation
    (catalog, arity, period range, name collisions, type, limits) is services.quant.screener.compile_columns."""

    name: str = Field(max_length=64, description="a-z0-9_ identifier, 2–24 chars, referenced by the filter and sort_by")
    label: str | None = Field(None, max_length=200)
    expr: str = Field(max_length=1000, description="column expression, e.g. RSI(14), SMA(50)/close, change_pct(5), close > sma(20)")
    type: str = Field("number", max_length=16, description="number | percent | bool | text")
    decimals: int | None = Field(2, description="0–6 fixed decimals for number/percent")
    sort: str | None = Field(None, max_length=8, description="asc | desc — default sort when sort_by is not given (one column at most)")


class ScreenColumnsRequest(BaseModel):
    columns: list[ScreenColumn] = Field(default_factory=list, max_length=50)
    expression: str | None = Field(None, max_length=1000)


class ScreenRequest(BaseModel):
    expression: str = Field(min_length=1, max_length=1000)
    columns: list[ScreenColumn] | None = Field(None, max_length=50, description="D16 custom columns (see /v1/screener/fields → columns)")
    market: Literal["IR_TSE", "IR_IFB", "FOREX", "US_INDEX"] | None = None
    instruments: list[str] | None = Field(None, max_length=200)
    timeframe: Literal["1D", "1W"] = "1D"
    as_of: date = Field(default_factory=lambda: date(2026, 12, 15))
    lookback_days: int = Field(400, ge=30, le=3660)
    seed: int = Field(7, ge=0, le=2**31 - 1)
    sort_by: str | None = Field(None, max_length=32)
    descending: bool = True
    limit: int = Field(50, ge=1, le=200)


@router.get("/screener/fields")
async def screener_fields() -> dict[str, Any]:
    return {"fields": scr.SUPPORTED_FIELDS, "functions": sorted(scr.FUNCTIONS), "presets": scr.presets(), "columns": scr.column_catalog(),
            "note": "fields needing حقیقی/حقوقی, order-book or fundamental data are refused (Owner-gated)"}


@router.post("/screener/columns/validate")
async def screener_columns_validate(payload: ScreenColumnsRequest) -> dict[str, Any]:
    """Validate custom columns (and, optionally, a filter that names them) without screening."""
    try:
        cols = scr.compile_columns([c.model_dump() for c in payload.columns])
        refs: list[str] = []
        if payload.expression:
            fnorm, refs = scr.filter_column_refs(payload.expression, cols)
            scr.compile_expression(scr.placeholder_expr(fnorm, refs) if refs else payload.expression)
    except Exception as exc:
        raise _refuse(exc) from exc
    return {"ok": True, "columns": [c.as_dict() for c in cols], "column_refs": refs}


@router.post("/screener")
async def screener(payload: ScreenRequest) -> dict[str, Any]:
    def work() -> dict[str, Any]:
        eng = get_engine()
        if payload.instruments:
            universe = [eng.call("instruments.get", {"id": i}) for i in payload.instruments]
        else:
            universe = eng.call("instruments.list", {"market": payload.market})
        res = scr.screen(universe, lambda inst: _synthetic(inst["id"], payload.timeframe, payload.as_of, payload.lookback_days, scr.instrument_seed(payload.seed, inst["id"])),
                         payload.expression, engine_indicators, sort_by=payload.sort_by, descending=payload.descending, limit=payload.limit,
                         columns=[c.model_dump() for c in payload.columns] if payload.columns else None)
        res["as_of"] = payload.as_of.isoformat()
        return res

    try:
        return await run_in_threadpool(work)
    except Exception as exc:
        raise _refuse(exc) from exc
