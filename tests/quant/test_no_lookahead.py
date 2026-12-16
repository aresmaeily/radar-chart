"""No-look-ahead property tests for strategies, the engine and walk-forward.

Property 1 (strategy): decide(i) on a prefix bars[:k] equals decide(i) on the
full series for every i < k — templates (through the real chart-core engine)
and RSL-1 programs (upstream interpreter).
Property 2 (engine): scrambling every bar AFTER index k leaves the equity
curve and all trades closed before k untouched (equity compared on [0, k-1)).
"""

from __future__ import annotations

import random

import pytest

from services.quant.engine import BacktestConfig, run_backtest
from services.quant.service import engine_indicators
from services.quant.strategies import RSLStrategy, TemplateStrategy
from tests.quant.helpers import SmaSide, bars

TEMPLATE_CASES = [
    ("ma_cross", {"ma": "EMA", "fast": 5, "slow": 21}),
    ("rsi_reversion", {"period": 7, "lower": 35, "upper": 65}),
    ("donchian_breakout", {"period": 15}),
    ("supertrend_follow", {"period": 7, "multiplier": 2}),
]
RSL = "INPUT f = 8\nINPUT s = 21\nRISK stop_loss_pct = 4\nENTRY crossover(ema(close, f), sma(close, s)) and rsi(close, 14) < 70\nEXIT crossunder(ema(close, f), sma(close, s)) or close < ref(lowest(low, 10), 1)\n"


def decisions(strategy, data):
    strategy.prepare(data)
    return [(d.entry, d.exit) for d in (strategy.decide(i) for i in range(len(data)))]


@pytest.mark.parametrize("name,params", TEMPLATE_CASES)
def test_template_decisions_are_prefix_stable(name, params):
    data = bars(260, seed=17)
    full = decisions(TemplateStrategy(name, params, engine_indicators), data)
    for k in (40, 121, 200):
        assert decisions(TemplateStrategy(name, params, engine_indicators), data[:k]) == full[:k], (name, k)


def test_rsl_decisions_are_prefix_stable():
    data = bars(260, seed=18)
    full = decisions(RSLStrategy(RSL), data)
    assert any(e for e, _ in full)
    for k in (30, 99, 180, 259):
        assert decisions(RSLStrategy(RSL), data[:k]) == full[:k], k


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
@pytest.mark.parametrize("fill", ["next_bar_open", "bar_close"])
def test_engine_ignores_the_future(seed, fill):
    data = bars(300, seed=seed)
    rng = random.Random(seed)
    k = rng.randrange(80, 280)
    scrambled = [dict(b) for b in data]
    for b in scrambled[k:]:
        f = 0.5 + rng.random()
        for key in ("open", "high", "low", "close"):
            b[key] = round(b[key] * f, 4)
        b["high"] = max(b["high"], b["open"], b["close"])
        b["low"] = min(b["low"], b["open"], b["close"])
        b["volume"] = float(rng.randint(1, 5000))
    cfg = BacktestConfig(initial_capital=1e6, fill_policy=fill, stop_loss_pct=3)
    a = run_backtest(data, SmaSide(6), cfg)
    b = run_backtest(scrambled, SmaSide(6), cfg)
    ea = [p["equity"] for p in a["equity"]][: k - 1]
    eb = [p["equity"] for p in b["equity"]][: k - 1]
    assert ea == eb
    closed_a = [t for t in a["trades"] if t["exit_index"] < k - 1]
    closed_b = [t for t in b["trades"] if t["exit_index"] < k - 1]
    assert closed_a == closed_b
