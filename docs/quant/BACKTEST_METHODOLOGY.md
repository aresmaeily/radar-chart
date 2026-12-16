# Backtest methodology — `services/quant` (D12–D14)

Status vocabulary per charter. Everything here is **Implemented + Tested** unless marked otherwise. All results are labelled `SYNTHETIC_OR_PAPER`; nothing produced here is evidence of live or verified performance, and the six gates stay closed.

## 1. Reuse vs rewrite (written comparison, as the charter requires)

| Concern | Upstream (`upstream/shekar-saham/backend/app/engines`) | `services/quant` | Decision |
|---|---|---|---|
| Execution model (fill policy, latency, spread/slippage arithmetic, volume cap, lot floor, same-bar re-entry, close-only stops, END_OF_DATA close, per-bar order) | `execution_model.py` + `backtest_product.run_backtest` | Same conventions, ported | **Reused semantics**, parity-tested against the upstream engine itself (`tests/quant/test_upstream_parity.py`, 6 cases incl. both fill policies, stops/targets, gaps: identical trades, quantities, prices, net PnL and every equity point to 1e-12). |
| Commission | one symmetric `commission_pct` | side-specific buy/sell % + presets `tse`, `ifb` | Upstream cannot express TSE's asymmetric fees → re-implemented (upstream must not be edited). |
| Price limits (دامنه نوسان) | not modelled | buy refused at/above `upperLimit` (صف خرید), sell deferred at/below `lowerLimit` (صف فروش) | New. |
| Entry affordability | margin check excludes commission (cash can go negative by the fee) | qty capped so `notional × (1+buy fee) ≤ cash` | Stricter by design; parity cases use sizing that never binds this cap. |
| Multi-symbol portfolio, shorts, trailing stops, intrabar TP/SL, regime labels | supported | **not implemented** (single symbol, long-only, close-only stops) | Gap recorded; upstream engine remains available via its own routes. |
| Walk-forward rolling window math | `walk_forward.fold_windows` | imported read-only and used as-is | **Reused**. Anchored variant added. |
| Strategy language | RSL-1 compiler/interpreter `strategy_dsl` | imported read-only (`RSLStrategy` adapter) | **Reused**; never executed as Python. |
| Indicator maths for templates | upstream Python kernels | chart-core via the engine bridge (`indicators.batch`) | One implementation: chart-core (independently validated, `docs/data/INDICATORS.md`). |

## 2. Execution model (per bar *i*, fixed order)

1. Apply fills scheduled for bar *i*.
2. If a position is open, not pending exit, and *i* > entry bar: close-only stop-loss, then take-profit; a hit schedules an exit through the fill pipeline.
3. `strategy.decide(i)` — **exit first**, then entry. Entry is refused while positioned, while an entry is pending, and on the bar a position closed (same-bar re-entry off by default).
4. Mark to market at `close[i]`; append the equity point; count exposure if a position is open.

* **Signal timing:** a decision is known at the close of bar *i*.
* **Fill policy:** `next_bar_open` (default) executes at `open[i+1+latency]` — structurally after the signal; `bar_close` executes at `close[i+latency]` and is a declared approximation.
* **Fill price:** buy `raw·(1+spread/2)·(1+slip)`, sell `raw·(1−spread/2)·(1−slip)` (upstream arithmetic).
* **Sizing:** `qty = floor_lot(min(equity·position_pct/100 / close[i], cash / est))` with `est = close[i]·(1+spread/200)·(1+slip/100)`; then volume cap (`volume_cap_pct` × execution-bar volume), lot floor, affordability incl. buy commission, `min_lot` refusal.
* **Costs:** commission = notional × side %; spread and slippage are inside the fill price and reported separately per trade (never subtracted twice).
* **Price limits (`price_limits="enforce"`, default):** bars carrying `upperLimit`/`lowerLimit` (the synthetic generator emits them from the instrument's band) lock a buy whose execution price ≥ upper and a sell whose execution price ≤ lower. A locked entry is dropped (`entry_refused:price_limit_buy_queue`); a locked exit re-queues for the next bar (`exit_deferred:price_limit_sell_queue`). Queue position / partial fills inside a locked queue are **not** modelled.
* **End of data:** an open position closes at the last close with sell costs (`END_OF_DATA`).
* **Settlement:** proceeds are treated as reusable immediately (T+0). TSE equities settle **T+2 (PROVISIONAL)**; not modelled — recorded in every result's `limitations`.
* **Determinism:** no clock, no RNG, no I/O in the engine; `result_digest = sha256(engine, config, dataset_hash, metrics, trades, equity)`; identical inputs → identical digest (tested).

### TSE / IFB fees — PROVISIONAL
TSE buy **0.3712 %**, sell **0.88 %** (incl. 0.5 % transfer tax); IFB buy **0.3632 %**, sell 0.88 %. Sources (retrieved 2026-12-15): help.irfarabi.com fee table (updated 1405/04/16), maskanbrokerage.ir/fee-rate, idbr.ir/fees (cites SEO fee-cap schedule ed. 49, 1405/04/27). These are statutory caps quoted by brokers, not read from the SEO bulletin itself; per-trade fee caps are not modelled.

## 3. Strategies
* **RSL-1** programs compiled by the upstream compiler (whitelisted functions; parse/typecheck/validate; risk spec `stop_loss_pct`, `take_profit_pct`, `max_position_pct` honoured).
* **Templates** (`GET /v1/strategies`): `ma_cross` (SMA/EMA), `rsi_reversion`, `donchian_breakout` (previous-bar channel), `supertrend_follow`, `buy_and_hold`. Rules are evaluated on closed bars only.
* **No-look-ahead:** decisions on a prefix equal decisions on the full series (templates via real chart-core, RSL via upstream interpreter); scrambling all bars after *k* leaves equity on `[0, k−1)` and all trades closed before *k−1* unchanged (10 property cases, both fill policies). `tests/quant/test_no_lookahead.py`.

## 4. Metrics (`services/quant/metrics.py`)
Undefined cases return `null`, never a fabricated 0/∞.
* total return = final/initial − 1; **CAGR** = (final/initial)^(1/years) − 1 with years from first/last timestamp (365.25-day years).
* bar returns rₜ = Eₜ/Eₜ₋₁ − 1; **Sharpe** = mean/sample-stdev × √annualization (rf = 0, default 252; set 240-ish for TSE sessions if preferred); **Sortino** = mean / √(mean(min(r,0)²)) × √annualization; annualized volatility; **Calmar** = CAGR / MaxDD.
* **MaxDD** = max over t of (peakₜ − Eₜ)/peakₜ, with peak/trough index, recovery bars and longest underwater stretch.
* trades: count, **win rate** (net PnL > 0), **profit factor** (Σwins / |Σlosses|, `null` + note when no losses), averages, holding bars; **exposure** = bars ending with an open position / bars; fees and costs; tail (bar VaR/CVaR 95 % when ≥ 20 returns); buy-and-hold benchmark return over the same span.
* Independently re-computed in `tests/quant/test_engine.py` (brute-force O(n²) drawdown, `statistics` Sharpe, CAGR, win rate, profit factor, exposure, equity reconciliation).

## 5. Walk-forward (`POST /v1/walkforward`)
* Windows: `rolling` = upstream `fold_windows` (train `[i·test, i·test+train)`, test right after); `anchored` = train `[0, train+i·test)`. Test windows are disjoint and chronological.
* Per fold: every grid point (≤ 200) is ranked on the in-sample window only (objective `sharpe` | `total_return` | `profit_factor`, deterministic tie-break); the winner is frozen; the OOS window is evaluated **exactly once** (`oos_eval_count = 1`). Indicator warm-up uses up to `warmup_bars` bars *before* the window (signals there are suppressed via `trade_from`), never bars after it.
* Optional final **holdout** (`holdout_pct`): excluded from every fold; parameters selected on all pre-holdout data; evaluated once.
* Summary: chained/mean/median OOS return, positive folds, **WFO efficiency** = mean OOS return-per-bar / mean IS return-per-bar (`null` when IS ≤ 0), distinct parameter sets selected (stability), and a multiple-testing note (IS figures are selection-biased).
* Tested: windows = upstream math; OOS run count; scrambling bars after fold 0 leaves fold 0 identical; scrambling the holdout leaves all folds identical; unfit windows refused (`RANGE_TOO_LARGE`).

### 5a. Walk-forward completion (D19, wave 4)
* **Walk-forward efficiency (WFE)** = annualised OOS return ÷ annualised IS return of the selected parameters. Annualisation: `(1+R)^(annualization / bars) − 1` with `config.annualization` bars per year (default 252). Reported **per fold** (`folds[k].wfe`, with `is_annualized_return` / `oos_annualized_return`) and in aggregate: `summary.wfe` = mean fold OOS annualised ÷ mean fold IS annualised; `summary.wfe_pooled` = chained OOS return annualised over all OOS bars ÷ mean fold IS annualised. **`null` whenever the IS denominator is ≤ 0 or undefined** (a ratio against a losing in-sample would invert the sign and mean nothing) — the panel shows «تعریف‌نشده». The older per-bar `wfo_efficiency` is kept for compatibility.
* **OOS exactly once — counted, not asserted by construction.** Every window run goes through a counter (`evaluation_counts`: `foldK:is` = grid size, `foldK:oos` = 1, `holdout:selection` / `holdout:eval`). The run refuses with `ENGINE_ERROR` if any fold's OOS count ≠ 1 or IS count ≠ grid size. Tests also spy independently on the windows the strategy is prepared on.
* **Strict separation.** `separation_checks` per fold: train non-empty, test non-empty, train ends before test starts, test after the previous test, test before the holdout, warm-up strictly before its window, within data. Any violation refuses the run (`ENGINE_ERROR`) instead of evaluating it (tested with an overlapping window generator).
* **Leakage / look-ahead regressions** (`tests/quant/test_walk_forward_d19.py`): perturbing fold k's test window cannot change fold k's selection or IS metrics, nor any earlier fold; no window's strategy is ever prepared with a bar beyond the window end; future-bar scrambling (existing) leaves earlier folds identical.
* **Per-fold execution + timing.** `folds[k].oos_execution`: OOS trades, exposure, fees+spread+slippage paid, commission, average holding bars, engine fill events (e.g. `entry_refused:price_limit_buy_queue`, `entry_volume_capped`). `timing.per_fold`: IS-selection ms and OOS-evaluation ms — wall-clock, therefore **excluded from `result_digest`**.
* **Reproducibility.** No randomness in the walk-forward itself; the only random component (robustness Monte Carlo) is seeded by `seed` (request field, default 7). Identical request ⇒ identical `result_digest` and `run_id` (tested at engine level and over HTTP, and in the browser e2e by running twice). A different `seed` leaves every fold identical.
* **Assumptions recorded** (`assumptions`): cost model (preset, side-specific commissions), `fee_status` = `PROVISIONAL` for the TSE/IFB presets with the source URLs, spread + slippage model, liquidity (volume cap % of the execution bar, lot size, price-limit queues), execution (fill policy, latency, position %), settlement (T+0 assumed; TSE T+2 PROVISIONAL, not modelled), annualisation.
* **Robustness / sensitivity** (`robustness`, on by default; `"robustness": null` skips it; `pcts` 1–8 non-zero values in [−90, 300], default ±10/±20 %): the most-often selected parameter set (ties → earliest fold) is the base; each numeric parameter is moved by each pct one at a time (ints rounded, invalid combos reported as skipped) and re-run over the **same OOS windows** with the same warm-up; reported per point: chained OOS return and delta vs base, plus sign stability and worst/best delta. A seeded Monte Carlo bootstrap over the pooled OOS trades (refused below 10 trades). Diagnostic only: perturbed runs never influence selection. Caveat: perturbing around a parameter set that was itself chosen with OOS-period knowledge of *which* set was selected most often is a descriptive check, not a new out-of-sample test.
* UI: backtest panel → «اجرای واک‌فوروارد» shows WFE per fold and aggregate, OOS-count column, timing, digest + seed, the assumptions list and the robustness table + Monte Carlo line (`apps/web/src/backtest-panel.js`; unit `apps/web/test/backtest-wf-d19.test.js`, e2e `apps/web/e2e/backtest-wf-d19.spec.mjs`).

## 6. Monte Carlo (`monte_carlo` option of `POST /v1/backtest`)
Resamples per-trade net returns (compounded) with a seeded `random.Random`: `bootstrap` (with replacement) or `shuffle` (permutation: final return fixed, drawdown distribution varies). Reports 5/25/50/75/95 percentiles of total return and MaxDD and P(loss). **Refuses below 10 trades** (`INPUT_UNAVAILABLE`, quant_code `INSUFFICIENT_DATA`) rather than manufacturing confidence. Assumes i.i.d./exchangeable trades (stated in the output).

## 7. AI seam
`services/quant/backtest_hook.py` implements Agent 5's `BacktestHook` (`get_backtest_hook()` is the factory `services/ai_brain/backtest_hooks.py` auto-detects). Seeded synthetic `IR_TSE:FOLD` 1D 2023-01-01…2026-06-30, TSE fees, IS/OOS split from `oos_fraction` (default 0.3); returns `completed` with deterministic `envelope_id`, `dataset_hash`, `is_*`/`oos_*` metrics; refuses `data_mode != "synthetic"`. No ai_brain file edited.

## 8. Known limitations / not done
Single symbol, long-only; no shorts, trailing stops, intrabar TP/SL, portfolio, benchmark other than buy-and-hold, regime slicing, multi-parameter (joint) sensitivity surface (only one-at-a-time perturbation), multiple-testing correction beyond the note (no deflated Sharpe / White reality check), or corporate-action adjustment. Results cached in process memory only (`GET /v1/backtest/{run_id}` is lost on restart; re-running is deterministic). Large requests are bounded by request-model limits (100k bars, grid ≤ 200).
