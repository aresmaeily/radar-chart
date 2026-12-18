"""Contract tests for the versioned /v1 chart API.

Each test drives the real FastAPI app (website routers off) and the real
chart-core engine worker; nothing is stubbed. They pin: the version headers,
the response models, the closed set of refusal codes, fail-closed API-key auth
on mutating routes, and that synthetic data can never be labelled verified.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app
from services.chart_api.lifecycle import REGISTRY
from services.chart_api.v1 import CONTRACT_VERSION
from services.chart_api.v1.errors import RefusalCode

KEY = "contract-key-0123456789"
REPO = Path(__file__).resolve().parents[2]


@pytest.fixture(autouse=True)
def closed_gates(monkeypatch: pytest.MonkeyPatch):
    for name in ("AI2_ENABLED", "SCHEDULER_ENABLED", "LIVE_MARKET_DATA_ENABLED", "BROKER_ORDERS_ENABLED", "EXTERNAL_NOTIFICATIONS_ENABLED", "LLM_PROVIDER_ENABLED"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.delenv("CHART_API_KEY", raising=False)
    monkeypatch.delenv("CHART_API_KEYS", raising=False)


@pytest.fixture()
def client() -> TestClient:
    REGISTRY.clear()
    return TestClient(create_app(include_routers=False))


def refusal(resp, code: RefusalCode, status: int) -> dict:
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert body["api_version"] == "1"
    assert body["error"]["code"] == code.value
    assert body["error"]["message"]
    return body


def test_version_headers_and_meta(client: TestClient):
    r = client.get("/v1/meta")
    assert r.status_code == 200
    assert r.headers["X-API-Version"] == "1"
    assert r.headers["X-Contract-Version"] == CONTRACT_VERSION
    body = r.json()
    assert body["data_class"] == "SYNTHETIC_OR_PAPER"
    assert body["live_market_data"] is False
    assert set(body["gates"].values()) == {False}


def test_an_unsupported_requested_version_is_refused(client: TestClient):
    refusal(client.get("/v1/meta", headers={"X-API-Version": "2"}), RefusalCode.VERSION_UNSUPPORTED, 400)
    assert client.get("/v1/meta", headers={"X-API-Version": "1"}).status_code == 200


def test_instruments_search_and_identity(client: TestClient):
    listed = client.get("/v1/instruments", params={"market": "IR_TSE"}).json()
    assert listed["count"] == len(listed["instruments"]) > 0
    assert all(i["trust"] == "SYNTHETIC_OR_PAPER" and i["verified"] is False for i in listed["instruments"])
    one = client.get("/v1/instruments/IR_TSE:FOLD").json()
    assert one["symbol"] == "فولاد" and one["priceLimitBand"]["type"] == "percent"
    hits = client.get("/v1/search", params={"q": "ايران خودرو"}).json()
    assert hits["hits"][0]["instrument"]["id"] == "IR_TSE:IKCO"
    refusal(client.get("/v1/instruments/IR_TSE:NOPE"), RefusalCode.UNKNOWN_INSTRUMENT, 404)
    refusal(client.get("/v1/search", params={"q": ""}), RefusalCode.INVALID_INPUT, 422)
    refusal(client.get("/v1/instruments", params={"market": "MARS"}), RefusalCode.INVALID_INPUT, 422)


def test_calendars_sessions_and_jalali(client: TestClient):
    cals = client.get("/v1/calendars").json()["calendars"]
    assert {c["id"] for c in cals} >= {"IR_TSE", "IR_IFB", "FOREX_24X5", "US_INDEX_NYSE"}
    detail = client.get("/v1/calendars/IR_TSE").json()
    assert detail["status"] == "PROVISIONAL" and detail["timeZone"] == "Asia/Tehran"
    s = client.get("/v1/calendars/IR_TSE/sessions", params={"date": "2026-12-23"}).json()
    assert s["trading"] is False and s["reason"] == "HOLIDAY" and s["windows"] == []
    open_day = client.get("/v1/calendars/IR_TSE/sessions", params={"date": "2026-12-13"}).json()
    assert [w["phase"] for w in open_day["windows"]] == ["PRE_OPEN", "CONTINUOUS"]
    days = client.get("/v1/calendars/IR_TSE/days", params={"from": "2026-12-19", "to": "2026-12-26"}).json()
    assert days["days"] == ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-26"]
    refusal(client.get("/v1/calendars/NOPE"), RefusalCode.UNKNOWN_CALENDAR, 404)
    refusal(client.get("/v1/calendars/IR_TSE/days", params={"from": "2000-01-01", "to": "2026-01-01"}), RefusalCode.RANGE_TOO_LARGE, 422)
    j = client.get("/v1/jalali", params={"gregorian": "2024-03-20"}).json()
    assert j["jalali"] == "1403/01/01" and j["leapYear"] is True
    g = client.get("/v1/jalali", params={"jalali": "۱۴۰۴/۰۱/۰۱"}).json()
    assert g["gregorian"] == "2025-03-21"
    refusal(client.get("/v1/jalali", params={"jalali": "1404/12/30"}), RefusalCode.INVALID_INPUT, 422)
    refusal(client.get("/v1/jalali"), RefusalCode.INVALID_INPUT, 422)


def test_bars_are_labelled_synthetic_and_respect_the_band(client: TestClient):
    r = client.get("/v1/bars", params={"instrument": "IR_TSE:FOLD", "timeframe": "1D", "from": "2026-09-01", "to": "2026-12-10"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["label"]["trust"] == "SYNTHETIC_OR_PAPER" and body["label"]["verified"] is False
    assert body["timeframe_label"] == "native" and body["calendar_id"] == "IR_TSE"
    assert body["count"] == len(body["bars"]) > 50
    for b in body["bars"]:
        assert b["lowerLimit"] <= b["low"] <= b["high"] <= b["upperLimit"]
    weekly = client.get("/v1/bars", params={"instrument": "IR_TSE:FOLD", "timeframe": "1W", "from": "2026-09-01", "to": "2026-12-10"}).json()
    assert weekly["timeframe_label"] == "resampled" and weekly["base_timeframe"] == "1D"
    again = client.get("/v1/bars", params={"instrument": "IR_TSE:FOLD", "timeframe": "1D", "from": "2026-09-01", "to": "2026-12-10"}).json()
    assert again["bars"] == body["bars"], "deterministic for the same seed"


def test_bars_refusals_are_typed(client: TestClient):
    base = {"instrument": "IR_TSE:FOLD", "from": "2026-12-01", "to": "2026-12-10"}
    refusal(client.get("/v1/bars", params={**base, "source": "provider"}), RefusalCode.LIVE_DATA_GATED, 403)
    refusal(client.get("/v1/bars", params={**base, "timeframe": "100T"}), RefusalCode.INPUT_UNAVAILABLE, 422)
    refusal(client.get("/v1/bars", params={**base, "timeframe": "7x"}), RefusalCode.UNSUPPORTED_TIMEFRAME, 422)
    refusal(client.get("/v1/bars", params={**base, "timeframe": "1m", "from": "2026-01-01"}), RefusalCode.RANGE_TOO_LARGE, 422)
    refusal(client.get("/v1/bars", params={**base, "instrument": "X:Y"}), RefusalCode.UNKNOWN_INSTRUMENT, 404)


def test_mutating_routes_fail_closed_without_a_configured_key(client: TestClient):
    r = client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"})
    refusal(r, RefusalCode.AUTH_NOT_CONFIGURED, 503)
    legacy = client.post("/api/v10/chart/lifecycle", json={"strategy_id": "s-1", "author": "a"})
    assert legacy.status_code == 503 and legacy.json()["detail"]["code"] == "AUTH_NOT_CONFIGURED"
    assert client.get("/v1/lifecycle").status_code == 200, "reads stay public"


def test_mutating_routes_reject_wrong_keys_and_accept_the_right_one(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHART_API_KEYS", f"{KEY},second-key-0123456789")
    refusal(client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"}), RefusalCode.AUTH_INVALID, 401)
    refusal(client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers={"X-API-Key": "wrong-key-0123456789"}), RefusalCode.AUTH_INVALID, 401)
    ok = client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers={"X-API-Key": KEY})
    assert ok.status_code == 201 and ok.json()["state"] == "DRAFT"
    second = client.post("/v1/lifecycle", json={"strategy_id": "s-2", "author": "a"}, headers={"X-API-Key": "second-key-0123456789"})
    assert second.status_code == 201
    refusal(client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers={"X-API-Key": KEY}), RefusalCode.CONFLICT, 409)
    bad = client.post("/v1/lifecycle/s-1/transition", json={"target": "APPROVED", "actor": "a"}, headers={"X-API-Key": KEY})
    body = refusal(bad, RefusalCode.LIFECYCLE_REFUSED, 409)
    assert body["error"]["detail"]["lifecycle_code"] == "SKIP_REFUSED"
    report_id = client.post(  # SEC-002: the server issues the validation report
        "/v1/lifecycle/s-1/validation-report", json={"source": "ENTRY close > sma(close, 20)\n"}, headers={"X-API-Key": KEY},
    ).json()["id"]
    good = client.post(
        "/v1/lifecycle/s-1/transition",
        json={"target": "VALIDATED", "actor": "a", "evidence": {"validation_report": {"id": report_id}}},
        headers={"X-API-Key": KEY},
    )
    assert good.status_code == 200 and good.json()["strategy"]["state"] == "VALIDATED"


def test_short_keys_do_not_count_as_configured(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHART_API_KEY", "short")
    refusal(client.post("/v1/lifecycle", json={"strategy_id": "s-1", "author": "a"}, headers={"X-API-Key": "short"}), RefusalCode.AUTH_NOT_CONFIGURED, 503)


def test_every_v1_route_documents_the_refusal_envelope(client: TestClient):
    spec = client.get("/openapi.json").json()
    v1 = {p: ops for p, ops in spec["paths"].items() if p.startswith("/v1/")}
    assert len(v1) >= 10
    for path, ops in v1.items():
        for method, op in ops.items():
            assert "422" in op["responses"] and "503" in op["responses"], (method, path)
    codes = spec["components"]["schemas"]["RefusalCode"]["enum"]
    assert set(codes) == {c.value for c in RefusalCode}


def test_published_contract_snapshot_matches_the_running_app(client: TestClient):
    """docs/contracts/chart-api-v1.openapi.json is the published contract; it must not drift silently."""
    spec = client.get("/openapi.json").json()
    current = {p: ops for p, ops in spec["paths"].items() if p.startswith("/v1/")}
    published = json.loads((REPO / "docs" / "contracts" / "chart-api-v1.openapi.json").read_text(encoding="utf-8"))
    assert published["x-contract-version"] == CONTRACT_VERSION
    assert sorted(published["paths"]) == sorted(current), "regenerate with: python -m services.chart_api.export_v1_contract"
    for path, ops in current.items():
        assert sorted(published["paths"][path]) == sorted(ops), path


def test_engine_failure_is_isolated_as_a_typed_503(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    from services.chart_api import engine_bridge
    from services.chart_api.v1 import router as v1_router

    broken = engine_bridge.EngineBridge()
    monkeypatch.setenv("CHART_NODE_BIN", "/nonexistent/node")
    monkeypatch.setattr(v1_router, "get_engine", lambda: broken)
    refusal(client.get("/v1/instruments"), RefusalCode.ENGINE_UNAVAILABLE, 503)
    # The service itself stays up.
    assert client.get("/health").status_code == 200


def test_a_hung_engine_times_out_and_recovers():
    from services.chart_api.engine_bridge import EngineBridge, EngineUnavailable

    bridge = EngineBridge(timeout=0.001)
    with pytest.raises(EngineUnavailable):
        bridge.call("meta")
    bridge.timeout = 30
    assert bridge.call("meta")["engine"] == "@radar/chart-core"
    bridge.close()


def test_construction_catalog_and_build(client: TestClient):
    cat = client.get("/v1/constructions").json()
    ids = {c["id"] for c in cat["constructions"]}
    assert ids >= {"heikin-ashi", "renko", "range", "kagi", "point-and-figure", "line-break", "volume-bars", "tick-bars", "second-bars"}
    bars = client.get("/v1/bars", params={"instrument": "FOREX:XAUUSD", "timeframe": "1h", "from": "2026-12-14", "to": "2026-12-18", "start_price": 2000}).json()["bars"]
    r = client.post("/v1/constructions/range", json={"bars": bars, "params": {"rangeSize": 10}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["trust"] == "SYNTHETIC_OR_PAPER" and body["count"] == len(body["data"]) > 0
    assert body["declaration"]["formingLast"] is True
    renko = client.post("/v1/constructions/renko", json={"bars": bars, "params": {"boxMode": "atr", "atrPeriod": 14}}).json()
    assert renko["extra"]["warmUp"] == 14 and renko["extra"]["brickSize"] > 0


def test_construction_refusals_are_typed(client: TestClient):
    bars = [{"time": 1_700_000_000_000 + i * 60_000, "open": 10, "high": 11, "low": 9, "close": 10 + (i % 3), "volume": 5} for i in range(30)]
    refusal(client.post("/v1/constructions/tick-bars", json={"bars": bars, "params": {"ticksPerBar": 5}}), RefusalCode.INPUT_UNAVAILABLE, 422)
    refusal(client.post("/v1/constructions/renko", json={"bars": bars, "params": {"brickSize": -1}}), RefusalCode.PARAM_OUT_OF_BOUNDS, 422)
    refusal(client.post("/v1/constructions/nope", json={"bars": bars}), RefusalCode.UNKNOWN_CONSTRUCTION, 404)
    refusal(client.post("/v1/constructions/range", json={"bars": bars, "params": {"rangeSize": 1}, "input_trust": "HISTORICAL"}), RefusalCode.INVALID_INPUT, 422)
    unsorted = list(reversed(bars))
    refusal(client.post("/v1/constructions/range", json={"bars": unsorted, "params": {"rangeSize": 1}}), RefusalCode.INVALID_INPUT, 422)
