"""SEC-001 (Critical): lifecycle transitions must be bound to an authenticated
principal with the right role; reviewer and approver cannot be self-asserted.

Threat-model repro: an anonymous caller walked DRAFT -> APPROVED ->
PAPER_ELIGIBLE by naming any reviewer/approver in the request body.
"""

from __future__ import annotations

import sqlite3

import pytest

from tests.security.conftest import KEYS, RSL_OK, envelope_body, h, validation_report

LEGACY = "/api/v10/chart"
FORGED = {
    "validation_report": {"id": "forged", "blocking_problems": []},
    "backtest_envelope_id": "forged-envelope",
    "dataset_hash": "forged-hash",
    "review": {"reviewer": "alice-claimed", "decision": "approve"},
    "approval": {"approver": "bob-claimed", "rationale": "looks fine"},
    "approval_id": "forged",
}


def state(client, sid: str, base: str = LEGACY) -> str:
    return client.get(f"{base}/lifecycle/{sid}").json()["state"]


def code_of(resp) -> str:
    body = resp.json()
    if "detail" in body and isinstance(body["detail"], dict):
        return body["detail"]["code"]
    return body["error"]["detail"].get("lifecycle_code") or body["error"]["code"]


def issue_envelope(client, sid: str, who: str = "alice") -> dict:
    r = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body(sid), headers=h(who))
    assert r.status_code == 200, r.text
    return r.json()


def move(client, sid, target, who, evidence=None, actor=None, base=LEGACY):
    body = {"target": target, "actor": actor or who, "evidence": evidence or {}}
    return client.post(f"{base}/lifecycle/{sid}/transition", json=body, headers=h(who))


def walk_to_backtested(client, sid="s-1", base=LEGACY):
    r = client.post(f"{base}/lifecycle", json={"strategy_id": sid, "author": "alice"}, headers=h("alice"))
    assert r.status_code == 201, r.text
    assert move(client, sid, "VALIDATED", "alice", validation_report(client, sid, "alice", base), base=base).status_code == 200
    env = issue_envelope(client, sid)
    r = move(client, sid, "BACKTESTED", "alice", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]}, base=base)
    assert r.status_code == 200, r.text
    return env


# ------------------------------------------------------------------ the exact repro

def test_sec001_exact_repro_anonymous_walk_never_reaches_approved(client):
    """Agent 6 repro, byte for byte: no credentials, self-asserted identities."""
    sid = "sec001"
    client.post(f"{LEGACY}/lifecycle", json={"strategy_id": sid, "author": "mallory"})
    for target in ("VALIDATED", "BACKTESTED", "REVIEWED", "APPROVED", "PAPER_ELIGIBLE"):
        r = client.post(f"{LEGACY}/lifecycle/{sid}/transition", json={"target": target, "actor": "mallory", "evidence": FORGED})
        assert r.status_code in (401, 403, 404, 503)
    assert client.get(f"{LEGACY}/lifecycle/{sid}").status_code == 404, "anonymous create must not have happened"


def test_sec001_repro_with_a_valid_key_still_cannot_self_assert_reviewer(client, principals):
    """Agent 4's key check alone is not enough: a valid author key naming others must fail."""
    walk_to_backtested(client)
    r = move(client, "s-1", "REVIEWED", "alice", FORGED)
    assert r.status_code == 403 and code_of(r) == "ROLE_REQUIRED"
    r = move(client, "s-1", "APPROVED", "alice", FORGED)
    assert r.status_code in (403, 409)
    assert state(client, "s-1") == "BACKTESTED"


def test_a_reviewer_cannot_name_somebody_else_as_reviewer(client, principals):
    walk_to_backtested(client)
    r = move(client, "s-1", "REVIEWED", "rita", {"review": {"reviewer": "alice-claimed", "decision": "approve"}})
    assert r.status_code == 403 and code_of(r) == "IDENTITY_MISMATCH"
    assert state(client, "s-1") == "BACKTESTED"


def test_an_approver_cannot_name_somebody_else_as_approver(client, principals):
    walk_to_backtested(client)
    assert move(client, "s-1", "REVIEWED", "rita", {"review": {"decision": "approve"}}).status_code == 200
    r = move(client, "s-1", "APPROVED", "arthur", {"approval": {"approver": "bob-claimed", "rationale": "ok"}})
    assert r.status_code == 403 and code_of(r) == "IDENTITY_MISMATCH"
    assert state(client, "s-1") == "REVIEWED"


def test_the_author_cannot_approve_their_own_strategy_even_with_the_role(client, principals):
    client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-9", "author": "selfie"}, headers=h("selfie"))
    move(client, "s-9", "VALIDATED", "selfie", validation_report(client, "s-9", "selfie"))
    env = issue_envelope(client, "s-9", "selfie")
    move(client, "s-9", "BACKTESTED", "selfie", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]})
    r = move(client, "s-9", "REVIEWED", "selfie", {"review": {"decision": "approve"}})
    assert r.status_code == 403 and code_of(r) == "SELF_REVIEW_REFUSED"
    assert move(client, "s-9", "REVIEWED", "rita", {"review": {"decision": "approve"}}).status_code == 200
    r = move(client, "s-9", "APPROVED", "selfie", {"approval": {"rationale": "mine"}})
    assert r.status_code == 403 and code_of(r) == "SELF_APPROVAL_REFUSED"
    assert state(client, "s-9") == "REVIEWED"


def test_reviewer_and_approver_must_be_distinct_principals(client, principals):
    walk_to_backtested(client)
    assert move(client, "s-1", "REVIEWED", "dual", {"review": {"decision": "approve"}}).status_code == 200
    r = move(client, "s-1", "APPROVED", "dual", {"approval": {"rationale": "ok"}})
    assert r.status_code == 403 and code_of(r) == "DISTINCT_APPROVER_REQUIRED"
    assert state(client, "s-1") == "REVIEWED"


def test_only_the_author_principal_advances_draft_steps(client, principals):
    client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-1", "author": "alice"}, headers=h("alice"))
    r = move(client, "s-1", "VALIDATED", "selfie", {"validation_report": {"id": "v", "blocking_problems": []}})
    assert r.status_code == 403 and code_of(r) == "NOT_STRATEGY_AUTHOR"
    assert state(client, "s-1") == "DRAFT"


def test_create_requires_the_author_role(client, principals):
    r = client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-x", "author": "rita"}, headers=h("rita"))
    assert r.status_code == 403 and code_of(r) == "ROLE_REQUIRED"


def test_identity_in_the_body_is_replaced_by_the_authenticated_principal(client, principals):
    r = client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-1", "author": "mallory"}, headers=h("alice"))
    assert r.status_code == 201 and r.json()["author"] == "alice"
    r = move(client, "s-1", "VALIDATED", "alice", validation_report(client, "s-1", "alice"), actor="mallory")
    assert r.status_code == 200
    assert r.json()["transition"]["actor"] == "alice"


def test_the_legitimate_walk_reaches_paper_eligible_with_bound_identities(client, principals):
    walk_to_backtested(client)
    assert move(client, "s-1", "REVIEWED", "rita", {"review": {"reviewer": "rita", "decision": "approve"}}).status_code == 200
    r = move(client, "s-1", "APPROVED", "arthur", {"approval": {"approver": "arthur", "rationale": "evidence reviewed"}})
    assert r.status_code == 200, r.text
    approval_id = r.json()["issued"]["approval_id"]
    r = move(client, "s-1", "PAPER_ELIGIBLE", "arthur", {"approval_id": approval_id})
    assert r.status_code == 200, r.text
    snap = client.get(f"{LEGACY}/lifecycle/s-1").json()
    assert snap["state"] == "PAPER_ELIGIBLE"
    actors = [(x["to"], x["actor"]) for x in snap["history"]]
    assert actors == [("DRAFT", "alice"), ("VALIDATED", "alice"), ("BACKTESTED", "alice"), ("REVIEWED", "rita"), ("APPROVED", "arthur"), ("PAPER_ELIGIBLE", "arthur")]


def test_v1_routes_enforce_the_same_principal_binding(client, principals):
    walk_to_backtested(client, base="/v1")
    r = move(client, "s-1", "REVIEWED", "alice", FORGED, base="/v1")
    assert r.status_code == 403 and code_of(r) == "ROLE_REQUIRED"
    r = move(client, "s-1", "REVIEWED", "rita", {"review": {"reviewer": "someone-else", "decision": "approve"}}, base="/v1")
    assert r.status_code == 403 and code_of(r) == "IDENTITY_MISMATCH"
    assert state(client, "s-1", "/v1") == "BACKTESTED"


def test_a_legacy_single_key_is_an_author_only_principal(client, monkeypatch):
    monkeypatch.setenv("CHART_API_KEY", "legacy-owner-key-0123456789")
    hdr = {"X-API-Key": "legacy-owner-key-0123456789"}
    assert client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers=hdr).status_code == 201
    rid = client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json={"source": RSL_OK}, headers=hdr).json()["id"]
    client.post(f"{LEGACY}/lifecycle/s-1/transition", json={"target": "VALIDATED", "actor": "a", "evidence": {"validation_report": {"id": rid}}}, headers=hdr)
    env = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("s-1"), headers=hdr).json()
    client.post(f"{LEGACY}/lifecycle/s-1/transition", json={"target": "BACKTESTED", "actor": "a", "evidence": {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]}}, headers=hdr)
    r = client.post(f"{LEGACY}/lifecycle/s-1/transition", json={"target": "REVIEWED", "actor": "a", "evidence": {"review": {"reviewer": "b", "decision": "approve"}}}, headers=hdr)
    assert r.status_code == 403 and code_of(r) == "ROLE_REQUIRED"


def test_a_malformed_principal_config_fails_closed(client, monkeypatch):
    monkeypatch.setenv("CHART_API_PRINCIPALS", "{not json")
    r = client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers=h("alice"))
    assert r.status_code == 503 and code_of(r) == "AUTH_NOT_CONFIGURED"


# ------------------------------------------------------------------ audit log

def test_every_transition_and_refusal_is_in_an_append_only_hash_chained_audit_log(client, principals):
    from services.chart_api.security_store import get_store

    walk_to_backtested(client)
    move(client, "s-1", "REVIEWED", "alice", FORGED)  # refused
    move(client, "s-1", "REVIEWED", "rita", {"review": {"decision": "approve"}})
    rows = client.get(f"{LEGACY}/lifecycle/s-1/audit").json()["entries"]
    kinds = [(r["action"], r["outcome"], r["principal"]) for r in rows]
    assert ("create", "accepted", "alice") in kinds
    assert ("transition:REVIEWED", "refused", "alice") in kinds
    assert ("transition:REVIEWED", "accepted", "rita") in kinds
    assert all(KEYS["alice"] not in str(r) for r in rows), "keys must never be logged"

    store = get_store()
    assert store.verify_chain() is True
    with pytest.raises(sqlite3.DatabaseError):
        store._conn.execute("UPDATE audit_log SET outcome='accepted' WHERE outcome='refused'")
    with pytest.raises(sqlite3.DatabaseError):
        store._conn.execute("DELETE FROM audit_log")
    assert store.verify_chain() is True


def test_an_unauthenticated_attempt_is_audited_too(client, principals):
    client.post(f"{LEGACY}/lifecycle", json={"strategy_id": "s-1", "author": "alice"}, headers=h("alice"))
    client.post(f"{LEGACY}/lifecycle/s-1/transition", json={"target": "VALIDATED", "actor": "x"}, headers={"X-API-Key": "wrong-key-0123456789"})
    rows = client.get(f"{LEGACY}/lifecycle/s-1/audit").json()["entries"]
    assert any(r["outcome"] == "refused" and r["code"] == "AUTH_INVALID" for r in rows)
