# REPORT — Agent 3 (Chart Core, Rendering & Product UX)

Branch `agent3/chart-ux`, worktree `work/team/agent3`, base `2ca488f`.
Status vocabulary: Implemented / Tested / Browser-device verified (Playwright Chromium headless shell 1259, Linux) / Blocked / Provisional / Unverified.

## Item log (appended per item)
- Item 0 — DEF-A6-001: `apps/web/src/chart-view.js` rewritten onto the Lightweight Charts v4.2.0 API (per-type factories; sub-panes via `priceScaleId` + `scaleMargins` in one chart instance; fails loudly naming the missing factory). Unit stub `test/dom-stub.js` now mirrors v4 only (no `addSeries`) and exports `STUB_API`; `e2e/library-api.spec.mjs` checks every stub/required method exists on a real v4 chart. E2E `e2e/render.spec.mjs` proves non-blank up/down candle pixels and zero console errors on the built app. Status: Implemented, Tested, Browser-device verified (headless Chromium).
