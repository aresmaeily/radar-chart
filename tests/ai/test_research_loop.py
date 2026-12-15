"""Research loop: hypothesis → RSL → BacktestHook (fake) → Skeptic → memory + prediction."""

from __future__ import annotations

import random
import sys
import types

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.backtest_hooks import normalize_result, resolve_backtest_hook
from services.ai_brain.governor import KILL_SWITCH, GovernanceRefusal, Governor, KillSwitch
from services.ai_brain.memory import ResearchMemory
from services.ai_brain.research_loop import ResearchBudget, ResearchLoop, next_hypotheses
from services.ai_brain.skeptic import critique
from services.ai_brain.strategy_designer import BacktestHookResult, DesignerService, NotConnectedBacktestHook
from services.chart_api.governance import Gates

IDEA = "کراس EMA 20 و 50 با RSI زیر 30"
GOOD = {"trades": 84, "sharpe": 1.1, "net_return_pct": 18.0, "max_drawdown_pct": 12.0,
        "in_sample": {"sharpe": 1.2, "net_return_pct": 14.0, "trades": 60},
        "out_of_sample": {"sharpe": 0.9, "net_return_pct": 4.0, "trades": 24},
        "variants_tested": 1, "look_ahead_check": "passed", "cost_model": "fixed-bps(15)+slippage(5)"}


class FakeHook:
    def __init__(self, metrics=None, status="completed", trust="SYNTHETIC_OR_PAPER", per_call=None):
        self.metrics, self.status, self.trust, self.per_call = metrics or GOOD, status, trust, per_call
        self.requests = []

    def submit(self, req):
        self.requests.append(req)
        m = self.per_call(len(self.requests)) if self.per_call else self.metrics
        return BacktestHookResult(self.status, envelope_id=f"env-{req.source_digest[:8]}", dataset_hash="ds-synth-42",
                                  trust=self.trust, metrics=dict(m))


class RaisingHook:
    def submit(self, req):
        raise RuntimeError("engine exploded")


@pytest.fixture()
def env(tmp_path, monkeypatch):
    for g in ("AI2_ENABLED", "LLM_PROVIDER_ENABLED", "SCHEDULER_ENABLED", "LIVE_MARKET_DATA_ENABLED",
              "BROKER_ORDERS_ENABLED", "EXTERNAL_NOTIFICATIONS_ENABLED"):
        monkeypatch.delenv(g, raising=False)
    gov = Governor(Gates.from_env(), KillSwitch())
    mem = ResearchMemory(tmp_path / "m.sqlite", governor=gov)

    def make(hook):
        d = DesignerService(gov, mem, hook=hook)
        return ResearchLoop(gov, mem, d, hook_info={"hook": "fake"}), d

    return gov, mem, make


def test_good_result_survives_is_reproduced_and_registers_a_prediction(env):
    gov, mem, make = env
    hook = FakeHook()
    loop, _ = make(hook)
    out = loop.run(IDEA, answers={"timeframe": "1D"})
    assert out["status"] == "completed" and out["run_id"].startswith("run-")
    it = out["iterations"][0]
    assert it["challenge"]["verdict"] == "survives_challenge", it["challenge"]
    assert it["reproduction"]["reproduced"] is True
    assert all(r.data_mode == "synthetic" and r.run_id == out["run_id"] for r in hook.requests)
    p = out["prediction"]
    assert p["run_id"] == out["run_id"] and p["registered_at"] <= p["horizon_end"] and p["confidence"] == 0.55
    assert mem.outcome(p["prediction_id"]) is None, "registered before any outcome"
    kinds = {e["kind"] for e in mem.search(run_id=out["run_id"])}
    assert {"challenge_report", "research_loop", "prediction_registered"} <= kinds
    assert mem.verify()["ok"]
    assert out["approval_state"] == "awaiting_human_review" and out["advisory_only"] is True


def test_too_few_trades_rejects_records_failure_proposes_lesson_and_tries_a_relaxed_variant(env):
    gov, mem, make = env
    few = dict(GOOD, trades=5)
    loop, _ = make(FakeHook(per_call=lambda n: few if n == 1 else GOOD))
    out = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=3, max_backtests=5))
    first, second = out["iterations"][0], out["iterations"][1]
    assert first["challenge"]["verdict"] == "rejected" and "TOO_FEW_TRADES" in first["challenge"]["blocking"]
    assert first["failed_hypothesis_episode"]
    assert "relax entry" in second["rationale"]
    rsi1 = next(c for c in first["hypothesis"]["entry"] if c["type"] == "rsi")
    rsi2 = next(c for c in second["hypothesis"]["entry"] if c["type"] == "rsi")
    assert rsi2["level"] == rsi1["level"] + 5
    assert out["lesson_proposal"]["status"] == "proposed", "learning is proposed, never auto-curated"
    assert out["best_candidate_id"] == second["candidate_id"]


@pytest.mark.parametrize("metrics,code", [
    (dict(GOOD, out_of_sample={"sharpe": -0.3, "net_return_pct": -5.0}), "OOS_DEGRADATION"),
    ({k: v for k, v in GOOD.items() if k not in ("out_of_sample",)} | {"variants_tested": 40}, "OVERFITTING_MULTIPLE_TESTING"),
    (dict(GOOD, look_ahead_check="failed"), "LOOK_AHEAD_DETECTED"),
])
def test_skeptic_blocks(metrics, code):
    res = critique({"status": "completed", "metrics": metrics, "trust": "SYNTHETIC_OR_PAPER"}, rsl="ENTRY close > 1\n",
                   variants_in_loop=1)
    assert res["verdict"] == "rejected" and code in res["blocking"], res


def test_skeptic_flags_unverifiable_metrics_and_future_references():
    res = critique({"status": "completed", "metrics": {"trades": 100}}, rsl="ENTRY close > ref(close, -1)\n", variants_in_loop=1)
    codes = {f["code"] for f in res["findings"]}
    assert "LOOK_AHEAD_IN_RULES" in res["blocking"]
    assert {"OOS_UNVERIFIED", "LOOK_AHEAD_UNVERIFIED", "COSTS_UNVERIFIED"} <= codes
    warn = critique({"status": "completed", "metrics": dict(GOOD, variants_tested=6)}, rsl="", variants_in_loop=1)
    assert warn["verdict"] == "inconclusive" and any(f["code"] == "OVERFITTING_RISK" for f in warn["findings"])
    assert all(f["evidence_keys"] for f in warn["findings"])


def test_not_connected_hook_gives_no_evidence_and_no_prediction(env):
    gov, mem, make = env
    loop, _ = make(NotConnectedBacktestHook())
    out = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1))
    assert out["iterations"][0]["challenge"]["blocking"] == ["NO_DETERMINISTIC_EVIDENCE"]
    assert "prediction" not in out


def test_non_reproducible_result_is_downgraded(env):
    gov, mem, make = env
    rng = random.Random(1)
    loop, _ = make(FakeHook(per_call=lambda n: dict(GOOD, sharpe=1 + rng.random())))
    out = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1))
    it = out["iterations"][0]
    assert it["reproduction"]["reproduced"] is False and it["challenge"]["verdict"] == "inconclusive"


def test_hook_failure_is_isolated_and_trust_cannot_be_upgraded(env):
    gov, mem, make = env
    loop, _ = make(RaisingHook())
    out = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1))
    assert out["iterations"][0]["backtest"]["status"] == "failed"
    loop2, _ = make(FakeHook(trust="HISTORICAL"))
    out2 = loop2.run("کراس EMA 10 و 30 روزانه", budget=ResearchBudget(max_iterations=1))
    bt = out2["iterations"][0]["backtest"]
    assert bt["trust"] == "SYNTHETIC_OR_PAPER" and "downgraded" in bt["trust_note"]


def test_budgets_real_data_refusal_and_kill_switch(env):
    gov, mem, make = env
    few = dict(GOOD, trades=3)
    loop, _ = make(FakeHook(metrics=few))
    out = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=5, max_backtests=1))
    assert out["status"] == "budget_exhausted" and out["stop_code"] == "CALL_BUDGET_EXHAUSTED"
    with pytest.raises(GovernanceRefusal) as e:
        loop.run(IDEA, budget=ResearchBudget(max_iterations=99))
    assert e.value.code == "RESEARCH_BUDGET_ABOVE_CEILING"
    with pytest.raises(GovernanceRefusal) as e:
        loop.run(IDEA, data_mode="real")
    assert e.value.code == "AI2_DISABLED_G2_NOT_PASSED"
    gov.kill_switch.engage("qa", "test")
    with pytest.raises(GovernanceRefusal) as e:
        loop.run(IDEA)
    assert e.value.code == "KILL_SWITCH_ENGAGED"


def test_duplicate_research_is_skipped_unless_forced(env):
    gov, mem, make = env
    loop, _ = make(FakeHook())
    loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1))
    again = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1))
    assert again["iterations"][0]["skipped"] == "DUPLICATE_RESEARCH"
    forced = loop.run(IDEA, answers={"timeframe": "1D"}, budget=ResearchBudget(max_iterations=1), force=True)
    assert "challenge" in forced["iterations"][0]


def test_next_hypotheses_only_from_findings():
    h = {"entry": [{"type": "ma_cross", "ma": "ema", "fast": 20, "slow": 50, "direction": "above"},
                   {"type": "rsi", "period": 14, "op": "<", "level": 30}], "exit": [], "risk": {}, "timeframe": "1D"}
    assert next_hypotheses(h, {"findings": []}) == []
    simp = next_hypotheses(h, {"findings": [{"code": "OOS_DEGRADATION"}]})
    assert simp[0]["hypothesis"]["entry"] == h["entry"][:1]


def test_hook_auto_detection(monkeypatch):
    monkeypatch.delenv("RADAR_AI_BACKTEST_HOOK", raising=False)
    hook, info = resolve_backtest_hook()
    if info["hook"] == "not_connected":
        mod = types.ModuleType("services.quant.backtest_hook")
        mod.get_backtest_hook = lambda: FakeHook()
        pkg = sys.modules.get("services.quant") or types.ModuleType("services.quant")
        monkeypatch.setitem(sys.modules, "services.quant", pkg)
        monkeypatch.setitem(sys.modules, "services.quant.backtest_hook", mod)
        hook, info = resolve_backtest_hook()
        assert isinstance(hook, FakeHook) and info == {"hook": "services.quant.backtest_hook:get_backtest_hook",
                                                       "reason": "auto-detected"}
    else:  # Agent 4's real hook is importable in this tree
        assert callable(getattr(hook, "submit", None))
    monkeypatch.setenv("RADAR_AI_BACKTEST_HOOK", "none")
    assert resolve_backtest_hook()[1]["hook"] == "not_connected"


def test_normalize_accepts_mappings_and_rejects_unknown_status():
    r = normalize_result({"status": "completed", "metrics": {"trades": 1}, "trust": "LIVE"})
    assert r.status == "completed" and r.trust == "SYNTHETIC_OR_PAPER"
    assert normalize_result({"status": "weird"}).status == "failed"


def test_api_research_run_and_refusals(tmp_path, monkeypatch):
    monkeypatch.setenv("RADAR_AI_MEMORY_DB", str(tmp_path / "api.sqlite"))
    monkeypatch.setenv("RADAR_AI_BACKTEST_HOOK", "none")
    for g in ("AI2_ENABLED", "LLM_PROVIDER_ENABLED"):
        monkeypatch.delenv(g, raising=False)
    from services.ai_brain import api
    from services.chart_api.app import create_app

    api._DESIGNER.clear()
    c = TestClient(create_app(include_routers=False))
    assert c.get("/v1/ai/research/hook").json()["hook"]["hook"] == "not_connected"
    r = c.post("/v1/ai/research/run", json={"text": IDEA, "answers": {"timeframe": "1D"}, "budget": {"max_iterations": 1}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["iterations"][0]["challenge"]["verdict"] == "rejected"
    got = c.get(f"/v1/ai/research/runs/{body['run_id']}").json()
    assert {e["kind"] for e in got["episodes"]} >= {"challenge_report", "research_loop"}
    real = c.post("/v1/ai/research/run", json={"text": IDEA, "data_mode": "real"})
    assert real.status_code == 503 and real.json()["error"]["detail"]["ai_code"] == "AI2_DISABLED_G2_NOT_PASSED"
    big = c.post("/v1/ai/research/run", json={"text": IDEA, "budget": {"max_backtests": 99}})
    assert big.status_code == 422 and big.json()["error"]["code"] == "PARAM_OUT_OF_BOUNDS"
    assert c.get("/v1/ai/research/runs/run-nope").status_code == 404
    try:
        KILL_SWITCH.engage("qa", "t")
        ks = c.post("/v1/ai/research/run", json={"text": IDEA})
        assert ks.status_code == 503 and ks.json()["error"]["detail"]["ai_code"] == "KILL_SWITCH_ENGAGED"
    finally:
        KILL_SWITCH.release("owner", "human")
    api._DESIGNER.clear()


def test_skeptic_reads_the_flat_metric_shape_of_the_quant_hook():
    """services.quant (Agent 4) emits is_*/oos_* fractions and costs_preset; the skeptic maps them."""
    flat = {"is_sharpe": 1.4, "is_total_return": 0.22, "is_max_drawdown": 0.18, "is_trades": 40,
            "oos_sharpe": -0.2, "oos_total_return": -0.03, "oos_max_drawdown": 0.09, "oos_trades": 12,
            "costs_preset": "tse (PROVISIONAL)"}
    res = critique({"status": "completed", "metrics": flat, "trust": "SYNTHETIC_OR_PAPER"}, rsl="", variants_in_loop=1)
    codes = {f["code"] for f in res["findings"]}
    assert "OOS_DEGRADATION" in res["blocking"]
    assert "COSTS_UNVERIFIED" not in codes and "TRADES_UNVERIFIABLE" not in codes
    deg = next(f for f in res["findings"] if f["code"] == "OOS_DEGRADATION")
    assert deg["values"]["is_return"] == pytest.approx(22.0) and deg["values"]["oos_sharpe"] == -0.2
