"""AI-4 governed generation lifecycle (code seam).

Every generated artefact — indicator spec, strategy spec, RSL program,
screening condition, research hypothesis, chart-analysis template — moves
through the same fixed gate sequence and can never skip one:

    generated → sandboxed → validated → evaluated → lifecycle_handoff → human_approved

* sandbox: text-only checks (size, character set, injection markers). Nothing
  is executed; generated text is never passed to ``eval``/``exec``.
* validation: a kind-specific deterministic validator from the upstream
  engine (RSL-1 compiler, UIDL-1 indicator compiler, filter DSL parser). A
  kind with no deterministic validator stops at ``awaiting_evaluator``
  (directive: hypotheses enter the lifecycle only when a suitable
  deterministic evaluator exists).
* evaluation: requires an evidence reference produced by a deterministic
  service (e.g. a backtest envelope id from Agent 4). The seam records it;
  it does not compute performance.
* lifecycle handoff: a record that the candidate may be proposed to the
  chart lifecycle registry by a human. The seam never writes to that registry.
* human approval: Governor ``approve_generation`` — named human only.

There is no transition to production and no promotion path.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from services.ai_brain.analysis.series import ensure_upstream_importable
from services.ai_brain.governor import GovernanceRefusal, Governor
from services.ai_brain.sources import scan_injection

ensure_upstream_importable()

Kind = Literal["indicator_spec", "strategy_spec", "rsl_program", "screening_condition", "research_hypothesis",
               "analysis_template"]
STAGES = ("generated", "sandboxed", "validated", "evaluated", "lifecycle_handoff", "human_approved")
MAX_TEXT = 20_000
_ALLOWED_CHARS = re.compile(r"^[\x09\x0a\x0d\x20-\x7e\u0600-\u06ff\u200c\u00a0-\u00ff]*$")


def _validate_rsl(text: str) -> dict:
    from services.ai_brain.strategy_designer import validate_rsl

    return validate_rsl(text)


def _validate_indicator(text: str) -> dict:
    from app.engines.strategy_dsl import DSLError, compile_indicator_source

    try:
        prog = compile_indicator_source(text)
    except DSLError as exc:
        return {"ok": False, "code": getattr(exc, "code", "DSL_ERROR"), "message": str(exc)}
    return {"ok": True, "plots": len(prog.plots)}


def _validate_filter(text: str) -> dict:
    from app.engines.filter_dsl import FilterError, parse_filter

    try:
        expr = parse_filter(text)
    except (FilterError, SyntaxError, ValueError) as exc:
        return {"ok": False, "code": "FILTER_INVALID", "message": str(exc)}
    return {"ok": True, "normalized": getattr(expr, "normalized", None) or getattr(expr, "expr", None)}


VALIDATORS: dict[str, Callable[[str], dict]] = {
    "rsl_program": _validate_rsl,
    "strategy_spec": _validate_rsl,  # strategy specs are expressed as RSL-1 in this product
    "indicator_spec": _validate_indicator,
    "screening_condition": _validate_filter,
}


@dataclass
class GeneratedCandidate:
    candidate_id: str
    kind: str
    text: str
    origin: str  # "template-grammar" | "llm(gated)" | "human"
    stage: str = "generated"
    blocked: str | None = None
    records: list[dict[str, Any]] = field(default_factory=list)


class GovernedGeneration:
    def __init__(self, governor: Governor) -> None:
        self.governor = governor
        self.items: dict[str, GeneratedCandidate] = {}

    def submit(self, kind: Kind, text: str, *, origin: str = "template-grammar", actor: str = "ai-brain") -> GeneratedCandidate:
        if origin.startswith("llm"):
            self.governor.require("llm_call", actor=actor)  # refused while LLM_PROVIDER_ENABLED=0
        self.governor.require("generate_candidate", actor=actor)
        cid = "gen-" + hashlib.sha256(f"{kind}|{text}".encode()).hexdigest()[:16]
        c = GeneratedCandidate(cid, kind, text, origin)
        c.records.append({"stage": "generated", "actor": actor})
        self.items[cid] = c
        return c

    def _advance(self, c: GeneratedCandidate, to: str, record: dict) -> GeneratedCandidate:
        if c.blocked:
            raise GovernanceRefusal("CANDIDATE_BLOCKED", f"{c.candidate_id} is blocked: {c.blocked}")
        if STAGES.index(to) != STAGES.index(c.stage) + 1:
            raise GovernanceRefusal("STAGE_SKIP_FORBIDDEN", f"{c.stage} → {to} skips a gate")
        c.stage = to
        c.records.append({"stage": to} | record)
        return c

    def sandbox(self, cid: str) -> GeneratedCandidate:
        c = self.items[cid]
        problems = []
        if len(c.text) > MAX_TEXT:
            problems.append("too_long")
        if not _ALLOWED_CHARS.match(c.text):
            problems.append("disallowed_characters")
        flags = scan_injection(c.text)
        if flags:
            problems.append("injection_markers")
        if problems:
            c.blocked = "sandbox:" + ",".join(problems)
            c.records.append({"stage": "sandbox_rejected", "problems": problems})
            return c
        return self._advance(c, "sandboxed", {"checks": ["length", "charset", "injection"], "executed": False})

    def validate(self, cid: str) -> GeneratedCandidate:
        c = self.items[cid]
        fn = VALIDATORS.get(c.kind)
        if fn is None:
            c.blocked = "awaiting_evaluator"
            c.records.append({"stage": "awaiting_evaluator", "reason": f"no deterministic validator for {c.kind}"})
            return c
        res = fn(c.text)
        if not res.get("ok"):
            c.blocked = "validation:" + str(res.get("code"))
            c.records.append({"stage": "validation_failed", "result": res})
            return c
        return self._advance(c, "validated", {"result": res})

    def evaluate(self, cid: str, *, evidence_ref: str, evaluator: str) -> GeneratedCandidate:
        if not evidence_ref or not evaluator:
            raise GovernanceRefusal("EVALUATION_EVIDENCE_REQUIRED", "evaluation needs a deterministic evidence reference")
        return self._advance(self.items[cid], "evaluated", {"evidence_ref": evidence_ref, "evaluator": evaluator})

    def handoff(self, cid: str) -> GeneratedCandidate:
        return self._advance(self.items[cid], "lifecycle_handoff",
                             {"note": "eligible for a human to propose to the lifecycle registry; not written by AI"})

    def approve(self, cid: str, *, actor: str, actor_kind: str, rationale: str) -> GeneratedCandidate:
        self.governor.require("approve_generation", actor=actor, actor_kind=actor_kind)
        if not rationale.strip():
            raise GovernanceRefusal("RATIONALE_REQUIRED", "approval needs a rationale")
        return self._advance(self.items[cid], "human_approved", {"actor": actor, "rationale": rationale})

    def promote(self, cid: str) -> None:
        self.governor.require("promote_strategy")  # always refused
