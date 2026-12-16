"""Deterministic single-symbol bar backtest engine (D12).

Shared execution model — conventions follow upstream
shekar-saham ``backtest_product.run_backtest`` + ``execution_model`` (ported
semantics, re-implemented because upstream cannot express side-specific fees
or price-limit-locked bars and must not be edited). Where the two overlap
(symmetric costs, no price limits, long-only) the results are parity-tested
against the upstream engine itself (tests/quant/test_upstream_parity.py).

Per bar i, in this order (upstream order):
  1. fills scheduled for bar i are applied;
  2. close-only stop-loss / take-profit evaluation for an open position
     (only when i > entry bar), routed through the fill pipeline;
  3. strategy decide(i): exit first, then entry;
  4. mark-to-market at close[i]; equity point appended.
A signal is known at the CLOSE of bar i. Fill policy:
  * ``next_bar_open`` (default): executes at open[i + 1 + latency] — strictly
    after the signal bar (structural no-look-ahead);
  * ``bar_close``: executes at close[i + latency] — a declared approximation.
Sizing uses the signal-bar close: qty = floor_lot(equity * position_pct/100 /
close[i]), capped by affordability (cash / (price * (1+spread/2)(1+slip)(1+buy_fee)))
and by ``volume_cap_pct`` of the execution bar's volume.
Price limits (دامنه نوسان, ``price_limits="enforce"``): a buy cannot fill when
the execution price is at/above the bar's ``upperLimit`` (buy queue, صف خرید);
a sell cannot fill at/below ``lowerLimit`` (sell queue, صف فروش). A refused
entry is dropped; a refused exit stays queued and retries on the next bar.
End of data: an open position is closed at the last close with costs.
No clock, no RNG, no I/O: identical inputs give an identical result digest.
Settlement: proceeds are reusable immediately (T+0). TSE settles T+2
(PROVISIONAL) — not modelled; recorded as a limitation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from services.chart_api.backtest_envelope import bars_digest, hash_of
from services.quant.costs import CostModel
from services.quant.metrics import compute_metrics

ENGINE_VERSION = "radar-quant/bt@1.0.0"
TRUST = "SYNTHETIC_OR_PAPER"
EPS = 1e-9


class BacktestConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    initial_capital: float = Field(100_000_000.0, gt=0, le=1e15)
    fill_policy: Literal["next_bar_open", "bar_close"] = "next_bar_open"
    latency_bars: int = Field(0, ge=0, le=100)
    position_pct: float = Field(100.0, gt=0, le=100)
    lot_size: float = Field(1.0, gt=0)
    min_lot: float = Field(1.0, ge=0)
    volume_cap_pct: float = Field(1.0, gt=0, le=1.0)
    stop_loss_pct: float | None = Field(None, gt=0, le=100)
    take_profit_pct: float | None = Field(None, gt=0, le=1000)
    price_limits: Literal["enforce", "ignore"] = "enforce"
    allow_same_bar_reentry: bool = False
    annualization: int = Field(252, ge=1, le=100_000, description="bars per year for Sharpe/Sortino")
    trade_from: int = Field(0, ge=0, description="signals before this bar index are ignored (warm-up / walk-forward test start)")
    costs: CostModel = Field(default_factory=CostModel)


@dataclass
class _Pos:
    qty: float
    entry_price: float
    entry_index: int
    entry_ts: int
    entry_signal_index: int
    entry_commission: float
    entry_spread: float
    entry_slip: float
    stop: float | None
    target: float | None
    pending_exit: bool = False


@dataclass
class _Sched:
    exec_index: int
    kind: Literal["ENTRY", "EXIT"]
    signal_index: int
    qty: float = 0.0
    reason: str = "SIGNAL"


@dataclass
class _State:
    cash: float
    pos: _Pos | None = None
    sched: list[_Sched] = field(default_factory=list)
    trades: list[dict] = field(default_factory=list)
    equity: list[float] = field(default_factory=list)
    exposure_bars: int = 0
    closed_at_index: int | None = None
    events: dict[str, int] = field(default_factory=dict)
    fees: float = 0.0
    turnover: float = 0.0

    def count(self, key: str) -> None:
        self.events[key] = self.events.get(key, 0) + 1


class BacktestRefusal(ValueError):
    def __init__(self, code: str, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.detail = detail


def validate_bars(bars: list[dict]) -> None:
    if not bars:
        raise BacktestRefusal("INVALID_INPUT", "no bars")
    prev = None
    for i, b in enumerate(bars):
        for f in ("open", "high", "low", "close"):
            v = b.get(f)
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v) or v <= 0:
                raise BacktestRefusal("INVALID_INPUT", f"bar {i}: {f} must be a positive finite number", {"index": i})
        if b["high"] < b["low"]:
            raise BacktestRefusal("INVALID_INPUT", f"bar {i}: high < low", {"index": i})
        t = b.get("time")
        if not isinstance(t, int) or (prev is not None and t <= prev):
            raise BacktestRefusal("INVALID_INPUT", f"bar {i}: time must be strictly increasing integers (ms)", {"index": i})
        prev = t


def _floor_lot(q: float, cfg: BacktestConfig) -> float:
    lots = math.floor(q / cfg.lot_size + 1e-12)
    return lots * cfg.lot_size


def _locked(bar: dict, price: float, side: str, cfg: BacktestConfig) -> bool:
    if cfg.price_limits != "enforce":
        return False
    up, lo = bar.get("upperLimit"), bar.get("lowerLimit")
    if side == "buy" and isinstance(up, (int, float)) and price >= up - EPS:
        return True
    if side == "sell" and isinstance(lo, (int, float)) and price <= lo + EPS:
        return True
    return False


def run_backtest(bars: list[dict], strategy, cfg: BacktestConfig) -> dict[str, Any]:
    validate_bars(bars)
    n = len(bars)
    if cfg.trade_from >= n:
        raise BacktestRefusal("INVALID_INPUT", "trade_from is beyond the data")
    strategy.prepare(bars)
    risk = getattr(strategy, "risk", {}) or {}
    stop_pct = risk.get("stop_loss_pct", cfg.stop_loss_pct)
    tp_pct = risk.get("take_profit_pct", cfg.take_profit_pct)
    pos_pct = min(cfg.position_pct, risk.get("max_position_pct", cfg.position_pct))
    c = cfg.costs
    extra = 1 if cfg.fill_policy == "next_bar_open" else 0
    st = _State(cash=cfg.initial_capital)

    def raw_price(j: int) -> float:
        return float(bars[j]["open"] if cfg.fill_policy == "next_bar_open" else bars[j]["close"])

    def close_pos(j: int, price: float, reason: str, signal_index: int, at_end: bool = False) -> None:
        p = st.pos
        notional = price * p.qty
        fee = c.commission(notional, "sell")
        spr, slp = c.spread_slippage_cash(notional)
        st.cash += notional - fee
        st.fees += fee + spr + slp
        st.turnover += notional
        gross = (price - p.entry_price) * p.qty
        st.trades.append({
            "side": "LONG", "entry_signal_index": p.entry_signal_index, "entry_index": p.entry_index, "entry_time": p.entry_ts,
            "entry_price": p.entry_price, "exit_signal_index": signal_index, "exit_index": j, "exit_time": bars[j]["time"],
            "exit_price": price, "qty": p.qty, "gross_pnl": gross, "commission": p.entry_commission + fee,
            "spread_cost": p.entry_spread + spr, "slippage_cost": p.entry_slip + slp,
            "net_pnl": gross - p.entry_commission - fee, "return_pct": 100.0 * (gross - p.entry_commission - fee) / (p.entry_price * p.qty + p.entry_commission),
            "holding_bars": j - p.entry_index, "exit_reason": reason, "closed_at_end_of_data": at_end,
        })
        st.pos = None
        st.closed_at_index = j

    def schedule_exit(i: int, reason: str) -> None:
        j = i + cfg.latency_bars + extra
        if j >= n:
            st.count("exit_refused:execution_index_beyond_data")
            return
        st.pos.pending_exit = True
        s = _Sched(j, "EXIT", i, reason=reason)
        if j == i:
            apply(s, i)
        else:
            st.sched.append(s)

    def apply(s: _Sched, i: int) -> None:
        bar = bars[i]
        raw = raw_price(i)
        if s.kind == "EXIT":
            if st.pos is None:
                st.count("exit_fill_no_position")
                return
            if _locked(bar, raw, "sell", cfg):
                st.count("exit_deferred:price_limit_sell_queue")
                if i + 1 < n:
                    st.sched.append(_Sched(i + 1, "EXIT", s.signal_index, reason=s.reason))
                else:
                    st.count("exit_unfilled_at_end:price_limit")
                return
            close_pos(i, c.fill_price(raw, "sell"), s.reason, s.signal_index)
            return
        # ENTRY
        if _locked(bar, raw, "buy", cfg):
            st.count("entry_refused:price_limit_buy_queue")
            return
        price = c.fill_price(raw, "buy")
        qty = s.qty
        vol = bar.get("volume")
        if isinstance(vol, (int, float)) and qty > vol * cfg.volume_cap_pct:
            qty = vol * cfg.volume_cap_pct
            st.count("entry_volume_capped")
        qty = _floor_lot(qty, cfg)
        # affordability at the actual fill price, commission included
        afford = _floor_lot(st.cash / (price * (1 + c.buy_commission_pct / 100.0)), cfg)
        if qty > afford + EPS:
            qty = afford
            st.count("entry_cash_capped")
        if qty < max(cfg.min_lot, EPS):
            st.count("entry_refused:below_min_lot")
            return
        notional = price * qty
        fee = c.commission(notional, "buy")
        spr, slp = c.spread_slippage_cash(notional)
        st.cash -= notional + fee
        st.fees += fee + spr + slp
        st.turnover += notional
        st.pos = _Pos(
            qty=qty, entry_price=price, entry_index=i, entry_ts=bar["time"], entry_signal_index=s.signal_index,
            entry_commission=fee, entry_spread=spr, entry_slip=slp,
            stop=price * (1 - stop_pct / 100.0) if stop_pct else None,
            target=price * (1 + tp_pct / 100.0) if tp_pct else None,
        )
        st.count("entries_filled")

    for i in range(n):
        bar = bars[i]
        due = [s for s in st.sched if s.exec_index == i]
        st.sched = [s for s in st.sched if s.exec_index != i]
        for s in due:
            apply(s, i)
        close_i = float(bar["close"])
        p = st.pos
        if p is not None and not p.pending_exit and i > p.entry_index:
            if p.stop is not None and close_i <= p.stop:
                schedule_exit(i, "STOP_LOSS")
            elif p.target is not None and close_i >= p.target:
                schedule_exit(i, "TAKE_PROFIT")
        if i >= cfg.trade_from:
            d = strategy.decide(i)
            if d.exit:
                if st.pos is not None:
                    if st.pos.pending_exit:
                        st.count("exit_already_pending")
                    else:
                        schedule_exit(i, "SIGNAL")
                else:
                    st.count("exit_without_position")
            if d.entry:
                if st.pos is not None:
                    st.count("entry_while_positioned")
                elif st.closed_at_index == i and not cfg.allow_same_bar_reentry:
                    st.count("same_bar_reentry_refused")
                elif any(s.kind == "ENTRY" for s in st.sched):
                    st.count("entry_pending_fill")
                else:
                    j = i + cfg.latency_bars + extra
                    if j >= n:
                        st.count("entry_refused:execution_index_beyond_data")
                    else:
                        equity = st.cash  # flat: equity == cash
                        est = close_i * (1 + c.spread_pct / 200.0) * (1 + c.slippage_pct / 100.0)
                        qty = min(equity * pos_pct / 100.0 / close_i, st.cash / est)
                        s = _Sched(j, "ENTRY", i, qty=qty)
                        if j == i:
                            apply(s, i)
                        else:
                            st.sched.append(s)
        if st.pos is not None:
            st.exposure_bars += 1
        st.equity.append(st.cash + (st.pos.qty * close_i if st.pos else 0.0))

    if st.pos is not None:
        last = n - 1
        close_pos(last, c.fill_price(float(bars[last]["close"]), "sell"), "END_OF_DATA", last, at_end=True)
        st.count("end_of_data_closes")
        st.equity[-1] = st.cash

    eq = st.equity[cfg.trade_from:]
    times = [b["time"] for b in bars[cfg.trade_from:]]
    metrics = compute_metrics(eq, times, st.trades, cfg.initial_capital, cfg.annualization, exposure_bars=st.exposure_bars)
    first, last_close = float(bars[cfg.trade_from]["close"]), float(bars[-1]["close"])
    metrics["benchmark_buy_and_hold_return"] = last_close / first - 1.0
    limitations = [
        "Bar-based simulation; no tick/queue-position modelling. Intrabar path unknown: stops/targets evaluate on closes only.",
        "Long-only. Single symbol. No borrowing, no leverage, no dividends/corporate actions applied (UNADJUSTED unless the caller adjusted the bars).",
        "Settlement: proceeds treated as immediately reusable (T+0). TSE equities settle T+2 (PROVISIONAL) — capital reuse may be overstated for back-to-back trades.",
        "Price-limit locks use the bar's upperLimit/lowerLimit when present; bars without limit fields are never locked.",
        "Results are SYNTHETIC_OR_PAPER: never evidence of live or verified performance.",
    ]
    if c.preset in ("tse", "ifb"):
        limitations.append("TSE/IFB fee preset is PROVISIONAL (statutory caps quoted by brokers; per-trade caps not modelled).")
    config_echo = cfg.model_dump(mode="json")
    core = {"metrics": metrics, "trades": st.trades, "equity": st.equity}
    return {
        "engine_version": ENGINE_VERSION,
        "trust": TRUST,
        "config": config_echo,
        "costs": c.describe(),
        "strategy": strategy.describe() if hasattr(strategy, "describe") else {"id": getattr(strategy, "strategy_id", "?")},
        "dataset_hash": bars_digest(bars),
        "bars": n,
        "metrics": metrics,
        "trades": st.trades,
        "equity": [{"time": bars[i]["time"], "equity": st.equity[i]} for i in range(n)],
        "events": dict(sorted(st.events.items())),
        "limitations": limitations,
        "result_digest": hash_of({"engine": ENGINE_VERSION, "config": config_echo, "data": bars_digest(bars), **core}),
    }
