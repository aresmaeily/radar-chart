# UPSTREAM TRACEABILITY — shekar-saham → RADAR CHART (directive B1)

| Field | Value |
| --- | --- |
| Version | 1.0.0 — 2026-12-12 (Asia/Tehran) |
| Source | `aresmaeily/shekar-saham@7a41563968dc5ac5d57f5f3d7ac3a674e735ee58` (read with `git show 7a41563:<path>` in `work/repos/shekar-saham`) |
| Import record | `upstream/IMPORT_MANIFEST.json` (258 files, byte-for-byte, `verify_import.py ok=True` on 2026-12-12) |
| Product tree | `2ca488f` |
| Author | Agent 2 |

## 1. Rules applied

- "Imported" means present under `upstream/shekar-saham/` with a matching blob SHA and SHA-256 in the manifest. Imported ≠ used: a module is *used* only if a mounted router, a product module or a product test reaches it.
- Mounted upstream routers (`services/chart_api/app.py` `CHART_ROUTERS`): `chart` (/api/v08), `chart_pro` (/api/v10/chartpro), `indicator_api`, `user_indicator_api`, `strategy_lab`, `analyst_api`, `data_quality_api`, `alert_ops` (/api/alerts), `analytics`, `excellent` (/api/v07). **Imported but not mounted**: `api/forex.py` (/api/v09 — the only route to the original 10R construction) and `api/research_memory_api.py` (/api/v10/memory).
- The web app (`apps/web`) calls **no** API; every upstream capability reaches the user today only if it was re-implemented in `packages/chart-core`.
- Decision column vocabulary: **Reuse** (call the imported code as-is), **Adapter** (thin product layer/contract over it), **Refactor** (product copy with documented correction), **New** (product-owned implementation, justified), **Port** (re-implement in JS with parity tests against the Python original). Per directive A5, a rewrite needs a written comparison; rows marked New/Port carry their justification.

## 2. Capability traceability table

| # | Capability | Original path @ `7a41563` | Imported checksum (SHA-256 prefix) | Product implementation | API contract | UI surface | Tests | Evidence & gaps | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| U-01 | Chart candles API (seeded, trust-labelled) | `backend/app/api/chart_pro.py`<br>`backend/app/data/seeded_candles.py`<br>`backend/app/engines/chart_builder.py` | `2463568fadf3`<br>`31d94e47485f`<br>`4054b0749629` | mounted via `services/chart_api/app.py` `CHART_ROUTERS` | `GET /api/v10/chartpro/universe`, `/chartpro/{symbol}`, `/chartpro/{symbol}/indicators` | none — `apps/web` uses in-page `FixtureAdapter` | upstream `test_chart_pro_api.py`, `test_seeded_candles_integrity.py`; product `tests/product/test_chart_data.py` (10) | API Tested + CI verified; **not consumed by web** (DEF-A2-005) | Adapter: add `ApiAdapter` in `packages/chart-core/src/data/` (A4) + wire (A3) |
| U-02 | Legacy chart + AI overlay | `backend/app/api/chart.py` | `07f863026f4a` | mounted | `GET /api/v08/chart/{symbol}`, `/ai-overlay` | none | upstream tests | Tested upstream; legacy surface | Reuse as-is; mark legacy/deprecated in API contract (A4) |
| U-03 | Derived charts (Renko/Kagi/P&F/Line Break/range) | `backend/app/engines/derived_charts.py` | `756f90b69228` | `packages/chart-core/src/constructions.js` (independent JS re-implementation) | `POST /api/v10/chartpro/{symbol}/derived` (upstream) | `apps/web` type picker (`chart-view.js DERIVED`) | upstream `test_derived_charts.py`, `test_chart_pro_derived_api.py`; product `constructions.test.js` (17) | Two implementations, no cross-check between them | Refactor: add a parity test JS vs Python on shared fixtures (A4) |
| U-04 | 10R/100R/1000R range bars (original construction) | `backend/app/data/forex_provider.py` | `7cb31c831c65` | `constructions.js rangeBars` + `timeframe.js` `R` kind (label only) | none in product (upstream only via forex `/api/v09`, **not mounted**) | timeframe picker shows 10R/100R/1000R, but data are daily fixtures (DEF-A2-004) | `constructions.test.js` (span check only) | Semantics diverge (DEF-A2-008) | Port exact semantics (`forex_provider.py:441-502`) into chart-core with golden fixtures from the Python function (A4) |
| U-05 | Timeframe legality + labels (NATIVE/RESAMPLED/…) | `backend/app/domain/timeframe_spec.py` | `e612ce48155d` | `packages/chart-core/src/timeframe.js` (parse/bucket only, no labels) | — | picker | upstream `test_timeframe_spec.py` (45); product `timeframe.test.js` (11) | Labels and lower-from-higher refusal exist only upstream | Adapter: expose labels through API contract; port refusal to JS (A4) |
| U-06 | Market session (TSE regular hours, Asia/Tehran) | `backend/app/domain/market_session.py` | `e9e0e429d1e5` | none | — | none | none in product | Imported, unused; holidays explicitly not applied | Reuse via API (A4) |
| U-07 | Market holiday tables (declared, versioned) | `backend/app/domain/market_calendar.py`<br>`backend/app/domain/declared_calendars.py` | `30d8f1436f12`<br>**not imported** | none | — | none | upstream `test_market_calendar.py` | `market_calendar.py` imported; **`declared_calendars.py` dropped** (DEF-A2-017) | New product-owned versioned TSE/IFB calendar data + reuse `market_calendar.py` model (A4) |
| U-08 | Instrument master (Iran/Forex/US-index) | `backend/app/domain/instrument_master.py`<br>`backend/app/domain/symbol_identity.py`<br>`backend/app/data/fixture_universes.py` | `7c1a4d958c05`<br>`b6f24710eb9a`<br>`de04ba617abe` | none | — | symbol list hard-coded in `apps/web/index.html` | upstream tests (57 per upstream matrix) | Fixtures only (10 TSE l18 identities) | Reuse via API; Persian search over it (A4) |
| U-09 | Indicator engine (14-entry catalog) | `backend/app/engines/indicators.py`<br>`backend/app/engines/indicator_catalog.py`<br>`backend/app/engines/indicator_reference.py` | `bad445c314cf`<br>`bb9cf92d1390`<br>`5fff76696d10` | `packages/chart-core/src/indicators.js` (10) + `reference.js` | `GET /api/v10/indicators`, `/{id}`, `/{id}/compute` | indicator menu | upstream `test_indicators.py`, `test_indicator_catalog.py`, `test_indicator_reference_wave2.py`, `test_chart_pro_indicator_fixtures.py`; product `indicators.test.js` (15) | JS missing OBV, VWAP, New High Rate, A/D Line (DEF-A2-013) | Port missing 4 + add contract fields; cross-check JS vs Python (A4) |
| U-10 | Indicator manager / user indicators (no-code-exec packages) | `backend/app/engines/indicator_manager.py`<br>`backend/app/engines/user_indicator_store.py`<br>`backend/app/api/user_indicator_api.py`<br>`backend/app/api/indicator_api.py` | `9100411d1ff0`<br>`d3b43925fc0f`<br>`b14bd471d387`<br>`f9fa568a20f9` | `packages/chart-core/src/indicator-package.js` (independent) | `/api/v10/user-indicators/*` (8 ops) | package panel (`panels.js createPackageController`) | upstream `test_indicator_manager.py`, `test_user_indicator_api.py`, `test_user_indicator_dsl.py`; product `indicator-package.test.js` (11) | Two schemas (Python manager vs JS package) — no compatibility test | Refactor: single versioned package schema shared by both (A4) |
| U-11 | RSL-1.0.0 strategy language | `backend/app/engines/strategy_dsl/parser.py`<br>`backend/app/engines/strategy_dsl/lexer.py`<br>`backend/app/engines/strategy_dsl/validator.py`<br>`backend/app/engines/strategy_dsl/runtime.py`<br>`backend/app/engines/strategy_dsl/types.py`<br>`backend/app/engines/strategy_dsl/versioning.py` | `ce69c2f3ae47`<br>`8adc956f75cb`<br>`5590c2a41c8f`<br>`6668bcf51573`<br>`bdc9aac47953`<br>`c41814311600` | reused verbatim (no product layer) | `/api/v10/strategylab/*` (12 ops); `/api/v10/chart/programs` lists with `execution: disabled` | none (no editor) | upstream `test_strategy_dsl_{parser,types,validator,runtime,sandbox,mtf_runtime}.py` | Engine Tested; no UI | Reuse; build editor UI on top (A3) with diagnostics from validator (A4) |
| U-12 | Backtest engine + execution model | `backend/app/engines/backtest.py`<br>`backend/app/engines/backtest_product.py`<br>`backend/app/engines/execution_model.py`<br>`backend/app/engines/metrics.py` | `ff1b50341d32`<br>`bf458afb7e4f`<br>`ffac08dc818c`<br>`1925a04c1933` | `services/chart_api/backtest_envelope.py` (reproducibility envelope) | `POST /api/v10/chart/backtest/envelope`, `/verify`; strategylab routes | none | upstream `test_backtest_framework.py`, `test_backtest_product.py`, `test_execution_model.py`; product `test_backtest_envelope.py` (20) | Tested; no product report UI | Reuse + UI (A3/A4) |
| U-13 | Optimizer (grid/random/evolutionary, Bonferroni note) | `backend/app/engines/backtest_optimizer.py` | `1a69d27b8786` | none | strategylab routes | none | upstream `test_backtest_optimizer.py` | Engine Tested | Reuse (A4) |
| U-14 | Walk-forward + holdout (WFE computed) | `backend/app/engines/walk_forward.py`<br>`backend/app/engines/holdout.py`<br>`backend/app/engines/backtest_product.py` | `76e1a8da3560`<br>`481bf0e56707`<br>`bf458afb7e4f` | `tests/product/test_walk_forward_reuse.py` calls engine directly | strategylab routes | none | upstream `test_walk_forward.py`, `test_holdout.py`; product (8) | WFE exists upstream (`backtest_product.py:1708-1722`), STATUS says not computed (stale) | Reuse; surface WFE in envelope (A4) |
| U-15 | Regime slices / risk manager | `backend/app/engines/regime_slices.py`<br>`backend/app/engines/risk_manager.py`<br>`backend/app/domain/evaluation_statistics.py` | `da2355f90f71`<br>`da04f45940ad`<br>`2adf843ce466` | none | analytics routes | none | upstream tests | Unverified at product level | Reuse (A4) |
| U-16 | Paper forward test | `backend/app/engines/forward_test_paper.py` | `d7e833190d54` | none | strategylab | none | upstream | Engine only | Reuse later (A4, stage 4) |
| U-17 | Strategy lifecycle / approval | `backend/app/domain/strategy.py` | `c146c51e8b41` | `services/chart_api/lifecycle.py` (new, stricter; in-memory) | `/api/v10/chart/lifecycle*` | none | product `test_lifecycle.py` (21), `test_product_routes.py` (16) | No auth, no persistence (DEF-A2-006/007) | New justified (stricter rules); add persistence + auth (A4/A6) |
| U-18 | Governed alerts + alert ops | `backend/app/domain/governed_alerts.py`<br>`backend/app/domain/alert_operations.py`<br>`backend/app/engines/strategy_alerts.py`<br>`backend/app/api/alert_ops.py`<br>`backend/app/data/alert_ops_store.py` | `92d1c8f1c39b`<br>`d7658eb28681`<br>`ed209c63002b`<br>`5f58c2f39f54`<br>`b634d2988971` | none | `/api/alerts/*` (5) | none (upstream `frontend/js/modules/alert_inbox.js` not reused) | upstream `test_strategy_alerts_engine.py` | API mounted; no product UI/test | Reuse engine; new product alert UI + tests (A3/A4) |
| U-19 | Screener + filter DSL (incl. حقیقی/حقوقی fields) | `backend/app/engines/screener.py`<br>`backend/app/engines/filter_dsl.py`<br>`backend/app/api/excellent.py` | `57e22b0106b5`<br>`5aa7d360f229`<br>`85ab92b961df` | none | `/api/v07/*` | none (upstream `watchlist_excellent.js` not reused) | upstream | No watchlist in product | Reuse via API; new watchlist panel (A3) + Iran fields (A4) |
| U-20 | Data quality / universe DQ | `backend/app/engines/data_quality.py`<br>`backend/app/engines/universe_data_quality.py`<br>`backend/app/api/data_quality_api.py`<br>`backend/app/services/data_quality_service.py` | `e6a379645d87`<br>`5d42b7f4ed5f`<br>`ade0d763f05f`<br>`658efb5b7198` | none | `/api/v10/dataquality/*` (6) | none | upstream | API only | Reuse; trust/freshness badge in UI (A3/A4) |
| U-21 | Trust vocabulary | `backend/app/domain/source_registry.py` | `677fd1786bc6` | `services/chart_api/trust.py`, `packages/chart-core/src/trust.js` | `/governance` `trust_rules` | trust badge (`ui-state.js trustBadge`) | product `test_trust_rules.py` (5), `trust.test.js` (6) | Tested + CI verified | Keep |
| U-22 | Symbol analyst (deterministic, evidence per claim) | `backend/app/engines/symbol_analyst.py`<br>`backend/app/api/analyst_api.py` | `3fac3cafbeed`<br>`caec82af3ec1` | `services/chart_api/ai_analysis.py` (refusal seam only) | `GET /api/v10/analyst/{symbol}`; `POST /api/v10/chart/analysis` (refuses) | none | upstream `test_symbol_analyst.py`; product `test_ai_analysis.py` (10) | Deterministic analyst exists but not surfaced; LLM Owner-gated | Adapter: typed analysis contract over the deterministic analyst (A5) |
| U-23 | Research memory / Golden Set / G2 | `backend/app/domain/research_memory.py`<br>`backend/app/domain/research_memory_store.py`<br>`backend/app/data/research_memory_sqlite.py`<br>`backend/app/api/research_memory_api.py`<br>`backend/app/domain/golden_set.py`<br>`backend/app/domain/golden_set_v2.py`<br>`backend/app/domain/g2_gate.py` | `2c9ee2bab9c3`<br>`baf51f591321`<br>`bd1c41af46ca`<br>`f7b14e0bfad0`<br>`f40084205f93`<br>`7cc1922d8723`<br>`60c20d931a97` | none | `/api/v10/memory` **not mounted** | none | none in product | Imported, unused | Reuse under A5 governance (stage 7–8) |
| U-24 | Replay (forex ReplayController) | `frontend/js/modules/replay.js` | `1eb33b16dc8c` | `packages/chart-core/src/replay.js` + `apps/web/src/panels.js` (independent) | — | replay bar | product `replay.test.js` (14), `panels.test.js` | Upstream speed = bars/second continuous; product 4 discrete speeds | New justified (deterministic + audit); extend speeds to 9 (A3) |
| U-25 | Multi-chart grid + popup detach + cross-window sync | `frontend/js/modules/render/chart_grid.js`<br>`frontend/js/modules/workspace.js` | `9bcde202f2bc`<br>`e19a8b2c28eb` | `packages/chart-core/src/workspace.js` (1/2v/2h/4) | — | layout switcher | product `workspace.test.js` (14) | Upstream detach not reused (DEF-A2-015) | Port detach/BroadcastChannel sync design (A3) |
| U-26 | Volume profile overlay | `frontend/js/modules/volume_profile.js` | `8737be00f380` | none | — | none | none | Missing in product | Port (A4 compute, A3 render) |
| U-27 | Support/resistance swings | `frontend/js/modules/support_resistance.js`<br>`backend/app/engines/confluence.py` | `05037cd90188`<br>`826f3a0b1e0f` | none | — | none | none | Missing in product | Port as indicator with contract (A4) |
| U-28 | Command palette / menus / Persian fonts | `frontend/js/modules/command_palette.js`<br>`frontend/config/menus.json`<br>`frontend/fonts/Vazirmatn-Regular.woff2` | `7b8745109ecf`<br>`d858f44a03d6`<br>`e382101336c6` | none (web uses system fonts) | — | — | — | Vazirmatn available under upstream (OFL) | Reuse fonts + palette pattern (A3) |
| U-29 | Electron desktop shell | `electron/main.js`<br>`electron/backend_service.js`<br>`electron/package.json` | `e04e42c89a28`<br>`894d04185e04`<br>`88132a1200ab` | none | launches `uvicorn app.main:app` (website) | — | upstream `test_gov24_desktop_shell.py` (not imported) | Not a RADAR CHART shell | Refactor into `apps/desktop` loading `apps/web` + `services/chart_api` (A3, stage 5; Blocked on H-04 for installer acceptance) |
| U-30 | Android (Capacitor scaffold) | `android-app/capacitor.config.json`<br>`android-app/README.md` | **not imported**<br>**not imported** | none | — | — | — | Not imported; scaffold only | New `apps/android` per ADR (stage 5; Blocked: no SDK) |

## 3. Upstream documents reviewed (B1 list) — present at `7a41563`

| Path | Bytes | Relevance |
| --- | --- | --- |
| `docs/active/WS10_CHART_PRO_DIRECTIVE_2026-11-02.md` | 6,288 | CH-1..CH-8 chart-pro work packages (seeded candles, chartpro API, indicators, drawings trend/horizontal/Fib, local price alerts, watchlist, analysis save/load JSON). Faraz "save/load/copy analysis" reference. |
| `docs/active/MASTER_RADAR_INDICATOR_AND_ANALYST_2026-11-04.md` | 5,718 | 14-entry catalog + analyst evidence rules |
| `docs/active/MASTER_RADAR_DSL_AND_AI_STUDIO_2026-11-04.md` | 5,507 | RSL-1.0.0 + AI studio (gated) |
| `docs/active/MASTER_RADAR_BACKTEST_FORWARD_SPECS_2026-11-04.md` | 7,031 | backtest / forward specs |
| `docs/active/MASTER_RADAR_CAPABILITY_MATRIX_2026-11-04.md` | 10,925 | upstream 24-row capability matrix (different from the owner's 24 dimensions); 2026-11-08 addendum: grid + cross-window sync "browser-RUNTIME-VERIFIED", derived charts shipped, unsigned NSIS artifact built in CI, TSE holiday tables **NOT DECLARED** |
| `docs/STATUS.md`, `docs/CHANGELOG.md` | 215,987 / 350,722 | history (not imported; read at source) |
| `README.md`, `README.fa.md` | 8,429 / 7,285 | the Persian README pattern adopted for `README.fa.md` here |

None of these docs were imported except the `docs/architecture/*` and `docs/design/*` files listed in the manifest. They are cited, not copied.

## 4. Gaps summary (feeds GAP_ANALYSIS)

1. **Not reachable from the product UI**: alerts, screener/watchlist, data quality, backtest/WFO/optimizer reports, analyst, RSL — all exist as mounted APIs but the web app has no client (U-01, U-11…U-22).
2. **Re-implemented with divergence**: 10R range bars (U-04), indicator catalog (U-09, 10 vs 14), indicator package schema (U-10), replay speeds (U-24).
3. **Dropped by import policy but needed by owner dimensions**: TSE/IFB declared calendars (U-07), Android scaffold (U-30), forex router (U-04 path to 10R).
4. **Upstream features already more advanced than product**: multi-chart popup detach with cross-window sync (U-25), volume profile (U-26), S/R swings (U-27), Persian Vazirmatn fonts and command palette (U-28), Windows installer pipeline (U-29, website shell only).
5. **No Jalali code exists in either repository** (grep for `jalali|shamsi|fa-IR-u-ca` over upstream: 0 hits) — OD-22 Jalali is new work.

## Appendix — checksums of imported chart-relevant modules (from the manifest)

| Original path | SHA-256 | Size | Reason |
| --- | --- | --- | --- |
| `backend/app/api/alert_ops.py` | `5f58c2f39f541100fea1a77ccaa5bb37365002dbd7cc802a895d67ac4960f300` | 3126 | seed:chart-product-entry-point |
| `backend/app/api/analyst_api.py` | `caec82af3ec178195e56be63de07d6d5f370b2227934a026c66367f2a8535660` | 4793 | seed:chart-product-entry-point |
| `backend/app/api/analytics.py` | `7313fc560ac458bd20e05eaf518a26d3359f7e9e53871734e1d26faf37459acf` | 19644 | seed:chart-product-entry-point |
| `backend/app/api/chart.py` | `07f863026f4a085f6b0ead2b31ef7996efc2a7a9060f6e6730af85f5be50183f` | 6393 | seed:chart-product-entry-point |
| `backend/app/api/chart_pro.py` | `2463568fadf3aba93e21d9fbf6e5c8163eabe4fe5abe41e0fe5a11f4bebc3d84` | 20363 | seed:chart-product-entry-point |
| `backend/app/api/data_quality_api.py` | `ade0d763f05f5390ca1bf6adefd4f819a638802a1b97e24bb23bdaa9f457a21b` | 7904 | seed:chart-product-entry-point |
| `backend/app/api/excellent.py` | `85ab92b961df426a5f029b25cee618291ae218cc2fa60e2b06b35b65a8fc79d9` | 6183 | seed:chart-product-entry-point |
| `backend/app/api/forex.py` | `b0868bc59ba4feb3bd253f3f5c2614eed75a9b105d36a25c6d35b6d948366921` | 6658 | python-import:app.api.forex |
| `backend/app/api/indicator_api.py` | `f9fa568a20f97564ed808b0e9fb0463c184cff1f4ec91114911b1fe6be304f9f` | 9383 | seed:chart-product-entry-point |
| `backend/app/api/research_memory_api.py` | `f7b14e0bfad0057d20fdf99e9fc9e0aff42bafc24ac6b9fb989c2286028e2d30` | 10644 | seed:chart-product-entry-point |
| `backend/app/api/strategy_lab.py` | `7335b43ac69f8e2c3f673469b3626349f1411344dfa1b9e6880084b10924106d` | 62956 | seed:chart-product-entry-point |
| `backend/app/api/user_indicator_api.py` | `b14bd471d3872456397a75c36bc80c18eb5601acb9b9d032d8ccd142a8ff21bb` | 13218 | seed:chart-product-entry-point |
| `backend/app/data/__init__.py` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 0 | python-import:app.data |
| `backend/app/data/alert_ops_store.py` | `b634d2988971b7db176d5b50ddf1c862a2c78ea22e016aff7284dfa119325247` | 21650 | python-import:app.data.alert_ops_store |
| `backend/app/data/fixture_universes.py` | `de04ba617abefe5a02598a5d50b6fc809308c3141fc9fafb28cca55e75dbf35e` | 16777 | seed:chart-product-entry-point |
| `backend/app/data/forex_provider.py` | `7cb31c831c65b832d11797cd8abfa659cfe357c7751f6bf4453e35ac5da7400e` | 24137 | python-import:app.data.forex_provider |
| `backend/app/data/golden_set/golden_set_v1.json` | `d1560dfadc1f8136ca805501dc68a5c00d86bcbd668aa9854414b31902bdc214` | 73923 | seed:chart-product-entry-point |
| `backend/app/data/golden_set/golden_set_v2.json` | `085cadd0d48324e7cd37bcb018e4ee019b68f9a740fcf19988e7d83547d8709f` | 16942 | seed:chart-product-entry-point |
| `backend/app/data/memory_access_audit_sqlite.py` | `d404e3c1acf740a20d3685a141b2921d2f20659f42ec070286f1c8177acbe57b` | 18208 | python-import:app.data.memory_access_audit_sqlite |
| `backend/app/data/mock_market.py` | `f31058f056036566d97ed14e17e3fe5e572c7431fdb8d36fdcdf53f9a2eb2853` | 15662 | seed:chart-product-entry-point |
| `backend/app/data/providers.py` | `6b80ee1dc26429fb32647dfd66de3d4b1c2bdac66c5d1e8314ebab282d7c404c` | 22004 | seed:chart-product-entry-point |
| `backend/app/data/research_memory_sqlite.py` | `bd1c41af46caa7cd5c6596993c43f6b6d56dda51083e73d570602e94d885c39f` | 39994 | python-import:app.data.research_memory_sqlite |
| `backend/app/data/seeded_candles.py` | `31d94e47485f19c3c1fbd118d3259fad46a78a2fa3f9cf9db1ee0831755f4064` | 7220 | seed:chart-product-entry-point |
| `backend/app/data/store.py` | `13570fc92c492892fe23f2c17e171d3b6eed2bba3d8f25d4615c5471f5214720` | 24016 | seed:chart-product-entry-point |
| `backend/app/domain/ai_intelligence.py` | `e508bc19b4fa03595ef903ebb096e54305f74315c163ae93e2efbc3ce21019f1` | 16223 | python-import:app.domain.ai_intelligence |
| `backend/app/domain/ai_provider.py` | `863491538078c829806c514115901baefd407eb45ab2334debff7079982d9139` | 14379 | python-import:app.domain.ai_provider |
| `backend/app/domain/alert_operations.py` | `d7658eb28681a4814456d4cc9383df7d096e86dcd47a00d830eaf041bffbf3f3` | 13353 | seed:chart-product-entry-point |
| `backend/app/domain/calibration.py` | `3ee974915a8b721b0878448168a80e613305691bfaf0bf16b080fbd580396974` | 10131 | python-import:app.domain.calibration |
| `backend/app/domain/calibration_metrics.py` | `c9c8e71b5b5d27c36b7157815db6fbdce41b18854fbafea35705f40f99a223cb` | 12093 | python-import:app.domain.calibration_metrics |
| `backend/app/domain/evaluation_statistics.py` | `2adf843ce466b3d733041afc0fda3a5f12e283b39e84cafb9a702556633cdcae` | 16342 | python-import:app.domain.evaluation_statistics |
| `backend/app/domain/events.py` | `90c557d65dc5fdfad695c8b99331c96aee81a246abbc8f468120669c351f6263` | 1754 | seed:chart-product-entry-point |
| `backend/app/domain/evidence.py` | `3571f7e90ed316360cb94b8cf1d3118dea6c67ea8f7532521f0117f1ba4c8dfa` | 9704 | python-import:app.domain.evidence |
| `backend/app/domain/evidence_conflicts.py` | `3930bc506c088c7ba7083e10a07811361d43bd488132c819563971fd48ecf9e6` | 14062 | python-import:app.domain.evidence_conflicts |
| `backend/app/domain/evidence_resolution.py` | `ea90110d67bad141e94990d7e7f4cdc0f266b60e03456bb2a90f9b3299afe3d4` | 9067 | python-import:app.domain.evidence_resolution |
| `backend/app/domain/external_intelligence.py` | `9bc548a4b63145839c8b961f2aeca586c2e0afd45a68f5282329b39a4bd55274` | 36036 | python-import:app.domain.external_intelligence |
| `backend/app/domain/filing_extraction.py` | `52ba6d0958c94f70227e6c15aba37d35d2ffc25245ac65a1da8dd1b53ca36c5b` | 11536 | python-import:app.domain.filing_extraction |
| `backend/app/domain/filter_intelligence.py` | `2fd6a43488267955bf637bc8bc379ad432f4158e57c61c59c0ed5a3dedc723aa` | 5710 | python-import:app.domain.filter_intelligence |
| `backend/app/domain/fundamental_dossier.py` | `8050b830fbf4e157dac8c1f9f686dda3a797b99d06ea5d7ddfd1efd6aae9d6d7` | 14269 | python-import:app.domain.fundamental_dossier |
| `backend/app/domain/g2_gate.py` | `60c20d931a97d4754cc7944c1f400e93c576022bdba9291ce41890d796682a20` | 12839 | python-import:app.domain.g2_gate |
| `backend/app/domain/golden_set.py` | `f40084205f934bf5587516088a912d8bb3944a9509ebd1e7209a3e52c0abbdf0` | 12420 | seed:chart-product-entry-point |
| `backend/app/domain/golden_set_v2.py` | `7cc1922d8723b7147bb90fb2b7cdd43566f7723cc8460f426a2e2a7097af5afe` | 11781 | seed:chart-product-entry-point |
| `backend/app/domain/governed_alerts.py` | `92d1c8f1c39b74c7ac2693be3281e5f6c86fa24a9375fd4df945999bdd9ae073` | 12906 | seed:chart-product-entry-point |
| `backend/app/domain/governed_generation.py` | `589e6ae4062dbd5253f13edad5fa55a2f5adc8272c0c957cc109481b1d9458b6` | 26528 | python-import:app.domain.governed_generation |
| `backend/app/domain/instrument_master.py` | `7c1a4d958c05a8d86fded4fbccfdf83fbd4c46e3fc3a3cd23d0f2b622af19ab7` | 15995 | seed:chart-product-entry-point |
| `backend/app/domain/market_calendar.py` | `30d8f1436f126fa85445915a23460704d39f20ae8d63d3d92ef2e1b25d941010` | 8484 | seed:chart-product-entry-point |
| `backend/app/domain/market_intelligence.py` | `14d920631843739efa77b78dee1ff0ed5e6db46379616f7f1f2530833bce201d` | 3722 | python-import:app.domain.market_intelligence |
| `backend/app/domain/market_session.py` | `e9e0e429d1e5f23444e471b23973cf4a4e9f6c4aaf0b72640df3a283181abb68` | 1850 | seed:chart-product-entry-point |
| `backend/app/domain/memory_access_audit.py` | `8a3bafc07fd13926db0fbd6b778667df9584ea6c366180486c84c1c6da73e022` | 19441 | python-import:app.domain.memory_access_audit |
| `backend/app/domain/memory_interfaces.py` | `edf5a56754cf8060a9260342f389f8e416285b2a5065f40af311b2c7956e7bb8` | 8656 | seed:chart-product-entry-point |
| `backend/app/domain/monitoring.py` | `9df50f310f77ebd7cffe2db7bb6484f0f051ba1245f8e27e98e86367e2a119e0` | 6688 | python-import:app.domain.monitoring |
| `backend/app/domain/opportunity.py` | `90625d48953bf6a837a99bd0d06b93ff8d4111122c4c16981a2d7e35d5677193` | 11159 | python-import:app.domain.opportunity |
| `backend/app/domain/prediction.py` | `f437f81cf359ec97951f88548f52e3182014d654a0c31ecab7c749a6acdb227f` | 8494 | python-import:app.domain.prediction |
| `backend/app/domain/prediction_regime_performance.py` | `23669bc5341d0e9691dfd5df67570df436f7b861db756233ffbb97342746251b` | 10047 | python-import:app.domain.prediction_regime_performance |
| `backend/app/domain/prediction_research_proposals.py` | `3492bf91021233f615cb9869e0372891542558d3b720e86a6cecb34a752e2a0d` | 9073 | python-import:app.domain.prediction_research_proposals |
| `backend/app/domain/research_memory.py` | `2c9ee2bab9c377d3b88e670fa4c7a7a161ca1c54ba6fc0b102e856ec6b662c98` | 13611 | seed:chart-product-entry-point |
| `backend/app/domain/research_memory_store.py` | `baf51f59132153c41d2f4d479fef88df81b993406990876437462f46a0398d5f` | 20175 | seed:chart-product-entry-point |
| `backend/app/domain/run_governance.py` | `6f320a494940d900d81821cb2196fa8cb59e9f2bcccc5206ae9a5e86285071f8` | 9911 | python-import:app.domain.run_governance |
| `backend/app/domain/source_registry.py` | `677fd1786bc60963021d41ad30c1eccccde10ff6e7444907b59259243acdbaef` | 9290 | seed:chart-product-entry-point |
| `backend/app/domain/strategy.py` | `c146c51e8b41dc1ef419c6d7b219cec9dbbea28c64db2b3e8d6764f27a558236` | 3727 | seed:chart-product-entry-point |
| `backend/app/domain/survivorship_guard.py` | `c754772e42fdbfa8b0fa5744b1dc64c71efc32050e022ab5974aff0667aafb6f` | 9178 | seed:chart-product-entry-point |
| `backend/app/domain/symbol_identity.py` | `b6f24710eb9a8d64e7333cdae63805ab0458be79d6024b679ed5c1307a362db8` | 10309 | seed:chart-product-entry-point |
| `backend/app/domain/timeframe_spec.py` | `e612ce48155d99d4155cc26341514659488a77b5b01f73988c280f8f1e81e35e` | 10520 | seed:chart-product-entry-point |
| `backend/app/domain/unit_normalization.py` | `41764feabb37615834830a4d03dab9f3790a1417937e53cb68277dc33f614ccd` | 5016 | seed:chart-product-entry-point |
| `backend/app/domain/universe_membership.py` | `11f0643445ef14f3c0211b143179d5e367e3006bfa36cf9e42850846a5bb7363` | 12241 | seed:chart-product-entry-point |
| `backend/app/engines/__init__.py` | `ecfa7215aaeb9f1129e379dd5ae79585e49c475f2d72110e4f0d23893eb9c2db` | 243 | seed:chart-product-entry-point |
| `backend/app/engines/ai_explainer.py` | `a83151feb42ed772ef97a10e5399204b37860fcc8a871a05e7005b53f2fbdc90` | 3673 | seed:chart-product-entry-point |
| `backend/app/engines/anomaly.py` | `a99947cc73fcc0ae0d1417124b14c2f0dd9ec3730b585aded39a56ae6a2bab04` | 3308 | seed:chart-product-entry-point |
| `backend/app/engines/backtest.py` | `ff1b50341d32c45d17d9cba010cd734aaa86ad352779c205399a1ac556f52b20` | 26459 | seed:chart-product-entry-point |
| `backend/app/engines/backtest_optimizer.py` | `1a69d27b878610c308364cd7d6f36d820b24736034d310d0866f8d5a15f6635e` | 22757 | seed:chart-product-entry-point |
| `backend/app/engines/backtest_product.py` | `bf458afb7e4f71755184739d6710bd7dd1c7d05f087dfb16227f6d3ab1481196` | 65082 | seed:chart-product-entry-point |
| `backend/app/engines/big_moves.py` | `82c7ba5ff5095c03f3f866d7a5146adda2e3c57152e0dfa96aadb72e29345c36` | 10329 | seed:chart-product-entry-point |
| `backend/app/engines/chart_builder.py` | `4054b0749629cadefdaecc54049b33054b18b485f15309aa7112e8d3516778ca` | 6946 | seed:chart-product-entry-point |
| `backend/app/engines/confluence.py` | `826f3a0b1e0f58fac91121217774f3da571416f150fe297587fe6b92d279e0d2` | 10897 | seed:chart-product-entry-point |
| `backend/app/engines/data_quality.py` | `e6a379645d8738e37e8c38e6a4d988335032e551a02f3c6ce4c16e42716d6ad5` | 3594 | seed:chart-product-entry-point |
| `backend/app/engines/derived_charts.py` | `756f90b69228bb4f32d23736c6f7ff584bef1d9b2b7290cafb573855f9028342` | 25645 | seed:chart-product-entry-point |
| `backend/app/engines/evaluators_reference.py` | `df98822d2a67e6583670698f0f967df896deaa66e5af485654378a493ca34a03` | 18534 | seed:chart-product-entry-point |
| `backend/app/engines/execution_model.py` | `ffac08dc818caac864dc740ca640b3df681b41218c019ea0c9f37cb18c0ae1d5` | 12140 | seed:chart-product-entry-point |
| `backend/app/engines/filter_dsl.py` | `5aa7d360f229c9e67379ee3e328776a4c15b2336681e4311a94cd7c4dcfa2592` | 18226 | seed:chart-product-entry-point |
| `backend/app/engines/forward_test_paper.py` | `d7e833190d548150facbf3e5d7587a058e39e297ac98b8df4f078139c93d2a75` | 53484 | seed:chart-product-entry-point |
| `backend/app/engines/fundamental.py` | `406e59ccdf766faff11b8d33b374a866068bb319bf9d46e98566ded4c74c6cf6` | 42495 | seed:chart-product-entry-point |
| `backend/app/engines/holdout.py` | `481bf0e567079e670001d2fbdd483227386cbe316b8a33e294dcf0b284f7495b` | 11990 | seed:chart-product-entry-point |
| `backend/app/engines/indicator_catalog.py` | `bb9cf92d1390c5ed3f3fa77844dc7d4dd31abeb1f1fb75b09e79edb55e1ef453` | 28277 | seed:chart-product-entry-point |
| `backend/app/engines/indicator_manager.py` | `9100411d1ff066d225b5547f2b6e5d590b53f5384884942420bf619d8162107d` | 26408 | seed:chart-product-entry-point |
| `backend/app/engines/indicator_reference.py` | `5fff76696d103bc61a348c23cae2994482075c1c791c141729b9d1a1d63638ba` | 22008 | seed:chart-product-entry-point |
| `backend/app/engines/indicators.py` | `bad445c314cf99eaae5c82b36f35e5cd95a3736d497928752653fe105e6d7938` | 11176 | seed:chart-product-entry-point |
| `backend/app/engines/market_map.py` | `8983eb58a12bd3b08fb8024e57857b096c38f8fd2957790f72db16502f0e31da` | 4061 | seed:chart-product-entry-point |
| `backend/app/engines/metrics.py` | `1925a04c19332ce222fc12e4b9ee563fad430ab8bb080056630df2f55a14e9cc` | 12351 | seed:chart-product-entry-point |
| `backend/app/engines/options.py` | `3f80bee4a48e3d8c0d6f3efdbe51ca9fda83e4cae7ccace97535c575b577f7f2` | 10365 | seed:chart-product-entry-point |
| `backend/app/engines/regime_slices.py` | `da2355f90f710b1395e7e039bff4c9b755c10aedc479e42d701378214e65d2b2` | 11765 | seed:chart-product-entry-point |
| `backend/app/engines/risk_manager.py` | `da04f45940ad4e4189146778d45f7837df3b00d1ebeed96490abd46c38018d0a` | 2750 | seed:chart-product-entry-point |
| `backend/app/engines/screener.py` | `57e22b0106b52eb68b61923c43a81587fc06ff9990ccfff9a0db4f0c3f86de15` | 12919 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_alerts.py` | `ed209c63002b52733c1223fdc4fde7257439f87d3e091a0213ca82d2909f5ee4` | 10819 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/__init__.py` | `4579f9756b6b94f83b71e19f56af1091e0b6be00f4971d692613781e995aa842` | 3258 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/ast_nodes.py` | `ffd95c9041fce25702dbdf7c52904a7fa7c3dcaa0bccac3691950c1dfdbd1850` | 4543 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/errors.py` | `e4a550bcc47cf1a2028da9ede89fb4f3dd0cde06bf66a1dadff1af9374a6f307` | 2244 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/indicator_program.py` | `91da20485b599437e4a3c5aedce0e9752bd93a816f706f3c31112aa2306b053d` | 23439 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/lexer.py` | `8adc956f75cb86eefc8b3a6017876b9ff485305cdea409c3c83d73c090b8c4d8` | 8104 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/parser.py` | `ce69c2f3ae47483cfe27c5301adaa82cdc8505449f5e43e653bd8b70c0d9c451` | 20129 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/runtime.py` | `6668bcf5157361ca112e23fd7b8cc2c06228750183f389b3d9dc323aa9f7946a` | 34358 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/types.py` | `bdc9aac479539ce872f2215f0bfc3b7ee32ee0ef12e498c68b98d5a33979807e` | 10114 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/validator.py` | `5590c2a41c8f20f87128894f6844cfd9c313cba04c79aaf5cb1ba1a31f6259cf` | 11292 | seed:chart-product-entry-point |
| `backend/app/engines/strategy_dsl/versioning.py` | `c41814311600e094972a33c780ec3a939b0d4fb8cc299694db10a9cf4c79ba8b` | 1674 | seed:chart-product-entry-point |
| `backend/app/engines/symbol_analyst.py` | `3fac3cafbeed5b0fc88b197fe4594d18d309b3b9708f22caaaa9fb65d83e2972` | 58478 | seed:chart-product-entry-point |
| `backend/app/engines/tablocastic.py` | `eddb67dbfa7973f0ff74478c87db3b382ce547e219e389eff50e6c557fc3f37d` | 7776 | seed:chart-product-entry-point |
| `backend/app/engines/trade_detail.py` | `b60dc83b3f5fba4780f33fad0a40de9a97b9c728ab36a3ede1804f91bfcea404` | 10555 | seed:chart-product-entry-point |
| `backend/app/engines/universe_data_quality.py` | `5d42b7f4ed5f53c5dd11b13eff03c365423dd51888c859c8e4afce053b915979` | 11207 | seed:chart-product-entry-point |
| `backend/app/engines/user_indicator_store.py` | `d3b43925fc0f819f92c62e208e7633539040d44a0863022937560508fa7d0d58` | 16206 | seed:chart-product-entry-point |
| `backend/app/engines/walk_forward.py` | `76e1a8da35607a8e1baaa8347ac49d5eca7f2de0864d684dbcaf2370d1684c8b` | 14524 | seed:chart-product-entry-point |
| `electron/backend_service.js` | `894d04185e0469bfb07135b70a7fc3e79a300973de303cbd2fb7381718b5cf23` | 11222 | seed:chart-product-entry-point |
| `electron/main.js` | `e04e42c89a281eb6bf1f2c5d9b5ceeed7b045b189f33cf467f5cae35715a0c76` | 9518 | seed:chart-product-entry-point |
| `electron/package.json` | `88132a1200abbc1cdb566176f93c5f6eb2d8e0ff1ad611b8dab7d8a700a47e85` | 922 | seed:chart-product-entry-point |
| `frontend/js/components/data-table.js` | `433861e629d4da43aaea679bac9167fe24056b9c4d9829a45680dcdafce9c0fc` | 4075 | seed:chart-product-entry-point |
| `frontend/js/components/heat-tiles.js` | `97a81dae9379d3ea840e13021330271bbae77f8df54bf0ea6cdca13be882ffe2` | 1191 | seed:chart-product-entry-point |
| `frontend/js/components/kpi-cards.js` | `8f33de1fd52589c1aa7d11629cd83603671f0d423beb81e32e140587ac6b7206` | 506 | seed:chart-product-entry-point |
| `frontend/js/components/thermometer.js` | `d97e8a9cb2345b141b7e4bcfd18671ba44597e1f63d928fb85a744837164f4be` | 1074 | seed:chart-product-entry-point |
| `frontend/js/core/api.js` | `3d02313f29ea1857f36e0e3705c5a7b79638d1ce8f93be077d76d2e7871d1373` | 5150 | seed:chart-product-entry-point |
| `frontend/js/core/events.js` | `4573d4541cef89d2dc601bc04c2d18100914fa95f6fd507037a13d39038e4b37` | 686 | seed:chart-product-entry-point |
| `frontend/js/core/format.js` | `47af6a67efa831970c5583deaf19c0666d532c4606e14b9f4a381117c2250307` | 2514 | seed:chart-product-entry-point |
| `frontend/js/core/store.js` | `a3da9149e2b29846b56d0e653a6fedb5177bfa3a1ea8854e6bd6cd7586f649e6` | 1290 | seed:chart-product-entry-point |
| `frontend/js/main.js` | `45cb36f56dbb8920b1751fd8c9a2efc390f14993e546d47b95c5f6900b917f80` | 26131 | seed:chart-product-entry-point |
| `frontend/js/modules/alert_inbox.js` | `f6ab8746b1ba5175362f2182395fc30d7b55473a266d4081013f4e86676a0d7d` | 3410 | seed:chart-product-entry-point |
| `frontend/js/modules/api.js` | `16a3720abf20a9858ebffd25a9f30c5dc75c18644fd060b0f5157a658d788139` | 2166 | seed:chart-product-entry-point |
| `frontend/js/modules/auth.js` | `cdfb9ae6824ae4a1d35119b643fc2cd062169394df2ea091e885b788c14fe1da` | 3392 | seed:chart-product-entry-point |
| `frontend/js/modules/command_palette.js` | `7b8745109ecfa1d25c13ef42af5f378487b7343e6b25afa8acd1ddc51b0e672e` | 16147 | seed:chart-product-entry-point |
| `frontend/js/modules/custom_indicator.js` | `cf65848bd211e0af5f31db7ccbac6607c64a4e36ee78b3b125dae949d2a45484` | 7867 | seed:chart-product-entry-point |
| `frontend/js/modules/forex.js` | `41bbc75791b3f858b9dae006742c1eb72e195e8944c16908285483d711f27606` | 20769 | seed:chart-product-entry-point |
| `frontend/js/modules/indicator_pane.js` | `7c7aeee2feceba96f8f485cc6dd50e4b7fc3825ceb44d0827e98233c28ae835e` | 11738 | seed:chart-product-entry-point |
| `frontend/js/modules/menu_customizer.js` | `4c42a57094db750ad686ff39c4f3e986632cd194184f2792045db19cdf27f110` | 5900 | seed:chart-product-entry-point |
| `frontend/js/modules/render/ai2_studio.js` | `bce63238886d846c4c5fb58d595165e7ce57690eb43756580486c40fb82d8908` | 21974 | seed:chart-product-entry-point |
| `frontend/js/modules/render/ai_ma_ui.js` | `77c3652e5217050c2272ed492dd8c0dda32f38939021a0345ab5a92e05fc102d` | 14216 | seed:chart-product-entry-point |
| `frontend/js/modules/render/analytics_flow.js` | `28617306a0b8497db6de7b314dc6c1df9175df2cda67ae75e2a7d76e854affee` | 2976 | seed:chart-product-entry-point |
| `frontend/js/modules/render/backtest_center.js` | `1ac1534f6d4bb7c226fb08aa9f31dbff9ae42ea0a41a865d96de3ea9015fea24` | 25132 | seed:chart-product-entry-point |
| `frontend/js/modules/render/chart_grid.js` | `9bcde202f2bc490734aeac7188996cddc4f5cc544e8419967a04b5863d110f19` | 45378 | seed:chart-product-entry-point |
| `frontend/js/modules/render/chart_pro.js` | `ededd3917292cf5cd3e8d5d8726a8c8b814b854726f3a6f36167f6c5e2bf215e` | 72966 | seed:chart-product-entry-point |
| `frontend/js/modules/render/custom_indicator_ui.js` | `33a30620d7b4d71540807366d870bf8aafd92ec8610924c2cc11f1d521aaff32` | 6219 | seed:chart-product-entry-point |
| `frontend/js/modules/render/data_quality_center.js` | `b167b86df396c1e0ba029a0f3193794d0d6bbc26d32c36a3acfa6e0ced84140b` | 17654 | seed:chart-product-entry-point |
| `frontend/js/modules/render/excellent.js` | `5693286c5042577ba3cd15f2f36a6db39132767889eefe14d209fb059e60cffb` | 6312 | seed:chart-product-entry-point |
| `frontend/js/modules/render/forward_center.js` | `5c501805e3efef620fc3b2df8b702fd935db695672546850e73dffa4814d1478` | 23072 | seed:chart-product-entry-point |
| `frontend/js/modules/render/product_loops_ui.js` | `be39c3796f847f787377377e8a0819598c71c80e1a05ebbf64c4b887144049e2` | 29947 | seed:chart-product-entry-point |
| `frontend/js/modules/render/strategy_lab.js` | `65a4b4c21faaa9e4299d540ebba44557a4f82befe87258d79475f11f85f084b2` | 12864 | seed:chart-product-entry-point |
| `frontend/js/modules/render/tradingview_excellent.js` | `381b774aac0f3cde0fe7c239869410833fb97c7f5465caf4681555d54495c6fa` | 7941 | seed:chart-product-entry-point |
| `frontend/js/modules/render/trust.js` | `690ed4cd4832d2fd89262c9ed9fe69c9078c9b6e4797ff02d4cec69cda545306` | 4192 | seed:chart-product-entry-point |
| `frontend/js/modules/render/user_indicator_ui.js` | `d67c32bb01308e20c3c420dbf9f7300a6bbb7df6bd51a8fe01e61726e6b0766d` | 15966 | seed:chart-product-entry-point |
| `frontend/js/modules/render/watchlist_excellent.js` | `d0fad00a3ee54a1c46c1f67ff5038def16f10bdabfe97a89cc4b58e44660f35c` | 6873 | seed:chart-product-entry-point |
| `frontend/js/modules/replay.js` | `1eb33b16dc8c213ceee51c9b9fbac0de07496bc7ebd546c45a97aeebdea50697` | 5334 | seed:chart-product-entry-point |
| `frontend/js/modules/security.js` | `6a76fa9c9d219db9dbea5533c677d1b2feb5b81139be49b3825c1b5f6bed8da1` | 893 | seed:chart-product-entry-point |
| `frontend/js/modules/state.js` | `ce99e5432575fda67534a58bd57ca6e65629eb236fb3519edaba59596895b52e` | 950 | seed:chart-product-entry-point |
| `frontend/js/modules/support_resistance.js` | `05037cd90188390d58a415b080f07b646a4f542bfd42956ad0763e59fb05fad2` | 1590 | seed:chart-product-entry-point |
| `frontend/js/modules/theme.js` | `6ad0878cf271b919505540eee407032a8c1ce963b76c00492caa9cd5203faaa7` | 1534 | seed:chart-product-entry-point |
| `frontend/js/modules/user_indicator.js` | `8a1bced3ea446e929eb45fe1e9a4bc5359210b3a3dd4b9bce530d564932d0f7d` | 6524 | seed:chart-product-entry-point |
| `frontend/js/modules/utils/chart_theme.js` | `9a04753f14f92e50e6c92df9c2a23f79bd65da89f71fd83a271310ef69e9c15a` | 1049 | seed:chart-product-entry-point |
| `frontend/js/modules/utils/timezone.js` | `f5cf3e824fd111bba4e74def6df00780c9411a1892856e3604cd8b0dbeabc40c` | 943 | seed:chart-product-entry-point |
| `frontend/js/modules/utils/version.js` | `794a7aa754ffb25a489f274580919cfccc2593e409df7e918c14cec66a160368` | 1149 | seed:chart-product-entry-point |
| `frontend/js/modules/volume_profile.js` | `8737be00f38051e631372ebae505b1855027f9b7bfbfcb645db088807138b420` | 9860 | seed:chart-product-entry-point |
| `frontend/js/modules/workspace.js` | `e19a8b2c28eb97435e1492505650965d851fc195f8707494714db89d04c5da39` | 17318 | seed:chart-product-entry-point |
| `frontend/js/sw-register.js` | `8f33f83e85c68a7ec540a985e55b958c9cfd918112da02072eb1297a27d5dec2` | 289 | seed:chart-product-entry-point |
| `frontend/js/symbol.js` | `aea0fd0761d259f781b51bf32e7f8f85b995501a1b4b1724762393521279d3b8` | 21261 | seed:chart-product-entry-point |
| `frontend/js/tabs/actions.js` | `5829237b5d57fb6031c96e4593428725b884c882283c81b1f0cfcfeb3d1bb8cc` | 9234 | seed:chart-product-entry-point |
| `frontend/js/tabs/data.js` | `adaba0813028ad17c52a39e0dd914f89ef496d846873bf1a486b84959fe8ddd0` | 26113 | seed:chart-product-entry-point |
| `frontend/js/tabs/forms.js` | `22cbf6ac97190ba1a03408769e14e4787721967c6d87c53eefe749939e91e014` | 30840 | seed:chart-product-entry-point |
