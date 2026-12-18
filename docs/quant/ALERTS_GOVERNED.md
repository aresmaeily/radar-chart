# Governed alerts — `services/quant/alerts.py` + chart-core `mtf-alerts.js` (D15)

Status vocabulary: Implemented + Tested (unit, HTTP, real-browser e2e on synthetic data). Not CI verified on a published SHA from this worktree; not device verified. Delivery stays **in-app only** (EXTERNAL_NOTIFICATIONS_ENABLED=0; external channels recorded `blocked_by_gate`).

## Multi-timeframe conditions (`kind: "mtf"`)
* Rule: `timeframe` = base (the bars evaluated); `params = {logic: all|any, legs: [{timeframe, left, op, right}], calendar_id?}`; `left/right` = `"close"`, a finite number, or `{kind: "indicator", id, params, output?}`; `op` ∈ `> < >= <= cross_up cross_down`. Example: base `60m`, legs `[1D] close > SMA(50)` AND `[60m] RSI(14) < 30`.
* One implementation: chart-core `evaluateMtfCondition` (engine op `alerts.mtf`, browser panel imports the same module). A higher-timeframe leg uses `mtfAlign` (closed-bucket-only, availability = base-bar close): before the first higher bucket closes the leg is `null`; afterwards it reads only the last bucket whose end ≤ the base bar's close. Every row carries bucket start/end/availableAt/base range, and is re-checked in chart-core **and again in Python**; a row that would read an unclosed bucket is refused (`LOOKAHEAD` → HTTP 500 `ENGINE_ERROR`, audited), never evaluated.
* Leg timeframes must be the base or coarser (validated by chart-core at create: `INVALID_TRANSFORMATION` 422, audited).
* Fires on the edge where the combined condition turns true (`mtf_condition_met`). Higher-TF crosses compare bucket j−1 vs j and persist while j is the latest closed bucket.

## Dedup / idempotency
Key = sha256(rule id | condition hash | bar time | event) for `mtf` (wave-2 kinds keep sha256(rule | bar | event)). A key already committed never fires again (audited `deduplicated`), even if the evaluation watermark is rewound (replay). Re-evaluating the same bars is a no-op.

## Provenance + trust
Every event: `trust: SYNTHETIC_OR_PAPER`, `verified: false`, `provenance = {data_source ("caller_bars (unverified)" | "synthetic chart-core bars.series seed=… as_of=…"), dataset_hash, bars_evaluated, forming_last_excluded, verified:false, live_market_data_gate, condition_hash, engine, mtf (alignment rule per leg)}` and per-leg evidence with the exact higher bucket used.

## Lifecycle + audit
`created → armed → triggered → acknowledged`, terminal `expired` / `disabled` (`status` keeps wave-2 values active/fired/expired/disabled). `POST /v1/alerts/{id}/acknowledge`, `POST /v1/alerts/{id}/disable` (author role). Illegal transitions → 409 `LIFECYCLE_REFUSED`. `GET /v1/alerts/audit[?alert_id=]` returns the append-only, hash-chained log (seq, at, actor = principal id, action, alert id, detail, prev_hash, hash) of create/arm/trigger/suppress/dedup/expire/ack/disable/delete **and every refusal** (validation, illegal transition, evaluate of a non-armed rule, look-ahead), plus a chain verification. The chain is verified on every load; a tampered chain refuses to start.

## Failure + recovery
Evaluation works on a copy and commits rule + inbox + keys + audit with one atomic file replace (previous copy kept as `.bak`). Tested crash points: after an event is computed, before commit, between temp-write and rename — in each case memory and disk keep the previous state and a restarted engine fires the event exactly once; a further restart does not re-fire. Corrupt primary file → recovered from `.bak` (audited `state_recovered`); both corrupt → refuses to start rather than silently wiping rules and audit.

## UI
Alerts panel → «هشدار چند-تایم‌فریمی»: condition rows (timeframe, operand + period, operator, operand/level), add/remove, AND/OR, local evaluation with the same chart-core code, optional server registration; server list shows the lifecycle with «تأیید» / «غیرفعال» buttons.

Tests: `packages/chart-core/test/mtf-alerts.test.js`, `tests/quant/test_mtf_alerts.py`, `tests/product/test_api_v1_signals.py::test_d15_*`, `apps/web/test/alerts-mtf.test.js`, `apps/web/e2e/alerts-mtf.spec.mjs`.
