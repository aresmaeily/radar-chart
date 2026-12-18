"""D15 governed multi-timeframe alerts: closed-bucket alignment (no look-ahead), dedup,
provenance/trust, lifecycle + append-only audit, crash/restart recovery without double-fire.

The MTF maths is chart-core ``evaluateMtfCondition`` through the real engine bridge
(node worker), the same code the browser panel runs."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from services.quant.alerts import AlertEngine, AlertError
from services.quant.service import engine_indicators
from services.quant.signal_api import engine_mtf

H = 3_600_000
T0 = 1_767_571_200_000  # 2026-01-05 00:00 UTC


def gates(**kw):
    return lambda: SimpleNamespace(external_notifications=False, live_market_data=False, **kw)


def hourly(closes):
    return [{"time": T0 + i * H, "open": c, "high": c + 1, "low": c - 1, "close": c, "volume": 100} for i, c in enumerate(closes)]


def jump_series(n=72):
    # day 0 flat 100; day 1 jumps to 200 at hour 30 (mid-day); day 2 flat 200
    return hourly([200 if i >= 30 else 100 for i in range(n)])


MTF_SPEC = {
    "instrument": "IR_TSE:FOLD", "timeframe": "60m", "kind": "mtf",
    "params": {"logic": "all", "legs": [
        {"timeframe": "1D", "left": "close", "op": ">", "right": 150},
        {"timeframe": "60m", "left": "close", "op": ">", "right": 150},
    ]},
}


def make(tmp_path, **kw):
    clock = iter(f"2026-12-17T00:{m:02d}:{s:02d}.000+00:00" for m in range(60) for s in range(60))
    return AlertEngine(gates(), persist_path=tmp_path / "alerts.json", clock=lambda: next(clock), **kw)


def ev(eng, rid, bars, **kw):
    return eng.evaluate(rid, bars, engine_indicators, mtf_provider=engine_mtf, data_source="caller_bars (unverified)", actor="tester", **kw)


def armed_rule(eng, spec=MTF_SPEC, at=5):
    return eng.create({**spec, "armed_at": T0 + at * H}, actor="tester")["id"]


# --------------------------------------------------------------------------- no look-ahead

def test_mtf_and_fires_once_at_the_close_of_the_higher_bucket_not_at_the_intraday_jump(tmp_path):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    (e,) = ev(eng, rid, jump_series())
    # hourly leg is true from bar 30, but the daily bucket containing the jump only closes at bar 47 (23:00 of day 1)
    assert e["bar_index"] == 47 and e["event"] == "mtf_condition_met"
    daily = e["evidence"]["legs"][0]
    assert daily["timeframe"] == "1D" and daily["higherEnd"] <= daily["availableAt"] and daily["higherBaseRange"][1] <= 47
    assert daily["higherStart"] == T0 + 24 * H and daily["higherEnd"] == T0 + 48 * H


def test_streaming_bar_by_bar_never_fires_inside_an_unclosed_higher_bucket(tmp_path):
    """Explicit enforcement: at every prefix ending inside day 1 the daily leg must still read day 0."""
    bars = jump_series()
    eng = make(tmp_path)
    rid = armed_rule(eng)
    fired_at = []
    for k in range(7, len(bars) + 1):
        for e in ev(eng, rid, bars[:k]):
            fired_at.append((k - 1, e["bar_index"]))
    assert fired_at == [(47, 47)]  # first possible moment = the bar that closes the daily bucket


def test_future_bar_perturbation_cannot_change_past_alert_decisions(tmp_path):
    bars = jump_series()
    (tmp_path / "a").mkdir()
    base_eng = make(tmp_path / "a")
    rid = armed_rule(base_eng)
    base_events = [(e["bar_index"], e["event"]) for e in ev(base_eng, rid, bars)]
    for k in (20, 35, 47, 48, 60):
        d = tmp_path / f"k{k}"
        d.mkdir()
        eng = make(d)
        r2 = armed_rule(eng)
        pert = bars[:k] + [{**b, "close": b["close"] * 0.1, "open": b["open"] * 0.1, "high": b["high"] * 0.1 + 1, "low": b["low"] * 0.1 - 1} for b in bars[k:]]
        got = [(e["bar_index"], e["event"]) for e in ev(eng, r2, pert)]
        assert [x for x in got if x[0] < k] == [x for x in base_events if x[0] < k]


def test_a_provider_that_leaks_an_unclosed_bucket_is_refused_and_audited(tmp_path):
    def leaky(bars, cond, cal):
        res = engine_mtf(bars, cond, cal)
        for r in res["rows"]:
            for leg in r["legs"]:
                if leg.get("higherIndex") is not None:
                    leg["availableAt"] = leg["higherEnd"] - 1  # bucket "used" one ms before it closes
        return res

    eng = make(tmp_path)
    rid = armed_rule(eng)
    before = json.loads((tmp_path / "alerts.json").read_text())
    with pytest.raises(AlertError) as ei:
        eng.evaluate(rid, jump_series(), engine_indicators, mtf_provider=leaky, actor="tester")
    assert ei.value.code == "LOOKAHEAD"
    assert eng.inbox == [] and eng.rules[rid]["fired_count"] == 0
    assert eng.audit[-1]["action"] == "refused" and eng.audit[-1]["detail"]["code"] == "LOOKAHEAD"
    after = json.loads((tmp_path / "alerts.json").read_text())
    assert after["rules"] == before["rules"] and after["inbox"] == []


# --------------------------------------------------------------------------- dedup + provenance

def test_idempotent_evaluate_and_dedup_key_includes_condition_and_bar(tmp_path):
    eng = make(tmp_path)
    spec = {**MTF_SPEC, "trigger": "every"}
    rid = armed_rule(eng, spec)
    bars = jump_series()
    first = ev(eng, rid, bars)
    assert [e["bar_index"] for e in first] == [47]
    assert ev(eng, rid, bars) == [] and ev(eng, rid, bars) == []
    assert len(eng.inbox) == 1
    assert sum(1 for a in eng.audit if a["action"] == "triggered") == 1
    e = first[0]
    assert e["idempotency_key"] != eng.rules[rid]["condition_hash"]
    # rewinding the watermark (e.g. a replay) must not re-emit the same condition+bar
    eng.rules[rid]["last_evaluated_time"] = T0 + 5 * H
    assert ev(eng, rid, bars) == []
    assert eng.audit[-1]["action"] == "deduplicated"


def test_every_event_carries_provenance_and_paper_trust(tmp_path):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    (e,) = ev(eng, rid, jump_series())
    p = e["provenance"]
    assert e["trust"] == "SYNTHETIC_OR_PAPER" and e["verified"] is False
    assert p["verified"] is False and p["trust"] == "SYNTHETIC_OR_PAPER" and p["data_source"] == "caller_bars (unverified)"
    assert len(p["dataset_hash"]) == 64 and p["bars_evaluated"] == 72 and p["condition_hash"] == eng.rules[rid]["condition_hash"]
    assert p["mtf"]["availability"] == "at-base-close" and p["mtf"]["legs"][0]["timeframe"] == "1D"
    assert e["delivery"] == [{"channel": "in_app", "state": "delivered"}]


# --------------------------------------------------------------------------- lifecycle + audit

def test_lifecycle_created_armed_triggered_acknowledged_with_audit(tmp_path):
    eng = make(tmp_path)
    rid = eng.create(MTF_SPEC, actor="alice")["id"]
    assert eng.rules[rid]["lifecycle"] == "created"
    ev(eng, rid, jump_series()[:10])  # arming pass
    assert eng.rules[rid]["lifecycle"] == "armed"
    # once armed at bar 9, the day-1 close at bar 47 is a fresh crossing
    assert [e["bar_index"] for e in ev(eng, rid, jump_series())] == [47]
    assert eng.rules[rid]["lifecycle"] == "triggered" and eng.rules[rid]["status"] == "fired"
    eng.acknowledge(rid, actor="bob")
    assert eng.rules[rid]["lifecycle"] == "acknowledged"
    assert eng.inbox[0]["acknowledged_by"] == "bob"
    actions = [(a["actor"], a["action"]) for a in eng.audit if a["alert_id"] == rid]
    assert actions == [("alice", "created"), ("tester", "armed"), ("tester", "triggered"), ("bob", "acknowledged")]
    assert all(a["at"] for a in eng.audit) and eng.verify_audit()["ok"]


def test_illegal_transitions_are_refused_and_recorded(tmp_path):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    with pytest.raises(AlertError) as ei:
        eng.acknowledge(rid, actor="mallory")  # armed, never triggered
    assert ei.value.code == "LIFECYCLE_REFUSED"
    assert eng.audit[-1]["action"] == "refused" and eng.audit[-1]["actor"] == "mallory" and eng.audit[-1]["detail"]["from"] == "armed"
    eng.disable(rid, actor="alice")
    assert eng.rules[rid]["lifecycle"] == "disabled" and eng.rules[rid]["status"] == "disabled"
    assert ev(eng, rid, jump_series()) == []  # disabled never evaluates
    assert eng.audit[-1]["detail"]["operation"] == "evaluate" and eng.audit[-1]["detail"]["code"] == "LIFECYCLE_REFUSED"
    with pytest.raises(AlertError):
        eng.disable(rid, actor="alice")
    with pytest.raises(AlertError):
        eng.create({**MTF_SPEC, "params": {"logic": "xor", "legs": []}}, actor="eve")
    assert eng.audit[-1]["action"] == "refused" and eng.audit[-1]["actor"] == "eve"


def test_expiry_moves_to_expired(tmp_path):
    eng = make(tmp_path)
    rid = eng.create({**MTF_SPEC, "armed_at": T0 + 5 * H, "expires_at": T0 + 40 * H}, actor="a")["id"]
    assert ev(eng, rid, jump_series()) == []
    assert eng.rules[rid]["lifecycle"] == "expired"


def test_audit_is_append_only_and_tampering_is_detected_on_restart(tmp_path):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    ev(eng, rid, jump_series())
    n = len(eng.audit)
    eng.acknowledge(rid, actor="bob")
    assert len(eng.audit) == n + 1 and eng.audit[:n] == make(tmp_path).audit[:n]
    doc = json.loads((tmp_path / "alerts.json").read_text())
    doc["audit"][1]["actor"] = "someone-else"
    (tmp_path / "alerts.json").write_text(json.dumps(doc))
    with pytest.raises(AlertError) as ei:
        make(tmp_path)
    assert "audit chain broken" in str(ei.value)


# --------------------------------------------------------------------------- failure + recovery

class Crash(RuntimeError):
    pass


def crash_at(stage):
    def hook(s, info):
        if s == stage:
            raise Crash(stage)
    return hook


@pytest.mark.parametrize("stage", ["event", "before_commit", "mid_save"])
def test_crash_mid_evaluate_then_restart_fires_exactly_once(tmp_path, stage):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    persisted = (tmp_path / "alerts.json").read_text()
    eng.fault = crash_at(stage)
    with pytest.raises(Crash):
        ev(eng, rid, jump_series())
    # nothing half-applied, in memory or on disk
    assert eng.inbox == [] and eng.rules[rid]["fired_count"] == 0 and eng.rules[rid]["lifecycle"] == "armed"
    assert (tmp_path / "alerts.json").read_text() == persisted
    restarted = make(tmp_path)  # process restart from persisted state
    assert [e["bar_index"] for e in ev(restarted, rid, jump_series())] == [47]
    assert ev(restarted, rid, jump_series()) == []
    again = make(tmp_path)  # a second restart after the successful commit: still no double-fire
    assert ev(again, rid, jump_series()) == [] and len(again.inbox) == 1
    assert sum(1 for a in again.audit if a["action"] == "triggered") == 1 and again.verify_audit()["ok"]


def test_every_rule_restart_resumes_from_watermark_without_refiring(tmp_path):
    eng = make(tmp_path)
    spec = {**MTF_SPEC, "trigger": "every", "params": {"logic": "all", "legs": [{"timeframe": "60m", "left": "close", "op": "cross_up", "right": 150}]}}
    rid = armed_rule(eng, spec)
    closes = [100 if (i // 6) % 2 == 0 else 200 for i in range(72)]
    bars = hourly(closes)
    first = [e["bar_index"] for e in ev(eng, rid, bars[:40])]
    restarted = make(tmp_path)
    rest = [e["bar_index"] for e in ev(restarted, rid, bars)]
    assert first and rest and not set(first) & set(rest)
    assert sorted(first + rest) == [i for i in range(6, 72) if closes[i] == 200 and closes[i - 1] == 100]


def test_corrupt_state_recovers_from_backup_and_refuses_when_both_corrupt(tmp_path):
    eng = make(tmp_path)
    rid = armed_rule(eng)
    (orig,) = ev(eng, rid, jump_series())  # second save -> .bak holds the pre-evaluate state
    (tmp_path / "alerts.json").write_text("{not json")
    rec = make(tmp_path)
    assert rid in rec.rules and rec.recovered_from and rec.audit[-1]["action"] == "state_recovered"
    # the backup predates the trigger: re-evaluating re-derives the SAME event (same idempotency key), once
    (again,) = ev(rec, rid, jump_series())
    assert again["idempotency_key"] == orig["idempotency_key"] and len(rec.inbox) == 1
    assert ev(rec, rid, jump_series()) == []
    (tmp_path / "alerts.json").write_text("{bad")
    (tmp_path / "alerts.bak").write_text("{bad")
    with pytest.raises(AlertError) as ei:
        make(tmp_path)
    assert ei.value.code == "ENGINE_ERROR"
