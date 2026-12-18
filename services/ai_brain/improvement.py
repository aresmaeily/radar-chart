"""AI-7 continuous learning & product intelligence: improvement-proposal schema.

A proposal is advisory. It must carry baseline, evidence, expected impact,
uncertainty, cost, risk, evaluation design and rollback plan (directive E8);
the model refuses construction otherwise. The only state changes are
``proposed → accepted_for_evaluation | rejected``, and only a named human may
make them (Governor ``decide_improvement``). There is no apply/deploy method;
``apply`` exists only to be refused (``mutate_production``).

``propose_from_calibration`` is the one deterministic generator wired today:
it turns a matured-prediction calibration report (AI-3) into a proposal when
the evidence crosses explicit thresholds, and otherwise returns None.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from services.ai_brain.governor import GovernanceRefusal, Governor

Area = Literal["chart_usability", "performance", "data_trust", "indicator_quality", "strategy_quality",
               "ai_analysis_quality", "research_reproducibility", "reliability", "security", "platform",
               "prediction_calibration"]


class ImprovementProposal(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    proposal_id: str = ""
    area: Area
    title: str = Field(min_length=5, max_length=200)
    baseline: dict[str, Any] = Field(min_length=1)
    evidence: list[str] = Field(min_length=1, description="episode / artifact / test-run references")
    expected_impact: str = Field(min_length=5)
    uncertainty: str = Field(min_length=5)
    cost: str = Field(min_length=3)
    risk: str = Field(min_length=3)
    evaluation_design: str = Field(min_length=10)
    rollback_plan: str = Field(min_length=10)
    status: Literal["proposed", "accepted_for_evaluation", "rejected"] = "proposed"
    decided_by: str | None = None
    automated_change: Literal[False] = False

    def with_id(self) -> "ImprovementProposal":
        body = self.model_dump(exclude={"proposal_id", "status", "decided_by"})
        pid = "imp-" + hashlib.sha256(json.dumps(body, sort_keys=True, default=str).encode()).hexdigest()[:16]
        return self.model_copy(update={"proposal_id": pid})


class ProposalBook:
    def __init__(self, governor: Governor) -> None:
        self.governor = governor
        self.items: dict[str, ImprovementProposal] = {}

    def add(self, p: ImprovementProposal) -> ImprovementProposal:
        self.governor.require("propose_improvement")
        p = p.with_id()
        self.items.setdefault(p.proposal_id, p)
        return self.items[p.proposal_id]

    def decide(self, pid: str, decision: Literal["accepted_for_evaluation", "rejected"], *, actor: str,
               actor_kind: str) -> ImprovementProposal:
        self.governor.require("decide_improvement", actor=actor, actor_kind=actor_kind)
        p = self.items[pid]
        if p.status != "proposed":
            raise GovernanceRefusal("ALREADY_DECIDED", pid)
        self.items[pid] = p.model_copy(update={"status": decision, "decided_by": actor})
        return self.items[pid]

    def apply(self, pid: str) -> None:
        self.governor.require("mutate_production")  # always refused


def propose_from_calibration(cal: dict[str, Any], *, min_scored: int = 10, max_brier: float = 0.25,
                             evidence: list[str] | None = None) -> ImprovementProposal | None:
    if not cal.get("scored") or cal["scored"] < min_scored or cal.get("brier") is None:
        return None
    worse = cal.get("drift") and cal["drift"]["delta"] > 0.05
    if cal["brier"] <= max_brier and not worse:
        return None
    return ImprovementProposal(
        area="prediction_calibration",
        title="Recalibrate interpretation confidence bands",
        baseline={"brier": cal["brier"], "hit_rate": cal["hit_rate"], "scored": cal["scored"], "as_of": cal["as_of"]},
        evidence=evidence or [f"calibration@{cal['as_of']}"],
        expected_impact="Brier score at or below 0.25 on the next matured cohort",
        uncertainty=f"based on {cal['scored']} matured predictions; small-sample variance is material",
        cost="analyst review + one offline re-evaluation run",
        risk="over-fitting confidence to a single regime",
        evaluation_design="pre-register the new bands, evaluate only on predictions registered after the change, "
                          "compare Brier with a two-sided bootstrap interval",
        rollback_plan="keep the current band table versioned; revert NARRATIVE/analyzer version on regression",
    )
