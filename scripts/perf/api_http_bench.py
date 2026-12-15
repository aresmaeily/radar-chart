#!/usr/bin/env python3
"""Over-the-wire chart_api latency (Agent 6). Complements scripts/bench_chart_api.py
(in-process TestClient) by timing real HTTP to a running uvicorn.

Usage: python scripts/perf/api_http_bench.py --base http://127.0.0.1:46765 --samples 100
One warm-up request per endpoint is discarded. Targets are PROVISIONAL; this
script reports numbers only, never pass/fail.
"""
from __future__ import annotations

import argparse, json, platform, statistics, time, urllib.request

ENDPOINTS = [
    ("health", "/health"),
    ("governance", "/governance"),
    ("bars_TEST_1h_limit1000", "/api/v10/chartpro/TEST?timeframe=1h&limit=1000"),
    ("indicators_catalog", "/api/v10/indicators"),
]


def pct(v, p):
    s = sorted(v); k = (len(s) - 1) * p; lo = int(k); hi = min(lo + 1, len(s) - 1)
    return round(s[lo] + (s[hi] - s[lo]) * (k - lo), 3)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:46765")
    ap.add_argument("--samples", type=int, default=100)
    ap.add_argument("--out")
    a = ap.parse_args()
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    out = {"base": a.base, "samples": a.samples, "results": {}, "environment": {
        "machine": platform.machine(), "python": platform.python_version(), "os": f"{platform.system()} {platform.release()}",
        "transport": "HTTP/1.1 loopback, urllib, new connection per request", "server": "uvicorn single worker, RADAR_DATA_DIR=tmp",
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}}
    for name, path in ENDPOINTS:
        opener.open(a.base + path, timeout=30).read()  # warm-up, discarded
        lat = []; size = 0
        for _ in range(a.samples):
            t = time.perf_counter(); body = opener.open(a.base + path, timeout=30).read(); lat.append((time.perf_counter() - t) * 1000)
            size = len(body)
        out["results"][name] = {"path": path, "bytes": size, "p50_ms": pct(lat, .5), "p95_ms": pct(lat, .95),
                                "min_ms": round(min(lat), 3), "max_ms": round(max(lat), 3), "mean_ms": round(statistics.fmean(lat), 3)}
    text = json.dumps(out, indent=2); print(text)
    if a.out:
        open(a.out, "w").write(text + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
