"""Walk-forward (rolling / anchored IS→OOS) and Monte Carlo trade resampling (D13/D14).

Walk-forward discipline (ported from upstream shekar-saham
``app.engines.walk_forward`` — rolling window math is the upstream
``fold_windows`` itself, imported read-only):
  * per fold the parameter grid is ranked on the IN-SAMPLE window only;
  * the winner is frozen, then evaluated on the OUT-OF-SAMPLE window exactly
    once (``oos_eval_count`` = 1); OOS numbers never enter ranking;
  * an optional final holdout (last ``holdout_pct`` of bars) is excluded from
    every fold and evaluated once at the end with parameters selected on all
    pre-holdout data;
  * indicator warm-up for a window uses only bars BEFORE the window
    (``trade_from``), never bars after it.
"""

from __future__ import annotations

import itertools
import random
from statistics import mean, median
from typing import Any, Callable, Literal

from app.engines.walk_forward import fold_windows as upstream_rolling_windows

from services.chart_api.backtest_envelope import bars_digest, hash_of
from services.quant.engine import BacktestConfig, BacktestRefusal, run_backtest
from services.quant.strategies import TEMPLATES, StrategyError, resolve_template_params

MAX_GRID = 200
OBJECTIVES = ("sharpe", "total_return", "profit_factor")


def anchored_windows(available: int, n: int, train_bars: int, test_bars: int) -> list[tuple[tuple[int, int], tuple[int, int]]]:
    required = train_bars + n * test_bars
    if required > available:
        raise ValueError(f"fold_windows_unfit: required {required} > available {available}")
    return [((0, train_bars + i * test_bars), (train_bars + i * test_bars, train_bars + (i + 1) * test_bars)) for i in range(n)]


def expand_grid(template: str, grid: dict[str, list]) -> list[dict]:
    if template not in TEMPLATES:
        raise StrategyError("UNKNOWN_STRATEGY", f"unknown template {template!r}")
    keys = sorted(grid)
    combos = [dict(zip(keys, vals)) for vals in itertools.product(*[grid[k] for k in keys])] if keys else [{}]
    if len(combos) > MAX_GRID:
        raise StrategyError("RANGE_TOO_LARGE", f"parameter grid has {len(combos)} points; max {MAX_GRID}")
    valid = []
    for c in combos:
        try:
            valid.append(resolve_template_params(template, c))
        except StrategyError:
            continue  # e.g. fast >= slow: skipped, counted below
    if not valid:
        raise StrategyError("PARAM_OUT_OF_BOUNDS", "no valid parameter combination in the grid")
    return valid


def _score(metrics: dict, objective: str) -> float:
    v = metrics.get(objective)
    return float("-inf") if v is None else float(v)


def _window_run(bars, start, end, make, params, cfg: BacktestConfig, warmup: int):
    lo = max(0, start - warmup)
    sub = bars[lo:end]
    res = run_backtest(sub, make(params), cfg.model_copy(update={"trade_from": start - lo}))
    m = res["metrics"]
    return {k: m.get(k) for k in ("total_return", "cagr", "sharpe", "sortino", "max_drawdown", "trades", "win_rate", "profit_factor", "exposure")}


def walk_forward(bars: list[dict], template: str, grid: dict[str, list], make: Callable[[dict], Any], cfg: BacktestConfig, *,
                 mode: Literal["rolling", "anchored"] = "rolling", n_splits: int = 4, train_bars: int = 200, test_bars: int = 50,
                 objective: str = "sharpe", warmup_bars: int = 100, holdout_pct: float = 0.0) -> dict[str, Any]:
    if objective not in OBJECTIVES:
        raise BacktestRefusal("INVALID_INPUT", f"objective must be one of {OBJECTIVES}")
    combos = expand_grid(template, grid)
    hold = int(len(bars) * holdout_pct / 100.0)
    usable = len(bars) - hold
    try:
        wins = (upstream_rolling_windows if mode == "rolling" else anchored_windows)(usable, n_splits, train_bars, test_bars)
    except ValueError as exc:
        raise BacktestRefusal("RANGE_TOO_LARGE", str(exc)) from exc
    folds = []
    for k, ((a, b), (c, d)) in enumerate(wins):
        ranked = []
        for p in combos:
            m = _window_run(bars, a, b, make, p, cfg, warmup_bars)
            ranked.append((_score(m, objective), p, m))
        ranked.sort(key=lambda t: (-t[0], hash_of(t[1])))  # deterministic tie-break
        best_score, best_p, best_is = ranked[0]
        oos = _window_run(bars, c, d, make, best_p, cfg, warmup_bars)  # exactly once, after the winner is frozen
        folds.append({"fold": k, "train": [a, b], "test": [c, d], "train_time": [bars[a]["time"], bars[b - 1]["time"]],
                      "test_time": [bars[c]["time"], bars[d - 1]["time"]], "selected_params": best_p, "is_metrics": best_is,
                      "oos_metrics": oos, "is_trials": len(ranked), "oos_eval_count": 1})
    is_rpb = [f["is_metrics"]["total_return"] / (f["train"][1] - f["train"][0]) for f in folds]
    oos_rpb = [f["oos_metrics"]["total_return"] / (f["test"][1] - f["test"][0]) for f in folds]
    eff = (mean(oos_rpb) / mean(is_rpb)) if mean(is_rpb) > 0 else None
    chained = 1.0
    for f in folds:
        chained *= 1.0 + f["oos_metrics"]["total_return"]
    stable = len({hash_of(f["selected_params"]) for f in folds})
    holdout = None
    if hold > 0:
        ranked = []
        for p in combos:
            m = _window_run(bars, 0, usable, make, p, cfg, warmup_bars)
            ranked.append((_score(m, objective), p))
        ranked.sort(key=lambda t: (-t[0], hash_of(t[1])))
        sel = ranked[0][1]
        holdout = {"bars": [usable, len(bars)], "selected_params": sel, "metrics": _window_run(bars, usable, len(bars), make, sel, cfg, warmup_bars),
                   "eval_count": 1, "note": "one-time confirmation; never used for selection"}
    out = {
        "mode": mode, "objective": objective, "n_splits": n_splits, "train_bars": train_bars, "test_bars": test_bars,
        "warmup_bars": warmup_bars, "grid_points": len(combos), "folds": folds,
        "summary": {
            "oos_chained_return": chained - 1.0,
            "oos_mean_return": mean(f["oos_metrics"]["total_return"] for f in folds),
            "oos_median_return": median(f["oos_metrics"]["total_return"] for f in folds),
            "oos_positive_folds": sum(1 for f in folds if f["oos_metrics"]["total_return"] > 0),
            "wfo_efficiency": eff,
            "wfo_efficiency_definition": "mean OOS return-per-bar / mean IS return-per-bar of the selected params (None when IS mean <= 0)",
            "distinct_param_sets_selected": stable,
            "multiple_testing_note": f"{len(combos)} parameter sets were tried per fold; IS metrics are selection-biased upward. Judge by OOS only.",
        },
        "holdout": holdout,
        "rolling_window_math": "upstream app.engines.walk_forward.fold_windows" if mode == "rolling" else "anchored: train [0, train+i*test), test [train+i*test, train+(i+1)*test)",
        "dataset_hash": bars_digest(bars),
        "trust": "SYNTHETIC_OR_PAPER",
    }
    out["result_digest"] = hash_of({k: v for k, v in out.items() if k != "result_digest"})
    return out


def monte_carlo(trades: list[dict], initial: float, *, iterations: int = 1000, seed: int = 7, method: Literal["bootstrap", "shuffle"] = "bootstrap") -> dict[str, Any]:
    """Resample per-trade returns (net, compounded on equity) to show path dependence.

    bootstrap: draw len(trades) returns with replacement; shuffle: permute order
    (final equity identical, drawdown distribution varies). Seeded ``random.Random``
    — deterministic. Refuses below 10 trades (not statistically meaningful).
    """
    if len(trades) < 10:
        raise BacktestRefusal("INSUFFICIENT_DATA", f"Monte Carlo needs at least 10 trades (got {len(trades)}); refusing rather than manufacturing confidence")
    rets = [t["return_pct"] / 100.0 for t in trades]
    rng = random.Random(seed)
    finals, dds = [], []
    for _ in range(iterations):
        seq = [rng.choice(rets) for _ in rets] if method == "bootstrap" else rng.sample(rets, len(rets))
        eq = peak = initial
        mdd = 0.0
        for r in seq:
            eq *= 1.0 + r
            peak = max(peak, eq)
            mdd = max(mdd, (peak - eq) / peak if peak > 0 else 0.0)
        finals.append(eq / initial - 1.0)
        dds.append(mdd)

    def pct(xs, q):
        s = sorted(xs)
        return s[min(len(s) - 1, max(0, int(round(q / 100.0 * (len(s) - 1)))))]

    return {
        "method": method, "iterations": iterations, "seed": seed, "trades": len(trades),
        "total_return": {q: pct(finals, q) for q in (5, 25, 50, 75, 95)},
        "max_drawdown": {q: pct(dds, q) for q in (5, 25, 50, 75, 95)},
        "prob_loss": sum(1 for f in finals if f < 0) / iterations,
        "assumptions": "trades treated as i.i.d. (bootstrap) or exchangeable (shuffle); ignores autocorrelation, regime shifts and position-size path effects",
    }
