"""SEC-003 (High): a client cannot mint an envelope labelled verified/HISTORICAL.

While LIVE_MARKET_DATA_ENABLED is closed every envelope built from
client-supplied bars is ``verified=False`` / ``SYNTHETIC_OR_PAPER``. Client
trust fields that would raise trust are refused, not silently honoured.
"""

from __future__ import annotations

from tests.security.conftest import envelope_body, h

URL = "/api/v10/chart/backtest/envelope"


def test_sec003_exact_repro_verified_historical_is_refused(client):
    r = client.post(URL, json=envelope_body(verified=True, trust_level="HISTORICAL"))
    assert r.status_code == 422
    assert r.json()["detail"]["code"] in {"TRUST_CONTRADICTION", "CLIENT_TRUST_REFUSED"}


def test_a_historical_label_alone_is_refused(client):
    r = client.post(URL, json=envelope_body(trust_level="HISTORICAL"))
    assert r.status_code == 422 and r.json()["detail"]["code"] == "CLIENT_TRUST_REFUSED"


def test_any_other_client_trust_label_is_refused(client):
    for level in ("LIVE", "USER_IMPORTED", "verified"):
        r = client.post(URL, json=envelope_body(trust_level=level))
        assert r.status_code == 422, level


def test_the_default_envelope_is_synthetic_and_unverified(client, principals):
    body = client.post(URL, json=envelope_body(), headers=h("alice")).json()
    assert body["verified"] is False and body["trust"] == "SYNTHETIC_OR_PAPER"
    explicit = client.post(URL, json=envelope_body(verified=False, trust_level="SYNTHETIC_OR_PAPER")).json()
    assert explicit["trust"] == "SYNTHETIC_OR_PAPER" and explicit["envelope_id"] == body["envelope_id"]


def test_the_verify_route_refuses_client_trust_fields_too(client):
    r = client.post(f"{URL}/verify", json={**envelope_body(verified=True, trust_level="HISTORICAL"), "envelope_id": "x"})
    assert r.status_code == 422


def test_the_envelope_module_never_upgrades_while_the_live_gate_is_closed():
    from services.chart_api.security_policy import server_trust

    assert server_trust() == ("SYNTHETIC_OR_PAPER", False)
