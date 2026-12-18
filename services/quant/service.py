"""Service layer shared by the HTTP routes and the AI BacktestHook.

* indicator provider = chart-core through the engine bridge (one maths implementation);
* bars = caller-supplied or the seeded synthetic series from chart-core;
* results cached in-process by deterministic run id (digest prefix) for GET.
"""

from __future__ import annotations

import threading
from collections import OrderedDict
from typing import Any

from services.chart_api.backtest_envelope import hash_of
from services.chart_api.engine_bridge import EngineRefusal, get_engine
from services.quant.engine import BacktestConfig, BacktestRefusal, run_backtest
from services.quant.research import monte_carlo, robustness_report, walk_forward
from services.quant.strategies import StrategyError, TemplateStrategy, build_strategy


def engine_indicators(bars: list[dict], jobs: list[dict]) -> list[dict]:
    try:
        return get_engine().call("indicators.batch", {"bars": bars, "jobs": jobs})
    except EngineRefusal as exc:
        raise StrategyError(exc.code, str(exc), exc.detail) from exc


def synthetic_bars(instrument: str, timeframe: str, start: str, end: str, seed: int = 7, start_price: float = 1000.0) -> list[dict]:
    try:
        res = get_engine().call("bars.series", {"instrument": instrument, "timeframe": timeframe, "from": start, "to": end, "seed": seed, "startPrice": start_price})
    except EngineRefusal as exc:
        raise StrategyError(exc.code, str(exc), exc.detail) from exc
    return res["bars"]


class ResultStore:
    def __init__(self, cap: int = 200) -> None:
        self.cap = cap
        self._d: OrderedDict[str, dict] = OrderedDict()
        self._lock = threading.Lock()

    def put(self, kind: str, result: dict) -> str:
        run_id = f"{kind}-{result['result_digest'][:16]}"
        with self._lock:
            self._d[run_id] = {**result, "run_id": run_id, "kind": kind}
            self._d.move_to_end(run_id)
            while len(self._d) > self.cap:
                self._d.popitem(last=False)
        return run_id

    def get(self, run_id: str) -> dict | None:
        with self._lock:
            return self._d.get(run_id)


STORE = ResultStore()


def run(bars: list[dict], strategy_spec: dict, config: dict | None, *, monte_carlo_opts: dict | None = None, input_trust: str = "SYNTHETIC_OR_PAPER") -> dict:
    cfg = BacktestConfig(**(_cfg_dict(config)))
    strat = build_strategy(strategy_spec, engine_indicators)
    res = run_backtest(bars, strat, cfg)
    res["trust"] = input_trust if input_trust in ("SYNTHETIC_OR_PAPER", "USER_IMPORTED") else "SYNTHETIC_OR_PAPER"
    if monte_carlo_opts is not None:
        try:
            res["monte_carlo"] = monte_carlo(res["trades"], cfg.initial_capital, **monte_carlo_opts)
        except BacktestRefusal as exc:
            res["monte_carlo"] = {"refused": True, "code": exc.code, "message": str(exc)}
    res["run_id"] = STORE.put("bt", res)
    return res


def run_walk_forward(bars: list[dict], template: str, grid: dict, config: dict | None, *, robustness: dict | None = None, seed: int = 7, **opts: Any) -> dict:
    """Walk-forward (+ optional robustness report). ``seed`` drives every random component (Monte Carlo);
    the walk-forward itself has none. The robustness block is folded into the digest, timing is not."""
    cfg = BacktestConfig(**(_cfg_dict(config)))
    make = lambda p: TemplateStrategy(template, p, engine_indicators)  # noqa: E731
    sink: list = []
    res = walk_forward(bars, template, grid, make, cfg, oos_trades_sink=sink, **opts)
    res["seed"] = seed
    if robustness is not None:
        res["robustness"] = robustness_report(bars, template, res, make, cfg, oos_trades=sink, seed=seed,
                                              warmup_bars=opts.get("warmup_bars", 100), **robustness)
    timing = res.pop("timing")
    res["result_digest"] = hash_of({k: v for k, v in res.items() if k != "result_digest"})
    res["timing"] = timing
    res["run_id"] = STORE.put("wf", res)
    return res


def _cfg_dict(config: dict | None) -> dict:
    from services.quant.costs import CostModel

    d = dict(config or {})
    d["costs"] = CostModel.from_request(d.get("costs"))
    return d
