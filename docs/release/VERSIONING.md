# Versioning

**One product version** (SemVer `MAJOR.MINOR.PATCH`) names a release of RADAR CHART across
web, Windows and Android. Current: **0.2.0** (wave 2, pre-1.0: any MINOR may break).

**Single source (DEF-W3-009, wave 3):** the repo-root `VERSION` file. Every other copy is written
from it by `node scripts/release/version.mjs --write` and verified by `--check` (also run by
`tests/product/test_version_single_source.py` and by `make release-artifacts`).

| Where | Field | Role |
|---|---|---|
| `VERSION` | whole file | **the product version — edit only this** |
| `apps/web/package.json` (+ lock) | `version` | = product version (was 0.1.0 until wave 3) |
| `apps/desktop/package.json` (+ lock) | `version` | = product version (Windows exe/installer name, `app.getVersion()`) |
| `apps/android/package.json` (+ lock) | `version` | = product version |
| `apps/android/radar.android.json` | `versionName` | = product version (applied to the generated `build.gradle`) |
| `apps/android/radar.android.json` | `versionCode` | Android monotonic integer, **+1 on every build uploaded anywhere**; never reused, never lowered (not derived from VERSION) |
| `CHANGELOG.md` | newest `## [x.y.z]` heading | must equal the product version (checked, never written) |
| `services/chart_api` `/health.version`, OpenAPI `info.version`, `/v1/meta.product_version` | runtime | read from `VERSION` (`services/chart_api/version.py`; `RADAR_PRODUCT_VERSION` may override for a packaged sidecar) — were hard-coded 1.0.0 until wave 3 |
| `services/chart_api` `X-API-Version` / `contract_version` (`chart-api-v1.0.0`) | API contract | **component version**, versioned separately (`docs/contracts/`); a release lists which contract it ships |
| `/v1/meta.engine` (`@radar/chart-core@0.1.0`) | engine | **component version** of the chart-core library, independent of the product version |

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
