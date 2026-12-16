# COMPETITIVE BENCHMARK — Faraz Chart and TradingView vs RADAR CHART

| Field | Value |
| --- | --- |
| Version | 2.1.0 — 2026-12-17 (refresh of v2.0.0 of 2026-12-12; the 2026-12-09 edition is preserved verbatim in the History section at the end) |
| Author | Agent 2 |
| Access date | §0 claims re-fetched **2026-12-17** (curl, no login; fetch log with HTTP status, size and SHA-256 prefix in `docs/benchmark/evidence/competitive-2026-12-17/fetch-log.txt`, phrase checks in `quotes.txt`). Sources not listed in §0 keep their **2026-12-12** access date. |
| RADAR CHART tree | RADAR counts in §0 and the corrected OD-01/03/04/05/07 lines: `717abe6` (published, draft PR #3; `FEATURE_INVENTORY.md`). Other "RADAR today" lines describe `2ca488f` and are superseded by `STATUS.md` (canonical statuses, §1/§1a). |
| Rules (directive Part F) | Public, lawful sources only; no proprietary code examined. Exact claims quoted or closely paraphrased with URL and tier. **No superiority or parity claim is made anywhere in this document.** A RADAR CHART "differentiator" below is a design property with code evidence, not a measured advantage. |
| Evidence symbols | ✔ stated on an official page read 2026-12-12 · ✗ stated as not available · ~ partial/plan-gated/inconsistent · ? not found on the pages read (Unverified) |

## 0. Refresh of 2026-12-17 (access date 2026-12-17)

Every row below was fetched live on 2026-12-17 and the quoted phrase was found in the page text (`quotes.txt`). Status words: a claim found verbatim is recorded as **checked 2026-12-17**; one not found stays `UNVERIFIED` (`STATUS.md` §1). No superiority or parity claim is made.

| ID | Claim | URL | Quoted evidence (2026-12-17) | Result |
| --- | --- | --- | --- | --- |
| C-TV-LAYOUT | TV charts per tab by plan | https://www.tradingview.com/pricing/ | compare table "Charts per tab \| 1 \| 2 \| 4 \| 8 \| 16" (Basic…Ultimate); plan cards "2 charts per tab" … "16 charts per tab" | checked 2026-12-17 (unchanged vs 2026-12-12) |
| C-TV-16 | TV up to 16 charts per screen with sync | https://www.tradingview.com/features/ | "Up to 16 charts per screen — Plus synchronized symbols, timeframes, and even drawings." | checked 2026-12-17 |
| C-TV-TYPES | TV chart types | https://www.tradingview.com/features/ | 21-item carousel ("1 / 21") from Volume footprint to Hollow candles, incl. HLC area, Baseline, Step line, Line with markers, High-low, Columns | checked 2026-12-17 (21, unchanged) |
| C-04 | TV Bar Replay: 9 speeds, autoplay/step, synchronised multi-chart replay | https://www.tradingview.com/features/ | "9 replay speeds", "Autoplay and step-by-step mode", "Synchronized multi-chart replay" | checked 2026-12-17 |
| C-TV-REPLAY-TYPES | TV replay does not work on Renko/Kagi/PnF/Range/Line Break | https://www.tradingview.com/support/solutions/43000712747-bar-replay-how-and-why-to-test-a-strategy-in-the-past/ | "The following chart types don't work …" present; start modes incl. "Select date" and random | checked 2026-12-17 |
| C-06 | TV indicator and drawing counts | https://www.tradingview.com/pricing/ ; https://www.tradingview.com/features/ | "400+ pre-built most popular indicators", "150K+ community-powered indicators", "90+ drawing tools" (pricing); "400+ built-in indicators and strategies", "100,000+ public indicators", "90+ smart drawing tools" (features) — the 150K/100K inconsistency persists | checked 2026-12-17 |
| **C-08** | "Strategy backtesting" is a listed plan feature (and what each plan includes) | https://www.tradingview.com/pricing/ | compare-table section "Strategy backtesting": "Basic report metrics" Included on all five plans; "Advanced report metrics", "Export trades in CSV", "Export report in XLSX" Not included on Basic, Included Essential+; "Deep backtesting", "High detalization of historical bars", "Each history tick execution" Included Premium and Ultimate only | **checked 2026-12-17 — exact claim found; no longer `UNVERIFIED`** for the plan-row claim. Depth/quality of the backtester is **not** assessed and remains `UNVERIFIED`. |
| **C-09** | TV mobile and desktop applications exist | https://www.tradingview.com/pricing/ ; https://www.tradingview.com/desktop/ | pricing: plan cards "Web, desktop and mobile apps"; compare table "Mobile apps" (Always at your fingertips / Fully synced / Native push alerts notifications / Android and iOS widgets — Included all plans) and "Desktop app" (Desktop experience, Native multi-monitor support, Tab linking by symbol between windows — Not included on Basic, Included Essential+); desktop page mentions Windows, macOS, Linux and multi-monitor | **checked 2026-12-17 — exact claim found; no longer `UNVERIFIED`** for existence and plan availability. App quality/behaviour not assessed. |
| C-TV-WATCH | TV watchlist custom columns | https://www.tradingview.com/pricing/ | "Custom columns and sorting \| Included" (all plans) | checked 2026-12-17 |
| C-FZ-16 | Faraz up to 16 charts; multi-chart replay | https://faraz.io/features | «نمایش و مقایسه هم‌زمان تا ۱۶ نمودار بدون کاهش سرعت»، «امکان اجرای بار ریپلی به‌صورت هم‌زمان روی همه چارت‌ها» | checked 2026-12-17 |
| C-FZ-PLANS | Faraz Classic 8 / Pro 16 charts | https://faraz.io/plans | «مولتی چارت (تعداد نماد همزمان)» row text `۸۱۶` (Classic / Pro), plans «کلاسیک — تک دستگاهه» and «پرو — چند دستگاهه»; per-feature tier ticks still images (not machine-readable) | checked 2026-12-17 (unchanged) |
| C-FZ-REPLAY | Faraz replay: 9 speeds, adjustable interval, 4 start modes | https://faraz.io/features | «پشتیبانی از ۹ سرعت پخش متفاوت و قابل تنظیم»، «انتخاب نقطه شروع در ۴ حالت روی نمودار، تقویم، اولین کندل و تصادفی» | checked 2026-12-17 |
| C-FZ-TF | Faraz seconds timeframes 1–45 s + custom | https://faraz.io/features | «ارائه تایم‌ فریم‌های ثانیه‌ای استاندارد (۱ تا ۴۵ ثانیه)»، «امکان ساخت تایم‌ فریم سفارشی» | checked 2026-12-17 |
| C-FZ-ALERTS | Faraz 1,000 price + 10 indicator alerts, 4 delivery channels | https://faraz.io/features | «قابلیت فعال‌سازی هم‌زمان ۱۰۰۰ هشدار قیمت و ۱۰ هشدار اندیکاتور»؛ «پیامک، ربات تلگرام، پوش نوتیفیکیشن و پیام درون‌برنامه‌ای» | checked 2026-12-17 |
| C-FZ-IND | Faraz 200+ indicators | https://faraz.io/features | «دسترسی به بیش از ۲۰۰ اندیکاتور کاربردی» | checked 2026-12-17 |
| C-FZ-TYPES | Faraz chart types | https://faraz.io/features | 17 listed: Bars, Candles, Hollow Candles, Volume Candles, Line, Line with Markers, Step Line, Area, HLC Area, Baseline, Columns, High–Low, Heikin Ashi, Renko, Line Break, Kagi, Point & Figure | checked 2026-12-17 (17, unchanged) |
| C-FZ-EXPORT | Faraz data export up to 100,000 candles | https://faraz.io/features | «دسترسی به ۱۰۰۰۰۰ کندل از بازه زمانی دلخواه» | checked 2026-12-17 |
| C-FZ-APP | Faraz delivered as an installable web app | https://faraz.io/features | «بدون استور و بدون فایل نصبی» (iPhone/iPad, Android, Windows, Mac) | checked 2026-12-17 |

RADAR CHART counts for the same rows (code truth at `717abe6`, `FEATURE_INVENTORY.md`): 13 UI chart types; 9 layouts up to 16 charts, no plan tier; 9 replay speeds incl. multi-chart replay; 17 drawing tools; 26 timeframe presets (1/5/15/30 s presets; tick/range/volume refused without tick data); 65 indicator specs (64 implemented + 1 owner-gated) of which the web dialog offers 10. These are counts, not quality comparisons.

Not re-checked on 2026-12-17 (keep 2026-12-12 access date): S-FZ-4…S-FZ-8, S-TV-5…S-TV-9 and the shortcut page.

## 1. Sources

| ID | URL | What it established |
| --- | --- | --- |
| S-FZ-1 | https://faraz.io | Feature list (chart types, multi-chart, economic calendar, events on chart, bar replay, watchlist, second timeframes, price alerts, indicator alerts, proprietary indicators, templates, data download, "نمودار تعدیلی بورس" adjusted TSE charts, analysis autosave); replay "پشتیبانی از ۹ سرعت پخش متفاوت", "قابلیت اجرا روی مولتی‌چارت", "تنظیم گام زمان‌بندی (Replay Intervals)"; alerts by price, indicator, economic event via "پیامک، تلگرام، پوش نوتیفیکیشن و پیام درون‌برنامه‌ای"; "۶,۰۰۰+ نماد", "۱۲+ بازار" |
| S-FZ-2 | https://faraz.io/plans | Two plans: Classic ("تک دستگاهه", 26,000 toman/day on the 1-day option) and Pro ("چند دستگاهه", 44,000 toman/day); "مولتی چارت (تعداد نماد همزمان)" row reads `۸۱۶` = **8 Classic / 16 Pro**. The per-feature tier tick marks are images and were not machine-readable (every cell renders as "-"), so tier assignment of other rows is **Unverified**. FAQ titles mention multi-device, data export, Bar Replay differences between plans, economic-event alerts. |
| S-FZ-3 | https://faraz.io/features | "نمایش و مقایسه هم‌زمان تا ۱۶ نمودار"; "همگام‌سازی خودکار ابزارها، ترسیم‌ها و اندیکاتورها"; replay on all charts, adjustable step resolution, 9 speeds, start point in 4 modes (on chart, calendar, first candle, random); second timeframes "۱ تا ۴۵ ثانیه" + custom; "۱۰۰۰ هشدار قیمت و ۱۰ هشدار اندیکاتور" simultaneously, delivered without the platform open, 4 channels; watchlist: custom lists, grouping/folders, colour tags, sort by price/% change; "بیش از ۲۰۰ اندیکاتور" incl. exclusive ones; 17 chart types listed (Bars, Candles, Hollow, Volume candles, Line, Line with markers, Step line, Area, HLC area, Baseline, Columns, High–Low, Heikin Ashi, Renko, Line Break, Kagi, Point & Figure); autosave synced to account; data export "۱۰۰۰۰۰ کندل"; indicator/tool/chart templates; installation as a **web app (PWA)** on Android/iOS/Windows/Mac "بدون استور و بدون فایل نصبی" |
| S-FZ-4 | https://faraz.io/about | Company نوآوران داده‌پرداز فراز, since 1399; markets: بورس تهران، بورس کالا و آتی، ارزهای دیجیتال، شاخص‌های جهانی، طلا و ارز ایران، CME; international data from OANDA, FXCM, FOREXCOM, PEPPERSTONE, BINANCE, CME/CBOT/COMEX/NYMEX; states it provides no signals/advice/trading |
| S-FZ-5 | https://faraz.io/markets | Data sources incl. بورس تهران، بورس کالای تهران، اتحادیه طلا و جواهر تهران، نوبیتکس, TradingView, Binance, OANDA, FOREXCOM, FXCM, Pepperstone, CME Group |
| S-FZ-6 | https://faraz.io/blog/help-center/how-to-set-the-date-in-the-chart | Shamsi (Jalali) date format option in Settings → Scales and Lines → Date format; **"محور زمان نمودار همچنان به صورت میلادی است"** — the time axis stays Gregorian, the Jalali date appears when hovering a candle (page updated آبان ۱۲, ۱۴۰۴) |
| S-FZ-7 | https://faraz.io/blog/help-center/go-to-feature-training/ | Go To (Alt+G) date navigation: "تاریخ به صورت میلادی در دسترس است" — Gregorian input only |
| S-FZ-8 | https://faraz.io/blog/learn/price-adjustment-bourse/ | Adjusted TSE charts in all timeframes with two adjustment types (capital increase; capital increase + cash dividend) and event markers; staff comment: highest timeframe offered is 12-month |
| S-TV-1 | https://www.tradingview.com/pricing/ | Plans Basic/Essential/Plus/Premium/Ultimate; compare table: charts per tab 1/2/4/8/16; saved layouts 1/5/10/∞/∞; custom intervals Essential+; predefined seconds Plus+; custom seconds and tick-based intervals Ultimate; custom range bars Essential+; "400+ pre-built most popular indicators" and "150K+ community-powered indicators" all plans; "90+ drawing tools"; volume candles Premium+; Pine Script all plans; multi-timeframe analysis all plans; deep backtesting Premium+; export trades CSV / report XLSX Essential+; active technical alerts 0/20/100/400/1,000; watchlist alerts Premium 2 / Ultimate 15; multi-condition alerts Plus+; webhook Essential+; alert duration 1 month (Basic) / 2 months / unlimited (Premium+); AI Copilot paid add-on except Ultimate; MCP 10/20/50/500 requests/day; desktop app Essential+ with "Native multi-monitor support"; mobile apps all plans; Bar Replay "Indicators replay" all plans, minute history 180 days (Essential) … tick history 7 days (Ultimate) |
| S-TV-2 | https://www.tradingview.com/features/ | "Up to 16 charts per screen … synchronized symbols, timeframes, and even drawings"; 21 chart types incl. Volume footprint, TPO, Session volume profile, Candles, Bars, Volume candles, Range, Heikin Ashi, Renko, Line break, P&F, Kagi, Area, HLC area, Baseline, Line, Step line, Line with markers, High-low, Columns, Hollow candles; "400+ built-in indicators and strategies", "100,000+ public indicators", "90+ smart drawing tools", candlestick pattern recognition, auto chart patterns, multi-timeframe analysis; Bar Replay: "9 replay speeds", "Autoplay and step-by-step mode", "Drawing objects and indicators for replay analysis", "Synchronized multi-chart replay", "Selectable update intervals"; alerts: 13 built-in price conditions, alerts on drawing tools, Pine alerts, watchlist alerts, multi-condition up to five; Pine Editor: autocomplete, version control, profiler, logs; strategy tester: metrics, spreadsheet download, shareable reports, deep testing mode; screeners: "400+ filter fields", six screeners |
| S-TV-3 | https://www.tradingview.com/support/solutions/43000703396-drawing-tools-available-on-tradingview | Full drawing catalogue (trend tools 9 + 4 channels + 4 pitchforks; 11 Fibonacci + 4 Gann; 7 pattern + 3 cycle tools; forecasting incl. long/short position; anchored VWAP, fixed-range and anchored volume profile; price/date range; 10 shapes; brushes/arrows; 9 annotation tools; image/posts/icons); magnets, "Lock all drawings", undo via Ctrl+Z, drawing sync across layouts |
| S-TV-4 | https://www.tradingview.com/support/solutions/43000712747-bar-replay-how-and-why-to-test-a-strategy-in-the-past | Start point: select bar / select date / first available day / random bar; Forward step; replay on one or all charts, time-synchronised across intervals; session auto-saved and restorable; hotkeys Shift+↓ play/pause, Shift+→ step; **"The following chart types don't work with Bar Replay — Renko, Kagi, PnF, Range, Line Break, Volume footprint, Time Price Opportunity"**; not with spread or tick-based charts; no new server-side alerts during replay; no backward step documented |
| S-TV-5 | https://www.tradingview.com/support/solutions/43000520149-introduction-to-tradingview-alerts/ | Price / technical / watchlist alert types; created on series, indicators, chart patterns, strategies, drawings; delivery: app, toast, email, webhook, sound, plain text; standard alert max lifetime two months, open-ended on Premium/Ultimate |
| S-TV-6 | https://www.tradingview.com/support/solutions/43000746975-tradingview-layouts-a-quick-guide/ | Named layouts, autosave, CSV export of chart data; multi-chart sync of symbol, interval, crosshair "and more"; drawings belong to a symbol; sync drawings in layout or globally |
| S-TV-7 | https://www.tradingview.com/pine-script-docs/welcome/ | Pine Script v6; cloud-executed with limits on data requests, execution time, memory, script size; "more than 150,000 Community Scripts, half of which are open-source" |
| S-TV-8 | https://www.tradingview.com/pine-script-docs/concepts/other-timeframes-and-data/ | `request.security()` HTF data; `lookahead` default `barmerge.lookahead_off`; enabling `lookahead_on` can leak future data — "Programmers should exercise extreme caution" (advisory, not enforced); up to 40 unique requests (64 on Ultimate) |
| S-TV-9 | https://www.tradingview.com/pine-script-docs/concepts/strategies/ | Strategy report (Metrics, Trades, Properties), XLSX download, Deep Backtesting, broker emulator, commission/slippage, margin; warning that strategies on non-standard charts (Heikin Ashi, Renko, line break, Kagi, P&F, range) use synthetic prices and "typically produce unrealistic results" |
| (not retrievable) | https://www.tradingview.com/support/shortcuts/ | Page is rendered client-side; the plain fetch returned no content. Keyboard-shortcut claims beyond S-TV-3/S-TV-4 are **Unverified**. |

### Inconsistencies found in the sources (recorded, not resolved)

1. S-TV-1 plan cards list "Volume candles", "Predefined/Custom second intervals" and "Tick-based intervals" under **Essential**, while the compare table on the same page puts volume candles at **Premium+**, predefined seconds at **Plus+**, custom seconds and ticks at **Ultimate** only.
2. Drawing-tool count: "90+" (S-TV-1, S-TV-2) vs "110+ smart drawing tools" in the owner matrix (scraped 2026-12-08).
3. Community scripts: "150K+" (S-TV-1), "more than 150,000" (S-TV-7) vs "100,000+ public indicators" (S-TV-2).
4. Owner matrix row "Replay on Range / Volume / Renko bars — ~ (Range bars: yes …)": S-TV-4 now says Range, Renko, Kagi, PnF, Line Break **do not work** with Bar Replay.
5. Owner matrix row "Save / export replay session — ✗" for TradingView: S-TV-4 documents automatic save/restore of a replay session (no export documented) → "~".
6. Faraz tier: S-FZ-2 shows only the multi-chart limits as text; whether replay, data export, economic-calendar alerts etc. are Pro-only cannot be read from the page.

## 2. Per owner dimension

Each block: **Competitors** (with source IDs) · **RADAR CHART today** (code path, Part J status) · **Gap** · **Differentiation basis** (design property with code evidence, or planned task — never a superiority claim).

### OD-01 Chart Types
- **Competitors:** TV 21 types incl. footprint/TPO/session VP, baseline, HLC area, step line, line+markers, high-low, columns (S-TV-2); volume candles Premium+ (S-TV-1, inconsistent). Faraz lists 17 types incl. volume candles, baseline, HLC area, columns, high-low, Renko, Line Break, Kagi, P&F (S-FZ-3). Range bars: TV ✔ (S-TV-2); Faraz ? (not listed).
- **RADAR today (`717abe6`):** 13 UI chart types — 8 styles (candles, hollow, volume candles, OHLC bars, line, area, baseline, Heikin-Ashi) + 5 derived (Renko, range, line break, Kagi, P&F) (`apps/web/src/ui-state.js:30-45`); volume/tick/second bars in chart-core only. Renders in headless Chromium (`apps/web/e2e/chart-types.spec.mjs`); DEF-A6-001 fixed. ~~7 render styles … not rendering in a real browser~~ (2ca488f).
- **Gap:** baseline, HLC area, step line, line+markers, columns, high-low, footprint/TPO; exact 10R semantics (DEF-A2-008). Tasks T-010, T-020, T-021, T-022.
- **Differentiation basis:** constructions declare `backtrackable` (`constructions.js build()`); 10R/100R/1000R as named constructions inherited from upstream `forex_provider.py` (neither competitor page names them).

### OD-02 Timeframes
- **Competitors:** TV custom min/h/D/W/M (Essential+), seconds (Plus+/Ultimate), ticks (Ultimate), custom range bars (Essential+) (S-TV-1). Faraz seconds 1–45 s + custom (S-FZ-3); max 12-month (S-FZ-8); Jalali display on hover only, axis Gregorian (S-FZ-6); Go To Gregorian only (S-FZ-7).
- **RADAR today:** catalog s/m/h/D/W/M, T, R, V (`timeframe.js timeframeCatalog`) — Implemented + Tested (UTC only); fixture adapter ignores timeframe (DEF-A2-004).
- **Gap:** session calendars, Jalali axis/navigation, native/resampled labels. Tasks T-011, T-024, T-025, T-041, T-042, T-043.
- **Differentiation basis (planned):** a Jalali **time axis** and Jalali Go-To (T-042) — the Faraz pages read state axis and Go-To remain Gregorian; TV pages read mention no Jalali. Typed refusal for lower-from-higher conversion exists upstream (`domain/timeframe_spec.py`).

### OD-03 Multi-Chart Layouts
- **Competitors:** TV 1/2/4/8/16 charts per tab by plan, named saved layouts 1/5/10/∞, sync symbol/interval/crosshair, native multi-monitor in desktop app (S-TV-1, S-TV-6). Faraz 8 (Classic) / 16 (Pro), layouts with sync of symbol, interval, crosshair, time, date range; drawings/indicators sync (S-FZ-2, S-FZ-3).
- **RADAR today (`717abe6`):** 9 layouts 1, 2v, 2h, 3, 4, 6, 8, 12, 16 (`workspace.js:13-25`), sync channels and link groups A–D; browser-tested (`layouts.spec.mjs`). ~~1, 2v, 2h, 4~~ (2ca488f).
- **Gap:** >4 charts, link groups, named layouts, detach/multi-monitor. Tasks T-036..T-039, T-063.
- **Differentiation basis:** versioned workspace document with explicit migration and typed corrupt-document error (`workspace.js SCHEMA_VERSION = 2`, `parseWorkspace`).

### OD-04 Drawing Tools
- **Competitors:** TV "90+" tools, full catalogue, lock, magnets, undo, nested groups (Essential+), drawing sync (S-TV-1, S-TV-3, S-TV-6). Faraz: "مجموعه کامل ابزارهای ترسیمی، تحلیلی، و هندسی", risk-management calculators, autosave to account (S-FZ-3) — individual tools not enumerated on the pages read (?).
- **RADAR today (`717abe6`):** 17 drawing types (`drawings.js:15-33`) with lock, groups, undo/redo, JSON import/export; real-mouse browser specs for all 17 (`drawings-tools.spec.mjs`). ~~7 types; DEF-A2-002; DEF-A2-003~~ (2ca488f).
- **Gap:** most of the catalogue, undo/redo, groups, import/export. Tasks T-030..T-035.
- **Differentiation basis:** anchors stored in data space with explicit dangling-anchor projection (`drawings.js projectDrawing`), versioned export with checksum (planned T-034).

### OD-05 Indicators
- **Competitors:** TV 400+ built-in, 150K+ community, indicators-on-indicators, volume profile, auto chart patterns (plan-gated) (S-TV-1, S-TV-2). Faraz 200+ incl. proprietary (S-FZ-3).
- **RADAR today (`717abe6`):** 65 specs = 64 implemented + 1 owner-gated (`indicators/specs.js`), each implemented spec with an independent Python reference (`tests/reference`); the web indicator dialog offers 10 (`indicators.js INDICATOR_CATALOG`). ~~10~~ (2ca488f).
- **Gap:** count (order of magnitude), volume profile, patterns, market structure, OBV/VWAP/NHR/A-D regression. Tasks T-026..T-029, T-061, T-062.
- **Differentiation basis:** per-indicator mathematical contract + independent reference test (planned T-027/T-028; reference comparison already found a real DI warm-up defect per `STATUS.md` D07). Neither competitor page read publishes formula/warm-up/repaint contracts (owner matrix ✗/✗; not re-verified beyond absence on pages read).

### OD-06 Custom Indicators / Scripting
- **Competitors:** TV Pine Script v6, cloud IDE with autocomplete, version control, profiler, logs; cloud resource limits (S-TV-2, S-TV-7). Faraz: no scripting found on pages read (?).
- **RADAR today:** declarative JSON packages with op whitelist and limits (`indicator-package.js`) — Implemented + Tested; no editor.
- **Gap:** editor/IDE, persistence, export. Tasks T-014, T-027, T-070.
- **Differentiation basis:** packages cannot express arbitrary code (op whitelist `ALLOWED_OPS`; no eval) — a governance property, verifiable by test.

### OD-07 Bar Replay
- **Competitors:** TV 9 speeds, autoplay/step, drawings + indicators in replay, synchronised multi-chart replay, start modes incl. random, session auto-save; **not** on Renko/Kagi/PnF/Range/Line Break/tick charts; forward step only (S-TV-2, S-TV-4). Faraz 9 speeds, multi-chart replay, adjustable step, 4 start modes (S-FZ-1, S-FZ-3).
- **RADAR today (`717abe6`):** 9 speeds 0.25x–10x (`replay.js:30`), seek, forward, backward with typed `NOT_BACKTRACKABLE` refusal, audit events, multi-chart replay; browser specs pass except the keyboard-step spec (DEF-W4-001). ~~4 speeds (stub DOM)~~ (2ca488f).
- **Gap:** 9 speeds, multi-chart sync, random/calendar start, session save. Tasks T-050..T-053.
- **Differentiation basis:** documented backward stepping with typed refusal and an audit record per replay event (`replay.js #record`); replay on derived constructions is a plausible area because S-TV-4 excludes them — **only after** T-052 proves no-lookahead on those constructions.

### OD-08 Alerts and Monitoring
- **Competitors:** TV price/technical/watchlist alerts, drawing alerts, multi-condition (up to 5), webhooks, plan quotas, expiry (S-TV-1, S-TV-2, S-TV-5). Faraz 1,000 price + 10 indicator alerts, economic-event alerts, SMS/Telegram/push/in-app (S-FZ-1, S-FZ-3).
- **RADAR today:** upstream governed alert engine behind `/api/alerts/*` — Implemented (API), no UI; external delivery gated closed (`EXTERNAL_NOTIFICATIONS_ENABLED=0`).
- **Gap:** UI, product tests, MTF/structure alerts. Tasks T-056..T-058.
- **Differentiation basis:** audit trail + trust-aware firing (upstream `domain/governed_alerts.py`), to be proven by T-057. External channels stay owner-gated.

### OD-09 Watchlists and Screener
- **Competitors:** TV unlimited watchlists (paid), 1,000 symbols each, import/export, custom columns; six screeners, 400+/500+ fields (S-TV-1, S-TV-2). Faraz watchlist with lists, folders, colour tags, sorting over Iran bourse, gold/FX, crypto, forex (S-FZ-3); screener not found (?).
- **RADAR today:** screener + filter DSL APIs (upstream, mounted) incl. individual/institutional fields (`engines/filter_dsl.py` "حجم خرید حقیقی"…); no watchlist UI.
- **Gap:** watchlist UI, screener UI, Iran metadata. Tasks T-044, T-047, T-059, T-060.
- **Differentiation basis:** as-of + trust class on each row (planned T-060) and حقیقی/حقوقی filter fields already in the upstream DSL.

### OD-10 Multi-Timeframe Analysis
- **Competitors:** TV `request.security()` with lookahead **off by default but user-switchable**, warnings only (S-TV-8); "Multi-timeframe analysis" listed for all plans (S-TV-1, meaning not specified). Faraz ? (not found).
- **RADAR today:** `mtf.js` resample/align/alignment matrix/`assertNoLookahead`, closed-bucket-only rows — Implemented + Tested.
- **Gap:** session-calendar isolation, UI in real browser, owner consistency test. Tasks T-054, T-055.
- **Differentiation basis:** look-ahead is **refused**, not optional (`mtf.js assertNoLookahead`, `no-lookahead.test.js`) — contrast with the advisory `lookahead` parameter documented in S-TV-8.

### OD-11 Strategy Scripting Language
- **Competitors:** TV Pine v6 strategies (S-TV-7, S-TV-9). Faraz ? (not found).
- **RADAR today:** RSL-1.0.0 upstream engine (`engines/strategy_dsl/*`) — Implemented + Tested upstream; no editor; execution disabled on product route.
- **Gap:** editor, diagnostics UI, templates. Task T-070. **No Pine compatibility is or may be claimed.**
- **Differentiation basis:** typed AST, function whitelist, resource budgets, sandbox tests upstream (`test_strategy_dsl_sandbox.py`).

### OD-12 Backtesting
- **Competitors:** TV strategy report, XLSX/CSV export (Essential+), deep backtesting (Premium+), broker emulator, commissions/slippage; warns results on non-standard charts are unrealistic (S-TV-1, S-TV-9). Faraz: Bar Replay described as a way to back-test manually (S-FZ-1); no automated backtester found (?).
- **RADAR today:** upstream backtest + execution model; product reproducibility envelope with bars digest and `TRUST_CONTRADICTION` (`services/chart_api/backtest_envelope.py`) — Implemented + Tested.
- **Gap:** report UI, owner protocol tests. Tasks T-071, T-072.
- **Differentiation basis:** reproducibility digest and trust propagation (`test_backtest_envelope.py`, 20 tests).

### OD-13 Walk-Forward and Out-of-Sample
- **Competitors:** none found on the TV/Faraz pages read (?). Owner matrix records ✗/✗.
- **RADAR today:** upstream walk-forward + holdout incl. WFE (`engines/backtest_product.py:1708-1722`) — Implemented + Tested.
- **Gap:** product surfacing, UI, export. Task T-073.
- **Differentiation basis:** existing engine (verifiable by tests), not a claim about competitors beyond "not found on pages read".

### OD-14 Robustness and Risk Analytics
- **Competitors:** TV long/short position tools (S-TV-3), strategy report risk metrics (S-TV-9); Faraz "ابزارهای محاسباتی جهت مدیریت ریسک" (S-FZ-3). Monte Carlo/bootstrap/multiple-testing: not found (?).
- **RADAR today:** optimizer with Bonferroni disclosure, regime slices (upstream) — Implemented / Unverified at product level.
- **Gap:** Monte Carlo, bootstrap, sensitivity, risk-reward drawing. Tasks T-074, T-032.

### OD-15 AI Chart Analysis
- **Competitors:** TV AI Copilot (Ultimate; paid add-on otherwise), AI Screener scans, AI alert generations, MCP server requests — all plan-quota'd (S-TV-1). Faraz: none found (?).
- **RADAR today:** refusal seam (`services/chart_api/ai_analysis.py`, `AI2_DISABLED`/`AI2_NO_PROVIDER`), deterministic analyst upstream (`engines/symbol_analyst.py`) — LLM Owner-gated.
- **Gap:** typed evidence-linked analysis contract and UI. Tasks T-090..T-092.
- **Differentiation basis:** every claim must carry an evidence id and data cutoff (schema-enforced, planned T-090); analysis available without an LLM via the deterministic analyst. No claim about the quality of TV's Copilot is made.

### OD-16 AI Strategy Designer · OD-17 AI Research Loop and Memory
- **Competitors:** TV "AI alert generations" (S-TV-1) is the nearest documented item; no NL→strategy designer, walk-forward research loop or research memory found on pages read (?). Faraz: none found.
- **RADAR today:** lifecycle state machine (`services/chart_api/lifecycle.py`), research-memory/G2 modules imported but not mounted — gated.
- **Gap/Tasks:** T-013, T-014, T-093..T-097.
- **Differentiation basis (design):** human-only approval, author ≠ approver, no automatic promotion (`test_lifecycle.py`); must be backed by real authentication (DEF-A2-006) before it means anything.

### OD-18 Mobile (Android) · OD-19 Desktop (Windows)
- **Competitors:** TV mobile apps all plans with native push and widgets; desktop app Essential+ with native multi-monitor and tab linking (S-TV-1). Faraz: installable **web app (PWA)** for Android/iOS/Windows/Mac, "بدون استور و بدون فایل نصبی" (S-FZ-3); multi-device on Pro (S-FZ-2).
- **RADAR today:** no Android or Windows product — Blocked (H-04).
- **Gap/Tasks:** T-080..T-082. Note: the directive forbids presenting a PWA/WebView as the Android/Windows deliverable; Faraz's PWA route is recorded as competitor fact only.

### OD-20 Performance · OD-21 Security · OD-23 Reliability
- **Competitors:** no measurable public benchmark found; TV states alerts run on servers and Pine has execution-time limits (0.5 s Basic, 40 s, 100 s Ultimate — S-TV-1); Faraz states fast, lag-free execution (S-FZ-3) without numbers. These are marketing statements, not benchmarks, and are not compared.
- **RADAR today:** API/core micro-benchmarks (Provisional); gates CI verified; no authentication (DEF-A2-006).
- **Tasks:** T-083, T-084, T-013, T-014, T-015.

### OD-22 Persian and Iran-Market Support
- **Competitors:** Faraz: Iranian company and Persian UI; Tehran Stock Exchange, IME and futures, Tehran gold union data (S-FZ-4, S-FZ-5); adjusted TSE charts with two adjustment types and event markers (S-FZ-8); Jalali date on hover with Gregorian axis (S-FZ-6); Gregorian Go-To (S-FZ-7). دامنه نوسان overlay, حقیقی/حقوقی flow, TSE holiday calendar: **not found on pages read (?)**. TV: no Iranian exchange or Jalali calendar found on pages read (?) — absence is not proof of non-existence.
- **RADAR today:** fa/en UI strings with RTL (`apps/web/src/ui-state.js`), Persian trust labels (`trust.js TRUST_LABELS_FA`); no Jalali, no TSE calendar, no price band, no adjusted series.
- **Gap/Tasks:** T-040..T-047, T-024. Additionally **corporate-action adjusted series** (capital increase; + cash dividend) — a Faraz feature not yet in the register; added as recommendation R-1 below.
- **Differentiation basis (planned, unproven):** Jalali time axis and Jalali Go-To (T-042); declared, versioned TSE/IFB session + holiday calendars with typed `UNDECLARED` refusal (T-043); price-band overlay (T-045) and individual/institutional flow panel (T-046) with trust labels. All require admitted data (OD-Q4) before any coverage claim.

### OD-24 Import, Export and Research Artifacts
- **Competitors:** TV chart-data CSV export (Plus+), trades CSV / report XLSX (Essential+), watchlist import/export (S-TV-1, S-TV-6, S-TV-9). Faraz data export of up to 100,000 candles "با فرمت‌های استاندارد" (S-FZ-3); file format details not read on an opened page, so not claimed.
- **RADAR today:** CSV import, workspace serialisation, backtest envelope digests.
- **Gap/Tasks:** T-034, T-038, T-053, T-060, T-071, T-073.
- **Differentiation basis:** SHA-256 manifests and provenance per artifact (planned) — reproducibility, not volume.

## 3. Recommendations from this review (for the task register)

| ID | Recommendation | Evidence | Proposed owner |
| --- | --- | --- | --- |
| R-1 | Add **adjusted TSE series** (capital increase; capital increase + cash dividend) with event markers, computed from admitted corporate-action data, labelled with trust class | S-FZ-8; upstream has a corporate-action taxonomy without admitted dataset (upstream capability matrix §2) | A4 (new task T-048) |
| R-2 | Replay start modes: select bar, calendar date (Jalali + Gregorian), first bar, random | S-TV-4, S-FZ-3 | A3 (fold into T-050/T-053) |
| R-3 | Second-based timeframes in the picker beyond 1/5/15/30 s (e.g. 45 s) only when tick/second data exists; otherwise typed refusal | S-FZ-3; directive D2 "never silently convert" | A4 (T-024/T-025) |
| R-4 | Economic/corporate event markers on chart (TSE disclosures when admitted) | S-FZ-1, S-FZ-3, S-TV-6 | A4/A5 (later stage) |
| R-5 | Keyboard shortcut map aligned with common conventions (Ctrl+Z/Ctrl+Y, Shift+↓/Shift+→ for replay, Alt+G go-to) | S-TV-3, S-TV-4, S-FZ-7 | A3 (T-064) |


## History — 2026-12-09 edition (preserved verbatim; superseded)

2026-12-17 note: C-08 and C-09 below were re-checked in §0 and the exact claims were found on the live pricing page; their `UNVERIFIED` verdicts in this preserved history are superseded for the plan-row/existence claims only. RADAR's own replay speed count at `717abe6` is nine ("four" below was true at `f4728c6`).

Corrections found by this review: C-04 "five speeds" is wrong (code has four, `apps/web/src/panels.js:31`); C-08 and C-09 are now answerable from the S-TV-1 compare table (strategy-backtesting rows; mobile and desktop app rows); C-03's "Expert" plan name does not appear on the 2026-12-12 pricing page (plans are Basic/Essential/Plus/Premium/Ultimate).

### Competitive benchmark — TradingView

Access date for every source below: **2026-12-09**. Nothing here is a superiority
claim. Each row records what a public TradingView page currently says, whether
this product has an equivalent, and where this product is plainly behind.

The Phase 1–2 documents left every competitor cell `UNVERIFIED` because the
execution order required public evidence before any claim. This document is that
check. A claim is only marked `VERIFIED` when a public page states it in its own
words; where two public pages disagree, both are cited and the disagreement is
recorded instead of resolved by preference.

#### C-01 — Chart types available

| Field | Value |
| --- | --- |
| Claim | TradingView offers 20+ chart types, including the price-based Renko, Kagi, Point & Figure, Line Break and Range charts. |
| Evidence | [Chart types available on TradingView](https://www.tradingview.com/support/solutions/43000703407-chart-types/) — "TradingView Supercharts offer 20+ chart types"; the same page lists Renko, Line break, Kagi, Point and figure, Range under price-based charts. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Implemented: candles, hollow candles, volume candles, bars, line, area, Heikin-Ashi, plus Renko, Kagi, Point & Figure, Line Break, range and volume/tick bars. Our derived types are drawn as candles or line over a derived series (`apps/web/src/chart-view.js`, `resolveChartType`), not as a native library series type. |
| Gap | TradingView renders these as first-class series with their own axis and interaction behaviour. Ours is a faithful data construction with a simpler rendering path. |

#### C-02 — Professional chart types and the library tier

| Field | Value |
| --- | --- |
| Claim | Renko, Kagi, Point & Figure and Line Break are only available in the Trading Platform product; the Advanced Charts library ships 12 types. |
| Evidence | [Key features](https://www.tradingview.com/charting-library-docs/latest/getting_started/Key-Features) — "The types below are available in the Trading Platform only. Renko / Point-and-Figure / Line Break / Kagi"; [Introduction](https://www.tradingview.com/charting-library-docs/latest/introduction/) — "14+ chart types" on the library summary page. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` for the tier restriction. The two pages give different totals ("14+" versus 12 enumerated); that inconsistency is recorded, not reconciled. |
| Our position | No tiers. All implemented types are available in one product. |

#### C-03 — Multi-chart layouts

| Field | Value |
| --- | --- |
| Claim | Multi-chart layout exists and is gated by plan: Basic 1, Essential 2, Plus 4, Premium 8, Ultimate 16 charts per tab. |
| Evidence | [How to enable the multi-chart mode](https://www.tradingview.com/support/solutions/43000629990-how-to-enable-the-multi-chart-mode/) (2/4/8 for Essential/Plus/Premium); [Layouts, charts, drawings, indicators](https://www.tradingview.com/support/solutions/43000692404-layouts-charts-drawings-indicators-and-their-interaction/) ("There can be from 1 to 16 charts in the layout"); [Why chart connections are limited](https://www.tradingview.com/support/solutions/43000694474-why-chart-connections-are-limited/) (10 for Expert, 16 for Ultimate). |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | 1, 2 (vertical and horizontal) and 4 panes with synchronised crosshair and time, as required by the order. |
| Gap | Above four panes we have nothing. This is a real limitation, stated plainly, and it is not scheduled. |

#### C-04 — Bar Replay

| Field | Value |
| --- | --- |
| Claim | Bar Replay supports 9 speeds, autoplay and step-by-step, drawing and indicator interaction during replay, and synchronised multi-chart replay. |
| Evidence | [TradingView Features](https://www.tradingview.com/features/) — "9 replay speeds / Autoplay and step-by-step mode / Synchronized multi-chart replay"; [Bar Replay: how and why to test a strategy in the past](https://www.tradingview.com/support/solutions/43000712747-how-do-i-use-bar-replay/) — speed adjustment before or during playback, single-step Forward, replay across all charts in the layout. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Deterministic replay with play/pause, forward, backward (only where the construction is backtrackable), seek, and five speeds; audit trail of replay events. |
| Gap | No synchronised replay across panes: our replay controller drives one chart session. Backward stepping is refused for derived constructions rather than approximated. TradingView does not document an equivalent refusal. |

#### C-05 — Replay interval and historical depth

| Field | Value |
| --- | --- |
| Claim | Minimum replay interval is 1 second for second-based charts and 1 minute for intraday and daily; weekly and monthly replay at a one-day interval. |
| Evidence | [How to select replay interval for the Bar Replay](https://www.tradingview.com/support/solutions/43000739158-how-to-select-replay-interval-for-the-bar-replay/) |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` |
| Our position | Replay step size follows the series timeframe; there is no separate replay interval setting. |
| Gap | Our replay cannot run at a finer interval than the loaded series. |

#### C-06 — Indicator library size

| Field | Value |
| --- | --- |
| Claim | The consumer product ships "400+ built-in indicators and strategies"; the charting library ships "more than 100". |
| Evidence | [TradingView Features](https://www.tradingview.com/features/) — "400+ built-in indicators and strategies"; [Indicators — Advanced Charts](https://www.tradingview.com/charting-library-docs/latest/ui_elements/indicators) — "support more than 100 indicators". |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED`, with the two products' counts recorded separately. |
| Our position | The migrated implementation surface: SMA/EMA/WMA, ATR, ADX/DI, CCI, Williams %R, RSI-family utilities and the strategy indicator set, plus user packages. |
| Gap | Order-of-magnitude smaller. Not claimed otherwise anywhere in this repository. |

#### C-07 — Custom scripting

| Field | Value |
| --- | --- |
| Claim | Pine Script lets users write custom indicators and strategies; non-standard chart types are available through `tickerid` functions. |
| Evidence | [Essential / Non-standard chart types data](https://www.tradingview.com/pine-script-docs/v3/essential/non-standard-chart-types-data/) — documents `heikinashi`, `renko`, `linebreak`, `kagi`, `pointfigure`. |
| Access date | 2026-12-09 |
| Verdict | `VERIFIED` for the existence of the language. The full language reference was not re-read this pass, so no claim is made about its surface area. |
| Our position | Two separate tracks, deliberately not merged: declarative JSON indicator packages (no code execution, op whitelist) and RSL strategy programs (parsed, validated, sandboxed, budgeted). |
| Difference in kind | Our packages cannot express arbitrary code; that is a governance decision, not an unfinished feature. |

#### C-08 — Strategy backtesting claims

| Field | Value |
| --- | --- |
| Claim | "Strategy backtesting" is a listed plan feature. |
| Evidence | [TradingView Subscriptions: Pricing and Features](https://in.tradingview.com/pricing/) lists a "Strategy backtesting" row across plans; the per-plan values were not captured in the page text read this pass. |
| Access date | 2026-12-09 |
| Verdict | `UNVERIFIED` — the page asserts the row exists but the cell contents were not machine-readable, so nothing is claimed about depth, costs, or reporting. |
| Our position | Deterministic product backtest plus walk-forward with out-of-sample confirmed once, and a reproducibility envelope binding a run to its bars and costs. |

#### C-09 — Mobile and desktop applications

| Field | Value |
| --- | --- |
| Claim | Mobile and desktop apps exist. |
| Evidence | Not checked this pass. The pricing page has "Mobile apps" and "Desktop app" rows; the values were not captured. |
| Access date | — |
| Verdict | `UNVERIFIED` |
| Our position | Neither a Windows nor an Android application exists in this repository. `D22` and `D23` remain `NOT_IMPLEMENTED`, and no packaging work is claimed. |

#### C-10 — Overall product comparison

Not attempted. Comparing a three-phase build against a product with a decade of
commercial development would produce a marketing statement, not a benchmark.
D24 therefore stays `PARTIAL`: the security and performance halves are measured
here, and the competitive half is now a set of dated, cited facts rather than a
claim of parity.
