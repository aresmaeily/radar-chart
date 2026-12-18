# Android build and test plan

Status: **build Blocked in the agent sandbox** (no JDK / Android SDK; host linux-aarch64),
**device testing Owner-gated**. Config-level tests pass (`cd apps/android && npm test`).

## Build host

- x86_64 Linux, macOS (arm64 ok) or Windows; JDK 21; Android SDK platform 36, build-tools 36.x,
  platform-tools; Node 22; `npm ci` in `apps/android`.
- `ANDROID_HOME` set; `sdkmanager --licenses` accepted.

```bash
cd apps/android
npm ci
npm test                                   # schema + overrides + staged CSP
npm run sync                               # stage web → cap sync android → apply overrides
cd android
./gradlew lint testDebugUnitTest assembleDebug
./gradlew assembleRelease bundleRelease    # unsigned; sign with owner keystore (never committed)
```

Provenance: record `git rev-parse HEAD`, `npx cap --version` (8.7.1), Gradle/AGP versions,
`sha256sum` of APK/AAB into `dist-release/SHA256SUMS`. Check the APK:
`aapt2 dump xmltree app-release.apk --file AndroidManifest.xml` shows
`usesCleartextTraffic=false`, `networkSecurityConfig`, `allowBackup=false`, `supportsRtl=true`,
package `com.radar.chart`, label «رادار چارت».

## Devices

At least: one physical mid-range phone (Android 13/14, 1080p, 4–6 GB RAM), one low-end (Android 8–10,
2–3 GB, API ≥ 24 = minSdk), one tablet or foldable emulator, one emulator at API 36. Persian locale
on one, English on another.

## Cases

| # | Area | Pass when |
|---|---|---|
| A1 | Install / launch | `adb install` ok; launcher name «رادار چارت»; cold start < 3 s mid-range; chart paints |
| A2 | RTL Persian | layout mirrored correctly, Persian digits/labels, Jalali dates where shown |
| A3 | Touch: pan / pinch-zoom / long-press crosshair | smooth (record FPS via `adb shell dumpsys gfxinfo com.radar.chart`) |
| A4 | Drawing by touch | create/move/delete trendline, horizontal line, text (no `window.prompt`) |
| A5 | Navigation | back button behaviour (no exit while a panel is open), orientation change keeps state |
| A6 | Watchlist / layouts / replay controls | usable at 360 dp width; replay play/pause/speed |
| A7 | Storage & recovery | workspace persists across force-stop and reboot; clear storage → clean defaults |
| A8 | Offline | airplane mode: app works on synthetic feed, clear offline indicator |
| A9 | Network policy | with no allowlist: any fetch to a remote host fails (CSP + NSC); with `RADAR_ANDROID_API_ORIGINS=https://api.example`: only that host works; `http://` to it fails (cleartext) |
| A10 | Bridge vs CSP | Capacitor bridge script is not blocked by the page CSP, or its blocking has no user-visible effect (no native plugins used) — **unverified, check first** |
| A11 | Security | WebView debugging off in release (`chrome://inspect` shows nothing); no backup (`adb backup` empty) |
| A12 | Performance / memory | 10k bars, 4 charts where layout allows: `dumpsys meminfo` PSS, jank %, battery over 15 min |
| A13 | Upgrade | install previous versionCode, create data, install new: data kept |
| A14 | Rollback | downgrade needs uninstall (Android refuses lower versionCode): document data loss or export/import first (`ROLLBACK.md`) |

## Exit criteria

A1–A9, A11, A13 pass on the physical device and API-36 emulator with evidence (screenshots,
dumpsys output) in `docs/qa/`. Only then may D18 be reported as "device verified".
