"""/v1/indicators: catalog, spec and compute over the real engine (no stubs)."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app


@pytest.fixture()
def client() -> TestClient:
    return TestClient(create_app(include_routers=False))


SRC = {"instrument": "IR_TSE:FOLD", "timeframe": "1h", "from": "2026-12-12", "to": "2026-12-23"}


def test_catalog_lists_at_least_sixty_implemented_specs(client):
    body = client.get("/v1/indicators").json()
    assert body["implemented"] >= 60 and body["owner_gated"] == 1
    ids = {s["id"] for s in body["specs"]}
    assert {"OBV", "VWAP", "AD", "ADL", "NEW_HIGH_RATE", "ICHIMOKU", "VOLUME_PROFILE", "PIVOTS", "ZIGZAG"} <= ids
    vol = client.get("/v1/indicators", params={"category": "volume"}).json()
    assert vol["count"] < body["count"] and all(s["category"] == "volume" for s in vol["specs"])
    spec = client.get("/v1/indicators/SUPERTREND").json()
    assert spec["warmup"]["barsAtDefaults"] == 9 and spec["lookAhead"] is False


def test_session_vwap_on_server_generated_tse_bars(client):
    r = client.post("/v1/indicators/VWAP/compute", json={"source": SRC, "params": {"anchor": "session", "calendarId": "IR_TSE"}})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["trust"] == "SYNTHETIC_OR_PAPER" and body["count"] == len(body["times"]) == len(body["outputs"]["VWAP"]) > 0
    assert body["declaration"]["repaint"].startswith("session-reset")


def test_volume_profile_returns_poc_vah_val(client):
    bars = client.get("/v1/bars", params={"instrument": "FOREX:EURUSD", "timeframe": "1h", "from": "2026-12-14", "to": "2026-12-18", "start_price": 1.1}).json()["bars"]
    r = client.post("/v1/indicators/VOLUME_PROFILE/compute", json={"bars": bars, "params": {"rows": 20, "range": "visible", "from": 10, "to": 60}})
    p = r.json()["outputs"]["profile"]
    assert p["val"] <= p["poc"] <= p["vah"] and len(p["rows"]) == 20


def test_typed_refusals(client):
    bar = {"time": 1, "open": 1, "high": 1, "low": 1, "close": 1}
    def code(resp):
        return resp.status_code, resp.json()["error"]["code"]
    assert code(client.post("/v1/indicators/SMA/compute", json={"bars": [bar], "params": {"period": 0}})) == (422, "PARAM_OUT_OF_BOUNDS")
    assert code(client.post("/v1/indicators/OBV/compute", json={"bars": [bar]})) == (422, "INPUT_UNAVAILABLE")
    assert code(client.post("/v1/indicators/NOPE/compute", json={"bars": []})) == (404, "UNKNOWN_INDICATOR")
    assert code(client.post("/v1/indicators/SUPPLY_DEMAND_HAGHIGHI/compute", json={"source": SRC})) == (422, "INPUT_UNAVAILABLE")
    assert code(client.post("/v1/indicators/ADL/compute", json={"bars": []})) == (422, "INPUT_UNAVAILABLE")
    ok = client.post("/v1/indicators/ADL", json={"bars": [], "series": {"advances": [3, 4], "declines": [1, 6]}}).json()
    assert ok["outputs"]["ADL"] == [2, 0]
