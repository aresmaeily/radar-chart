"""Rate limiting (token bucket per key/IP on mutating and AI routes), security
headers on API responses, strict CORS, and the web build's CSP."""

from __future__ import annotations

import base64
import hashlib
import re
import subprocess
from pathlib import Path

import pytest

from tests.security.conftest import BARS, h

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture()
def tight(monkeypatch):
    monkeypatch.setenv("CHART_RATE_LIMIT_PER_MINUTE", "60")
    monkeypatch.setenv("CHART_RATE_LIMIT_BURST", "3")
    from services.chart_api.rate_limit import reset_buckets

    reset_buckets()


def analysis(client, headers=None):
    return client.post("/api/v10/chart/analysis", json={"symbol": "T", "timeframe": "1D", "bars": BARS[:5]}, headers=headers or {})


def test_mutating_and_ai_routes_are_rate_limited_per_caller(client, tight):
    codes = [analysis(client).status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200]
    assert codes[3] == 429
    r = analysis(client)
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) >= 1
    assert r.json()["detail"]["code"] == "RATE_LIMITED"


def test_the_v1_ai_router_is_rate_limited(client, tight):
    codes = [client.post("/v1/ai/analyze", json={}).status_code for _ in range(5)]
    assert 429 in codes and codes[0] != 429


def test_buckets_are_per_api_key(client, tight, principals):
    for _ in range(3):
        analysis(client, h("alice"))
    assert analysis(client, h("alice")).status_code == 429
    assert analysis(client, h("rita")).status_code == 200, "another key has its own bucket"


def test_unknown_keys_share_the_ip_bucket(client, tight):
    for i in range(3):
        analysis(client, {"X-API-Key": f"random-key-number-{i:04d}-xxxxxx"})
    assert analysis(client, {"X-API-Key": "yet-another-random-key-xxxxx"}).status_code == 429, "rotating junk keys must not mint fresh buckets"


def test_reads_are_not_rate_limited(client, tight):
    assert all(client.get("/health").status_code == 200 for _ in range(10))


def test_the_bucket_refills(tight):
    from services.chart_api.rate_limit import TokenBucket

    bucket = TokenBucket(capacity=2, refill_per_second=1.0, now=0.0)
    assert bucket.take(0.0) and bucket.take(0.0) and not bucket.take(0.0)
    assert bucket.take(1.01)


def test_security_headers_on_api_responses(client):
    r = client.get("/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["Referrer-Policy"] == "no-referrer"
    assert r.headers["X-Frame-Options"] == "DENY"
    csp = r.headers["Content-Security-Policy"]
    assert "default-src 'none'" in csp and "frame-ancestors 'none'" in csp
    assert "unsafe-inline" not in csp


def test_error_responses_carry_the_headers_too(client):
    r = client.post("/api/v10/chart/lifecycle", json={"strategy_id": "x", "author": "y"})
    assert r.status_code == 503
    assert r.headers["X-Content-Type-Options"] == "nosniff" and "Content-Security-Policy" in r.headers


def test_cors_stays_strict(client):
    r = client.options("/health", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in {k.lower() for k in r.headers}
    ok = client.options("/health", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"})
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:5173"
    assert ok.headers.get("access-control-allow-credentials") is None


def test_cors_wildcard_is_refused_by_configuration(monkeypatch):
    monkeypatch.setenv("CHART_CORS_ORIGINS", "*")
    from services.chart_api.app import create_app

    with pytest.raises(RuntimeError, match="CORS"):
        create_app(include_routers=False)


def test_the_web_build_has_a_hash_based_csp_without_unsafe_inline(tmp_path):
    out = tmp_path / "dist"
    script = f"import('{REPO / 'apps/web/build.mjs'}').then(m => m.build({{ dist: {str(out)!r}, quiet: true }}))"
    subprocess.run(["node", "--input-type=module", "-e", script], check=True, cwd=REPO, timeout=60)
    html = (out / "index.html").read_text(encoding="utf-8")
    meta = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', html)
    assert meta, "built index.html must carry a CSP meta tag"
    csp = meta.group(1)
    assert "'unsafe-inline'" not in csp and "'unsafe-eval'" not in csp
    assert "default-src 'self'" in csp and "object-src 'none'" in csp
    inline = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S)
    assert inline, "the app's bootstrap module is inline"
    for body in inline:
        digest = base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode()
        assert f"'sha256-{digest}'" in csp, "every inline script must be allowed by its exact hash"
    assert '<meta name="referrer" content="no-referrer"' in html
