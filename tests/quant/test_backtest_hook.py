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
