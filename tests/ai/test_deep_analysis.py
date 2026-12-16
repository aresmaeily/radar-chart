"""Contract 1.1 deep analyzers: patterns, candles, divergence, confluence,
regime class, risk context, Iran-market context — plus grounding / no-look-ahead
properties over random series."""

from __future__ import annotations

import random

import pytest
from pydantic import ValidationError

from services.ai_brain.analysis import analyze
from services.ai_brain.analysis.deep import alternate
from services.ai_brain.analysis.swings import find_swings
from services.ai_brain.contracts import AnalysisInput, AnalysisOutput
from services.ai_brain.fixtures import synthetic_bars

DAY = 86_400


def zz(pivots, legs=None, eps=0.1, start=1_700_000_000, step=DAY):
    legs = legs or [8] * (len(pivots) - 1)
    closes = [pivots[0]]
    for (a, b), n in zip(zip(pivots, pivots[1:]), legs):
        closes += [a + (b - a) * j / n for j in range(1, n + 1)]
    bars, prev = [], closes[0]
    for i, c in enumerate(closes):
        bars.append({"time": start + i * step, "open": prev, "high": max(prev, c) + eps, "low": min(prev, c) - eps,
                     "close": c, "volume": 1000.0 + (i % 7) * 10})
        prev = c
    return bars


def run(bars, tf="1D", **kw) -> AnalysisOutput:
    return analyze(AnalysisInput(symbol="Z", timeframe=tf, primary={"timeframe": tf, "bars": bars}, **kw))


def kinds(out):
    return {(p.kind, p.status) for p in out.patterns}


def assert_geometry_grounded(out: AnalysisOutput):
    ev = {e.id: e for e in out.evidence}
    interp = {c.id: c for c in out.interpretations}
    for p in out.patterns:
        assert p.claim_id in interp and interp[p.claim_id].evidence_ids == p.evidence_ids
        vals = [v for i in p.evidence_ids for v in ev[i].values.values()]
        for pt in p.points:
            assert pt.time <= out.data_cutoff and any(abs(v - pt.price) < 1e-9 for v in vals)
        for ln in p.lines:
            assert max(ln.t1, ln.t2) <= out.data_cutoff
            assert any(abs(v - ln.p1) < 1e-9 for v in vals) and any(abs(v - ln.p2) < 1e-9 for v in vals)
        assert p.confidence <= 0.65


# --------------------------------------------------------------------------- chart patterns


@pytest.mark.parametrize("pivots,expected", [
    ([80, 90, 85, 100, 90, 100.2, 93], ("double_top", "forming")),
    ([80, 90, 85, 100, 90, 100.2, 88], ("double_top", "confirmed")),
    ([120, 110, 115, 100, 110, 99.8, 106], ("double_bottom", "forming")),
    ([80, 90, 86, 100, 88, 108, 89, 99, 91], ("head_and_shoulders", "forming")),
    ([120, 110, 114, 100, 112, 92, 111, 101, 109], ("inverse_head_and_shoulders", "forming")),
    ([80, 100, 90, 100, 94, 100, 98.5], ("ascending_triangle", "forming")),
    ([80, 110, 85, 105, 90, 100, 94], ("symmetrical_triangle", "forming")),
    ([130, 120, 124, 114, 118, 108, 112, 102, 106], ("descending_channel", "forming")),
])
def test_chart_patterns_are_detected_with_grounded_geometry(pivots, expected):
    out = run(zz(pivots))
    assert expected in kinds(out), kinds(out)
    assert_geometry_grounded(out)
    p = next(p for p in out.patterns if (p.kind, p.status) == expected)
    assert len(p.points) >= 3 and p.lines
    claim = next(c for c in out.interpretations if c.id == p.claim_id)
    assert claim.analyzer == "patterns" and claim.confidence == p.confidence


def test_failed_double_top_is_not_reported():
    out = run(zz([80, 90, 85, 100, 90, 100.2, 93, 104]))  # close above both tops after the pattern
    assert not any(p.kind == "double_top" for p in out.patterns)


def test_bull_flag_after_a_pole():
    b = zz([100, 101, 100, 101, 100, 101, 100], legs=[5] * 6)
    prev, t = b[-1]["close"], b[-1]["time"]
    path = [prev + 30 * (j + 1) / 8 for j in range(8)]
    path += [path[-1] - 0.5 * j for j in range(1, 8)]
    for c in path:
        t += DAY
        b.append({"time": t, "open": prev, "high": max(prev, c) + 0.1, "low": min(prev, c) - 0.1, "close": c, "volume": 1000})
        prev = c
    out = run(b)
    flag = next(p for p in out.patterns if p.kind == "bull_flag")
    assert flag.bias == "bullish" and flag.family == "continuation"
    assert_geometry_grounded(out)


def test_contract_rejects_invented_pattern_geometry():
    out = run(zz([80, 90, 85, 100, 90, 100.2, 93]))
    p = out.patterns[0]
    bad = p.model_copy(update={"lines": [p.lines[0].model_copy(update={"p2": p.lines[0].p2 + 7.0})]})
    data = out.model_dump()
    data["patterns"] = [bad.model_dump()]
    with pytest.raises(ValidationError, match="invented geometry"):
        AnalysisOutput(**data)
    data["patterns"] = [p.model_copy(update={"claim_id": "interp:nope:1"}).model_dump()]
    with pytest.raises(ValidationError, match="not backed"):
        AnalysisOutput(**data)


def test_alternate_collapses_same_side_runs():
    sw = find_swings(zz([80, 90, 85, 100, 90, 100.2, 93]), 3)
    alt = alternate(sw)
    assert all(a.side != b.side for a, b in zip(alt, alt[1:]))


# --------------------------------------------------------------------------- candles


def _append(bars, ohlc):
    t = bars[-1]["time"]
    for o, h, l, c in ohlc:
        t += DAY
        bars.append({"time": t, "open": o, "high": h, "low": l, "close": c, "volume": 1000})
    return bars


@pytest.mark.parametrize("tail,name", [
    ([(100, 100.5, 95, 96), (95.5, 101, 95, 100.8)], "Bullish engulfing"),
    ([(99, 100.1, 95, 100)], "Hammer"),
    ([(100, 106, 94, 100.05)], "Doji"),
    ([(100, 100.2, 92, 92.5), (92.3, 92.8, 91.8, 92.4), (92.6, 98.5, 92.5, 98)], "Morning star"),
])
def test_candlestick_patterns(tail, name):
    base = zz([110, 100], legs=[20])  # prior decline
    out = run(_append(base, tail))
    texts = [c.statement_en for c in out.interpretations if c.analyzer == "candles"]
    assert any(name in t for t in texts), texts
    for c in out.interpretations:
        if c.analyzer == "candles":
            assert c.confidence <= 0.40 and c.evidence_ids


# --------------------------------------------------------------------------- divergence


def test_regular_bearish_and_bullish_divergence_and_conflict():
    bear = run(zz([90, 100, 80, 120, 100, 121, 110], legs=[10, 10, 10, 5, 6, 20, 6]))
    got = {(d["oscillator"], d["type"], d["bias"]) for d in bear.regime["divergences"]}
    assert ("RSI(14)", "regular", "bearish") in got
    assert any(k.code == "divergence_vs_structure_bearish" for k in bear.conflicts)
    bull = run(zz([110, 100, 120, 80, 100, 79, 90], legs=[10, 10, 10, 5, 6, 20, 6]))
    assert ("RSI(14)", "regular", "bullish") in {(d["oscillator"], d["type"], d["bias"]) for d in bull.regime["divergences"]}


# --------------------------------------------------------------------------- confluence / regime / risk


def test_confluence_score_uses_closed_higher_timeframes():
    d = synthetic_bars(400, seed=3, drift=0.004, vol=0.01)
    w = []
    for i in range(0, len(d) - 4, 5):
        chunk = d[i:i + 5]
        w.append({"time": chunk[0]["time"], "open": chunk[0]["open"], "high": max(x["high"] for x in chunk),
                  "low": min(x["low"] for x in chunk), "close": chunk[-1]["close"],
                  "volume": sum(x["volume"] for x in chunk)})
    out = analyze(AnalysisInput(symbol="Z", timeframe="1D", primary={"timeframe": "1D", "bars": d},
                                higher_timeframes=[{"timeframe": "1W", "bars": w}]))
    c = out.confluence
    assert -1.0 <= c["score"] <= 1.0 and set(c["per_timeframe"]) == {"1D", "1W"}
    assert c["score"] > 0.2, c  # strong synthetic up-drift
    assert any(cl.id == c["claim_id"] for cl in out.interpretations)


def test_regime_class_and_educational_risk_context():
    bars = synthetic_bars(200, seed=11)
    out = run(bars, risk_illustration={"capital": 1_000_000, "risk_pct": 2, "atr_multiple": 1.5})
    assert out.regime["class"] in {"strong_trend_up", "strong_trend_down", "trend_up", "trend_down",
                                   "range_compressed", "range_volatile", "range", "transition"}
    r = out.risk
    ev = next(e for e in out.evidence if e.kind == "risk")
    close, atr = ev.values["close"], ev.values["atr14"]
    assert r["atr_stop_long"] == pytest.approx(close - 1.5 * atr)
    assert r["atr_stop_short"] == pytest.approx(close + 1.5 * atr)
    assert r["units_illustrative"] == pytest.approx(1_000_000 * 0.02 / (1.5 * atr))
    risk_claims = [c for c in out.calculated_metrics if c.analyzer == "risk"]
    assert risk_claims and all(c.educational for c in risk_claims)
    assert any("Not advice" in c.statement_en for c in risk_claims)


# --------------------------------------------------------------------------- Iran market context


def _ir_bars(n=40, locked_tail=2):
    bars, ref = [], 1000.0
    t = 1_796_000_000
    for i in range(n):
        up, lo = round(ref * 1.03), round(ref * 0.97)
        if i >= n - locked_tail:
            o = h = l = c = float(up)
        else:
            o, c = ref, ref * (1.004 if i % 2 else 0.997)
            h, l = max(o, c) + 2, min(o, c) - 2
        bars.append({"time": t + i * DAY, "open": o, "high": h, "low": l, "close": c, "volume": 5000.0 + i,
                     "reference": ref, "upperLimit": float(up), "lowerLimit": float(lo)})
        ref = c
    return bars


def test_price_band_and_provisional_buy_queue_heuristic():
    out = run(_ir_bars(), market_context={"market": "IR_TSE", "price_limit_pct": 3, "tick_size": 1})
    mc = out.market_context
    assert mc["band"]["position"] == pytest.approx(1.0) and mc["band"]["derived"] is False
    q = mc["queue"]
    assert q["code"] == "buy_queue_risk" and q["provisional"] is True and q["locked"] is True and q["consecutive"] == 2
    qc = next(c for c in out.interpretations if c.id == q["claim_id"])
    assert qc.provisional and "صف خرید" in qc.statement_fa and qc.confidence <= 0.45


def test_band_derived_from_limit_pct_is_marked_provisional():
    bars = synthetic_bars(60, seed=5)
    out = run(bars, market_context={"market": "IR_TSE", "price_limit_pct": 5})
    band = next(c for c in out.calculated_metrics if c.analyzer == "iran_context")
    assert band.provisional and out.market_context["band"]["derived"] is True
    assert "queue" not in out.market_context or out.market_context["queue"]["provisional"]


class _FakeCal:
    def calendar(self, cid):
        return {"id": cid, "timeZone": "Asia/Tehran", "status": "PROVISIONAL"}

    def status(self, cid, date):
        return {"trading": True, "calendarVersion": "FAKE@1", "windows": [
            {"phase": "PRE_OPEN", "startMs": 1_797_138_900_000, "endMs": 1_797_139_800_000},
            {"phase": "CONTINUOUS", "startMs": 1_797_139_800_000, "endMs": 1_797_152_400_000}]}


def _intraday(end_s, n=40):
    return [dict(b, time=end_s - (n - 1 - i) * 300) for i, b in enumerate(synthetic_bars(n, seed=2))]


def test_session_phase_from_calendar_lookup_is_provisional_when_calendar_is():
    inp = AnalysisInput(symbol="Z", timeframe="5m", primary={"timeframe": "5m", "bars": _intraday(1_797_140_400)},
                        market_context={"market": "IR_TSE", "calendar_id": "IR_TSE"})
    out = analyze(inp, session_lookup=_FakeCal())
    assert out.market_context["session"]["phase"] == "CONTINUOUS"
    fact = next(c for c in out.observed_facts if c.analyzer == "iran_context")
    assert fact.provisional and "CONTINUOUS" in fact.statement_en


def test_session_phase_with_the_real_chart_core_calendar():
    from services.ai_brain.analysis.deep import engine_session_lookup

    inp = AnalysisInput(symbol="Z", timeframe="5m", primary={"timeframe": "5m", "bars": _intraday(1_797_139_000)},
                        market_context={"market": "IR_TSE", "calendar_id": "IR_TSE"})
    out = analyze(inp, session_lookup=engine_session_lookup())
    assert out.market_context["session"]["phase"] == "PRE_OPEN"
    assert out.market_context["session"]["calendar_version"].startswith("IR_TSE@")


def test_session_phase_abstains_on_daily_and_without_engine():
    out = run(synthetic_bars(40), market_context={"market": "IR_TSE", "calendar_id": "IR_TSE"})
    assert any(u.code == "session_phase_skipped" for u in out.uncertainty)


# --------------------------------------------------------------------------- properties


def _random_input(rng: random.Random):
    n = rng.randint(35, 260)
    bars = synthetic_bars(n, seed=rng.randint(0, 10_000), drift=rng.uniform(-0.004, 0.004), vol=rng.uniform(0.005, 0.04))
    mc = rng.choice([None, {"market": "IR_TSE", "price_limit_pct": rng.choice([3, 5])}])
    cut_i = rng.randint(30, n - 1)
    return bars, mc, bars[cut_i]["time"]


def test_property_every_claim_grounded_and_pattern_geometry_present():
    rng = random.Random(20261215)
    seen_patterns = 0
    for _ in range(50):
        bars, mc, cutoff = _random_input(rng)
        out = run(bars, market_context=mc, data_cutoff=cutoff)
        ev = {e.id for e in out.evidence}
        for c in out.all_claims():
            assert c.evidence_ids and set(c.evidence_ids) <= ev, c.id
        assert_geometry_grounded(out)
        seen_patterns += len(out.patterns)
    assert seen_patterns > 0, "property must not be vacuous"


def test_property_no_future_data_changes_the_output():
    rng = random.Random(7)
    for _ in range(30):
        bars, mc, cutoff = _random_input(rng)
        future = [b for b in bars if b["time"] > cutoff]
        if not future:
            continue
        perturbed = [b for b in bars if b["time"] <= cutoff] + [
            dict(b, close=b["close"] * 3, high=max(b["high"], b["close"] * 3, b["open"]), volume=1e9) for b in future]
        a = run(bars, market_context=mc, data_cutoff=cutoff)
        b = run(perturbed, market_context=mc, data_cutoff=cutoff)
        trimmed = run([x for x in bars if x["time"] <= cutoff], market_context=mc, data_cutoff=cutoff)
        strip = lambda o: {k: v for k, v in o.model_dump(mode="json").items()  # noqa: E731
                           if k not in ("output_digest", "bars_dropped_after_cutoff", "uncertainty", "narrative")}
        assert strip(a) == strip(b) == strip(trimmed)
        assert a.patterns == b.patterns and a.regime == b.regime and a.risk == b.risk


def test_api_analyze_returns_deep_sections_and_session_phase():
    from fastapi.testclient import TestClient

    from services.chart_api.app import create_app

    body = AnalysisInput(symbol="Z", timeframe="5m", primary={"timeframe": "5m", "bars": _intraday(1_797_140_400, n=120)},
                         market_context={"market": "IR_TSE", "calendar_id": "IR_TSE", "price_limit_pct": 3}
                         ).model_dump(mode="json")
    r = TestClient(create_app(include_routers=False)).post("/v1/ai/analyze", json=body)
    assert r.status_code == 200, r.text
    out = AnalysisOutput(**r.json())
    assert out.contract_version.endswith("/1.1.0")
    assert out.market_context["session"]["phase"] == "CONTINUOUS"
    assert out.confluence and out.risk["educational_only"] is True
