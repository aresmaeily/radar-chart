"""SEC-002 (High): lifecycle evidence ids must be ones this server issued.

Repro: ``backtest_envelope_id: "forged-envelope"`` moved a strategy to
BACKTESTED. The envelope and approval ids are now looked up in the issued
evidence registry and bound to the strategy and dataset they were issued for.
"""

from __future__ import annotations

from tests.security.conftest import envelope_body, h, validation_report
from tests.security.test_sec001_lifecycle_authz import LEGACY, code_of, move, state


def create_validated(client, sid="s-1"):
    assert client.post(f"{LEGACY}/lifecycle", json={"strategy_id": sid, "author": "alice"}, headers=h("alice")).status_code == 201
    assert move(client, sid, "VALIDATED", "alice", validation_report(client, sid)).status_code == 200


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
    move(client, "s-1", "VALIDATED", "alice", validation_report(client, "s-1", base="/v1"), base="/v1")
    r = move(client, "s-1", "BACKTESTED", "alice", {"backtest_envelope_id": "forged-envelope", "dataset_hash": "h"}, base="/v1")
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"


# ------------------------------------------------------------------ SEC-002 remainder: server-issued validation reports


def _created(client, sid="s-1", who="alice"):
    assert client.post(f"{LEGACY}/lifecycle", json={"strategy_id": sid, "author": who}, headers=h(who)).status_code == 201


def test_sec002_exact_repro_client_asserted_validation_report_is_refused(client, principals):
    """Repro: ``validation_report: {"id": "forged", "blocking_problems": []}`` moved DRAFT -> VALIDATED."""
    _created(client)
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": "forged", "blocking_problems": []}})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"blocking_problems": [], "checks": 12}})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_UNKNOWN"
    assert state(client, "s-1") == "DRAFT"


def test_the_server_compiles_the_source_and_its_findings_win_over_the_body(client, principals):
    _created(client)
    bad = client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json={"source": "ENTRY close >>> nonsense(\n"}, headers=h("alice"))
    assert bad.status_code == 201, bad.text
    report = bad.json()
    assert report["ok"] is False and report["blocking_problems"] and report["issued_by"] == "alice"
    assert report["compiler"].startswith("upstream") and len(report["source_digest"]) == 64
    # the client claims "no problems" for the failing report: the issued findings are used instead
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": report["id"], "blocking_problems": []}})
    assert r.status_code == 409 and code_of(r) == "VALIDATION_FAILED"
    good = client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json={"source": "ENTRY close > sma(close, 20)\n"}, headers=h("alice")).json()
    assert good["ok"] is True and good["blocking_problems"] == [] and good["dsl_version"]
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": good["id"], "blocking_problems": ["ignored"]}})
    assert r.status_code == 200, r.text
    rec = client.get(f"{LEGACY}/lifecycle/s-1").json()["history"][-1]
    assert rec["to"] == "VALIDATED"


def test_a_report_issued_for_another_strategy_is_refused(client, principals):
    _created(client, "s-1")
    _created(client, "s-2")
    other = client.post(f"{LEGACY}/lifecycle/s-2/validation-report", json={"source": "ENTRY close > sma(close, 20)\n"}, headers=h("alice")).json()
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": other["id"]}})
    assert r.status_code == 409 and code_of(r) == "EVIDENCE_MISMATCH"


def test_only_the_strategy_author_can_have_a_report_issued(client, principals):
    _created(client)
    src = {"source": "ENTRY close > sma(close, 20)\n"}
    assert client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json=src).status_code == 401
    r = client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json=src, headers=h("rita"))
    assert r.status_code == 403 and code_of(r) == "ROLE_REQUIRED"
    r = client.post(f"{LEGACY}/lifecycle/s-1/validation-report", json=src, headers=h("selfie"))
    assert r.status_code == 403 and code_of(r) == "NOT_STRATEGY_AUTHOR"
    r = client.post(f"{LEGACY}/lifecycle/nope/validation-report", json=src, headers=h("alice"))
    assert r.status_code == 404
    from services.chart_api.security_store import get_store

    rows = [(e["outcome"], e["code"], e["principal"]) for e in get_store().entries("s-1") if e["action"] == "validation-report"]
    assert rows == [("refused", "AUTH_INVALID", None), ("refused", "ROLE_REQUIRED", "rita"), ("refused", "NOT_STRATEGY_AUTHOR", "selfie")]


def test_v1_validation_report_twin_uses_the_refusal_envelope(client, principals):
    assert client.post("/v1/lifecycle", json={"strategy_id": "s-1"}, headers=h("alice")).status_code == 201
    r = client.post("/v1/lifecycle/s-1/validation-report", json={"source": "ENTRY close > sma(close, 20)\n"}, headers=h("rita"))
    assert r.status_code == 403 and r.json()["error"]["code"] == "FORBIDDEN"
    ok = client.post("/v1/lifecycle/s-1/validation-report", json={"source": "ENTRY close > sma(close, 20)\n"}, headers=h("alice"))
    assert ok.status_code == 201
    r = move(client, "s-1", "VALIDATED", "alice", {"validation_report": {"id": ok.json()["id"]}}, base="/v1")
    assert r.status_code == 200 and r.json()["strategy"]["state"] == "VALIDATED"
    spec = client.get("/openapi.json").json()
    op = spec["paths"]["/v1/lifecycle/{strategy_id}/validation-report"]["post"]
    assert op["security"] == [{"ApiKeyAuth": []}]
    assert op["responses"]["403"]["content"]["application/json"]["schema"]["$ref"].endswith("/RefusalEnvelope")
