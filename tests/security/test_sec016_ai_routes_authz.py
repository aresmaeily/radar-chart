"""SEC-016 (High, new in wave 2 follow-up): the mutating ``/v1/ai/*`` routes had
no authentication at all.

Repro (base 0162231): with no key configured, an anonymous caller could

* ``POST /v1/ai/kill-switch {"engaged": false, "actor": "owner"}`` — release the
  AI kill switch by *naming* a human;
* ``POST /v1/ai/strategy/candidates/{cid}/decision {"decision": "approve",
  "actor": "anyone"}`` — approve a strategy candidate for lifecycle entry,
  self-asserting the approver (and the author could approve their own);
* ``POST /v1/ai/memory/lessons/{id}/curate {"actor": "owner"}`` — curate a
  semantic lesson into research memory;
* write episodes / predictions / candidates into the hash-chained research
  memory (orchestrate, research/run, strategy/design, predictions, mature).

The fix binds every one of those routes to an authenticated principal with a
role (``services/chart_api/ai_authz.py``) and keeps only pure, read-only
computation open (rate limited by the AI bucket).
"""

from __future__ import annotations

import json
import time

import pytest

from tests.security.conftest import KEYS, PRINCIPALS, h

AI_KEYS = dict(KEYS)
AI_KEYS.update({
    "carol": "carol-author-key-0123456789",
    "bot": "bot-machine-all-roles-key-01234",
    "owner": "owner-operator-reviewer-key-0123",
})
AI_PRINCIPALS = PRINCIPALS + [
    {"id": "carol", "roles": ["author"], "key": AI_KEYS["carol"]},
    {"id": "bot", "roles": ["reviewer", "approver", "operator"], "kind": "machine", "key": AI_KEYS["bot"]},
    {"id": "owner", "roles": ["operator", "reviewer"], "key": AI_KEYS["owner"]},
]


def k(name: str) -> dict[str, str]:
    return {"X-API-Key": AI_KEYS[name]}


# Routes that stay open by decision: pure deterministic computation over the
# request body, no persistence, no authority. Everything else that is not a GET
# must refuse an anonymous caller.
PUBLIC_POST = {"/v1/ai/analyze", "/v1/ai/explain", "/v1/ai/why", "/v1/ai/strategy/validate"}

ROLE_OF = {
    "/v1/ai/orchestrate": "author",
    "/v1/ai/narrate": "author",
    "/v1/ai/kill-switch": "operator",
    "/v1/ai/research/run": "author",
    "/v1/ai/strategy/design": "author",
    "/v1/ai/strategy/candidates/{cid}/backtest": "author",
    "/v1/ai/strategy/candidates/{cid}/review": "reviewer",
    "/v1/ai/strategy/candidates/{cid}/decision": "approver",
    "/v1/ai/memory/lessons": "author",
    "/v1/ai/memory/lessons/{lesson_id}/curate": "reviewer",
    "/v1/ai/predictions": "author",
    "/v1/ai/predictions/{pid}/mature": "author",
}

IDEA = "کراس EMA 20 و 50 با RSI زیر 30"


@pytest.fixture(autouse=True)
def ai_state(monkeypatch, tmp_path):
    monkeypatch.setenv("RADAR_AI_MEMORY_DB", str(tmp_path / "ai.sqlite"))
    monkeypatch.setenv("RADAR_AI_BACKTEST_HOOK", "none")
    from services.ai_brain import api
    from services.ai_brain.governor import KILL_SWITCH

    api._DESIGNER.clear()
    if KILL_SWITCH.engaged:
        KILL_SWITCH.release("test-setup", "human")
    yield
    if KILL_SWITCH.engaged:
        KILL_SWITCH.release("test-teardown", "human")
    api._DESIGNER.clear()


@pytest.fixture()
def ai_principals(monkeypatch):
    monkeypatch.setenv("CHART_API_PRINCIPALS", json.dumps(AI_PRINCIPALS))
    return AI_PRINCIPALS


def err(r) -> dict:
    body = r.json()
    assert body["api_version"] == "1", body
    return body["error"]


def _fill(path: str) -> str:
    return path.replace("{cid}", "cand-x").replace("{lesson_id}", "lesson-x").replace("{pid}", "pred-x")


def _ai_posts(client) -> list[str]:
    spec = client.get("/openapi.json").json()
    return sorted(p for p, ops in spec["paths"].items() if p.startswith("/v1/ai/") and "post" in ops)


# ------------------------------------------------------------------ inventory


def test_every_mutating_ai_route_is_classified(client):
    """A new POST under /v1/ai must be consciously guarded or declared public."""
    posts = set(_ai_posts(client))
    assert posts == set(ROLE_OF) | PUBLIC_POST, sorted(posts ^ (set(ROLE_OF) | PUBLIC_POST))


# ------------------------------------------------------------------ fail closed


@pytest.mark.parametrize("path", sorted(ROLE_OF))
def test_unconfigured_server_refuses_every_guarded_ai_route_with_401(client, path):
    r = client.post(_fill(path), json={})
    assert r.status_code == 401, (path, r.text)
    e = err(r)
    assert e["code"] == "AUTH_INVALID" and e["detail"]["ai_code"] == "AUTH_NOT_CONFIGURED"


@pytest.mark.parametrize("path", sorted(ROLE_OF))
def test_wrong_or_missing_key_is_401(client, ai_principals, path):
    for headers in ({}, {"X-API-Key": "not-a-real-key-0123456789"}):
        r = client.post(_fill(path), json={}, headers=headers)
        assert r.status_code == 401, (path, r.text)
        assert err(r)["code"] == "AUTH_INVALID" and err(r)["detail"]["ai_code"] == "AUTH_INVALID"


@pytest.mark.parametrize("path", sorted(ROLE_OF))
def test_a_principal_without_the_role_is_403(client, ai_principals, path):
    role = ROLE_OF[path]
    wrong = next(p["id"] for p in AI_PRINCIPALS if role not in p["roles"] and p.get("kind", "human") == "human")
    r = client.post(_fill(path), json={}, headers=k(wrong))
    assert r.status_code == 403, (path, wrong, r.text)
    e = err(r)
    assert e["code"] == "FORBIDDEN" and e["detail"]["ai_code"] == "ROLE_REQUIRED"
    assert e["detail"]["required_role"] == role


def test_read_only_ai_routes_stay_open_without_keys(client):
    assert client.get("/v1/ai/gates").status_code == 200
    assert client.get("/v1/ai/kill-switch").status_code == 200
    v = client.post("/v1/ai/strategy/validate", json={"source": "ENTRY close > sma(close, 20)\n"})
    assert v.status_code == 200 and v.json()["ok"] is True


# ------------------------------------------------------------------ the exact repros


def test_repro_anonymous_kill_switch_release_is_refused(client, ai_principals):
    from services.ai_brain.governor import KILL_SWITCH

    assert client.post("/v1/ai/kill-switch", json={"engaged": True}, headers=k("ops")).json()["engaged"] is True
    r = client.post("/v1/ai/kill-switch", json={"engaged": False, "actor": "owner"})
    assert r.status_code == 401
    assert KILL_SWITCH.engaged is True
    # naming someone else is refused; the switch history records the principal, never a body name
    r = client.post("/v1/ai/kill-switch", json={"engaged": False, "actor": "owner"}, headers=k("ops"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "IDENTITY_MISMATCH"
    assert KILL_SWITCH.engaged is True
    # a machine operator cannot release (governor rule, kind comes from the principal)
    r = client.post("/v1/ai/kill-switch", json={"engaged": False, "actor_kind": "human"}, headers=k("bot"))
    assert r.status_code == 409 and err(r)["detail"]["ai_code"] == "HUMAN_ONLY"
    r = client.post("/v1/ai/kill-switch", json={"engaged": False}, headers=k("ops"))
    assert r.status_code == 200 and r.json()["engaged"] is False
    assert KILL_SWITCH.history[-1] == {"op": "release", "actor": "ops"}
    assert KILL_SWITCH.history[-2]["actor"] == "ops"


def _candidate(client, who="alice", hook_ok=True):
    r = client.post("/v1/ai/strategy/design", json={"text": IDEA, "actor": "mallory"}, headers=k(who))
    assert r.status_code == 200, r.text
    cand = r.json()
    assert cand["author"] == who  # body actor is a claim; the principal is the author
    if hook_ok:
        from services.ai_brain import api
        from services.ai_brain.strategy_designer import BacktestHookResult

        class _Hook:
            def submit(self, req):
                return BacktestHookResult("completed", envelope_id="env-test", dataset_hash="h" * 64)

        api.designer().hook = _Hook()
        b = client.post(f"/v1/ai/strategy/candidates/{cand['candidate_id']}/backtest", headers=k(who))
        assert b.status_code == 200 and b.json()["state"] == "backtest_attached", b.text
    return cand["candidate_id"]


def test_repro_anonymous_or_self_approval_of_a_candidate_is_refused(client, ai_principals):
    cid = _candidate(client, "selfie")
    path = f"/v1/ai/strategy/candidates/{cid}"
    assert client.post(f"{path}/decision", json={"decision": "approve", "actor": "anyone", "rationale": "x"}).status_code == 401
    # the author cannot review their own candidate even holding the reviewer role
    r = client.post(f"{path}/review", headers=k("selfie"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "SELF_REVIEW_REFUSED"
    assert client.post(f"{path}/review", headers=k("dual")).json()["state"] == "awaiting_human_review"
    # author cannot approve their own candidate
    r = client.post(f"{path}/decision", json={"decision": "approve", "rationale": "mine"}, headers=k("selfie"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "SELF_APPROVAL_REFUSED"
    # reviewer and approver must be distinct principals
    r = client.post(f"{path}/decision", json={"decision": "approve", "rationale": "ok"}, headers=k("dual"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "DISTINCT_APPROVER_REQUIRED"
    # a body actor that is not the principal is refused
    r = client.post(f"{path}/decision", json={"decision": "approve", "actor": "dual", "rationale": "ok"}, headers=k("arthur"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "IDENTITY_MISMATCH"
    from services.ai_brain import api

    assert api.designer().get(cid)["state"] == "awaiting_human_review"
    ok = client.post(f"{path}/decision", json={"decision": "approve", "rationale": "evidence reviewed"}, headers=k("arthur"))
    assert ok.status_code == 200, ok.text
    body = ok.json()
    assert body["state"] == "approved_for_lifecycle_entry"
    assert [(x["to"], x["actor"]) for x in body["history"] if x["to"] in ("awaiting_human_review", "approved_for_lifecycle_entry")] == [
        ("awaiting_human_review", "dual"), ("approved_for_lifecycle_entry", "arthur")]


def test_machine_approver_is_refused_by_the_governor(client, ai_principals):
    cid = _candidate(client, "alice")
    client.post(f"/v1/ai/strategy/candidates/{cid}/review", headers=k("rita"))
    r = client.post(f"/v1/ai/strategy/candidates/{cid}/decision",
                    json={"decision": "approve", "actor_kind": "human", "rationale": "x"}, headers=k("bot"))
    assert r.status_code == 409 and err(r)["detail"]["ai_code"] == "HUMAN_APPROVAL_REQUIRED"


def test_research_loop_variants_still_count_as_the_runners_own_work(client, ai_principals):
    """A candidate authored by "research-loop" on a principal's behalf cannot be reviewed by that principal."""
    from services.chart_api.ai_authz import originators

    cands = {
        "c-root": {"candidate_id": "c-root", "author": "selfie", "parent_id": None},
        "c-var": {"candidate_id": "c-var", "author": "research-loop", "parent_id": "c-root"},
    }
    assert originators(cands["c-var"], cands.get) == {"research-loop", "selfie"}


def test_repro_anonymous_lesson_curation_is_refused_and_curator_is_bound(client, ai_principals):
    inp = {"symbol": "T", "timeframe": "1D", "primary": {"timeframe": "1D", "bars": _bars(80)}}
    o = client.post("/v1/ai/orchestrate", json={"analysis_input": inp, "actor": "mallory"}, headers=k("alice"))
    assert o.status_code == 200, o.text
    ep = o.json()["episode"]
    assert ep["actor"] == "alice"
    lesson = client.post("/v1/ai/memory/lessons", json={"statement": "abc lesson", "scope": "s",
                                                       "evidence_episode_ids": [ep["episode_id"]]}, headers=k("alice"))
    assert lesson.status_code == 201, lesson.text
    lid = lesson.json()["lesson_id"]
    assert lesson.json()["actor"] == "alice"
    url = f"/v1/ai/memory/lessons/{lid}/curate"
    assert client.post(url, json={"actor": "owner"}).status_code == 401
    r = client.post(url, json={"actor": "owner"}, headers=k("rita"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "IDENTITY_MISMATCH"
    r = client.post(url, json={}, headers=k("selfie"))  # selfie has reviewer, but did not propose: allowed later
    assert r.status_code == 200
    # the proposer cannot curate their own lesson
    own = client.post("/v1/ai/memory/lessons", json={"statement": "own lesson", "scope": "s",
                                                    "evidence_episode_ids": [ep["episode_id"]]}, headers=k("selfie")).json()
    r = client.post(f"/v1/ai/memory/lessons/{own['lesson_id']}/curate", json={}, headers=k("selfie"))
    assert r.status_code == 403 and err(r)["detail"]["ai_code"] == "SELF_CURATION_REFUSED"
    r = client.post(f"/v1/ai/memory/lessons/{own['lesson_id']}/curate", json={}, headers=k("rita"))
    assert r.status_code == 200 and r.json()["actor"] == "rita" and r.json()["status"] == "curated"


def test_predictions_need_an_author(client, ai_principals):
    now = time.time()
    body = {"subject": "T", "hypothesis": "trend up", "expected_direction": "up", "confidence": 0.5,
            "evidence_ids": ["ev:x"], "evidence_cutoff": now - 10, "dataset_version": "d", "horizon_end": now + 86400}
    assert client.post("/v1/ai/predictions", json=body).status_code == 401
    p = client.post("/v1/ai/predictions", json=body, headers=k("alice"))
    assert p.status_code == 201, p.text
    pid = p.json()["prediction_id"]
    assert client.post(f"/v1/ai/predictions/{pid}/mature", json={"bars": []}).status_code == 401
    assert client.post(f"/v1/ai/predictions/{pid}/mature", json={"bars": []}, headers=k("rita")).status_code == 403


def test_ai_authorization_attempts_are_audited(client, ai_principals):
    from services.chart_api.security_store import get_store

    client.post("/v1/ai/kill-switch", json={"engaged": True})
    client.post("/v1/ai/kill-switch", json={"engaged": True}, headers=k("alice"))
    client.post("/v1/ai/kill-switch", json={"engaged": True}, headers=k("ops"))
    rows = [r for r in get_store().entries() if r["action"] == "ai:kill-switch"]
    assert [(r["outcome"], r["code"], r["principal"]) for r in rows] == [
        ("refused", "AUTH_INVALID", None), ("refused", "ROLE_REQUIRED", "alice"), ("accepted", None, "ops")]
    assert get_store().verify_chain()


def test_openapi_documents_the_api_key_scheme_and_401_403(client):
    spec = client.get("/openapi.json").json()
    schemes = spec["components"]["securitySchemes"]
    name = next(n for n, s in schemes.items() if s.get("type") == "apiKey")
    assert schemes[name]["in"] == "header" and schemes[name]["name"] == "X-API-Key"
    for path in ROLE_OF:
        op = spec["paths"][path]["post"]
        assert {name: []} in op.get("security", []), path
        for status in ("401", "403"):
            ref = op["responses"][status]["content"]["application/json"]["schema"]["$ref"]
            assert ref.endswith("/RefusalEnvelope"), (path, status)
    for path in PUBLIC_POST:
        assert not spec["paths"][path]["post"].get("security"), path


def _bars(n: int) -> list[dict]:
    from services.ai_brain.fixtures import synthetic_bars

    return synthetic_bars(n)
