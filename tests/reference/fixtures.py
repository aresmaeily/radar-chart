"""Deterministic market-like fixtures generated in Python (independent of chart-core's PRNG)."""

from __future__ import annotations

import math


def lcg(seed: int):
    state = seed & 0xFFFFFFFF
    while True:
        state = (1664525 * state + 1013904223) & 0xFFFFFFFF
        yield state / 2**32


def ohlc_series(n: int, seed: int = 1, start: float = 100.0, vol: float = 0.02, step_ms: int = 60_000, gaps: bool = False) -> list[dict]:
    r = lcg(seed)
    bars = []
    price = start
    t0 = 1_704_067_200_000
    for i in range(n):
        o = price
        shock = (next(r) - 0.5) * 2 * vol
        if gaps and next(r) < 0.05:
            shock *= 6
        c = max(0.5, o * (1 + shock))
        hi = max(o, c) * (1 + next(r) * vol * 0.5)
        lo = min(o, c) * (1 - next(r) * vol * 0.5)
        bars.append({
            "time": t0 + i * step_ms,
            "open": round(o, 4),
            "high": round(hi, 4),
            "low": round(lo, 4),
            "close": round(c, 4),
            "volume": float(int(100 + next(r) * 900)),
        })
        price = c
    return bars


def tick_series(n: int, seed: int = 3, start: float = 50.0) -> list[dict]:
    r = lcg(seed)
    ticks = []
    t = 1_704_067_200_000
    p = start
    for _ in range(n):
        t += int(1 + next(r) * 2500)
        p = max(0.01, p + (next(r) - 0.5) * 0.4)
        ticks.append({"time": t, "price": round(p, 2), "volume": float(1 + int(next(r) * 20))})
    return ticks


def approx(a: float, b: float, tol: float = 1e-9) -> bool:
    return math.isclose(a, b, rel_tol=tol, abs_tol=tol)
