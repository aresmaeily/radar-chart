"""Seeded synthetic OHLCV generator for dry-runs and tests.

Output is SYNTHETIC_OR_PAPER by definition. It exists so the brain's
orchestrator, memory and designer can be exercised end-to-end without any
market data source (LIVE_MARKET_DATA_ENABLED=0).
"""

from __future__ import annotations

import random


def synthetic_bars(
    n: int,
    *,
    seed: int = 1,
    start: int = 1_700_000_000,
    step: int = 86_400,
    drift: float = 0.001,
    vol: float = 0.015,
    with_volume: bool = True,
    price: float = 100.0,
) -> list[dict]:
    rng = random.Random(seed)
    out: list[dict] = []
    p = price
    for i in range(n):
        o = p
        c = max(0.01, o * (1 + drift + rng.gauss(0, vol)))
        h = max(o, c) * (1 + abs(rng.gauss(0, vol / 3)))
        lo = min(o, c) * (1 - abs(rng.gauss(0, vol / 3)))
        bar = {"time": start + i * step, "open": o, "high": h, "low": lo, "close": c}
        bar["volume"] = 1000.0 + rng.random() * 500.0 if with_volume else 0.0
        out.append(bar)
        p = c
    return out
