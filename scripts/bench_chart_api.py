#!/usr/bin/env python3
"""Latency harness for the chart API.

Every number this script prints is only meaningful together with the
environment block it records. It reports p50/p95 over a fixed sample count and
never phrases the result as a pass/fail against an owner threshold, because the
40,000-bar / 2 s and 1,000-bar pan / 100 ms figures in the build order are
provisional and not yet owner-approved acceptance criteria.
"""

from __future__ import annotations

import argparse
import json
import platform
import statistics
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT))


def cpu_model() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or "unknown"


def mem_gib() -> str:
    try:
        for line in Path("/proc/meminfo").read_text().splitlines():
            if line.startswith("MemTotal"):
                return f"{int(line.split()[1]) / 1048576:.1f} GiB"
    except OSError:
        pass
    return "unknown"


def percentile(values: list[float], p: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    k = (len(ordered) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(ordered) - 1)
    return round(ordered[lo] + (ordered[hi] - ordered[lo]) * (k - lo), 2)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", type=int, default=100)
    ap.add_argument("--symbol", default="فولاد")
    ap.add_argument("--bars", type=int, default=3000)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    from fastapi.testclient import TestClient

    from services.chart_api.app import create_app

    client = TestClient(create_app())
    path = f"/api/v10/chartpro/{args.symbol}"
    params = {"timeframe": "1D", "limit": args.bars}

    client.get(path, params=params)  # warm-up, discarded

    latencies = []
    counts = []
    for _ in range(args.samples):
        start = time.perf_counter()
        response = client.get(path, params=params)
        latencies.append((time.perf_counter() - start) * 1000.0)
        response.raise_for_status()
        counts.append(response.json()["count"])

    report = {
        "endpoint": path,
        "params": params,
        "samples": args.samples,
        "bars_returned": max(counts),
        "bars_requested": args.bars,
        "latency_ms": {
            "p50": percentile(latencies, 0.50),
            "p95": percentile(latencies, 0.95),
            "min": round(min(latencies), 2),
            "max": round(max(latencies), 2),
            "mean": round(statistics.fmean(latencies), 2),
        },
        "environment": {
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "os": f"{platform.system()} {platform.release()}",
            "os_version": platform.version(),
            "cpu": cpu_model(),
            "cpu_count": platform.machine() and __import__("os").cpu_count(),
            "ram": mem_gib(),
            "python": platform.python_version(),
            "runtime": "uvicorn/starlette TestClient (in-process ASGI, no network)",
            "fixture": "deterministic seeded generator (DATA_SOURCE=mock)",
            "gpu": "not used",
            "method": "perf_counter around a full request/response cycle; p50/p95 over samples after one warm-up",
        },
        "threshold_status": "PROVISIONAL — the build order's 40,000 bars < 2 s and 1,000-bar pan < 100 ms targets are not owner-approved acceptance criteria",
    }

    text = json.dumps(report, indent=2, ensure_ascii=False)
    print(text)
    if args.out:
        Path(args.out).write_text(text + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
