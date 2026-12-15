"""Pure-Python strategies and fixtures for quant tests (no Node needed)."""

from __future__ import annotations

from services.quant.strategies import Decision
from tests.reference.fixtures import ohlc_series


class SmaSide:
    """entry when close crosses above SMA(n); exit when it crosses below. Causal by construction."""

    strategy_id = "test:sma-side"
    risk: dict = {}

    def __init__(self, n: int = 5) -> None:
        self.n = n

    def prepare(self, bars):
        c = [b["close"] for b in bars]
        self.above = [None if i < self.n - 1 else c[i] > sum(c[i - self.n + 1 : i + 1]) / self.n for i in range(len(c))]

    def decide(self, i):
        a = self.above
        if i == 0 or a[i] is None or a[i - 1] is None:
            return Decision()
        return Decision(entry=a[i] and not a[i - 1], exit=(not a[i]) and a[i - 1])

    def describe(self):
        return {"kind": "test", "n": self.n}


class Scripted:
    strategy_id = "test:scripted"
    risk: dict = {}

    def __init__(self, entries=(), exits=()) -> None:
        self.entries, self.exits = set(entries), set(exits)

    def prepare(self, bars):
        pass

    def decide(self, i):
        return Decision(entry=i in self.entries, exit=i in self.exits)


def bars(n=300, seed=5, **kw):
    return ohlc_series(n, seed=seed, step_ms=86_400_000, **kw)
