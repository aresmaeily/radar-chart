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
import math
import re
from decimal import ROUND_HALF_EVEN, Decimal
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
        msg = str(exc)
        if msg.startswith("فیلد ناشناخته"):
            name = msg.split(":", 1)[-1].strip()
            raise ScreenerRefusal("INVALID_INPUT", f"عبارت نامعتبر: فیلد یا ستون ناشناخته «{name}» (نه فیلد DSL است و نه ستون سفارشی تعریف‌شده)",
                                  {"rule": "UNKNOWN_FIELD_OR_COLUMN", "name": name}) from exc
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


def _sort_rows(rows: list[dict], by: str, descending: bool, value_of) -> list[dict]:
    """Deterministic: nulls last in either direction; equal values keep symbol order (stable sort)."""
    base = sorted(rows, key=lambda r: (str(r.get("symbol") or ""), str(r.get("instrument_id") or "")))
    have = [r for r in base if value_of(r) is not None]
    none = [r for r in base if value_of(r) is None]
    have.sort(key=lambda r: (lambda v: int(v) if isinstance(v, bool) else v)(value_of(r)), reverse=descending)
    return have + none


def screen(universe: list[dict], bars_for, expr: str, provider, *, sort_by: str | None = None, descending: bool = True, limit: int = 50,
           columns: list[dict] | None = None) -> dict[str, Any]:
    cols = compile_columns(columns)
    col_refs: list[str] = []
    fnorm = None
    if cols:
        fnorm, col_refs = filter_column_refs(expr, cols)
    fx, calls = compile_expression(placeholder_expr(fnorm, col_refs) if col_refs else expr)
    if any(n == "rsi" for n in fx.fields) and ("rsi", 14) not in calls:
        calls.append(("rsi", 14))
    col_calls = {k for c in cols for k in c.calls}
    if len(universe) > MAX_UNIVERSE:
        raise ScreenerRefusal("RANGE_TOO_LARGE", f"universe exceeds {MAX_UNIVERSE} instruments")
    refs = _referenced_keys(fx, calls)
    col_by_name = {c.name: c for c in cols}
    by, desc = sort_by, descending
    if by is None:
        default = next((c for c in cols if c.sort), None)
        if default is not None:
            by, desc = default.name, default.sort == "desc"
    if by is not None and by not in col_by_name and by not in ("close", "change_pct", "symbol") and by not in refs:
        raise ScreenerRefusal("INVALID_INPUT", f"مرتب‌سازی نامعتبر «{by[:32]}»: باید close، change_pct، symbol، کلید ارجاع‌شده {refs} یا نام یک ستون سفارشی باشد",
                              {"rule": "SORT_UNKNOWN", "sort_by": by})
    matched, rejected, not_eval = [], 0, []
    for inst in universe:
        bars = bars_for(inst)
        if len(bars) < 2:
            not_eval.append({"instrument_id": inst["id"], "symbol": inst.get("symbol"), "reason": "داده کافی نیست"})
            continue
        row = build_row(inst, bars, calls, provider)
        cells = evaluate_columns(cols, row, _column_inputs(bars, col_calls, provider)) if cols else None
        missing = [k for k in refs if row.get(k) is None]
        if missing:
            entry = {"instrument_id": inst["id"], "symbol": inst.get("symbol"), "reason": "مقدار تهی (گرم‌شدن اندیکاتور یا داده ناموجود)", "missing": missing}
            if cells is not None:
                entry["columns"] = cells
            not_eval.append(entry)
            continue
        null_cols = [r for r in col_refs if cells[r]["value"] is None]
        if null_cols:
            not_eval.append({"instrument_id": inst["id"], "symbol": inst.get("symbol"),
                             "reason": "؛ ".join(f"ستون «{r}» مقدار ندارد: {cells[r]['reason']}" for r in null_cols),
                             "missing": null_cols, "columns": cells})
            continue
        try:
            ok = _eval_filter_with_columns(fnorm, cells, col_refs, row) if col_refs else fdsl.eval_filter(expr, row)
        except fdsl.FilterError as exc:
            raise ScreenerRefusal("INVALID_INPUT", f"خطای ارزیابی: {exc}") from exc
        if ok:
            out = {"instrument_id": row["instrument_id"], "symbol": row["symbol"], "name": row["name"], "market": row["market"],
                   "time": row["time"], "evidence": {k: row.get(k) for k in refs}, "close": row["pl"], "change_pct": row["plp"]}
            if cells is not None:
                out["columns"] = cells
            matched.append(out)
        else:
            rejected += 1
    if by is not None:
        if by in col_by_name:
            getter = lambda r, b=by: r["columns"][b]["value"]  # noqa: E731
        elif by in ("close", "change_pct", "symbol"):
            getter = lambda r, b=by: r[b]  # noqa: E731
        else:
            getter = lambda r, b=by: r["evidence"].get(b)  # noqa: E731
        matched = _sort_rows(matched, by, desc, getter)
    res = {
        "expression": expr, "normalized": fnorm if col_refs else fx.normalized, "referenced": refs, "universe": len(universe),
        "matched": len(matched), "rejected": rejected, "not_evaluable": not_eval, "rows": matched[:limit],
        "trust": "SYNTHETIC_OR_PAPER",
        "semantics": "غربال روی جهان فعلی نمادها با داده مصنوعی تا تاریخ مشخص — غربال تاریخی point-in-time نیست",
        "dsl": "upstream app.engines.filter_dsl (read-only import)",
        "sort": {"by": by, "descending": desc if by is not None else None, "ties": "symbol" if by is not None else None, "nulls": "last" if by is not None else None},
    }
    if cols:
        res["columns"] = [c.as_dict() for c in cols]
        res["column_refs"] = col_refs
    return res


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


# ============================================================================ D16 custom columns
#
# A custom column is a NUMERIC/BOOL/TEXT expression over the same fields plus a
# closed indicator catalog, evaluated per row by a whitelist AST walker (never
# eval/exec). Unlike the upstream filter DSL it never falls back to a made-up
# value: an indicator without enough bars, a missing volume, or a division by zero
# yields ``value: null`` with a Persian ``reason``.
#
# The same limits and catalog are mirrored in apps/web/src/screener-columns.js and
# published by GET /v1/screener/fields (``columns``) so client and server agree.

MAX_COLUMNS = 10
MAX_COLUMN_EXPR_LEN = 160
MAX_COLUMN_NODES = 60
MAX_LABEL_LEN = 40
MAX_DECIMALS = 6
COLUMN_TYPES = ("number", "percent", "bool", "text")
NAME_PATTERN = r"^[a-z][a-z0-9_]{1,23}$"

# fn -> (indicator id or None, output key, (min, max) period, bars needed(p), Persian label)
COLUMN_FUNCTIONS: dict[str, dict[str, Any]] = {
    "sma": {"min": 1, "max": 300, "need": "p", "fa": "میانگین متحرک ساده"},
    "ema": {"min": 1, "max": 300, "need": "p", "fa": "میانگین متحرک نمایی"},
    "rsi": {"min": 2, "max": 100, "need": "p+1", "fa": "شاخص قدرت نسبی"},
    "atr": {"min": 1, "max": 100, "need": "p", "fa": "میانگین دامنه واقعی"},
    "cci": {"min": 2, "max": 100, "need": "p", "fa": "شاخص کانال کالا"},
    "williams_r": {"min": 2, "max": 100, "need": "p", "fa": "ویلیامز %R"},
    "adx": {"min": 2, "max": 100, "need": "2p", "fa": "شاخص میانگین جهت‌دار"},
    "high": {"min": 1, "max": 300, "need": "p", "fa": "سقف p کندل"},
    "low": {"min": 1, "max": 300, "need": "p", "fa": "کف p کندل"},
    "avg_volume": {"min": 1, "max": 300, "need": "p", "fa": "میانگین حجم p کندل"},
    "change_pct": {"min": 1, "max": 300, "need": "p+1", "fa": "درصد تغییر p کندل"},
}
_ENGINE_IDS = {"sma": ("SMA", "SMA"), "ema": ("EMA", "EMA"), "rsi": ("RSI", "RSI"), "atr": ("ATR", "ATR"), "cci": ("CCI", "CCI"),
               "williams_r": ("WILLIAMS_R", "WILLIAMS_R"), "adx": ("ADX", "ADX"), "high": ("DONCHIAN", "upper"), "low": ("DONCHIAN", "lower")}
TEXT_FIELDS = {"symbol", "name", "industry"}
BOOL_FIELDS = {"in_buy_queue", "in_sell_queue", "near_buy_queue", "near_sell_queue"}
_RESERVED = {"and", "or", "not", "in", "is", "true", "false", "none", "contains"}


def _need(fn: str, p: int) -> int:
    return {"p": p, "p+1": p + 1, "2p": 2 * p}[COLUMN_FUNCTIONS[fn]["need"]]


def column_catalog() -> dict[str, Any]:
    """Published limits + catalog (GET /v1/screener/fields → columns)."""
    return {
        "max_columns": MAX_COLUMNS, "max_expr_len": MAX_COLUMN_EXPR_LEN, "max_label_len": MAX_LABEL_LEN, "max_decimals": MAX_DECIMALS,
        "name_pattern": NAME_PATTERN, "types": list(COLUMN_TYPES),
        "functions": {k: {"min": v["min"], "max": v["max"], "need": v["need"], "fa": v["fa"]} for k, v in COLUMN_FUNCTIONS.items()},
        "fields": sorted(SUPPORTED_FIELDS), "text_fields": sorted(TEXT_FIELDS), "bool_fields": sorted(BOOL_FIELDS),
        "reserved": sorted(reserved_names()),
    }


def reserved_names() -> set[str]:
    """Names a custom column may not take: DSL keywords, every upstream field/function, the column catalog, row keys."""
    return _RESERVED | set(fdsl.ALLOWED_FIELDS) | set(fdsl.ALLOWED_FUNCTIONS) | set(COLUMN_FUNCTIONS) | set(SUPPORTED_FIELDS) | {"change_pct", "instrument_id", "time", "market"}


def _col_err(rule: str, message: str, column: str | None = None, code: str = "INVALID_INPUT") -> ScreenerRefusal:
    detail = {"rule": rule}
    if column is not None:
        detail["column"] = column
    return ScreenerRefusal(code, message, detail)


_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


def _lower_idents(expr: str) -> str:
    """Lower-case identifiers outside string literals so RSI(14) == rsi(14)."""
    out, i, quote = [], 0, None
    while i < len(expr):
        ch = expr[i]
        if quote:
            out.append(ch)
            if ch == quote:
                quote = None
            i += 1
        elif ch in "'\"":
            quote = ch
            out.append(ch)
            i += 1
        else:
            m = _IDENT.match(expr, i)
            if m and (i == 0 or not (expr[i - 1].isalnum() or expr[i - 1] == "_")):
                out.append(m.group(0).lower())
                i = m.end()
            else:
                out.append(ch)
                i += 1
    return "".join(out)


class CompiledColumn:
    __slots__ = ("name", "label", "type", "decimals", "sort", "raw", "normalized", "tree", "calls", "fields", "kind")

    def as_dict(self) -> dict[str, Any]:
        return {"name": self.name, "label": self.label, "type": self.type, "decimals": self.decimals, "sort": self.sort,
                "expr": self.raw, "normalized": self.normalized, "kind": self.kind,
                "calls": [f"{n}({p})" for n, p in self.calls], "fields": list(self.fields)}


def _kind(node: ast.AST, col: str) -> str:
    """Static type of a validated node: number | bool | text."""
    if isinstance(node, ast.Expression):
        return _kind(node.body, col)
    if isinstance(node, (ast.Compare, ast.BoolOp)):
        return "bool"
    if isinstance(node, ast.UnaryOp):
        k = _kind(node.operand, col)
        if isinstance(node.op, ast.Not):
            return "bool"
        if k == "text":
            raise _col_err("TYPE_MISMATCH", f"ستون «{col}»: علامت منفی روی متن مجاز نیست", col)
        return "number"
    if isinstance(node, ast.BinOp):
        if "text" in (_kind(node.left, col), _kind(node.right, col)):
            raise _col_err("TYPE_MISMATCH", f"ستون «{col}»: عملیات حسابی روی فیلد متنی مجاز نیست", col)
        return "number"
    if isinstance(node, ast.Call):
        return "bool" if node.func.id == "contains" else "number"
    if isinstance(node, ast.Name):
        return "text" if node.id in TEXT_FIELDS else "bool" if node.id in BOOL_FIELDS else "number"
    if isinstance(node, ast.Constant):
        return "text" if isinstance(node.value, str) else "bool" if isinstance(node.value, bool) else "number"
    raise _col_err("SYNTAX", f"ستون «{col}»: عبارت غیرمجاز", col)


def _compile_column_expr(col: str, expr: str) -> tuple[str, ast.Expression, list[tuple[str, int]], list[str]]:
    if len(expr) > MAX_COLUMN_EXPR_LEN:
        raise _col_err("EXPR_TOO_LONG", f"ستون «{col}»: طول عبارت {len(expr)} نویسه است؛ حداکثر {MAX_COLUMN_EXPR_LEN} نویسه مجاز است", col)
    try:
        normalized = _lower_idents(fdsl.normalize_expr(expr))
    except fdsl.FilterError as exc:
        raise _col_err("SYNTAX", f"ستون «{col}»: {exc}", col) from exc
    try:
        tree = ast.parse(normalized, mode="eval")
    except SyntaxError as exc:
        raise _col_err("SYNTAX", f"ستون «{col}»: خطای نحوی ({exc.msg})", col) from exc
    nodes = list(ast.walk(tree))
    if len(nodes) > MAX_COLUMN_NODES:
        raise _col_err("EXPR_TOO_COMPLEX", f"ستون «{col}»: عبارت بیش از حد پیچیده است", col)
    calls: set[tuple[str, int]] = set()
    fields: set[str] = set()
    func_nodes = {id(n.func) for n in nodes if isinstance(n, ast.Call)}
    for n in nodes:
        if isinstance(n, (ast.Expression, ast.Load, ast.And, ast.Or, ast.Not, ast.USub, ast.UAdd, ast.Eq, ast.NotEq, ast.Lt, ast.LtE, ast.Gt, ast.GtE,
                          ast.Add, ast.Sub, ast.Mult, ast.Div, ast.BoolOp, ast.UnaryOp, ast.Compare, ast.BinOp)):
            continue
        if isinstance(n, ast.Constant):
            if not isinstance(n.value, (int, float, str)) or n.value is None:
                raise _col_err("SYNTAX", f"ستون «{col}»: ثابت غیرمجاز", col)
            continue
        if isinstance(n, ast.Name):
            if id(n) in func_nodes:
                continue
            if n.id in COLUMN_FUNCTIONS or n.id == "contains":
                raise _col_err("ARITY", f"ستون «{col}»: تابع {n.id} باید با پرانتز و دوره فراخوانی شود، مثل {n.id}(14)", col)
            if n.id not in SUPPORTED_FIELDS:
                if n.id in fdsl.ALLOWED_FIELDS:
                    raise _col_err("INPUT_UNAVAILABLE", f"ستون «{col}»: فیلد «{n.id}» به داده ارائه‌دهنده مجاز نیاز دارد (Owner-gated)", col, "INPUT_UNAVAILABLE")
                raise _col_err("UNKNOWN_FIELD", f"ستون «{col}»: فیلد ناشناخته «{n.id[:40]}» (ستون‌ها نمی‌توانند به ستون دیگر ارجاع دهند)", col)
            fields.add(n.id)
            continue
        if isinstance(n, ast.Call):
            if not isinstance(n.func, ast.Name):
                raise _col_err("UNKNOWN_FUNCTION", f"ستون «{col}»: فراخوانی غیرمجاز", col)
            fn = n.func.id
            if n.keywords:
                raise _col_err("ARITY", f"ستون «{col}»: پارامتر نام‌دار مجاز نیست", col)
            if fn == "contains":
                if len(n.args) != 2 or not isinstance(n.args[0], ast.Name) or n.args[0].id not in TEXT_FIELDS or not isinstance(n.args[1], ast.Constant) or not isinstance(n.args[1].value, str):
                    raise _col_err("ARITY", f"ستون «{col}»: contains(فیلد متنی، 'متن') دقیقاً دو آرگومان می‌گیرد", col)
                continue
            if fn not in COLUMN_FUNCTIONS:
                raise _col_err("UNKNOWN_FUNCTION", f"ستون «{col}»: تابع ناشناخته «{fn[:40]}»؛ توابع مجاز: {', '.join(sorted(COLUMN_FUNCTIONS))}", col)
            if len(n.args) != 1:
                raise _col_err("ARITY", f"ستون «{col}»: تابع {fn} دقیقاً یک آرگومان (دوره) می‌گیرد؛ {len(n.args)} داده شد", col)
            a = n.args[0]
            if not isinstance(a, ast.Constant) or isinstance(a.value, bool) or not isinstance(a.value, int):
                raise _col_err("PARAM_TYPE", f"ستون «{col}»: دوره {fn} باید عدد صحیح ثابت باشد", col)
            spec = COLUMN_FUNCTIONS[fn]
            if not spec["min"] <= a.value <= spec["max"]:
                raise _col_err("PARAM_RANGE", f"ستون «{col}»: دوره {fn}({a.value}) خارج از محدوده مجاز {spec['min']} تا {spec['max']} است", col, "PARAM_OUT_OF_BOUNDS")
            calls.add((fn, a.value))
            continue
        raise _col_err("SYNTAX", f"ستون «{col}»: عبارت غیرمجاز ({type(n).__name__})", col)
    if "rsi" in fields:
        calls.add(("rsi", 14))  # bare field rsi == rsi(14), computed (never upstream's 50 fallback)
    if "avg_volume" in fields:
        calls.add(("avg_volume", 30))  # bare field avg_volume == avg_volume(30)
    return normalized, tree, sorted(calls), sorted(fields)


def compile_columns(columns: list[dict] | None) -> list[CompiledColumn]:
    """Validate the user's custom columns. Raises ScreenerRefusal with a Persian message and detail.rule."""
    columns = list(columns or [])
    if len(columns) > MAX_COLUMNS:
        raise _col_err("TOO_MANY_COLUMNS", f"حداکثر {MAX_COLUMNS} ستون سفارشی مجاز است؛ {len(columns)} ستون داده شد")
    reserved = reserved_names()
    out: list[CompiledColumn] = []
    seen: set[str] = set()
    sorted_cols = 0
    for i, c in enumerate(columns):
        if not isinstance(c, dict):
            raise _col_err("SHAPE", f"ستون {i + 1}: تعریف ستون باید شیء باشد")
        name = str(c.get("name") or "").strip()
        if not re.match(NAME_PATTERN, name):
            raise _col_err("NAME_INVALID", f"نام ستون «{name[:30]}» نامعتبر است: با حرف کوچک لاتین شروع شود، فقط a-z، 0-9 و _ و ۲ تا ۲۴ نویسه", name or None)
        if name in reserved:
            raise _col_err("NAME_COLLISION", f"نام ستون «{name}» با فیلد/تابع/کلمه رزرو DSL تداخل دارد", name)
        if name in seen:
            raise _col_err("NAME_COLLISION", f"نام ستون «{name}» تکراری است", name)
        seen.add(name)
        ctype = c.get("type") or "number"
        if ctype not in COLUMN_TYPES:
            raise _col_err("TYPE_INVALID", f"ستون «{name}»: نوع «{str(ctype)[:20]}» مجاز نیست؛ یکی از number، percent، bool، text", name)
        decimals = c.get("decimals", 2)
        if decimals is None:
            decimals = 2
        if isinstance(decimals, bool) or not isinstance(decimals, int) or not 0 <= decimals <= MAX_DECIMALS:
            raise _col_err("DECIMALS_RANGE", f"ستون «{name}»: تعداد اعشار باید عدد صحیح ۰ تا {MAX_DECIMALS} باشد", name)
        label = c.get("label")
        if label is not None and (not isinstance(label, str) or len(label) > MAX_LABEL_LEN):
            raise _col_err("LABEL_INVALID", f"ستون «{name}»: برچسب حداکثر {MAX_LABEL_LEN} نویسه متن است", name)
        sort = c.get("sort")
        if sort not in (None, "asc", "desc"):
            raise _col_err("SORT_INVALID", f"ستون «{name}»: مرتب‌سازی باید asc یا desc باشد", name)
        if sort:
            sorted_cols += 1
            if sorted_cols > 1:
                raise _col_err("SORT_INVALID", "فقط یک ستون می‌تواند مرتب‌سازی پیش‌فرض داشته باشد", name)
        expr = c.get("expr")
        if not isinstance(expr, str) or not expr.strip():
            raise _col_err("EXPR_EMPTY", f"ستون «{name}»: عبارت خالی است", name)
        normalized, tree, calls, fields = _compile_column_expr(name, expr.strip())
        kind = _kind(tree, name)
        want = {"number": "number", "percent": "number", "bool": "bool", "text": "text"}[ctype]
        if kind != want:
            fa = {"number": "عددی", "bool": "بولی (درست/نادرست)", "text": "متنی"}
            raise _col_err("TYPE_MISMATCH", f"ستون «{name}»: نوع «{ctype}» با عبارت {fa[kind]} سازگار نیست (عبارت باید {fa[want]} باشد)", name)
        cc = CompiledColumn()
        cc.name, cc.label, cc.type, cc.decimals, cc.sort = name, label, ctype, decimals, sort
        cc.raw, cc.normalized, cc.tree, cc.calls, cc.fields, cc.kind = expr.strip(), normalized, tree, calls, fields, kind
        out.append(cc)
    return out


def _column_inputs(bars: list[dict], calls: set[tuple[str, int]], provider) -> dict[tuple[str, int], tuple[Any, str | None]]:
    """(fn, p) -> (value | None, reason | None). Never a substitute value."""
    out: dict[tuple[str, int], tuple[Any, str | None]] = {}
    jobs, keys = [], []
    n = len(bars)
    for fn, p in sorted(calls):
        need = _need(fn, p)
        if n < need:
            out[(fn, p)] = (None, f"داده کافی نیست: {fn}({p}) به {need} کندل نیاز دارد؛ {n} کندل موجود است")
            continue
        if fn in _ENGINE_IDS:
            ind, field = _ENGINE_IDS[fn]
            jobs.append({"id": ind, "params": {"period": p}})
            keys.append(((fn, p), field))
        elif fn == "avg_volume":
            vols = [b.get("volume") for b in bars[-p:]]
            if all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vols):
                out[(fn, p)] = (mean(vols), None)
            else:
                out[(fn, p)] = (None, f"حجم در {p} کندل آخر کامل نیست")
        elif fn == "change_pct":
            base = bars[-1 - p]["close"]
            out[(fn, p)] = ((bars[-1]["close"] / base - 1) * 100, None) if base else (None, "تقسیم بر صفر (قیمت مبنا صفر است)")
    if jobs:
        for (key, field), res in zip(keys, provider(bars, jobs)):
            v = res.get(field, [None])[-1] if isinstance(res, dict) else None
            out[key] = (v, None) if isinstance(v, (int, float)) else (None, f"مقدار {key[0]}({key[1]}) تهی است (گرم‌شدن اندیکاتور)")
    return out


class _NullValue(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def _eval_col(node: ast.AST, row: dict, inputs: dict) -> Any:
    if isinstance(node, ast.Expression):
        return _eval_col(node.body, row, inputs)
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Name):
        if node.id in ("rsi", "avg_volume"):
            v, reason = inputs[("rsi", 14) if node.id == "rsi" else ("avg_volume", 30)]
            if v is None:
                raise _NullValue(reason)
            return v
        key = {"close": "pl", "price": "pl", "volume": "tvol"}.get(node.id, node.id)
        v = row.get(key)
        if v is None:
            raise _NullValue(f"فیلد «{node.id}» برای این نماد مقدار ندارد")
        return v
    if isinstance(node, ast.Call):
        fn = node.func.id
        if fn == "contains":
            return _eval_col(node.args[1], row, inputs) in str(_eval_col(node.args[0], row, inputs))
        v, reason = inputs[(fn, node.args[0].value)]
        if v is None:
            raise _NullValue(reason)
        return v
    if isinstance(node, ast.UnaryOp):
        v = _eval_col(node.operand, row, inputs)
        return (not v) if isinstance(node.op, ast.Not) else (-v if isinstance(node.op, ast.USub) else +v)
    if isinstance(node, ast.BinOp):
        a, b = _eval_col(node.left, row, inputs), _eval_col(node.right, row, inputs)
        if isinstance(node.op, ast.Add):
            return a + b
        if isinstance(node.op, ast.Sub):
            return a - b
        if isinstance(node.op, ast.Mult):
            return a * b
        if b == 0:
            raise _NullValue("تقسیم بر صفر")
        return a / b
    if isinstance(node, ast.BoolOp):
        vals = [bool(_eval_col(v, row, inputs)) for v in node.values]
        return all(vals) if isinstance(node.op, ast.And) else any(vals)
    if isinstance(node, ast.Compare):
        left = _eval_col(node.left, row, inputs)
        for op, comp in zip(node.ops, node.comparators):
            right = _eval_col(comp, row, inputs)
            ok = {ast.Eq: lambda x, y: x == y, ast.NotEq: lambda x, y: x != y, ast.Lt: lambda x, y: x < y, ast.LtE: lambda x, y: x <= y,
                  ast.Gt: lambda x, y: x > y, ast.GtE: lambda x, y: x >= y}[type(op)](left, right)
            if not ok:
                return False
            left = right
        return True
    raise _NullValue("عبارت غیرمجاز")


def _round(v: float, decimals: int) -> float:
    return float(Decimal(repr(float(v))).quantize(Decimal(1).scaleb(-decimals), rounding=ROUND_HALF_EVEN))


def format_cell(col: CompiledColumn, value: Any) -> str:
    if col.type == "bool":
        return "true" if value else "false"
    if col.type == "text":
        return str(value)
    text = f"{_round(value, col.decimals):.{col.decimals}f}"
    if text.startswith("-") and float(text) == 0:
        text = text[1:]  # never "-0.00"
    return text + ("%" if col.type == "percent" else "")


def evaluate_columns(cols: list[CompiledColumn], row: dict, inputs: dict) -> dict[str, dict[str, Any]]:
    cells: dict[str, dict[str, Any]] = {}
    for c in cols:
        try:
            v = _eval_col(c.tree, row, inputs)
        except _NullValue as nv:
            cells[c.name] = {"value": None, "display": None, "reason": nv.reason}
            continue
        if c.type in ("number", "percent"):
            if isinstance(v, bool):
                v = int(v)
            if not math.isfinite(v):
                cells[c.name] = {"value": None, "display": None, "reason": "مقدار نامتناهی"}
                continue
            cells[c.name] = {"value": _round(v, c.decimals), "display": format_cell(c, v), "reason": None}
        elif c.type == "bool":
            cells[c.name] = {"value": bool(v), "display": format_cell(c, v), "reason": None}
        else:
            cells[c.name] = {"value": str(v), "display": str(v), "reason": None}
    return cells


def filter_column_refs(expr: str, cols: list[CompiledColumn]) -> tuple[str, list[str]]:
    """Validate a filter that may name custom columns: upstream validation runs on a copy
    where each column reference is a numeric placeholder. Returns (normalized, referenced columns)."""
    names = {c.name for c in cols}
    try:
        normalized = fdsl.normalize_expr(expr)
        tree = ast.parse(normalized, mode="eval")
    except fdsl.FilterError as exc:
        raise ScreenerRefusal("INVALID_INPUT", f"عبارت نامعتبر: {exc}") from exc
    except SyntaxError as exc:
        raise ScreenerRefusal("INVALID_INPUT", f"عبارت نامعتبر: خطای نحوی: {exc.msg}") from exc
    funcs = {id(n.func) for n in ast.walk(tree) if isinstance(n, ast.Call)}
    refs = sorted({n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and id(n) not in funcs and n.id in names})
    return normalized, refs


class _Subst(ast.NodeTransformer):
    def __init__(self, values: dict[str, Any]) -> None:
        self.values = values

    def visit_Name(self, node: ast.Name):  # noqa: N802
        if node.id in self.values:
            v = self.values[node.id]
            return ast.copy_location(ast.Constant(int(v) if isinstance(v, bool) else v), node)
        return node


def placeholder_expr(normalized: str, refs: list[str]) -> str:
    tree = _Subst({r: 0 for r in refs}).visit(ast.parse(normalized, mode="eval"))
    return ast.unparse(ast.fix_missing_locations(tree))


def _eval_filter_with_columns(normalized: str, cells: dict, refs: list[str], row: dict) -> bool:
    tree = ast.fix_missing_locations(_Subst({r: cells[r]["value"] for r in refs}).visit(ast.parse(normalized, mode="eval")))
    fdsl.parse_filter(ast.unparse(tree))  # re-validate the substituted tree with upstream rules
    return bool(fdsl._SafeEval(fdsl._execution_context(row)).visit(tree))  # noqa: SLF001 — upstream safe walker, read-only reuse
