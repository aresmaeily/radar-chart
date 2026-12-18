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

---

## Wave 3 rerun — 2026-12-16 on merged exec tip `0e96f27` (+ QA harness commits), same host class (aarch64, 2 CPU, SwiftShader)

Same method and scripts as wave 1 (§1a, §1b, §2); evidence files prefixed `wave3-`. Targets remain **PROVISIONAL**. Run-to-run noise on this shared sandbox is several ms; other agents' processes may have been running.

### API (same method)
| Measurement | Wave 1 (2ca488f) p50 / p95 ms | Wave 3 (0e96f27) p50 / p95 ms |
|---|---|---|
| In-process `GET /api/v10/chartpro/فولاد?timeframe=1D&limit=3000` (1 000 bars returned) | 6.83 / 7.16 | 7.62 / 8.00 |
| HTTP `/health` | 0.352 / 0.821 | 0.453 / 0.824 |
| HTTP `/governance` | 0.294 / 0.381 | 0.395 / 0.520 |
| HTTP bars TEST 1h limit 1000 (97.8 KB) | 5.817 / 6.026 | 6.742 / 7.038 |
| HTTP `/api/v10/indicators` | 0.776 / 1.000 | 1.090 / 1.502 |

Wave 3 is ~0.1–1 ms slower per request. Plausible cause (Unverified): wave 2 added four ASGI middlewares (security headers, body limit, rate limit, ops guard). Evidence: `docs/benchmark/evidence/wave3-api-latency-3000.json`, `wave3-api-http-latency.json`.

### Library-only render (same method, LWC 4.2.0)
| Bars | Wave 1 render p50 / p95 / max ms | Wave 3 render p50 / p95 / max ms | Pan p95 (w1 → w3) | Zoom p95 (w1 → w3) | JS heap after (w1 → w3) |
|---|---|---|---|---|---|
| 1 000 | 32.05 / 35.42 / 42.9 | 31.25 / 38.02 / 62.5 | 33.82 → 34.10 | 35.61 → 33.71 | 16.3 → 26.3 MB |
| 10 000 | 49.25 / 87.57 / 125.1 | 37.65 / 51.01 / 69.3 | 37.30 → 34.80 | 37.50 → 34.80 | 23.4 → 37.8 MB |
| 40 000 | 118.3 / 218.1 / 296.3 | 107.1 / 162.3 / 256.0 | 34.60 → 33.62 | 33.83 → 35.11 | 527.4 → 440.6 MB |

Unchanged library ⇒ differences are machine noise. Pan/zoom stay at the 2-vsync floor. Evidence: `wave3-render-library-only-{1k,10k,40k}.json`.

### NEW: app-level (now measurable — DEF-A6-001 resolved)
`scripts/perf/app-bench.mjs` (new): shipped build, fresh context per sample, 1 warm-up discarded. `boot_ready` = navigation → `radarApp` status `ready` + 2 rAF; `layout16` = click «16» → all 16 slots carry series ink (>20 saturated px each).

| Data source | n | boot_ready p50 / p95 ms | layout16 all painted p50 / p95 ms |
|---|---|---|---|
| In-page synthetic feed (`?source=synthetic`) | 20 | 347 / 363 | 505 / 546 |
| Real chart_api over loopback (`?api=…`) | 10 | 631 / 778 | 2 501 / 2 735 |

The API-mode 16-chart time includes duplicate `/v1/bars` requests (DEF-W3-007). Evidence: `wave3-app-synthetic.json`, `wave3-app-api.json`.

### Reproduce (wave 3)
```
RADAR_DATA_DIR=/tmp/x .venv/bin/python scripts/bench_chart_api.py --samples 100 --out docs/benchmark/evidence/wave3-api-latency-3000.json
python3 scripts/perf/api_http_bench.py --base http://127.0.0.1:<api> --samples 100 --out docs/benchmark/evidence/wave3-api-http-latency.json
node scripts/perf/render-bench.mjs --bars 1000 --samples 100 --out docs/benchmark/evidence/wave3-render-library-only-1k.json   # likewise 10000, 40000
node scripts/perf/app-bench.mjs --url "http://127.0.0.1:<web>/index.html?source=synthetic" --samples 20 --out docs/benchmark/evidence/wave3-app-synthetic.json
node scripts/perf/app-bench.mjs --url "http://127.0.0.1:<web>/index.html?api=<api-origin>" --samples 10 --out docs/benchmark/evidence/wave3-app-api.json   # web build needs RADAR_CSP_CONNECT_SRC=<api-origin>, API needs CHART_CORS_ORIGINS=<web-origin>
```
Still not measured: replay frame time under 16 charts (only functional check), Windows/Android on target hardware (no host/device), memory growth with forced GC.


## Wave 4 run — 2026-12-17 (EXECUTION ORDER item 9, D24)

Harness `scripts/perf/run-wave4.sh` (agent6 commit 5cdcbf2). Raw JSON + logs: `docs/benchmark/evidence/wave4/`. Times in ms. **All thresholds PROVISIONAL** (H-03 open). Not Windows/Android acceptance: Linux aarch64, headless Chromium + SwiftShader, no GPU.

**Noise warning:** load average 5.6–15 on 2 CPUs during the run (parallel test runs). Figures are ~2–3× slower than the wave-3 rerun; a quiet-host rerun is still owed.

| Family | Case | n | p50 | p95 | min | max | mean |
|---|---|---|---|---|---|---|---|
| F1 API in-process | chartpro 1D limit 3000 (1000 returned) | 100 | 20.12 | 34.81 | 7.5 | 46.66 | 21.71 |
| F2 API HTTP | /health | 100 | 0.896 | 4.503 | 0.659 | 6.455 | 1.443 |
| F2 API HTTP | /governance | 100 | 1.374 | 5.259 | 0.727 | 6.216 | 2.071 |
| F2 API HTTP | /api/v10/chartpro/TEST?timeframe=1h&limit=1000 | 100 | 14.778 | 17.685 | 6.72 | 20.32 | 14.16 |
| F2 API HTTP | /api/v10/indicators | 100 | 4.807 | 8.593 | 1.674 | 12.093 | 5.055 |
| F3 library render | 1000 bars render_ms | 100 | 51.75 | 97.88 | 22.7 | 137.3 | 54.33 |
| F3 library render | 1000 bars pan_frame_ms | 100 | 33.45 | 38.14 | 13.5 | 68.6 | 33.95 |
| F3 library render | 1000 bars zoom_frame_ms | 100 | 33.3 | 38.67 | 19.7 | 48.5 | 33.21 |
| F3 library render | 1000 bars idle_double_raf_ms | 50 | 33.3 | 36.22 | 29.5 | 38.2 | 33.29 |
| F3 library render | 10000 bars render_ms | 100 | 81.6 | 134.28 | 34.6 | 178.2 | 85.45 |
| F3 library render | 10000 bars pan_frame_ms | 100 | 33.4 | 48.09 | 14 | 61.1 | 34.5 |
| F3 library render | 10000 bars zoom_frame_ms | 100 | 38.3 | 60.71 | 22.5 | 87 | 39.99 |
| F3 library render | 10000 bars idle_double_raf_ms | 50 | 33.3 | 36.45 | 27.3 | 38.6 | 33.36 |
| F3 library render | 40000 bars render_ms | 100 | 329.55 | 533.23 | 144.1 | 642.2 | 341.47 |
| F3 library render | 40000 bars pan_frame_ms | 100 | 36 | 53.37 | 19.1 | 208.4 | 39.27 |
| F3 library render | 40000 bars zoom_frame_ms | 100 | 42.45 | 58.37 | 22.2 | 88 | 43.2 |
| F3 library render | 40000 bars idle_double_raf_ms | 50 | 33.3 | 37.31 | 24.8 | 38 | 33.18 |
| F4 app synthetic | boot_ready_ms | 100 | 981 | 1605.8 | 432 | 1882 | 994.5 |
| F4 app synthetic | layout16_all_painted_ms | 100 | 1595.5 | 2754.6 | 643 | 3227 | 1616 |
| F5 app via API | boot_ready_ms | 100 | 2585.5 | 3255.1 | 736 | 3919 | 2545.4 |
| F5 app via API | layout16_all_painted_ms | 100 | 5104 | 7078.5 | 1690 | 8170 | 5120.1 |
| App interaction | render40k import_to_paint_ms | 100 | 1983.55 | 2936.02 | 605.1 | 3341.7 | 1912.76 |
| App interaction | render40k full_range_repaint_ms | 100 | 298.15 | 512.38 | 52.1 | 604 | 293.83 |
| App interaction | pan1k input_to_next_frame_ms | 300 | 18.8 | 28.13 | 10.2 | 48.9 | 20.11 |
| App interaction | pan1k idle_double_raf_ms | 100 | 33.35 | 34.42 | 16.7 | 36.2 | 33.16 |

PROVISIONAL targets from the order (not owner-approved): 40,000 bars < 2 s → library render p50 329.55 / p95 533.23 (meets); in-app CSV import→painted p95 2936.02 (exceeds 2 s under this load). 1,000-bar pan < 100 ms → real-drag input-to-next-frame p95 28.13 (meets).

Environment record:

```
Linux (none) 6.12.110+ #2 SMP Thu Sep 17 16:53:02 UTC 2026 aarch64 GNU/Linux
2
Architecture:                            aarch64
Model name:                              Neoverse-V2
               total        used        free      shared  buff/cache   available
Mem:            7945        3624        3994        2578        3104        4321
Swap:              0           0           0
v22.23.5
Python 3.12.16
 21:02:36 up 31 min,  0 users,  load average: 5.62, 7.84, 5.95
 21:34:29 up  1:03,  0 users,  load average: 11.75, 15.00, 14.25
```
