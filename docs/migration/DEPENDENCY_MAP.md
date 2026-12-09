# Dependency Map — migrated chart product

Everything below was read out of the migrated code at `upstream/shekar-saham/`, not assumed from directory names. The purpose is to state plainly which dependencies are safe, which are coupling problems, and what Phase 2 has to remove.

## 1. Layering as it actually exists

```
api/*            HTTP routers (10 chart-facing modules)
  ↓
engines/*        pure computation: chart construction, indicators, DSL, backtest
  ↓
domain/*         contracts: strategy, timeframe, calendar, alerts, evidence, golden sets
  ↓
data/*           stores and providers (in-memory store, seeded generator, HTTP providers)
  ↓
core/*           settings, security, rate limiting, request ids, crypto
```

The layering is mostly honest: the engines are close to pure functions and can be exercised without HTTP. The violations are concentrated in two places — `api/*` reaching into `services/market_service`, and `services/*` reaching into notification and LLM seams.

## 2. Reusable as-is

| Module | Why it is reusable |
| --- | --- |
| `engines/chart_builder.py` | Pure functions: `build_ohlcv_from_ticks`, `calculate_ma/ema/rsi`, `generate_markers_from_signals`. No I/O. |
| `engines/indicators.py`, `indicator_catalog.py`, `indicator_manager.py`, `indicator_reference.py` | Deterministic numeric kernels with a metadata catalog; reference implementations already exist as a separate module, which is the right shape for independent validation. |
| `engines/derived_charts.py` | Renko / Range / Kagi / PnF / Line Break construction from an OHLCV sequence, with a registry (`DERIVED_TYPES`) and explicit parameter contracts. Deterministic. |
| `engines/strategy_dsl/*` | Lexer → parser → AST → validator → runtime with resource budgets. No `eval`/`exec`; the sandbox tests already assert this. |
| `engines/backtest.py`, `walk_forward.py`, `execution_model.py`, `holdout.py` | Deterministic loop over bars with explicit cost/slippage models and same-bar policy. |
| `domain/timeframe_spec.py`, `market_calendar.py`, `market_session.py` | Timeframe grid and Jalali/TSE session rules; the calendar is one of the product's differentiators. |
| `domain/governed_alerts.py`, `alert_operations.py` | Alert lifecycle and dedup contracts. |
| `domain/golden_set*.py` + JSON fixtures | Evaluation harness with versioned fixtures — directly reusable for AI-1/AI-2 evaluation later. |
| `frontend/vendor/lightweight-charts.standalone.production.js` | Apache-2.0 renderer, byte-identical, version 4.2.0. |

## 3. Incomplete, and what is missing

| Area | The gap |
| --- | --- |
| Independent reference maths | `indicator_reference.py` covers a subset. The order calls out ADX, CCI and Williams %R specifically; Phase 2 must add independent implementations and prove equivalence numerically, not by assertion. |
| Drawings and annotations | There is no drawing model in the migrated source: no persisted drawing entity, no coordinate anchoring, no z-order. `support_resistance.js` computes levels, it does not manage user drawings. Phase 2 must build this. |
| Multi-chart workspace | `chart_grid.js` exists but the layout/sync/persistence contract is UI-local, not a product model. Phase 2 must build a real workspace model. |
| Replay | `replay.js` exists on the frontend; there is no deterministic replay *engine* with event records and backward stepping. Phase 3. |
| Multi-timeframe | `timeframe_spec.py` normalises timeframes; there is no MTF alignment/resampling engine with a no-lookahead guarantee. Phase 3. |
| Indicator packages (declarative JSON) | `user_indicator_store.py` and UIDL-1 exist for *user indicator DSL* programs, which is the RSL track. A separate declarative JSON package format with schema validation does not exist. Phase 3 must keep the two tracks apart. |
| Desktop and mobile shells | `electron/` is a shell around the website; `android-app/` in the source repository contains a Capacitor config and a README only. Neither is an independent application. Phase 3. |

## 4. Coupling to the RADAR BOURSE website

Nine of the ten chart-facing API modules depend on `services/market_service`, which is the website's live market singleton:

```
api/chart.py, chart_pro.py, indicator_api.py, user_indicator_api.py,
api/strategy_lab.py, analyst_api.py, analytics.py, excellent.py,
api/data_quality_api.py  →  services/market_service  →  data/providers + services/notifier
```

`market_service` starts a background refresh loop, reads provider credentials from settings, and imports `services/notifier`. That is website behaviour inside a chart request path. The chart service currently tolerates it because the default configuration is `DATA_SOURCE=mock`, so no network call is made and the notifier is inert. That tolerance is not a design — it is a coincidence of configuration. Phase 2 must place a chart-owned data adapter in front of the engines and prove, by test, that the request path no longer transits `market_service`.

`services/notifier.py` is the only egress path for messages (Telegram/Bale), and it imports `httpx`. It is never activated by the chart product; `EXTERNAL_NOTIFICATIONS_ENABLED=0` is asserted at startup.

## 5. Shared backend modules

| Module | Coupling | Verdict |
| --- | --- | --- |
| `core/security.py` | `is_public_path` / `is_sensitive_path` hard-code website URL prefixes | Reusable but must not be the chart product's only defence; the chart service uses its own explicit router allow-list |
| `core/config.py` | Owns every website setting, including provider keys | Reusable as a settings surface; the chart service must not read provider credentials |
| `core/rate_limiter.py`, `request_id.py`, `metrics_prom.py` | Generic middleware | Safe |
| `core/crypto.py` | Fernet keys for stored Telegram/Bale tokens | Not needed by the chart product; included only because `notifier` imports it |
| `services/ws_hub.py` | Website WebSocket fan-out | Should not be reachable from chart workflows; Phase 2 keeps it out of the chart app |
| `data/store.py` | In-memory store with SQLite persistence (`sqlite3`) | Usable, but it is a website-shaped singleton; the chart product needs its own workspace persistence |

## 6. Data-provider assumptions

- `data/providers.py` speaks to two Iranian providers, `brsapi` and `tsetmc`, over `httpx`, with circuit breakers (`fail_threshold`, `reset_seconds`) and per-provider counters.
- Provider selection and credentials come from `core/config.py`; with no credentials the service falls back to `data/mock_market.py`, which is why every chart response currently reports `trust_level: synthetic` and `data_trust.state: mock`.
- The seeded generator is deterministic and pinned by the migrated test fixtures, which is what makes the migrated API tests reproducible.

**Governance consequence:** no live provider may be activated without owner approval. `LIVE_MARKET_DATA_ENABLED=0` is enforced by `services/chart_api/governance.py::assert_safe`, which refuses to start the service if it is set.

## 7. Synthetic and paper paths

| Path | Where | Trust label |
| --- | --- | --- |
| Seeded deterministic generator | `data/seeded_candles.py`, `data/mock_market.py` | `SYNTHETIC_OR_PAPER` |
| Mock fallback after provider failure | `data/providers.py` → `data_trust.state == "mock"` | `SYNTHETIC_OR_PAPER` |
| Paper forward test | `engines/forward_test_paper.py` | `SYNTHETIC_OR_PAPER` |
| User file import | does not exist yet | Phase 2 adds it as `USER_IMPORTED` |

## 8. Persistence dependencies

- SQLite via the standard library: `data/store.py`, `data/alert_ops_store.py`, `data/research_memory_sqlite.py`, `data/memory_access_audit_sqlite.py`, `services/prediction_store.py`, `services/research_memory_service.py`.
- Encryption at rest for research memory: AES-256-GCM through `core/crypto.py`, keyed by `FERNET_KEY`.
- No PostgreSQL, no Redis, no message broker. The chart product can stay file-and-SQLite based.

## 9. Platform assumptions

- No `sys.platform` / `win32` branches anywhere in `backend/app`. The backend is platform-neutral.
- `requirements.txt` carries `tzdata==2026.3` because Windows has no IANA database — that is the only Windows-specific accommodation and it is already pinned.
- Frontend uses `Intl` and `ZoneInfo("Asia/Tehran")`-derived instants; the calendar module is the single source of session truth.
- The `electron/` shell spawns a Python runtime from `electron/resources/python-runtime`, which does not exist in the imported snapshot. Windows packaging is therefore Phase 3 work, not a freebie.

## 10. Licensing and vendor restrictions

- Repository source: MIT. Vendored chart library: Apache-2.0 (TradingView Lightweight Charts 4.2.0), notices retained in place and restated in `NOTICE`.
- The Apache-2.0 grant permits redistribution and modification provided notices are kept and changes stated. The bundle is unmodified.
- No license incompatibility exists between MIT source and Apache-2.0 vendor code.

## 11. Test coverage of the migrated code

The migrated suite is substantial — 848 passing tests — but its shape matters more than its size:

- **Well covered:** chart-pro API envelopes, derived constructions, indicator catalog/manager/fixtures, the strategy DSL (parser, types, validator, runtime, sandbox, MTF runtime), backtest framework/optimizer/product, walk-forward, timeframe spec, calendar, seeded-candle integrity.
- **Not covered at all: the frontend.** No executed frontend test was imported: the source repository's frontend tests are static assertions over website markup and were outside the chart inventory. The 53 migrated `.js` modules currently have zero behavioural coverage, which is why Phase 2 builds a testable chart core in JavaScript rather than extending the untested renderer in place.
- **Not covered at all:** drawings, workspace persistence, replay determinism, MTF alignment, indicator packages, desktop/mobile shells, import/export integrity.
