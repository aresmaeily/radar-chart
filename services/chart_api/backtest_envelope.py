"""Reproducibility envelope for backtest and walk-forward results.

A backtest result that cannot be reproduced is a story, not a measurement. This
module wraps the migrated engines without modifying them: it hashes the inputs
that determine the outcome, records the engine and cost model that produced it,
and stamps the trust label the result is entitled to.

What the envelope does *not* do: it does not upgrade trust. A backtest over
synthetic data stays `SYNTHETIC_OR_PAPER` no matter how clean the hash is. Only
a series that arrived with a verified provider may carry `HISTORICAL`, and that
label comes from the series, not from this module.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping, Sequence

ENGINE_VERSION = "radar-chart/backtest-envelope@1"
ENVELOPE_SCHEMA = 1

TRUST_SYNTHETIC = "SYNTHETIC_OR_PAPER"
TRUST_HISTORICAL = "HISTORICAL"
TRUST_USER_IMPORTED = "USER_IMPORTED"


class EnvelopeError(Exception):
    """Raised when an envelope cannot be produced honestly."""

    def __init__(self, message: str, code: str = "ENVELOPE_ERROR") -> None:
        super().__init__(message)
        self.code = code


def _canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def hash_of(value: Any) -> str:
    return hashlib.sha256(_canonical(value).encode("utf-8")).hexdigest()


def bars_digest(bars: Sequence[Mapping[str, Any]]) -> str:
    """Stable digest of a bar series: content, not object identity."""
    if not bars:
        raise EnvelopeError("cannot digest an empty series", "EMPTY_SERIES")
    rows = [[b.get("time"), b.get("open"), b.get("high"), b.get("low"), b.get("close"), b.get("volume", 0)] for b in bars]
    return hash_of(rows)


@dataclass(frozen=True)
class CostModel:
    commission_bps: float = 0.0
    slippage_bps: float = 0.0
    spread_bps: float = 0.0
    same_bar_policy: str = "close"

    def digest(self) -> str:
        return hash_of(asdict(self))


@dataclass(frozen=True)
class BacktestRequest:
    strategy_id: str
    strategy_source: str
    symbol: str
    timeframe: str
    params: Mapping[str, Any]
    cost_model: CostModel
    seed: int
    start_index: int = 0
    end_index: int | None = None

    def digest(self) -> str:
        return hash_of(
            {
                "strategy_id": self.strategy_id,
                "strategy_source": self.strategy_source,
                "symbol": self.symbol,
                "timeframe": self.timeframe,
                "params": dict(self.params),
                "cost_model": asdict(self.cost_model),
                "seed": self.seed,
                "start_index": self.start_index,
                "end_index": self.end_index,
            }
        )


@dataclass(frozen=True)
class BacktestEnvelope:
    schema: int
    engine_version: str
    envelope_id: str
    request_digest: str
    dataset_hash: str
    cost_model_hash: str
    trust: str
    verified: bool
    symbol: str
    timeframe: str
    bar_count: int
    seed: int
    created_at: str
    metrics: Mapping[str, Any] = field(default_factory=dict)
    notes: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["metrics"] = dict(self.metrics)
        data["notes"] = list(self.notes)
        return data


def _trust_for(verified: bool, trust_level: str | None) -> str:
    """Trust never moves up here. Order: user import, then verified history, else synthetic."""
    level = (trust_level or "").strip().upper()
    if level == TRUST_USER_IMPORTED:
        return TRUST_USER_IMPORTED
    if verified and level == TRUST_HISTORICAL:
        return TRUST_HISTORICAL
    return TRUST_SYNTHETIC


def build_envelope(
    *,
    request: BacktestRequest,
    bars: Sequence[Mapping[str, Any]],
    metrics: Mapping[str, Any],
    verified: bool = False,
    trust_level: str | None = None,
    notes: Iterable[str] = (),
) -> BacktestEnvelope:
    """Build a reproducible envelope around an already-executed run.

    The engine result is not recomputed here: this wraps it. Recomputation is
    the caller's job and is checked by comparing `envelope_id` across two runs
    with identical inputs (see the tests).
    """
    dataset_hash = bars_digest(bars)
    request_digest = request.digest()
    cost_hash = request.cost_model.digest()
    trust = _trust_for(verified, trust_level)

    if trust is TRUST_SYNTHETIC and verified:
        # A verified flag without a historical provider label is a contradiction
        # in the inputs, not something to paper over.
        raise EnvelopeError(
            "verified=True requires trust_level=HISTORICAL; refusing to label synthetic results as verified",
            "TRUST_CONTRADICTION",
        )

    envelope_id = hash_of(
        {
            "schema": ENVELOPE_SCHEMA,
            "engine": ENGINE_VERSION,
            "request": request_digest,
            "dataset": dataset_hash,
            "costs": cost_hash,
            "trust": trust,
        }
    )[:32]

    return BacktestEnvelope(
        schema=ENVELOPE_SCHEMA,
        engine_version=ENGINE_VERSION,
        envelope_id=envelope_id,
        request_digest=request_digest,
        dataset_hash=dataset_hash,
        cost_model_hash=cost_hash,
        trust=trust,
        verified=bool(verified) and trust is TRUST_HISTORICAL,
        symbol=request.symbol,
        timeframe=request.timeframe,
        bar_count=len(bars),
        seed=request.seed,
        created_at=datetime.now(timezone.utc).isoformat(),
        metrics=dict(metrics),
        notes=tuple(notes) + (
            "synthetic results carry SYNTHETIC_OR_PAPER regardless of metric quality",
        )
        if trust is TRUST_SYNTHETIC
        else tuple(notes),
    )


def verify_envelope(envelope: BacktestEnvelope, *, request: BacktestRequest, bars: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Re-derive the id from inputs and report whether it still matches."""
    recomputed = build_envelope(
        request=request,
        bars=bars,
        metrics=envelope.metrics,
        verified=envelope.verified,
        trust_level=envelope.trust,
        notes=[],
    )
    matches = recomputed.envelope_id == envelope.envelope_id
    return {
        "matches": matches,
        "expected": recomputed.envelope_id,
        "actual": envelope.envelope_id,
        "dataset_hash_matches": recomputed.dataset_hash == envelope.dataset_hash,
        "request_digest_matches": recomputed.request_digest == envelope.request_digest,
    }
