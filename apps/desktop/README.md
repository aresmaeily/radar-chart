# RADAR CHART — Windows desktop (Electron)

The desktop app wraps the **built** web app (`apps/web/dist`, byte-identical,
SHA-256-verified when staged) in a hardened Electron shell. It works offline
with the in-page synthetic feed; the local `chart_api` sidecar is optional.

Reused from `upstream/shekar-saham/electron/` (read-only): the supervised
backend lifecycle (`backend_service.js` → `src/sidecar.js`: bounded start-up,
loopback health poll, bounded restarts, graceful-then-forced stop), the
renderer-crash reload throttle and the Persian menu. Changed on purpose: the page
is served from a private `app://radar` scheme instead of a loopback web server,
all six governance gates are *forced* to `0` in the sidecar (upstream defaulted
two), navigation/new windows are denied rather than allowed for the backend
origin, and everything is testable with an injected Electron.

## Security model (all enforced in code, all unit-tested)

| Control | Where |
|---|---|
| `contextIsolation`, `sandbox`, `nodeIntegration:false` (+worker/subframe), `webSecurity`, no `webviewTag`, no remote module | `src/security.js` `secureWebPreferences` |
| Strict CSP: `default-src 'none'`; scripts `'self'` + SHA-256 of the one inline module; styles `'self'` + SHA-256 of the chart library's single `<style>`; no `unsafe-inline`/`unsafe-eval` | `src/csp.js`, served as a header by `src/protocol.js` |
| `app://radar` file server: traversal / encoded traversal / NUL / symlink-escape refused; GET/HEAD only for files; `nosniff`, COOP, CORP, Permissions-Policy | `src/protocol.js` |
| Same-origin API proxy: `app://radar/v1/…`, `/api/…`, `/health`, `/governance` (exact, or followed by `/`; `/healthy.js` and bare `/v1` stay static files) are forwarded by the main process to the loopback sidecar with the per-launch key added; allowlisted request/response headers, 8 MiB body cap, 30 s timeout, redirects refused (502), 503 `SIDECAR_UNAVAILABLE` when it is not running | `src/protocol.js` `isApiPath`/`proxyToSidecar` |
| Navigation, redirects, frame navigation, `window.open`, `<webview>` blocked; only `https:` links go to the OS browser | `src/security.js` `hardenWebContents` |
| All permission requests/checks/device/display-capture denied | `src/security.js` `installSessionSecurity` |
| IPC allowlist (9 `invoke` channels incl. 4 D10 `detach:*`), schema-validated argument, sender must be the top frame on `app://radar`; one main→renderer push channel `detach:event` whose listener receives the payload only | `src/ipc.js`, `src/preload.js` |
| Single-instance lock; window bounds persisted atomically and only restored when visible on a current display (monitor unplugged → primary) | `src/main.js`, `src/window-state.js` |
| Auto-update hook disabled; cannot self-enable; needs owner opt-in + signed build + https feed | `src/updater.js` |
| Packaged binary fuses: RunAsNode off, NODE_OPTIONS off, inspect args off, asar-only, asar integrity on | `electron-builder.yml` |

## Optional `chart_api` sidecar

`RADAR_DESKTOP_SIDECAR=1` starts `python -m uvicorn services.chart_api.app:app`
on `127.0.0.1:${RADAR_CHART_API_PORT:-8000}` (repo checkout; python from
`RADAR_PYTHON`, else the repo `.venv`, else `py -3`/`python3`). The child gets:

- all six gates forced to `0`;
- `CHART_API_PRINCIPALS` = one per-launch machine principal
  `[{"id":"desktop-local","roles":["author","operator"],"kind":"machine","key":"<64 hex, minted per launch>"}]`
  (Agent 8 auth). Inherited `CHART_API_KEYS`/`CHART_API_KEY`/`CHART_API_PRINCIPALS`/
  `CHART_API_PRINCIPALS_FILE` are dropped, so nothing outside this launch can
  authenticate. `reviewer`/`approver` are deliberately not granted (one local key
  must not both author and approve — owner decision if that should change);
- `CHART_CORS_ORIGINS=http://127.0.0.1:<port>` (its own origin only: chart_api
  refuses non-http origins such as `app://radar`, and no other page may call it);
- `RADAR_DATA_DIR=<userData>/chart-data`.

**The renderer never sees the key and never talks to the sidecar directly.** The page
calls `app://radar/v1/…` same-origin (CSP `connect-src 'self'`, no CORS); the main
process proxies to the sidecar and injects `X-API-Key`.
`radarDesktop.getSidecarConnection()` returns only `{ baseUrl: '', proxied: true }`
while it runs. A `/health` body that is not `radar-chart` or reports any gate open is
a failed start. Quit waits for a graceful stop (5 s), then kills.

Because API calls are same-origin, the staged web build is made with
`RADAR_CSP_CONNECT_SRC=''` (meta CSP `connect-src 'self'`) and any sidecar port works
without rebuilding the web app.

Bundling Python inside the installer is **not** done (Owner-gated: needs a pinned
embedded CPython + wheels, as upstream WAVE-T3 did); without the env var the app
never tries to start Python.

## Commands

```bash
npm ci                         # electron 45.7.0, electron-builder 26.18.0 (exact pins)
npm test                       # unit tests (fake Electron) + real chart_api sidecar + real Electron smoke
npm start                      # build web, stage it, run Electron
npm run pack:win:dir           # cross-build unpacked Windows x64 app (works on Linux, no Wine)
npm run dist:win               # NSIS installer + portable exe  (run on Windows; see below)
```

Environment: `RADAR_DESKTOP_SIDECAR`, `RADAR_CHART_API_PORT`, `RADAR_PYTHON`,
`RADAR_CHART_REPO_ROOT`, `RADAR_DESKTOP_DEVTOOLS` (adds the DevTools menu item),
`RADAR_DESKTOP_AUTO_UPDATE` (only recorded; see updater), `RADAR_DESKTOP_SMOKE`
(test hook: self-check, print `RADAR_SMOKE {json}`, quit), `RADAR_DESKTOP_D10_PROBE` /
`RADAR_DESKTOP_D10_DISPLAYS` / `RADAR_DESKTOP_USER_DATA` (D10 integration-test hook;
ignored in a packaged app).

## Detached chart windows and multi-monitor (D10)

A chart pane can be moved into its own window (the `⧉` button in the corner of
each chart) and back. The chart keeps its id (`chart-N`) and its slot in the main
layout; the slot shows a placeholder with «بازگرداندن به این‌جا» while the chart is
out.

| Piece | Where |
|---|---|
| Renderer side (both web and desktop): handshake, sync of symbol / timeframe / chart type / drawings / crosshair / visible time range over `BroadcastChannel` (same `app://radar` origin), heartbeat watchdog, placeholder, reattach | `apps/web/src/detach.js` (+ a marked `D10-DETACH` hook block in `app.js`) |
| One `BrowserWindow` per detached chart, same frozen `secureWebPreferences`, same preload, URL `app://radar/index.html?detached=<id>` (navigation guard / CSP / permissions unchanged) | `src/detached-windows.js` |
| Placement on a requested display, clamping into a work area, fallback to primary | `src/display-placement.js` (pure, unit-tested with fake displays) |
| Persistence `userData/detached-windows.json` (`{chartId, bounds, displayId, maximized}`, atomic write, malformed entries dropped) and restore after the main page loads | `src/detached-windows.js` |
| `display-removed` / `display-metrics-changed` → windows on a missing display move to primary, size kept and clamped | `src/detached-windows.js` |
| Child `render-process-gone` → logged, window destroyed, `detach:event {type:'closed', reason:'crashed'}` → chart reattached in the main | `src/detached-windows.js` |
| IPC: `detach:open {chartId, displayId?}`, `detach:close {chartId}`, `detach:list`, `detach:displays` | `src/ipc.js`, `src/preload.js` |

Lifecycle: closing a detached window (or its `⤶` button, or the main placeholder's
button) reattaches the chart and removes it from the saved list. Closing the
**main** window ends the session: detached windows close with it and stay in the
saved list, so the next launch reopens them on the same display with the same
bounds (or on the primary display, clamped, if that display is gone). A chart
removed by a smaller layout closes its window. The child runs on an in-memory
copy of the workspace; only the main window writes the workspace.

Tests: `test/display-placement.test.js`, `test/detached-windows.test.js` (fake
displays/windows), `test/electron-d10.test.js` (real Electron under Xvfb: detach
through renderer→IPC, sync, real input, resize, close/reopen,
`forcefullyCrashRenderer`, relaunch persistence, missing display at launch,
runtime `display-removed`), and `apps/web/e2e/d10-detach.spec.mjs` (Playwright,
real popup windows).

**Honest scope.** This host has one X screen. Every multi-monitor case is
**simulated**: the window manager takes an injected screen provider
(`src/d10-probe.js`, active only when the app is *not* packaged and
`RADAR_DESKTOP_D10_PROBE` is set) that reports two displays and emits
`display-removed`. The windows are real and really moved, but no physical second
monitor, DPI mix, or OS window manager (Windows/macOS snapping, taskbar) was
involved. Not Windows evidence; Windows stays Blocked/Owner-gated.

## Platform status (honest)

- **Linux arm64 (this sandbox):** Electron 45 runs the app under Xvfb with the OS sandbox on;
  the packaged (asar + fuses) Linux build runs; chart canvas paints; CSP/eval/inline
  injection, navigation and window.open are refused; sidecar (merged chart_api with Agent 8
  auth) starts, the keyless page reaches `/health` and makes an authenticated `POST /v1/lifecycle`
  (201 as `desktop-local`) through the same-origin proxy, a wrong/missing key gets 401 directly,
  a foreign origin gets no CORS grant, and the port is closed after quit. → *Tested (Linux)*.
- **Windows x64:** `--win --x64 --dir` cross-build produces `RadarChart.exe` (PE32+ x86-64) with
  fuses flipped. A portable exe was also produced on Linux using Debian's NSIS 3.11 (not the
  electron-builder-pinned NSIS). The NSIS *installer* needs Wine or a Windows host (the
  uninstaller is generated by running the stub). Nothing has been executed on Windows. →
  *Implemented; Windows install/run/upgrade/rollback = Owner-gated* (see
  `docs/release/WINDOWS_INSTALL_TEST_PLAN.md`).
- **Signing:** unsigned (`signAndEditExecutable: false`, so the exe also has Electron's default
  icon/version resource in cross-builds). Owner-gated: certificate via `CSC_LINK`/`CSC_KEY_PASSWORD`
  on the Windows release host, then set `signAndEditExecutable: true`.
