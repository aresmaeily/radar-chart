# Release process

Owner-driven. Agents prepare and verify; **nothing is auto-released, auto-published, signed
or pushed by an agent** (Directive: no automatic release/promotion).

## 1. Preconditions (on the release commit)

```bash
.venv/bin/python scripts/verify_import.py                     # ok=True
.venv/bin/python -m pytest -q tests upstream/shekar-saham/backend/tests
(cd packages/chart-core && npm test)
(cd apps/web && npm run build && npm test)
(cd apps/desktop && npm ci && npm test)                        # needs Xvfb for the real Electron runs
(cd apps/android && npm ci && npm test)
.venv/bin/python scripts/check_governance.py .                 # gates closed
make e2e                                                       # Agent 6 acceptance (record failures, never skip)
```

Clean tree (`git status` empty), versions bumped per `VERSIONING.md`, `CHANGELOG.md` entry written
with honest status words (Implemented / Tested / CI verified / Browser-device verified / Blocked /
Owner-gated / Provisional / Unverified).

## 2. Build artifacts

```bash
make release-artifacts            # → dist-release/ (gitignored)
# RELEASE_FLAGS=--skip-portable make release-artifacts   to skip the NSIS step
```

Produces, when the host can: `radar-chart-web-<v>.zip`, `RadarChart-<v>-win-x64-unpacked.zip`,
`RadarChart-<v>-win-x64-portable.exe`, plus `SHA256SUMS` and `release-manifest.json` (version,
commit, dirty flag, SOURCE_DATE_EPOCH, per-step status with the reason for anything blocked).
A step that cannot run is listed as `blocked`/`owner-gated`, never as built.

Reproducibility: the web zip is packed deterministically (sorted entries, mtimes = commit time,
`zip -X`), but it is **not yet byte-reproducible**: `apps/web/build.mjs` writes
`build-manifest.json.generatedAt = new Date()` (two runs on the same commit gave different zip
hashes). Every other file's SHA-256 is listed in that manifest and is stable. Fix proposed to the web
track: honour `SOURCE_DATE_EPOCH` for `generatedAt`. Windows zips depend on the downloaded Electron binary (pinned 45.7.0, checksum-verified
by electron-builder); the portable exe embeds a build time and is not byte-reproducible.

## 3. Host-specific steps (Owner-gated)

| Artifact | Host | Command | Gate |
|---|---|---|---|
| NSIS installer | Windows x64 (or Linux + Wine) | `cd apps/desktop && npm ci && npm run dist:win` | Windows host |
| Signed exe/installer | Windows release host | set `CSC_LINK`, `CSC_KEY_PASSWORD`; `signAndEditExecutable: true` | owner certificate |
| APK / AAB | x86_64 Linux/macOS with JDK 21 + SDK 36 | `cd apps/android && npm ci && npm run sync && cd android && ./gradlew assembleRelease bundleRelease` | build host |
| Signed APK/AAB | same | `apksigner` / Play App Signing with the owner keystore | owner keystore |

Add the host-built files to `dist-release/`, then regenerate sums:
`(cd dist-release && sha256sum -- * | grep -v -e SHA256SUMS -e release-manifest > SHA256SUMS)`.

## 4. Verify before anyone installs

1. `cd dist-release && sha256sum -c SHA256SUMS`.
2. Windows: run `WINDOWS_INSTALL_TEST_PLAN.md` on a real Windows 10/11 x64 machine.
3. Android: run `ANDROID_BUILD_AND_TEST_PLAN.md` on at least one physical device + one emulator.
4. Web: serve the zip's content over HTTPS, open, confirm the trust badge reads synthetic/paper and
   the CSP header/meta blocks inline script.
5. Agent 6 signs the acceptance report; any failed check is listed, not waived.

## 5. Publish (owner only)

Owner tags `v<version>`, uploads artifacts + `SHA256SUMS` + `release-manifest.json` to the chosen
channel. The desktop auto-updater stays disabled until the owner opts in with a signed build and an
HTTPS feed (`apps/desktop/src/updater.js`).

## 6. After

Keep the previous release's artifacts and sums available for `ROLLBACK.md`. Record the release in
`CHANGELOG.md` (date, commit, what was verified where).
