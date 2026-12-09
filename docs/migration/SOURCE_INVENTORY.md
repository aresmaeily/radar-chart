# Source Inventory — shekar-saham → radar-chart

| Field | Value |
| --- | --- |
| Source repository | `aresmaeily/shekar-saham` |
| Source commit (pinned) | `7a41563968dc5ac5d57f5f3d7ac3a674e735ee58` |
| Target repository | `aresmaeily/radar-chart` |
| Target baseline | `1f95d7adcc83b49c2ec31191f953f1c9ee2a8054` |
| Import root | `upstream/shekar-saham/` (original paths preserved) |
| Manifest | `upstream/IMPORT_MANIFEST.json` |
| Import tool | `scripts/migrate_upstream.py` (spec: `scripts/import_spec.json`) |
| Verifier | `scripts/verify_import.py` |

## Headline numbers

The execution order carried a baseline of **158 relevant text files** and required the figure to be revalidated rather than accepted. Revalidation produced a larger inventory, because the seed list was expanded along real import edges to a fixpoint.

| Metric | Value |
| --- | --- |
| Files imported | **258** |
| Text files | **249** |
| Binary files | **9** |
| Total bytes | **3,797,691** |
| Added by transitive closure | **49** (all Python import edges) |
| Seed patterns that matched nothing | **0** |
| Files skipped by the secret-name policy | **0** |

Breakdown by type: 162 `.py`, 53 `.js`, 18 `.md`, 9 binary, 7 `.json`, 4 `.css`, 2 `.html`, 1 `.txt`, 1 `.yml`, 1 `.svg`.

Breakdown by area:

| Area | Files |
| --- | --- |
| `backend/app` | 134 |
| `frontend/js` | 49 |
| `backend/tests` | 32 |
| `docs/architecture` | 13 |
| `frontend/fonts` | 5 |
| `docs/design` | 4 |
| `frontend/css` | 4 |
| root (`LICENSE`, `SECURITY.md`, `Dockerfile`, `docker-compose.yml`) | 4 |
| `electron` | 3 |
| `frontend` root + config + vendor + assets | 7 |

## What was selected, and why

`scripts/import_spec.json` is the auditable record. Seeds are chart-product entry points; everything else in the inventory exists because a seeded module imports it.

**Chart APIs and services.** `api/chart.py` (v0.8 chart router), `api/chart_pro.py` (v1.0 chart-pro: seeded series, indicator alignment, derived constructions), `api/indicator_api.py`, `api/user_indicator_api.py`, `api/strategy_lab.py`, `api/analyst_api.py`, `api/data_quality_api.py`, `api/alert_ops.py`, `api/analytics.py`, `api/excellent.py`.

**Engines.** `chart_builder.py` (OHLCV construction from ticks, MA/EMA/RSI, markers), `derived_charts.py` (Renko, Range, Kagi, Point & Figure, Line Break), `indicators.py`, `indicator_catalog.py`, `indicator_manager.py`, `indicator_reference.py`, `evaluators_reference.py`, `metrics.py`, the full `strategy_dsl/` package (lexer, parser, AST, validator, types, runtime, versioning, indicator program), `backtest.py`, `backtest_optimizer.py`, `backtest_product.py`, `walk_forward.py`, `execution_model.py`, `holdout.py`, `forward_test_paper.py`, `risk_manager.py`, `screener.py`, `strategy_alerts.py`, `symbol_analyst.py`, `confluence.py`, `data_quality.py`, `market_map.py`, `universe_data_quality.py`, `tablocastic.py`, `big_moves.py`, `anomaly.py`, `regime_slices.py`, `trade_detail.py`, `user_indicator_store.py`, `filter_dsl.py`.

**Domain.** `strategy.py`, `timeframe_spec.py`, `market_calendar.py`, `market_session.py`, `instrument_master.py`, `symbol_identity.py`, `governed_alerts.py`, `alert_operations.py`, `golden_set.py`, `golden_set_v2.py`, the research-memory trio, `source_registry.py`, `unit_normalization.py`, `universe_membership.py`, `survivorship_guard.py`, `events.py`, `evidence*.py`, `calibration*.py`, `evaluation_statistics.py`.

**Data.** `store.py`, `mock_market.py`, `seeded_candles.py`, `providers.py`, `fixture_universes.py`, `alert_ops_store.py`, `research_memory_sqlite.py`, plus the two Golden Set JSON payloads.

**Frontend.** All 49 `frontend/js` modules reached from `index.html`/`symbol.html`, the chart renderer `modules/render/chart_pro.js`, `chart_grid.js`, `custom_indicator_ui.js`, `user_indicator_ui.js`, `strategy_lab.js`, `backtest_center.js`, `replay.js`, `indicator_pane.js`, `utils/chart_theme.js`, `workspace.js`, plus `chart_pro.css`, `tokens.css`, `app.css`, `symbol.css`, the Vazirmatn webfonts, and the vendored Lightweight Charts bundle.

**Tests and fixtures.** 32 migrated test modules covering chart-pro API, derived constructions, indicator fixtures, indicator reference, indicator catalog/manager, the strategy DSL family, strategy framework/alerts, backtest framework/optimizer/product, walk-forward, execution model, holdout, timeframe spec, market calendar, user-indicator API and DSL, symbol analyst, data trust hardening, and seeded-candle integrity — with the Golden Set fixtures they consume.

**Docs and packaging context.** `docs/architecture` (13), `docs/design` (4), `LICENSE`, `SECURITY.md`, `Dockerfile`, `docker-compose.yml`, and the `electron/` shell (`main.js`, `backend_service.js`, `package.json`).

## What was deliberately excluded

Excluded by policy, with the reason recorded in `scripts/import_spec.json`:

- **Website shell**: `app/main.py`, `app/api/routes.py`. Both wire the full website (auth, WebSocket hub, static site, AI-2, scheduler). The chart product builds its own application object in `services/chart_api/app.py`.
- **Authentication**: `app/api/auth.py`. The chart product is a local-first application; authentication is an integration concern, not a chart concern.
- **AI-2 and multi-agent runtime**: `ai2_*`, `ai_ma_*`, `multi_agent*`, `governed_generation.py` stays (it is a domain contract used by the evaluator), but the generation APIs and specialist executors are excluded. `AI2_ENABLED=0` remains engaged.
- **Scheduler**: `scheduler_api.py`, `internal_scheduler.py`, `scheduler_*`. `SCHEDULER_ENABLED=0` remains engaged.
- **Product-loop and prediction surfaces**: `product_loops_api.py`, `declared_*`, `product_audit*`, `proactive_research*`, `prediction*` (only where not required by a seeded import edge; `prediction.py` is retained because `prediction_store` and `calibration_metrics` import it).
- **Governance evidence archive**: `docs/governance/evidence/**` — several thousand files of CI transcripts from the source repository. They are provenance of the *website's* governance history, not chart source. They remain in shekar-saham untouched.
- **Secrets and environment**: `*.env`, `*.pem`, `*.key`, `id_rsa`, `*.p12`, `*.pfx`, `credentials*`. None were found in the source tree; the policy is enforced in code (`SECRET_NAME_RE`) and asserted in `tests/migration/test_import_integrity.py`.

## Files outside the initial chart inventory

49 files were pulled in by the Python closure and did not appear in an obvious "chart" reading of the source tree. They are recorded in the manifest with `dependency_reason: python-import:<module>`. The important ones:

`app/core/audit.py`, `app/core/crypto.py`, `app/core/metrics_prom.py`, `app/core/rate_limiter.py`, `app/core/request_id.py`, `app/core/runtime_settings.py`, `app/data/alert_ops_store.py`, `app/data/forex_provider.py`, `app/data/research_memory_sqlite.py`, `app/domain/evidence.py`, `app/domain/evidence_conflicts.py`, `app/domain/evidence_resolution.py`, `app/domain/external_intelligence.py`, `app/domain/filing_extraction.py`, `app/domain/filter_intelligence.py`, `app/domain/fundamental_dossier.py`, `app/domain/g2_gate.py`, `app/domain/market_intelligence.py`, `app/domain/memory_access_audit.py`, `app/domain/opportunity.py`, `app/domain/run_governance.py`, `app/services/market_service.py`, `app/services/ws_hub.py`, `app/services/report_pdf.py`, `app/services/prediction_store.py`, and the remaining service modules.

These are not "chart features". They are the dependency floor that the migrated chart modules actually stand on, and `docs/migration/DEPENDENCY_MAP.md` records which of them are a coupling problem to be removed in Phase 2.

## Licensing

| Component | License | Location |
| --- | --- | --- |
| shekar-saham source | MIT, © 2026 aresmaeily | `upstream/shekar-saham/LICENSE` |
| TradingView Lightweight Charts v4.2.0 | Apache-2.0, © 2024 TradingView, Inc. | `upstream/shekar-saham/frontend/vendor/lightweight-charts.standalone.production.js` (header retained verbatim) |
| Vazirmatn | SIL OFL 1.1 | `upstream/shekar-saham/frontend/fonts/` |

Copies of these notices are restated in `NOTICE` at repository root. The Apache-2.0 obligations (retain notices, state changes) are satisfied because the vendored bundle is byte-identical and unmodified; no chart file was edited during import.

## How to reproduce this inventory

```bash
git clone https://github.com/aresmaeily/shekar-saham && cd shekar-saham
git checkout 7a41563968dc5ac5d57f5f3d7ac3a674e735ee58

cd /path/to/radar-chart
python3 scripts/migrate_upstream.py --source /path/to/shekar-saham
python3 scripts/verify_import.py --source /path/to/shekar-saham
```

The migration tool refuses to run against a checkout whose `HEAD` is not the pinned commit.
