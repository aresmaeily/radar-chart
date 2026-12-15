"""AI-3 research memory: append-only hash chain, versioned semantic lessons,
prediction registration before outcome, maturation, calibration."""

from __future__ import annotations

import sqlite3

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.fixtures import synthetic_bars
from services.ai_brain.governor import GovernanceRefusal, Governor, KillSwitch
from services.ai_brain.memory import ResearchMemory
from services.chart_api.governance import Gates

CLOSED = Gates(False, False, False, False, False, False)
DAY = 86400


class Clock:
    def __init__(self, t=1_700_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


@pytest.fixture
def mem(tmp_path):
    clock = Clock()
    m = ResearchMemory(tmp_path / "m.sqlite", clock=clock, governor=Governor(CLOSED, KillSwitch()))
    m._clock_obj = clock
    return m


# --------------------------------------------------------------------------- episodic


def test_episodes_chain_and_verify(mem):
    a = mem.append("finding", {"x": 1}, run_id="run-1")
    b = mem.append("failed_hypothesis", {"why": "no edge"}, run_id="run-1")
    assert b["seq"] == a["seq"] + 1
    rep = mem.verify()
    assert rep["ok"] and rep["length"] == 2 and rep["head"] == b["chain_hash"]
    assert mem.get(a["episode_id"])["payload"] == {"x": 1}
    assert [e["kind"] for e in mem.search(run_id="run-1")] == ["failed_hypothesis", "finding"]
    assert mem.search(text="edge")[0]["episode_id"] == b["episode_id"]


def test_episodic_memory_refuses_update_and_delete(mem):
    e = mem.append("finding", {"x": 1})
    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        mem._db.execute("UPDATE episodes SET payload='{}' WHERE episode_id=?", (e["episode_id"],))
    with pytest.raises(sqlite3.DatabaseError, match="append-only"):
        mem._db.execute("DELETE FROM episodes")
    assert mem.verify()["ok"]


def test_out_of_band_tampering_is_detected(mem, tmp_path):
    mem.append("finding", {"x": 1})
    mem.append("finding", {"x": 2})
    mem.append("finding", {"x": 3})
    raw = sqlite3.connect(str(tmp_path / "m.sqlite"), isolation_level=None)
    raw.execute("DROP TRIGGER ep_no_update")
    raw.execute("UPDATE episodes SET payload='{\"x\":99}' WHERE seq=2")
    rep = mem.verify()
    assert not rep["ok"] and rep["first_bad_seq"] == 2 and "payload" in rep["reason"]
    raw.execute("UPDATE episodes SET payload='{\"x\":2}' WHERE seq=2")
    raw.execute("UPDATE episodes SET kind='finding', recorded_at=recorded_at+1 WHERE seq=3")
    rep = mem.verify()
    assert not rep["ok"] and rep["first_bad_seq"] == 3 and "chain" in rep["reason"]


def test_duplicate_detection_and_unknown_kind(mem):
    mem.append("finding", {"h": "ema cross"})
    assert mem.find_duplicate("finding", {"h": "ema cross"}) is not None
    assert mem.find_duplicate("finding", {"h": "other"}) is None
    with pytest.raises(GovernanceRefusal):
        mem.append("rewrite_history", {})


def test_memory_respects_kill_switch(tmp_path):
    ks = KillSwitch()
    m = ResearchMemory(tmp_path / "k.sqlite", governor=Governor(CLOSED, ks))
    ks.engage("ops")
    with pytest.raises(GovernanceRefusal) as e:
        m.append("finding", {})
    assert e.value.code == "KILL_SWITCH_ENGAGED"


# --------------------------------------------------------------------------- semantic


def test_semantic_lessons_are_versioned_cited_and_human_curated(mem):
    ep = mem.append("finding", {"lesson": "rsi<30 entries underperform in downtrends"})
    with pytest.raises(GovernanceRefusal):
        mem.propose_lesson("unsupported", scope="x", evidence_episode_ids=["ep-missing"])
    lesson = mem.propose_lesson("RSI<30 entries underperform in downtrends (synthetic)", scope="strategy:rsi",
                                evidence_episode_ids=[ep["episode_id"]])
    assert lesson["version"] == 1 and lesson["status"] == "proposed"
    with pytest.raises(GovernanceRefusal) as e:
        mem.curate_lesson(lesson["lesson_id"], actor="ai-brain", actor_kind="machine")
    assert e.value.code == "HUMAN_APPROVAL_REQUIRED"
    mem._clock_obj.t += 10
    cur = mem.curate_lesson(lesson["lesson_id"], actor="owner", actor_kind="human")
    assert cur["version"] == 2 and cur["status"] == "curated"
    assert mem.lesson(lesson["lesson_id"], 1)["status"] == "proposed"  # old version intact
    with pytest.raises(sqlite3.DatabaseError):
        mem._db.execute("UPDATE lessons SET status='curated' WHERE version=1")
    # point in time: before curation nothing curated was active
    assert mem.lessons_active_at(mem._clock_obj.t - 5) == []
    assert [x["version"] for x in mem.lessons_active_at(mem._clock_obj.t)] == [2]


# --------------------------------------------------------------------------- predictions


def _register(mem, horizon_days=5, direction="up", conf=0.6, cutoff_offset=0):
    now = mem._clock_obj.t
    return mem.register_prediction(subject="TEST", hypothesis="uptrend continues", expected_direction=direction,
                                   confidence=conf, evidence_ids=["ev:1D:bar:1"], evidence_cutoff=now + cutoff_offset,
                                   dataset_version="sha256:abc", horizon_end=now + horizon_days * DAY)


def test_registration_rules(mem):
    with pytest.raises(GovernanceRefusal) as e:
        _register(mem, cutoff_offset=+60)
    assert e.value.code == "EVIDENCE_AFTER_REGISTRATION"
    with pytest.raises(GovernanceRefusal) as e:
        _register(mem, horizon_days=0)
    assert e.value.code == "PREDICTION_INVALID"  # upstream contract: horizon must end after registration
    rec = _register(mem)
    assert rec["registered_at"] < rec["horizon_end"]
    assert mem.search(kind="prediction_registered")[0]["payload"]["prediction_id"] == rec["prediction_id"]
    with pytest.raises(sqlite3.DatabaseError):
        mem._db.execute("UPDATE predictions SET horizon_end=0")


def _bars_from(t0, n, closes=None):
    bars = synthetic_bars(n, start=int(t0), step=DAY)
    if closes:
        for b, c in zip(bars, closes):
            b.update(open=c, high=c, low=c, close=c)
    return bars


def test_immature_predictions_are_never_scored(mem):
    rec = _register(mem, horizon_days=5)
    t0 = mem._clock_obj.t
    bars = _bars_from(t0 - 10 * DAY, 30)
    early = t0 + 2 * DAY
    assert mem.mature_from_bars(rec["prediction_id"], bars, as_of=early)["state"] == "PENDING"
    assert mem.outcome(rec["prediction_id"]) is None
    with pytest.raises(GovernanceRefusal) as e:
        mem.evaluate(rec["prediction_id"], as_of=early)
    assert e.value.code == "PREDICTION_NOT_MATURED"
    cal = mem.calibration(as_of=early)
    assert cal["scored"] == 0 and cal["pending_not_scored"] == 1 and cal["brier"] is None


def test_outcome_uses_only_bars_known_at_as_of_and_is_written_once(mem):
    t0 = mem._clock_obj.t
    rec = _register(mem, horizon_days=3, direction="up", conf=0.7)
    closes = [100.0] * 11 + [101, 102, 104, 90, 50]  # index 10 == t0 (reference); horizon at index 13
    bars = _bars_from(t0 - 10 * DAY, len(closes), closes)
    as_of = t0 + 3 * DAY  # exactly the horizon: bar 13 known, later crash bars not
    res = mem.mature_from_bars(rec["prediction_id"], bars, as_of=as_of)
    assert res["state"] == "MATURED"
    o = res["outcome"]
    assert o["reference_close"] == 100.0 and o["outcome_close"] == 104 and o["actual_direction"] == "up"
    assert o["bars_after_as_of_ignored"] == 2
    again = mem.mature_from_bars(rec["prediction_id"], bars, as_of=as_of + 10 * DAY)
    assert again["outcome"] == o  # never rewritten with later data
    ev = mem.evaluate(rec["prediction_id"], as_of=as_of)
    assert ev["hit"] and ev["brier"] == pytest.approx(0.09) and ev["error_category"] == "correct"


def test_calibration_and_drift_over_matured_predictions(mem):
    t0 = mem._clock_obj.t
    ids = []
    for i in range(6):
        ids.append(_register(mem, horizon_days=2, direction="up" if i % 2 == 0 else "down", conf=0.6)["prediction_id"])
    closes = [100.0] * 11 + [101, 103, 103]
    bars = _bars_from(t0 - 10 * DAY, len(closes), closes)
    for pid in ids:
        mem.mature_from_bars(pid, bars, as_of=t0 + 3 * DAY)
    pending = _register(mem, horizon_days=30)["prediction_id"]
    cal = mem.calibration(as_of=t0 + 3 * DAY)
    assert cal["scored"] == 6 and cal["pending_not_scored"] == 1
    assert cal["hit_rate"] == pytest.approx(0.5)
    assert cal["drift"] is not None and cal["reliability"][0]["n"] == 6
    assert mem.outcome(pending) is None


def test_record_run_persists_orchestrator_result(mem):
    from services.ai_brain.contracts import AnalysisInput
    from services.ai_brain.orchestrator import Orchestrator
    from services.ai_brain.specialists import default_registry, deterministic_synthesis

    g = mem.governor
    inp = AnalysisInput(symbol="T", timeframe="1D", primary={"timeframe": "1D", "bars": synthetic_bars(80)})
    ctx = g.mint_run(purpose="t", actor="tester")
    res = Orchestrator(g, default_registry()).run(ctx, {"analysis_input": inp.model_dump(mode="json")},
                                                 synthesize=deterministic_synthesis).as_dict()
    ep = mem.record_run(res)
    stored = mem.get(ep["episode_id"])
    assert stored["run_id"] == ctx.run_id and stored["payload"]["provenance"]["run_id"] == ctx.run_id
    assert mem.verify()["ok"]


# --------------------------------------------------------------------------- API


def test_api_memory_and_predictions(tmp_path, monkeypatch):
    monkeypatch.setenv("RADAR_AI_MEMORY_DB", str(tmp_path / "api.sqlite"))
    from services.ai_brain.contracts import AnalysisInput
    from services.chart_api.app import create_app

    c = TestClient(create_app(include_routers=False))
    inp = AnalysisInput(symbol="T", timeframe="1D", primary={"timeframe": "1D", "bars": synthetic_bars(80)})
    r = c.post("/v1/ai/orchestrate", json={"analysis_input": inp.model_dump(mode="json")})
    ep = r.json()["episode"]
    assert ep["kind"] == "research_run"
    assert c.get("/v1/ai/memory/verify").json()["ok"] is True
    assert c.get("/v1/ai/memory/episodes", params={"kind": "research_run"}).json()["episodes"]
    lesson = c.post("/v1/ai/memory/lessons", json={"statement": "abc lesson", "scope": "s",
                                                  "evidence_episode_ids": [ep["episode_id"]]})
    assert lesson.status_code == 201
    lid = lesson.json()["lesson_id"]
    assert c.post(f"/v1/ai/memory/lessons/{lid}/curate", json={"actor": "bot", "actor_kind": "machine"}).json()["error"]["detail"]["ai_code"] == "HUMAN_APPROVAL_REQUIRED"
    assert c.post(f"/v1/ai/memory/lessons/{lid}/curate", json={"actor": "owner"}).json()["status"] == "curated"
    import time as _t

    now = _t.time()
    p = c.post("/v1/ai/predictions", json={"subject": "T", "hypothesis": "trend up", "expected_direction": "up",
                                           "confidence": 0.5, "evidence_ids": ["ev:x"], "evidence_cutoff": now - 10,
                                           "dataset_version": "d", "horizon_end": now + 86400})
    assert p.status_code == 201, p.text
    pid = p.json()["prediction_id"]
    m = c.post(f"/v1/ai/predictions/{pid}/mature", json={"bars": synthetic_bars(5, start=int(now) - 5 * 86400)})
    assert m.json()["state"] == "PENDING"
    assert c.get("/v1/ai/predictions/calibration").json()["pending_not_scored"] >= 1
    assert c.get(f"/v1/ai/predictions/{pid}").json()["outcome"] is None
