# Changelog

Status words follow the team charter: Implemented / Tested / CI verified / Browser-device verified /
Blocked / Owner-gated / Provisional / Unverified. All builds are `SYNTHETIC_OR_PAPER`, six gates closed,
unsigned, unpublished.

## [0.2.0] — 2026-12-16 (wave 2, unreleased — no tag)

### Wave-3 QA fixes (Agent 3b, 2026-12-16)
- DEF-W3-003: custom timeframes bound-checked (`CUSTOM_INTERVAL_BOUNDS`, Persian validation message);
  synthetic history never before 1990-01-01 (coarser intervals refused, not fabricated); Jalali formatters
  fall back to ISO instead of throwing. DEF-W3-004: alerts need a finite level (client inline error;
  server `POST /v1/alerts` 422 for null/NaN/±Infinity). DEF-W3-005: watchlist accepts only catalogue
  instruments; unknown rows never priced. DEF-W3-006: Retry-After shown only when sent (ceil, ≥1 s).
  DEF-W3-007: one `/v1/bars` per instrument+timeframe (shared in-flight requests), per-slot loading cue.
  DEF-W3-008: drawings import linear, 5 000/symbol + 5 MB caps. DEF-W3-009: one product version from
  `VERSION` (web 0.1.0 → 0.2.0; API `/health` + OpenAPI 1.0.0 → 0.2.0; `/v1/meta.product_version`).
- Quant mutating routes with no principal configured now answer `401 AUTH_INVALID` /
  `detail.ai_code=AUTH_NOT_CONFIGURED` (was `503 AUTH_NOT_CONFIGURED`), same as `/v1/ai/*`. *Tested*.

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
