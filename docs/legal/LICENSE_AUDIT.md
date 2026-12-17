# License audit — 2026-12-17 (wave 4)

Author: Agent 8. Read-only audit; **no license, NOTICE or package `license` field was changed** (owner approval required). This is an engineering compliance check, not legal advice.

## 1. Findings at a glance

| # | Item | Result | Owner action |
|---|---|---|---|
| L1 | Root `LICENSE` | **Missing.** `README.md:70` and `NOTICE` say "MIT for the repository source"; GitHub reports license `null` (DEF-A2-010 / OD-Q6). Without a LICENSE file the repository is "all rights reserved" by default, whatever README says | **Approve and add the LICENSE text** (MIT as README states, or another choice) |
| L2 | TradingView Lightweight Charts v4.2.0 (Apache-2.0) — file notice | Present: the vendored file keeps its `/*! @license … TradingView Lightweight Charts™ v4.2.0 · Copyright (c) 2024 TradingView, Inc. · Licensed under Apache License 2.0 */` header, verbatim in source and in the built `apps/web/dist/vendor/…` (sha256 `46fc69534ec098f095bbcd1d9a26d693d39a8b9eeff7343536765b3dd28c2bdf`, identical in `apps/web/vendor/`, `upstream/shekar-saham/frontend/vendor/` and `apps/web/dist/vendor/`) | — |
| L3 | Lightweight Charts — upstream NOTICE text | **Not reproduced.** Upstream v4.2.0 ships a NOTICE file: "TradingView Lightweight Charts™ / Copyright (с) 2023 TradingView, Inc. https://www.tradingview.com/" (fetched, `docs/security/evidence/2026-12-17/lwc-v4.2.0-upstream-NOTICE.txt`). Our `NOTICE` names the library, "Copyright (c) 2024 TradingView, Inc." and Apache-2.0 but not the NOTICE wording/URL. Apache-2.0 §4(d) asks redistributors to include the NOTICE contents | Approve adding the upstream NOTICE text to `NOTICE` |
| L4 | Lightweight Charts — copy of the Apache-2.0 license | **Not shipped.** No Apache-2.0 text in the repo root, `apps/web/vendor/`, `apps/web/dist/`, the desktop package `files:` list, or the Android `www/` staging. §4(a) asks that recipients get a copy of the License (a URL in the header is commonly considered insufficient) | Approve adding `LICENSES/Apache-2.0.txt` (or `vendor/LICENSE-lightweight-charts`) and shipping it in web dist / desktop / Android |
| L5 | Lightweight Charts — attribution link | Kept: v4.2.0 default `attributionLogo: !0` (true) is not overridden in `apps/web/src/chart-view.js`; the build CSP explicitly hashes the injected `a#tv-attr-logo` style (`apps/web/build.mjs:72-75`) and CSP-01 (real Chromium) paints the chart with zero violations | Keep it on; do not disable without an alternative attribution |
| L6 | `NOTICE` paths | Stale: `NOTICE` says LWC is "Vendored at upstream/shekar-saham/frontend/vendor/…" only; the copies actually shipped are `apps/web/vendor/…` (and `dist/vendor/…`). Same gap noted as DEF-A2-010 / T-016 | Approve the path update (part of the NOTICE edit) |
| L7 | Vazirmatn (SIL OFL 1.1) | Font files exist only in the verbatim upstream snapshot `upstream/shekar-saham/frontend/fonts/` (5 `.woff2`). **No OFL text anywhere** (not in the snapshot, not at repo root). The product builds do **not** ship the font: `apps/web/styles.css:3,53` and canvas code name `Vazirmatn` only as a locally installed font (no `@font-face`, no font files in `apps/web/dist`). So the product's distributions do not currently redistribute Vazirmatn; the repository itself does (inside the snapshot) without the OFL text, which OFL §2 requires to accompany copies | Approve adding the OFL-1.1 text (+ Vazirmatn copyright line) to `NOTICE`/`LICENSES/`, outside the checksummed snapshot (`upstream/` must not be edited); if fonts are ever bundled into web/desktop/Android, ship OFL with them |
| L8 | Migrated upstream code (MIT) | OK: `upstream/shekar-saham/LICENSE` is MIT "Copyright (c) 2026 aresmaeily" and is kept with the files; `NOTICE` records the source commit `7a41563968dc5ac5d57f5f3d7ac3a674e735ee58` | — |
| L9 | `package.json` `license` fields vs docs | `apps/web` MIT, `packages/chart-core` MIT, `apps/desktop` MIT, `e2e` MIT — consistent with README. **`apps/android` = `"UNLICENSED"`** — contradicts README "MIT for the repository source" (npm `UNLICENSED` means proprietary/no permission). No root `package.json` | Decide: align Android to the root choice, or document why it differs |
| L10 | Python packages | `requirements.txt` has no license metadata in-repo; dependencies are permissive per their PyPI metadata (not re-verified here) | Optional: add a generated third-party license list for releases |
| L11 | Packaged apps third-party notices | Desktop (Electron 45.7.0, MIT; Chromium notices) and Android (Capacitor 8.7.1, MIT; AndroidX, Apache-2.0) bring their own license files in the toolchains' outputs; **not verified on a built artifact** (Windows/Android builds are Blocked). Desktop `copyright:` is `RADAR CHART` with no owner name | Verify on the first real build; decide the copyright line |

## 2. Evidence

- `head -5 apps/web/vendor/lightweight-charts.standalone.production.js` and the same for `apps/web/dist/vendor/…` after `npm run build` (2026-12-17, "built 50 files, 870.2 KiB") — header shown in L2.
- `sha256sum` of the three LWC copies — identical (L2).
- `find . -iname 'LICENSE*' -o -iname 'NOTICE*' -o -iname 'OFL*'` outside `node_modules`/`.venv`: `./NOTICE`, `upstream/shekar-saham/LICENSE` only.
- `ls apps/web/dist | grep -i -E 'licen|notice'` → none.
- `package.json` license fields read with node (L9).
- Upstream NOTICE: `https://raw.githubusercontent.com/tradingview/lightweight-charts/v4.2.0/NOTICE` (L3).

## 3. What the owner must approve (nothing done without it)

1. **Root `LICENSE` text** (L1) — the single blocking item; README already promises MIT.
2. **`NOTICE` update** (L3, L6, L7): TradingView NOTICE wording + URL, correct vendored paths (`apps/web/vendor/`), Vazirmatn copyright + "SIL Open Font License 1.1".
3. **Third-party license texts shipped with builds** (L4, L7): `LICENSES/Apache-2.0.txt`, `LICENSES/OFL-1.1.txt`; build steps (web `build.mjs`, desktop `files:`, Android staging) copy them next to the vendored file.
4. **`apps/android/package.json` license field** (L9) and the desktop `copyright:` line (L11).
5. Keep the TradingView attribution logo enabled (L5) — or approve an alternative attribution if it is ever turned off.
