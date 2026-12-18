"""Shared fixtures for the security regression suite (Agent 8, wave 2).

Every test here drives the real FastAPI application. Credentials are test-only
strings created per test; nothing is read from the developer's environment.
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

GATES = (
    "AI2_ENABLED",
    "SCHEDULER_ENABLED",
    "LIVE_MARKET_DATA_ENABLED",
    "BROKER_ORDERS_ENABLED",
    "EXTERNAL_NOTIFICATIONS_ENABLED",
    "LLM_PROVIDER_ENABLED",
)

KEYS = {
    "alice": "alice-author-key-0123456789",
    "rita": "rita-reviewer-key-0123456789",
    "arthur": "arthur-approver-key-0123456789",
    "dual": "dual-reviewer-approver-key-0123",
    "selfie": "selfie-author-approver-key-0123",
    "ops": "ops-operator-key-0123456789ab",
}

PRINCIPALS = [
    {"id": "alice", "roles": ["author"], "key": KEYS["alice"]},
    {"id": "rita", "roles": ["reviewer"], "key": KEYS["rita"]},
    {"id": "arthur", "roles": ["approver"], "key": KEYS["arthur"]},
    {"id": "dual", "roles": ["reviewer", "approver"], "key": KEYS["dual"]},
    {"id": "selfie", "roles": ["author", "reviewer", "approver"], "key": KEYS["selfie"]},
    {"id": "ops", "roles": ["operator"], "key": KEYS["ops"]},
]

AUTH_ENV = ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE")


def h(name: str) -> dict[str, str]:
    return {"X-API-Key": KEYS[name]}


@pytest.fixture(autouse=True)
def isolated_security_state(monkeypatch: pytest.MonkeyPatch, tmp_path):
    for name in GATES + AUTH_ENV:
        monkeypatch.delenv(name, raising=False)
    # Generous limits by default; the rate-limit tests set their own.
    monkeypatch.setenv("CHART_RATE_LIMIT_PER_MINUTE", "100000")
    monkeypatch.setenv("CHART_RATE_LIMIT_BURST", "100000")
    from services.chart_api import security_store
    from services.chart_api.lifecycle import REGISTRY
    from services.chart_api.rate_limit import reset_buckets

    security_store.use_store(security_store.SecurityStore(tmp_path / "security.sqlite"))
    REGISTRY.clear()
    reset_buckets()
    yield
    REGISTRY.clear()
    security_store.use_store(None)
    reset_buckets()


@pytest.fixture()
def principals(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHART_API_PRINCIPALS", json.dumps(PRINCIPALS))
    return PRINCIPALS


@pytest.fixture()
def client() -> TestClient:
    from services.chart_api.app import create_app

    return TestClient(create_app(include_routers=False))


RSL_OK = "ENTRY close > sma(close, 20)\n"


def validation_report(client, sid: str, who: str = "alice", base: str = "/api/v10/chart") -> dict:
    """SEC-002: VALIDATED needs a server-issued report; request one as the strategy's author."""
    r = client.post(f"{base}/lifecycle/{sid}/validation-report", json={"source": RSL_OK}, headers=h(who))
    assert r.status_code == 201, r.text
    return {"validation_report": {"id": r.json()["id"]}}


BARS = [
    {"time": 1_700_000_000 + i * 86_400, "open": 100 + i, "high": 103 + i, "low": 98 + i, "close": 101 + i, "volume": 1000}
    for i in range(40)
]


def envelope_body(strategy_id: str = "s-1", **overrides) -> dict:
    body = {
        "request": {
            "strategy_id": strategy_id,
            "strategy_source": "buy when close > sma(close, 20)",
            "symbol": "TEST",
            "timeframe": "1D",
            "seed": 7,
        },
        "bars": BARS,
        "metrics": {"trades": 3},
    }
    body.update(overrides)
    return body
