"""The Phase 3 product endpoints, exercised over HTTP.

These tests use the real application factory with the migrated routers switched
off, so they assert the endpoints this repository wrote and nothing else.
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app
from services.chart_api.lifecycle import REGISTRY

BARS = [
    {
        "time": 1_700_000_000_000 + i * 86_400_000,
        "open": 100 + i,
        "high": 103 + i,
        "low": 98 + i,
        "close": 101 + i,
        "volume": 1000,
    }
    for i in range(60)
]


TEST_API_KEY = "test-key-0123456789abcdef"
REVIEWER_KEY = "test-reviewer-key-0123456789"
APPROVER_KEY = "test-approver-key-0123456789"


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    # Mutating lifecycle routes are fail-closed behind an API key (Agent 4,
    # 2026-12-12). The assertions below are unchanged; the client now presents
    # a key the way a real caller must. Auth refusals are tested separately in
    # tests/product/test_api_v1_contract.py.
    # Agent 8 (SEC-001/002, 2026-12-15): keys now map to principals with roles,
    # and the reviewer/approver must be *authenticated* distinct principals
    # rather than names in the body. The default key is the author "owner";
    # walk_to() presents the reviewer/approver keys for their steps and uses
    # evidence ids the server actually issued. Assertions are unchanged.
    monkeypatch.setenv(
        "CHART_API_PRINCIPALS",
        json.dumps(
            [
                {"id": "owner", "roles": ["author"], "key": TEST_API_KEY},
                {"id": "reviewer", "roles": ["reviewer"], "key": REVIEWER_KEY},
                {"id": "approver", "roles": ["approver"], "key": APPROVER_KEY},
            ]
        ),
    )
    REGISTRY.clear()
    return TestClient(create_app(include_routers=False), headers={"X-API-Key": TEST_API_KEY})


@pytest.fixture(autouse=True)
def closed_gates(monkeypatch: pytest.MonkeyPatch):
    for name in (
        "AI2_ENABLED",
        "SCHEDULER_ENABLED",
        "LIVE_MARKET_DATA_ENABLED",
        "BROKER_ORDERS_ENABLED",
        "EXTERNAL_NOTIFICATIONS_ENABLED",
        "LLM_PROVIDER_ENABLED",
    ):
        monkeypatch.delenv(name, raising=False)


def create(client: TestClient, strategy_id: str = "s-1") -> dict:
    response = client.post("/api/v10/chart/lifecycle", json={"strategy_id": strategy_id, "author": "owner"})
    assert response.status_code == 201, response.text
    return response.json()


def move(client: TestClient, strategy_id: str, target: str, headers: dict | None = None, **extra) -> object:
    body = {"target": target, "actor": "owner", "actor_kind": "human", "evidence": {}, "note": ""}
    body.update(extra)
    return client.post(f"/api/v10/chart/lifecycle/{strategy_id}/transition", json=body, headers=headers)


EVIDENCE = {
    "VALIDATED": {"validation_report": {"id": "vr-1", "blocking_problems": [], "checks": 12}},
    "BACKTESTED": {"backtest_envelope_id": "env-1", "dataset_hash": "d" * 64},
    "REVIEWED": {"review": {"reviewer": "reviewer", "decision": "approve"}},
    "APPROVED": {"approval": {"approver": "approver", "rationale": "ready"}},
    "PAPER_ELIGIBLE": {"approval_id": "ap-1"},
}


STEP_KEY = {"REVIEWED": REVIEWER_KEY, "APPROVED": APPROVER_KEY, "PAPER_ELIGIBLE": APPROVER_KEY}
STEP_ACTOR = {"REVIEWED": "reviewer", "APPROVED": "approver", "PAPER_ELIGIBLE": "approver"}


def walk_to(client: TestClient, strategy_id: str, target: str) -> None:
    order = ["VALIDATED", "BACKTESTED", "REVIEWED", "APPROVED", "PAPER_ELIGIBLE"]
    issued: dict = {}
    for state in order:
        evidence = dict(EVIDENCE.get(state, {}))
        if state == "VALIDATED":  # SEC-002: only server-issued validation reports count
            report = client.post(f"/api/v10/chart/lifecycle/{strategy_id}/validation-report",
                                 json={"source": "ENTRY close > sma(close, 20)\n"}).json()
            evidence = {"validation_report": {"id": report["id"]}}
        if state == "BACKTESTED":  # SEC-002: only server-issued envelopes count
            env = client.post("/api/v10/chart/backtest/envelope", json=envelope_body()).json()
            evidence = {"backtest_envelope_id": env["envelope_id"], "dataset_hash": env["dataset_hash"]}
        if state == "PAPER_ELIGIBLE":  # SEC-002: the approval id minted at APPROVED
            evidence = {"approval_id": issued["approval_id"]}
        key = STEP_KEY.get(state)
        response = move(
            client, strategy_id, state, headers={"X-API-Key": key} if key else None,
            actor=STEP_ACTOR.get(state, "owner"), evidence=evidence,
        )
        assert response.status_code == 200, (state, response.text)
        issued.update(response.json().get("issued") or {})
        if state == target:
            return


def test_health_reports_a_standalone_product(client: TestClient):
    body = client.get("/health").json()
    assert body["product"] == "radar-chart"
    assert body["website_required"] is False
    assert body["gates"]["ai2_enabled"] is False


def test_gate_header_is_emitted_on_every_response(client: TestClient):
    header = client.get("/health").headers["X-RADAR-Gates"]
    assert "ai2=0" in header and "sched=0" in header


def test_a_strategy_starts_in_draft_with_no_promotion(client: TestClient):
    snapshot = create(client)
    assert snapshot["state"] == "DRAFT"
    assert snapshot["history"][0]["to"] == "DRAFT"


def test_the_first_transition_is_validated_not_paper_eligible(client: TestClient):
    create(client)
    refused = move(client, "s-1", "PAPER_ELIGIBLE")
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "SKIP_REFUSED"


def test_a_missing_validation_report_is_refused(client: TestClient):
    create(client)
    refused = move(client, "s-1", "VALIDATED")
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "EVIDENCE_MISSING"


def test_a_machine_actor_cannot_approve(client: TestClient):
    create(client)
    walk_to(client, "s-1", "REVIEWED")
    refused = move(client, "s-1", "APPROVED", actor_kind="machine", evidence=EVIDENCE["APPROVED"])
    assert refused.status_code == 409
    assert refused.json()["detail"]["code"] == "HUMAN_REQUIRED"


def test_the_full_walk_reaches_paper_eligible_and_stops(client: TestClient):
    create(client)
    walk_to(client, "s-1", "PAPER_ELIGIBLE")
    snapshot = client.get("/api/v10/chart/lifecycle/s-1").json()
    assert snapshot["state"] == "PAPER_ELIGIBLE"
    assert [h["to"] for h in snapshot["history"]] == [
        "DRAFT",
        "VALIDATED",
        "BACKTESTED",
        "REVIEWED",
        "APPROVED",
        "PAPER_ELIGIBLE",
    ]


def test_a_refused_transition_is_recorded_not_hidden(client: TestClient):
    create(client)
    move(client, "s-1", "APPROVED")
    snapshot = client.get("/api/v10/chart/lifecycle/s-1").json()
    assert snapshot["state"] == "DRAFT"
    assert snapshot["refusals"][0]["reason"]
    assert snapshot["refusals"][0]["actor"] == "owner"


def test_duplicate_strategy_ids_are_refused(client: TestClient):
    create(client)
    again = client.post("/api/v10/chart/lifecycle", json={"strategy_id": "s-1", "author": "owner"})
    assert again.status_code == 409


def test_unknown_strategy_is_a_404(client: TestClient):
    assert client.get("/api/v10/chart/lifecycle/nope").status_code == 404


def envelope_body(**overrides) -> dict:
    body = {
        "request": {
            "strategy_id": "s-1",
            "strategy_source": "buy when close > sma(close, 20)",
            "symbol": "TEST",
            "timeframe": "1D",
            "params": {"fast": 5, "slow": 20},
            "cost_model": {"commission_bps": 5, "slippage_bps": 2, "spread_bps": 1},
            "seed": 7,
            "start_index": 0,
            "end_index": 59,
        },
        "bars": BARS,
        "metrics": {"trades": 4, "pnl": 120.5},
        "verified": False,
    }
    body.update(overrides)
    return body


def test_an_envelope_round_trips_and_re_verifies(client: TestClient):
    created = client.post("/api/v10/chart/backtest/envelope", json=envelope_body())
    assert created.status_code == 200, created.text
    envelope = created.json()
    assert envelope["envelope_id"]
    verified = client.post(
        "/api/v10/chart/backtest/envelope/verify",
        json={**envelope_body(), "envelope_id": envelope["envelope_id"]},
    )
    assert verified.status_code == 200
    assert verified.json()["matches"] is True


def test_the_verify_route_detects_a_changed_bar(client: TestClient):
    envelope = client.post("/api/v10/chart/backtest/envelope", json=envelope_body()).json()
    tampered = [dict(b) for b in BARS]
    tampered[30]["close"] += 0.5
    verified = client.post(
        "/api/v10/chart/backtest/envelope/verify",
        json={**envelope_body(bars=tampered), "envelope_id": envelope["envelope_id"]},
    )
    assert verified.status_code == 200
    assert verified.json()["matches"] is False


def test_an_unverified_envelope_is_synthetic_or_paper(client: TestClient):
    envelope = client.post("/api/v10/chart/backtest/envelope", json=envelope_body()).json()
    assert envelope["trust"] == "SYNTHETIC_OR_PAPER"


def test_a_claimed_verification_without_history_is_refused(client: TestClient):
    refused = client.post("/api/v10/chart/backtest/envelope", json=envelope_body(verified=True))
    assert refused.status_code == 422
    assert refused.json()["detail"]["code"] == "TRUST_CONTRADICTION"


def test_analysis_refuses_with_a_reason_and_an_audit_trail(client: TestClient):
    response = client.post(
        "/api/v10/chart/analysis",
        json={"symbol": "TEST", "timeframe": "1D", "bars": BARS, "question": "trend?"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["analysis"] is None
    assert body["code"] == "AI2_DISABLED"
    assert body["advisory_only"] is True
    assert body["audit"]["outcome"] == "refused"
    assert body["gates"]["ai2_enabled"] is False


def test_programs_are_listed_without_execution(client: TestClient):
    body = client.get("/api/v10/chart/programs").json()
    assert body["track"] == "rsl-program"
    assert body["execution"] == "disabled"
    assert body["separate_from"] == "indicator-packages"
