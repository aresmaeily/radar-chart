"""SEC-002 (High): lifecycle evidence ids must be ones this server issued.

Repro: ``backtest_envelope_id: "forged-envelope"`` moved a strategy to
BACKTESTED. The envelope and approval ids are now looked up in the issued
evidence registry and bound to the strategy and dataset they were issued for.
"""

from __future__ import annotations

from tests.security.conftest import envelope_body, h
from tests.security.test_sec001_lifecycle_authz import LEGACY, code_of, move, state


def create_validated(client, sid="s-1"):
    assert client.post(f"{LEGACY}/lifecycle", json={"strategy_id": sid, "author": "alice"}, headers=h("alice")).status_code == 201
    assert move(client, sid, "VALIDATED", "alice", {"validation_report": {"id": "v", "blocking_problems": []}}).status_code == 200


def test_sec002_exact_repro_forged_envelope_id_is_refused(client, principals):
    create_validated(client)
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": "forged-envelope", "dataset_hash": "forged-hash"})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"
    assert state(client, "s-1") == "VALIDATED"


def test_an_envelope_issued_for_another_strategy_is_refused(client, principals):
    create_validated(client)
    other = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("other"), headers=h("alice")).json()
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": other["envelope_id"], "dataset_hash": other["dataset_hash"]})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_MISMATCH"


def test_a_dataset_hash_that_does_not_match_the_envelope_is_refused(client, principals):
    create_validated(client)
    env = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("s-1"), headers=h("alice")).json()
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": "0" * 64})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_MISMATCH"


def test_an_anonymously_built_envelope_is_not_issued_evidence(client, principals):
    create_validated(client)
    env = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("s-1")).json()
    assert env["issued"] is False
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"


def test_an_issued_envelope_is_accepted(client, principals):
    create_validated(client)
    env = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("s-1"), headers=h("alice")).json()
    assert env["issued"] is True
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]})
    assert r.status_code == 200, r.text


def test_a_forged_approval_id_cannot_make_a_strategy_paper_eligible(client, principals):
    create_validated(client)
    env = client.post(f"{LEGACY}/backtest/envelope", json=envelope_body("s-1"), headers=h("alice")).json()
    move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]})
    move(client, "s-1", "REVIEWED", "rita", {"review": {"decision": "approve"}})
    issued = move(client, "s-1", "APPROVED", "arthur", {"approval": {"rationale": "ok"}}).json()["issued"]["approval_id"]
    r = move(client, "s-1", "PAPER_ELIGIBLE", "arthur", {"approval_id": "forged"})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"
    assert state(client, "s-1") == "APPROVED"
    assert move(client, "s-1", "PAPER_ELIGIBLE", "arthur", {"approval_id": issued}).status_code == 200


def test_v1_transition_checks_the_registry_too(client, principals):
    assert client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "alice"}, headers=h("alice")).status_code == 201
    move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": "v", "blocking_problems": []}}, base="/v1")
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": "forged-envelope", "dataset_hash": "h"}, base="/v1")
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"
