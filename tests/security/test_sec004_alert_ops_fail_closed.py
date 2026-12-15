"""SEC-004 (High): migrated alert-ops routes must fail closed.

The upstream guard only enforces when the upstream API_KEY is set, so with
defaults an anonymous ``POST /api/alerts/ops/dispatch`` ran a dispatch cycle.
The chart service now guards these paths itself, before the upstream router.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from tests.security.conftest import h

SENSITIVE = (
    ("post", "/api/alerts/ops/dispatch", None),
    ("post", "/api/alerts/ops/kill-switch", {"scope": "global", "state": "RELEASED", "reason": "anon"}),
    ("get", "/api/alerts/ops/dead-letter", None),
)


@pytest.fixture()
def full_client(monkeypatch) -> TestClient:
    monkeypatch.delenv("API_KEY", raising=False)
    from services.chart_api.app import create_app

    return TestClient(create_app(include_routers=True))


@pytest.mark.parametrize("method,path,body", SENSITIVE)
def test_sec004_exact_repro_anonymous_with_no_key_configured_is_refused(full_client, method, path, body):
    r = getattr(full_client, method)(path, **({"json": body} if body else {}))
    assert r.status_code in (401, 403), r.text


@pytest.mark.parametrize("method,path,body", SENSITIVE)
def test_a_wrong_key_or_a_non_operator_is_refused(full_client, principals, method, path, body):
    r = getattr(full_client, method)(path, headers={"X-API-Key": "wrong-key-0123456789"}, **({"json": body} if body else {}))
    assert r.status_code == 401
    r = getattr(full_client, method)(path, headers=h("alice"), **({"json": body} if body else {}))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "ROLE_REQUIRED"


def test_an_operator_key_reaches_the_route(full_client, principals):
    r = full_client.get("/api/alerts/ops/dead-letter", headers=h("ops"))
    assert r.status_code not in (401, 403), r.text


def test_the_read_only_status_route_stays_public(full_client):
    assert full_client.get("/api/alerts/ops/status").status_code == 200


def test_path_tricks_do_not_bypass_the_guard(full_client):
    for path in ("/api/alerts/ops/dispatch/", "/api/alerts//ops/dispatch", "/API/alerts/ops/dispatch", "/api/alerts/ops/%64ispatch"):
        r = full_client.post(path)
        assert r.status_code in (401, 403, 404, 405, 307), (path, r.status_code)
        assert r.status_code != 200
