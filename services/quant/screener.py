"""Screener (D9): upstream safe Filter DSL over the instrument master + chart-core indicators.

Reuse: expressions are parsed and evaluated by upstream
``app.engines.filter_dsl`` (shekar-saham; AST whitelist, no eval/exec),
imported read-only. This module only builds the rows the DSL reads.

Honesty rules added on top of upstream:
* upstream silently falls back when an indicator key is missing
  (``sma(20)`` -> last price, ``rsi(14)`` -> 50, missing field -> 0). Here every
  referenced key is computed; a row whose referenced value is null (warm-up,
  missing volume) is reported as ``not_evaluable`` with the reason, never
  matched or rejected on a fabricated value;
* fields that need data we do not have (حقیقی/حقوقی flows, order book,
  fundamentals, tablocastic scores) are refused with ``INPUT_UNAVAILABLE``
  (Owner-gated: needs an admitted provider);
* this is a CURRENT-UNIVERSE screen on SYNTHETIC_OR_PAPER bars as of a date —
  not a point-in-time historical screen.
"""

from __future__ import annotations

import ast
import hashlib
from statistics import mean
from typing import Any, Literal

from app.engines import filter_dsl as fdsl

from services.quant.strategies import StrategyError

SUPPORTED_FIELDS = {
    "pl": "آخرین قیمت", "close": "آخرین قیمت", "price": "قیمت", "pc": "قیمت پایانی", "py": "قیمت دیروز",
    "plp": "درصد تغییر آخرین", "pcp": "درصد تغییر پایانی", "tvol": "حجم", "volume": "حجم", "avg_volume": "میانگین حجم ۳۰",
    "tmax": "سقف مجاز", "tmin": "کف مجاز", "dist_to_ceiling_pct": "فاصله تا سقف٪", "dist_to_floor_pct": "فاصله تا کف٪",
    "in_buy_queue": "صف خرید", "in_sell_queue": "صف فروش", "near_buy_queue": "نزدیک صف خرید", "near_sell_queue": "نزدیک صف فروش",
    "rsi": "RSI(14)", "symbol": "نماد", "name": "نام", "industry": "تابلو/بازار",
}
FUNCTIONS = {"sma", "rsi", "high", "low", "avg_volume", "contains"}
MAX_UNIVERSE = 200


class ScreenerRefusal(StrategyError):
    pass


def compile_expression(expr: str):
    try:
        fx = fdsl.parse_filter(expr)
    except fdsl.FilterError as exc:
        raise ScreenerRefusal("INVALID_INPUT", f"عبارت نامعتبر: {exc}") from exc
    funcs = {id(n.func) for n in ast.walk(fx.tree) if isinstance(n, ast.Call)}
    names = sorted({n.id for n in ast.walk(fx.tree) if isinstance(n, ast.Name) and id(n) not in funcs})
    fx = fx.__class__(raw=fx.raw, normalized=fx.normalized, tree=fx.tree, fields=tuple(names), functions=fx.functions, node_count=fx.node_count)
    unsupported = sorted(set(fx.fields) - set(SUPPORTED_FIELDS))
    if unsupported:
        raise ScreenerRefusal("INPUT_UNAVAILABLE", f"فیلدهای بدون داده: {', '.join(unsupported)}", {"unsupported": unsupported, "supported": sorted(SUPPORTED_FIELDS), "note": "flow/order-book/fundamental fields need an admitted provider (Owner-gated)"})
    calls = sorted({(n.func.id, int(n.args[0].value)) for n in ast.walk(fx.tree) if isinstance(n, ast.Call) and n.func.id != "contains"})
    return fx, calls


def _indicator_keys(bars: list[dict], calls: list[tuple[str, int]], provider) -> dict[str, Any]:
    jobs, names = [], []
    for name, p in calls:
        if name == "sma":
            jobs.append({"id": "SMA", "params": {"period": p}}); names.append((f"sma_{p}", "SMA"))
        elif name == "rsi":
            jobs.append({"id": "RSI", "params": {"period": p}}); names.append((f"rsi_{p}", "RSI"))
        elif name in ("high", "low"):
            jobs.append({"id": "DONCHIAN", "params": {"period": p}}); names.append((f"{name}_{p}", "upper" if name == "high" else "lower"))
    out: dict[str, Any] = {}
    if jobs:
        for (key, field), res in zip(names, provider(bars, jobs)):
            out[key] = res[field][-1]
    for name, p in calls:
        if name == "avg_volume":
            vols = [b.get("volume") for b in bars[-p:]]
            out[f"avg_volume_{p}"] = mean(vols) if len(vols) == p and all(isinstance(v, (int, float)) for v in vols) else None
    return out


def build_row(inst: dict, bars: list[dict], calls, provider) -> dict[str, Any]:
    last = bars[-1]
    prev = bars[-2] if len(bars) > 1 else None
    up, lo = last.get("upperLimit"), last.get("lowerLimit")
    pl = last["close"]
    py = prev["close"] if prev else None
    row = {
        "instrument_id": inst["id"], "symbol": inst.get("symbol"), "name": inst.get("nameFa"), "industry": f"{inst.get('market')}/{inst.get('board')}",
        "market": inst.get("market"), "time": last["time"],
        "pl": pl, "pc": pl, "py": py,
        "plp": (pl / py - 1) * 100 if py else None, "pcp": (pl / py - 1) * 100 if py else None,
        "tvol": last.get("volume"), "avg_vol_30d": mean([b["volume"] for b in bars[-30:]]) if len(bars) >= 30 else None,
        "tmax": up, "tmin": lo,
        "dist_to_ceiling_pct": (up / pl - 1) * 100 if isinstance(up, (int, float)) else None,
        "dist_to_floor_pct": (pl / lo - 1) * 100 if isinstance(lo, (int, float)) else None,
        "in_buy_queue": int(isinstance(up, (int, float)) and last["high"] == last["low"] == up),
        "in_sell_queue": int(isinstance(lo, (int, float)) and last["high"] == last["low"] == lo),
        "near_buy_queue": int(isinstance(up, (int, float)) and pl >= up * 0.99),
        "near_sell_queue": int(isinstance(lo, (int, float)) and pl <= lo * 1.01),
    }
    if not isinstance(up, (int, float)):
        for k in ("in_buy_queue", "in_sell_queue", "near_buy_queue", "near_sell_queue"):
            row[k] = None
    row.update(_indicator_keys(bars, calls, provider))
    row["rsi"] = row.get("rsi_14")
    return row


def _referenced_keys(fx, calls) -> list[str]:
    keys = [{"close": "pl", "price": "pl", "volume": "tvol", "avg_volume": "avg_vol_30d"}.get(f, f) for f in fx.fields]
    keys += [f"{n}_{p}" for n, p in calls]
    if "rsi" in fx.fields:
        keys.append("rsi_14")
    return sorted(set(keys))


def screen(universe: list[dict], bars_for, expr: str, provider, *, sort_by: str | None = None, descending: bool = True, limit: int = 50) -> dict[str, Any]:
    fx, calls = compile_expression(expr)
    if any(n == "rsi" for n in fx.fields) and ("rsi", 14) not in calls:
        calls.append(("rsi", 14))
    if len(universe) > MAX_UNIVERSE:
        raise ScreenerRefusal("RANGE_TOO_LARGE", f"universe exceeds {MAX_UNIVERSE} instruments")
    refs = _referenced_keys(fx, calls)
    matched, rejected, not_eval = [], 0, []
    for inst in universe:
        bars = bars_for(inst)
        if len(bars) < 2:
            not_eval.append({"instrument_id": inst["id"], "symbol": inst.get("symbol"), "reason": "داده کافی نیست"})
            continue
        row = build_row(inst, bars, calls, provider)
        missing = [k for k in refs if row.get(k) is None]
        if missing:
            not_eval.append({"instrument_id": inst["id"], "symbol": inst.get("symbol"), "reason": "مقدار تهی (گرم‌شدن اندیکاتور یا داده ناموجود)", "missing": missing})
            continue
        try:
            ok = fdsl.eval_filter(expr, row)
        except fdsl.FilterError as exc:
            raise ScreenerRefusal("INVALID_INPUT", f"خطای ارزیابی: {exc}") from exc
        if ok:
            matched.append({"instrument_id": row["instrument_id"], "symbol": row["symbol"], "name": row["name"], "market": row["market"],
                            "time": row["time"], "evidence": {k: row.get(k) for k in refs}, "close": row["pl"], "change_pct": row["plp"]})
        else:
            rejected += 1
    if sort_by:
        key = {"close": "close", "change_pct": "change_pct", "symbol": "symbol"}.get(sort_by)
        if key is None and sort_by in refs:
            matched.sort(key=lambda r: (r["evidence"][sort_by] is None, r["evidence"][sort_by]), reverse=descending)
        elif key is not None:
            matched.sort(key=lambda r: r[key] if r[key] is not None else float("-inf"), reverse=descending)
        else:
            raise ScreenerRefusal("INVALID_INPUT", f"sort_by must be close|change_pct|symbol or a referenced key {refs}")
    return {
        "expression": fx.raw, "normalized": fx.normalized, "referenced": refs, "universe": len(universe),
        "matched": len(matched), "rejected": rejected, "not_evaluable": not_eval, "rows": matched[:limit],
        "trust": "SYNTHETIC_OR_PAPER",
        "semantics": "غربال روی جهان فعلی نمادها با داده مصنوعی تا تاریخ مشخص — غربال تاریخی point-in-time نیست",
        "dsl": "upstream app.engines.filter_dsl (read-only import)",
    }


def instrument_seed(base: int, instrument_id: str) -> int:
    return (base + int(hashlib.sha256(instrument_id.encode()).hexdigest()[:8], 16)) % (2**31 - 1)


def presets() -> list[dict]:
    return [
        {"id": "rsi_oversold", "nameFa": "RSI زیر ۳۰", "expr": "rsi(14) < 30"},
        {"id": "above_sma50", "nameFa": "قیمت بالای میانگین ۵۰", "expr": "close > sma(50) and plp > 0"},
        {"id": "breakout_20", "nameFa": "شکست سقف ۲۰ روزه", "expr": "close >= high(20) and volume > avg_volume(20)"},
        {"id": "near_ceiling", "nameFa": "نزدیک سقف مجاز", "expr": "dist_to_ceiling_pct <= 1"},
    ]


Sort = Literal["close", "change_pct", "symbol"]
