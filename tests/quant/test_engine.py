"""Deterministic engine behaviour on hand-checkable scenarios."""

from __future__ import annotations

import math
from statistics import mean, stdev

import pytest

from services.quant.costs import CostModel
from services.quant.engine import BacktestConfig, BacktestRefusal, run_backtest
from tests.quant.helpers import Scripted, SmaSide, bars

DAY = 86_400_000


def flat_bars(prices, vol=1e9, limits=None):
    out = []
    for i, (o, c) in enumerate(prices):
        b = {"time": 1_700_000_000_000 + i * DAY, "open": o, "high": max(o, c), "low": min(o, c), "close": c, "volume": vol}
        if limits:
            b["upperLimit"], b["lowerLimit"] = limits[i]
        out.append(b)
    return out


def test_tse_fees_hand_computed_round_trip():
    # signal bar 0 close=100 -> buy at open[1]=100; exit signal bar 2 -> sell at open[3]=110
    b = flat_bars([(100, 100), (100, 105), (105, 108), (110, 110), (110, 110)])
    cfg = BacktestConfig(initial_capital=1_000_000, costs=CostModel.from_request({"preset": "tse"}))
    r = run_backtest(b, Scripted(entries=[0], exits=[2]), cfg)
    (t,) = r["trades"]
    qty = math.floor(1_000_000 / (100 * 1.003712))  # affordability incl. buy fee
    assert t["qty"] == qty and t["entry_index"] == 1 and t["exit_index"] == 3
    buy_fee = 100 * qty * 0.003712
    sell_fee = 110 * qty * 0.0088
    assert t["commission"] == pytest.approx(buy_fee + sell_fee, rel=1e-12)
    assert t["net_pnl"] == pytest.approx(10 * qty - buy_fee - sell_fee, rel=1e-12)
    assert r["metrics"]["final_equity"] == pytest.approx(1_000_000 + t["net_pnl"], rel=1e-12)
    assert r["costs"]["source"]["status"] == "PROVISIONAL"


def test_fill_policies():
    b = flat_bars([(100, 101), (102, 103), (104, 105), (106, 107)])
    nbo = run_backtest(b, Scripted(entries=[0], exits=[1]), BacktestConfig(initial_capital=10_000))
    assert [(t["entry_index"], t["entry_price"], t["exit_index"], t["exit_price"]) for t in nbo["trades"]] == [(1, 102, 2, 104)]
    bc = run_backtest(b, Scripted(entries=[0], exits=[1]), BacktestConfig(initial_capital=10_000, fill_policy="bar_close"))
    assert [(t["entry_index"], t["entry_price"], t["exit_index"], t["exit_price"]) for t in bc["trades"]] == [(0, 101, 1, 103)]
    lat = run_backtest(b, Scripted(entries=[0], exits=[1]), BacktestConfig(initial_capital=10_000, latency_bars=1))
    assert [(t["entry_index"], t["exit_index"]) for t in lat["trades"]] == [(2, 3)]


def test_price_limit_buy_queue_refuses_entry_and_sell_queue_defers_exit():
    lim = [(110, 90)] * 6
    # bar1 opens at the upper limit -> buy unfillable
    b = flat_bars([(100, 100), (110, 110), (100, 100), (100, 100), (100, 100), (100, 100)], limits=lim)
    r = run_backtest(b, Scripted(entries=[0]), BacktestConfig(initial_capital=10_000))
    assert r["trades"] == [] and r["events"]["entry_refused:price_limit_buy_queue"] == 1
    ignored = run_backtest(b, Scripted(entries=[0]), BacktestConfig(initial_capital=10_000, price_limits="ignore"))
    assert ignored["trades"][0]["entry_index"] == 1
    # exit signal on bar 2, bars 3 and 4 open locked at the lower limit -> exit fills at bar 5
    b2 = flat_bars([(100, 100), (100, 100), (95, 95), (90, 90), (90, 92), (93, 93), (93, 93)], limits=[(110, 90)] * 7)
    r2 = run_backtest(b2, Scripted(entries=[0], exits=[2]), BacktestConfig(initial_capital=10_000))
    (t,) = r2["trades"]
    assert t["exit_index"] == 5 and r2["events"]["exit_deferred:price_limit_sell_queue"] == 2


def test_stop_loss_close_only_and_same_bar_reentry_refused():
    b = flat_bars([(100, 100), (100, 100), (100, 94), (93, 93), (95, 95), (96, 96)])
    r = run_backtest(b, Scripted(entries=[0, 3]), BacktestConfig(initial_capital=10_000, stop_loss_pct=5))
    assert r["trades"][0]["exit_reason"] == "STOP_LOSS" and r["trades"][0]["exit_index"] == 3
    assert r["events"]["same_bar_reentry_refused"] == 1


def test_determinism_and_digest_sensitivity():
    data = bars(260)
    cfg = BacktestConfig(costs=CostModel.from_request({"preset": "ifb", "slippage_pct": 0.1}))
    a = run_backtest(data, SmaSide(7), cfg)
    b = run_backtest([dict(x) for x in data], SmaSide(7), cfg)
    assert a["result_digest"] == b["result_digest"] and a["trades"] == b["trades"]
    c = run_backtest(data, SmaSide(7), cfg.model_copy(update={"fill_policy": "bar_close"}))
    assert c["result_digest"] != a["result_digest"]
    assert a["trust"] == "SYNTHETIC_OR_PAPER"


def test_metrics_against_independent_recomputation():
    data = bars(400, seed=9)
    r = run_backtest(data, SmaSide(10), BacktestConfig(initial_capital=1e6, costs=CostModel.from_request({"preset": "tse"})))
    eq = [p["equity"] for p in r["equity"]]
    rets = [eq[i] / eq[i - 1] - 1 for i in range(1, len(eq))]
    assert r["metrics"]["sharpe"] == pytest.approx(mean(rets) / stdev(rets) * math.sqrt(252), rel=1e-12)
    brute_dd = max((eq[i] - eq[j]) / eq[i] for i in range(len(eq)) for j in range(i, len(eq)))
    assert r["metrics"]["max_drawdown"] == pytest.approx(brute_dd, rel=1e-12)
    years = (data[-1]["time"] - data[0]["time"]) / (365.25 * DAY)
    assert r["metrics"]["cagr"] == pytest.approx((eq[-1] / 1e6) ** (1 / years) - 1, rel=1e-12)
    pnl = [t["net_pnl"] for t in r["trades"]]
    wins = [p for p in pnl if p > 0]
    assert r["metrics"]["win_rate"] == pytest.approx(len(wins) / len(pnl))
    assert r["metrics"]["profit_factor"] == pytest.approx(sum(wins) / -sum(p for p in pnl if p <= 0))
    held = sum(t["exit_index"] - t["entry_index"] for t in r["trades"])
    # exposure counts bars ending with an open position: entry bar .. exit bar - 1 (+ the END_OF_DATA bar)
    assert r["metrics"]["exposure"] == pytest.approx((held + sum(t["closed_at_end_of_data"] for t in r["trades"])) / len(eq))
    assert r["metrics"]["final_equity"] == pytest.approx(1e6 + sum(pnl), rel=1e-9)


def test_refusals():
    with pytest.raises(BacktestRefusal):
        run_backtest([], SmaSide(), BacktestConfig())
    bad = bars(10)
    bad[3]["close"] = float("nan")
    with pytest.raises(BacktestRefusal):
        run_backtest(bad, SmaSide(), BacktestConfig())
