"""Server-owned trust policy for envelopes built from client bars (SEC-003).

A client cannot assert verification. While ``LIVE_MARKET_DATA_ENABLED`` is
closed (always, in this product) no admitted provider exists, so every
envelope this service builds is ``verified=False`` / ``SYNTHETIC_OR_PAPER``.
Client-supplied trust fields that would raise trust are refused, never
silently honoured or silently dropped:

* ``verified: true`` -> 422 ``TRUST_CONTRADICTION`` (existing code, kept);
* any ``trust_level`` other than null / ``SYNTHETIC_OR_PAPER`` -> 422
  ``CLIENT_TRUST_REFUSED``.

There is deliberately no code path here that returns HISTORICAL: a verified
label can only come from a server-side provider record, which does not exist
while the live gate is closed. Opening that gate is an owner decision and must
add such a record first.
"""

from __future__ import annotations

from services.chart_api.backtest_envelope import TRUST_SYNTHETIC


class ClientTrustRefused(Exception):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def server_trust() -> tuple[str, bool]:
    """(trust_level, verified) the server assigns to client-supplied bars."""
    return TRUST_SYNTHETIC, False


def check_client_trust_fields(verified: bool | None, trust_level: str | None) -> None:
    if verified:
        raise ClientTrustRefused(
            "verified=true cannot be asserted by a client; envelopes over client bars are SYNTHETIC_OR_PAPER "
            "while LIVE_MARKET_DATA_ENABLED is closed",
            "TRUST_CONTRADICTION",
        )
    level = (trust_level or "").strip().upper()
    if level and level != TRUST_SYNTHETIC:
        raise ClientTrustRefused(
            f"trust_level {trust_level!r} cannot be asserted by a client; the server assigns trust",
            "CLIENT_TRUST_REFUSED",
        )
