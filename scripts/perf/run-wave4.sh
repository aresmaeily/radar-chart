#!/usr/bin/env bash
# Wave-4 D24 performance rerun (Agent 6): all five families from
# docs/benchmark/PERFORMANCE_RESULTS.md + the separate app-level 40k render and
# 1k-bar pan cases. >=100 samples per case. Raw JSON -> docs/benchmark/evidence/wave4/.
# Ports: web 4745 (E2E_PORT), API 4746. Thresholds stay PROVISIONAL.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"; cd "$REPO"
OUT=docs/benchmark/evidence/wave4; mkdir -p "$OUT"
WEB_PORT="${E2E_PORT:-4745}"; API_PORT="${PERF_API_PORT:-4746}"
TMP="$(mktemp -d /tmp/radar-perf-w4.XXXX)"; PY="$REPO/.venv/bin/python"
log() { echo "[$(date -u +%H:%M:%S)] $*"; }
log "env"; { uname -a; nproc; lscpu | grep -E 'Model name|Architecture'; free -m; node --version; "$PY" --version; uptime; } > "$OUT/host.txt" 2>&1

log "F1 API in-process"
RADAR_DATA_DIR="$TMP/f1" CHART_LIFECYCLE_DB="$TMP/f1.sqlite" "$PY" scripts/bench_chart_api.py --samples 100 --out "$OUT/f1-api-inprocess-3000.json" > "$TMP/f1.log" 2>&1; log "F1 rc=$?"

log "start API :$API_PORT"
(cd e2e && node --input-type=module -e "import {E2E_PRINCIPALS} from './specs/auth.js'; process.stdout.write(JSON.stringify(E2E_PRINCIPALS))" > "$TMP/principals.json")
mkdir -p "$TMP/api"
RADAR_DATA_DIR="$TMP/api" CHART_LIFECYCLE_DB="$TMP/api/lc.sqlite" CHART_API_PRINCIPALS_FILE="$TMP/principals.json" CHART_CORS_ORIGINS="http://127.0.0.1:$WEB_PORT" \
  setsid nohup "$PY" -m uvicorn services.chart_api.app:app --host 127.0.0.1 --port "$API_PORT" --log-level warning > "$TMP/api.log" 2>&1 &
API_PID=$!
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && break; sleep 1; done

log "F2 API HTTP loopback"
python3 scripts/perf/api_http_bench.py --base "http://127.0.0.1:$API_PORT" --samples 100 --out "$OUT/f2-api-http-latency.json" > "$TMP/f2.log" 2>&1; log "F2 rc=$?"

log "F3 library-only render"
for n in 1000 10000 40000; do
  node scripts/perf/render-bench.mjs --bars "$n" --samples 100 --out "$OUT/f3-render-library-only-$((n/1000))k.json" > "$TMP/f3-$n.log" 2>&1; log "F3 $n rc=$?"
done

log "build web (CSP connect-src API) + serve :$WEB_PORT"
RADAR_CSP_CONNECT_SRC="http://127.0.0.1:$API_PORT" node --input-type=module -e "import {build} from './apps/web/build.mjs'; await build({ dist: '$TMP/dist', quiet: true });"
E2E_PORT="$WEB_PORT" SERVE_DIR="$TMP/dist" setsid nohup node apps/web/e2e/serve.mjs > "$TMP/web.log" 2>&1 &
WEB_PID=$!
for i in $(seq 1 30); do curl -sf "http://127.0.0.1:$WEB_PORT/index.html" >/dev/null && break; sleep 1; done

log "F4 app synthetic"
node scripts/perf/app-bench.mjs --url "http://127.0.0.1:$WEB_PORT/index.html?source=synthetic" --samples 100 --out "$OUT/f4-app-synthetic.json" > "$TMP/f4.log" 2>&1; log "F4 rc=$?"
log "F5 app API"
node scripts/perf/app-bench.mjs --url "http://127.0.0.1:$WEB_PORT/index.html?api=http://127.0.0.1:$API_PORT" --samples 100 --out "$OUT/f5-app-api.json" > "$TMP/f5.log" 2>&1; log "F5 rc=$?"
log "X app 40k render + 1k pan"
node scripts/perf/app-interaction-bench.mjs --url "http://127.0.0.1:$WEB_PORT/index.html?source=synthetic" --render-samples 100 --pan-samples 300 --out "$OUT/app-interaction-40k-render-1k-pan.json" > "$TMP/x.log" 2>&1; log "X rc=$?"

log "stop servers"
kill "$API_PID" 2>/dev/null
kill "$WEB_PID" 2>/dev/null
uptime >> "$OUT/host.txt"
cp "$TMP"/*.log "$OUT/logs/" 2>/dev/null || { mkdir -p "$OUT/logs"; cp "$TMP"/*.log "$OUT/logs/"; }
log "done"
