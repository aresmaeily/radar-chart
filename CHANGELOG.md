# Changelog

Status words follow the team charter: Implemented / Tested / CI verified / Browser-device verified /
Blocked / Owner-gated / Provisional / Unverified. All builds are `SYNTHETIC_OR_PAPER`, six gates closed,
unsigned, unpublished.

## [0.2.0] — 2026-12-16 (wave 2, unreleased — no tag)

### Platform & release (Agent 7)
- **Windows desktop (apps/desktop)**: hardened Electron 45.7.0 shell over the built web app (CSP,
  sandbox, IPC allowlist, `app://radar` scheme, single instance, window-state, gated updater, fuses).
  New: same-origin API proxy `app://radar/{v1/,api/,health,governance}` → loopback chart_api sidecar,
  per-launch key injected in the main process (never in the renderer, no CORS); sidecar uses Agent 8's
  `CHART_API_PRINCIPALS` (`desktop-local`, author+operator). *Tested* on Linux arm64 (57/57 incl. real
  Electron under Xvfb and real chart_api). Cross-built Windows x64 unpacked app + portable exe:
  *Implemented*, never executed on Windows → install/upgrade/rollback *Owner-gated*. NSIS installer
  needs Wine/Windows → *Owner-gated*. Signing → *Owner-gated*.
- **Android (apps/android)**: Capacitor 8.7.1 project `com.radar.chart` «رادار چارت» — https scheme,
  cleartext off (config + manifest + network security config), system CAs only, allowlisted API origins
  feeding NSC and page CSP, RTL, no backup; schema-validated config; native project generated with
  `npx cap add android`. Config tests *Tested* (11/11). APK/AAB build *Blocked* (no JDK/SDK, arm64 host);
  device tests *Owner-gated*.
- **PWA**: manifest, content-versioned service worker (offline shell, API never cached), icons — *Tested*
  in Chromium.
- **Release**: `make release-artifacts` → `dist-release/` (web zip, Windows unpacked zip, portable exe
  when makensis is present, `SHA256SUMS`, `release-manifest.json` with per-step honest status).
  Docs: `docs/release/{RELEASE_PROCESS,VERSIONING,ROLLBACK,WINDOWS_INSTALL_TEST_PLAN,ANDROID_BUILD_AND_TEST_PLAN}.md`.
- Product version 0.2.0 (desktop + Android versionName; Android versionCode 2).

### Other tracks
See `REPORT_agent*.md` on the integration branch for web, chart-core, data/quant, AI and security changes
in this wave.
