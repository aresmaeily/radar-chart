"""Trust and provenance rules for every series the chart product renders.

The rule set is deliberately narrow and total: a series can only carry one of
three trust labels, and the label is derived from provenance facts, never
authored by hand at a call site.

* ``verified=False`` implies ``SYNTHETIC_OR_PAPER``.
* A user-imported series always stays ``USER_IMPORTED``, verified or not.
* A historical series keeps ``HISTORICAL`` only when its provider is verified.
* Nothing is ever upgraded automatically: there is no code path that turns a
  synthetic series into a verified one.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum


class Trust(str, Enum):
    SYNTHETIC_OR_PAPER = "SYNTHETIC_OR_PAPER"
    USER_IMPORTED = "USER_IMPORTED"
    HISTORICAL = "HISTORICAL"


class Provenance(str, Enum):
    SEEDED_FIXTURE = "SEEDED_FIXTURE"
    USER_IMPORT = "USER_IMPORT"
    VERIFIED_PROVIDER = "VERIFIED_PROVIDER"
    UNVERIFIED_PROVIDER = "UNVERIFIED_PROVIDER"


@dataclass(frozen=True)
class SeriesProvenance:
    provenance: Provenance
    provider_id: str | None = None
    verified: bool = False
    note: str = ""

    def resolve_trust(self) -> Trust:
        if self.provenance is Provenance.USER_IMPORT:
            return Trust.USER_IMPORTED
        if (
            self.provenance is Provenance.VERIFIED_PROVIDER
            and self.verified
        ):
            return Trust.HISTORICAL
        return Trust.SYNTHETIC_OR_PAPER


@dataclass(frozen=True)
class LabeledSeries:
    """A series plus the exact facts that justify its trust badge."""

    symbol: str
    timeframe: str
    bars: list[dict] = field(default_factory=list)
    provenance: SeriesProvenance = field(
        default_factory=lambda: SeriesProvenance(Provenance.SEEDED_FIXTURE)
    )

    @property
    def trust(self) -> Trust:
        return self.provenance.resolve_trust()

    def label(self) -> dict:
        return {
            "symbol": self.symbol,
            "timeframe": self.timeframe,
            "trust": self.trust.value,
            "provenance": self.provenance.provenance.value,
            "provider_id": self.provenance.provider_id,
            "verified": self.provenance.verified,
            "note": self.provenance.note
            or "سری ساختگی/کاغذی — برای تحلیل واقعی نیست",
            "bar_count": len(self.bars),
        }


def downgrade_never_upgrade(series: LabeledSeries) -> LabeledSeries:
    """Explicit no-op guard used by tests to prove trust is not elevated."""
    return series
