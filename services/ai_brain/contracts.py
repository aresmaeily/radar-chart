"""AI-1 typed, versioned chart-analysis contract (``radar.ai.chart-analysis/1``).

Input: symbol, timeframe, a bars window with a trust label, optional
higher-timeframe windows, optional caller-supplied indicator series, and a data
cutoff. Output: observed facts, calculated metrics, interpretations, scenarios
with invalidation, conflicts and uncertainty — every claim linked to evidence
ids and the cutoff.

The grounding rules are enforced by the output model itself
(:meth:`AnalysisOutput._grounded`), not by convention:

1. Every claim, level, scenario and conflict names at least one evidence id,
   and every id resolves to an :class:`Evidence` record in the same output.
2. No evidence may reference a time after the data cutoff.
3. A level's price must literally appear among the values of the evidence it
   cites — the contract cannot carry a price that was not derived from data.
4. A scenario's invalidation level must be a level in the same output.
5. Confidence exists only on interpretations and scenarios, bounded to
   [0.0, 0.65] (bounded humility; deterministic rules are not forecasts).

An output that violates any rule cannot be constructed.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from services.ai_brain.versions import ANALYZER_VERSION, CONTRACT_VERSION, GENERATED_BY

TrustLabel = Literal["SYNTHETIC_OR_PAPER", "USER_IMPORTED", "HISTORICAL"]
ClaimCategory = Literal["observed_fact", "calculated_metric", "interpretation", "scenario"]
MAX_CONFIDENCE = 0.65


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Bar(_Frozen):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float | None = 0.0

    @model_validator(mode="after")
    def _ohlc(self) -> "Bar":
        for v in (self.open, self.high, self.low, self.close):
            if not math.isfinite(v):
                raise ValueError("non-finite price")
        if self.high < max(self.open, self.close) or self.low > min(self.open, self.close):
            raise ValueError(f"bar {self.time}: high/low do not bracket open/close")
        if self.volume is not None and (not math.isfinite(self.volume) or self.volume < 0):
            raise ValueError(f"bar {self.time}: volume must be finite and >= 0")
        return self


class BarsWindow(_Frozen):
    """One series window plus the provenance facts behind its trust label.

    The trust label is resolved, never trusted as typed: ``verified=False``
    can never yield ``HISTORICAL`` (directive A3). ``effective_trust`` is what
    every downstream claim carries.
    """

    timeframe: str = Field(min_length=1, max_length=16)
    bars: list[Bar] = Field(min_length=1, max_length=20_000)
    trust: TrustLabel = "SYNTHETIC_OR_PAPER"
    verified: bool = False
    source: str = Field(default="unspecified", max_length=120)

    @field_validator("bars")
    @classmethod
    def _ascending(cls, bars: list[Bar]) -> list[Bar]:
        for a, b in zip(bars, bars[1:]):
            if b.time <= a.time:
                raise ValueError("bars must be strictly ascending by time")
        return bars

    @property
    def effective_trust(self) -> str:
        if self.trust == "USER_IMPORTED":
            return "USER_IMPORTED"
        if self.trust == "HISTORICAL" and self.verified:
            return "HISTORICAL"
        return "SYNTHETIC_OR_PAPER"


class IndicatorPoint(_Frozen):
    time: int
    value: float | None


class IndicatorInput(_Frozen):
    """A caller-supplied indicator series (e.g. from chart-core). Used as an
    observed input, never recomputed or trusted beyond the cutoff."""

    name: str = Field(min_length=1, max_length=40)
    params: dict[str, float | int | str] = Field(default_factory=dict)
    values: list[IndicatorPoint] = Field(default_factory=list, max_length=20_000)


class AnalysisInput(_Frozen):
    contract_version: str = CONTRACT_VERSION
    symbol: str = Field(min_length=1, max_length=40)
    timeframe: str = Field(min_length=1, max_length=16)
    primary: BarsWindow
    higher_timeframes: list[BarsWindow] = Field(default_factory=list, max_length=4)
    indicators: list[IndicatorInput] = Field(default_factory=list, max_length=16)
    data_cutoff: int | None = Field(
        default=None,
        description="Last bar open-time the analysis may use (same unit as bar.time). "
        "Defaults to the last primary bar; later bars are dropped and counted.",
    )
    question: str = Field(default="", max_length=500)

    @field_validator("contract_version")
    @classmethod
    def _major(cls, v: str) -> str:
        if v.rsplit("/", 1)[0] != CONTRACT_VERSION.rsplit("/", 1)[0] or not v.split("/")[-1].startswith("1."):
            raise ValueError(f"unsupported contract version {v!r}; this service speaks {CONTRACT_VERSION}")
        return v


class Evidence(_Frozen):
    id: str
    kind: Literal["bar", "swing", "indicator", "volume_profile", "derived", "input_indicator", "data_gap"]
    timeframe: str
    method: str
    times: list[int] = Field(min_length=1)
    values: dict[str, float]
    cutoff: int


class Claim(_Frozen):
    id: str
    category: ClaimCategory
    analyzer: str
    statement_en: str
    statement_fa: str
    evidence_ids: list[str] = Field(min_length=1)
    cutoff: int
    confidence: float | None = None

    @model_validator(mode="after")
    def _confidence_scope(self) -> "Claim":
        if self.category in ("observed_fact", "calculated_metric"):
            if self.confidence is not None:
                raise ValueError(f"{self.id}: deterministic claims carry no confidence")
        else:
            if self.confidence is None or not (0.0 <= self.confidence <= MAX_CONFIDENCE):
                raise ValueError(f"{self.id}: interpretation confidence must be in [0, {MAX_CONFIDENCE}]")
        return self


class Level(_Frozen):
    id: str
    side: Literal["support", "resistance"]
    price: float
    method: Literal["swing_cluster", "volume_profile"]
    touches: int = Field(ge=1)
    evidence_ids: list[str] = Field(min_length=1)


class Scenario(_Frozen):
    id: str
    direction: Literal["bullish", "bearish", "range"]
    condition_en: str
    condition_fa: str
    invalidation_en: str
    invalidation_fa: str
    invalidation_level_id: str
    evidence_ids: list[str] = Field(min_length=1)
    confidence: float = Field(ge=0.0, le=MAX_CONFIDENCE)


class Conflict(_Frozen):
    id: str
    code: str
    claim_ids: list[str] = Field(min_length=2)
    statement_en: str
    statement_fa: str
    evidence_ids: list[str] = Field(min_length=1)


class Uncertainty(_Frozen):
    code: str
    statement_en: str
    statement_fa: str
    evidence_ids: list[str] = Field(default_factory=list)


class NarrativeLine(_Frozen):
    ref: str  # claim / scenario / conflict / uncertainty id the sentence renders
    text: str


class Narrative(_Frozen):
    template_version: str
    fa: list[NarrativeLine]
    en: list[NarrativeLine]


class AnalysisOutput(_Frozen):
    contract_version: str = CONTRACT_VERSION
    analyzer_version: str = ANALYZER_VERSION
    generated_by: str = GENERATED_BY
    advisory_only: Literal[True] = True
    symbol: str
    timeframe: str
    data_cutoff: int
    cutoff_source: Literal["request", "last_bar"]
    trust: TrustLabel
    trust_note: str
    bars_used: int
    bars_dropped_after_cutoff: int
    evidence: list[Evidence]
    observed_facts: list[Claim]
    calculated_metrics: list[Claim]
    interpretations: list[Claim]
    scenarios: list[Scenario]
    levels: list[Level]
    conflicts: list[Conflict]
    uncertainty: list[Uncertainty]
    regime: dict[str, Any]
    narrative: Narrative
    output_digest: str = ""

    @model_validator(mode="after")
    def _grounded(self) -> "AnalysisOutput":
        ev = {e.id: e for e in self.evidence}
        if len(ev) != len(self.evidence):
            raise ValueError("duplicate evidence id")
        for e in self.evidence:
            if e.cutoff != self.data_cutoff:
                raise ValueError(f"evidence {e.id} carries a different cutoff")
            if any(t > self.data_cutoff for t in e.times):
                raise ValueError(f"evidence {e.id} references data after the cutoff (look-ahead)")

        def _resolve(owner: str, ids: list[str]) -> None:
            missing = [i for i in ids if i not in ev]
            if missing:
                raise ValueError(f"{owner} cites unknown evidence {missing}")

        expected = {
            "observed_facts": "observed_fact",
            "calculated_metrics": "calculated_metric",
            "interpretations": "interpretation",
        }
        for bucket, cat in expected.items():
            for c in getattr(self, bucket):
                if c.category != cat:
                    raise ValueError(f"{c.id} filed under {bucket} but is {c.category}")
                if c.cutoff != self.data_cutoff:
                    raise ValueError(f"{c.id} carries a different cutoff")
                _resolve(c.id, c.evidence_ids)
        level_ids = set()
        for lv in self.levels:
            _resolve(lv.id, lv.evidence_ids)
            cited = [v for i in lv.evidence_ids for v in ev[i].values.values()]
            if not any(abs(v - lv.price) <= 1e-9 * max(1.0, abs(lv.price)) for v in cited):
                raise ValueError(f"level {lv.id} price {lv.price} is not present in its evidence (invented level)")
            level_ids.add(lv.id)
        for s in self.scenarios:
            _resolve(s.id, s.evidence_ids)
            if s.invalidation_level_id not in level_ids:
                raise ValueError(f"scenario {s.id} invalidation level {s.invalidation_level_id} does not exist")
        claim_ids = {c.id for b in expected for c in getattr(self, b)}
        for k in self.conflicts:
            _resolve(k.id, k.evidence_ids)
            if not set(k.claim_ids) <= claim_ids:
                raise ValueError(f"conflict {k.id} references unknown claims")
        for u in self.uncertainty:
            _resolve(u.code, u.evidence_ids)
        refs = claim_ids | {s.id for s in self.scenarios} | {k.id for k in self.conflicts} | {
            u.code for u in self.uncertainty
        } | {"header"}
        for line in self.narrative.fa + self.narrative.en:
            if line.ref not in refs:
                raise ValueError(f"narrative line renders unknown item {line.ref} (ungrounded prose)")
        return self

    def all_claims(self) -> list[Claim]:
        return [*self.observed_facts, *self.calculated_metrics, *self.interpretations]


def canonical_digest(payload: dict[str, Any]) -> str:
    body = {k: v for k, v in payload.items() if k != "output_digest"}
    raw = json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
