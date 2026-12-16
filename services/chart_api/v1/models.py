"""Pydantic contract models for /v1. Field names are the wire names."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

TrustLabel = Literal["SYNTHETIC_OR_PAPER", "USER_IMPORTED", "HISTORICAL"]


class _Open(BaseModel):
    """Engine records may carry extra descriptive fields; the declared ones are guaranteed."""

    model_config = ConfigDict(extra="allow")


class Meta(BaseModel):
    api_version: str
    contract_version: str
    product_version: str  # DEF-W3-009: repo-root VERSION (same as /health.version)
    engine: str
    data_class: TrustLabel
    live_market_data: bool
    gates: dict[str, bool]


class PriceLimitBand(BaseModel):
    type: Literal["percent"]
    value: float


class Instrument(_Open):
    id: str
    market: Literal["IR_TSE", "IR_IFB", "FOREX", "US_INDEX"]
    code: str
    symbol: str
    nameFa: str
    nameEn: str | None = None
    board: str | None = None
    assetClass: str | None = None
    tickSize: float
    lotSize: int
    priceLimitBand: PriceLimitBand | None
    currency: str
    sessionCalendarId: str
    trust: TrustLabel
    verified: bool
    provenance: str


class InstrumentList(BaseModel):
    count: int
    instruments: list[Instrument]


class SearchHit(BaseModel):
    score: int
    instrument: Instrument


class SearchResult(BaseModel):
    query: str
    count: int
    hits: list[SearchHit]


class CalendarSummary(BaseModel):
    id: str
    nameFa: str
    nameEn: str
    version: str
    status: str
    timeZone: str


class CalendarList(BaseModel):
    calendars: list[CalendarSummary]


class CalendarDetail(_Open):
    id: str
    version: str
    status: str
    timeZone: str
    tradingWeekdays: list[int]
    phases: list[dict[str, Any]]


class SessionWindow(BaseModel):
    phase: str
    trades: bool
    startMs: int
    endMs: int


class TradingDayStatus(_Open):
    date: str
    calendarId: str
    calendarVersion: str
    trading: bool
    reason: str
    holidayCoverage: bool
    holiday: dict[str, Any] | None = None
    earlyClose: bool = False
    windows: list[SessionWindow]


class TradingDays(BaseModel):
    calendar_id: str
    from_: str = Field(alias="from")
    to: str
    count: int
    days: list[str]

    model_config = ConfigDict(populate_by_name=True)


class JalaliConversion(BaseModel):
    gregorian: str
    jalali: str
    jy: int
    jm: int
    jd: int
    weekdayFa: str
    leapYear: bool


class Bar(_Open):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float | None = 0


class SeriesLabel(BaseModel):
    trust: TrustLabel
    provenance: str
    verified: bool
    source: Literal["synthetic"]
    note: str


class BarSeries(BaseModel):
    instrument_id: str
    timeframe: str
    timeframe_label: Literal["native", "resampled"]
    base_timeframe: str
    calendar_id: str
    count: int
    label: SeriesLabel
    bars: list[Bar]
    generator: dict[str, Any] | None = None


class BarsInput(BaseModel):
    """Caller-supplied bars, used by constructions, indicators and MTF."""

    bars: list[Bar] = Field(default_factory=list, max_length=200_000)


class TicksInput(BaseModel):
    ticks: list[dict[str, Any]] | None = Field(default=None, max_length=1_000_000)


InputTrust = Literal["SYNTHETIC_OR_PAPER", "USER_IMPORTED"]


class ConstructionDeclaration(_Open):
    id: str
    nameFa: str
    input: Literal["ohlc", "ticks"]
    output: Literal["bars", "points", "columns"]
    params: dict[str, Any]
    rules: str
    warmUp: str
    prefixStable: bool
    formingLast: bool
    backwardStep: str
    version: str
    deterministic: bool


class ConstructionCatalog(BaseModel):
    version: str
    constructions: list[ConstructionDeclaration]


class ConstructionRequest(BaseModel):
    bars: list[Bar] | None = Field(default=None, max_length=200_000)
    ticks: list[dict[str, Any]] | None = Field(default=None, max_length=1_000_000)
    params: dict[str, Any] = Field(default_factory=dict)
    input_trust: InputTrust = "SYNTHETIC_OR_PAPER"


class ConstructionResult(BaseModel):
    id: str
    version: str
    output: str
    params: dict[str, Any]
    count: int
    data: list[dict[str, Any]]
    declaration: dict[str, Any]
    trust: InputTrust
    extra: dict[str, Any] = Field(default_factory=dict)
