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


class _DecisionRecorder:
    """Wraps a strategy and records every decide(i) the engine asks for."""

    def __init__(self, inner: Any) -> None:
        self._inner = inner
        self.strategy_id = getattr(inner, "strategy_id", "unknown")
        self.risk = getattr(inner, "risk", {}) or {}
        self.calls: dict[int, tuple[bool, bool]] = {}

    def prepare(self, bars: list[dict]) -> None:
        self._inner.prepare(bars)

    def decide(self, i: int):
        d = self._inner.decide(i)
        self.calls[i] = (bool(d.entry), bool(d.exit))
        return d


def _positions_before(trades: list[dict], k: int) -> list[dict]:
    """Position state visible on bars [0, k): entries before k, exits only if before k."""
    out = []
    for t in trades:
        if t["entry_index"] >= k:
            continue
        view = {key: t[key] for key in ("entry_signal_index", "entry_index", "entry_price", "qty")}
        if t["exit_index"] < k:
            view.update({key: t[key] for key in ("exit_signal_index", "exit_index", "exit_price", "net_pnl", "exit_reason")})
        else:
            view["open_at_cut"] = True
        out.append(view)
    return out


def _perturb_from(bars: list[dict], k: int, rng: random.Random) -> list[dict]:
    pert = [dict(b) for b in bars]
    for b in pert[k:]:
        f = 0.6 + 0.8 * rng.random()
        for key in ("open", "high", "low", "close"):
            b[key] = b[key] * f
        b["high"] = max(b["high"], b["open"], b["close"])
        b["low"] = min(b["low"], b["open"], b["close"])
        if isinstance(b.get("volume"), (int, float)):
            b["volume"] = float(rng.randint(1, 10**6))
        for lim in ("upperLimit", "lowerLimit"):
            if isinstance(b.get(lim), (int, float)):
                b[lim] = b[lim] * f
    return pert


def lookahead_invariance(bars: list[dict], make: Callable[[], Any], cfg: BacktestConfig, *,
                         cuts: tuple[float, ...] = (0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9), seed: int = 97) -> dict[str, Any]:
    """Perturb-the-future invariance check (D12/D13 leakage protection).

    For each cut k, every bar at index >= k is rescaled by a seeded random
    factor (OHLC kept consistent, volume randomised). Under a causal strategy +
    engine, everything that is knowable on bars [0, k) must be identical
    between the original and the perturbed series:
      * the strategy's decision at every bar i < k (probed directly on a fresh
        prepared instance, so decisions the engine skipped are checked too),
      * the decisions the engine actually requested during the backtest for i < k,
      * the position state on [0, k) (entries before k, exits before k),
      * the equity curve through bar k-1.
    A decision at bar k-1 may only use bars <= k-1; if it changes when only bars
    >= k changed, the strategy peeked. Any difference -> "failed".
    """
    rng = random.Random(seed)
    base_rec = _DecisionRecorder(make())
    base = run_backtest(bars, base_rec, cfg)
    base_probe = make()
    base_probe.prepare([dict(b) for b in bars])
    checks = []
    seen: set[int] = set()
    for frac in cuts:
        k = max(2, min(len(bars) - 1, int(len(bars) * frac)))
        if k in seen:
            continue
        seen.add(k)
        pert = _perturb_from(bars, k, rng)
        rec = _DecisionRecorder(make())
        other = run_backtest(pert, rec, cfg)
        probe = make()
        probe.prepare(pert)
        dec_diff = [i for i in range(k)
                    if (bool(base_probe.decide(i).entry), bool(base_probe.decide(i).exit)) != (bool(probe.decide(i).entry), bool(probe.decide(i).exit))]
        eng_same = {i: v for i, v in base_rec.calls.items() if i < k} == {i: v for i, v in rec.calls.items() if i < k}
        pos_same = _positions_before(base["trades"], k) == _positions_before(other["trades"], k)
        eq_same = [p["equity"] for p in base["equity"][:k]] == [p["equity"] for p in other["equity"][:k]]
        checks.append({"cut_index": k, "decisions_identical": not dec_diff, "first_divergent_decision": dec_diff[0] if dec_diff else None,
                       "engine_decisions_identical": eng_same, "positions_identical": pos_same, "equity_through_cut_minus_1_identical": eq_same})
    passed = all(c["decisions_identical"] and c["engine_decisions_identical"] and c["positions_identical"] and c["equity_through_cut_minus_1_identical"] for c in checks)
    return {"result": "passed" if passed else "failed",
            "method": "perturb-future-bars invariance (seeded rescale of bars >= cut k; compare decisions/positions on [0,k) and equity through k-1)",
            "seed": seed, "checks": checks}
