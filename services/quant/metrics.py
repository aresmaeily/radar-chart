"""Performance and risk metrics (D12/D14). Definitions are fixed and documented
in docs/quant/BACKTEST_METHODOLOGY.md; every undefined case returns ``None``
(never a fabricated 0 or infinity)."""

from __future__ import annotations

import math
from statistics import mean, pstdev, stdev

YEAR_MS = 365.25 * 24 * 3600 * 1000


def drawdown_stats(equity: list[float]) -> dict:
    peak = -math.inf
    max_dd = 0.0
    dur = cur = 0
    max_dur = 0
    trough_i = peak_i = 0
    best_peak_i = 0
    recovery_bars = None
    for i, e in enumerate(equity):
        if e > peak:
            peak, peak_i, cur = e, i, 0
        else:
            cur += 1
            max_dur = max(max_dur, cur)
        dd = 0.0 if peak <= 0 else (peak - e) / peak
        if dd > max_dd:
            max_dd, trough_i, best_peak_i = dd, i, peak_i
    if max_dd > 0:
        peak_val = equity[best_peak_i]
        recovery_bars = next((j - trough_i for j in range(trough_i, len(equity)) if equity[j] >= peak_val), None)
    del dur
    return {"max_drawdown": max_dd, "max_drawdown_peak_index": best_peak_i, "max_drawdown_trough_index": trough_i,
            "max_drawdown_recovery_bars": recovery_bars, "longest_underwater_bars": max_dur}


def compute_metrics(equity: list[float], times: list[int], trades: list[dict], initial: float, annualization: int, exposure_bars: int = 0) -> dict:
    n = len(equity)
    final = equity[-1] if equity else initial
    start = equity[0] if equity else initial
    rets = [equity[i] / equity[i - 1] - 1.0 for i in range(1, n) if equity[i - 1] > 0]
    years = (times[-1] - times[0]) / YEAR_MS if len(times) > 1 else 0.0
    total_return = final / initial - 1.0
    cagr = (final / initial) ** (1.0 / years) - 1.0 if years > 0 and final > 0 else None
    sharpe = sortino = vol = None
    if len(rets) >= 2:
        sd = stdev(rets)
        vol = sd * math.sqrt(annualization)
        if sd > 0:
            sharpe = mean(rets) / sd * math.sqrt(annualization)
        downside = math.sqrt(sum(min(r, 0.0) ** 2 for r in rets) / len(rets))
        if downside > 0:
            sortino = mean(rets) / downside * math.sqrt(annualization)
    wins = [t["net_pnl"] for t in trades if t["net_pnl"] > 0]
    losses = [t["net_pnl"] for t in trades if t["net_pnl"] <= 0]
    gross_win, gross_loss = sum(wins), -sum(losses)
    dd = drawdown_stats(equity) if equity else {"max_drawdown": 0.0}
    tail = None
    if len(rets) >= 20:
        srt = sorted(rets)
        k = max(1, int(0.05 * len(srt)))
        tail = {"var_95_bar": -srt[k - 1], "cvar_95_bar": -mean(srt[:k]), "worst_bar": srt[0], "best_bar": srt[-1]}
    return {
        "initial_capital": initial,
        "start_equity": start,
        "final_equity": final,
        "total_return": total_return,
        "cagr": cagr,
        "years": years,
        "annualized_volatility": vol,
        "sharpe": sharpe,
        "sortino": sortino,
        "calmar": (cagr / dd["max_drawdown"]) if cagr is not None and dd["max_drawdown"] > 0 else None,
        **dd,
        "trades": len(trades),
        "win_rate": len(wins) / len(trades) if trades else None,
        "profit_factor": gross_win / gross_loss if gross_loss > 0 else None,
        "profit_factor_note": "undefined (no losing trades)" if trades and gross_loss == 0 else None,
        "avg_trade_net": mean([t["net_pnl"] for t in trades]) if trades else None,
        "avg_win": mean(wins) if wins else None,
        "avg_loss": mean(losses) if losses else None,
        "avg_holding_bars": mean([t["holding_bars"] for t in trades]) if trades else None,
        "exposure": exposure_bars / n if n else 0.0,
        "fees_and_costs": sum(t["commission"] + t["spread_cost"] + t["slippage_cost"] for t in trades),
        "bar_return_stdev_population": pstdev(rets) if len(rets) >= 1 else None,
        "tail": tail,
        "annualization_assumption": f"sqrt({annualization}) bar-return scaling; rf=0; CAGR from timestamps (365.25-day years)",
    }
