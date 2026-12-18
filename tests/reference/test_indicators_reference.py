"""Every implemented chart-core indicator spec vs an independent Python reference.

chart-core (JavaScript, packages/chart-core/src/indicators/) is driven through
the Node bridge; tests/reference/indicator_refs.py re-derives each series from
the declared formula with naive loops. For each spec we check, on four
fixtures (smooth walk, gappy walk, coarse-tick walk with many ties, and real
session timestamps for TSE + forex) and at least two parameter sets:

* null pattern (warm-up) is identical, and the first value of the primary
  output sits exactly at the declared warm-up index;
* every value agrees within the spec's declared tolerance.

Upstream parity (OBV, cumulative VWAP, ADL, New High Rate) is checked against
the migrated upstream reference code itself (read-only import).
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from tests.reference import indicator_refs as R
from tests.reference.fixtures import ohlc_series
from tests.reference.node_bridge import run_node

# Alternative (non-default) parameter sets — every spec gets defaults plus these.
ALT = {
    "SMA": {"period": 7}, "EMA": {"period": 5}, "RSI": {"period": 9}, "ATR": {"period": 5}, "ADX": {"period": 7},
    "CCI": {"period": 9}, "WILLIAMS_R": {"period": 5}, "MACD": {"fast": 5, "slow": 13, "signal": 4},
    "BOLLINGER": {"period": 10, "mult": 1.5}, "STOCHASTIC": {"period": 9, "smooth": 2},
    "OBV": {}, "VWAP": {"anchor": "none"}, "AD": {}, "NEW_HIGH_RATE": {"lookback": 5},
    "WMA": {"period": 6}, "HMA": {"period": 16}, "DEMA": {"period": 6}, "TEMA": {"period": 5}, "VWMA": {"period": 7},
    "KAMA": {"period": 6, "fast": 3, "slow": 20}, "ALMA": {"period": 12, "offset": 0.5, "sigma": 4},
    "ICHIMOKU": {"conversion": 5, "base": 13, "spanB": 30, "displacement": 13}, "SUPERTREND": {"period": 7, "multiplier": 2},
    "PSAR": {"step": 0.03, "max": 0.3}, "AROON": {"period": 10}, "LINREG": {"period": 8}, "ENVELOPE": {"period": 10, "percent": 1},
    "DONCHIAN": {"period": 8}, "KELTNER": {"period": 10, "atrPeriod": 14, "multiplier": 1.5}, "VORTEX": {"period": 8},
    "CHOP": {"period": 8}, "MASS_INDEX": {"emaPeriod": 5, "sumPeriod": 10}, "ROC": {"period": 5}, "MOMENTUM": {"period": 3},
    "STOCH_RSI": {"rsiPeriod": 8, "stochPeriod": 6, "k": 2, "d": 4}, "TRIX": {"period": 6},
    "TSI": {"long": 12, "short": 6, "signal": 5}, "ULTIMATE": {"short": 5, "medium": 10, "long": 20},
    "AO": {"fast": 3, "slow": 10}, "AC": {"fast": 3, "slow": 10, "signal": 3}, "CMO": {"period": 14}, "DPO": {"period": 11},
    "COPPOCK": {"wmaPeriod": 6, "longRoc": 9, "shortRoc": 5},
    "KST": {"r1": 5, "r2": 7, "r3": 9, "r4": 12, "s1": 4, "s2": 4, "s3": 4, "s4": 6, "signal": 5},
    "PPO": {"fast": 6, "slow": 15, "signal": 5}, "ELDER_RAY": {"period": 6}, "PCT_B": {"period": 10, "mult": 1},
    "BBW": {"period": 10, "mult": 3}, "NATR": {"period": 7}, "STDDEV": {"period": 6}, "HV": {"period": 10, "annualization": 240},
    "CMF": {"period": 9}, "MFI": {"period": 7}, "FORCE": {"period": 4}, "EOM": {"period": 6, "divisor": 1e6}, "PVT": {},
    "NVI": {"start": 100}, "PVI": {"start": 100}, "CHAIKIN_OSC": {"fast": 4, "slow": 12},
    "VOLUME_PROFILE": {"rows": 12, "valueAreaPct": 68, "range": "visible", "from": 40, "to": 160},
    "PIVOTS": {"method": "camarilla"}, "ZIGZAG": {"deviation": 1.5}, "FRACTALS": {"n": 3},
}
EXTRA_PIVOTS = [{"method": m, "anchor": a} for m in ("classic", "fibonacci", "woodie", "camarilla") for a in ("session", "week", "month")]


def coarse(seed: int) -> list[dict]:
    bars = ohlc_series(360, seed=seed, start=50.0, vol=0.03)
    for b in bars:
        for f in ("open", "close"):
            b[f] = round(b[f] * 2) / 2
        b["high"] = max(round(b["high"] * 2) / 2, b["open"], b["close"])
        b["low"] = min(round(b["low"] * 2) / 2, b["open"], b["close"])
        if b["time"] % 7 == 0:
            b["volume"] = 0.0
    return bars


def session_bars() -> list[dict]:
    """Hourly TSE bars 09:00-12:00 Asia/Tehran, Sat-Wed, across a Jalali month edge (Azar->Dey 1405)."""
    tz = ZoneInfo("Asia/Tehran")
    base = ohlc_series(400, seed=21, start=8000.0, vol=0.01)
    out, k = [], 0
    day = datetime(2026, 11, 28, tzinfo=tz)
    while k < len(base):
        if day.weekday() in (5, 6, 0, 1, 2):  # Sat..Wed
            for h in (9, 10, 11, 12):
                if k >= len(base):
                    break
                b = dict(base[k])
                b["time"] = int(day.replace(hour=h).timestamp() * 1000)
                out.append(b)
                k += 1
        day += timedelta(days=1)
    return out


def forex_bars() -> list[dict]:
    tz = ZoneInfo("America/New_York")
    base = ohlc_series(300, seed=33, start=1.1, vol=0.002)
    t0 = datetime(2026, 12, 6, 17, 0, tzinfo=tz)  # Sunday open
    out = []
    for i, b in enumerate(base):
        b = dict(b)
        b["time"] = int((t0 + timedelta(hours=i)).timestamp() * 1000)
        out.append(b)
    return out


FIXTURES = {
    "walk": ohlc_series(420, seed=11),
    "gaps": ohlc_series(420, seed=12, gaps=True),
    "coarse": coarse(13),
    "tse": session_bars(),
}

SPECS = run_node("return core.INDICATOR_SPECS;")
IMPLEMENTED = [s for s in SPECS if s["status"] == "implemented" and s["id"] != "ADL"]


def _jobs():
    jobs = []
    for s in IMPLEMENTED:
        sets = [{}, ALT[s["id"]]]
        if s["id"] == "PIVOTS":
            sets += EXTRA_PIVOTS
        if s["id"] == "VWAP":
            sets += [{"anchor": "week"}, {"anchor": "month"}]
        for i, p in enumerate(sets):
            jobs.append((s["id"], i, p))
    return jobs


JOBS = _jobs()


@pytest.fixture(scope="module")
def engine_results():
    out = {}
    for name, bars in FIXTURES.items():
        payload = {"bars": bars, "jobs": [[i, p] for i, _, p in JOBS]}
        res = run_node(
            "return payload.jobs.map(([id, p]) => { try { const r = core.computeIndicator(id, payload.bars, p);"
            " return { ok: true, outputs: r.outputs, warmup: r.warmup, params: r.params }; }"
            " catch (e) { return { ok: false, code: e.code, message: e.message }; } });",
            payload,
            timeout=300,
        )
        out[name] = res
    # forex bars only for the session-anchored indicators
    fx = forex_bars()
    fx_jobs = [["VWAP", {"anchor": "session", "calendarId": "FOREX_24X5"}], ["VWAP", {"anchor": "week", "calendarId": "FOREX_24X5"}],
               ["PIVOTS", {"anchor": "session", "calendarId": "FOREX_24X5"}], ["PIVOTS", {"method": "woodie", "anchor": "month", "calendarId": "US_INDEX_NYSE"}]]
    out["fx"] = (fx, fx_jobs, run_node("return payload.jobs.map(([id, p]) => core.computeIndicator(id, payload.bars, p).outputs);", {"bars": fx, "jobs": fx_jobs}))
    return out


def close(a, b, tol):
    return math.isclose(a, b, rel_tol=tol, abs_tol=tol * max(1.0, abs(b)))


def compare(eng: dict, ref: dict, tol: float, label: str):
    assert set(ref) <= set(eng), f"{label}: outputs {set(ref) - set(eng)} missing from engine"
    for key, rv in ref.items():
        ev = eng[key]
        if isinstance(rv, dict):  # volume profile
            for f in ("poc", "vah", "val", "totalVolume"):
                assert close(ev[f], rv[f], tol), f"{label}.{f}: engine={ev[f]} ref={rv[f]}"
            assert len(ev["rows"]) == len(rv["rows"])
            for r, (x, y) in enumerate(zip(ev["rows"], rv["rows"])):
                for f in ("low", "high", "volume"):
                    assert close(x[f], y[f], tol), f"{label}.rows[{r}].{f}: {x[f]} vs {y[f]}"
            continue
        assert len(ev) == len(rv), f"{label}.{key}: length {len(ev)} vs {len(rv)}"
        for i, (x, y) in enumerate(zip(ev, rv)):
            if x is None or y is None:
                assert x is None and y is None, f"{label}.{key}[{i}]: engine={x} ref={y} (null pattern differs)"
            else:
                assert close(x, y, tol), f"{label}.{key}[{i}]: engine={x} ref={y}"


@pytest.mark.parametrize("fixture", list(FIXTURES))
@pytest.mark.parametrize("job", range(len(JOBS)), ids=[f"{j[0]}-{j[1]}" for j in JOBS])
def test_engine_matches_independent_reference(engine_results, fixture, job):
    ind, _, params = JOBS[job]
    spec = next(s for s in SPECS if s["id"] == ind)
    got = engine_results[fixture][job]
    assert got["ok"], f"{ind} {params} refused on {fixture}: {got}"
    ref = getattr(R, spec["reference"].split("::")[1])(FIXTURES[fixture], **got["params"])
    compare(got["outputs"], ref, spec["tolerance"], f"{ind}{params}@{fixture}")
    primary = spec["outputs"][0]["name"]
    if got["warmup"] is not None and isinstance(got["outputs"][primary], list):
        first = next((i for i, v in enumerate(got["outputs"][primary]) if v is not None), None)
        if first is not None:
            assert first == got["warmup"], f"{ind}: first value at {first}, declared warm-up {got['warmup']}"


def test_session_anchors_on_forex_and_us_calendars(engine_results):
    bars, jobs, results = engine_results["fx"]
    for (ind, params), outputs in zip(jobs, results):
        full = {**{p["name"]: p["default"] for p in next(s for s in SPECS if s["id"] == ind)["params"]}, **params}
        ref = getattr(R, f"ref_{ind.lower()}")(bars, **full)
        compare(outputs, ref, 1e-9, f"{ind}{params}@fx")


def test_vwap_resets_exactly_at_tse_session_boundaries():
    bars = FIXTURES["tse"]
    v = run_node("return core.computeIndicator('VWAP', payload, {}).outputs.VWAP;", bars)
    tz = ZoneInfo("Asia/Tehran")
    for i, b in enumerate(bars):
        d = datetime.fromtimestamp(b["time"] / 1000, tz).date()
        first_of_day = i == 0 or datetime.fromtimestamp(bars[i - 1]["time"] / 1000, tz).date() != d
        if first_of_day:
            tp = (b["high"] + b["low"] + b["close"]) / 3
            assert math.isclose(v[i], tp, rel_tol=1e-12), f"VWAP did not reset at session start {d}"


def test_adl_breadth_series_and_refusal():
    adv = [5, 9, 3, 0, 7, 7, 2]
    dec = [4, 1, 8, 6, 0, 7, 9]
    got = run_node(
        "const ok = core.computeIndicator('ADL', [], {}, { series: payload }).outputs.ADL;"
        "let code = null; try { core.computeIndicator('ADL', [], {}); } catch (e) { code = e.code; }"
        "return { ok, code };",
        {"advances": adv, "declines": dec},
    )
    assert got["ok"] == R.ref_adl(adv, dec)["ADL"]
    assert got["code"] == "INPUT_UNAVAILABLE"


# ----------------------------------------------------------------------------- upstream parity

def test_upstream_parity_obv_vwap_adl_new_high_rate():
    from app.engines import indicator_reference as up_ref
    from app.engines import indicators as up_ind

    bars = FIXTURES["walk"]
    eng = run_node(
        "return { obv: core.computeIndicator('OBV', payload).outputs.OBV,"
        " vwap: core.computeIndicator('VWAP', payload, { anchor: 'none' }).outputs.VWAP,"
        " nhr: core.computeIndicator('NEW_HIGH_RATE', payload).outputs.NEW_HIGH_RATE,"
        " nhr5: core.computeIndicator('NEW_HIGH_RATE', payload, { lookback: 5 }).outputs.NEW_HIGH_RATE };",
        bars,
    )
    up_obv = [p["value"] for p in up_ind.obv(bars)]  # upstream rounds to 4 dp
    assert all(abs(a - b) <= 5e-5 for a, b in zip(eng["obv"], up_obv))
    up_vwap = [p["value"] for p in up_ind.vwap(bars)]  # rounds to 6 dp
    assert all(abs(a - b) <= 5e-7 * max(1, abs(b)) for a, b in zip(eng["vwap"], up_vwap))
    closes = [b["close"] for b in bars]
    for key, lb in (("nhr", 20), ("nhr5", 5)):
        up = up_ref.ref_new_high_rate(closes, lb)
        start = 19 + lb - 1
        assert eng[key][:start] == [None] * start  # chart-core: null warm-up (upstream: 0.0)
        assert eng[key][start:] == up[start:]
    adv, dec = [3, 1, 4, 1, 5], [2, 7, 1, 8, 2]
    assert run_node("return core.computeIndicator('ADL', [], {}, { series: payload }).outputs.ADL;", {"advances": adv, "declines": dec}) == up_ref.ref_advance_decline_line(adv, dec)


def test_catalog_shape_and_count():
    assert len(SPECS) >= 60
    implemented = [s for s in SPECS if s["status"] == "implemented"]
    assert len(implemented) >= 60
    gated = [s for s in SPECS if s["status"] == "owner-gated"]
    assert [s["id"] for s in gated] == ["SUPPLY_DEMAND_HAGHIGHI"]
    for s in SPECS:
        for field in ("formula", "params", "warmup", "missingData", "repaint", "lookAhead", "inputs", "outputs", "tolerance", "pane", "category", "nameFa"):
            assert field in s, (s["id"], field)
        for p in s["params"]:
            if p["type"] != "enum":
                assert p["min"] <= p["default"] <= p["max"], (s["id"], p)
        if s["status"] == "implemented":
            assert s["reference"] and hasattr(R, s["reference"].split("::")[1]), s["id"]
    assert {s["category"] for s in SPECS} >= {"trend", "momentum", "volatility", "volume", "breadth", "structure"}
    # look-ahead is declared, never hidden: only ZigZag's display output carries it
    la = {(s["id"], o["name"]) for s in SPECS for o in s["outputs"] if o["lookAhead"]}
    assert la == {("ZIGZAG", "zigzag")}


def test_indicators_doc_is_generated_from_the_live_specs():
    import subprocess
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    out = subprocess.run(["node", "scripts/gen_indicators_doc.mjs"], cwd=root, capture_output=True, text=True, check=True).stdout
    assert (root / "docs/data/INDICATORS.md").read_text(encoding="utf-8") == out, "regenerate: node scripts/gen_indicators_doc.mjs > docs/data/INDICATORS.md"
