"""/v1/backtest, /v1/walkforward (and /v1/strategies catalog) — deterministic quant over
SYNTHETIC_OR_PAPER data. Results are never "verified" or "live"."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, ValidationError, model_validator

from services.chart_api.engine_bridge import EngineUnavailable
from services.chart_api.v1 import models as m
from services.chart_api.v1.errors import Refusal, RefusalCode
from services.chart_api.v1.indicator_routes import SyntheticSource, resolve_bars
from services.quant import service
from services.quant.authz import require_author
from services.quant.costs import PRESETS, TSE_FEE_SOURCE
from services.quant.engine import BacktestRefusal
from services.quant.strategies import TEMPLATES, StrategyError

router = APIRouter(tags=["quant-v1"])

_CODE_MAP = {
    "UNKNOWN_STRATEGY": RefusalCode.NOT_FOUND,
    "RSL_INVALID": RefusalCode.INVALID_INPUT,
    "RSL_RUNTIME": RefusalCode.INVALID_INPUT,
    "INSUFFICIENT_DATA": RefusalCode.INPUT_UNAVAILABLE,
}


def _refuse(exc: Exception) -> Refusal:
    if isinstance(exc, (StrategyError, BacktestRefusal)):
        code = _CODE_MAP.get(exc.code, exc.code)
        detail = {"quant_code": exc.code, **({"detail": exc.detail} if exc.detail is not None else {})}
        return Refusal(code if isinstance(code, RefusalCode) else code, str(exc), detail)
    if isinstance(exc, ValidationError):
        return Refusal(RefusalCode.INVALID_INPUT, "invalid backtest configuration", {"errors": exc.errors(include_url=False, include_context=False)})
    if isinstance(exc, EngineUnavailable):
        return Refusal(RefusalCode.ENGINE_UNAVAILABLE, str(exc))
    raise exc


class StrategySpec(BaseModel):
    template: str | None = Field(None, max_length=64)
    params: dict[str, Any] = Field(default_factory=dict)
    rsl: str | None = Field(None, max_length=20_000)

    @model_validator(mode="after")
    def _one(self) -> "StrategySpec":
        if (self.template is None) == (self.rsl is None):
            raise ValueError("strategy needs exactly one of 'template' or 'rsl'")
        return self

    def as_spec(self) -> dict:
        return {"rsl": self.rsl} if self.rsl is not None else {"template": self.template, "params": self.params}


class MonteCarloOpts(BaseModel):
    iterations: int = Field(1000, ge=100, le=20_000)
    seed: int = Field(7, ge=0, le=2**31 - 1)
    method: Literal["bootstrap", "shuffle"] = "bootstrap"


class BacktestRequest(BaseModel):
    bars: list[m.Bar] | None = Field(default=None, max_length=100_000)
    source: SyntheticSource | None = None
    strategy: StrategySpec
    config: dict[str, Any] = Field(default_factory=dict, description="BacktestConfig fields; costs: {preset: none|tse|ifb|custom, buy_commission_pct, sell_commission_pct, spread_pct, slippage_pct}")
    monte_carlo: MonteCarloOpts | None = None
    input_trust: m.InputTrust = "SYNTHETIC_OR_PAPER"


class WalkForwardRequest(BaseModel):
    bars: list[m.Bar] | None = Field(default=None, max_length=100_000)
    source: SyntheticSource | None = None
    template: str = Field(max_length=64)
    grid: dict[str, list[Any]] = Field(default_factory=dict)
    config: dict[str, Any] = Field(default_factory=dict)
    mode: Literal["rolling", "anchored"] = "rolling"
    n_splits: int = Field(4, ge=2, le=20)
    train_bars: int = Field(200, ge=30, le=50_000)
    test_bars: int = Field(50, ge=10, le=50_000)
    objective: Literal["sharpe", "total_return", "profit_factor"] = "sharpe"
    warmup_bars: int = Field(100, ge=0, le=5_000)
    holdout_pct: float = Field(0.0, ge=0, le=50)
    seed: int = Field(7, ge=0, le=2**31 - 1, description="seed for every random component (robustness Monte Carlo); same inputs + seed -> same result_digest")
    robustness: "RobustnessOpts | None" = Field(default_factory=lambda: RobustnessOpts(), description="parameter-perturbation grid + OOS Monte Carlo; null to skip")


class RobustnessOpts(BaseModel):
    pcts: list[float] = Field(default_factory=lambda: [-20.0, -10.0, 10.0, 20.0], min_length=1, max_length=8)
    mc_iterations: int = Field(1000, ge=100, le=20_000)

    @model_validator(mode="after")
    def _bounds(self) -> "RobustnessOpts":
        if any(not -90 <= p <= 300 or p == 0 for p in self.pcts):
            raise ValueError("each perturbation pct must be non-zero and within [-90, 300]")
        return self


WalkForwardRequest.model_rebuild()


async def _bars(bars, source) -> tuple[list[dict], str]:
    data, origin = await resolve_bars(bars, source)
    # Price-limit fields from the synthetic generator ride along on each bar (Bar is open-schema).
    return data, origin


@router.get("/strategies")
async def strategy_catalog() -> dict[str, Any]:
    return {"templates": TEMPLATES, "rsl": {"compiler": "upstream app.engines.strategy_dsl (RSL-1, read-only import)"},
            "cost_presets": PRESETS, "tse_fee_source": TSE_FEE_SOURCE}


@router.post("/backtest", dependencies=[Depends(require_author)])
async def backtest(payload: BacktestRequest) -> dict[str, Any]:
    bars, origin = await _bars(payload.bars, payload.source)
    trust = "SYNTHETIC_OR_PAPER" if origin == "synthetic" else payload.input_trust
    try:
        return await run_in_threadpool(
            service.run, bars, payload.strategy.as_spec(), payload.config,
            monte_carlo_opts=payload.monte_carlo.model_dump() if payload.monte_carlo else None, input_trust=trust,
        )
    except Exception as exc:  # mapped to typed refusals; anything unexpected re-raises
        raise _refuse(exc) from exc


@router.get("/backtest/{run_id}")
async def backtest_result(run_id: str) -> dict[str, Any]:
    res = service.STORE.get(run_id)
    if res is None or res.get("kind") != "bt":
        raise Refusal(RefusalCode.NOT_FOUND, f"no backtest result {run_id!r} in this process (results are cached in memory; re-run is deterministic)")
    return res


@router.post("/walkforward", dependencies=[Depends(require_author)])
async def walkforward(payload: WalkForwardRequest) -> dict[str, Any]:
    bars, _ = await _bars(payload.bars, payload.source)
    try:
        return await run_in_threadpool(
            service.run_walk_forward, bars, payload.template, payload.grid, payload.config,
            mode=payload.mode, n_splits=payload.n_splits, train_bars=payload.train_bars, test_bars=payload.test_bars,
            objective=payload.objective, warmup_bars=payload.warmup_bars, holdout_pct=payload.holdout_pct,
            seed=payload.seed, robustness=({"pcts": tuple(payload.robustness.pcts), "mc_iterations": payload.robustness.mc_iterations}
                                           if payload.robustness is not None else None),
        )
    except Exception as exc:
        raise _refuse(exc) from exc


@router.get("/walkforward/{run_id}")
async def walkforward_result(run_id: str) -> dict[str, Any]:
    res = service.STORE.get(run_id)
    if res is None or res.get("kind") != "wf":
        raise Refusal(RefusalCode.NOT_FOUND, f"no walk-forward result {run_id!r} in this process")
    return res
