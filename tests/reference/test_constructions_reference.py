"""Independent Python references for chart-core constructions.

Each reference below is written from the construction's declared rule (see
CONSTRUCTION_CATALOG / docs/data/CONSTRUCTIONS.md), in plain loops, without
reading or porting chart-core's JavaScript. Range bars are checked against the
*upstream* implementation itself (upstream/shekar-saham, imported read-only).
"""

from __future__ import annotations

import math

import pytest

from tests.reference.fixtures import approx, ohlc_series, tick_series
from tests.reference.node_bridge import run_node

SEEDS = [1, 2, 3, 4, 5]


def js_build(cid: str, params: dict, bars=None, ticks=None):
    return run_node("return core.buildConstruction(payload.id, {bars: payload.bars, ticks: payload.ticks}, payload.params);",
                    {"id": cid, "params": params, "bars": bars, "ticks": ticks})


# ------------------------------------------------------------ Heikin-Ashi

def ref_heikin_ashi(bars):
    out = []
    for i, b in enumerate(bars):
        c = (b["open"] + b["high"] + b["low"] + b["close"]) / 4
        o = (b["open"] + b["close"]) / 2 if i == 0 else (out[-1]["open"] + out[-1]["close"]) / 2
        out.append({"open": o, "close": c, "high": max(b["high"], o, c), "low": min(b["low"], o, c)})
    return out


@pytest.mark.parametrize("seed", SEEDS)
def test_heikin_ashi_matches_reference(seed):
    bars = ohlc_series(400, seed)
    js = js_build("heikin-ashi", {}, bars)["data"]
    ref = ref_heikin_ashi(bars)
    assert len(js) == len(ref)
    for a, b in zip(js, ref):
        for k in ("open", "high", "low", "close"):
            assert approx(a[k], b[k], 1e-9), (k, a, b)


# ------------------------------------------------------------ Renko

def ref_renko(bars, box, reversal=1, atr_period=None):
    start = 1
    if atr_period:
        trs = []
        for i in range(atr_period):
            b = bars[i]
            if i == 0:
                trs.append(b["high"] - b["low"])
            else:
                pc = bars[i - 1]["close"]
                trs.append(max(b["high"] - b["low"], abs(b["high"] - pc), abs(b["low"] - pc)))
        box = sum(trs) / atr_period
        start = atr_period
    last_close = bars[start - 1]["close"]
    trend = 0
    bricks = []
    for i in range(start, len(bars)):
        price = bars[i]["close"]
        while True:
            if trend in (0, 1) and price >= last_close + box:
                bricks.append((last_close, last_close + box, 1, i)); last_close += box; trend = 1
            elif trend in (0, -1) and price <= last_close - box:
                bricks.append((last_close, last_close - box, -1, i)); last_close -= box; trend = -1
            elif trend == 1 and price <= last_close - reversal * box:
                o = last_close - (reversal - 1) * box
                bricks.append((o, o - box, -1, i)); last_close = o - box; trend = -1
            elif trend == -1 and price >= last_close + reversal * box:
                o = last_close + (reversal - 1) * box
                bricks.append((o, o + box, 1, i)); last_close = o + box; trend = 1
            else:
                break
    return box, bricks


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("reversal", [1, 2, 3])
def test_renko_fixed_box_matches_reference(seed, reversal):
    bars = ohlc_series(500, seed, gaps=True)
    box = 1.0
    js = js_build("renko", {"brickSize": box, "reversal": reversal}, bars)
    _, ref = ref_renko(bars, box, reversal)
    got = [(b["open"], b["close"], b["direction"], b["sourceIndex"]) for b in js["data"]]
    assert len(got) == len(ref) and len(ref) > 20
    for g, r in zip(got, ref):
        assert approx(g[0], r[0], 1e-7) and approx(g[1], r[1], 1e-7) and g[2:] == r[2:], (g, r)


@pytest.mark.parametrize("seed", SEEDS)
def test_renko_atr_box_matches_reference(seed):
    bars = ohlc_series(500, seed)
    js = js_build("renko", {"boxMode": "atr", "atrPeriod": 14, "reversal": 2}, bars)
    box, ref = ref_renko(bars, None, 2, atr_period=14)
    assert approx(js["brickSize"], box, 1e-12)
    assert [(b["direction"], b["sourceIndex"]) for b in js["data"]] == [(r[2], r[3]) for r in ref]


# ------------------------------------------------------------ Line break

def ref_line_break(closes, n=3):
    lines = []  # (open, close)
    base = closes[0]
    for c in closes[1:]:
        if not lines:
            if c != base:
                lines.append((base, c))
            continue
        o, cl = lines[-1]
        up = cl > o
        top, bot = max(o, cl), min(o, cl)
        recent = lines[-n:]
        hi = max(max(x) for x in recent)
        lo = min(min(x) for x in recent)
        if up:
            if c > top:
                lines.append((top, c))
            elif c < lo:
                lines.append((bot, c))
        else:
            if c < bot:
                lines.append((bot, c))
            elif c > hi:
                lines.append((top, c))
    return lines


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("n", [1, 2, 3, 5])
def test_line_break_matches_reference(seed, n):
    bars = ohlc_series(400, seed)
    js = js_build("line-break", {"lineCount": n}, bars)["data"]
    ref = ref_line_break([b["close"] for b in bars], n)
    assert [(x["open"], x["close"]) for x in js] == ref


# ------------------------------------------------------------ Point & Figure

def ref_pnf(bars, box, rev=3, method="close"):
    cols = []  # [dir, from, to]
    fl = lambda p: math.floor(p / box + 1e-9)  # noqa: E731
    ce = lambda p: math.ceil(p / box - 1e-9)  # noqa: E731
    s_up, s_dn = fl(bars[0]["close"]), ce(bars[0]["close"])
    for b in bars[1:]:
        hi = b["high"] if method == "high-low" else b["close"]
        lo = b["low"] if method == "high-low" else b["close"]
        if not cols:
            if fl(hi) >= s_up + 1:
                cols.append([1, s_up, fl(hi)])
            elif ce(lo) <= s_dn - 1:
                cols.append([-1, s_dn, ce(lo)])
            continue
        d, f, t = cols[-1]
        if d == 1:
            if fl(hi) > t:
                cols[-1][2] = fl(hi)
            elif ce(lo) <= t - rev:
                cols.append([-1, t - 1, ce(lo)])
        else:
            if ce(lo) < t:
                cols[-1][2] = ce(lo)
            elif fl(hi) >= t + rev:
                cols.append([1, t + 1, fl(hi)])
    return cols


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("method", ["close", "high-low"])
@pytest.mark.parametrize("rev", [1, 3])
def test_point_and_figure_matches_reference(seed, method, rev):
    bars = ohlc_series(600, seed)
    js = js_build("point-and-figure", {"boxSize": 0.5, "reversal": rev, "method": method}, bars)["data"]
    ref = ref_pnf(bars, 0.5, rev, method)
    assert len(ref) > 5
    assert [[c["direction"], c["from"], c["to"]] for c in js] == ref
    for c in js:
        assert c["count"] == abs(c["to"] - c["from"]) + 1


# ------------------------------------------------------------ Kagi

def ref_kagi(closes, rev, pct=False):
    thr = (lambda ref: ref * rev) if pct else (lambda ref: rev)  # noqa: E731
    pts = [[closes[0], 0]]
    d, ext = 0, closes[0]
    for p in closes[1:]:
        if d == 0:
            if p >= ext + thr(ext):
                d, ext = 1, p; pts.append([p, 1])
            elif p <= ext - thr(ext):
                d, ext = -1, p; pts.append([p, -1])
        elif d == 1:
            if p > ext:
                ext = p; pts[-1][0] = p
            elif p <= ext - thr(ext):
                d, ext = -1, p; pts.append([p, -1])
        else:
            if p < ext:
                ext = p; pts[-1][0] = p
            elif p >= ext + thr(ext):
                d, ext = 1, p; pts.append([p, 1])
    return pts


@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("pct", [False, True])
def test_kagi_matches_reference(seed, pct):
    bars = ohlc_series(500, seed)
    rev = 0.03 if pct else 2.0
    js = js_build("kagi", {"reversal": rev, "reversalType": "percent" if pct else "absolute"}, bars)["data"]
    ref = ref_kagi([b["close"] for b in bars], rev, pct)
    assert [[p["value"], p["direction"]] for p in js] == ref
    # Line weight: yang after exceeding a prior shoulder, yin after breaking a prior waist.
    shoulders, waists = [], []
    for prev, cur in zip(js, js[1:]):
        if cur["direction"] == -1 and prev["direction"] == 1:
            shoulders.append(prev["value"])
        if cur["direction"] == 1 and prev["direction"] == -1:
            waists.append(prev["value"])
        if cur["direction"] == 1 and shoulders and cur["value"] > shoulders[-1]:
            assert cur["line"] == "yang"
        if cur["direction"] == -1 and waists and cur["value"] < waists[-1]:
            assert cur["line"] == "yin"


# ------------------------------------------------------------ Range bars vs upstream

@pytest.mark.parametrize("seed", SEEDS)
@pytest.mark.parametrize("r", [10, 100, 1000])
def test_range_bars_reproduce_upstream_forex_provider_exactly(seed, r):
    from app.data.forex_provider import build_range_bars  # upstream, unmodified

    scale = {10: 50.0, 100: 500.0, 1000: 5000.0}[r]
    bars = [{**b, "time": b["time"] // 1000} for b in ohlc_series(400, seed, start=scale * 20, vol=0.03)]
    upstream = build_range_bars([dict(b) for b in bars], r)
    js = js_build("range", {"rangeSize": r, "volumeMode": "upstream"}, bars)["data"]
    assert len(upstream) > 10
    assert len(js) == len(upstream)
    for a, b in zip(js, upstream):
        assert a["time"] == b["time"]
        for k in ("open", "high", "low", "close"):
            assert a[k] == b[k], (k, a, b)
        assert abs(a["volume"] - b["volume"]) <= 1e-4
        assert a["source"] == b["source"]


@pytest.mark.parametrize("seed", SEEDS)
def test_range_bars_conserving_mode_conserves_volume_and_span(seed):
    bars = ohlc_series(300, seed, start=1000.0, vol=0.03)
    js = js_build("range", {"rangeSize": 10}, bars)["data"]
    assert math.isclose(sum(b["volume"] for b in js), sum(b["volume"] for b in bars), rel_tol=1e-9)
    for b in js[:-1]:
        assert math.isclose(b["high"] - b["low"], 10, abs_tol=1e-6)
    assert js[-1].get("partial") is True


# ------------------------------------------------------------ Tick / volume / second bars

def ref_tick_bars(ticks, n):
    return [ticks[i:i + n] for i in range(0, len(ticks), n)]


def ref_volume_bars(ticks, thr):
    out, cur, acc = [], [], 0.0
    for t in ticks:
        cur.append(t); acc += t["volume"]
        if acc >= thr:
            out.append(cur); cur, acc = [], 0.0
    if cur:
        out.append(cur)
    return out


def ref_second_bars(ticks, s):
    buckets: dict[int, list] = {}
    for t in ticks:
        buckets.setdefault(t["time"] // (s * 1000) * (s * 1000), []).append(t)
    return sorted(buckets.items())


def ohlc_of(group):
    prices = [t["price"] for t in group]
    return (prices[0], max(prices), min(prices), prices[-1], sum(t["volume"] for t in group))


@pytest.mark.parametrize("seed", [3, 4])
def test_tick_volume_and_second_bars_match_reference(seed):
    ticks = tick_series(3000, seed)
    js_t = js_build("tick-bars", {"ticksPerBar": 50}, ticks=ticks)["data"]
    assert [(b["open"], b["high"], b["low"], b["close"], b["volume"]) for b in js_t] == [ohlc_of(g) for g in ref_tick_bars(ticks, 50)]
    js_v = js_build("volume-bars", {"threshold": 500}, ticks=ticks)["data"]
    assert [(b["open"], b["high"], b["low"], b["close"], b["volume"]) for b in js_v] == [ohlc_of(g) for g in ref_volume_bars(ticks, 500)]
    js_s = js_build("second-bars", {"seconds": 15}, ticks=ticks)["data"]
    ref_s = ref_second_bars(ticks, 15)
    assert [b["time"] for b in js_s] == [k for k, _ in ref_s]
    assert [(b["open"], b["high"], b["low"], b["close"], b["volume"]) for b in js_s] == [ohlc_of(g) for _, g in ref_s]


def test_tick_constructions_refuse_bars_instead_of_inventing_trades():
    bars = ohlc_series(50, 1)
    for cid, params in (("tick-bars", {"ticksPerBar": 5}), ("volume-bars", {"threshold": 100}), ("second-bars", {"seconds": 5})):
        out = run_node(
            "try { core.buildConstruction(payload.id, {bars: payload.bars}, payload.params); return null; } catch (e) { return e.code; }",
            {"id": cid, "params": params, "bars": bars},
        )
        assert out == "INPUT_UNAVAILABLE", cid
        direct = run_node(
            "try { core.build(payload.id, payload.bars, payload.params); return null; } catch (e) { return e.code; }",
            {"id": cid, "params": params, "bars": bars},
        )
        assert direct == "INPUT_UNAVAILABLE", cid
