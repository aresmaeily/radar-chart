"""AI-MA: Governor + Orchestrator — budgets, cancellation, kill switch, gate refusals,
failure isolation, bounded parallelism, no self-spawning, provenance immutability."""

from __future__ import annotations

import threading
import time
from dataclasses import FrozenInstanceError

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.fixtures import synthetic_bars
from services.ai_brain.governor import Budget, GovernanceRefusal, Governor, KillSwitch
from services.ai_brain.llm import GatedLLMClient, LLMRequest
from services.ai_brain.orchestrator import (
    CapabilityRegistry,
    DelegationRefused,
    Orchestrator,
    SpecialistSpec,
    plan_waves,
)
from services.ai_brain.specialists import default_registry, deterministic_synthesis
from services.chart_api.governance import Gates

CLOSED = Gates(False, False, False, False, False, False)


def gov(**kw) -> Governor:
    return Governor(kw.pop("gates", CLOSED), kw.pop("kill", KillSwitch()), **kw)


def seed_input(n=160, seed=3) -> dict:
    return AnalysisInput(symbol="TEST", timeframe="1D",
                         primary={"timeframe": "1D", "bars": synthetic_bars(n, seed=seed)}).model_dump(mode="json")


class Fake:
    def __init__(self, sid, consumes=("seed",), produces=None, fn=None, timeout=5.0, tools=()):
        self.spec = SpecialistSpec(sid, sid, "test", "0", tuple(consumes), produces or f"{sid}_out", tuple(tools), timeout)
        self.fn = fn or (lambda call: {"ok": sid})

    def run(self, call):
        return self.fn(call)


def run(registry, g=None, budget=None, seeds=None, wanted=None):
    g = g or gov()
    ctx = g.mint_run(purpose="test", actor="tester", budget=budget or Budget(), dataset={"x": 1})
    return ctx, Orchestrator(g, registry).run(ctx, seeds or {"seed": {"v": 1}}, wanted=wanted,
                                             synthesize=deterministic_synthesis)


# --------------------------------------------------------------------------- full default run


def test_default_six_specialists_run_end_to_end_with_provenance():
    g = gov()
    ctx = g.mint_run(purpose="t", actor="tester", dataset=seed_input())
    res = Orchestrator(g, default_registry()).run(ctx, {"analysis_input": seed_input()}, synthesize=deterministic_synthesis)
    assert res.status == "completed", [s.__dict__ for s in res.steps]
    kinds = {"chart_analysis", "ta_report", "quant_validation", "regime", "risk_context", "challenge"}
    assert kinds <= set(res.artifacts)
    assert all(a.run_id == ctx.run_id for a in res.artifacts.values())
    assert res.artifacts["challenge"].parents  # artifact-first lineage
    p = res.provenance
    for key in ("run_id", "dataset_version", "code_version", "prompt_version", "model_version", "policy_version"):
        assert p[key]
    assert p["model_version"].startswith("none:") and p["gates"]["llm_provider"] is False
    assert res.approval_state == "awaiting_human_review" and res.advisory_only
    assert res.synthesis["authority"] == "DETERMINISTIC_ONLY"
    assert res.synthesis["challenge_verdict"] in ("contested", "unchallenged")
    assert "SYNTHETIC_DATA" in res.synthesis["challenges"]
    assert res.trace[0]["kind"] == "run_minted" and res.trace[-1]["kind"] == "run_finished"
    assert all(e["run_id"] == ctx.run_id for e in res.trace)


def test_waves_respect_dependencies_and_max_two_levels():
    waves = plan_waves(default_registry(), {"analysis_input"})
    assert waves == [["chart_structure", "quant_validation", "technical_analysis"],
                     ["market_regime", "risk_context"], ["challenge_skeptic"]]


def test_contested_skeptic_can_only_lower_confidence():
    g = gov()
    ctx = g.mint_run(purpose="t", actor="tester")
    res = Orchestrator(g, default_registry()).run(ctx, {"analysis_input": seed_input(20)}, synthesize=deterministic_synthesis)
    assert res.synthesis["challenge_verdict"] == "contested"  # 20 bars → INADEQUATE_SAMPLE
    assert res.synthesis["confidence"] <= 0.35


# --------------------------------------------------------------------------- run identity


def test_provenance_and_budget_are_immutable():
    ctx = gov().mint_run(purpose="t", actor="a")
    with pytest.raises(FrozenInstanceError):
        ctx.provenance.run_id = "run-forged"  # type: ignore[misc]
    with pytest.raises(GovernanceRefusal):
        ctx.provenance = ctx.provenance  # type: ignore[misc]
    with pytest.raises(GovernanceRefusal):
        ctx.budget = Budget(max_specialist_calls=32)  # type: ignore[misc]
    with pytest.raises(FrozenInstanceError):
        ctx.budget.max_specialist_calls = 99  # type: ignore[misc]


def test_run_ids_are_unique():
    g = gov()
    assert len({g.mint_run(purpose="t", actor="a").run_id for _ in range(20)}) == 20


# --------------------------------------------------------------------------- budgets


def test_budget_above_policy_ceiling_is_refused():
    with pytest.raises(GovernanceRefusal) as e:
        gov().mint_run(purpose="t", actor="a", budget=Budget(max_parallel=50))
    assert e.value.code == "BUDGET_ABOVE_CEILING"
    with pytest.raises(GovernanceRefusal):
        gov().mint_run(purpose="t", actor="a", budget=Budget(max_depth=3))


def test_call_budget_exhaustion_stops_the_run_and_keeps_partial_artifacts():
    reg = CapabilityRegistry([Fake("a"), Fake("b"), Fake("c")])
    ctx, res = run(reg, budget=Budget(max_specialist_calls=2))
    assert res.status == "budget_exhausted"
    statuses = {s.step: s.status for s in res.steps}
    assert statuses["a"] == statuses["b"] == "succeeded" and statuses["c"] == "budget_exhausted"
    assert ctx.calls_used == 2 and "a_out" in res.artifacts


def test_time_budget_exhaustion():
    t = [0.0]
    g = gov(clock=lambda: t[0])

    def slow(call):
        t[0] += 100.0
        return {}

    reg = CapabilityRegistry([Fake("a", fn=slow), Fake("b", consumes=("a_out",))])
    ctx = g.mint_run(purpose="t", actor="a", budget=Budget(max_wall_seconds=30))
    res = Orchestrator(g, reg).run(ctx, {"seed": {}})
    assert res.status == "budget_exhausted"
    assert any(s.code == "TIME_BUDGET_EXHAUSTED" for s in res.steps)


def test_iteration_budget():
    ctx = gov().mint_run(purpose="t", actor="a", budget=Budget(max_iterations=2))
    ctx.charge_iteration()
    ctx.charge_iteration()
    with pytest.raises(GovernanceRefusal) as e:
        ctx.charge_iteration()
    assert e.value.code == "ITERATION_BUDGET_EXHAUSTED"


def test_step_timeout_is_isolated_and_late_result_discarded():
    ev = threading.Event()

    def hang(call):
        ev.wait(2)
        return {"late": True}

    reg = CapabilityRegistry([Fake("slow", fn=hang, timeout=0.2), Fake("fast"), Fake("dep", consumes=("slow_out",))])
    _, res = run(reg)
    ev.set()
    st = {s.step: s for s in res.steps}
    assert st["slow"].status == "timeout" and st["fast"].status == "succeeded"
    assert st["dep"].status == "skipped" and "dependency failed" in st["dep"].message
    assert "slow_out" not in res.artifacts and res.status == "completed_with_failures"


def test_failure_isolation():
    def boom(call):
        raise RuntimeError("specialist bug")

    reg = CapabilityRegistry([Fake("bad", fn=boom), Fake("good"), Fake("after_bad", consumes=("bad_out",)),
                              Fake("after_good", consumes=("good_out",))])
    _, res = run(reg)
    st = {s.step: s.status for s in res.steps}
    assert st == {"bad": "failed", "good": "succeeded", "after_bad": "skipped", "after_good": "succeeded"}


def test_bounded_parallelism():
    lock, live, peak = threading.Lock(), [0], [0]

    def work(call):
        with lock:
            live[0] += 1
            peak[0] = max(peak[0], live[0])
        time.sleep(0.05)
        with lock:
            live[0] -= 1
        return {}

    reg = CapabilityRegistry([Fake(f"s{i}", fn=work) for i in range(8)])
    _, res = run(reg, budget=Budget(max_parallel=2, max_specialist_calls=8))
    assert res.status == "completed" and peak[0] <= 2


# --------------------------------------------------------------------------- cancellation / kill switch


def test_cancellation_mid_run():
    holder = {}

    def cancel_now(call):
        holder["ctx"].cancel("user pressed stop")
        return {}

    reg = CapabilityRegistry([Fake("a", fn=cancel_now), Fake("b", consumes=("a_out",)), Fake("c", consumes=("b_out",))])
    g = gov()
    ctx = g.mint_run(purpose="t", actor="a")
    holder["ctx"] = ctx
    res = Orchestrator(g, reg).run(ctx, {"seed": {}})
    assert res.status == "cancelled"
    assert {s.step: s.status for s in res.steps}["b"] == "cancelled"
    assert any(e["kind"] == "cancel_requested" for e in res.trace)


def test_kill_switch_blocks_new_runs_and_stops_running_ones():
    ks = KillSwitch()
    g = gov(kill=ks)

    def engage(call):
        ks.engage("operator", "incident")
        return {}

    reg = CapabilityRegistry([Fake("a", fn=engage), Fake("b", consumes=("a_out",))])
    ctx = g.mint_run(purpose="t", actor="a")
    res = Orchestrator(g, reg).run(ctx, {"seed": {}})
    assert res.status == "killed"
    with pytest.raises(GovernanceRefusal) as e:
        g.mint_run(purpose="t", actor="a")
    assert e.value.code == "KILL_SWITCH_ENGAGED"
    with pytest.raises(GovernanceRefusal):
        ks.release("ai-brain", "machine")
    ks.release("owner", "human")
    assert not ks.engaged


# --------------------------------------------------------------------------- gate & policy refusals


@pytest.mark.parametrize("action,code", [
    ("llm_call", "LLM_PROVIDER_DISABLED"),
    ("ai2_real_data_run", "AI2_DISABLED_G2_NOT_PASSED"),
    ("scheduler_start", "SCHEDULER_DISABLED"),
    ("external_notification", "EXTERNAL_NOTIFICATIONS_DISABLED"),
    ("external_fetch", "EXTERNAL_FETCH_DISABLED"),
    ("place_order", "BROKER_ORDERS_FORBIDDEN"),
    ("promote_strategy", "AUTOMATIC_PROMOTION_FORBIDDEN"),
    ("spawn_agent", "SELF_SPAWNING_FORBIDDEN"),
    ("modify_budget", "BUDGET_SELF_MODIFICATION_FORBIDDEN"),
    ("open_gate", "GATE_CHANGE_IS_OWNER_ONLY"),
    ("execute_generated_code", "EVAL_EXEC_FORBIDDEN"),
    ("something_new", "UNKNOWN_ACTION_DENIED"),
])
def test_governor_refusals(action, code):
    g = gov()
    d = g.authorize(action)
    assert not d.allowed and d.code == code
    assert g.audit[-1] == d


def test_open_gate_still_refuses_without_provisioned_runtime():
    g = gov(gates=Gates(ai2_enabled=False, scheduler_enabled=False, live_market_data=False, broker_orders=False,
                        external_notifications=False, llm_provider=True))
    d = g.authorize("llm_call")
    assert not d.allowed and d.code == "LLM_PROVIDER_NOT_PROVISIONED"


def test_forbidden_actions_stay_forbidden_even_with_gates_open():
    g = gov(gates=Gates(True, True, True, True, True, True))
    assert not g.authorize("place_order").allowed
    assert not g.authorize("promote_strategy").allowed


def test_human_only_actions_need_a_named_human():
    g = gov()
    assert not g.authorize("approve_candidate").allowed
    assert not g.authorize("approve_candidate", actor="bot", actor_kind="machine").allowed
    assert g.authorize("approve_candidate", actor="owner", actor_kind="human").allowed


def test_llm_client_is_wired_but_refused():
    with pytest.raises(GovernanceRefusal) as e:
        GatedLLMClient(gov()).generate(LLMRequest("narrate", "p0", ("ev:1",), "hi"))
    assert e.value.code == "LLM_PROVIDER_DISABLED"


def test_no_self_spawning_no_delegation_no_unlisted_tools():
    reg = default_registry()
    with pytest.raises(GovernanceRefusal) as e:
        reg.register(Fake("rogue"))
    assert e.value.code == "SELF_SPAWNING_FORBIDDEN"

    def try_delegate(call):
        call.delegate("another-agent")

    def try_tool(call):
        call.tools.call("analyze", {})

    reg2 = CapabilityRegistry([Fake("d", fn=try_delegate), Fake("t", fn=try_tool)], {"analyze": lambda p: {}})
    _, res = run(reg2)
    st = {s.step: s for s in res.steps}
    assert st["d"].status == "refused" and st["d"].code == "MAX_DEPTH_2"
    assert st["t"].status == "refused" and st["t"].code == "TOOL_NOT_ALLOWED"
    assert issubclass(DelegationRefused, GovernanceRefusal)


def test_registry_caps():
    with pytest.raises(GovernanceRefusal):
        CapabilityRegistry([Fake(f"s{i}") for i in range(13)])
    with pytest.raises(GovernanceRefusal):
        CapabilityRegistry([Fake("x"), Fake("x")])


# --------------------------------------------------------------------------- API


def _client():
    from services.chart_api.app import create_app

    return TestClient(create_app(include_routers=False))


def test_api_capabilities_gates_orchestrate_narrate_killswitch():
    c = _client()
    caps = c.get("/v1/ai/capabilities").json()
    assert len(caps["specialists"]) == 6 and caps["max_depth"] == 2
    assert all(v is False for v in c.get("/v1/ai/gates").json()["gates"].values())
    body = {"analysis_input": seed_input(), "actor": "ui"}
    r = c.post("/v1/ai/orchestrate", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "completed" and r.json()["approval_state"] == "awaiting_human_review"
    r = c.post("/v1/ai/orchestrate", json=body | {"budget": {"max_parallel": 99}})
    assert r.status_code == 422 and r.json()["error"]["code"] == "PARAM_OUT_OF_BOUNDS"
    assert r.json()["error"]["detail"]["ai_code"] == "BUDGET_ABOVE_CEILING"
    n = c.post("/v1/ai/narrate", json={"text": "x", "evidence_ids": ["ev:1"]})
    assert n.status_code == 503 and n.json()["error"]["code"] == "ENGINE_UNAVAILABLE"
    assert n.json()["error"]["detail"]["ai_code"] == "LLM_PROVIDER_DISABLED"
    try:
        assert c.post("/v1/ai/kill-switch", json={"engaged": True, "actor": "qa"}).json()["engaged"] is True
        ks = c.post("/v1/ai/orchestrate", json=body)
        assert ks.status_code == 503 and ks.json()["error"]["detail"]["ai_code"] == "KILL_SWITCH_ENGAGED"
        bad = c.post("/v1/ai/kill-switch", json={"engaged": False, "actor": "bot", "actor_kind": "machine"})
        assert bad.status_code == 409 and bad.json()["error"]["detail"]["ai_code"] == "HUMAN_ONLY"
    finally:
        assert c.post("/v1/ai/kill-switch", json={"engaged": False, "actor": "owner"}).json()["engaged"] is False
