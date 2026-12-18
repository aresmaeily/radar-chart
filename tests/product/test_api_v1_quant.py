"""/v1/backtest, /v1/walkforward, /v1/strategies over the real engine."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app

SRC = {"instrument": "IR_TSE:FOLD", "timeframe": "1D", "from": "2022-01-01", "to": "2026-06-30", "start_price": 10000}
RSL = "INPUT f = 10\nINPUT s = 30\nRISK stop_loss_pct = 6\nENTRY crossover(sma(close, f), sma(close, s))\nEXIT crossunder(sma(close, f), sma(close, s))\n"


KEY = "quant-author-key-0123456789"
HDR = {"X-API-Key": KEY}


@pytest.fixture()
def client(monkeypatch) -> TestClient:
    for name in ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CHART_API_PRINCIPALS", '[{"id": "qa", "roles": ["author"], "key": "%s"}, {"id": "rev", "roles": ["reviewer"], "key": "reviewer-only-key-012345"}]' % KEY)
    monkeypatch.setenv("CHART_RATE_LIMIT_PER_MINUTE", "100000")
    monkeypatch.setenv("CHART_RATE_LIMIT_BURST", "100000")
    return TestClient(create_app(include_routers=False), headers=HDR)


def test_mutating_quant_routes_need_an_author_key(client):
    body = {"source": SRC, "strategy": {"template": "buy_and_hold"}}
    assert client.post("/v1/backtest", json=body, headers={"X-API-Key": ""}).json()["error"]["code"] == "AUTH_INVALID"
    r = client.post("/v1/backtest", json=body, headers={"X-API-Key": "reviewer-only-key-012345"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    assert client.post("/v1/walkforward", json={"source": SRC, "template": "ma_cross"}, headers={"X-API-Key": "wrong-key-wrong-key"}).status_code == 401


def test_backtest_template_tse_costs_and_get_by_id(client):
    body = {"source": SRC, "strategy": {"template": "ma_cross", "params": {"fast": 10, "slow": 40}}, "config": {"costs": {"preset": "tse"}}, "monte_carlo": {"iterations": 200}}
    r = client.post("/v1/backtest", json=body)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["trust"] == "SYNTHETIC_OR_PAPER" and res["costs"]["buy_commission_pct"] == 0.3712 and res["costs"]["sell_commission_pct"] == 0.88
    for k in ("cagr", "sharpe", "sortino", "max_drawdown", "win_rate", "profit_factor", "exposure", "trades"):
        assert k in res["metrics"]
    assert len(res["equity"]) == res["bars"] and res["trades"]
    assert res["monte_carlo"].get("refused") or res["monte_carlo"]["iterations"] == 200
    again = client.post("/v1/backtest", json=body).json()
    assert again["result_digest"] == res["result_digest"] and again["run_id"] == res["run_id"]
    got = client.get(f"/v1/backtest/{res['run_id']}")
    assert got.status_code == 200 and got.json()["result_digest"] == res["result_digest"]
    assert client.get("/v1/backtest/bt-nope").json()["error"]["code"] == "NOT_FOUND"


def test_backtest_rsl_program_and_typed_refusals(client):
    ok = client.post("/v1/backtest", json={"source": SRC, "strategy": {"rsl": RSL}})
    assert ok.status_code == 200, ok.text
    assert ok.json()["strategy"]["kind"] == "rsl" and ok.json()["strategy"]["risk"] == {"stop_loss_pct": 6.0}
    bad = client.post("/v1/backtest", json={"source": SRC, "strategy": {"rsl": "ENTRY os.system(close)\n"}})
    assert bad.status_code == 422 and bad.json()["error"]["detail"]["quant_code"] == "RSL_INVALID"
    unk = client.post("/v1/backtest", json={"source": SRC, "strategy": {"template": "martingale"}})
    assert unk.status_code == 404 and unk.json()["error"]["code"] == "NOT_FOUND"
    oob = client.post("/v1/backtest", json={"source": SRC, "strategy": {"template": "ma_cross", "params": {"fast": 50, "slow": 10}}})
    assert oob.status_code == 422 and oob.json()["error"]["code"] == "PARAM_OUT_OF_BOUNDS"
    cfg = client.post("/v1/backtest", json={"source": SRC, "strategy": {"template": "buy_and_hold"}, "config": {"position_pct": 0}})
    assert cfg.status_code == 422 and cfg.json()["error"]["code"] == "INVALID_INPUT"


def test_walkforward_endpoint(client):
    r = client.post("/v1/walkforward", json={"source": SRC, "template": "ma_cross", "grid": {"fast": [5, 10], "slow": [30, 60]}, "n_splits": 3,
                                             "train_bars": 300, "test_bars": 100, "holdout_pct": 10, "config": {"costs": {"preset": "tse"}}})
    assert r.status_code == 200, r.text
    wf = r.json()
    assert len(wf["folds"]) == 3 and all(f["oos_eval_count"] == 1 for f in wf["folds"]) and wf["holdout"]["eval_count"] == 1
    assert wf["trust"] == "SYNTHETIC_OR_PAPER" and "multiple_testing_note" in wf["summary"]
    assert client.get(f"/v1/walkforward/{wf['run_id']}").status_code == 200
    unfit = client.post("/v1/walkforward", json={"source": SRC, "template": "ma_cross", "n_splits": 20, "train_bars": 5000, "test_bars": 500})
    assert unfit.status_code == 422 and unfit.json()["error"]["code"] == "RANGE_TOO_LARGE"


def test_strategy_catalog(client):
    cat = client.get("/v1/strategies").json()
    assert {"ma_cross", "rsi_reversion", "donchian_breakout", "supertrend_follow", "buy_and_hold"} <= set(cat["templates"])
    assert cat["tse_fee_source"]["status"] == "PROVISIONAL"


def test_quant_routes_unconfigured_auth_matches_ai_routes_401(monkeypatch):
    """Wave 3: with no principals configured, quant mutating routes answer like /v1/ai/*:
    401 AUTH_INVALID with detail.ai_code AUTH_NOT_CONFIGURED (was 503 AUTH_NOT_CONFIGURED)."""
    for name in ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE"):
        monkeypatch.delenv(name, raising=False)
    c = TestClient(create_app(include_routers=False))
    for method, path, body in (("post", "/v1/backtest", {"source": SRC, "strategy": {"template": "buy_and_hold"}}),
                               ("post", "/v1/walkforward", {"source": SRC, "template": "ma_cross"}),
                               ("post", "/v1/alerts", {"instrument": "X", "kind": "price", "params": {"level": 1}})):
        r = getattr(c, method)(path, json=body, headers={"X-API-Key": "some-key-0123456789"})
        assert r.status_code == 401, (path, r.text)
        err = r.json()["error"]
        assert err["code"] == "AUTH_INVALID" and err["detail"]["ai_code"] == "AUTH_NOT_CONFIGURED", (path, err)
    ai = c.post("/v1/ai/orchestrate", json={}, headers={"X-API-Key": "some-key-0123456789"})
    assert ai.status_code == 401 and ai.json()["error"]["detail"]["ai_code"] == "AUTH_NOT_CONFIGURED"


def test_quant_role_refusal_names_the_required_role(client):
    r = client.post("/v1/backtest", json={"source": SRC, "strategy": {"template": "buy_and_hold"}}, headers={"X-API-Key": "reviewer-only-key-012345"})
    assert r.status_code == 403
    assert r.json()["error"]["detail"] == {"ai_code": "ROLE_REQUIRED", "required_role": "author"}


def test_d19_walkforward_wfe_robustness_assumptions_and_reproducible_digest(client):
    body = {"source": SRC, "template": "ma_cross", "grid": {"fast": [5, 10], "slow": [30, 60]}, "n_splits": 3, "train_bars": 300, "test_bars": 100,
            "config": {"costs": {"preset": "tse", "slippage_pct": 0.05}}, "seed": 11, "robustness": {"pcts": [-20, 20], "mc_iterations": 200}}
    r = client.post("/v1/walkforward", json=body)
    assert r.status_code == 200, r.text
    wf = r.json()
    for f in wf["folds"]:
        assert "wfe" in f and "is_annualized_return" in f and "oos_annualized_return" in f and f["oos_eval_count"] == 1
        assert f["wfe"] is None or f["is_annualized_return"] > 0
    s = wf["summary"]
    assert "wfe" in s and "wfe_pooled" in s and "annualised" in s["wfe_definition"]
    assert wf["assumptions"]["fee_status"] == "PROVISIONAL" and wf["assumptions"]["slippage"]["slippage_pct"] == 0.05
    assert all(c["ok"] for c in wf["separation_checks"]) and {k: v for k, v in wf["evaluation_counts"].items() if k.endswith(":oos")} == {f"fold{i}:oos": 1 for i in range(3)}
    rob = wf["robustness"]
    assert rob["seed"] == 11 and rob["perturbation_pcts"] == [-20.0, 20.0] and rob["grid"]
    assert rob["monte_carlo_oos_trades"].get("refused") or rob["monte_carlo_oos_trades"]["iterations"] == 200
    assert wf["seed"] == 11 and len(wf["timing"]["per_fold"]) == 3
    again = client.post("/v1/walkforward", json=body).json()
    assert again["result_digest"] == wf["result_digest"] and again["run_id"] == wf["run_id"]
    strip = lambda x: {k: v for k, v in x.items() if k != "timing"}  # noqa: E731
    assert strip(again) == strip(wf)
    other_seed = client.post("/v1/walkforward", json={**body, "seed": 12}).json()
    assert other_seed["folds"] == wf["folds"]  # the walk-forward has no randomness; only the seeded MC can differ
    off = client.post("/v1/walkforward", json={**body, "robustness": None}).json()
    assert "robustness" not in off and off["folds"] == wf["folds"]
    bad = client.post("/v1/walkforward", json={**body, "robustness": {"pcts": [0]}})
    assert bad.status_code == 422
