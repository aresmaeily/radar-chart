"""D19 walk-forward completion: WFE (annualised OOS / annualised IS, per fold + aggregate),
OOS-exactly-once counters, strict separation, leakage / look-ahead regressions,
reproducible digest, recorded cost assumptions, robustness (perturbation grid + MC).

Pure-Python template strategy (no Node) so the arithmetic is checked independently."""

from __future__ import annotations

import pytest

from services.chart_api.backtest_envelope import hash_of
from services.quant import research
from services.quant.costs import CostModel
from services.quant.engine import BacktestConfig, BacktestRefusal
from tests.quant.helpers import SmaSide, bars


class ParamSma(SmaSide):
    def __init__(self, params):
        super().__init__(params["period"])


@pytest.fixture(autouse=True)
def fake_template(monkeypatch):
    monkeypatch.setitem(research.TEMPLATES, "t_sma", {"params": {"period": {"type": "int", "min": 2, "max": 100, "default": 5}}, "rule": "test"})


CFG = BacktestConfig(initial_capital=1e6)
GRID = {"period": [3, 5, 8, 13]}


def run(data, cfg=CFG, make=ParamSma, sink=None, **kw):
    kw.setdefault("n_splits", 3)
    kw.setdefault("train_bars", 200)
    kw.setdefault("test_bars", 100)
    kw.setdefault("warmup_bars", 30)
    return research.walk_forward(data, "t_sma", GRID, make, cfg, oos_trades_sink=sink, **kw)


def test_wfe_is_annualised_oos_over_annualised_is_per_fold_and_aggregate():
    out = run(bars(700, seed=41))
    ppy = CFG.annualization
    for f in out["folds"]:
        is_ann = (1 + f["is_metrics"]["total_return"]) ** (ppy / (f["train"][1] - f["train"][0])) - 1
        oos_ann = (1 + f["oos_metrics"]["total_return"]) ** (ppy / (f["test"][1] - f["test"][0])) - 1
        assert f["is_annualized_return"] == pytest.approx(is_ann) and f["oos_annualized_return"] == pytest.approx(oos_ann)
        assert f["wfe"] == (pytest.approx(oos_ann / is_ann) if is_ann > 0 else None)
    s = out["summary"]
    is_mean = sum(f["is_annualized_return"] for f in out["folds"]) / 3
    oos_mean = sum(f["oos_annualized_return"] for f in out["folds"]) / 3
    assert s["wfe"] == (pytest.approx(oos_mean / is_mean) if is_mean > 0 else None)
    assert "annualised OOS return / annualised IS return" in s["wfe_definition"]


def test_wfe_is_none_not_a_number_when_in_sample_is_not_positive():
    assert research._ratio(0.1, 0.0) is None and research._ratio(0.1, -0.2) is None and research._ratio(None, 0.3) is None
    assert research.annualize(-1.0, 100, 252) is None and research.annualize(0.1, 0, 252) is None
    assert research.annualize(0.0, 50, 252) == 0.0


def test_oos_evaluated_exactly_once_per_fold_by_counter_and_by_independent_spy():
    data = bars(700, seed=42)
    prepared = []

    class Spy(ParamSma):
        def prepare(self, b):
            prepared.append((b[0]["time"], b[-1]["time"]))
            super().prepare(b)

    out = run(data, make=Spy)
    assert {k: v for k, v in out["evaluation_counts"].items() if k.endswith(":oos")} == {"fold0:oos": 1, "fold1:oos": 1, "fold2:oos": 1}
    assert all(v == 4 for k, v in out["evaluation_counts"].items() if k.endswith(":is"))
    for f in out["folds"]:
        c, d = f["test"]
        oos_window = (data[f["warmup_from"]]["time"], data[d - 1]["time"])
        assert prepared.count(oos_window) == 1, f"fold {f['fold']} OOS window prepared {prepared.count(oos_window)} times"
        assert f["oos_eval_count"] == 1


def test_strict_separation_assertions_reported_and_violations_refused(monkeypatch):
    out = run(bars(700, seed=43), holdout_pct=10)
    assert out["separation_checks"] and all(c["ok"] for c in out["separation_checks"])
    assert all(c["train_ends_before_test"] and c["test_before_holdout"] for c in out["separation_checks"])
    # a window generator that overlaps train and test must be refused, not silently evaluated
    monkeypatch.setattr(research, "anchored_windows", lambda n, k, tr, te: [((0, 250), (200, 300)), ((0, 350), (300, 400))])
    with pytest.raises(BacktestRefusal) as ei:
        run(bars(700, seed=43), mode="anchored")
    assert ei.value.code == "ENGINE_ERROR" and "separation" in str(ei.value)


def test_no_window_ever_sees_a_bar_beyond_its_end_structural_lookahead_regression():
    data = bars(700, seed=44)
    seen = []

    class Peek(ParamSma):
        def prepare(self, b):
            seen.append(b[-1]["time"])
            super().prepare(b)

    out = run(data, make=Peek)
    allowed_ends = {data[f["train"][1] - 1]["time"] for f in out["folds"]} | {data[f["test"][1] - 1]["time"] for f in out["folds"]}
    assert set(seen) <= allowed_ends


def test_leakage_perturbing_a_test_window_cannot_change_that_folds_selection():
    data = bars(700, seed=45)
    base = run(data)
    f1 = base["folds"][1]
    c, d = f1["test"]
    pert = [dict(b) for b in data]
    for b in pert[c:d]:
        for k in ("open", "high", "low", "close"):
            b[k] = round(b[k] * 0.55, 4)
    other = run(pert)
    g1 = other["folds"][1]
    assert g1["selected_params"] == f1["selected_params"] and g1["is_metrics"] == f1["is_metrics"]
    assert other["folds"][0] == base["folds"][0]  # an earlier fold cannot see a later test window
    assert g1["oos_metrics"] != f1["oos_metrics"]  # the perturbation is real


def test_reproducible_digest_on_rerun_and_timing_outside_the_digest():
    data = bars(700, seed=46)
    a, b = run(data), run(data)
    assert a["result_digest"] == b["result_digest"]
    strip = lambda x: {k: v for k, v in x.items() if k != "timing"}  # noqa: E731
    assert strip(a) == strip(b)
    assert hash_of({k: v for k, v in a.items() if k not in ("result_digest", "timing")}) == a["result_digest"]
    t = a["timing"]
    assert len(t["per_fold"]) == 3 and all(x["is_selection_ms"] >= 0 and x["oos_eval_ms"] >= 0 and x["oos_runs"] == 1 for x in t["per_fold"])


def test_cost_slippage_liquidity_assumptions_recorded_with_provisional_tse_fees():
    cfg = BacktestConfig(initial_capital=1e6, costs=CostModel.from_request({"preset": "tse", "slippage_pct": 0.1, "spread_pct": 0.2}), volume_cap_pct=0.5)
    out = run(bars(700, seed=47), cfg=cfg)
    a = out["assumptions"]
    assert a["fee_status"] == "PROVISIONAL" and a["fee_source"]["status"] == "PROVISIONAL" and a["fee_source"]["urls"]
    assert a["costs"]["buy_commission_pct"] == 0.3712 and a["costs"]["sell_commission_pct"] == 0.88
    assert a["slippage"]["slippage_pct"] == 0.1 and a["slippage"]["spread_pct"] == 0.2
    assert a["liquidity"]["volume_cap_pct"] == 0.5 and a["liquidity"]["price_limits"] == "enforce"
    assert "T+2" in a["settlement"]
    ex = [f["oos_execution"] for f in out["folds"]]
    assert all(e["fees_and_costs"] >= e["commission"] >= 0 for e in ex)
    assert sum(e["trades"] for e in ex) == out["oos_trade_count"]
    assert any(e["commission"] > 0 for e in ex if e["trades"])


def test_robustness_perturbation_grid_and_seeded_monte_carlo():
    data = bars(900, seed=48)
    sink = []
    wf = run(data, sink=sink, n_splits=4, train_bars=200, test_bars=150)
    rep = research.robustness_report(data, "t_sma", wf, ParamSma, CFG, oos_trades=sink, pcts=(-20.0, -10.0, 10.0, 20.0), mc_iterations=300, seed=5, warmup_bars=30)
    base = rep["base_params"]
    assert base in [f["selected_params"] for f in wf["folds"]]
    # the base point re-run over the same OOS windows: equals the fold OOS returns wherever that set was selected
    assert isinstance(rep["base_oos_chained_return"], float)
    assert rep["points_evaluated"] == len([g for g in rep["grid"] if "oos_chained_return" in g]) and rep["points_evaluated"] >= 2
    assert {g["pct"] for g in rep["grid"]} <= {-20.0, -10.0, 10.0, 20.0}
    assert 0.0 <= rep["sign_stability"] <= 1.0 and rep["worst_delta"] <= rep["best_delta"]
    if len(sink) >= 10:
        mc = rep["monte_carlo_oos_trades"]
        assert mc["seed"] == 5 and mc["trades"] == len(sink)
        again = research.robustness_report(data, "t_sma", wf, ParamSma, CFG, oos_trades=sink, mc_iterations=300, seed=5, warmup_bars=30)
        assert again == rep
    else:
        assert rep["monte_carlo_oos_trades"]["refused"] is True
    few = research.robustness_report(data, "t_sma", wf, ParamSma, CFG, oos_trades=sink[:3], mc_iterations=300, seed=5, warmup_bars=30)
    assert few["monte_carlo_oos_trades"]["refused"] is True and few["monte_carlo_oos_trades"]["code"] == "INSUFFICIENT_DATA"
