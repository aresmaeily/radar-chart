# RADAR CHART — Performance Results (Agent 6, independent)

Measured 2026-12-12 on commit `2ca488f` (worktree agent6/qa-baseline). All targets are **PROVISIONAL**: the 40,000-bar < 2 s and 1,000-bar pan < 100 ms figures are not owner-approved and are reported against, never used as pass/fail.

## Environment
| Item | Value |
|---|---|
| Host | Linux 6.12.110+, **aarch64** (ARM Neoverse-V2), 2 vCPU, 7.8 GiB RAM, shared with 5 other agents running concurrently (noise source) |
| GPU | none; Chromium raster = ANGLE / SwiftShader (software) |
| Browser | Chromium 160.0.8195.19 headless-shell (Playwright 1.66.0, chromium-1259), viewport 1280×720 @1x |
| Node / Python | v22.23.5 / 3.12 |
| API server | uvicorn single worker, `RADAR_DATA_DIR` = temp dir, default (mock/synthetic) data source |
| Fixture | API: deterministic seeded synthetic bars. Render: seeded random walk (mulberry32, seed 20240501), 1-min spacing |
| Samples | 100 per measurement + 1 discarded warm-up (idle baseline: 50) |

## 1. API latency
### 1a. In-process (`scripts/bench_chart_api.py --samples 100`, TestClient, no network)
`GET /api/v10/chartpro/فولاد?timeframe=1D&limit=3000` — **server caps at 1000 bars returned** (requested 3000).

| p50 | p95 | min | max | mean (ms) |
|---|---|---|---|---|
| 6.83 | 7.16 | 6.64 | 7.37 | 6.87 |

Evidence: `docs/benchmark/evidence/api-latency-3000.json`.

### 1b. Over HTTP loopback (`scripts/perf/api_http_bench.py --samples 100`, real uvicorn, new connection per request)
| Endpoint | bytes | p50 | p95 | min | max | mean (ms) |
|---|---|---|---|---|---|---|
| `/health` | 296 | 0.352 | 0.821 | 0.272 | 1.181 | 0.463 |
| `/governance` | 585 | 0.294 | 0.381 | 0.267 | 0.700 | 0.309 |
| `/api/v10/chartpro/TEST?timeframe=1h&limit=1000` | 97,793 | 5.817 | 6.026 | 5.592 | 6.190 | 5.821 |
| `/api/v10/indicators` | 7,366 | 0.776 | 1.000 | 0.696 | 1.616 | 0.812 |

Evidence: `docs/benchmark/evidence/api-http-latency.json`.

## 2. Rendering — LIBRARY-ONLY
**Label: library-only.** The RADAR CHART web app cannot render at 2ca488f (DEF-A6-001, `this.chart.addSeries is not a function`), so app-level render time is **not measurable**. These numbers time the vendored Lightweight Charts v4.2.0 directly (`scripts/perf/render-bench.mjs`): `createChart + addCandlestickSeries + setData + two requestAnimationFrame` (i.e. until the first painted frame containing the data). They are an upper bound on what the app could reach with this library; app overhead (indicators, volume series, drawings, multi-chart) is excluded.

| Bars | render p50 | p95 | min | max | mean (ms) | JS heap after run |
|---|---|---|---|---|---|---|
| 1,000 | 32.05 | 35.42 | 20.10 | 42.90 | 31.72 | 16.3 MB |
| 10,000 | 49.25 | 87.57 | 27.50 | 125.10 | 50.95 | 23.4 MB |
| 40,000 | 118.30 | 218.13 | 85.20 | 296.30 | 131.85 | 527.4 MB |

Pan / zoom frame time (programmatic `scrollToPosition` / `setVisibleLogicalRange`, then two rAFs; 100 steps):

| Bars | pan p50 / p95 / max | zoom p50 / p95 / max | idle double-rAF p50 / p95 (floor) |
|---|---|---|---|
| 1,000 | 33.3 / 33.82 / 38.0 | 33.4 / 35.61 / 37.1 | 33.3 / 33.9 |
| 10,000 | 33.3 / 37.3 / 40.3 | 33.3 / 37.5 / 42.6 | 33.3 / 35.58 |
| 40,000 | 33.3 / 34.6 / 35.4 | 33.3 / 33.83 / 39.6 | 33.3 / 33.46 |

Interpretation (careful): the double-rAF method cannot resolve below two vsync intervals (≈33.3 ms at 60 Hz), and pan/zoom sit on that floor — i.e. **no pan/zoom step at any size cost more than one extra frame (max 42.6 ms)**. True per-frame CPU cost is below the method's resolution. Provisional targets: 40k bars first paint p95 218 ms vs 2 s provisional; 1k-bar pan max 38 ms vs 100 ms provisional — both inside, library-only.

Observation (Unverified cause): JS heap after 101 create/remove cycles of a 40k-bar chart was 527 MB vs 23 MB at 10k; no forced GC was run, so this is not yet evidence of a leak. Follow-up: rerun with `--js-flags=--expose-gc` and `gc()` between cycles.

Evidence: `docs/benchmark/evidence/render-library-only-{1k,10k,40k}.json`.

## 3. Not measured (with reason)
| D20 item | Status | Reason |
|---|---|---|
| App initial load, app chart render, multi-chart workload, replay frame time | Blocked | DEF-A6-001: app renders nothing |
| Indicator computation in browser | Not measured this run | chart-core indicators measurable in Node; next run |
| Memory growth (app) | Blocked | DEF-A6-001 |
| Import/export | Not measured | no export path in web app |
| Startup and recovery | Not measured | |
| Android / Windows | Blocked | no builds, no devices/host |

## Reproduce
```
e2e/serve.sh start                                   # uvicorn :46765 (RADAR_DATA_DIR=tmp) + static dist :46173
RADAR_DATA_DIR=/tmp/x .venv/bin/python scripts/bench_chart_api.py --samples 100 --out docs/benchmark/evidence/api-latency-3000.json
python3 scripts/perf/api_http_bench.py --samples 100 --out docs/benchmark/evidence/api-http-latency.json
node scripts/perf/render-bench.mjs --bars 1000 --samples 100 --out docs/benchmark/evidence/render-library-only-1k.json   # likewise 10000, 40000
e2e/serve.sh stop
```
