# REPORT — Agent 4 (Data, Market, API & Quant) — branch agent4/data-quant

Progress log (one line per item, appended as work completes):

- Item 1 (Jalali + market calendars): Implemented + Tested. `packages/chart-core/src/calendar/{jalali,holidays-ir,us-holidays,sessions,index}.js`; tests `packages/chart-core/test/calendar.test.js` (10) and independent Python reference `tests/reference/test_jalali_reference.py` (4, Meeus equinox derivation). Holiday datasets Provisional (cited in docs/data/CALENDARS.md).
- Item 2 (instrument master, Persian search/sort, price-limit-aware synthetic data): Implemented + Tested. `packages/chart-core/src/market/{persian,instruments,fixtures,synthetic,index}.js`; tests `packages/chart-core/test/market.test.js` (7). Fixture metadata SYNTHETIC_OR_PAPER (docs/data/INSTRUMENTS.md).
