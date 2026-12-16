"""BacktestHook implementation for the AI brain (Agent 5's seam).

Implements ``services.ai_brain.strategy_designer.BacktestHook`` structurally
(``submit(request) -> BacktestHookResult``); Agent 5's resolver
(services/ai_brain/backtest_hooks.py) auto-detects ``get_backtest_hook``
here. No ai_brain file is edited.

Determinism: the dataset is the seeded synthetic series for a fixed
instrument/timeframe/span (request.seed, default 42); the same request gives
the same ``dataset_hash``, ``envelope_id`` and ``metrics`` — the research
loop's reproduction check relies on that. Real data is never used here
(``data_mode`` other than "synthetic" is refused: AI2_ENABLED/LIVE gates closed).
"""

from __future__ import annotations

from typing import Any

from services.chart_api.backtest_envelope import hash_of

DEFAULT_INSTRUMENT = "IR_TSE:FOLD"
DEFAULT_SPAN = ("2023-01-01", "2026-06-30")
TIMEFRAMES = {"1D", "D", "1d", None, ""}


class QuantBacktestHook:
    name = "radar-quant"

    def __init__(self, instrument: str = DEFAULT_INSTRUMENT, span: tuple[str, str] = DEFAULT_SPAN) -> None:
        self.instrument = instrument
        self.span = span

    def submit(self, request: Any):
        from services.ai_brain.strategy_designer import BacktestHookResult
        from services.quant import service
        from services.quant.strategies import StrategyError
        from services.quant.engine import BacktestRefusal

        data_mode = getattr(request, "data_mode", "synthetic")
        if data_mode != "synthetic":
            return BacktestHookResult("failed", message=f"data_mode={data_mode!r} refused: only synthetic data is admitted (gates closed)")
        tf = getattr(request, "timeframe", None)
        if tf not in TIMEFRAMES:
            return BacktestHookResult("failed", message=f"timeframe {tf!r} not supported by the hook (daily only)")
        seed = int(getattr(request, "seed", 42) or 42)
        oos = float(getattr(request, "oos_fraction", 0.3) or 0.0)
        risk = dict(getattr(request, "risk", {}) or {})
        try:
            bars = service.synthetic_bars(self.instrument, "1D", self.span[0], self.span[1], seed=seed, start_price=10_000.0)
            cut = int(len(bars) * (1.0 - oos)) if 0 < oos < 0.9 else len(bars)
            config = {"costs": {"preset": "tse"}, "position_pct": 100.0}
            if risk.get("stop_loss_pct"):
                config["stop_loss_pct"] = float(risk["stop_loss_pct"])
            if risk.get("take_profit_pct"):
                config["take_profit_pct"] = float(risk["take_profit_pct"])
            is_res = service.run(bars[:cut], {"rsl": request.rsl_source}, config)
            oos_res = service.run(bars, {"rsl": request.rsl_source}, {**config, "trade_from": cut}) if cut < len(bars) else None
            from services.quant.engine import BacktestConfig
            from services.quant.research import lookahead_invariance
            from services.quant.service import _cfg_dict
            from services.quant.strategies import RSLStrategy

            la = lookahead_invariance(bars, lambda: RSLStrategy(request.rsl_source), BacktestConfig(**_cfg_dict(config)))
        except (StrategyError, BacktestRefusal) as exc:
            return BacktestHookResult("failed", message=f"{exc.code}: {exc}"[:300], trust="SYNTHETIC_OR_PAPER")
        keep = ("total_return", "cagr", "sharpe", "sortino", "max_drawdown", "trades", "win_rate", "profit_factor", "exposure", "benchmark_buy_and_hold_return")
        metrics = {f"is_{k}": is_res["metrics"].get(k) for k in keep}
        if oos_res is not None:
            metrics |= {f"oos_{k}": oos_res["metrics"].get(k) for k in keep}
        metrics["costs_preset"] = "tse (PROVISIONAL)"
        metrics["cost_model"] = "tse: buy 0.3712% / sell 0.88% commission (PROVISIONAL), next-bar-open fills, price-limit queues enforced"
        metrics["look_ahead_check"] = la["result"]  # "passed" | "failed" — read by the AI Skeptic
        metrics["look_ahead_detail"] = la
        metrics["variants_tested"] = 1
        envelope_id = "env-" + hash_of({"is": is_res["result_digest"], "oos": oos_res and oos_res["result_digest"], "req": request.source_digest})[:20]
        return BacktestHookResult(
            "completed", envelope_id=envelope_id, dataset_hash=is_res["dataset_hash"] if oos_res is None else oos_res["dataset_hash"],
            trust="SYNTHETIC_OR_PAPER", metrics=metrics,
            message=f"deterministic bar backtest ({is_res['engine_version']}) on seeded synthetic {self.instrument} 1D; IS bars {cut}, OOS bars {len(bars) - cut}; runs {is_res['run_id']}" + (f", {oos_res['run_id']}" if oos_res else ""),
        )


def get_backtest_hook() -> QuantBacktestHook:
    """Factory imported by services.ai_brain.backtest_hooks.resolve_backtest_hook."""
    return QuantBacktestHook()
