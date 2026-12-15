"""Explainability: composer sentences map 1:1 to contract items; why() returns grounded chains."""

from __future__ import annotations

import random
import re

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.analysis import analyze
from services.ai_brain.contracts import AnalysisInput
from services.ai_brain.explain import CONNECTIVES, MARKERS, compose, statement_of, why
from services.ai_brain.fixtures import synthetic_bars


def _inp(seed, n=220, **kw):
    return AnalysisInput(symbol="Z", timeframe="1D", primary={"timeframe": "1D", "bars": synthetic_bars(n, seed=seed)}, **kw)


def _strip(text, lang):
    for c in CONNECTIVES[lang]:
        if text.startswith(c):
            text = text[len(c):]
            break
    changed = True
    while changed:
        changed = False
        for m in MARKERS[lang].values():
            if text.startswith(m):
                text, changed = text[len(m):], True
    return text


@pytest.mark.parametrize("lang", ["fa", "en"])
def test_every_composed_sentence_maps_to_exactly_one_contract_item(lang):
    rng = random.Random(3)
    for _ in range(25):
        out = analyze(_inp(rng.randint(0, 9999), n=rng.randint(40, 300),
                           market_context=rng.choice([None, {"market": "IR_TSE", "price_limit_pct": 3}])))
        for depth in ("summary", "full"):
            doc = compose(out, lang, depth)
            sentences = [s for sec in doc["sections"] for s in sec["sentences"]]
            assert sentences and doc["sentence_count"] == len(sentences)
            for s in sentences:
                ref_text = statement_of(out, s["ref"], lang)
                assert ref_text is not None, s["ref"]
                assert _strip(s["text"], lang) == ref_text, (s["text"], ref_text)
            # the rendered text is exactly the sentences plus section titles — nothing else
            body = doc["text"]
            for sec in doc["sections"]:
                body = body.replace(f"{sec['title']}:\n" + " ".join(x["text"] for x in sec["sentences"]), "", 1)
            assert body.strip() == ""
            if depth == "full":
                refs = {s["ref"] for s in sentences}
                assert {c.id for c in out.all_claims()} <= refs, "full depth renders every claim"


def test_persian_output_uses_persian_digits_and_marks_provisional():
    out = analyze(_inp(5, market_context={"market": "IR_TSE", "price_limit_pct": 5}))
    doc = compose(out, "fa")
    sents = [s for sec in doc["sections"] for s in sec["sentences"]]
    assert any("[موقت] " in s["text"] for s in sents)
    assert any("[آموزشی] " in s["text"] for s in sents)
    from services.ai_brain.analysis.text import fa, num

    last = next(x for x in sents if x["ref"] == "fact:facts:1")["text"]
    close = out.evidence[[e.id for e in out.evidence].index(out.observed_facts[0].evidence_ids[0])].values["close"]
    assert fa(num(close)) in last and not re.search(r"[0-9]", last.replace("1D", ""))


def test_why_returns_grounded_chain_for_pattern_conflict_scenario_and_source_bars():
    rng = random.Random(11)
    checked = {"pattern": 0, "conflict": 0, "scenario": 0}
    for _ in range(30):
        inp = _inp(rng.randint(0, 9999))
        out = analyze(inp)
        targets = [("pattern", p.id) for p in out.patterns[:1]] + [("conflict", k.id) for k in out.conflicts[:1]] + \
                  [("scenario", s.id) for s in out.scenarios[:1]]
        for kind, iid in targets:
            w = why(out, iid, inp)
            assert w["all_times_within_cutoff"] and w["evidence"]
            ev_ids = {e["id"] for e in w["evidence"]}

            def walk(n):
                if isinstance(n, dict):
                    assert set(n.get("evidence_ids", [])) <= ev_ids
                    for v in n.values():
                        walk(v)
                elif isinstance(n, list):
                    for v in n:
                        walk(v)

            walk(w["chain"])
            assert all(b["time"] <= out.data_cutoff for b in w["source_bars"])
            checked[kind] += 1
        if all(checked.values()):
            break
    assert all(checked.values()), checked


def test_why_interpretation_lists_its_deterministic_support():
    out = analyze(_inp(8))
    rsi_interp = next(c for c in out.interpretations if c.analyzer == "momentum" and "RSI" in c.statement_en)
    w = why(out, rsi_interp.id)
    assert any("RSI(14) =" in s["statement_en"] for s in w["chain"]["supported_by"])


def test_api_explain_and_why():
    from services.chart_api.app import create_app

    c = TestClient(create_app(include_routers=False))
    inp = _inp(4).model_dump(mode="json")
    r = c.post("/v1/ai/explain", json={"analysis_input": inp, "lang": "both"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["fa"]["analysis_digest"] == body["en"]["analysis_digest"] == body["analysis_digest"]
    out = analyze(_inp(4))
    item = out.interpretations[0].id
    w = c.post("/v1/ai/why", json={"analysis_input": inp, "item_id": item})
    assert w.status_code == 200 and w.json()["chain"]["id"] == item
    # an already-returned output is accepted only if it re-validates against the grounding rules
    w2 = c.post("/v1/ai/why", json={"analysis": out.model_dump(mode="json"), "item_id": item})
    assert w2.status_code == 200
    tampered = out.model_dump(mode="json")
    tampered["levels"] = [dict(tampered["levels"][0], price=tampered["levels"][0]["price"] + 1)] if tampered["levels"] else []
    if tampered["levels"]:
        bad = c.post("/v1/ai/why", json={"analysis": tampered, "item_id": item})
        assert bad.status_code == 422 and bad.json()["error"]["code"] == "INVALID_INPUT"
    nf = c.post("/v1/ai/why", json={"analysis_input": inp, "item_id": "nope"})
    assert nf.status_code == 404 and nf.json()["error"]["detail"]["ai_code"] == "UNKNOWN_CLAIM"
    both = c.post("/v1/ai/why", json={"analysis_input": inp, "analysis": out.model_dump(mode="json"), "item_id": item})
    assert both.status_code == 422
