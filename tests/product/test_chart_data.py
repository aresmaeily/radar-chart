"""Runtime evidence that the standalone service serves real chart data."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))

from services.chart_api.app import create_app  # noqa: E402

SYMBOL = "فولاد"


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(create_app())


def test_chartpro_series_is_deterministic_and_labeled(client):
    first = client.get(f"/api/v10/chartpro/{SYMBOL}", params={"timeframe": "1D"}).json()
    second = client.get(f"/api/v10/chartpro/{SYMBOL}", params={"timeframe": "1D"}).json()

    assert first["trust_level"] in {"synthetic", "mixed"}
    assert first["ohlcv"] == second["ohlcv"], "seeded series must be byte-identical across calls"
    assert first["count"] == len(first["ohlcv"]) > 0

    bar = first["ohlcv"][0]
    assert {"time", "open", "high", "low", "close", "volume"} <= set(bar)
    assert bar["high"] >= max(bar["open"], bar["close"]) >= min(bar["open"], bar["close"]) >= bar["low"]


def test_v08_chart_envelope_carries_data_trust(client):
    body = client.get(f"/api/v08/chart/{SYMBOL}", params={"timeframe": "5m", "limit": 60}).json()
    assert body["trust_level"] == "synthetic"
    trust = body["data_trust"]
    assert trust["is_live"] is False
    assert trust["trust_level"] in {"synthetic", "mixed"}
    assert "stale_after_sec" in trust


@pytest.mark.parametrize(
    "derived_type,payload",
    [
        ("RENKO", {"type": "RENKO", "params": {"brick_size": 2.0}, "timeframe": "1D"}),
        ("RANGE", {"type": "RANGE", "params": {"range_size": 2.0}, "timeframe": "1D"}),
        ("KAGI", {"type": "KAGI", "params": {"reversal": 1.0}, "timeframe": "1D"}),
        ("PNF", {"type": "PNF", "params": {"box_size": 1.0, "reversal": 3}, "timeframe": "1D"}),
        ("LINEBREAK", {"type": "LINEBREAK", "params": {"line_count": 3}, "timeframe": "1D"}),
    ],
)
def test_derived_constructions_build_from_same_source(client, derived_type, payload):
    response = client.post(f"/api/v10/chartpro/{SYMBOL}/derived", json=payload)
    assert response.status_code == 200, response.text
    body = response.json()
    unit_key = "points" if derived_type == "KAGI" else "bars"
    assert body["source_count"] > 0
    assert body["labeling"]["method"] == f"DERIVED_{derived_type}"
    assert len(body[unit_key]) == body["derived_count"]
    assert body["trust_level"] in {"synthetic", "mixed"}


def test_indicator_endpoint_returns_aligned_series(client):
    body = client.get(f"/api/v10/chartpro/{SYMBOL}/indicators", params={"timeframe": "1D"}).json()
    assert body["count"] == len(body["ohlcv"])
    indicators = body["indicators"]
    assert indicators, "indicator block must not be empty"
    for name, series in indicators.items():
        if isinstance(series, dict):  # composite indicators (e.g. MACD) expose sub-lines
            assert series, f"{name} has no sub-series"
            for sub, values in series.items():
                assert len(values) == body["count"], f"{name}.{sub} not aligned to the time grid"
        else:
            assert len(series) == body["count"], f"{name} not aligned to the time grid"


def test_indicator_catalog_is_served(client):
    body = client.get("/api/v10/indicators").json()
    assert body, "catalog must not be empty"
    text = str(body)
    for required in ("ADX", "CCI", "WILLIAMS"):
        assert required.lower() in text.lower(), f"{required} missing from the catalog"


def test_unknown_timeframe_is_rejected_with_422(client):
    response = client.get(f"/api/v08/chart/{SYMBOL}", params={"timeframe": "7q"})
    assert response.status_code in {400, 422}
