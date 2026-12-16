# D05 real-browser evidence — environment

**Label: Linux headless Chromium (software raster). This is NOT Windows acceptance and NOT Android acceptance.** Windows (D22) and Android (D23) stay BLOCKED until real builds run on real hosts/devices.

Recorded 2026-12-17 (Asia/Tehran) by Agent 6 on worktree `agent6/qa-baseline`, code base = merge of `exec/master-directive-2026-12-11` @ `717abe6`.

| Item | Value | Source |
|---|---|---|
| Browser | Chromium **160.0.8195.19** headless shell (Playwright `browser.version()`); UA `HeadlessChrome/160.0.8195.19` (UA string claims x86_64 — Chromium constant; host is aarch64) | `chromium.launch().version()` |
| Raster / GPU | ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0))), SwiftShader driver — no GPU | WEBGL_debug_renderer_info |
| Playwright | **1.66.0** (`@playwright/test`), browsers at `~/.cache/ms-playwright` (chromium-1259) | `npx playwright --version` |
| OS / kernel | `Linux (none) 6.12.110+ #2 SMP Thu Sep 17 16:53:02 UTC 2026 aarch64 GNU/Linux`; Debian GNU/Linux 13 (trixie) | `uname -a`, `/etc/os-release` |
| Arch | aarch64 | `uname -m` |
| CPU | 2 vCPU (`nproc` = 2), ARM **Neoverse-V2** | `lscpu` |
| RAM | 7 945 MiB total, no swap (≈4 GB available at run time; other agents' processes shared the host) | `free -m` |
| Node | v22.23.5 | `node --version` |
| Python | 3.12.16 | `.venv/bin/python --version` |
| Viewport | 1440×900 CSS px, deviceScaleFactor 1, locale fa-IR, timezone Asia/Tehran | `apps/web/playwright.config.mjs` |
| Clock | fixed: `page.clock.setFixedTime('2026-12-15T09:00:00+03:30')` | spec |
| Data | in-page seeded synthetic feed (`?source=synthetic`, seed 20240501, series end 2026-12-10, 1 500 daily bars per symbol) — SYNTHETIC_OR_PAPER, never live | `apps/web/src/synthetic-feed.js` |

## Files
- `run-results.json` — Playwright JSON summary of the committed run (status, expected status, duration, measured values as annotations).
- `01-initial-1x1.png` … `07-layout-16.png` — screenshots written by `UPDATE_SCREENSHOTS=1`.

## Reproduce
```
cd apps/web
UPDATE_SCREENSHOTS=1 E2E_PORT=4745 npx playwright test e2e/d05-real-render.spec.mjs
```
