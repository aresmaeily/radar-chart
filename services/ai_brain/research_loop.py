"""Governed research loop (D17 / E2), synthetic dry-run mode.

    Question/Hypothesis → Strategy design (D16 designer, RSL-1 validated by the
    upstream compiler) → Deterministic evaluation via BacktestHook (Agent 4) →
    Challenge (Skeptic) → Comparison → Learning (memory + prediction
    registration + proposed lesson) → Next hypothesis (bounded)

Guarantees:

* One immutable run identity (Governor ``mint_run``) on every artifact, episode
  and prediction; provenance records dataset/code/contract/policy versions.
* Budgets are ceilings: iterations, backtests (hook calls) and wall time; the
  kill switch and cancellation are checked before every stage. Exhaustion
  stops the loop with partial, clearly labelled results.
* Real-data runs are refused while ``AI2_ENABLED=0`` (G2 not passed). The
  loop only ever asks the hook for ``data_mode="synthetic"`` and downgrades
  any trust a hook claims to ``SYNTHETIC_OR_PAPER``.
* Duplicate detection: an identical RSL digest already researched is not
  re-run unless ``force``.
* Independent reproduction: a variant that survives the challenge is
  re-submitted once with the same seed and must reproduce the same
  dataset hash and metrics, otherwise it is marked not reproduced.
* Learning never changes production behaviour: lessons are *proposed* and need
  human curation; predictions are registered before any outcome exists.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Callable

from services.ai_brain.governor import Budget, GovernanceRefusal, Governor
from services.ai_brain.skeptic import critique
from services.ai_brain.versions import RESEARCH_LOOP_VERSION

RESEARCH_CEILINGS = {"max_iterations": 5, "max_backtests": 8, "max_wall_seconds": 60.0, "horizon_days": 365}
SURVIVE_CONFIDENCE = 0.55
INCONCLUSIVE_CONFIDENCE = 0.50


@dataclass(frozen=True)
class ResearchBudget:
    max_iterations: int = 2
    max_backtests: int = 4
    max_wall_seconds: float = 30.0

    def violations(self) -> list[str]:
        bad = []
        for k in ("max_iterations", "max_backtests", "max_wall_seconds"):
            v = getattr(self, k)
            if v <= 0:
                bad.append(f"{k} must be positive")
            elif v > RESEARCH_CEILINGS[k]:
                bad.append(f"{k}={v} exceeds research ceiling {RESEARCH_CEILINGS[k]}")
        return bad


# --------------------------------------------------------------------------- next-hypothesis generator


def next_hypotheses(h: dict[str, Any], challenge: dict[str, Any]) -> list[dict[str, Any]]:
    """Deterministic variants motivated by the challenge findings (never by the result's P&L)."""
    codes = {f["code"] for f in challenge["findings"]}
    out: list[dict[str, Any]] = []
    if codes & {"TOO_FEW_TRADES", "FEW_TRADES"}:
        relaxed = {**h, "entry": []}
        changed = False
        for c in h["entry"]:
            c = dict(c)
            if c["type"] == "rsi" and c["op"] == "<" and c["level"] < 45:
                c["level"], changed = min(45, c["level"] + 5), True
            elif c["type"] == "rsi" and c["op"] == ">" and c["level"] > 55:
                c["level"], changed = max(55, c["level"] - 5), True
            elif c["type"] == "breakout" and c["n"] > 10:
                c["n"], changed = max(10, c["n"] // 2), True
            elif c["type"] == "ma_cross" and c["fast"] > 4:
                c["fast"], c["slow"], changed = max(2, c["fast"] // 2), max(4, c["slow"] // 2), True
            relaxed["entry"].append(c)
        if not changed and len(h["entry"]) > 1:
            relaxed["entry"] = h["entry"][:-1]
            changed = True
        if changed:
            out.append({"hypothesis": relaxed, "rationale": "relax entry to raise the trade count (too few trades)"})
    if codes & {"OOS_DEGRADATION", "OVERFITTING_RISK", "OVERFITTING_MULTIPLE_TESTING"} and len(h["entry"]) > 1:
        out.append({"hypothesis": {**h, "entry": h["entry"][:1]},
                    "rationale": "simplify: drop conditions to reduce overfitting / OOS degradation"})
    return out


# --------------------------------------------------------------------------- loop


class ResearchLoop:
    def __init__(self, governor: Governor, memory, designer, hook_info: dict[str, Any] | None = None,
                 clock: Callable[[], float] = time.time) -> None:
        self.governor = governor
        self.memory = memory
        self.designer = designer
        self.hook_info = hook_info or {"hook": type(designer.hook).__name__}
        self.clock = clock

    def run(self, text: str, *, answers: dict[str, str] | None = None, actor: str = "chart-ui",
            budget: ResearchBudget | None = None, data_mode: str = "synthetic", horizon_days: int = 30,
            force: bool = False) -> dict[str, Any]:
        budget = budget or ResearchBudget()
        if data_mode != "synthetic":
            # Real-data AI-2 execution stays behind G2 (AI2_ENABLED=0).
            self.governor.require("ai2_real_data_run", actor=actor)
        problems = budget.violations()
        if not 0 < horizon_days <= RESEARCH_CEILINGS["horizon_days"]:
            problems.append(f"horizon_days must be in (0, {RESEARCH_CEILINGS['horizon_days']}]")
        if problems:
            raise GovernanceRefusal("RESEARCH_BUDGET_ABOVE_CEILING", "; ".join(problems))
        ctx = self.governor.mint_run(
            purpose="research-loop-dry-run", actor=actor, action="research_loop_dry_run",
            budget=Budget(max_specialist_calls=budget.max_backtests, max_wall_seconds=budget.max_wall_seconds,
                          max_iterations=budget.max_iterations, max_parallel=1, max_depth=1),
            dataset={"data_mode": data_mode, "request": text, "answers": answers or {}}, data_trust="SYNTHETIC_OR_PAPER")
        out: dict[str, Any] = {"loop_version": RESEARCH_LOOP_VERSION, "run_id": ctx.run_id,
                               "provenance": ctx.provenance.as_dict(), "data_mode": data_mode, "advisory_only": True,
                               "backtest_hook": self.hook_info, "iterations": [], "status": "running",
                               "approval_state": "awaiting_human_review", "horizon_days": horizon_days,
                               "budget": budget.__dict__}
        stop = None
        try:
            ctx.check()
            ctx.emit("stage", "design")
            first = self.designer.design(text, answers=answers, actor=actor)
            if first["state"] == "needs_clarification":
                out.update(status="needs_clarification", clarifications=first["clarifications"])
                return self._finish(ctx, out)
            if first["state"] != "candidate":
                out.update(status="design_failed", design=first)
                return self._finish(ctx, out)
            queue = [{"candidate": first, "rationale": "initial hypothesis"}]
            tested = 0
            while queue:
                item = queue.pop(0)
                ctx.check()
                try:
                    ctx.charge_iteration()
                except GovernanceRefusal as exc:
                    stop = exc.code
                    out["unexplored"] = [q["rationale"] for q in [item, *queue]]
                    break
                cand = item["candidate"]
                rec = {"candidate_id": cand["candidate_id"], "rationale": item["rationale"],
                       "hypothesis": cand["hypothesis"], "rsl": cand["rsl"],
                       "source_digest": cand["validation"].get("source_digest"), "duplicate_of": cand.get("duplicate_of")}
                prior = self._prior_research(rec["source_digest"])
                if prior and not force:
                    rec.update(skipped="DUPLICATE_RESEARCH", duplicate_of_episode=prior["episode_id"])
                    out["iterations"].append(rec)
                    continue
                ctx.check()
                ctx.charge_call()
                ctx.emit("stage", "backtest", candidate=cand["candidate_id"])
                cand = self.designer.request_backtest(cand["candidate_id"], actor="research-loop", run_id=ctx.run_id)
                bt = dict(cand["backtest"])
                if bt.get("trust") != "SYNTHETIC_OR_PAPER":
                    bt["trust_note"] = f"hook claimed {bt.get('trust')}; downgraded (synthetic data_mode)"
                    bt["trust"] = "SYNTHETIC_OR_PAPER"
                tested += 1
                ctx.emit("stage", "challenge", candidate=cand["candidate_id"])
                ch = critique(bt, rsl=cand["rsl"], variants_in_loop=tested, data_mode=data_mode)
                rec.update(backtest=bt, challenge=ch)
                if ch["verdict"] == "survives_challenge":
                    rec["reproduction"] = self._reproduce(ctx, cand, bt)
                    if not rec["reproduction"].get("reproduced"):
                        ch["verdict"] = "inconclusive"
                        ch["findings"].append({"code": "NOT_REPRODUCED", "severity": "warn",
                                               "statement_en": "Independent re-run did not reproduce the result.",
                                               "statement_fa": "اجرای مستقل دوباره نتیجه را بازتولید نکرد.",
                                               "evidence_keys": ["dataset_hash", "metrics"], "values": {}})
                rec["challenge_episode"] = self._append("challenge_report", {
                    "candidate_id": cand["candidate_id"], "source_digest": rec["source_digest"],
                    "backtest": {k: bt.get(k) for k in ("status", "envelope_id", "dataset_hash", "trust", "metrics")},
                    "challenge": ch}, ctx.run_id)
                if ch["verdict"] == "rejected":
                    rec["failed_hypothesis_episode"] = self._append("failed_hypothesis", {
                        "candidate_id": cand["candidate_id"], "statement_en": cand["hypothesis"]["statement_en"],
                        "blocking": ch["blocking"]}, ctx.run_id)
                out["iterations"].append(rec)
                if ch["verdict"] != "survives_challenge":
                    for nh in next_hypotheses(cand["hypothesis"], ch):
                        v = self.designer.design_structured(nh["hypothesis"], actor="research-loop",
                                                            parent_id=cand["candidate_id"], rationale=nh["rationale"])
                        if v["state"] == "candidate":
                            queue.append({"candidate": v, "rationale": nh["rationale"]})
                        else:
                            out.setdefault("variant_design_failures", []).append(
                                {"rationale": nh["rationale"], "state": v["state"]})
            out["next_hypotheses"] = [q["rationale"] for q in queue]
        except GovernanceRefusal as exc:
            stop = exc.code
        out["status"] = "completed" if stop is None else ("budget_exhausted" if "BUDGET" in stop else "stopped")
        if stop:
            out["stop_code"] = stop
        return self._finish(ctx, out)

    # ------------------------------------------------------------------ helpers

    def _prior_research(self, digest: str | None) -> dict | None:
        if not digest or self.memory is None:
            return None
        for ep in self.memory.search(kind="challenge_report", text=digest, limit=5):
            if ep["payload"].get("source_digest") == digest and ep["payload"]["backtest"].get("status") == "completed":
                return ep
        return None

    def _reproduce(self, ctx, cand: dict, bt: dict) -> dict[str, Any]:
        try:
            ctx.check()
            ctx.charge_call()
        except GovernanceRefusal as exc:
            return {"reproduced": False, "reason": exc.code}
        from services.ai_brain.backtest_hooks import normalize_result

        try:
            r = normalize_result(self.designer.hook.submit(self._req(cand, ctx.run_id))).__dict__
        except Exception as exc:
            return {"reproduced": False, "reason": f"hook error: {type(exc).__name__}"}
        same = r.get("status") == "completed" and r.get("dataset_hash") == bt.get("dataset_hash") and \
            r.get("metrics") == bt.get("metrics")
        return {"reproduced": bool(same), "envelope_id": r.get("envelope_id"), "dataset_hash": r.get("dataset_hash")}

    @staticmethod
    def _req(cand: dict, run_id: str):
        from services.ai_brain.strategy_designer import BacktestHookRequest

        return BacktestHookRequest(cand["candidate_id"], cand["rsl"], cand["validation"]["source_digest"],
                                   cand["validation"]["dsl_version"], cand["hypothesis"]["timeframe"],
                                   dict(cand["hypothesis"]["risk"]), run_id=run_id)

    def _append(self, kind: str, payload: dict, run_id: str) -> str | None:
        if self.memory is None:
            return None
        return self.memory.append(kind, payload, run_id=run_id, actor="ai-brain")["episode_id"]

    def _finish(self, ctx, out: dict[str, Any]) -> dict[str, Any]:
        tested = [r for r in out["iterations"] if "challenge" in r]
        rank = {"survives_challenge": 0, "inconclusive": 1, "rejected": 2}
        best = min(tested, key=lambda r: (rank[r["challenge"]["verdict"]], len(r["challenge"]["findings"])), default=None)
        out["comparison"] = [{"candidate_id": r["candidate_id"], "verdict": r["challenge"]["verdict"],
                              "blocking": r["challenge"]["blocking"], "rationale": r["rationale"]} for r in tested]
        out["best_candidate_id"] = best["candidate_id"] if best else None
        out["trace"] = [e.__dict__ for e in ctx.trace]
        try:
            out["episode_id"] = self._append("research_loop", {
                "run_id": ctx.run_id, "status": out["status"], "provenance": out["provenance"],
                "comparison": out["comparison"], "best_candidate_id": out["best_candidate_id"],
                "backtest_hook": out["backtest_hook"]}, ctx.run_id)
            if best and best["challenge"]["verdict"] != "rejected" and best["backtest"].get("status") == "completed":
                now = float(self.memory.clock()) if self.memory is not None else self.clock()
                conf = SURVIVE_CONFIDENCE if best["challenge"]["verdict"] == "survives_challenge" else INCONCLUSIVE_CONFIDENCE
                hd = int(out.get("horizon_days", 30))
                ev = [x for x in (best.get("challenge_episode"), best["backtest"].get("envelope_id")) if x]
                out["prediction"] = self.memory.register_prediction(
                    subject=f"research:{(best['source_digest'] or '')[:12]}",
                    hypothesis=best["hypothesis"]["statement_en"] + " — forward paper return over the horizon > 0",
                    expected_direction="up", confidence=conf, evidence_ids=ev or [out["episode_id"]],
                    evidence_cutoff=now, dataset_version=best["backtest"].get("dataset_hash") or "synthetic",
                    horizon_end=now + hd * 86400, run_id=ctx.run_id) if self.memory is not None else None
            rejected = [r for r in tested if r["challenge"]["verdict"] == "rejected" and r.get("failed_hypothesis_episode")]
            if rejected and self.memory is not None:
                r = rejected[0]
                out["lesson_proposal"] = self.memory.propose_lesson(
                    f"Hypothesis rejected by challenge ({', '.join(r['challenge']['blocking'])}): "
                    f"{r['hypothesis']['statement_en']}", scope="research-loop/synthetic",
                    evidence_episode_ids=[r["failed_hypothesis_episode"]])
        except GovernanceRefusal as exc:  # kill switch engaged mid-run: result returned, not persisted
            out["persisted"] = {"recorded": False, "code": exc.code}
        return out
