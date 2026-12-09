# Competitive benchmark — TradingView

Access date for every source below: **2026-12-09**. Nothing here is a superiority
claim. Each row records what a public TradingView page currently says, whether
this product has an equivalent, and where this product is plainly behind.

The Phase 1–2 documents left every competitor cell `UNVERIFIED` because the
execution order required public evidence before any claim. This document is that
check. A claim is only marked `VERIFIED` when a public page states it in its own
words; where two public pages disagree, both are cited and the disagreement is
recorded instead of resolved by preference.

## C-01 — Chart types available

| Field | Value |
| --- | --- |
| Claim | TradingView offers 20+ chart types, including the price-based Renko, Kagi, Point & Figure, Line Break and Range charts. |
| Evidence | [Chart types available on TradingView](https://www.tradingview.com/support/solutions/43000703407-chart-types/) — "TradingView Supercharts offer 20+ chart types"; the same page lists Renko, Line break, Kagi, Point and figure, Range under price-based charts. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Implemented: candles, hollow candles, volume candles, bars, line, area, Heikin-Ashi, plus Renko, Kagi, Point & Figure, Line Break, range and volume/tick bars. Our derived types are drawn as candles or line over a derived series (`apps/web/src/chart-view.js`, `resolveChartType`), not as a native library series type. |
| Gap | TradingView renders these as first-class series with their own axis and interaction behaviour. Ours is a faithful data construction with a simpler rendering path. |

## C-02 — Professional chart types and the library tier

| Field | Value |
| --- | --- |
| Claim | Renko, Kagi, Point & Figure and Line Break are only available in the Trading Platform product; the Advanced Charts library ships 12 types. |
| Evidence | [Key features](https://www.tradingview.com/charting-library-docs/latest/getting_started/Key-Features) — "The types below are available in the Trading Platform only. Renko / Point-and-Figure / Line Break / Kagi"; [Introduction](https://www.tradingview.com/charting-library-docs/latest/introduction/) — "14+ chart types" on the library summary page. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` for the tier restriction. The two pages give different totals ("14+" versus 12 enumerated); that inconsistency is recorded, not reconciled. |
| Our position | No tiers. All implemented types are available in one product. |

## C-03 — Multi-chart layouts

| Field | Value |
| --- | --- |
| Claim | Multi-chart layout exists and is gated by plan: Basic 1, Essential 2, Plus 4, Premium 8, Ultimate 16 charts per tab. |
| Evidence | [How to enable the multi-chart mode](https://www.tradingview.com/support/solutions/43000629990-how-to-enable-the-multi-chart-mode/) (2/4/8 for Essential/Plus/Premium); [Layouts, charts, drawings, indicators](https://www.tradingview.com/support/solutions/43000692404-layouts-charts-drawings-indicators-and-their-interaction/) ("There can be from 1 to 16 charts in the layout"); [Why chart connections are limited](https://www.tradingview.com/support/solutions/43000694474-why-chart-connections-are-limited/) (10 for Expert, 16 for Ultimate). |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | 1, 2 (vertical and horizontal) and 4 panes with synchronised crosshair and time, as required by the order. |
| Gap | Above four panes we have nothing. This is a real limitation, stated plainly, and it is not scheduled. |

## C-04 — Bar Replay

| Field | Value |
| --- | --- |
| Claim | Bar Replay supports 9 speeds, autoplay and step-by-step, drawing and indicator interaction during replay, and synchronised multi-chart replay. |
| Evidence | [TradingView Features](https://www.tradingview.com/features/) — "9 replay speeds / Autoplay and step-by-step mode / Synchronized multi-chart replay"; [Bar Replay: how and why to test a strategy in the past](https://www.tradingview.com/support/solutions/43000712747-how-do-i-use-bar-replay/) — speed adjustment before or during playback, single-step Forward, replay across all charts in the layout. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Deterministic replay with play/pause, forward, backward (only where the construction is backtrackable), seek, and five speeds; audit trail of replay events. |
| Gap | No synchronised replay across panes: our replay controller drives one chart session. Backward stepping is refused for derived constructions rather than approximated. TradingView does not document an equivalent refusal. |

## C-05 — Replay interval and historical depth

| Field | Value |
| --- | --- |
| Claim | Minimum replay interval is 1 second for second-based charts and 1 minute for intraday and daily; weekly and monthly replay at a one-day interval. |
| Evidence | [How to select replay interval for the Bar Replay](https://www.tradingview.com/support/solutions/43000739158-how-to-select-replay-interval-for-the-bar-replay/) |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Replay step size follows the series timeframe; there is no separate replay interval setting. |
| Gap | Our replay cannot run at a finer interval than the loaded series. |

## C-06 — Indicator library size

| Field | Value |
| --- | --- |
| Claim | The consumer product ships "400+ built-in indicators and strategies"; the charting library ships "more than 100". |
| Evidence | [TradingView Features](https://www.tradingview.com/features/) — "400+ built-in indicators and strategies"; [Indicators — Advanced Charts](https://www.tradingview.com/charting-library-docs/latest/ui_elements/indicators) — "support more than 100 indicators". |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED`, with the two products' counts recorded separately. |
| Our position | The migrated implementation surface: SMA/EMA/WMA, ATR, ADX/DI, CCI, Williams %R, RSI-family utilities and the strategy indicator set, plus user packages. |
| Gap | Order-of-magnitude smaller. Not claimed otherwise anywhere in this repository. |

## C-07 — Custom scripting

| Field | Value |
| --- | --- |
| Claim | Pine Script lets users write custom indicators and strategies; non-standard chart types are available through `tickerid` functions. |
| Evidence | [Essential / Non-standard chart types data](https://www.tradingview.com/pine-script-docs/v3/essential/non-standard-chart-types-data/) — documents `heikinashi`, `renko`, `linebreak`, `kagi`, `pointfigure`. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` for the existence of the language. The full language reference was not re-read this pass, so no claim is made about its surface area. |
| Our position | Two separate tracks, deliberately not merged: declarative JSON indicator packages (no code execution, op whitelist) and RSL strategy programs (parsed, validated, sandboxed, budgeted). |
| Difference in kind | Our packages cannot express arbitrary code; that is a governance decision, not an unfinished feature. |

## C-08 — Strategy backtesting claims

| Field | Value |
| --- | --- |
| Claim | "Strategy backtesting" is a listed plan feature. |
| Evidence | [TradingView Subscriptions: Pricing and Features](https://in.tradingview.com/pricing/) lists a "Strategy backtesting" row across plans; the per-plan values were not captured in the page text read this pass. |
| Access date | 2026-12-09 |
| Verdict | `UNVERIFIED` — the page asserts the row exists but the cell contents were not machine-readable, so nothing is claimed about depth, costs, or reporting. |
| Our position | Deterministic product backtest plus walk-forward with out-of-sample confirmed once, and a reproducibility envelope binding a run to its bars and costs. |

## C-09 — Mobile and desktop applications

| Field | Value |
| --- | --- |
| Claim | Mobile and desktop apps exist. |
| Evidence | Not checked this pass. The pricing page has "Mobile apps" and "Desktop app" rows; the values were not captured. |
| Access date | — |
| Verdict | `UNVERIFIED` |
| Our position | Neither a Windows nor an Android application exists in this repository. `D22` and `D23` remain `NOT_IMPLEMENTED`, and no packaging work is claimed. |

## C-10 — Overall product comparison

Not attempted. Comparing a three-phase build against a product with a decade of
commercial development would produce a marketing statement, not a benchmark.
D24 therefore stays `PARTIAL`: the security and performance halves are measured
here, and the competitive half is now a set of dated, cited facts rather than a
claim of parity.
