"""/v1/alerts and /v1/screener over the real engine."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app
from services.quant.signal_api import reset_alert_engine_for_tests

KEY = "signals-author-key-0123456789"
DAY = 86_400_000


@pytest.fixture()
def client(monkeypatch, tmp_path) -> TestClient:
    for name in ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE", "EXTERNAL_NOTIFICATIONS_ENABLED"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CHART_API_KEY", KEY)
    monkeypatch.setenv("CHART_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CHART_RATE_LIMIT_PER_MINUTE", "100000")
    monkeypatch.setenv("CHART_RATE_LIMIT_BURST", "100000")
    reset_alert_engine_for_tests()
    yield TestClient(create_app(include_routers=False), headers={"X-API-Key": KEY})
    reset_alert_engine_for_tests()


def series(closes, t0=1_760_000_000_000):
    return [{"time": t0 + i * DAY, "open": c, "high": c + 1, "low": c - 1, "close": c, "volume": 1000} for i, c in enumerate(closes)]


def test_price_alert_fires_once_on_a_crossing_and_never_duplicates(client, tmp_path):
    a = client.post("/v1/alerts", json={"instrument": "IR_TSE:FOLD", "kind": "price", "params": {"level": 105, "direction": "up"},
                                        "channels": ["in_app", "telegram"]})
    assert a.status_code == 201, a.text
    rid = a.json()["id"]
    base = series([100, 101, 102])
    r0 = client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"IR_TSE:FOLD": base}}).json()
    assert r0["events"] == []  # arming pass: nothing before creation can fire
    grown = series([100, 101, 102, 104, 106, 107])
    r1 = client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"IR_TSE:FOLD": grown}}).json()
    (ev,) = r1["events"]
    assert ev["event"] == "cross_up" and ev["bar_index"] == 4
    assert ev["delivery"] == [{"channel": "in_app", "state": "delivered"}, {"channel": "telegram", "state": "blocked_by_gate", "gate": "EXTERNAL_NOTIFICATIONS_ENABLED"}]
    again = client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"IR_TSE:FOLD": grown}}).json()
    assert again["events"] == [] and client.get(f"/v1/alerts/{rid}").json()["status"] == "fired"
    assert (tmp_path / "quant_alerts.json").exists()  # runtime state lives in the data dir
    assert client.get("/v1/alerts/inbox").json()["count"] == 1


def test_level_already_beyond_at_arming_does_not_fire(client):
    rid = client.post("/v1/alerts", json={"instrument": "X", "kind": "price", "params": {"level": 100, "direction": "up"}}).json()["id"]
    client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"X": series([110, 111])}})
    r = client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"X": series([110, 111, 112, 113])}}).json()
    assert r["events"] == []


def test_every_trigger_with_cooldown_and_indicator_cross(client):
    rid = client.post("/v1/alerts", json={"instrument": "Y", "kind": "indicator", "trigger": "every", "cooldown_bars": 3,
                                          "params": {"indicator": {"id": "SMA", "params": {"period": 2}}, "other": "close", "direction": "any"}}).json()["id"]
    client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"Y": series([10, 10, 10])}})
    zig = series([10, 10, 10, 12, 9, 13, 8, 14, 7, 15, 6])
    ev = client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"Y": zig}}).json()["events"]
    idx = [e["bar_index"] for e in ev]
    assert idx and all(b - a > 3 for a, b in zip(idx, idx[1:]))
    hist = client.get(f"/v1/alerts/{rid}").json()["history"]
    assert any(h["action"] == "suppressed_cooldown" for h in hist)


def test_forming_bar_excluded_and_expiry(client):
    rid = client.post("/v1/alerts", json={"instrument": "Z", "kind": "pct_move", "params": {"pct": 5, "lookback": 1, "direction": "up"}}).json()["id"]
    client.post("/v1/alerts/evaluate", json={"ids": [rid], "bars": {"Z": series([100, 100])}})
    r = client.post("/v1/alerts/evaluate", json={"ids": [rid], "forming_last": True, "bars": {"Z": series([100, 100, 100, 110])}}).json()
    assert r["events"] == []  # +10% only on the forming bar
    exp = client.post("/v1/alerts", json={"instrument": "W", "kind": "price", "params": {"level": 50}, "expires_at": 1_760_000_000_000 + 2 * DAY}).json()["id"]
    client.post("/v1/alerts/evaluate", json={"ids": [exp], "bars": {"W": series([40, 41])}})
    client.post("/v1/alerts/evaluate", json={"ids": [exp], "bars": {"W": series([40, 41, 42, 60])}})
    assert client.get(f"/v1/alerts/{exp}").json()["status"] == "expired"


def test_alert_validation_and_auth(client):
    assert client.post("/v1/alerts", json={"instrument": "X", "kind": "price", "params": {}}).json()["error"]["code"] == "INVALID_INPUT"
    assert client.post("/v1/alerts", json={"instrument": "X", "kind": "price", "params": {"level": 1}}, headers={"X-API-Key": "nope-nope-nope-nope"}).status_code == 401
    assert client.delete("/v1/alerts/al-missing").status_code == 404


def test_screener_persian_rows_with_evidence(client):
    r = client.post("/v1/screener", json={"expression": "rsi(14) >= 0 and close > 0", "market": "IR_TSE"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["universe"] == body["matched"] > 0 and body["trust"] == "SYNTHETIC_OR_PAPER"
    row = body["rows"][0]
    assert any("\u0600" <= ch <= "\u06ff" for ch in row["symbol"]) and set(row["evidence"]) >= {"rsi_14", "pl"}
    some = client.post("/v1/screener", json={"expression": "close > sma(50)", "market": "IR_TSE", "sort_by": "change_pct"}).json()
    assert some["matched"] + some["rejected"] + len(some["not_evaluable"]) == some["universe"]
    assert "point-in-time" in some["semantics"]


def test_screener_refuses_fields_without_data_and_bad_syntax(client):
    r = client.post("/v1/screener", json={"expression": "buy_power > 2"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "INPUT_UNAVAILABLE"
    assert client.post("/v1/screener", json={"expression": "__import__('os')"}).json()["error"]["code"] == "INVALID_INPUT"
    warm = client.post("/v1/screener", json={"expression": "close > sma(300)", "market": "IR_IFB", "lookback_days": 60}).json()
    assert warm["matched"] == 0 and len(warm["not_evaluable"]) == warm["universe"]  # never a fabricated fallback value


def test_def_w3_004_price_alert_without_a_finite_level_is_refused_422(client):
    """DEF-W3-004: missing / null / non-finite / boolean levels never create an armed alert."""
    for params in ({"direction": "up"}, {"level": None, "direction": "up"}, {"level": "105", "direction": "up"}, {"level": True, "direction": "up"}):
        r = client.post("/v1/alerts", json={"instrument": "IR_TSE:FOLD", "kind": "price", "params": params})
        assert r.status_code == 422, (params, r.text)
        assert r.json()["error"]["code"] == "INVALID_INPUT"
    # JSON NaN / Infinity tokens (Python's json accepts them) are refused too
    for token in ("NaN", "Infinity", "-Infinity"):
        raw = '{"instrument": "IR_TSE:FOLD", "kind": "price", "params": {"level": %s, "direction": "up"}}' % token
        r = client.post("/v1/alerts", content=raw, headers={"Content-Type": "application/json"})
        assert r.status_code == 422, (token, r.text)
    r = client.post("/v1/alerts", json={"instrument": "IR_TSE:FOLD", "kind": "indicator", "params": {"indicator": {"id": "RSI", "params": {"period": 14}}, "level": None}})
    assert r.status_code == 422
    assert client.get("/v1/alerts").json()["alerts"] == []
