"""Shared execution model: services/quant vs the upstream engine itself.

Where the two models overlap — long-only, single symbol, symmetric commission,
spread + slippage, no price limits, close-only stops/targets, position sizing
that does not hit the cash cap — the quant engine must reproduce upstream
``app.engines.backtest_product.run_backtest`` trade-for-trade and bar-for-bar.
The upstream engine is imported read-only; nothing in upstream/ is edited.
"""

from __future__ import annotations

import pytest

from app.engines.backtest_product import BacktestRunConfig, RiskModel, SignalDecision, run_backtest as upstream_run
from app.engines.execution_model import ExecutionModelConfig
from services.quant.costs import CostModel
from services.quant.engine import BacktestConfig, run_backtest
from tests.quant.helpers import SmaSide, bars


class UpAdapter:
    def __init__(self, inner) -> None:
        self.inner = inner
        self.strategy_id = inner.strategy_id

    def prepare(self, up_bars):
        self.inner.prepare([{"close": b["c"]} for b in up_bars])

    def decide(self, i):
        d = self.inner.decide(i)
        return SignalDecision(entry=d.entry, exit=d.exit)


CASES = [
    dict(seed=3, n=5, fill="NEXT_BAR_OPEN", comm=0.0, spread=0.0, slip=0.0, sl=None, tp=None),
    dict(seed=4, n=4, fill="NEXT_BAR_OPEN", comm=0.25, spread=0.2, slip=0.05, sl=None, tp=None),
    dict(seed=5, n=6, fill="SAME_BAR_CLOSE", comm=0.1, spread=0.0, slip=0.1, sl=None, tp=None),
    dict(seed=6, n=3, fill="NEXT_BAR_OPEN", comm=0.1, spread=0.1, slip=0.0, sl=3.0, tp=6.0),
    dict(seed=7, n=8, fill="SAME_BAR_CLOSE", comm=0.3, spread=0.1, slip=0.1, sl=2.0, tp=None),
    dict(seed=8, n=5, fill="NEXT_BAR_OPEN", comm=0.2, spread=0.0, slip=0.0, sl=None, tp=4.0, gaps=True),
]


@pytest.mark.parametrize("case", CASES, ids=[f"seed{c['seed']}-{c['fill']}" for c in CASES])
def test_trade_and_equity_parity_with_upstream(case):
    data = bars(320, seed=case["seed"], gaps=case.get("gaps", False))
    up_bars = [{"ts": b["time"] // 1000, "o": b["open"], "h": b["high"], "l": b["low"], "c": b["close"], "v": b["volume"]} for b in data]
    up_cfg = BacktestRunConfig(
        run_id="parity",
        execution=ExecutionModelConfig(initial_capital=100_000.0, commission_pct=case["comm"], spread_pct=case["spread"],
                                       slippage_pct=case["slip"], fill_policy=case["fill"]),
        risk=RiskModel(stop_loss_pct=case["sl"], take_profit_pct=case["tp"], max_position_pct=50.0),
    )
    up = upstream_run({"X": up_bars}, {"X": UpAdapter(SmaSide(case["n"]))}, up_cfg)
    mine = run_backtest(data, SmaSide(case["n"]), BacktestConfig(
        initial_capital=100_000.0, fill_policy="next_bar_open" if case["fill"] == "NEXT_BAR_OPEN" else "bar_close",
        position_pct=50.0, stop_loss_pct=case["sl"], take_profit_pct=case["tp"], price_limits="ignore",
        costs=CostModel.from_request({"preset": "custom", "buy_commission_pct": case["comm"], "sell_commission_pct": case["comm"],
                                      "spread_pct": case["spread"], "slippage_pct": case["slip"]}),
    ))
    assert len(up.trades) == len(mine["trades"]) > 3
    for u, m in zip(up.trades, mine["trades"]):
        assert (u.entry_index, u.exit_index, u.exit_reason, u.closed_at_end_of_data) == (m["entry_index"], m["exit_index"], m["exit_reason"], m["closed_at_end_of_data"])
        assert u.qty == m["qty"]
        for a, b in ((u.entry_price, m["entry_price"]), (u.exit_price, m["exit_price"]), (u.net_pnl, m["net_pnl"]), (u.commission_cash, m["commission"])):
            assert a == pytest.approx(b, rel=1e-12, abs=1e-9)
    up_eq = [p.equity for p in up.report.equity_curve]
    my_eq = [p["equity"] for p in mine["equity"]]
    assert len(up_eq) == len(my_eq)
    for a, b in zip(up_eq, my_eq):
        assert a == pytest.approx(b, rel=1e-12, abs=1e-6)
