"""Walk-forward discipline + Monte Carlo determinism (services/quant/research.py)."""

from __future__ import annotations

import pytest

from app.engines.walk_forward import fold_windows
from services.quant import research
from services.quant.engine import BacktestConfig, BacktestRefusal, run_backtest
from services.quant.strategies import Decision
from tests.quant.helpers import SmaSide, bars


class ParamSma(SmaSide):
    """Template-shaped pure-Python strategy so walk-forward can run without Node."""

    def __init__(self, params):
        super().__init__(params["period"])


@pytest.fixture(autouse=True)
def fake_template(monkeypatch):
    monkeypatch.setitem(research.TEMPLATES, "t_sma", {"params": {"period": {"type": "int", "min": 2, "max": 100, "default": 5}}, "rule": "test"})


def wf(data, **kw):
    calls = []

    def make(p):
        calls.append(p)
        return ParamSma(p)

    out = research.walk_forward(data, "t_sma", {"period": [3, 5, 8, 13]}, make, BacktestConfig(initial_capital=1e6), **kw)
    return out, calls


def test_rolling_windows_are_upstream_fold_windows_and_anchored_grow():
    data = bars(600, seed=21)
    out, _ = wf(data, mode="rolling", n_splits=4, train_bars=200, test_bars=80, warmup_bars=20)
    assert [(tuple(f["train"]), tuple(f["test"])) for f in out["folds"]] == fold_windows(600, 4, 200, 80)
    anc, _ = wf(data, mode="anchored", n_splits=3, train_bars=200, test_bars=80, warmup_bars=20)
    assert [f["train"][0] for f in anc["folds"]] == [0, 0, 0] and [f["train"][1] for f in anc["folds"]] == [200, 280, 360]
    for f in out["folds"]:
        assert f["train"][1] <= f["test"][0]  # disjoint, chronological
        assert f["oos_eval_count"] == 1 and f["is_trials"] == 4


def test_oos_evaluated_once_per_fold_and_future_bars_cannot_change_a_fold():
    data = bars(600, seed=22)
    out, calls = wf(data, n_splits=3, train_bars=200, test_bars=100, warmup_bars=30)
    assert len(calls) == 3 * (4 + 1)  # 4 IS trials + exactly 1 OOS run per fold
    # Scramble everything after fold 0's test window: fold 0 must be identical.
    end0 = out["folds"][0]["test"][1]
    scrambled = [dict(b) for b in data]
    for b in scrambled[end0:]:
        for k in ("open", "high", "low", "close"):
            b[k] = round(b[k] * 1.37, 4)
    out2, _ = wf(scrambled, n_splits=3, train_bars=200, test_bars=100, warmup_bars=30)
    assert out2["folds"][0] == out["folds"][0]


def test_holdout_is_excluded_from_folds_and_evaluated_once():
    data = bars(700, seed=23)
    out, _ = wf(data, n_splits=3, train_bars=200, test_bars=100, holdout_pct=10, warmup_bars=30)
    hold_start = 700 - 70
    assert out["holdout"]["bars"] == [hold_start, 700] and out["holdout"]["eval_count"] == 1
    assert all(f["test"][1] <= hold_start for f in out["folds"])
    scrambled = [dict(b) for b in data]
    for b in scrambled[hold_start:]:
        b["close"] = b["open"]
    out2, _ = wf(scrambled, n_splits=3, train_bars=200, test_bars=100, holdout_pct=10, warmup_bars=30)
    assert out2["folds"] == out["folds"]


def test_unfit_windows_refused():
    with pytest.raises(BacktestRefusal):
        wf(bars(200), n_splits=4, train_bars=150, test_bars=50)


def test_monte_carlo_deterministic_and_honest():
    r = run_backtest(bars(800, seed=31), SmaSide(4), BacktestConfig(initial_capital=1e6))
    assert len(r["trades"]) >= 10
    a = research.monte_carlo(r["trades"], 1e6, iterations=300, seed=3)
    b = research.monte_carlo(r["trades"], 1e6, iterations=300, seed=3)
    assert a == b
    s = research.monte_carlo(r["trades"], 1e6, iterations=200, seed=3, method="shuffle")
    assert s["total_return"][5] == pytest.approx(s["total_return"][95], rel=1e-9)  # permutation keeps the product
    assert a["total_return"][5] <= a["total_return"][50] <= a["total_return"][95]
    with pytest.raises(BacktestRefusal):
        research.monte_carlo(r["trades"][:9], 1e6)
