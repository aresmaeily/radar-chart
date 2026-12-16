"""D16 custom columns over /v1/screener with the real Node engine (no fake provider)."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app

KEY = "screener-cols-author-key-0123456789"


@pytest.fixture()
def client(monkeypatch, tmp_path) -> TestClient:
    for name in ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("CHART_API_KEY", KEY)
    monkeypatch.setenv("CHART_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CHART_RATE_LIMIT_PER_MINUTE", "100000")
    monkeypatch.setenv("CHART_RATE_LIMIT_BURST", "100000")
    return TestClient(create_app(include_routers=False), headers={"X-API-Key": KEY})


COLS = [
    {"name": "rsi14", "label": "RSI ۱۴", "expr": "RSI(14)", "type": "number", "decimals": 1},
    {"name": "sma_ratio", "expr": "SMA(50)/close", "type": "number", "decimals": 4},
    {"name": "ema_gap", "expr": "(close - ema(20)) / close * 100", "type": "percent", "decimals": 2},
    {"name": "chg5", "expr": "change_pct(5)", "type": "percent", "decimals": 2},
    {"name": "vavg", "expr": "avg_volume(20)", "type": "number", "decimals": 0},
    {"name": "atr_pct", "expr": "atr(14) / close * 100", "type": "percent", "decimals": 3},
    {"name": "trend", "expr": "close > sma(50) and adx(14) > 0", "type": "bool"},
    {"name": "sym", "expr": "symbol", "type": "text"},
]


def test_fields_publishes_column_catalog(client):
    body = client.get("/v1/screener/fields").json()
    cat = body["columns"]
    assert cat["max_columns"] == 10 and cat["max_expr_len"] == 160 and cat["types"] == ["number", "percent", "bool", "text"]
    assert {"sma", "ema", "rsi", "atr", "adx", "cci", "williams_r", "high", "low", "avg_volume", "change_pct"} == set(cat["functions"])


def test_real_engine_columns_typed_fixed_decimals_and_filter_on_column(client):
    r = client.post("/v1/screener", json={"expression": "rsi14 >= 0 and sma_ratio > 0", "market": "IR_TSE", "columns": COLS, "sort_by": "rsi14"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["column_refs"] == ["rsi14", "sma_ratio"] and [c["name"] for c in body["columns"]] == [c["name"] for c in COLS]
    assert body["matched"] == body["universe"] > 0 and body["trust"] == "SYNTHETIC_OR_PAPER"
    for row in body["rows"]:
        c = row["columns"]
        assert 0 <= c["rsi14"]["value"] <= 100 and len(c["rsi14"]["display"].split(".")[1]) == 1
        assert len(c["sma_ratio"]["display"].split(".")[1]) == 4
        assert c["chg5"]["display"].endswith("%") and c["atr_pct"]["display"].endswith("%")
        assert isinstance(c["trend"]["value"], bool) and c["trend"]["display"] in ("true", "false")
        assert c["sym"]["value"] == row["symbol"]
    vals = [row["columns"]["rsi14"]["value"] for row in body["rows"]]
    assert vals == sorted(vals, reverse=True)
    for a, b in zip(body["rows"], body["rows"][1:]):  # ties broken by symbol
        if a["columns"]["rsi14"]["value"] == b["columns"]["rsi14"]["value"]:
            assert a["symbol"] <= b["symbol"]


def test_deterministic_across_requests(client):
    payload = {"expression": "close > 0", "market": "IR_TSE", "columns": COLS, "sort_by": "chg5", "descending": False}
    a, b = client.post("/v1/screener", json=payload).json(), client.post("/v1/screener", json=payload).json()
    dump = lambda x: json.dumps([[r["symbol"], r["columns"]] for r in x["rows"]], ensure_ascii=False, sort_keys=True)  # noqa: E731
    assert dump(a) == dump(b)


def test_insufficient_bars_explicit_null_not_zero(client):
    r = client.post("/v1/screener", json={"expression": "close > 0", "market": "IR_IFB", "lookback_days": 60,
                                          "columns": [{"name": "s200", "expr": "sma(200)"}, {"name": "r14", "expr": "rsi(14)"}]}).json()
    assert r["matched"] > 0
    for row in r["rows"]:
        cell = row["columns"]["s200"]
        assert cell["value"] is None and cell["display"] is None and "داده کافی نیست" in cell["reason"] and "200 کندل" in cell["reason"]
        assert row["columns"]["r14"]["value"] is not None
    filt = client.post("/v1/screener", json={"expression": "s200 > 0", "market": "IR_IFB", "lookback_days": 60,
                                             "columns": [{"name": "s200", "expr": "sma(200)"}]}).json()
    assert filt["matched"] == 0 and len(filt["not_evaluable"]) == filt["universe"]
    assert all("ستون «s200» مقدار ندارد" in x["reason"] for x in filt["not_evaluable"])


@pytest.mark.parametrize(
    ("columns", "status", "code", "rule"),
    [
        ([{"name": "x1", "expr": "macdx(3)"}], 422, "INVALID_INPUT", "UNKNOWN_FUNCTION"),
        ([{"name": "x1", "expr": "rsi(14, 2)"}], 422, "INVALID_INPUT", "ARITY"),
        ([{"name": "x1", "expr": "ema(999)"}], None, "PARAM_OUT_OF_BOUNDS", "PARAM_RANGE"),
        ([{"name": "close", "expr": "sma(5)"}], 422, "INVALID_INPUT", "NAME_COLLISION"),
        ([{"name": "aa", "expr": "close"}, {"name": "aa", "expr": "close"}], 422, "INVALID_INPUT", "NAME_COLLISION"),
        ([{"name": f"c{i}x", "expr": "close"} for i in range(11)], 422, "INVALID_INPUT", "TOO_MANY_COLUMNS"),
        ([{"name": "x1", "expr": "close*" * 40 + "1"}], 422, "INVALID_INPUT", "EXPR_TOO_LONG"),
        ([{"name": "x1", "expr": "symbol", "type": "percent"}], 422, "INVALID_INPUT", "TYPE_MISMATCH"),
    ],
)
def test_invalid_columns_refused_with_envelope(client, columns, status, code, rule):
    for path, body in (("/v1/screener", {"expression": "close > 0", "market": "IR_TSE", "columns": columns}),
                       ("/v1/screener/columns/validate", {"columns": columns})):
        r = client.post(path, json=body)
        assert r.status_code >= 400 and (status is None or r.status_code == status), r.text
        err = r.json()["error"]
        assert err["code"] == code and err["detail"]["rule"] == rule
        assert any("\u0600" <= ch <= "\u06ff" for ch in err["message"])


def test_validate_route_checks_filter_column_references(client):
    ok = client.post("/v1/screener/columns/validate", json={"columns": COLS[:2], "expression": "rsi14 < 30 and sma_ratio > 1"}).json()
    assert ok["ok"] is True and ok["column_refs"] == ["rsi14", "sma_ratio"]
    bad = client.post("/v1/screener/columns/validate", json={"columns": COLS[:1], "expression": "sma_ratio > 1"})
    assert bad.status_code == 422 and bad.json()["error"]["detail"] == {"rule": "UNKNOWN_FIELD_OR_COLUMN", "name": "sma_ratio"}


def test_sort_by_unknown_column_refused(client):
    r = client.post("/v1/screener", json={"expression": "close > 0", "market": "IR_TSE", "columns": COLS[:1], "sort_by": "gone"})
    assert r.status_code == 422 and r.json()["error"]["detail"]["rule"] == "SORT_UNKNOWN"
