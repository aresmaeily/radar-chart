# Rollback

Principle: every release keeps the previous release's artifacts + `SHA256SUMS` + manifest, and a
MINOR release must leave user data openable by the previous MINOR (see `VERSIONING.md`). No
rollback step has been executed on Windows or Android yet (**Owner-gated**).

## Web

1. Re-deploy the previous `radar-chart-web-<prev>.zip` (verify its SHA-256) to the same origin.
2. The service worker is content-versioned (`sw.js` cache name from the build hash): the old build
   activates on next load; force with a hard reload or `navigator.serviceWorker` unregister.
3. Browser `localStorage` workspaces: whether an older build tolerates a newer saved schema is
   **Unverified** — check it in the release's acceptance run before relying on it; export workspaces
   before a risky upgrade.

## Windows desktop

1. Uninstall the new version from *Apps & features* (**do not** tick delete app data).
2. Install the previous `RadarChart-<prev>-win-x64.exe` (or run its portable exe).
3. User data in `%APPDATA%\RadarChart` (window state, `chart-data/`) is kept. Before upgrading, the
   test plan copies that folder; restore it if the new version migrated something the old cannot read.
4. Auto-update is disabled, so nothing re-upgrades behind the user's back.

## Android

Android refuses installing a lower `versionCode` over a higher one.
1. Preferred: ship a **roll-forward** — previous code with `versionCode` +1 (e.g. 0.2.1 / code 4).
2. Otherwise uninstall + install previous APK: **app data is lost** (`allowBackup=false`); export
   workspaces first if the app offers export.

## chart_api / sidecar

- Lifecycle store is SQLite under `RADAR_DATA_DIR`; back it up (`*.sqlite`) before an upgrade.
  Roll back the code, restore the backup if a migration ran.
- Gates stay closed in every version; a rollback never changes a gate.

## Decision

The owner decides to roll back; criteria: a failed acceptance check found after release, a security
finding, or data corruption. Record the rollback (version from → to, reason, evidence) in
`CHANGELOG.md`.
