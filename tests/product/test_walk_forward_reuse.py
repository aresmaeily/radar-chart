"""Walk-forward optimisation is reused from the migrated snapshot, not rewritten.

The migrated ``app.engines.walk_forward`` engine already carries the
out-of-sample discipline. This repository adds provenance around it: the same
bar window that fed the folds is hashed into a backtest envelope so a fold
table can be tied to the exact data and parameters that produced it.
"""

from __future__ import annotations

import pytest

from app.engines.backtest_optimizer import Objective, ParameterSpace
from app.engines.walk_forward import fold_windows, run_walk_forward
from services.chart_api.backtest_envelope import BacktestRequest, CostModel, build_envelope


def bars(count: int = 400) -> list[dict]:
    out = []
    price = 100.0
    for i in range(count):
        price += ((i * 37) % 11 - 5) * 0.4
        out.append(
            {
                "time": 1_600_000_000_000 + i * 86_400_000,
                "open": price,
                "high": price + 1.2,
                "low": price - 1.2,
                "close": price + 0.3,
                "volume": 1000 + (i % 7) * 10,
            }
        )
    return out


def evaluate(params: dict, window: list[dict]) -> float:
    """A deterministic stand-in objective: the sign-weighted move over the window."""
    factor = float(params["factor"])
    moves = sum(b["close"] - b["open"] for b in window)
    return round(factor * moves, 6)


SPACE = ParameterSpace(grid={"factor": [0.5, 1.0, 1.5]})


def run(series: list[dict], seed: int = 11) -> object:
    return run_walk_forward(
        series,
        n=3,
        train_bars=60,
        test_bars=30,
        space=SPACE,
        objective=Objective.SHARPE,
        seed=seed,
        max_evals_per_fold=10,
        evaluate=evaluate,
        digest_body={"symbol": "TEST", "timeframe": "1D", "count": len(series)},
        strategy_id="s-1",
    )


def test_fold_windows_are_rolling_and_disjoint_in_their_test_span():
    windows = fold_windows(400, 3, 60, 30)
    tests = [w[1] for w in windows]
    for earlier, later in zip(tests, tests[1:]):
        assert earlier[1] <= later[0]


def test_three_folds_run_and_each_confirms_out_of_sample_exactly_once():
    result = run(bars())
    assert len(result.folds) == 3
    for fold in result.folds:
        assert fold["oos_evaluated_once"] is True
        assert fold["oos_eval_count"] == 1
        assert fold["best_params"] is not None


def test_the_fold_seed_is_derived_from_the_base_seed():
    result = run(bars(), seed=5)
    assert [f["fold_seed"] for f in result.folds] == [5, 6, 7]


def test_identical_inputs_produce_an_identical_digest():
    assert run(bars()).reproducibility_digest == run(bars()).reproducibility_digest


def test_a_different_seed_produces_a_different_digest():
    assert run(bars(), seed=5).reproducibility_digest != run(bars(), seed=6).reproducibility_digest


def test_an_unfit_window_is_refused_not_truncated():
    with pytest.raises(ValueError):
        run(bars(80))


def test_the_fold_table_can_be_bound_to_the_exact_bars_it_ran_on():
    series = bars()
    result = run(series)
    envelope = build_envelope(
        request=BacktestRequest(
            strategy_id="s-1",
            strategy_source="factor * momentum",
            symbol="TEST",
            timeframe="1D",
            params={"factor": 1.0, "n": 3, "train_bars": 60, "test_bars": 30},
            cost_model=CostModel(commission_bps=0, slippage_bps=0, spread_bps=0),
            seed=11,
        ),
        bars=series,
        metrics={"folds": len(result.folds), "digest": result.reproducibility_digest},
    )
    assert envelope.dataset_hash
    assert envelope.envelope_id
    assert envelope.trust == "SYNTHETIC_OR_PAPER"


def test_the_engine_never_reads_a_wall_clock():
    import inspect

    from app.engines import walk_forward as wf

    source = inspect.getsource(wf)
    assert "time.time(" not in source
    assert "datetime.now(" not in source
