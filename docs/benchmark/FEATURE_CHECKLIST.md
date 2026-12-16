# FEATURE CHECKLIST — row-level comparison

Version 1.0.0 — 2026-12-12 (Asia/Tehran). Sources and symbols as defined in `COMPETITIVE.md` §1 (all accessed 2026-12-12). RADAR CHART status in Part J vocabulary on tree `2ca488f`. "?" means not found on the official pages read — it is **not** evidence of absence. No row is a parity or superiority claim.

> **Stale-count notice (2026-12-17, Agent 2).** The RADAR figures in this file describe tree `2ca488f` and are kept as that baseline. They are **not** current. Code truth at the published checkpoint `717abe6` (`docs/benchmark/FEATURE_INVENTORY.md`): replay speeds 4 → **9**; layouts 4 (1/2v/2h/4) → **9** (1, 2v, 2h, 3, 4, 6, 8, 12, 16); drawing types 7 → **17**; UI chart types 7 render styles → **13** (8 styles + 5 derived); indicators 10 → **65 specs** (64 implemented + 1 owner-gated) in chart-core and `/v1/indicators`, of which the web indicator dialog offers **10**; DEF-A6-001 (no browser rendering) is fixed. Statuses: canonical labels are in `STATUS.md` §1; "Part J" words used here map per `STATUS.md` §1a.

| OD | Feature | TradingView | Faraz | RADAR CHART today | RADAR evidence | Task |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | Candlestick / OHLC bars / Line / Area | ✔ S-TV-2 | ✔ S-FZ-3 | Implemented + Tested (unit); browser ✗ DEF-A6-001 | constructions.js RENDER_STYLES | T-010 |
| 01 | Hollow candles | ✔ S-TV-2 | ✔ S-FZ-3 | Implemented (style hint) + Tested (unit) | constructions.js | T-010 |
| 01 | Volume candles | ~ Premium+ (table) S-TV-1 | ✔ S-FZ-3 | Partial (style hint only) | constructions.js | T-022 |
| 01 | Baseline / HLC area / Step line / Line+markers / Columns / High-low | ✔ S-TV-2 | ✔ S-FZ-3 | Not implemented | — | T-021 |
| 01 | Heikin-Ashi | ✔ S-TV-2 | ✔ S-FZ-3 | Implemented + Tested | constructions.js heikinAshi | T-010 |
| 01 | Renko / Kagi / P&F / Line Break | ✔ S-TV-2 | ✔ S-FZ-3 | Implemented + Tested (unit) | constructions.js | T-023 |
| 01 | Range bars (custom) | ✔ Essential+ S-TV-1 | ?  | Implemented; semantics ≠ original 10R | constructions.js rangeBars | T-020 |
| 01 | 10R/100R/1000R original construction | ? (not named) | ? (not named) | Divergent (DEF-A2-008) | upstream forex_provider.py:441 | T-020 |
| 01 | Volume bars / tick bars | ~ tick intervals Ultimate S-TV-1 | ? | Implemented + Tested (unit) | constructions.js volumeBars/tickBars | T-025 |
| 01 | Volume footprint / TPO | ✔ Plus+ S-TV-1 | ? | Not implemented | — | (not scheduled) |
| 02 | Custom minute/hour/day/week/month | ✔ Essential+ S-TV-1 | ✔ custom S-FZ-3 | Parser accepts N; picker fixed | timeframe.js | T-024 |
| 02 | Second intervals | ~ Plus+/Ultimate S-TV-1 | ✔ 1–45 s + custom S-FZ-3 | Catalog 1/5/15/30 s; data not timeframe-aware | timeframe.js; adapter.js DEF-A2-004 | T-011 |
| 02 | Tick intervals | ~ Ultimate S-TV-1 | ? | Catalog 10T/100T/1000T | timeframe.js | T-025 |
| 02 | Jalali date display | ? (not found) | ~ hover only, axis Gregorian S-FZ-6 | Not implemented | — | T-041, T-042 |
| 02 | Jalali date navigation (Go-To) | ? | ✗ Gregorian only S-FZ-7 | Not implemented | — | T-042 |
| 02 | TSE/IFB session + holiday calendar | ? | ? | Not implemented (declared calendars dropped at import) | upstream market_calendar.py | T-043 |
| 03 | Charts per layout | ~ 1/2/4/8/16 by plan S-TV-1 | ~ 8 Classic / 16 Pro S-FZ-2 | 1/2v/2h/4 | workspace.js LAYOUTS | T-036 |
| 03 | Sync symbol/interval/crosshair/time | ✔ S-TV-6 | ✔ S-FZ-3 | Crosshair+time policy Implemented + Tested (stub) | workspace.js shouldSync | T-037 |
| 03 | Named saved layouts | ~ 1/5/10/∞ S-TV-1 | ✔ templates/autosave S-FZ-3 | Single autosaved workspace | workspace.js WorkspaceStore | T-038 |
| 03 | Multi-monitor / detach | ✔ desktop Essential+ S-TV-1 | ? | Not implemented | — | T-063 |
| 04 | Trend tools (trend, ray, extended, horizontal, vertical) | ✔ S-TV-3 | ? (not enumerated) | Trend, horizontal, vertical only | drawings.js DrawingType | T-032 |
| 04 | Channels / pitchforks / regression | ✔ S-TV-3 | ? | Not implemented | — | T-032 |
| 04 | Fibonacci suite | ✔ 11 tools S-TV-3 | ? | Retracement only | drawings.js fibonacciLevels | T-032 |
| 04 | Shapes / annotations | ✔ S-TV-3 | ? | Rectangle, text (prompt), arrow | drawings.js; app.js:386 | T-031, T-032 |
| 04 | Lock / undo / groups | ✔ S-TV-3, nested groups Essential+ S-TV-1 | ? | Lock only | drawings.js | T-033 |
| 04 | Drawing persistence + sync | ✔ S-TV-6 | ✔ autosave S-FZ-3 | Local persistence (stub-tested) | app.js persist | T-034 |
| 05 | Built-in indicator count | 400+ S-TV-1 | 200+ S-FZ-3 | 10 | indicators.js INDICATOR_CATALOG | T-026, T-027 |
| 05 | Community / custom indicators | 150K+ S-TV-1 | ? | Declarative packages | indicator-package.js | T-070 |
| 05 | Volume profile | ✔ Essential+ S-TV-1 | ? | Not implemented (upstream JS exists) | upstream volume_profile.js | T-062 |
| 05 | Pattern recognition | ✔ S-TV-1 | ? | Not implemented | — | (later) |
| 05 | Published formula/warm-up/repaint contracts | ? (not on pages read) | ? | Not implemented | — | T-027 |
| 06 | Scripting language + IDE | ✔ Pine v6 S-TV-7, IDE S-TV-2 | ? | RSL engine upstream; no IDE | engines/strategy_dsl | T-070 |
| 07 | Replay speeds | 9 S-TV-2 | 9 S-FZ-3 | 4 | panels.js:31 | T-050 |
| 07 | Multi-chart synchronised replay | ✔ S-TV-4 | ✔ S-FZ-3 | Not implemented | — | T-051 |
| 07 | Replay start modes | ✔ bar/date/first/random S-TV-4 | ✔ 4 modes S-FZ-3 | Seek to index | replay.js seek | T-050/R-2 |
| 07 | Step backward | ? (not documented) S-TV-4 | ? | Implemented + typed refusal | replay.js BACKTRACKABLE | T-052 |
| 07 | Replay on derived constructions | ✗ Renko/Kagi/PnF/Range/LB S-TV-4 | ? | Engine refuses backward; forward allowed | replay.js | T-052 |
| 07 | Replay session save | ~ auto-save/restore S-TV-4 | ? | Not implemented | — | T-053 |
| 08 | Price alerts | ✔ quotas S-TV-1 | ✔ 1,000 S-FZ-3 | API only (upstream) | /api/alerts/* | T-056 |
| 08 | Indicator/technical alerts | ✔ 20–1,000 S-TV-1 | ✔ 10 S-FZ-3 | API only | engines/strategy_alerts.py | T-056, T-057 |
| 08 | Drawing alerts | ✔ S-TV-2 | ? | Not implemented | — | T-056 |
| 08 | Economic-event alerts | ?  | ✔ S-FZ-1 | Not implemented | — | R-4 |
| 08 | External delivery (SMS/Telegram/push/email/webhook) | ✔ app/email/webhook S-TV-5 | ✔ SMS/Telegram/push/in-app S-FZ-3 | Gated closed by design | governance.py | Owner-gated |
| 09 | Watchlists | ✔ S-TV-1 | ✔ folders/tags S-FZ-3 | Not implemented (UI) | — | T-059 |
| 09 | Screener | ✔ 6 screeners S-TV-2 | ? | API only (upstream) | engines/screener.py | T-060 |
| 09 | Iran individual/institutional fields | ? | ? | Upstream DSL fields | engines/filter_dsl.py:42-47 | T-046 |
| 10 | HTF data in scripts | ✔ request.security, lookahead advisory S-TV-8 | ? | mtf.js with enforced no-lookahead | mtf.js assertNoLookahead | T-054 |
| 12 | Strategy tester + export | ✔ S-TV-9, XLSX Essential+ S-TV-1 | ? | Engine + envelope; no UI | backtest_envelope.py | T-071, T-072 |
| 12 | Deep backtesting | ✔ Premium+ S-TV-1 | ? | Not implemented | — | (later) |
| 13 | Walk-forward / OOS | ? (not found) | ? (not found) | Engine upstream incl. WFE | backtest_product.py:1708 | T-073 |
| 14 | Monte Carlo / bootstrap | ? | ? | Not found in imported source | — | T-074 |
| 15 | AI copilot / AI screener / AI alerts / MCP | ✔ quota'd S-TV-1 | ? | Refusal seam; LLM Owner-gated | ai_analysis.py | T-090..T-092 |
| 18 | Android | ✔ native app S-TV-1 | ~ PWA S-FZ-3 | Blocked | — | T-082 |
| 19 | Windows desktop | ✔ Essential+ S-TV-1 | ~ PWA S-FZ-3 | Blocked | upstream electron/ (website shell) | T-080, T-081 |
| 22 | Persian UI / RTL | ? | ✔ (site in Persian) | Strings + RTL (stub-tested) | ui-state.js | T-040 |
| 22 | Tehran Stock Exchange / IME data | ? (not found) | ✔ S-FZ-4, S-FZ-5 | Fixtures only | upstream fixture_universes.py | OD-Q4 |
| 22 | Adjusted TSE series (capital increase / dividend) | ? | ✔ S-FZ-8 | Not implemented | — | R-1 (T-048) |
| 22 | Price-limit band (دامنه نوسان) overlay | ? | ? (not found) | Not implemented | — | T-045 |
| 24 | Chart data export | ✔ Plus+ S-TV-1 | ✔ 100,000 candles S-FZ-3 | CSV import only | adapter.js CsvImportAdapter | T-034, T-060 |

Rows: 59. Owner dimensions OD-11, OD-16, OD-17, OD-20, OD-21, OD-23 are covered narratively in `COMPETITIVE.md` §2 because the pages read contain no row-level competitor facts for them.
