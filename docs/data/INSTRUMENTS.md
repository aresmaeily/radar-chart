# Instrument master, symbol identity and Persian search (Agent 4)

Code: `packages/chart-core/src/market/` (exported from `@radar/chart-core` and `@radar/chart-core/market`).

- Identity: `id = <MARKET>:<CODE>` (`IR_TSE:FOLD`, `IR_IFB:ZOBH`, `FOREX:EURUSD`, `US_INDEX:SPX`). The Persian ticker (`symbol`) is a searchable key, never the identity, because tickers are renamed and reused.
- Schema `instrument@1`: market, board, code, symbol, symbolLatin, nameFa, nameEn, assetClass, tickSize, lotSize, priceLimitBand (`{type:'percent', value}` or null), currency, sessionCalendarId, trust, verified, provenance, aliases, note.
- Fixtures (`fixtures.js`): 9 TSE, 2 IFB, 4 forex, 3 US indices. **SYNTHETIC_OR_PAPER, verified=false.** Tick/lot/band/board are fixture values, not exchange data. This is not an admitted TSE/IFB universe (D22 forbids claiming full coverage).
- Price-limit band: `priceLimits(inst, reference)` rounds limits inward to the tick grid. `priceLimitedSeries` generates bars only on calendar trading days/sessions and never outside the band (reference = previous synthetic close; real TSE reference is the prior final price, which a synthetic series does not have).
- Persian search: `normalizePersian` folds ي/ى/ئ→ی, ك→ک, ة/ۀ→ه, أ/إ/آ→ا, ؤ→و, removes ZWNJ/ZWJ/bidi marks, harakat and tatweel, maps Persian/Arabic digits to ASCII. `InstrumentMaster.search` ranks exact ticker (100) > ticker prefix (80) > name word prefix (60) > ticker substring (40) > name substring (30), ties in Persian order. `comparePersian` uses an explicit Persian alphabet (host-ICU independent).
