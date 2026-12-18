"""D16 Strategy Designer (deterministic): grammar, clarification, RSL emission validated by
the upstream RSL-1 compiler, sandbox, candidate states, backtest hook, human approval."""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.governor import GovernanceRefusal, Governor, KillSwitch
from services.ai_brain.memory import ResearchMemory
from services.ai_brain.strategy_designer import (
    BacktestHookResult,
    DesignerService,
    emit_rsl,
    parse_request,
    validate_rsl,
)
from services.chart_api.governance import Gates

CLOSED = Gates(False, False, False, False, False, False)


@pytest.fixture
def svc(tmp_path):
    g = Governor(CLOSED, KillSwitch())
    return DesignerService(g, ResearchMemory(tmp_path / "d.sqlite", governor=g))


def test_directive_example_persian_ema_cross_with_rsi(svc):
    r = svc.design("کراس EMA 20 و 50 با RSI زیر 30")
    assert r["state"] == "candidate"
    assert r["validation"]["ok"] and r["validation"]["dsl_version"]
    src = r["rsl"]
    assert "crossover(ema(close, ema_fast), ema(close, ema_slow))" in src
    assert "rsi(close, rsi_len) < rsi_level" in src
    assert "INPUT ema_fast = 20" in src and "INPUT ema_slow = 50" in src and "INPUT rsi_level = 30" in src
    assert "EXIT crossunder" in src  # stated as an assumption, not hidden
    assert any("opposite crossover" in a for a in r["assumptions"])
    assert any(q["id"] == "timeframe" and q["blocking"] is False for q in r["clarifications"])
    assert r["hypothesis"]["statement_fa"].startswith("خرید وقتی")
    assert r["sandbox"]["data"] == "SYNTHETIC_OR_PAPER"


@pytest.mark.parametrize("text,needle", [
    ("EMA 20/50 crossover, stop loss 2%, take profit 4% daily", "RISK stop_loss_pct = 2, take_profit_pct = 4"),
    ("golden cross and close above sma 200", "close > sma(close, sma_len)"),
    ("RSI(7) below 25 exit RSI above 70 روزانه", "rsi(close, rsi_len) < rsi_level"),
    ("شکست سقف ۲۰ روزه با حد ضرر ۳٪", "close > ref(highest(high, breakout_len), 1)"),
    ("میانگین متحرک نمایی ۱۰ و ۳۰ کراس رو به بالا، حد سود ۵ درصد", "crossover(ema(close, ema_fast), ema(close, ema_slow))"),
])
def test_template_grammar_variants_compile(svc, text, needle):
    r = svc.design(text)
    assert r["state"] == "candidate", r["clarifications"]
    assert needle in r["rsl"]
    assert validate_rsl(r["rsl"])["ok"]


@pytest.mark.parametrize("text,qid", [
    ("MACD cross", "unsupported_indicator"),
    ("کراس میانگین متحرک", "entry_ma_type"),
    ("EMA cross", "entry_fast_period"),
    ("RSI زیر", "entry_rsi_level"),
    ("short when rsi above 80", "side"),
    ("rsi below 30", "exit_rule"),
    ("RSI below 30 and RSI above 70", "entry_conflict"),
    ("buy something good", "no_strategy"),
])
def test_ambiguity_produces_blocking_clarifications_not_guesses(svc, text, qid):
    r = svc.design(text)
    assert r["state"] == "needs_clarification"
    assert r["rsl"] is None and r["hypothesis"] is None
    assert qid in [q["id"] for q in r["clarifications"] if q["blocking"]]
    assert all(q["question_fa"] for q in r["clarifications"])


def test_answers_resolve_clarifications(svc):
    r = svc.design("کراس میانگین متحرک", answers={"entry_ma_type": "sma", "entry_fast_period": "10",
                                                 "entry_slow_period": "40", "timeframe": "1D"})
    assert r["state"] == "candidate"
    assert "sma(close, sma_fast)" in r["rsl"] and r["hypothesis"]["timeframe"] == "1D"


def test_invalid_rsl_is_reported_by_upstream_validator():
    bad = validate_rsl("ENTRY rsi(close, 0) < 30\n")
    assert not bad["ok"] and bad["code"].startswith("SEM_")
    bad2 = validate_rsl("ENTRY __import__('os').system('x')\n")
    assert not bad2["ok"]
    h = {"entry": [{"type": "rsi", "period": 1, "op": "<", "level": 30.0}], "exit": [], "risk": {}, "timeframe": None}
    assert not validate_rsl(emit_rsl(h))["ok"]  # rsi period 1 is below the validator minimum


def test_candidate_lifecycle_requires_backtest_and_named_human(svc):
    r = svc.design("EMA 20/50 crossover daily")
    cid = r["candidate_id"]
    c = svc.request_backtest(cid)  # default hook: not connected
    assert c["backtest"]["status"] == "not_connected" and c["state"] == "candidate"
    svc.submit_for_review(cid)
    with pytest.raises(GovernanceRefusal) as e:
        svc.decide(cid, decision="approve", actor="owner", actor_kind="human", rationale="looks fine")
    assert e.value.code == "BACKTEST_EVIDENCE_REQUIRED"
    with pytest.raises(GovernanceRefusal) as e:
        svc.decide(cid, decision="reject", actor="ai-brain", actor_kind="machine", rationale="x")
    assert e.value.code == "HUMAN_APPROVAL_REQUIRED"
    done = svc.decide(cid, decision="reject", actor="owner", actor_kind="human", rationale="no evidence yet")
    assert done["state"] == "rejected"
    with pytest.raises(GovernanceRefusal):
        svc.submit_for_review(cid)  # terminal


class FakeAgent4Hook:
    def __init__(self):
        self.requests = []

    def submit(self, request):
        self.requests.append(request)
        return BacktestHookResult("completed", envelope_id="env-123", dataset_hash="sha256:x",
                                  metrics={"trades": 4}, message="synthetic backtest")


def test_backtest_hook_interface_and_approval_path(tmp_path):
    g = Governor(CLOSED, KillSwitch())
    hook = FakeAgent4Hook()
    svc = DesignerService(g, ResearchMemory(tmp_path / "h.sqlite", governor=g), hook=hook)
    cid = svc.design("EMA 20/50 crossover daily")["candidate_id"]
    c = svc.request_backtest(cid)
    req = hook.requests[0]
    assert req.rsl_source == c["rsl"] and req.source_digest == c["validation"]["source_digest"]
    assert c["state"] == "backtest_attached"
    svc.submit_for_review(cid)
    c = svc.decide(cid, decision="approve", actor="owner", actor_kind="human", rationale="envelope reviewed")
    assert c["state"] == "approved_for_lifecycle_entry"
    assert [h["to"] for h in c["history"]] == ["candidate", "backtest_requested", "backtest_attached",
                                               "awaiting_human_review", "approved_for_lifecycle_entry"]
    eps = svc.memory.search(kind="candidate_decision")
    assert len(eps) == 5 and svc.memory.verify()["ok"]


def test_duplicate_candidates_are_flagged(svc):
    a = svc.design("EMA 20/50 crossover daily")
    b = svc.design("کراس EMA 20 و 50 روزانه")
    assert b["duplicate_of"] == a["candidate_id"]


def test_no_eval_exec_or_dynamic_code_anywhere_in_the_brain():
    root = Path(__file__).resolve().parents[2] / "services" / "ai_brain"
    banned = {"eval", "exec", "compile", "__import__"}
    for p in root.rglob("*.py"):
        tree = ast.parse(p.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                assert node.func.id not in banned, f"{p.name}:{node.lineno} calls {node.func.id}"
        src = p.read_text(encoding="utf-8")
        for mod in ("subprocess", "socket", "urllib", "requests", "httpx", "openai", "anthropic"):
            assert f"import {mod}" not in src and f"from {mod}" not in src, f"{p.name} imports {mod}"


def test_parse_is_deterministic():
    assert parse_request("کراس EMA 20 و 50 با RSI زیر 30") == parse_request("کراس EMA 20 و 50 با RSI زیر 30")


def test_api_designer_flow(tmp_path, monkeypatch):
    monkeypatch.setenv("RADAR_AI_MEMORY_DB", str(tmp_path / "api.sqlite"))
    # This flow asserts the documented not-connected path; since services.quant now ships a real
    # hook (auto-detected), force the seam's documented override so the path stays exercised.
    monkeypatch.setenv("RADAR_AI_BACKTEST_HOOK", "none")
    from services.ai_brain import api as ai_api
    from services.chart_api.app import create_app

    monkeypatch.setattr(ai_api, "_DESIGNER", {})
    c = TestClient(create_app(include_routers=False))
    r = c.post("/v1/ai/strategy/design", json={"text": "کراس EMA 20 و 50 با RSI زیر 30"})
    assert r.status_code == 200 and r.json()["state"] == "candidate"
    cid = r.json()["candidate_id"]
    assert c.get(f"/v1/ai/strategy/candidates/{cid}").json()["state"] == "candidate"
    assert c.post(f"/v1/ai/strategy/candidates/{cid}/backtest").json()["backtest"]["status"] == "not_connected"
    assert c.post(f"/v1/ai/strategy/candidates/{cid}/review").json()["state"] == "awaiting_human_review"
    d = c.post(f"/v1/ai/strategy/candidates/{cid}/decision", json={"decision": "approve", "actor": "bot",
                                                                  "actor_kind": "machine", "rationale": "x"})
    assert d.status_code == 409 and d.json()["error"]["code"] == "LIFECYCLE_REFUSED"
    v = c.post("/v1/ai/strategy/validate", json={"source": "ENTRY close > sma(close, 20)\n"})
    assert v.json()["ok"] is True
    nf = c.get("/v1/ai/strategy/candidates/cand-nope")
    assert nf.status_code == 404 and nf.json()["error"]["code"] == "NOT_FOUND"
    q = c.post("/v1/ai/strategy/design", json={"text": "MACD cross"})
    assert q.json()["state"] == "needs_clarification"
