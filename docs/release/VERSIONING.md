# Versioning

**One product version** (SemVer `MAJOR.MINOR.PATCH`) names a release of RADAR CHART across
web, Windows and Android. Current: **0.2.0** (wave 2, pre-1.0: any MINOR may break).

| Where | Field | Role |
|---|---|---|
| `apps/desktop/package.json` | `version` | product version (Windows exe/installer name, `app.getVersion()`) |
| `apps/android/radar.android.json` | `versionName` | must equal the product version |
| `apps/android/radar.android.json` | `versionCode` | Android monotonic integer, **+1 on every build uploaded anywhere**; never reused, never lowered |
| `apps/web/package.json` | `version` | web package's own number (owned by the web track); the web release zip is named with the **product** version and records the commit |
| `services/chart_api` | `X-API-Version` / contract version | API contract, versioned separately (`docs/contracts/`); a release lists which contract it ships |

`make release-artifacts` refuses to run (exit 2) when the desktop version and Android
`versionName` differ.

## Rules

- PATCH: fixes only, no contract or storage change. MINOR: features; storage migrations must be
  forward-compatible and the previous MINOR must still open the data (see `ROLLBACK.md`).
  MAJOR (after 1.0): breaking contract/storage changes, with a written migration.
- Pre-releases: `0.3.0-rc.1` in the desktop version; Android `versionName` the same string,
  `versionCode` still +1.
- Tag format (owner creates tags; agents never push): `v0.2.0`, annotated, on the integration
  branch commit that `release-manifest.json` names.
- Data class is part of the release identity: every artifact is `SYNTHETIC_OR_PAPER` with all six
  gates closed; a release that changes a gate default is a separate owner decision, not a version bump.
