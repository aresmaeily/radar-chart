"""The six bounded specialists (logical capabilities, invoked as tools).

Each specialist has a distinct capability and contract; none owns financial
truth — they only read artifacts and call the deterministic tools their spec
allows. A specialist is admitted only where it adds distinct value:

| id | distinct value |
|---|---|
| chart_structure | runs the AI-1 grounded analyzers (structure, levels, scenarios) |
| technical_analysis | independent second engine: upstream ANALYST-1 (``symbol_analyst``) |
| quant_validation | data-quality and sample-adequacy checks on the input window |
| market_regime | condenses regime + MTF state into one comparable record |
| risk_context | distance to invalidation in ATR units, drawdown, volatility flags |
| challenge_skeptic | adversarial review: engine disagreement, conflicts, weak samples |

The Skeptic can only lower the standing of a finding (``contested``), never
raise confidence.
"""

from __future__ import annotations

import math
from typing import Any, Mapping

from services.ai_brain.analysis import analyze
from services.ai_brain.analysis import series as S
from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.orchestrator import CapabilityRegistry, SpecialistCall, SpecialistSpec

V = "1.0.0"


def _tool_analyze(payload: Mapping[str, Any]) -> dict[str, Any]:
    return analyze(AnalysisInput(**payload)).model_dump(mode="json")


def _tool_upstream_analyst(payload: Mapping[str, Any]) -> dict[str, Any]:
    from app.engines.symbol_analyst import AnalystInput, SeriesInput, analyze_symbol  # upstream, read-only

    inp = AnalysisInput(**payload)
    cutoff = inp.data_cutoff if inp.data_cutoff is not None else inp.primary.bars[-1].time
    bars = [b for b in inp.primary.bars if b.time <= cutoff]
    scale = S.time_scale(bars[-1].time)
    trust = {"SYNTHETIC_OR_PAPER": "SYNTHETIC", "USER_IMPORTED": "REAL_UNVERIFIED", "HISTORICAL": "REAL_VERIFIED"}[
        inp.primary.effective_trust]
    rows = [{"ts": b.time // scale, "o": b.open, "h": b.high, "l": b.low, "c": b.close, "v": b.volume or 0.0} for b in bars]
    rep = analyze_symbol(AnalystInput(symbol=inp.symbol, as_of_ts=rows[-1]["ts"],
                                      daily=SeriesInput(bars=rows, timeframe="1d", trust_class=trust, source_class="CHART_INPUT")))
    return {
        "engine_version": rep.engine_version,
        "report_digest": rep.report_digest,
        "direction": rep.mtf_agreement.get("daily", "MISSING"),
        "claims": len(rep.claims),
        "key_levels": [{"price": k.price, "kind": k.kind} for k in rep.key_levels],
        "missing_data": [m.item for m in rep.missing_data],
        "summary_en": rep.executive_summary_en,
        "summary_fa": rep.executive_summary_fa,
    }


DETERMINISTIC_TOOLS = {"analyze": _tool_analyze, "upstream_symbol_analyst": _tool_upstream_analyst}


class ChartStructureInterpreter:
    spec = SpecialistSpec("chart_structure", "Chart Structure Interpreter", "chart-interpretation", V,
                          ("analysis_input",), "chart_analysis", ("analyze",),
                          description="AI-1 grounded analyzers: structure, momentum, volatility, volume, levels, scenarios")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        return call.tools.call("analyze", call.inputs["analysis_input"].content)


class TechnicalAnalysis:
    spec = SpecialistSpec("technical_analysis", "Technical Analysis Researcher", "second-engine-ta", V,
                          ("analysis_input",), "ta_report", ("upstream_symbol_analyst",),
                          description="Independent rule engine (upstream ANALYST-1) for cross-checking")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        return call.tools.call("upstream_symbol_analyst", call.inputs["analysis_input"].content)


class QuantValidation:
    spec = SpecialistSpec("quant_validation", "Quantitative Validation Specialist", "data-and-sample-validation", V,
                          ("analysis_input",), "quant_validation", (),
                          description="Sample size, spacing gaps, zero-volume share, flat bars, drawdown")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        inp = AnalysisInput(**call.inputs["analysis_input"].content)
        cutoff = inp.data_cutoff if inp.data_cutoff is not None else inp.primary.bars[-1].time
        bars = [b for b in inp.primary.bars if b.time <= cutoff]
        diffs = [b.time - a.time for a, b in zip(bars, bars[1:])]
        typical = sorted(diffs)[len(diffs) // 2] if diffs else None
        gaps = sum(1 for d in diffs if typical and d > 1.5 * typical)
        zero_vol = sum(1 for b in bars if not b.volume) / len(bars)
        flat = sum(1 for b in bars if b.high == b.low) / len(bars)
        peak, mdd = -math.inf, 0.0
        for b in bars:
            peak = max(peak, b.close)
            mdd = max(mdd, (peak - b.close) / peak if peak > 0 else 0.0)
        flags = []
        if len(bars) < 30:
            flags.append("SMALL_SAMPLE")
        if gaps:
            flags.append("SPACING_GAPS")
        if zero_vol > 0.1:
            flags.append("VOLUME_SPARSE")
        if flat > 0.1:
            flags.append("FLAT_BARS")
        if inp.primary.effective_trust == "SYNTHETIC_OR_PAPER":
            flags.append("SYNTHETIC_DATA")
        return {"bars": len(bars), "median_spacing": typical, "spacing_gaps": gaps, "zero_volume_share": zero_vol,
                "flat_bar_share": flat, "max_drawdown": mdd, "trust": inp.primary.effective_trust, "flags": flags,
                "adequate": "SMALL_SAMPLE" not in flags and "SPACING_GAPS" not in flags}


class MarketRegime:
    spec = SpecialistSpec("market_regime", "Market Regime Analyst", "regime-context", V,
                          ("chart_analysis",), "regime", (),
                          description="Regime direction × volatility × MTF agreement, with its evidence claim")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        a = call.inputs["chart_analysis"].content
        r = a["regime"]
        return {"direction": r["direction"], "volatility": r["volatility"], "mtf_state": r["mtf"]["state"],
                "label_en": r["label_en"], "label_fa": r["label_fa"], "claim_id": r["claim_id"],
                "confidence": r["confidence"], "data_cutoff": a["data_cutoff"]}


class RiskContext:
    spec = SpecialistSpec("risk_context", "Risk Context", "risk-context", V,
                          ("chart_analysis", "quant_validation"), "risk_context", (),
                          description="Distance to scenario invalidation in ATR units; drawdown; volatility state")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        a = call.inputs["chart_analysis"].content
        q = call.inputs["quant_validation"].content
        ev = {e["id"]: e for e in a["evidence"]}
        atr = next((e["values"]["atr14"] for e in ev.values() if "atr14" in e["values"]), None)
        last = next((e["values"]["close"] for e in sorted(ev.values(), key=lambda e: e["times"][-1], reverse=True)
                     if e["kind"] == "bar"), None)
        levels = {lv["id"]: lv for lv in a["levels"]}
        dist = []
        for s in a["scenarios"]:
            lv = levels[s["invalidation_level_id"]]
            d = abs(last - lv["price"]) if last is not None else None
            dist.append({"scenario": s["id"], "direction": s["direction"], "level_id": lv["id"], "level_price": lv["price"],
                         "distance": d, "distance_atr": (d / atr) if (d is not None and atr) else None})
        flags = []
        if a["regime"]["volatility"] == "elevated":
            flags.append("ELEVATED_VOLATILITY")
        if any(x["distance_atr"] is not None and x["distance_atr"] < 0.5 for x in dist):
            flags.append("INVALIDATION_WITHIN_HALF_ATR")
        if q["max_drawdown"] > 0.2:
            flags.append("DEEP_DRAWDOWN_IN_WINDOW")
        if atr is None:
            flags.append("ATR_UNAVAILABLE")
        return {"atr14": atr, "last_close": last, "invalidation_distances": dist, "max_drawdown": q["max_drawdown"],
                "flags": flags, "note": "risk context only; no position sizing or order advice"}


class ChallengeSkeptic:
    spec = SpecialistSpec("challenge_skeptic", "Challenge / Skeptic", "adversarial-review", V,
                          ("chart_analysis", "ta_report", "regime", "risk_context", "quant_validation"), "challenge", (),
                          description="Looks for reasons the findings may be wrong; can only downgrade")

    def run(self, call: SpecialistCall) -> Mapping[str, Any]:
        a = call.inputs["chart_analysis"].content
        ta = call.inputs["ta_report"].content
        rg = call.inputs["regime"].content
        rk = call.inputs["risk_context"].content
        q = call.inputs["quant_validation"].content
        ours = {"trending_up": "BULLISH", "trending_down": "BEARISH", "range": "NEUTRAL"}.get(rg["direction"], "UNKNOWN")
        theirs = ta.get("direction", "MISSING")
        challenges = []
        if theirs in ("BULLISH", "BEARISH") and ours in ("BULLISH", "BEARISH") and theirs != ours:
            challenges.append({"code": "ENGINE_DISAGREEMENT", "detail": f"swing structure says {ours}, ANALYST-1 EMA rule says {theirs}"})
        elif theirs in ("BULLISH", "BEARISH") and ours == "NEUTRAL":
            challenges.append({"code": "ENGINE_PARTIAL_DISAGREEMENT", "detail": f"structure is range-bound, ANALYST-1 reads {theirs}"})
        if a["conflicts"]:
            challenges.append({"code": "INTERNAL_CONFLICTS", "detail": f"{len(a['conflicts'])} indicator conflict(s)",
                               "conflict_ids": [k["id"] for k in a["conflicts"]]})
        if not q["adequate"]:
            challenges.append({"code": "INADEQUATE_SAMPLE", "detail": ",".join(q["flags"])})
        if "INVALIDATION_WITHIN_HALF_ATR" in rk["flags"]:
            challenges.append({"code": "FRAGILE_SCENARIO", "detail": "an invalidation level sits within half an ATR"})
        if a["trust"] == "SYNTHETIC_OR_PAPER":
            challenges.append({"code": "SYNTHETIC_DATA", "detail": "no finding describes a real market"})
        material = [c for c in challenges if c["code"] != "SYNTHETIC_DATA"]
        return {"verdict": "contested" if material else "unchallenged", "challenges": challenges,
                "our_direction": ours, "second_engine_direction": theirs,
                "rule": "skeptic may only downgrade; it never raises confidence"}


DEFAULT_SPECIALISTS = (ChartStructureInterpreter, TechnicalAnalysis, QuantValidation, MarketRegime, RiskContext,
                       ChallengeSkeptic)


def default_registry() -> CapabilityRegistry:
    return CapabilityRegistry([cls() for cls in DEFAULT_SPECIALISTS], DETERMINISTIC_TOOLS)


def deterministic_synthesis(artifacts: Mapping[str, Any], steps: list) -> dict[str, Any]:
    """LLM-free combination of succeeded artifacts. Adds no new claims."""
    a = artifacts.get("chart_analysis")
    ch = artifacts.get("challenge")
    out: dict[str, Any] = {"authority": "DETERMINISTIC_ONLY", "sources": sorted(
        {k: v.id for k, v in artifacts.items() if v.producer != "caller"}.items())}
    if a is not None:
        c = a.content
        conf = c["regime"]["confidence"]
        if ch is not None and ch.content["verdict"] == "contested":
            conf = min(conf, 0.35)
        out.update({
            "regime_en": c["regime"]["label_en"], "regime_fa": c["regime"]["label_fa"],
            "regime_claim_id": c["regime"]["claim_id"], "confidence": conf,
            "scenarios": [{"id": s["id"], "direction": s["direction"], "invalidation_level_id": s["invalidation_level_id"],
                           "condition_en": s["condition_en"], "condition_fa": s["condition_fa"],
                           "invalidation_en": s["invalidation_en"], "invalidation_fa": s["invalidation_fa"]}
                          for s in c["scenarios"]],
            "data_cutoff": c["data_cutoff"], "trust": c["trust"],
        })
    if ch is not None:
        out["challenge_verdict"] = ch.content["verdict"]
        out["challenges"] = [x["code"] for x in ch.content["challenges"]]
    out["incomplete_steps"] = [s.step for s in steps if s.status != "succeeded"]
    out["note"] = "advisory synthesis of artifacts; awaiting human review; no action is taken"
    return out
