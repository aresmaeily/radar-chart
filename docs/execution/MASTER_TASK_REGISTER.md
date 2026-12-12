# MASTER TASK REGISTER

| Field | Value |
| --- | --- |
| Version | 1.0.0 — 2026-12-12 (Asia/Tehran) |
| Prepared by | Agent 2 (forensics) for Agent 1 (orchestrator owns this register going forward) |
| Basis | `docs/benchmark/GAP_ANALYSIS.md`, `docs/architecture/REPOSITORY_FORENSICS.md` (DEF-xxx), directive Part G stages 0–11 |
| Tree | `2ca488f` |

Status values: Done / In flight (assigned in wave 1; Agent 2 has **not** verified any result) / Open / Blocked / Owner-gated. Agents: A1 orchestrator, A2 forensics, A3 chart/UX, A4 data/quant/API, A5 AI, A6 QA/security/perf. Priority P0 = blocks product use or safety; P1 = required for an owner dimension; P2 = completes a dimension; P3 = later/optional. "OD" = owner dimension numbers (see `OWNER_MATRIX_MAPPING.md`). A task is accepted only when its acceptance test passes on a pushed SHA with a CI run ID (and E2E evidence where stated); until push access exists (T-004) the best attainable state is Tested (local).

| ID | Task | Owner | Prio | Depends on | Stage | OD | Acceptance test | Evidence required | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-001 | Owner-matrix mapping OD-01..24 ↔ repo D-IDs | A2 | P0 | — | 0 | all | OWNER_MATRIX_MAPPING.md committed; every OD row has repo IDs, files, tests, status, mismatch | commit 8067006 | Done (A2, this branch) |
| T-002 | Repository forensics baseline (SHAs, PR/CI, re-run tests, DEF list) | A2 | P0 | — | 0 | all | REPOSITORY_FORENSICS.md with run IDs and pasted tails | commit f5d245e | Done (A2, this branch) |
| T-003 | Reconcile README/HANDOFF/STATUS (B2) + README.fa.md | A2 | P0 | T-001, T-002 | 0 | all | No doc claims PR unmerged or 'Phase 2 next'; STATUS has OD column + History section; README.fa.md exists | this branch | Done (A2, this branch) |
| T-004 | Push access + CI for engineering branches | Owner | P0 | — | 0 | all | CI run ID on an agent-branch SHA | owner H-05 | Owner-gated |
| T-005 | Owner re-supplies full matrix v1.0.0 (OD-15..24 rows) | Owner | P1 | — | 0 | 15–24 | Mapping rows extended with verbatim owner rows | owner OD-Q2 | Owner-gated |
| T-006 | Real-browser E2E harness (Playwright 1.66 + cached chromium-1259) loading apps/web/dist | A6 | P0 | — | 0 | 1,3,4,7,20 | CI-runnable test: page loads, 0 console errors, main canvas has >1% non-background pixels | tests/e2e/*, screenshot | In flight (wave 1) — unverified by A2 |
| T-010 | Fix LWC v4 API in chart-view (DEF-A6-001): add*Series + separate-pane strategy | A3 | P0 | T-006 | 1 | 1,3,5 | Playwright: candlestick canvas non-blank; RSI pane rendered in its own chart/scale; no `addSeries` call remains; unit stub updated to v4 surface | E2E test + pixel probe | In flight (wave 1) — unverified by A2 |
| T-011 | Timeframe-aware FixtureAdapter (DEF-A2-004) | A4 | P0 | — | 1 | 2 | getSeries('1m') bar spacing = 60 000 ms; '1s'=1 000; '10R' returns range construction with label `derived:range`; mislabel impossible (test) | adapter.test.js | Open |
| T-012 | Versioned /api/v1 chart contract + ApiAdapter in chart-core (DEF-A2-005) | A4 | P0 | T-011 | 1 | 2,23 | OpenAPI snapshot test; ApiAdapter returns trust/provenance fields; web uses API when reachable, falls back to fixtures with visible SYNTHETIC label (E2E with service running) | tests/product/test_api_v1.py, E2E | In flight (wave 1) — unverified by A2 |
| T-013 | AuthN/AuthZ for chart API; actor from credential, not body (DEF-A2-006) | A4 | P0 | T-014, T-084 | 1 | 21,16 | Unauthenticated mutating call → 401; self-approval test with two identities; body `actor` ignored | tests/product/test_auth.py | Open |
| T-014 | Persist lifecycle + package registries (DEF-A2-007) | A4 | P1 | — | 1 | 23,16 | State survives process restart (test restarts app on same RADAR_DATA_DIR); corrupted store → typed error | test_persistence.py | Open |
| T-015 | Typed refusal/error envelope across product API | A4 | P1 | T-012 | 1 | 23 | Every 4xx/5xx has {code, reason, request_id}; contract test over all product routes | contract test | Open |
| T-016 | LICENSE file + NOTICE covers apps/web/vendor LWC copy (DEF-A2-010) | A1 | P3 | — | 1 | 21 | LICENSE present; NOTICE lists both vendored paths | owner OD-Q6 | Open |
| T-017 | Dependency advisory review incl. orjson 3.11.9 (DEF-A2-009); pip-audit + npm audit in CI | A6 | P1 | T-004 | 1 | 21 | Audit report committed; remediation plan respects upstream immutability (owner approval if upstream correction) | docs/security/DEPENDENCY_AUDIT.md | Open |
| T-084 | Threat model + security tests (authZ, XSS in drawing text, import validation, CORS, rate limits, prompt-injection) | A6 | P1 | — | 1 | 21 | docs/security/THREAT_MODEL.md + failing-then-passing tests per threat | tests | In flight (wave 1) — unverified by A2 |
| T-020 | Port exact 10R/100R/1000R semantics from upstream build_range_bars (DEF-A2-008) | A4 | P0 | T-011 | 2 | 1,2 | Golden fixtures produced by upstream Python `build_range_bars` on 3 inputs; JS output equal bar-for-bar (OHLCV, count); '10R' in UI renders that construction (E2E) | constructions.test.js + golden JSON | In flight (wave 1) — unverified by A2 |
| T-021 | Missing chart types: Baseline, HLC area, Step line, Line+markers, Columns, High-low | A3 | P1 | T-010 | 2 | 1 | `test_chart_type_<name>` data test per type + E2E pixel assertion per type | E2E | Open |
| T-022 | Volume candles with real width/volume encoding (not a style hint) | A3 | P2 | T-010 | 2 | 1 | Wider body for higher-volume bar measured in pixels | E2E | Open |
| T-023 | Derived construction parity JS vs upstream derived_charts.py | A4 | P1 | — | 2 | 1 | Renko/Kagi/P&F/LineBreak equal on shared fixtures | parity test | In flight (wave 1) — unverified by A2 |
| T-024 | Session-aware timeframes (Asia/Tehran, TSE/IFB sessions) + native/resampled/synthetic labels | A4 | P1 | T-043, T-012 | 2 | 2,22 | Daily bucket for TSE uses Tehran trading day; label field on every series; lower-from-higher refused with typed reason | timeframe tests | Open |
| T-025 | Tick-fixture aggregation tests test_timeframe_aggregation_<tf>, test_no_mixed_bar_modes | A4 | P1 | — | 2 | 2 | Named tests pass for s/m/h/D/W/M/T/R/V | test files | Open |
| T-026 | Restore upstream catalog parity: OBV, VWAP, New High Rate, A/D Line (DEF-A2-013) | A4 | P1 | — | 2 | 5 | 4 indicators with reference tests; catalog ≥14 | indicators.test.js | Open |
| T-027 | Indicator contract metadata for every indicator (formula, params+bounds, warm-up, missing-data, repaint, look-ahead, inputs, outputs) and ≥60 indicators | A4 | P1 | T-026 | 2 | 5,6 | Schema validator rejects an indicator lacking any field; catalog count ≥60; each has fixture tests | indicators contract test | In flight (wave 1) — unverified by A2 |
| T-028 | Independent references for RSI/MACD/Bollinger/Stochastic + 6 owner fixtures (constant, rising, falling, zero-volume, missing, extreme) | A4 | P1 | — | 2 | 5 | `test_indicator_<id>_formula_correctness` per indicator; reference ≠ implementation under test | tests | Open |
| T-029 | Indicator sub-panes render in real browser (RSI, MACD, ATR…) | A3 | P1 | T-010 | 2 | 5 | E2E: each separate-pane indicator has its own non-blank canvas region | E2E | Open |
| T-030 | Horizontal-line price fix (DEF-A2-002) | A3 | P0 | T-010 | 2 | 4 | E2E: drawn horizontal line y-pixel matches priceToCoordinate(price) ±1px | E2E | In flight (wave 1) — unverified by A2 |
| T-031 | Replace window.prompt text entry with inline editor (DEF-A2-003) | A3 | P2 | T-010 | 2 | 4 | E2E: create, edit, delete text note without dialogs | E2E | In flight (wave 1) — unverified by A2 |
| T-032 | Drawing set expansion: ray, extended line, parallel channel, Fib extension, Fib fan, measure, risk-reward box, ellipse, triangle, callout | A3 | P1 | T-010 | 2 | 4,14 | Model tests per type + E2E create/select/move/delete | drawings tests | In flight (wave 1) — unverified by A2 |
| T-033 | Drawing undo/redo command stack + lock/group | A3 | P1 | — | 2 | 4 | Undo/redo across create/move/delete/style restores exact JSON; group move moves all | drawings tests | In flight (wave 1) — unverified by A2 |
| T-034 | Drawing export/import (versioned JSON + SHA-256), per symbol/timeframe/workspace persistence | A3 | P1 | T-033 | 2 | 4,24 | Round-trip identical; tampered checksum refused with typed reason | tests | In flight (wave 1) — unverified by A2 |
| T-035 | test_drawing_coordinate_stability in real browser (5× zoom, pan, resize, TF change, reload) | A6 | P1 | T-010, T-030 | 2 | 4 | Anchor stays at bar N / price P in data space after each op | E2E | Open |
| T-036 | Layouts beyond 1/2/4: 3, 6, 8, 9, 12, 16 and user-defined grid | A3 | P1 | T-010 | 2 | 3 | E2E: each layout renders N non-blank charts; perf sample recorded for 16 | E2E | In flight (wave 1) — unverified by A2 |
| T-037 | Link groups (symbol / interval / crosshair / time per group) | A3 | P1 | T-036 | 2 | 3 | Two groups in one workspace: change in group A does not touch group B (E2E) | E2E | In flight (wave 1) — unverified by A2 |
| T-038 | Named layouts save/restore + workspace file export/import | A3 | P1 | T-034 | 2 | 3,24 | Export → clear storage → import restores layout, indicators, drawings byte-identically | E2E | In flight (wave 1) — unverified by A2 |
| T-039 | test_multichart_sync_pan (4 symbols, pan one, linked advance) | A6 | P1 | T-037 | 2 | 3 | Owner-named test passes in real browser | E2E | Open |
| T-040 | Complete Persian RTL UI with Vazirmatn (reuse upstream fonts) and Persian digits | A3 | P1 | T-010 | 2 | 22 | E2E: dir=rtl, no LTR leakage in toolbar/menus, digits ۰–۹ in prices when fa; screenshot | E2E | Open |
| T-041 | Jalali ↔ Gregorian conversion library with reference vectors | A4 | P0 | — | 2 | 22,2 | ≥1000 round-trip dates + known Nowruz boundaries incl. leap years; no network | jalali tests | In flight (wave 1) — unverified by A2 |
| T-042 | Jalali time axis + date navigation (go-to-date in Jalali) | A3 | P1 | T-041, T-010 | 2 | 22,2 | E2E: axis shows Jalali labels in fa; go-to 1403/01/01 scrolls to 2024-03-20 | E2E | Open |
| T-043 | TSE/IFB declared, versioned session & holiday calendars (product-owned data; reuse market_calendar.py model) (DEF-A2-017) | A4 | P1 | — | 2 | 22,2,10 | Calendar file has version+source+as-of; undeclared year → typed UNDECLARED, never guessed | calendar tests | In flight (wave 1) — unverified by A2 |
| T-044 | Iran instrument metadata: دامنه نوسان price band, tick/lot size, base volume, symbol status, حقیقی/حقوقی fields | A4 | P1 | T-012 | 2 | 22,9 | Instrument schema test; fixture symbols only, labelled; no claim of full TSE coverage | schema tests | In flight (wave 1) — unverified by A2 |
| T-045 | Price-limit band (دامنه نوسان) overlay on chart | A3 | P1 | T-044, T-010 | 2 | 22 | E2E: band lines at prior close ×(1±limit) for fixture symbol; hidden for non-TSE | E2E | Open |
| T-046 | حقیقی/حقوقی (individual/institutional) flow panel | A4 | P2 | T-044 | 2 | 22,9 | Computed from fixture fields with trust label; refuses when fields absent | tests + E2E | Open |
| T-047 | Persian symbol search & sort (ی/ي، ک/ك normalization, ZWNJ) | A4 | P1 | T-044 | 2 | 22,9 | Search 'فولاد' finds 'فولاد' with Arabic ي/ك variants; collation test | tests | Open |
| T-048 | Adjusted TSE series (capital increase; capital increase + cash dividend) with event markers from admitted corporate-action data (competitive R-1) | A4 | P2 | T-044 | 2 | 22,1 | Adjusted and unadjusted series both available and labelled; adjustment factors reproducible from declared events; refuses when events not admitted | tests | Open |
| T-050 | Replay: 9 speeds (DEF-A2-014) | A3 | P1 | T-010 | 3 | 7 | Speed list has 9 entries; E2E measured bar rate within ±15% per speed | E2E | In flight (wave 1) — unverified by A2 |
| T-051 | Synchronized multi-chart replay | A3 | P1 | T-037, T-050 | 3 | 7,3 | Two linked charts stay on the same timestamp through play/step/seek (E2E) | E2E | In flight (wave 1) — unverified by A2 |
| T-052 | Replay no-lookahead across indicators, drawings and strategy signals (test_replay_no_lookahead_bar_<N>) | A4 | P1 | — | 3 | 7,10 | Outputs at N byte-identical when bars N+1… appended; bar N+1 absent from every output | tests | Open |
| T-053 | Replay session save/export/restore | A3 | P2 | T-050 | 3 | 7,24 | Exported session restores cursor, speed, audit log | tests | In flight (wave 1) — unverified by A2 |
| T-054 | test_mtf_daily_ema_consistency + session-calendar isolation across TFs | A4 | P1 | T-043 | 3 | 10 | Daily EMA on 15m equals direct daily EMA at each date; Tehran sessions respected | tests | Open |
| T-055 | MTF alignment/summary panel in real browser | A3 | P2 | T-010 | 3 | 10 | E2E panel shows closed-bucket-only rows | E2E | Open |
| T-056 | In-app alerts UI (price, indicator, drawing level) over governed alert engine; external delivery stays gated | A3 | P1 | T-012, T-057 | 3 | 8 | E2E: create price alert, synthetic feed crosses, one in-app notification, audit entry | E2E | Open |
| T-057 | Alert engine product tests: test_alert_fire_once, dedup/idempotency, expiry, trust-aware firing | A4 | P1 | T-012 | 3 | 8 | Owner-named tests pass; EXTERNAL_NOTIFICATIONS gate verified closed | tests | Open |
| T-058 | MTF-confirmation and market-structure alerts | A4 | P2 | T-057, T-061 | 3 | 8,10 | Condition evaluated only on closed higher-TF buckets | tests | Open |
| T-059 | Watchlist panel: multiple lists, add/remove/reorder, persistence, chart-to-watchlist | A3 | P1 | T-012 | 3 | 9 | E2E across reload | E2E | Open |
| T-060 | Screener UI over filter DSL with as-of and trust columns; export CSV | A3 | P2 | T-059, T-044 | 3 | 9,24 | E2E filter result set; every row shows as-of + trust | E2E | Open |
| T-061 | Market-structure engine (swings, BoS, ChoCh, FVG) with indicator contract | A4 | P2 | T-027 | 3 | 5,10 | Deterministic on fixtures; no-repaint declaration tested | tests | Open |
| T-062 | Volume profile (session/visible/fixed range) (port upstream volume_profile.js) | A4 | P2 | T-027 | 3 | 5 | Bucket volumes sum to input volume; E2E render | tests + E2E | Open |
| T-063 | Detachable chart windows (web popup + BroadcastChannel sync; desktop BrowserWindow) | A3 | P2 | T-037 | 3 | 3,19 | E2E: detached window stays in sync both directions; closing restores pane | E2E | Open |
| T-064 | Keyboard shortcuts + help overlay | A3 | P2 | T-010 | 3 | 4,19 | E2E key map test | E2E | Open |
| T-070 | RSL editor UI with syntax highlight + validator diagnostics | A3 | P2 | T-012 | 4 | 11 | E2E: invalid program shows typed diagnostic at line/col; no eval | E2E | Open |
| T-071 | Backtest report UI: equity, underwater, trade ledger, rejected trades, CSV export | A3 | P2 | T-012 | 4 | 12,24 | E2E report from fixture strategy; CSV checksum matches envelope | E2E | Open |
| T-072 | Backtest owner protocol: 1 000-bar reference within 1e-6; test_backtest_no_lookahead; test_backtest_rejected_trades_logged | A4 | P1 | — | 4 | 12 | Named tests pass | tests | Open |
| T-073 | Surface walk-forward efficiency + fold table in envelope; test_wfo_window_separation, test_wfo_reproducibility | A4 | P2 | — | 4 | 13 | WFE equals upstream value; named tests pass | tests | Open |
| T-074 | Monte Carlo trade-sequence + bootstrap with recorded seed; cost/parameter sensitivity | A4 | P2 | T-073 | 4 | 14 | Same seed → identical distribution; seeds in envelope | tests | Open |
| T-080 | apps/desktop Electron shell for RADAR CHART (contextIsolation, sandbox, no nodeIntegration, local chart_api) | A3 | P2 | T-012 | 5 | 19 | Linux-side: security-flag test + app boots headless (xvfb) and loads chart; Windows acceptance Blocked (H-04) | tests | Open |
| T-081 | Windows unsigned installer via GitHub Windows runner + install/upgrade/rollback test | A3 | P2 | T-080, T-004 | 5 | 19 | CI artifact with SHA-256 provenance; install test on Windows runner | Blocked: H-04/H-05 | Blocked (H-04/H-05) |
| T-082 | Android ADR (Capacitor vs Kotlin vs TWA) + apps/android build | A3 | P3 | T-012 | 5 | 18 | ADR committed; APK build Blocked until SDK/JDK host | Blocked: H-04 | Blocked (H-04/H-05) |
| T-083 | Performance protocol in real browser: 40k-bar render, 1 000 pans, 16-chart load, memory growth; ≥100 samples p50/p95/min/max/mean | A6 | P1 | T-010, T-006 | 5 | 20 | RESULTS.md entries with environment; thresholds stay Provisional (H-03) | perf JSON | In flight (wave 1) — unverified by A2 |
| T-090 | Typed chart-analysis contract (facts/metrics/interpretations/scenarios/invalidation, evidence ids, data cutoff) | A5 | P1 | T-012 | 6 | 15 | Schema test: claim without evidence id rejected; unavailable inputs listed | tests | In flight (wave 1) — unverified by A2 |
| T-091 | Deterministic analyst adapter over upstream symbol_analyst (no LLM) | A5 | P1 | T-090 | 6 | 15 | Analysis for fixture symbol has every claim linked to a computed metric | tests | Open |
| T-092 | AI analysis panel in web (evidence links, uncertainty, gate state shown) | A3 | P2 | T-091, T-010 | 6 | 15 | E2E: panel renders; AI2 disabled message when gate closed | E2E | Open |
| T-093 | Thin Governor + bounded Orchestrator (run identity, budgets, kill switch) | A5 | P2 | T-090 | 7 | 17 | Budget exceed → typed termination; audit record | tests | In flight (wave 1) — unverified by A2 |
| T-094 | Research memory separation (RunContext / Episodic / Semantic) with immutability | A5 | P2 | T-093 | 8 | 17 | Episodic write-once test; semantic versioned | tests | In flight (wave 1) — unverified by A2 |
| T-095 | Governed NL→RSL designer pipeline (draft-only, sandbox, backtest, WFO, human review) | A5 | P2 | T-094, T-070, T-073 | 8 | 16 | Generated program never executed via eval; lifecycle stays DRAFT until human approval | tests; LLM Owner-gated | Open |
| T-096 | External intelligence: source registry, injection defense, Two-Key | A5 | P3 | T-094 | 9 | 15,17,21 | Injected instruction in source text has no effect (test) | tests | Open |
| T-097 | Product intelligence proposals (no autonomous mutation) | A5 | P3 | T-096 | 10 | 17 | Proposal artifacts only; no write path to production config | tests | Open |
| T-100 | ACCEPTANCE_EVIDENCE_INDEX + independent challenge of each agent claim | A2 | P1 | T-004 | 11 | all | Every accepted claim has test path, SHA, CI run, browser evidence | docs/benchmark/ACCEPTANCE_EVIDENCE_INDEX.md | Open |
| T-101 | Final acceptance package | A1 | P1 | T-100 | 11 | all | Directive Part K items 1–21 each evidenced or marked Blocked/Owner-gated | release docs | Open |

## Counts

- Tasks: 78; by owner: A1 2, A2 4, A3 30, A4 27, A5 7, A6 6, Owner 2; by priority: P0 12, P1 40, P2 22, P3 4
- No completion percentage is computed (directive Part K).
