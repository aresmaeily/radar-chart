"""Explainability: a bilingual narrative composer and a "why" drill-down.

Composer rule: **every sentence verbalizes exactly one contract item** (claim,
scenario, conflict or uncertainty). A sentence is the item's own statement in
the requested language, optionally preceded by one connective from the closed
set :data:`CONNECTIVES` and/or one status marker from :data:`MARKERS`. It never
adds a number, a level, a cause or a recommendation of its own; the test suite
strips the allowed prefixes and requires the remainder to equal the referenced
item's statement verbatim.

Drill-down: ``why(output, item_id)`` returns the evidence chain behind any
item — the item, the claims it rests on (recursively for conflicts and
patterns), every evidence record (method, times, values, cutoff), and, when the
original input is available, the input bars those evidence records point at.
"""

from __future__ import annotations

from typing import Any, Literal

from services.ai_brain.contracts import AnalysisInput, AnalysisOutput
from services.ai_brain.versions import COMPOSER_VERSION

Lang = Literal["fa", "en"]

CONNECTIVES = {
    "en": ("In summary, ", "Meanwhile, ", "However, ", "For context, ", "Note: "),
    "fa": ("در جمع‌بندی، ", "در همین حال، ", "با این حال، ", "برای زمینه، ", "توجه: "),
}
MARKERS = {
    "en": {"provisional": "[Provisional] ", "educational": "[Educational] "},
    "fa": {"provisional": "[موقت] ", "educational": "[آموزشی] "},
}
SECTION_TITLES = {
    "summary": ("Summary", "جمع‌بندی"),
    "structure": ("Structure & trend", "ساختار و روند"),
    "momentum": ("Momentum & divergence", "مومنتوم و واگرایی"),
    "volatility": ("Volatility & volume", "نوسان و حجم"),
    "patterns": ("Chart & candlestick patterns", "الگوهای نموداری و شمعی"),
    "levels": ("Levels & scenarios", "سطوح و سناریوها"),
    "mtf": ("Multi-timeframe", "چندزمانی"),
    "market": ("Iran market context", "زمینه‌ی بازار ایران"),
    "risk": ("Risk context (educational)", "زمینه‌ی ریسک (آموزشی)"),
    "conflicts": ("Conflicts", "تعارض‌ها"),
    "uncertainty": ("Uncertainty & limits", "عدم قطعیت و محدودیت‌ها"),
}
_ANALYZER_SECTION = {
    "structure": "structure", "trend": "structure", "regime": "summary", "momentum": "momentum",
    "divergence": "momentum", "volatility": "volatility", "volume": "volatility", "patterns": "patterns",
    "candles": "patterns", "levels": "levels", "mtf": "mtf", "confluence": "mtf", "iran_context": "market",
    "risk": "risk", "facts": "summary", "inputs": "summary",
}


def _statement(item: Any, lang: Lang) -> str:
    return getattr(item, f"statement_{lang}")


def compose(out: AnalysisOutput, lang: Lang = "fa", depth: Literal["summary", "full"] = "full") -> dict[str, Any]:
    conn = CONNECTIVES[lang]
    mk = MARKERS[lang]
    sections: dict[str, list[dict[str, Any]]] = {k: [] for k in SECTION_TITLES}

    def add(section: str, ref: str, kind: str, base: str, connective: str = "", flags: tuple[str, ...] = ()) -> None:
        marker = "".join(mk[f] for f in flags)
        sections[section].append({"ref": ref, "kind": kind, "text": f"{connective}{marker}{base}",
                                  "connective": connective, "markers": list(flags), "statement": base})

    regime_id = out.regime.get("claim_id")
    claims = out.all_claims()
    by_id = {c.id: c for c in claims}
    if regime_id in by_id:
        add("summary", regime_id, "interpretation", _statement(by_id[regime_id], lang), conn[0])
    order = [c for c in out.observed_facts] + [c for c in out.interpretations if c.id != regime_id]
    if depth == "full":
        order += [c for c in out.calculated_metrics]
    else:
        order += [c for c in out.calculated_metrics if c.analyzer in ("levels", "risk", "iran_context")]
    for c in order:
        flags = tuple(f for f in ("provisional", "educational") if getattr(c, f))
        add(_ANALYZER_SECTION.get(c.analyzer, "summary"), c.id, c.category, _statement(c, lang), "", flags)
    for s in out.scenarios:
        add("levels", s.id, "scenario", f"{getattr(s, f'condition_{lang}')} {getattr(s, f'invalidation_{lang}')}",
            conn[1])
    for k in out.conflicts:
        add("conflicts", k.id, "conflict", _statement(k, lang), conn[2])
    for u in out.uncertainty:
        add("uncertainty", u.code, "uncertainty", _statement(u, lang), conn[4])
    t_idx = 0 if lang == "en" else 1
    rendered = [{"id": k, "title": SECTION_TITLES[k][t_idx], "sentences": v} for k, v in sections.items() if v]
    text = "\n\n".join(f"{s['title']}:\n" + " ".join(x["text"] for x in s["sentences"]) for s in rendered)
    return {"composer_version": COMPOSER_VERSION, "lang": lang, "depth": depth, "analysis_digest": out.output_digest,
            "data_cutoff": out.data_cutoff, "trust": out.trust, "advisory_only": True, "sections": rendered,
            "text": text, "sentence_count": sum(len(s["sentences"]) for s in rendered)}


def statement_of(out: AnalysisOutput, ref: str, lang: Lang) -> str | None:
    for c in out.all_claims():
        if c.id == ref:
            return _statement(c, lang)
    for s in out.scenarios:
        if s.id == ref:
            return f"{getattr(s, f'condition_{lang}')} {getattr(s, f'invalidation_{lang}')}"
    for k in out.conflicts:
        if k.id == ref:
            return _statement(k, lang)
    for u in out.uncertainty:
        if u.code == ref:
            return _statement(u, lang)
    return None


# --------------------------------------------------------------------------- why drill-down


class UnknownItem(KeyError):
    pass


def why(out: AnalysisOutput, item_id: str, inp: AnalysisInput | None = None, max_depth: int = 3) -> dict[str, Any]:
    ev = {e.id: e for e in out.evidence}
    claims = {c.id: c for c in out.all_claims()}
    patterns = {p.id: p for p in out.patterns}
    patterns_by_claim = {p.claim_id: p for p in out.patterns}
    levels = {lv.id: lv for lv in out.levels}
    scen = {s.id: s for s in out.scenarios}
    conf = {k.id: k for k in out.conflicts}
    unc = {u.code: u for u in out.uncertainty}

    def node(iid: str, depth: int) -> dict[str, Any]:
        if iid in claims:
            c = claims[iid]
            n = {"id": iid, "type": "claim", "category": c.category, "analyzer": c.analyzer,
                 "statement_en": c.statement_en, "statement_fa": c.statement_fa, "confidence": c.confidence,
                 "provisional": c.provisional, "educational": c.educational, "evidence_ids": c.evidence_ids}
            if iid in patterns_by_claim:
                p = patterns_by_claim[iid]
                n["pattern"] = p.model_dump(mode="json")
            # Deterministic support: metric/fact claims whose evidence is a subset of this claim's evidence.
            if c.category == "interpretation" and depth < max_depth:
                sup = [o.id for o in claims.values() if o.id != iid and o.category != "interpretation"
                       and set(o.evidence_ids) <= set(c.evidence_ids)]
                n["supported_by"] = [node(s, depth + 1) for s in sup]
            return n
        if iid in patterns:
            return node(patterns[iid].claim_id, depth) | {"pattern_id": iid}
        if iid in levels:
            lv = levels[iid]
            return {"id": iid, "type": "level", "side": lv.side, "price": lv.price, "method": lv.method,
                    "touches": lv.touches, "evidence_ids": lv.evidence_ids}
        if iid in scen:
            s = scen[iid]
            return {"id": iid, "type": "scenario", "direction": s.direction, "confidence": s.confidence,
                    "condition_en": s.condition_en, "condition_fa": s.condition_fa,
                    "invalidation_en": s.invalidation_en, "invalidation_fa": s.invalidation_fa,
                    "evidence_ids": s.evidence_ids,
                    "invalidation_level": node(s.invalidation_level_id, depth + 1)}
        if iid in conf:
            k = conf[iid]
            return {"id": iid, "type": "conflict", "code": k.code, "statement_en": k.statement_en,
                    "statement_fa": k.statement_fa, "evidence_ids": k.evidence_ids,
                    "sides": [node(c, depth + 1) for c in k.claim_ids] if depth < max_depth else k.claim_ids}
        if iid in unc:
            u = unc[iid]
            return {"id": iid, "type": "uncertainty", "statement_en": u.statement_en, "statement_fa": u.statement_fa,
                    "evidence_ids": u.evidence_ids}
        raise UnknownItem(iid)

    root = node(item_id, 0)
    used: list[str] = []

    def collect(n: Any) -> None:
        if isinstance(n, dict):
            for e in n.get("evidence_ids", []):
                if e not in used:
                    used.append(e)
            for v in n.values():
                collect(v)
        elif isinstance(n, list):
            for v in n:
                collect(v)

    collect(root)
    evidence = [ev[e].model_dump(mode="json") for e in used if e in ev]
    times = sorted({t for e in evidence for t in e["times"]})
    source_bars: list[dict] = []
    if inp is not None:
        windows = [inp.primary, *inp.higher_timeframes]
        tfs = {e["timeframe"] for e in evidence}
        for w in windows:
            if w.timeframe in tfs or w is inp.primary:
                source_bars += [dict(b.model_dump(), timeframe=w.timeframe) for b in w.bars
                                if b.time in times and b.time <= out.data_cutoff]
    return {"item_id": item_id, "analysis_digest": out.output_digest, "data_cutoff": out.data_cutoff,
            "trust": out.trust, "chain": root, "evidence": evidence, "evidence_times": times,
            "source_bars": source_bars, "all_times_within_cutoff": all(t <= out.data_cutoff for t in times)}
