"""D16 screener custom columns — server unit tests (services/quant/screener.py).

A pure-Python SMA/DONCHIAN provider keeps values hand-checkable; the real Node
engine path (RSI/EMA/ATR/...) is covered over HTTP in tests/product/test_api_v1_screener_columns.py.
"""

from __future__ import annotations

import json

import pytest

from services.quant import screener as scr

DAY = 86_400_000


def fake_provider(bars, jobs):
    closes = [b["close"] for b in bars]
    out = []
    for job in jobs:
        p = job["params"]["period"]
        if job["id"] == "SMA":
            out.append({"SMA": [None if i < p - 1 else sum(closes[i - p + 1 : i + 1]) / p for i in range(len(closes))]})
        elif job["id"] == "DONCHIAN":
            hi = [None if i < p - 1 else max(b["high"] for b in bars[i - p + 1 : i + 1]) for i in range(len(bars))]
            lo = [None if i < p - 1 else min(b["low"] for b in bars[i - p + 1 : i + 1]) for i in range(len(bars))]
            out.append({"upper": hi, "lower": lo, "middle": hi})
        else:
            raise AssertionError(f"fake provider has no {job['id']}")
    return out


def mk(closes, vol=1000):
    return [{"time": 1_760_000_000_000 + i * DAY, "open": c, "high": c + 1, "low": c - 1, "close": c, "volume": vol} for i, c in enumerate(closes)]


UNI = [{"id": f"T:{s}", "symbol": s, "nameFa": s, "market": "IR_TSE", "board": "1"} for s in ("ب", "الف", "ج", "د")]


def run(expr, columns, bars, **kw):
    return scr.screen(UNI, lambda inst: bars[inst["id"]], expr, fake_provider, columns=columns, **kw)


# ------------------------------------------------------------------ validation


@pytest.mark.parametrize(
    ("columns", "code", "rule", "needle"),
    [
        ([{"name": "x1", "expr": "foo(3)"}], "INVALID_INPUT", "UNKNOWN_FUNCTION", "تابع ناشناخته"),
        ([{"name": "x1", "expr": "sma(3, 4)"}], "INVALID_INPUT", "ARITY", "دقیقاً یک آرگومان"),
        ([{"name": "x1", "expr": "sma()"}], "INVALID_INPUT", "ARITY", "دقیقاً یک آرگومان"),
        ([{"name": "x1", "expr": "sma + 1"}], "INVALID_INPUT", "ARITY", "با پرانتز"),
        ([{"name": "x1", "expr": "sma(400)"}], "PARAM_OUT_OF_BOUNDS", "PARAM_RANGE", "خارج از محدوده"),
        ([{"name": "x1", "expr": "rsi(1)"}], "PARAM_OUT_OF_BOUNDS", "PARAM_RANGE", "2 تا 100"),
        ([{"name": "x1", "expr": "sma(2.5)"}], "INVALID_INPUT", "PARAM_TYPE", "عدد صحیح"),
        ([{"name": "x1", "expr": "sma(close)"}], "INVALID_INPUT", "PARAM_TYPE", "عدد صحیح"),
        ([{"name": "close", "expr": "sma(3)"}], "INVALID_INPUT", "NAME_COLLISION", "تداخل"),
        ([{"name": "buy_power", "expr": "sma(3)"}], "INVALID_INPUT", "NAME_COLLISION", "تداخل"),
        ([{"name": "and", "expr": "sma(3)"}], "INVALID_INPUT", "NAME_COLLISION", "رزرو"),
        ([{"name": "x1", "expr": "sma(3)"}, {"name": "x1", "expr": "sma(4)"}], "INVALID_INPUT", "NAME_COLLISION", "تکراری"),
        ([{"name": "Bad-Name", "expr": "close"}], "INVALID_INPUT", "NAME_INVALID", "نامعتبر"),
        ([{"name": "۱ستون", "expr": "close"}], "INVALID_INPUT", "NAME_INVALID", "نامعتبر"),
        ([{"name": f"c{i}x", "expr": "close"} for i in range(scr.MAX_COLUMNS + 1)], "INVALID_INPUT", "TOO_MANY_COLUMNS", "حداکثر"),
        ([{"name": "x1", "expr": "close + " * 30 + "1"}], "INVALID_INPUT", "EXPR_TOO_LONG", "حداکثر 160"),
        ([{"name": "x1", "expr": "   "}], "INVALID_INPUT", "EXPR_EMPTY", "خالی"),
        ([{"name": "x1", "expr": "symbol", "type": "number"}], "INVALID_INPUT", "TYPE_MISMATCH", "سازگار نیست"),
        ([{"name": "x1", "expr": "close > 1", "type": "percent"}], "INVALID_INPUT", "TYPE_MISMATCH", "سازگار نیست"),
        ([{"name": "x1", "expr": "sma(5)", "type": "bool"}], "INVALID_INPUT", "TYPE_MISMATCH", "سازگار نیست"),
        ([{"name": "x1", "expr": "close", "type": "text"}], "INVALID_INPUT", "TYPE_MISMATCH", "سازگار نیست"),
        ([{"name": "x1", "expr": "symbol + 1", "type": "number"}], "INVALID_INPUT", "TYPE_MISMATCH", "متنی"),
        ([{"name": "x1", "expr": "close", "type": "date"}], "INVALID_INPUT", "TYPE_INVALID", "مجاز نیست"),
        ([{"name": "x1", "expr": "close", "decimals": 9}], "INVALID_INPUT", "DECIMALS_RANGE", "اعشار"),
        ([{"name": "x1", "expr": "close", "decimals": -1}], "INVALID_INPUT", "DECIMALS_RANGE", "اعشار"),
        ([{"name": "x1", "expr": "close", "sort": "up"}], "INVALID_INPUT", "SORT_INVALID", "asc"),
        ([{"name": "x1", "expr": "close", "sort": "asc"}, {"name": "x2", "expr": "close", "sort": "desc"}], "INVALID_INPUT", "SORT_INVALID", "فقط یک ستون"),
        ([{"name": "x1", "expr": "nope_field * 2"}], "INVALID_INPUT", "UNKNOWN_FIELD", "فیلد ناشناخته"),
        ([{"name": "x1", "expr": "close"}, {"name": "x2", "expr": "x1 * 2"}], "INVALID_INPUT", "UNKNOWN_FIELD", "ستون دیگر"),
        ([{"name": "x1", "expr": "buy_power"}], "INPUT_UNAVAILABLE", "INPUT_UNAVAILABLE", "Owner-gated"),
        ([{"name": "x1", "expr": "__import__('os')"}], "INVALID_INPUT", "UNKNOWN_FUNCTION", "تابع ناشناخته"),
        ([{"name": "x1", "expr": "close.real"}], "INVALID_INPUT", "SYNTAX", "غیرمجاز"),
        ([{"name": "x1", "expr": "[1][0]"}], "INVALID_INPUT", "SYNTAX", "غیرمجاز"),
        ([{"name": "x1", "expr": "close >"}], "INVALID_INPUT", "SYNTAX", "نحوی"),
        ([{"name": "x1", "expr": "contains(close, 'x')", "type": "bool"}], "INVALID_INPUT", "ARITY", "contains"),
    ],
)
def test_column_validation_refuses_with_persian_message_and_rule(columns, code, rule, needle):
    with pytest.raises(scr.ScreenerRefusal) as ei:
        scr.compile_columns(columns)
    assert ei.value.code == code
    assert ei.value.detail["rule"] == rule
    assert needle in str(ei.value)
    assert any("\u0600" <= ch <= "\u06ff" for ch in str(ei.value))  # Persian text


def test_valid_columns_are_case_insensitive_and_typed():
    cols = scr.compile_columns([
        {"name": "rsi14", "expr": "RSI(14)", "decimals": 1},
        {"name": "sma_ratio", "expr": "SMA(50)/Close", "type": "number", "decimals": 4, "sort": "desc"},
        {"name": "chg", "expr": "change_pct(5)", "type": "percent"},
        {"name": "above", "expr": "close > sma(20) and not in_buy_queue", "type": "bool"},
        {"name": "steel", "expr": "contains(name, 'فولاد')", "type": "bool"},
        {"name": "sym", "expr": "symbol", "type": "text", "label": "نماد"},
    ])
    d = {c.name: c.as_dict() for c in cols}
    assert d["rsi14"]["calls"] == ["rsi(14)"] and d["rsi14"]["normalized"] == "rsi(14)"
    assert d["sma_ratio"]["calls"] == ["sma(50)"] and d["sma_ratio"]["fields"] == ["close"] and d["sma_ratio"]["sort"] == "desc"
    assert d["above"]["kind"] == "bool" and d["sym"]["kind"] == "text" and d["chg"]["type"] == "percent"


def test_catalog_publishes_limits_matching_the_validator():
    cat = scr.column_catalog()
    assert cat["max_columns"] == scr.MAX_COLUMNS and cat["max_expr_len"] == scr.MAX_COLUMN_EXPR_LEN
    assert set(cat["functions"]) == set(scr.COLUMN_FUNCTIONS)
    assert cat["functions"]["sma"] == {"min": 1, "max": 300, "need": "p", "fa": "میانگین متحرک ساده"}
    assert "close" in cat["reserved"] and "buy_power" in cat["reserved"]


# ------------------------------------------------------------------ evaluation


def bars_set():
    return {
        "T:ب": mk([100 + i for i in range(30)]),         # rising
        "T:الف": mk([200 - i for i in range(30)]),       # falling
        "T:ج": mk([50 + (i % 3) for i in range(8)]),     # short history (8 bars)
        "T:د": mk([100 + i for i in range(30)]),         # same values as ب → tie on every column
    }


def test_values_are_hand_checkable_with_fixed_decimals():
    r = run("close > 0", [
        {"name": "ratio", "expr": "sma(10) / close", "decimals": 4},
        {"name": "chg3", "expr": "change_pct(3)", "type": "percent", "decimals": 2},
        {"name": "vavg", "expr": "avg_volume(5)", "decimals": 0},
        {"name": "hi", "expr": "high(5) - close", "decimals": 3},
    ], bars_set())
    row = next(x for x in r["rows"] if x["symbol"] == "ب")
    # closes 100..129: sma10 = mean(120..129) = 124.5 → /129
    assert row["columns"]["ratio"] == {"value": round(124.5 / 129, 4), "display": f"{124.5 / 129:.4f}", "reason": None}
    assert row["columns"]["chg3"]["display"] == f"{(129 / 126 - 1) * 100:.2f}%"
    assert row["columns"]["vavg"] == {"value": 1000.0, "display": "1000", "reason": None}
    assert row["columns"]["hi"]["display"] == "1.000"  # donchian high(5) = 129+1


def test_insufficient_bars_is_explicit_null_with_reason_never_zero():
    r = run("close > 0", [{"name": "s20", "expr": "sma(20)"}, {"name": "c10", "expr": "change_pct(10)", "type": "percent"}], bars_set())
    short = next(x for x in r["rows"] if x["symbol"] == "ج")
    for name, need in (("s20", 20), ("c10", 11)):
        cell = short["columns"][name]
        assert cell["value"] is None and cell["display"] is None
        assert "داده کافی نیست" in cell["reason"] and f"به {need} کندل" in cell["reason"] and "8 کندل" in cell["reason"]
    full = next(x for x in r["rows"] if x["symbol"] == "ب")
    assert full["columns"]["s20"]["value"] is not None


def test_division_by_zero_is_null_with_reason():
    b = bars_set()
    b["T:ب"] = mk([0.0] * 30)
    r = run("close >= 0", [{"name": "inv", "expr": "1 / close"}], b)
    cell = next(x for x in r["rows"] if x["symbol"] == "ب")["columns"]["inv"]
    assert cell == {"value": None, "display": None, "reason": "تقسیم بر صفر"}


def test_filter_references_a_custom_column_and_null_column_rows_are_not_evaluable():
    r = run("trend > 1", [{"name": "trend", "expr": "close / sma(20)", "decimals": 4}], bars_set())
    assert r["column_refs"] == ["trend"]
    assert {x["symbol"] for x in r["rows"]} == {"ب", "د"}  # rising closes above their SMA
    ne = {x["symbol"]: x for x in r["not_evaluable"]}
    assert set(ne) == {"ج"} and "ستون «trend» مقدار ندارد" in ne["ج"]["reason"] and ne["ج"]["missing"] == ["trend"]
    assert r["matched"] + r["rejected"] + len(r["not_evaluable"]) == r["universe"]


def test_filter_can_combine_dsl_and_bool_column():
    r = run("up == 1 and close > 120", [{"name": "up", "expr": "close > sma(5)", "type": "bool"}], bars_set())
    assert sorted(x["symbol"] for x in r["rows"]) == sorted(["ب", "د"])
    assert all(x["columns"]["up"] == {"value": True, "display": "true", "reason": None} for x in r["rows"])


def test_unknown_name_in_filter_is_refused_with_column_hint():
    with pytest.raises(scr.ScreenerRefusal) as ei:
        run("removed_col > 1", [{"name": "other", "expr": "close"}], bars_set())
    assert ei.value.detail == {"rule": "UNKNOWN_FIELD_OR_COLUMN", "name": "removed_col"} and "ستون" in str(ei.value)
    with pytest.raises(scr.ScreenerRefusal):  # also without any columns
        run("removed_col > 1", None, bars_set())


def test_sort_by_custom_column_nulls_last_ties_by_symbol_both_directions():
    cols = [{"name": "s20", "expr": "sma(20)", "decimals": 2}]
    desc = run("close > 0", cols, bars_set(), sort_by="s20", descending=True)
    asc = run("close > 0", cols, bars_set(), sort_by="s20", descending=False)
    # الف sma20 = mean(181..190)=… higher than ب/د (tie), ج is null → last in both directions
    assert [x["symbol"] for x in desc["rows"]] == ["الف", "ب", "د", "ج"]
    assert [x["symbol"] for x in asc["rows"]] == ["ب", "د", "الف", "ج"]
    assert desc["sort"] == {"by": "s20", "descending": True, "ties": "symbol", "nulls": "last"}


def test_column_default_sort_and_explicit_sort_by_override():
    cols = [{"name": "s20", "expr": "sma(20)", "sort": "asc"}]
    r = run("close > 0", cols, bars_set())
    assert r["sort"]["by"] == "s20" and r["sort"]["descending"] is False
    assert [x["symbol"] for x in r["rows"]] == ["ب", "د", "الف", "ج"]
    r2 = run("close > 0", cols, bars_set(), sort_by="symbol", descending=False)
    assert [x["symbol"] for x in r2["rows"]] == sorted(x["symbol"] for x in r2["rows"])
    with pytest.raises(scr.ScreenerRefusal) as ei:
        run("close > 0", cols, bars_set(), sort_by="nope")
    assert ei.value.detail["rule"] == "SORT_UNKNOWN"


def test_output_is_deterministic_and_never_negative_zero():
    cols = [{"name": "d0", "expr": "close - close", "decimals": 2}, {"name": "chg", "expr": "change_pct(1)", "type": "percent", "decimals": 3}]
    a = run("close > 0", cols, bars_set(), sort_by="chg")
    b = run("close > 0", list(reversed(cols)), bars_set(), sort_by="chg")
    strip = lambda res: json.dumps([[x["symbol"], x["columns"]] for x in res["rows"]], ensure_ascii=False, sort_keys=True)  # noqa: E731
    assert strip(a) == strip(b)
    assert all(x["columns"]["d0"]["display"] == "0.00" for x in a["rows"])
    assert all(len(x["columns"]["chg"]["display"].split(".")[1]) == 4 for x in a["rows"])  # 3 decimals + '%'


def test_screen_without_columns_is_unchanged():
    r = run("close > sma(5)", None, bars_set())
    assert "columns" not in r and all("columns" not in x for x in r["rows"])
    assert {x["symbol"] for x in r["rows"]} == {"ب", "د", "ج"}  # ج: last close 51 > sma5 50.8
