# Calendars and market sessions (Agent 4)

Code: `packages/chart-core/src/calendar/` (exported from `@radar/chart-core` and `@radar/chart-core/calendar`).

## Jalali conversion
- Own implementation (`jalali.js`) of the Borkowski (1996) break-year scheme; range Jalali 1..3177; typed `CalendarError` (`CALENDAR_OUT_OF_RANGE`, `CALENDAR_PARSE`, `CALENDAR_INVALID`).
- Validation: `test/calendar.test.js` (exhaustive round-trip of every day 1300–1500, anchors 1403/01/01=2024-03-20, 1404/01/01=2025-03-21, leap years) and the **independent** Python derivation `tests/reference/test_jalali_reference.py` (Meeus ch.27 equinox + ΔT + true-noon rule at 52.5°E; shares no code with chart-core).
- Instants are converted to civil dates through ICU (`Intl.DateTimeFormat`, zone `Asia/Tehran` by default), so historical Iranian DST is honoured.

## Market calendars (versioned)
| id | version | status | zone | trading days | phases |
|---|---|---|---|---|---|
| IR_TSE | IR_TSE@2026.12.r1 | PROVISIONAL | Asia/Tehran | Sat–Wed | PRE_OPEN 08:45–09:00, CONTINUOUS 09:00–12:30 |
| IR_IFB | IR_IFB@2026.12.r1 | PROVISIONAL | Asia/Tehran | Sat–Wed | same |
| FOREX_24X5 | FOREX_24X5@2026.12.r1 | CONVENTION | America/New_York | Mon–Fri trading days; Sun 17:00 → Fri 17:00, rollover 17:00 | OPEN |
| US_INDEX_NYSE | US_INDEX_NYSE@2026.12.r1 | PROVISIONAL | America/New_York | Mon–Fri | PRE_OPEN 06:30–09:30, CORE 09:30–16:00 (13:00 early close) |

Not modelled (declared gaps): TSE closing-price auction (TAL 12:45–13:00), fixed-income/commodity session hours, ad-hoc exchange closures (e.g. the 1405 wartime closure), forex liquidity holidays.

## Holiday datasets
- `IR_OFFICIAL_HOLIDAYS@1404-1405.r1` — PROVISIONAL. 26 days for 1404 and 26 for 1405 from the official calendar of the Calendar Center, Institute of Geophysics, University of Tehran (PDFs: https://calendar.ut.ac.ir/documents/2139738/7092644/Calendar-1405.pdf, https://calendar.nagsh.ir/wp-content/uploads/2024/11/Taghvim-1404.pdf), transcribed via https://www.bahesab.ir/time/1405 and /1404, retrieved 2026-12-12. Lunar holidays are moon-sighting dependent (±1 day).
- `NYSE_HOLIDAYS@2026-2028.r1` — PROVISIONAL, from https://www.nyse.com/markets/hours-calendars (retrieved 2026-12-12).
- Outside coverage a trading day is reported as `OPEN_UNVERIFIED_HOLIDAYS` with `holidayCoverage: false` — never as verified.

Owner decision needed: approve these datasets as the admitted holiday source, and a process for annual updates and ad-hoc closures.
