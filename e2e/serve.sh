#!/usr/bin/env bash
# Start (or stop) the two servers the E2E suite needs, detached, so long suites
# can run in chunks with E2E_REUSE_SERVERS=1.  Usage: e2e/serve.sh start|stop
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/.." && pwd)"
WEB_PORT="${E2E_WEB_PORT:-46173}"; API_PORT="${E2E_API_PORT:-46765}"
DATA_DIR="${E2E_DATA_DIR:-${TMPDIR:-/tmp}/radar-e2e-data}"; PY="${E2E_PYTHON:-$REPO/.venv/bin/python}"
case "${1:-start}" in
  start)
    node "$REPO/apps/web/build.mjs" >/dev/null
    mkdir -p "$DATA_DIR"
    # Wave-2 auth model: same test-only principals as playwright.config.js (specs/auth.js).
    PRINCIPALS_FILE="${TMPDIR:-/tmp}/radar-e2e-principals.json"
    (cd "$HERE" && node --input-type=module -e "import {E2E_PRINCIPALS} from './specs/auth.js'; process.stdout.write(JSON.stringify(E2E_PRINCIPALS))" >"$PRINCIPALS_FILE")
    (cd "$REPO" && RADAR_DATA_DIR="$DATA_DIR" CHART_LIFECYCLE_DB="$DATA_DIR/lifecycle-$$.sqlite" CHART_API_PRINCIPALS_FILE="$PRINCIPALS_FILE" setsid nohup "$PY" -m uvicorn services.chart_api.app:app --host 127.0.0.1 --port "$API_PORT" --log-level warning >"$HERE/results/api.log" 2>&1 & echo $! >"$HERE/results/api.pid")
    (setsid nohup python3 -m http.server "$WEB_PORT" --bind 127.0.0.1 --directory "$REPO/apps/web/dist" >"$HERE/results/web.log" 2>&1 & echo $! >"$HERE/results/web.pid")
    for i in $(seq 1 60); do
      curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && curl -sf "http://127.0.0.1:$WEB_PORT/index.html" >/dev/null && { echo "servers up"; exit 0; }
      sleep 1
    done
    echo "servers did not come up" >&2; exit 1 ;;
  stop)
    pkill -f "uvicorn services.chart_api.app:app --host 127.0.0.1 --port $API_PORT" || true
    pkill -f "http.server $WEB_PORT --bind 127.0.0.1" || true
    rm -f "$HERE/results/api.pid" "$HERE/results/web.pid"
    echo "servers stopped" ;;
esac
