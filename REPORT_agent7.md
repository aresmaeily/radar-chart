# REPORT — Agent 7 (Platform & Release: Windows desktop + Android + PWA)

Branch `agent7/platform`, base `ad17914`. Worktree `work/team/agent7`.

## Progress log (appended per item)

- **Item 1 — apps/desktop** — commit `9b542c2`. Electron 45.7.0 shell over `apps/web/dist`; `node --test test/*.test.js` → 53 pass / 0 fail / 0 skip (incl. real chart_api sidecar and real Electron runs under Xvfb on linux-arm64). `electron-builder --win --x64 --dir` cross-build OK without Wine; portable exe built with Debian NSIS 3.11; NSIS installer needs Wine/Windows → Owner-gated.
- **Item 1b — PWA** — commit `6f6947e`; CSP connect-src compat `5930e83`.
- **Merge** — `git merge exec/master-directive-2026-12-11` (0162231: Agent 8 security + Agent 5 AI) → merge commit `6a6a324`; only conflict `.gitignore` (kept both: dist-release/ + desktop dirs, and `var/`).
- **Item 1c — desktop same-origin proxy + Agent 8 auth** — `app://radar/{v1/,api/,health,governance}` proxied by main to the loopback sidecar with a per-launch key injected in main (renderer gets `{baseUrl:'',proxied:true}` only; no CORS). Sidecar now gets `CHART_API_PRINCIPALS=[{"id":"desktop-local","roles":["author","operator"],"kind":"machine","key":<per-launch>}]`, inherited keys/principal files dropped, `CHART_CORS_ORIGINS=http://127.0.0.1:<port>` (merged chart_api rejects `app://` origins at startup, so the old value would have crashed it). Fixed `isApiPath` ('/healthy.js' was proxied; now namespaces need '/', endpoints exact or '/'). `node --test test/*.test.js` → **57 pass / 0 fail / 0 skip** incl. REAL merged chart_api (401 no key, 401 wrong key, 201 as desktop-local, no CORS grant for http://localhost:5173) and REAL Electron 45.7.0 under Xvfb (keyless renderer POST /v1/lifecycle via proxy → 201 desktop-local). Note: the sandbox had lost Xvfb + GTK libs since wave 1; reinstalled with apt (xvfb xauth libgtk-3-0t64 libnss3 …). → *Tested (Linux arm64)*; Windows still Owner-gated.
- **Item 2 — apps/android** — Capacitor 8.7.1 (9.x needs Node ≥24; host has 22). `capacitor.config.json` (appId com.radar.chart, appName «رادار چارت», androidScheme https, cleartext false, no allowNavigation/server.url, mixed content + WebView debugging off), `radar.android.json` (apiOrigins allowlist `[]` default / `RADAR_ANDROID_API_ORIGINS`, version 0.2.0/2, minSdk 24), Ajv-strict schemas, `stage-web.js` (CSP connect-src = 'self' + allowlist), `apply-overrides.js` (NSC cleartext-off + system CAs + exact-host domain-config, manifest usesCleartextTraffic=false / networkSecurityConfig / supportsRtl / allowBackup=false, Persian strings, version). `npx cap add android` → `✔ Adding native android project … [success] android platform added!` and `npx cap sync android` → `Sync finished` **without any SDK**; native project committed. `npm test` → **11 pass / 0 fail**. `./gradlew --version` → `ERROR: JAVA_HOME is not set and no 'java' command could be found` → APK build **Blocked** (no JDK/SDK; host aarch64). Device testing **Owner-gated**.
- **Item 3 — release** — `docs/release/{RELEASE_PROCESS,VERSIONING,ROLLBACK,WINDOWS_INSTALL_TEST_PLAN,ANDROID_BUILD_AND_TEST_PLAN}.md`, `CHANGELOG.md` [0.2.0], `make release-artifacts` → `scripts/release/release-artifacts.mjs`; product version 0.2.0 (desktop package.json bumped from 0.1.0; must equal Android versionName or exit 2). Run (`make release-artifacts`, tree dirty only by these uncommitted files):
  ```
  built        radar-chart-web-0.2.0.zip
  built        RadarChart-0.2.0-win-x64-unpacked.zip
  built        RadarChart-0.2.0-win-x64-portable.exe
  owner-gated  windows-x64-nsis-installer — needs Wine or a Windows host
  blocked      android-apk/aab — no JDK / Android SDK on this host (linux-arm64)
  4a5eabc0…9a44  RadarChart-0.2.0-win-x64-portable.exe   (PE32 NSIS self-extractor, 110 MB)
  91cf3e5f…1c74  RadarChart-0.2.0-win-x64-unpacked.zip   (159 MB)
  a31e0397…1cf1c74 radar-chart-web-0.2.0.zip              (227 KB)
  sha256sum -c SHA256SUMS → all OK
  ```
  Portable: electron-builder's bundled linux makensis is x86_64-only (`Syntax error: word unexpected` on arm64) → script builds a legacy NSIS dir from Debian NSIS 3.11 (`apt-get install nsis`) + electron-builder's cached elevate.exe and sets `ELECTRON_BUILDER_NSIS_DIR`. Reproducibility (measured): web zip packing is deterministic, but zip hashes differ run-to-run because `apps/web/build.mjs` stamps `build-manifest.json.generatedAt`; all 39 per-file SHA-256 were identical across two builds. Windows artifacts: *Implemented* (cross-built), never executed on Windows.
- **Item 4 — charter full suite** (worktree at 8efdea9, after merge of exec/master-directive-2026-12-11 @0162231):
  ```
  verify_import: entries=258 … ok=True
  pytest -q tests upstream/shekar-saham/backend/tests → exit=0; 1318 passed, 2 skipped, 0 failed, 0 errors (counted from -qq progress dots; addopts -q suppresses the summary line)
  chart-core: 170/170   apps/web: build OK (39 files), 102/102
  check_governance: gates closed: scanned 308 source files, no gate opened
  apps/desktop: 57/57 (0 skip)   apps/android: 11/11
  ```

## Summary — status per requirement (honest vocabulary)

| Requirement | Status | Evidence |
|---|---|---|
| isApiPath exact/'/' match | Tested | protocol.test.js (`/healthy.js`, `/v1`, `/src/v1/x.js` not proxied) |
| Same-origin proxy, key only in main | Tested (Linux) | real Electron smoke: renderer conn keys = `[baseUrl, proxied]`; keyless POST → 201 `desktop-local` |
| Sidecar on merged chart_api with Agent 8 auth | Tested (Linux) | sidecar.test.js REAL: 401/401/201, no CORS grant for `http://localhost:5173` |
| Windows unpacked + portable artifacts | Implemented (cross-built), not run on Windows | dist-release SHA256SUMS |
| NSIS installer, signing, Windows install/upgrade/rollback | Owner-gated | WINDOWS_INSTALL_TEST_PLAN.md |
| Android Capacitor project + hardening | Implemented; config Tested (11/11) | `npx cap add/sync android` succeeded without SDK |
| Android APK/AAB build | Blocked | `./gradlew` → JAVA_HOME/java not found; host aarch64 |
| Android device testing (D18) | Owner-gated | ANDROID_BUILD_AND_TEST_PLAN.md |
| Release docs, CHANGELOG, VERSIONING, ROLLBACK | Implemented | docs/release/*, CHANGELOG.md |
| `make release-artifacts` | Tested on this host | output above; `sha256sum -c` OK |

## Files (wave 2, this session)
apps/desktop/{src/protocol.js,src/sidecar.js,src/main.js,src/smoke.js,scripts/stage-web.js,README.md,package.json,package-lock.json,test/*.test.js}; apps/android/** (new; native `android/` committed, `www/` + node_modules gitignored); scripts/release/release-artifacts.mjs (new); Makefile (`release-artifacts` target); CHANGELOG.md (new); docs/release/*.md (new); .gitignore (`dist-release/`, `.nsis-system-*/`, `apps/android/www/`, merged `var/`).

## Commits
9b542c2, 6f6947e, 5930e83 (wave 1/early wave 2) · 6a6a324 merge exec/master-directive-2026-12-11 · 493e322 desktop proxy + Agent 8 principals · 04ba288 android · 8efdea9 release · (this report commit follows).

## Environment notes / blockers
- Since wave 1 the sandbox lost Xvfb, GTK/NSS libs, make and NSIS; reinstalled with `sudo apt-get install` (xvfb xauth libgtk-3-0t64 libnss3 libasound2t64 libgbm1 … make nsis). A fresh sandbox needs them again for the Electron smoke and `make release-artifacts`.
- Capacitor 9.x needs Node ≥ 24 (host Node 22) → pinned 8.7.1.
- Web build is not byte-reproducible (`generatedAt` in build-manifest.json; owned by web track) — per-file hashes stable.
- E2E port 4795 was not needed: no Playwright run in this item set (desktop smoke uses Electron directly, sidecar uses free/derived ports).

## Owner decisions needed
1. Desktop principal roles: `desktop-local` = author+operator only (no reviewer/approver). Change only if a single local user should approve their own strategies.
2. Android API allowlist host(s) (`RADAR_ANDROID_API_ORIGINS`), keystore, Play/channel.
3. Windows code-signing certificate + a Windows host (or Wine) for the NSIS installer and the install/upgrade/rollback run.
4. An x86_64/macOS build host with JDK 21 + Android SDK 36 and at least one physical device for D18.
5. Whether to bundle Python for the desktop sidecar (currently opt-in, repo checkout only).

## Wave 4 (2026-12-17) — D10 detachable windows and multi-monitor

Base: merged `exec/master-directive-2026-12-11` @ 717abe6 into `agent7/platform`.

Commits: 2be88f5 (web detach), 1a7c224 (desktop manager/placement/IPC), 275545b (Electron integration tests), 550b70f (docs), + this report commit.

Files: NEW `apps/web/src/detach.js`, `apps/web/src/detach.css`, `apps/web/test/detach.test.js`, `apps/web/e2e/d10-detach.spec.mjs`, `apps/desktop/src/{display-placement,detached-windows,d10-probe}.js`, `apps/desktop/test/{display-placement,detached-windows,electron-d10}.test.js`, `docs/qa/evidence/d10/{web-e2e-d10,desktop-d10}.txt`. CHANGED (minimal): `apps/web/src/app.js` (one marked `D10-DETACH-BEGIN/END` hook block after WAVE2 block + `.d10-placeholder` added to the slot `fromControl` selector), `apps/web/index.html` (bootstrap: `bootDetach`, child mounts on in-memory storage, AI dock only in main, one stylesheet link), `apps/desktop/src/{main,ipc,preload,index}.js`, `apps/desktop/test/{ipc,electron-smoke}.test.js` (allowlist/desktopApi expectations extended to the 4 new channels — assertions kept exact, not loosened), `apps/desktop/README.md`, `docs/product/USER_GUIDE.fa.md` (§5-الف; removed the now-false "web has no detach" line).

What it does: chart id survives detach/reattach (slot keeps the chart, placeholder + «بازگرداندن به این‌جا»); sync both ways of symbol/timeframe/chart type/drawings (per symbol; remote edits drop local undo steps for that symbol)/crosshair/visible time range; close/⤶/main button → reattach; reopen; heartbeat watchdog (6 s) → reattach on hung/crashed child; chart removed by layout → child closed. Web: `window.open(...,'noopener')` (own renderer process — a crashed child cannot kill the main; popup blocker detected by missing handshake) + BroadcastChannel; detached list in localStorage, reopened on next load. Desktop: BrowserWindow per chart, same app://radar origin + frozen secure prefs; placement on requested display; persistence `userData/detached-windows.json` (bounds, displayId) restored after main load; missing display at launch / `display-removed` at runtime → primary, clamped; `render-process-gone` → log + reattach.

Commands and results (this worktree):
- `node --test test/detach.test.js` (apps/web) → 4/4; `npm test` (apps/web) → 171 pass / 0 fail.
- `E2E_DIST=/tmp/a7-dist E2E_PORT=4753 npx playwright test e2e/d10-detach.spec.mjs` → **9 passed** (popup detach, sync both ways, real-mouse drawings both ways, crosshair pixels + range after real drag, close/reattach/reopen + both return buttons, child resize, `Page.crash` → watchdog reattach with main still ready, relaunch restore, layout removal). Evidence `docs/qa/evidence/d10/web-e2e-d10.txt`.
- `npm test` (apps/desktop) → **82 pass / 0 fail / 0 skip** incl. 4 real-Electron D10 scenarios + existing smoke/sidecar. `node --test test/electron-d10.test.js test/display-placement.test.js test/detached-windows.test.js` → 24/24, evidence `docs/qa/evidence/d10/desktop-d10.txt`.
- Regression e2e (other specs, run in chunks): a11y 5/5, layouts 7/7, shell 7/7, persian 6/6, pwa 3/3, render 2/2, library-api 1/1, screenshots 4/4, drawings-tools 19/19, drawings-edit+chart-types 12/12, usability 7/8, replay+qa-wave3 7/8. The 2 failures (usability "three-column … #reset-button viewport ratio 0.617", replay "pick the start bar … cursor -1") **fail identically on untouched base 717abe6** (checked in a temporary detached worktree) → pre-existing, not D10.
- `scripts/verify_import.py` → ok=True (258); `check_governance.py .` → gates closed; chart-core `npm test` → 181/0.
- pytest: **not completed** in this run — the shell has a hard 120 s limit and the host was loaded by concurrent agents; `tests/governance` and `tests/migration` passed, the rest timed out before printing. This branch changes **0 Python files** vs 717abe6. → Unverified for this SHA.

Simulated vs real:
- Real: Chromium popups and BroadcastChannel; Electron 45.7.0 BrowserWindows under Xvfb (OS sandbox on), renderer→IPC detach, `sendInputEvent` clicks/moves, `setBounds` resize, `forcefullyCrashRenderer`, relaunch with the same userData.
- **Simulated:** every multi-monitor case. One X screen only; a second display, "display missing at launch" and runtime `display-removed` come from an injected screen provider (`src/d10-probe.js`, active only when `app.isPackaged===false` and `RADAR_DESKTOP_D10_PROBE` set — unit-tested). No physical monitors, mixed DPI or OS window manager. Linux only; **not Windows acceptance** (Windows/Android stay Blocked).

D10 status (STATUS.md vocabulary): **`IMPLEMENTED_PARTIALLY_TESTED`** — behaviour implemented with feature tests passing locally, but real multi-monitor hardware is untested (simulated only), nothing is on a pushed commit/CI, and Windows is Blocked. Not edited in STATUS.md (owner of that file should record it).

Notes: installed missing host libs again with apt (xauth, libgtk-3-0t64, libnss3, …) for Electron/xvfb-run. Indicators and link groups are deliberately not synced to the child (documented). One mistaken `pkill -f "playwright test"` from my shell may have interrupted a concurrent Playwright run of another agent around 01:2x Tehran — if anyone saw a killed run then, rerun it.
