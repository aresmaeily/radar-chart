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
