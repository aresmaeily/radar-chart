"""SEC-005 (Medium): request bodies larger than the configured limit get 413
before the application parses them."""

from __future__ import annotations

import asyncio
import json

from tests.security.conftest import BARS


def big_bars(n):
    return [{"time": 1_700_000_000 + i * 60, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 1} for i in range(n)]


def test_sec005_exact_repro_a_10mb_analysis_body_is_413(client):
    r = client.post("/api/v10/chart/analysis", json={"symbol": "TEST", "timeframe": "1m", "bars": big_bars(120_000)})
    assert r.status_code == 413
    assert r.json()["detail"]["code"] == "PAYLOAD_TOO_LARGE"


def test_the_default_limit_is_one_megabyte(client):
    from services.chart_api.security_middleware import max_body_bytes

    assert max_body_bytes() == 1_048_576
    small = client.post("/api/v10/chart/analysis", json={"symbol": "TEST", "timeframe": "1m", "bars": BARS})
    assert small.status_code == 200


def test_the_limit_is_configurable(client, monkeypatch):
    monkeypatch.setenv("CHART_MAX_BODY_BYTES", "2048")
    body = json.dumps({"symbol": "TEST", "timeframe": "1m", "bars": big_bars(60)})
    assert len(body) > 2048
    r = client.post("/api/v10/chart/analysis", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 413


def _drive(chunks, headers):
    """Run the middleware directly with a hand-built ASGI receive stream."""
    from services.chart_api.security_middleware import BodyLimitMiddleware

    sent, reached = [], []

    async def app(scope, receive, send):
        reached.append(True)

    async def run():
        queue = list(chunks)

        async def receive():
            return {"type": "http.request", "body": queue.pop(0), "more_body": bool(queue)}

        async def send(msg):
            sent.append(msg)

        scope = {"type": "http", "method": "POST", "path": "/x", "headers": headers}
        await BodyLimitMiddleware(app)(scope, receive, send)

    asyncio.run(run())
    return sent, reached


def test_a_chunked_body_without_content_length_is_still_capped(monkeypatch):
    monkeypatch.setenv("CHART_MAX_BODY_BYTES", "4096")
    sent, reached = _drive([b"x" * 1000] * 6, [])
    assert sent[0]["status"] == 413 and not reached


def test_a_lying_content_length_cannot_smuggle_a_large_body(monkeypatch):
    monkeypatch.setenv("CHART_MAX_BODY_BYTES", "4096")
    sent, reached = _drive([b"x" * 3000, b"x" * 3000], [(b"content-length", b"100")])
    assert sent[0]["status"] == 413 and not reached


def test_a_body_under_the_limit_reaches_the_app(monkeypatch):
    monkeypatch.setenv("CHART_MAX_BODY_BYTES", "4096")
    sent, reached = _drive([b"x" * 1000, b"x" * 1000], [])
    assert reached == [True]
