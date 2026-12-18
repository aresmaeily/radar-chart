"""AI chart analysis seam, with AI-2 disabled.

The growth feature is real and the safety boundary is real: this module defines
the request/response contract for chart analysis, records the analysis request,
and refuses to produce one while `AI2_ENABLED=0`.

Refusal is not a stub. It is the specified behaviour under the governance order:
AI-2 must not run without independent validation and owner approval. The tests
assert the refusal, assert that no network client is constructed, and assert
that the seam cannot be used to mutate a strategy or a workspace.

The seam is advisory by construction: `analyse` returns text for a human to
read. It never writes to the lifecycle registry, never changes a strategy state,
and carries no execution path.

Deterministic mode (Agent 5, AI-1): `deterministic_analysis` is the part of
chart analysis that needs no gate. It delegates to the rule-based,
evidence-grounded analyzers in `services.ai_brain` (contract
``radar.ai.chart-analysis/1``, served at ``POST /v1/ai/analyze``). No model is
involved, so AI2_ENABLED / LLM_PROVIDER_ENABLED stay closed and the refusal of
the model-backed `analyse` path above is unchanged.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Mapping, Sequence

from services.chart_api.governance import Gates

ADVISORY_ONLY = "ADVISORY_ONLY"
PROMPT_VERSION = "chart-analysis/1"
MAX_BARS_IN_PROMPT = 400


class AnalysisDisabled(Exception):
    """AI-2 is off. Carries the reason and the gate that would have to open."""

    def __init__(self, message: str, code: str = "AI2_DISABLED") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class AnalysisRequest:
    symbol: str
    timeframe: str
    bars: Sequence[Mapping[str, Any]]
    question: str = ""
    trust: str = "SYNTHETIC_OR_PAPER"

    def __post_init__(self) -> None:
        if not self.symbol:
            raise ValueError("symbol is required")
        if not self.bars:
            raise ValueError("analysis needs at least one bar")


@dataclass(frozen=True)
class AnalysisRecord:
    """Audit record of an attempted analysis, produced whether or not it ran."""

    requested_at: str
    symbol: str
    timeframe: str
    bar_count: int
    trust: str
    prompt_version: str
    outcome: str
    reason: str
    advisory_only: bool = True
    provider: str | None = None
    fields: Mapping[str, Any] = field(default_factory=dict)


def _summarise(bars: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    window = bars[-MAX_BARS_IN_PROMPT:]
    closes = [float(b["close"]) for b in window]
    highs = [float(b["high"]) for b in window]
    lows = [float(b["low"]) for b in window]
    return {
        "window": len(window),
        "last_close": closes[-1],
        "change_pct": round((closes[-1] / closes[0] - 1) * 100, 4) if closes[0] else 0.0,
        "high": max(highs),
        "low": min(lows),
        "first_time": window[0].get("time"),
        "last_time": window[-1].get("time"),
    }


def analyse(request: AnalysisRequest, *, gates: Gates | None = None) -> dict[str, Any]:
    """Attempt an analysis. Under the current governance this always refuses."""
    current = gates if gates is not None else Gates.from_env()
    record = AnalysisRecord(
        requested_at=datetime.now(timezone.utc).isoformat(),
        symbol=request.symbol,
        timeframe=request.timeframe,
        bar_count=len(request.bars),
        trust=request.trust,
        prompt_version=PROMPT_VERSION,
        outcome="refused",
        reason="AI-2 is disabled by governance (AI2_ENABLED=0)",
        fields={"summary": _summarise(request.bars), "mode": ADVISORY_ONLY},
    )

    if not current.ai2_enabled:
        raise AnalysisDisabled(
            "AI chart analysis is disabled by governance: AI2_ENABLED=0. "
            "The seam is wired and audited, but no analysis is produced.",
            "AI2_DISABLED",
        )

    # This branch is unreachable while the gate is closed. It exists so that
    # enabling the gate is a deliberate, single-line governance decision rather
    # than a code change — and so the refusal path above is provably the live
    # one. No provider client is constructed anywhere in this module.
    raise AnalysisDisabled(
        f"AI-2 gate open but no provider is configured; request {record.requested_at} refused",
        "AI2_NO_PROVIDER",
    )


DETERMINISTIC_ENDPOINT = "/v1/ai/analyze"
_BAR_KEYS = ("time", "open", "high", "low", "close", "volume")


def deterministic_analysis(request: AnalysisRequest, *, data_cutoff: int | None = None) -> dict[str, Any]:
    """Rule-based, evidence-grounded analysis that runs with every gate closed."""
    from services.ai_brain.analysis import analyze
    from services.ai_brain.contracts import AnalysisInput

    bars = [{k: b[k] for k in _BAR_KEYS if k in b and b[k] is not None} for b in request.bars]
    trust = request.trust if request.trust in ("SYNTHETIC_OR_PAPER", "USER_IMPORTED") else "SYNTHETIC_OR_PAPER"
    payload = AnalysisInput(
        symbol=request.symbol,
        timeframe=request.timeframe,
        primary={"timeframe": request.timeframe, "bars": bars, "trust": trust},
        data_cutoff=data_cutoff,
        question=request.question,
    )
    return analyze(payload).model_dump(mode="json")


def audit_record(request: AnalysisRequest, *, gates: Gates | None = None) -> AnalysisRecord:
    """Build the audit record without attempting the call."""
    current = gates if gates is not None else Gates.from_env()
    enabled = bool(current.ai2_enabled)
    return AnalysisRecord(
        requested_at=datetime.now(timezone.utc).isoformat(),
        symbol=request.symbol,
        timeframe=request.timeframe,
        bar_count=len(request.bars),
        trust=request.trust,
        prompt_version=PROMPT_VERSION,
        outcome="attempted" if enabled else "refused",
        reason="AI-2 enabled" if enabled else "AI-2 is disabled by governance (AI2_ENABLED=0)",
        fields={"summary": _summarise(request.bars), "mode": ADVISORY_ONLY, "gate_open": enabled},
    )
