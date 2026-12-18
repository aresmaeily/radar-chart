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

D19 additions (all recorded in the report, see docs/quant/BACKTEST_METHODOLOGY.md):
  * walk-forward efficiency WFE = annualised OOS return / annualised IS return,
    per fold and aggregate (annualised with ``cfg.annualization`` bars/year;
    ``None`` when the IS annualised return is <= 0 — a ratio against a losing
    or flat in-sample is not meaningful and is never reported as a number);
  * every window evaluation goes through a counter; the report carries the
    actual counts and the run refuses (ENGINE_ERROR) if any fold's OOS window
    was evaluated other than exactly once;
  * strict separation assertions per fold (train before test, warm-up strictly
    before its window, OOS windows disjoint and increasing, holdout disjoint);
  * per-fold execution stats (trades, exposure, costs paid, engine fill events)
    and wall-clock timing — timing is reported OUTSIDE the result digest, so the
    digest is byte-for-byte reproducible on rerun;
  * the cost / slippage / liquidity / settlement assumptions used;
  * ``robustness_report``: parameter perturbation grid (+/- pct) around the
    selected parameters and a seeded Monte Carlo over the pooled OOS trades.
"""

from __future__ import annotations

import itertools
import math
import random
import time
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


def _window_full(bars, start, end, make, params, cfg: BacktestConfig, warmup: int):
    lo = max(0, start - warmup)
    if not (lo <= start < end <= len(bars)):
        raise BacktestRefusal("ENGINE_ERROR", f"window [{start}, {end}) with warm-up from {lo} is not a valid causal window")
    sub = bars[lo:end]
    res = run_backtest(sub, make(params), cfg.model_copy(update={"trade_from": start - lo}))
    m = res["metrics"]
    metrics = {k: m.get(k) for k in ("total_return", "cagr", "sharpe", "sortino", "max_drawdown", "trades", "win_rate", "profit_factor", "exposure")}
    return metrics, res, lo


def _window_run(bars, start, end, make, params, cfg: BacktestConfig, warmup: int):
    return _window_full(bars, start, end, make, params, cfg, warmup)[0]


def annualize(total_return: float | None, n_bars: int, bars_per_year: int) -> float | None:
    """(1+R)^(bars_per_year/n_bars) - 1; None when undefined (R <= -100 % or no bars)."""
    if total_return is None or n_bars <= 0 or 1.0 + total_return <= 0:
        return None
    try:
        return (1.0 + total_return) ** (bars_per_year / n_bars) - 1.0
    except OverflowError:
        return None


def _ratio(num: float | None, den: float | None) -> float | None:
    if num is None or den is None or den <= 0 or not math.isfinite(num) or not math.isfinite(den):
        return None
    return num / den


def _separation_checks(wins, hold_start: int, n: int, warmup: int) -> list[dict]:
    checks, prev_test_end = [], None
    for k, ((a, b), (c, d)) in enumerate(wins):
        row = {
            "fold": k,
            "train_nonempty": a < b,
            "test_nonempty": c < d,
            "train_ends_before_test": b <= c,
            "test_after_previous_test": prev_test_end is None or c >= prev_test_end,
            "test_before_holdout": d <= hold_start,
            "warmup_strictly_before_window": max(0, c - warmup) <= c and max(0, a - warmup) <= a,
            "within_data": 0 <= a and d <= n,
        }
        row["ok"] = all(v for key, v in row.items() if key != "fold")
        checks.append(row)
        prev_test_end = d
    bad = [c for c in checks if not c["ok"]]
    if bad:
        raise BacktestRefusal("ENGINE_ERROR", f"train/test separation violated in fold(s) {[c['fold'] for c in bad]}", bad)
    return checks


def assumptions_of(cfg: BacktestConfig) -> dict[str, Any]:
    from services.quant.costs import TSE_FEE_SOURCE

    costs = cfg.costs.describe()
    return {
        "costs": costs,
        "fee_status": "PROVISIONAL" if cfg.costs.preset in ("tse", "ifb") else ("none (zero-cost run)" if cfg.costs.preset == "none" else "caller-supplied"),
        "fee_source": TSE_FEE_SOURCE if cfg.costs.preset in ("tse", "ifb") else None,
        "slippage": {"slippage_pct": cfg.costs.slippage_pct, "spread_pct": cfg.costs.spread_pct, "model": "adverse, applied after half-spread, per side"},
        "liquidity": {"volume_cap_pct": cfg.volume_cap_pct, "lot_size": cfg.lot_size, "min_lot": cfg.min_lot,
                      "price_limits": cfg.price_limits, "model": "entry quantity capped at volume_cap_pct of the execution bar volume; buy refused at upper limit (صف خرید), sell deferred at lower limit (صف فروش)"},
        "execution": {"fill_policy": cfg.fill_policy, "latency_bars": cfg.latency_bars, "position_pct": cfg.position_pct},
        "settlement": "T+0 assumed; TSE settles T+2 (PROVISIONAL) — not modelled",
        "annualization_bars_per_year": cfg.annualization,
    }


def walk_forward(bars: list[dict], template: str, grid: dict[str, list], make: Callable[[dict], Any], cfg: BacktestConfig, *,
                 mode: Literal["rolling", "anchored"] = "rolling", n_splits: int = 4, train_bars: int = 200, test_bars: int = 50,
                 objective: str = "sharpe", warmup_bars: int = 100, holdout_pct: float = 0.0,
                 oos_trades_sink: list | None = None) -> dict[str, Any]:
    if objective not in OBJECTIVES:
        raise BacktestRefusal("INVALID_INPUT", f"objective must be one of {OBJECTIVES}")
    combos = expand_grid(template, grid)
    hold = int(len(bars) * holdout_pct / 100.0)
    usable = len(bars) - hold
    try:
        wins = (upstream_rolling_windows if mode == "rolling" else anchored_windows)(usable, n_splits, train_bars, test_bars)
    except ValueError as exc:
        raise BacktestRefusal("RANGE_TOO_LARGE", str(exc)) from exc
    seps = _separation_checks(wins, usable, len(bars), warmup_bars)
    counts: dict[str, int] = {}

    def counted(fold_tag: str, phase: str, *args):
        key = f"{fold_tag}:{phase}"
        counts[key] = counts.get(key, 0) + 1
        return _window_full(*args)

    folds, timing, oos_trades = [], [], []
    ppy = cfg.annualization
    for k, ((a, b), (c, d)) in enumerate(wins):
        t0 = time.perf_counter_ns()
        ranked = []
        for p in combos:
            m, _, _ = counted(f"fold{k}", "is", bars, a, b, make, p, cfg, warmup_bars)
            ranked.append((_score(m, objective), p, m))
        ranked.sort(key=lambda t: (-t[0], hash_of(t[1])))  # deterministic tie-break
        best_score, best_p, best_is = ranked[0]
        t1 = time.perf_counter_ns()
        oos, oos_res, lo = counted(f"fold{k}", "oos", bars, c, d, make, best_p, cfg, warmup_bars)  # exactly once, after the winner is frozen
        t2 = time.perf_counter_ns()
        trade_from = c - lo
        fold_trades = [t for t in oos_res["trades"] if t["entry_index"] >= trade_from]
        oos_trades.extend(fold_trades)
        is_ann, oos_ann = annualize(best_is["total_return"], b - a, ppy), annualize(oos["total_return"], d - c, ppy)
        folds.append({"fold": k, "train": [a, b], "test": [c, d], "train_time": [bars[a]["time"], bars[b - 1]["time"]],
                      "test_time": [bars[c]["time"], bars[d - 1]["time"]], "selected_params": best_p, "is_metrics": best_is,
                      "oos_metrics": oos, "is_trials": len(ranked), "oos_eval_count": counts[f"fold{k}:oos"],
                      "is_annualized_return": is_ann, "oos_annualized_return": oos_ann, "wfe": _ratio(oos_ann, is_ann),
                      "warmup_from": lo,
                      "oos_execution": {"trades": len(fold_trades), "exposure": oos["exposure"],
                                        "fees_and_costs": sum(t["commission"] + t["spread_cost"] + t["slippage_cost"] for t in fold_trades),
                                        "commission": sum(t["commission"] for t in fold_trades),
                                        "avg_holding_bars": mean([t["holding_bars"] for t in fold_trades]) if fold_trades else None,
                                        "engine_events": oos_res.get("events", {})}})
        timing.append({"fold": k, "is_selection_ms": (t1 - t0) / 1e6, "oos_eval_ms": (t2 - t1) / 1e6, "is_runs": len(ranked), "oos_runs": 1})
    bad = [f["fold"] for f in folds if f["oos_eval_count"] != 1 or counts.get(f"fold{f['fold']}:is") != len(combos)]
    if bad:
        raise BacktestRefusal("ENGINE_ERROR", f"OOS must be evaluated exactly once per fold; violated in folds {bad}")
    is_rpb = [f["is_metrics"]["total_return"] / (f["train"][1] - f["train"][0]) for f in folds]
    oos_rpb = [f["oos_metrics"]["total_return"] / (f["test"][1] - f["test"][0]) for f in folds]
    eff = (mean(oos_rpb) / mean(is_rpb)) if mean(is_rpb) > 0 else None
    chained = 1.0
    for f in folds:
        chained *= 1.0 + f["oos_metrics"]["total_return"]
    stable = len({hash_of(f["selected_params"]) for f in folds})
    is_anns = [f["is_annualized_return"] for f in folds if f["is_annualized_return"] is not None]
    oos_anns = [f["oos_annualized_return"] for f in folds if f["oos_annualized_return"] is not None]
    total_oos_bars = sum(f["test"][1] - f["test"][0] for f in folds)
    agg_is = mean(is_anns) if len(is_anns) == len(folds) else None
    agg_oos_pooled = annualize(chained - 1.0, total_oos_bars, ppy)
    holdout = None
    if hold > 0:
        ranked = []
        for p in combos:
            m, _, _ = counted("holdout", "selection", bars, 0, usable, make, p, cfg, warmup_bars)
            ranked.append((_score(m, objective), p))
        ranked.sort(key=lambda t: (-t[0], hash_of(t[1])))
        sel = ranked[0][1]
        hm, _, _ = counted("holdout", "eval", bars, usable, len(bars), make, sel, cfg, warmup_bars)
        holdout = {"bars": [usable, len(bars)], "selected_params": sel, "metrics": hm,
                   "eval_count": counts["holdout:eval"], "note": "one-time confirmation; never used for selection"}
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
            "wfe": _ratio(mean(oos_anns), agg_is) if agg_is is not None and len(oos_anns) == len(folds) else None,
            "wfe_pooled": _ratio(agg_oos_pooled, agg_is),
            "wfe_definition": f"WFE = annualised OOS return / annualised IS return of the selected params, annualised as (1+R)^({ppy}/bars)-1. "
                              "Per fold: fold OOS vs fold IS. Aggregate 'wfe': mean fold OOS annualised / mean fold IS annualised; 'wfe_pooled': "
                              "chained OOS return annualised over all OOS bars / mean fold IS annualised. None when the IS denominator is <= 0 or undefined.",
            "is_annualized_mean": agg_is,
            "oos_annualized_mean": mean(oos_anns) if oos_anns else None,
            "oos_annualized_pooled": agg_oos_pooled,
            "folds_with_wfe": sum(1 for f in folds if f["wfe"] is not None),
            "multiple_testing_note": f"{len(combos)} parameter sets were tried per fold; IS metrics are selection-biased upward. Judge by OOS only.",
        },
        "holdout": holdout,
        "separation_checks": seps,
        "evaluation_counts": dict(sorted(counts.items())),
        "assumptions": assumptions_of(cfg),
        "oos_trade_count": len(oos_trades),
        "rolling_window_math": "upstream app.engines.walk_forward.fold_windows" if mode == "rolling" else "anchored: train [0, train+i*test), test [train+i*test, train+(i+1)*test)",
        "dataset_hash": bars_digest(bars),
        "trust": "SYNTHETIC_OR_PAPER",
    }
    out["result_digest"] = hash_of({k: v for k, v in out.items() if k != "result_digest"})
    # Wall-clock timing varies run to run: reported, never part of the reproducible digest.
    out["timing"] = {"per_fold": timing, "total_ms": sum(t["is_selection_ms"] + t["oos_eval_ms"] for t in timing),
                     "note": "wall-clock, excluded from result_digest"}
    if oos_trades_sink is not None:
        oos_trades_sink.extend(oos_trades)  # pooled OOS trades for robustness_report's Monte Carlo
    return out


def _perturb_values(v: Any, pcts: tuple[float, ...]) -> list[tuple[float, Any]]:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return []
    out = []
    for pct in pcts:
        nv = v * (1.0 + pct / 100.0)
        nv = int(round(nv)) if isinstance(v, int) else round(nv, 10)
        if nv != v:
            out.append((pct, nv))
    return out


def robustness_report(bars: list[dict], template: str, wf: dict, make: Callable[[dict], Any], cfg: BacktestConfig, *, oos_trades: list[dict],
                      pcts: tuple[float, ...] = (-20.0, -10.0, 10.0, 20.0), mc_iterations: int = 1000, seed: int = 7,
                      warmup_bars: int = 100) -> dict[str, Any]:
    """Sensitivity of the walk-forward result (diagnostic only — never feeds selection).

    * perturbation grid: each numeric parameter of the most-often selected set is
      moved by each pct (one at a time, ints rounded, invalid combos skipped) and
      re-run over the same OOS windows with the same warm-up; reports the chained
      OOS return per point vs the base point;
    * Monte Carlo: seeded bootstrap of the pooled OOS trades (refused below 10 trades).
    """
    folds = wf["folds"]
    freq: dict[str, list] = {}  # insertion order = first fold that selected it
    for f in folds:
        freq.setdefault(hash_of(f["selected_params"]), []).append(f["selected_params"])
    groups = list(freq.values())
    base = max(groups, key=lambda xs: (len(xs), -groups.index(xs)))[0]  # most often selected; ties -> earliest fold

    def oos_chain(params) -> float:
        chained = 1.0
        for f in folds:
            c, d = f["test"]
            m = _window_run(bars, c, d, make, params, cfg, warmup_bars)
            chained *= 1.0 + m["total_return"]
        return chained - 1.0

    base_ret = oos_chain(base)
    grid = []
    for name in sorted(base):
        for pct, nv in _perturb_values(base[name], pcts):
            cand = {**base, name: nv}
            try:
                cand = resolve_template_params(template, cand)
            except StrategyError as exc:
                grid.append({"param": name, "pct": pct, "value": nv, "skipped": str(exc)})
                continue
            r = oos_chain(cand)
            grid.append({"param": name, "pct": pct, "value": nv, "oos_chained_return": r, "delta_vs_base": r - base_ret,
                         "same_sign_as_base": (r > 0) == (base_ret > 0)})
    ran = [g for g in grid if "oos_chained_return" in g]
    try:
        mc = monte_carlo(oos_trades, cfg.initial_capital, iterations=mc_iterations, seed=seed)
    except BacktestRefusal as exc:
        mc = {"refused": True, "code": exc.code, "message": str(exc)}
    return {
        "base_params": base, "base_oos_chained_return": base_ret, "perturbation_pcts": list(pcts), "grid": grid,
        "points_evaluated": len(ran),
        "sign_stability": (sum(1 for g in ran if g["same_sign_as_base"]) / len(ran)) if ran else None,
        "worst_delta": min((g["delta_vs_base"] for g in ran), default=None),
        "best_delta": max((g["delta_vs_base"] for g in ran), default=None),
        "monte_carlo_oos_trades": mc,
        "seed": seed,
        "note": "diagnostic only: perturbed runs reuse the OOS windows and never influence parameter selection",
    }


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
