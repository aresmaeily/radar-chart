"""AI-1 chart analysis: contract, grounding, no-look-ahead, analyzers, API."""

from __future__ import annotations

import random
import re

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from services.ai_brain.analysis import AnalysisRefused, analyze
from services.ai_brain.analysis.swings import classify, find_swings
from services.ai_brain.contracts import AnalysisInput, AnalysisOutput, BarsWindow
from services.ai_brain.fixtures import synthetic_bars
from services.ai_brain.versions import CONTRACT_VERSION


def make(bars, tf="1D", htf=None, **kw) -> AnalysisInput:
    return AnalysisInput(
        symbol="TEST", timeframe=tf, primary={"timeframe": tf, "bars": bars},
        higher_timeframes=htf or [], **kw,
    )


def assert_grounded(out: AnalysisOutput) -> None:
    """Independent re-check of every grounding rule (not relying on the model validator)."""
    ev = {e.id: e for e in out.evidence}
    for e in out.evidence:
        assert all(t <= out.data_cutoff for t in e.times), e.id
    for c in out.all_claims():
        assert c.evidence_ids, c.id
        assert all(i in ev for i in c.evidence_ids), c.id
        assert c.cutoff == out.data_cutoff
    for lv in out.levels:
        vals = [v for i in lv.evidence_ids for v in ev[i].values.values()]
        assert lv.price in vals, f"invented level {lv.id}"
    lids = {lv.id for lv in out.levels}
    for s in out.scenarios:
        assert s.invalidation_level_id in lids
        assert s.invalidation_en and s.invalidation_fa
        assert all(i in ev for i in s.evidence_ids)
    for k in out.conflicts:
        assert all(i in ev for i in k.evidence_ids)
    # every number in a level/scenario statement is an evidence value (rounded for display)
    for s in out.scenarios:
        lv = next(lv for lv in out.levels if lv.id == s.invalidation_level_id)
        assert f"{lv.price:.2f}" in s.invalidation_en or f"{lv.price:.6g}" in s.invalidation_en


# --------------------------------------------------------------------------- contract


def test_contract_rejects_malformed_bars_and_wrong_major_version():
    good = synthetic_bars(5)
    bad = dict(good[0], high=good[0]["low"] - 1)
    with pytest.raises(ValidationError):
        make([bad] + good[1:])
    with pytest.raises(ValidationError):
        make([good[1], good[0]])
    with pytest.raises(ValidationError):
        AnalysisInput(contract_version="radar.ai.chart-analysis/2.0.0", symbol="T", timeframe="1D",
                      primary={"timeframe": "1D", "bars": good})
    assert make(good).contract_version == CONTRACT_VERSION


def test_historical_without_verified_is_downgraded_never_upgraded():
    w = BarsWindow(timeframe="1D", bars=synthetic_bars(5), trust="HISTORICAL", verified=False)
    assert w.effective_trust == "SYNTHETIC_OR_PAPER"
    out = analyze(AnalysisInput(symbol="T", timeframe="1D", primary=w.model_dump()))
    assert out.trust == "SYNTHETIC_OR_PAPER" and "downgraded" in out.trust_note
    v = BarsWindow(timeframe="1D", bars=synthetic_bars(5), trust="HISTORICAL", verified=True)
    assert v.effective_trust == "HISTORICAL"


def test_same_input_same_digest_and_no_wall_clock():
    a = analyze(make(synthetic_bars(150, seed=4)))
    b = analyze(make(synthetic_bars(150, seed=4)))
    assert a.output_digest == b.output_digest and len(a.output_digest) == 64


# --------------------------------------------------------------------------- grounding


def test_property_no_claim_without_evidence_over_random_series():
    rng = random.Random(20261212)
    for trial in range(60):
        n = rng.choice([3, 8, 15, 29, 30, 49, 51, 120, 300])
        bars = synthetic_bars(n, seed=rng.randrange(10**6), drift=rng.uniform(-0.004, 0.004),
                              vol=rng.uniform(0.002, 0.04), with_volume=rng.random() > 0.2)
        htf = []
        if rng.random() > 0.5:
            htf = [{"timeframe": "1W", "bars": synthetic_bars(max(3, n // 5), seed=trial, step=7 * 86400)}]
        cutoff = None
        if rng.random() > 0.5 and n > 2:
            cutoff = bars[rng.randrange(1, n)]["time"]
        out = analyze(make(bars, htf=htf, data_cutoff=cutoff, question="?" if trial % 3 == 0 else ""))
        assert_grounded(out)
        assert out.advisory_only is True
        assert out.trust == "SYNTHETIC_OR_PAPER"
        assert any(u.code == "synthetic_data" for u in out.uncertainty)


def _valid_output() -> dict:
    return analyze(make(synthetic_bars(200, seed=7))).model_dump()


def test_output_contract_refuses_an_invented_level():
    d = _valid_output()
    assert d["levels"], "fixture should produce levels"
    d["levels"][0]["price"] = d["levels"][0]["price"] * 1.0137
    with pytest.raises(ValidationError, match="invented level"):
        AnalysisOutput(**d)


def test_output_contract_refuses_claims_without_or_with_unknown_evidence():
    d = _valid_output()
    d["interpretations"][0]["evidence_ids"] = []
    with pytest.raises(ValidationError):
        AnalysisOutput(**d)
    d = _valid_output()
    d["interpretations"][0]["evidence_ids"] = ["ev:made-up"]
    with pytest.raises(ValidationError, match="unknown evidence"):
        AnalysisOutput(**d)


def test_output_contract_refuses_post_cutoff_evidence_and_ungrounded_prose():
    d = _valid_output()
    d["evidence"][0]["times"] = [d["data_cutoff"] + 1]
    with pytest.raises(ValidationError, match="look-ahead"):
        AnalysisOutput(**d)
    d = _valid_output()
    d["narrative"]["en"].append({"ref": "free-text", "text": "Price will double."})
    with pytest.raises(ValidationError, match="ungrounded"):
        AnalysisOutput(**d)


def test_confidence_only_on_interpretations_and_bounded():
    d = _valid_output()
    d["calculated_metrics"][0]["confidence"] = 0.5
    with pytest.raises(ValidationError):
        AnalysisOutput(**d)
    d = _valid_output()
    d["interpretations"][0]["confidence"] = 0.99
    with pytest.raises(ValidationError):
        AnalysisOutput(**d)


# --------------------------------------------------------------------------- no look-ahead


@pytest.mark.parametrize("k", [40, 77, 120, 179])
def test_future_bars_cannot_change_an_analysis_at_a_cutoff(k):
    bars = synthetic_bars(200, seed=11)
    cutoff = bars[k]["time"]
    base = analyze(make(bars, data_cutoff=cutoff))
    rng = random.Random(k)
    future = [dict(b) for b in bars]
    for b in future[k + 1:]:
        m = rng.uniform(0.3, 3.0)
        b.update(open=b["open"] * m, close=b["close"] * m, high=max(b["open"], b["close"]) * m * 1.5 / m * m,
                 low=min(b["open"], b["close"]) * m * 0.5, volume=b["volume"] * 10)
        b["high"] = max(b["high"], b["open"], b["close"])
        b["low"] = min(b["low"], b["open"], b["close"])
    perturbed = analyze(make(future, data_cutoff=cutoff))
    assert perturbed.output_digest == base.output_digest
    truncated = analyze(make(bars[: k + 1], data_cutoff=cutoff))
    for field in ("evidence", "observed_facts", "calculated_metrics", "interpretations", "levels",
                  "scenarios", "conflicts", "regime"):
        assert getattr(truncated, field) == getattr(base, field), field
    assert base.bars_dropped_after_cutoff == 200 - (k + 1)


def test_unclosed_higher_timeframe_bar_is_ignored():
    daily = synthetic_bars(120, seed=3)
    weekly = synthetic_bars(20, seed=5, step=7 * 86400)
    cutoff = weekly[-1]["time"] + 2 * 86400  # mid-way through the last weekly bar
    daily = [b for b in daily if b["time"] <= cutoff] or daily
    cutoff = min(cutoff, daily[-1]["time"])
    a = analyze(make(daily, htf=[{"timeframe": "1W", "bars": weekly}], data_cutoff=cutoff))
    w2 = [dict(b) for b in weekly]
    w2[-1].update(close=w2[-1]["close"] * 5, high=w2[-1]["high"] * 5)
    b = analyze(make(daily, htf=[{"timeframe": "1W", "bars": w2}], data_cutoff=cutoff))
    assert a.output_digest == b.output_digest
    assert any(u.code == "1W:htf_open_dropped" for u in a.uncertainty)


def test_unknown_timeframe_duration_is_refused_not_guessed():
    out = analyze(make(synthetic_bars(80), htf=[{"timeframe": "100R", "bars": synthetic_bars(20)}]))
    assert any(u.code == "100R:tf_unknown" for u in out.uncertainty)


# --------------------------------------------------------------------------- analyzers


def _zigzag(points: list[float], start=1_700_000_000, step=86400) -> list[dict]:
    closes = []
    for a, b in zip(points, points[1:]):
        closes += [a + (b - a) * i / 5 for i in range(5)]
    closes.append(points[-1])
    return [{"time": start + i * step, "open": c, "high": c + 0.5, "low": c - 0.5, "close": c, "volume": 1000.0}
            for i, c in enumerate(closes)]


def test_swing_structure_hh_hl_is_uptrend_and_lh_ll_is_downtrend():
    up = _zigzag([100, 110, 104, 116, 108, 122, 112, 125])
    label, used = classify(find_swings(up, 3))
    assert label == "uptrend" and used["high_tag"] == "HH" and used["low_tag"] == "HL"
    down = _zigzag([125, 112, 122, 108, 116, 104, 110, 100])
    assert classify(find_swings(down, 3))[0] == "downtrend"
    out = analyze(make(up))
    assert any(c.analyzer == "structure" and "uptrend" in c.statement_en for c in out.interpretations)


def test_swings_are_stable_when_bars_are_appended():
    bars = synthetic_bars(150, seed=9)
    early = {(s.time, s.side) for s in find_swings(bars[:90], 3)}
    late = {(s.time, s.side) for s in find_swings(bars, 3) if s.index < 90 - 3}
    assert early == late


def test_missing_volume_abstains_and_short_window_is_flagged():
    out = analyze(make(synthetic_bars(80, with_volume=False)))
    assert any(u.code == "1D:volume_unavailable" for u in out.uncertainty)
    assert not [c for c in out.all_claims() if c.analyzer == "volume"]
    short = analyze(make(synthetic_bars(10)))
    assert any(u.code == "short_window" for u in short.uncertainty)
    assert_grounded(short)


def test_free_form_question_is_not_answered_without_an_llm():
    out = analyze(make(synthetic_bars(60), question="Will it go up tomorrow?"))
    u = next(u for u in out.uncertainty if u.code == "free_form_question_not_answered")
    assert "LLM_PROVIDER_ENABLED=0" in u.statement_en


def test_persian_and_english_narratives_render_only_grounded_items():
    out = analyze(make(synthetic_bars(200, seed=7)))
    assert len(out.narrative.fa) == len(out.narrative.en) > 3
    fa_text = " ".join(line.text for line in out.narrative.fa)
    assert re.search("[۰-۹]", fa_text)
    assert "مشورتی" in out.narrative.fa[0].text
    refs = {c.id for c in out.all_claims()} | {s.id for s in out.scenarios} | {k.id for k in out.conflicts} | {
        u.code for u in out.uncertainty} | {"header"}
    assert all(line.ref in refs for line in out.narrative.en + out.narrative.fa)


def test_caller_indicator_values_after_cutoff_are_not_used():
    bars = synthetic_bars(60)
    cutoff = bars[40]["time"]
    ind = {"name": "rsi", "params": {"period": 14},
           "values": [{"time": b["time"], "value": float(i)} for i, b in enumerate(bars)]}
    out = analyze(make(bars, data_cutoff=cutoff, indicators=[ind]))
    fact = next(c for c in out.observed_facts if c.analyzer == "inputs")
    assert "40.00" in fact.statement_en


def test_conflicts_link_two_real_claims():
    found = False
    for seed in range(1, 40):
        out = analyze(make(synthetic_bars(160, seed=seed, drift=0.002)))
        ids = {c.id for c in out.all_claims()}
        for k in out.conflicts:
            found = True
            assert len(k.claim_ids) == 2 and set(k.claim_ids) <= ids
    assert found, "expected at least one conflict across seeds"


# --------------------------------------------------------------------------- reference parity


def test_rsi_and_ema_match_upstream_analyst_conventions():
    from app.engines import symbol_analyst as ref  # upstream ANALYST-1 (read-only)
    from services.ai_brain.analysis import series as S

    closes = [b["close"] for b in synthetic_bars(120, seed=2)]
    mine, theirs = S.rsi_wilder(closes), ref._rsi_wilder(closes)
    for i in range(14, 120):
        assert mine[i] == pytest.approx(theirs[i], abs=1e-9)
    assert all(v is None for v in mine[:14])
    e_mine, e_ref = S.ema(closes, 20), ref._ema(closes, 20)
    for i in range(19, 120):
        assert e_mine[i] == pytest.approx(e_ref[i], abs=1e-9)


# --------------------------------------------------------------------------- API


def _client():
    from services.chart_api.app import create_app

    return TestClient(create_app(include_routers=False))


def test_post_v1_ai_analyze_returns_grounded_contract():
    body = make(synthetic_bars(150, seed=8)).model_dump(mode="json")
    r = _client().post("/v1/ai/analyze", json=body)
    assert r.status_code == 200, r.text
    out = AnalysisOutput(**r.json())
    assert_grounded(out)
    assert out.contract_version == CONTRACT_VERSION


def test_post_v1_ai_analyze_refuses_cutoff_before_data_and_bad_payload():
    bars = synthetic_bars(20)
    body = make(bars, data_cutoff=bars[0]["time"] - 1).model_dump(mode="json")
    r = _client().post("/v1/ai/analyze", json=body)
    err = r.json()["error"]
    assert r.status_code == 422 and r.json()["api_version"] == "1"
    assert err["code"] == "INPUT_UNAVAILABLE" and err["detail"]["ai_code"] == "NO_BARS_BEFORE_CUTOFF"
    r = _client().post("/v1/ai/analyze", json={"symbol": "X"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_INPUT"


def test_contract_endpoint_and_legacy_model_route_still_refuses():
    c = _client()
    assert c.get("/v1/ai/contract").json()["contract_version"] == CONTRACT_VERSION
    legacy = c.post("/api/v10/chart/analysis", json={"symbol": "T", "timeframe": "1D", "bars": synthetic_bars(5)})
    assert legacy.json()["analysis"] is None and legacy.json()["code"] == "AI2_DISABLED"


def test_chart_api_deterministic_analysis_bridge():
    from services.chart_api.ai_analysis import AnalysisRequest, deterministic_analysis

    out = deterministic_analysis(AnalysisRequest(symbol="T", timeframe="1D", bars=synthetic_bars(60)))
    assert out["advisory_only"] is True and out["trust"] == "SYNTHETIC_OR_PAPER"


def test_analysis_refused_error_has_code():
    bars = synthetic_bars(5)
    with pytest.raises(AnalysisRefused) as exc:
        analyze(make(bars, data_cutoff=bars[0]["time"] - 10))
    assert exc.value.code == "NO_BARS_BEFORE_CUTOFF"
