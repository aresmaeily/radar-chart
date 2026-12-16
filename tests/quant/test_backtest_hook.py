"""services.quant implements Agent 5's BacktestHook (no ai_brain file edited)."""

from __future__ import annotations

from dataclasses import dataclass

from services.ai_brain.governor import Governor, KillSwitch
from services.ai_brain.memory import ResearchMemory
from services.ai_brain.strategy_designer import BacktestHookRequest, BacktestHookResult, DesignerService
from services.chart_api.governance import Gates
from services.quant import get_backtest_hook

RSL = "INPUT ema_fast = 12\nINPUT ema_slow = 26\nRISK stop_loss_pct = 5\nENTRY crossover(ema(close, ema_fast), ema(close, ema_slow))\nEXIT crossunder(ema(close, ema_fast), ema(close, ema_slow))\n"


def req(**kw):
    return BacktestHookRequest("cand-x", RSL, "digest-x", "1.0.0", "1D", {"stop_loss_pct": 5.0}, **kw)


def test_hook_completes_deterministically_with_is_oos_metrics():
    hook = get_backtest_hook()
    a = hook.submit(req())
    b = hook.submit(req())
    assert isinstance(a, BacktestHookResult) and a.status == "completed", a.message
    assert a.trust == "SYNTHETIC_OR_PAPER" and a.envelope_id and a.dataset_hash
    assert (a.envelope_id, a.dataset_hash, a.metrics) == (b.envelope_id, b.dataset_hash, b.metrics)
    assert {"is_total_return", "is_sharpe", "oos_total_return", "oos_max_drawdown", "is_trades"} <= set(a.metrics)


@dataclass(frozen=True)
class Wave2Request:  # the wave-2 request shape Agent 5 adds (extra fields with defaults)
    candidate_id: str = "c"
    rsl_source: str = RSL
    source_digest: str = "d"
    dsl_version: str = "1.0.0"
    timeframe: str | None = "1D"
    risk: dict | None = None
    data_mode: str = "synthetic"
    oos_fraction: float = 0.3
    seed: int = 42
    run_id: str | None = None


def test_hook_honours_wave2_fields_and_refuses_real_data():
    hook = get_backtest_hook()
    assert hook.submit(Wave2Request(seed=43)).dataset_hash != hook.submit(Wave2Request(seed=42)).dataset_hash
    assert hook.submit(Wave2Request(data_mode="real")).status == "failed"
    bad = hook.submit(Wave2Request(rsl_source="ENTRY nope(close)\n"))
    assert bad.status == "failed" and "RSL_INVALID" in bad.message


def test_designer_attaches_the_quant_backtest(tmp_path):
    g = Governor(Gates(False, False, False, False, False, False), KillSwitch())
    svc = DesignerService(g, ResearchMemory(tmp_path / "m.sqlite", governor=g), hook=get_backtest_hook())
    cand = svc.design("کراس EMA 20 و 50 با RSI زیر 30")
    assert cand["state"] == "candidate"
    out = svc.request_backtest(cand["candidate_id"])
    assert out["state"] == "backtest_attached" and out["backtest"]["status"] == "completed", out["backtest"]
    assert out["backtest"]["trust"] == "SYNTHETIC_OR_PAPER"


def test_hook_reports_a_real_look_ahead_check():
    res = get_backtest_hook().submit(req())
    assert res.metrics["look_ahead_check"] == "passed"
    detail = res.metrics["look_ahead_detail"]
    keys = ("decisions_identical", "engine_decisions_identical", "positions_identical", "equity_through_cut_minus_1_identical")
    assert len(detail["checks"]) >= 3 and all(all(c[k] for k in keys) for c in detail["checks"])
    assert res.metrics["cost_model"]


def test_lookahead_invariance_catches_a_peeking_strategy():
    from services.quant.engine import BacktestConfig
    from services.quant.research import lookahead_invariance
    from services.quant.strategies import Decision
    from tests.quant.helpers import bars

    class Peeker:  # cheats: buys when the NEXT close is higher
        strategy_id, risk = "peek", {}

        def prepare(self, b):
            self.c = [x["close"] for x in b]

        def decide(self, i):
            nxt = self.c[i + 1] if i + 1 < len(self.c) else self.c[i]
            return Decision(entry=nxt > self.c[i], exit=nxt < self.c[i])

    data = bars(300, seed=12)
    assert lookahead_invariance(data, Peeker, BacktestConfig(initial_capital=1e6))["result"] == "failed"
    from tests.quant.helpers import SmaSide
    assert lookahead_invariance(data, lambda: SmaSide(5), BacktestConfig(initial_capital=1e6))["result"] == "passed"
