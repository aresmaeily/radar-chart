"""SEC-010 (Low): Swagger UI is opt-in; /openapi.json stays public by decision
(it is the published v1 contract). Wave 4: the opt-in had no regression test."""

from __future__ import annotations

from fastapi.testclient import TestClient


def _client(monkeypatch, value=None) -> TestClient:
    if value is None:
        monkeypatch.delenv("CHART_API_DOCS", raising=False)
    else:
        monkeypatch.setenv("CHART_API_DOCS", value)
    from services.chart_api.app import create_app

    return TestClient(create_app(include_routers=False))


def test_docs_ui_is_off_by_default(monkeypatch):
    c = _client(monkeypatch)
    assert c.get("/docs").status_code == 404
    assert c.get("/redoc").status_code == 404


def test_docs_ui_only_with_explicit_opt_in(monkeypatch):
    assert _client(monkeypatch, "0").get("/docs").status_code == 404
    assert _client(monkeypatch, "yes-please").get("/docs").status_code == 404
    assert _client(monkeypatch, "1").get("/docs").status_code == 200


def test_openapi_contract_stays_public_by_decision(monkeypatch):
    r = _client(monkeypatch).get("/openapi.json")
    assert r.status_code == 200 and r.json()["info"]["title"] == "RADAR CHART API"
