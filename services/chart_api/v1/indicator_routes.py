"""/v1/indicators — declarative catalog and compute (D5).

Transport only: specs and maths live in packages/chart-core/src/indicators/,
reached through the engine bridge. A derived series never carries more trust
than its input (the caller may only label input SYNTHETIC_OR_PAPER or
USER_IMPORTED; server-generated synthetic bars are SYNTHETIC_OR_PAPER).
"""

from __future__ import annotations

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from services.chart_api.v1 import models as m
from services.chart_api.v1.errors import Refusal, RefusalCode

router = APIRouter(tags=["chart-api-v1-indicators"])

MAX_DAILY_SPAN_DAYS = 3660
MAX_INTRADAY_SPAN_DAYS = 31


class SyntheticSource(BaseModel):
    """Ask the server to generate the seeded synthetic series instead of posting bars."""

    instrument: str = Field(max_length=64)
    timeframe: str = Field("1D", max_length=12)
    from_: date = Field(alias="from")
    to: date
    seed: int = Field(7, ge=0, le=2**31 - 1)
    start_price: float = Field(1000.0, gt=0, le=1e12)

    model_config = {"populate_by_name": True}


class IndicatorComputeRequest(BaseModel):
    bars: list[m.Bar] | None = Field(default=None, max_length=200_000)
    source: SyntheticSource | None = None
    params: dict[str, Any] = Field(default_factory=dict)
    series: dict[str, list[float]] | None = Field(default=None, description="Extra non-bar inputs, e.g. advances/declines for ADL")
    input_trust: m.InputTrust = "SYNTHETIC_OR_PAPER"

    @model_validator(mode="after")
    def _one_input(self) -> "IndicatorComputeRequest":
        if self.bars is not None and self.source is not None:
            raise ValueError("pass either 'bars' or 'source', not both")
        return self


class IndicatorCatalog(BaseModel):
    version: str
    count: int
    implemented: int
    owner_gated: int
    specs: list[dict[str, Any]]


class IndicatorResult(BaseModel):
    id: str
    version: str
    spec_version: str
    params: dict[str, Any]
    warmup: int | None
    count: int
    outputs: dict[str, Any]
    declaration: dict[str, Any]
    trust: m.InputTrust
    times: list[int]


def bars_payload(bars: list[m.Bar]) -> list[dict[str, Any]]:
    # exclude_unset keeps a genuinely missing volume missing (the engine refuses
    # volume indicators on it) instead of silently becoming 0.
    return [b.model_dump(exclude_unset=True) for b in bars]


async def resolve_bars(bars: list[m.Bar] | None, source: SyntheticSource | None) -> tuple[list[dict[str, Any]], str]:
    from services.chart_api.v1.router import engine

    if source is None:
        return bars_payload(bars or []), "caller"
    if source.to < source.from_:
        raise Refusal(RefusalCode.INVALID_INPUT, "'to' precedes 'from'")
    intraday = source.timeframe[-1:] in ("s", "m", "h")
    limit = MAX_INTRADAY_SPAN_DAYS if intraday else MAX_DAILY_SPAN_DAYS
    if (source.to - source.from_).days > limit:
        raise Refusal(RefusalCode.RANGE_TOO_LARGE, f"range is limited to {limit} days")
    res = await engine(
        "bars.series",
        {"instrument": source.instrument, "timeframe": source.timeframe, "from": source.from_.isoformat(), "to": source.to.isoformat(), "seed": source.seed, "startPrice": source.start_price},
    )
    return res["bars"], "synthetic"


@router.get("/indicators", response_model=IndicatorCatalog)
async def indicator_catalog(category: Literal["trend", "momentum", "volatility", "volume", "breadth", "structure"] | None = None) -> dict[str, Any]:
    from services.chart_api.v1.router import engine

    cat = await engine("indicators.catalog")
    specs = [s for s in cat["specs"] if category is None or s.get("category") == category]
    return {
        "version": cat["version"],
        "count": len(specs),
        "implemented": sum(1 for s in specs if s.get("status") == "implemented"),
        "owner_gated": sum(1 for s in specs if s.get("status") == "owner-gated"),
        "specs": specs,
    }


@router.get("/indicators/{indicator_id}")
async def indicator_spec(indicator_id: str) -> dict[str, Any]:
    from services.chart_api.v1.router import engine

    return await engine("indicators.spec", {"id": indicator_id})


@router.post("/indicators/{indicator_id}", response_model=IndicatorResult)
@router.post("/indicators/{indicator_id}/compute", response_model=IndicatorResult, include_in_schema=False)
async def indicator_compute(indicator_id: str, payload: IndicatorComputeRequest) -> dict[str, Any]:
    from services.chart_api.v1.router import engine

    bars, origin = await resolve_bars(payload.bars, payload.source)
    r = await engine("indicators.compute", {"id": indicator_id, "bars": bars, "params": payload.params, "series": payload.series})
    return {
        "id": r["id"],
        "version": r["version"],
        "spec_version": r["specVersion"],
        "params": r["params"],
        "warmup": r["warmup"],
        "count": r["count"],
        "outputs": r["outputs"],
        "declaration": r["declaration"],
        "trust": "SYNTHETIC_OR_PAPER" if origin == "synthetic" else payload.input_trust,
        "times": [b["time"] for b in bars],
    }
