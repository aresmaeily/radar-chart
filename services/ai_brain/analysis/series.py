"""Small deterministic series helpers.

MACD, ATR and OBV are reused from the migrated engine
(``app.engines.indicators``) rather than rewritten; EMA and Wilder RSI follow
the conventions documented in the upstream ANALYST-1 engine (SMA-seeded EMA,
MOM-1 Wilder RSI) and are cross-checked against it in
``tests/ai/test_reference_parity.py``.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

_UPSTREAM = Path(__file__).resolve().parents[3] / "upstream" / "shekar-saham" / "backend"


def ensure_upstream_importable() -> None:
    p = str(_UPSTREAM)
    if p not in sys.path:
        sys.path.insert(0, p)


ensure_upstream_importable()
from app.engines import indicators as upstream_indicators  # noqa: E402


def sma(values: list[float], period: int) -> list[float | None]:
    out: list[float | None] = [None] * len(values)
    if period <= 0:
        return out
    run = 0.0
    for i, v in enumerate(values):
        run += v
        if i >= period:
            run -= values[i - period]
        if i >= period - 1:
            out[i] = run / period
    return out


def ema(values: list[float], period: int) -> list[float | None]:
    """SMA-seeded EMA; None until the seed index (period-1)."""
    out: list[float | None] = [None] * len(values)
    if len(values) < period:
        return out
    k = 2.0 / (period + 1)
    prev = sum(values[:period]) / period
    out[period - 1] = prev
    for i in range(period, len(values)):
        prev = values[i] * k + prev * (1 - k)
        out[i] = prev
    return out


def rsi_wilder(closes: list[float], period: int = 14) -> list[float | None]:
    """Wilder RSI; None before index ``period`` (not 0.0 — absence is explicit)."""
    out: list[float | None] = [None] * len(closes)
    if len(closes) <= period:
        return out
    gains = losses = 0.0
    for i in range(1, period + 1):
        d = closes[i] - closes[i - 1]
        gains += max(d, 0.0)
        losses += max(-d, 0.0)
    ag, al = gains / period, losses / period

    def _r(g: float, l: float) -> float:
        if l == 0:
            return 50.0 if g == 0 else 100.0
        return 100.0 - 100.0 / (1.0 + g / l)

    out[period] = _r(ag, al)
    for i in range(period + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        ag = (ag * (period - 1) + max(d, 0.0)) / period
        al = (al * (period - 1) + max(-d, 0.0)) / period
        out[i] = _r(ag, al)
    return out


def percentile_rank(history: list[float], value: float) -> float:
    if not history:
        return 0.0
    return sum(1 for h in history if h <= value) / len(history)


def macd_hist(bars: list[dict]) -> list[float]:
    return [p["value"] for p in upstream_indicators.macd(bars)["histogram"]]


def atr_series(bars: list[dict], period: int = 14) -> list[float | None]:
    raw = upstream_indicators.atr(bars, period)
    by_time = {p["time"]: p["value"] for p in raw}
    return [by_time.get(b["time"]) for b in bars]


def obv_series(bars: list[dict]) -> list[float]:
    return [p["value"] for p in upstream_indicators.obv(bars)]


_TF = re.compile(r"^(?:(\d+)\s*([smhdwSMHDW])|([mMhHdDwW])(\d+))$")
_UNIT = {"s": 1, "m": 60, "h": 3600, "d": 86400, "w": 604800}


def timeframe_seconds(tf: str) -> int | None:
    """Duration of a timeframe label in seconds, or None when unknown.

    Accepts ``1m 5m 15m 1h 4h 1D 1W`` and ``M5 H1 H4 D1 W1``. ``1M`` (month) and
    range/tick constructions (10R, 100R…) have no fixed duration → None, and
    the caller must then refuse to reason about bar closure.
    """
    t = tf.strip()
    if t in ("1M", "1mo", "MN"):
        return None
    m = _TF.match(t)
    if not m:
        return None
    if m.group(1):
        n, u = int(m.group(1)), m.group(2)
    else:
        u, n = m.group(3), int(m.group(4))
    if u == "M" and m.group(1):
        return None  # "1M" month handled above; any other N-month is not fixed
    return n * _UNIT[u.lower()]


def time_scale(sample_time: int) -> int:
    """Bar times in this product are epoch seconds or epoch milliseconds."""
    return 1000 if sample_time > 100_000_000_000 else 1
