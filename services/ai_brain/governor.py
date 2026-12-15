"""Thin Governor: authorization, run identity, provenance, budgets, kill switch.

Directive A2: the Governor controls authorization, transition policy, run
identity, provenance, budgets, quotas and audit integration. It does NOT
compute anything financial and does not duplicate the lifecycle guards in
``services/chart_api/lifecycle.py``.

What it guarantees:

* **Immutable run identity.** ``RunProvenance`` is frozen; ``run_id`` is minted
  once and every trace event, artifact and memory record carries it.
* **Budgets are ceilings the run cannot raise.** ``Budget`` is frozen and is
  checked against the policy ceilings at mint time. There is no method that
  increases a budget (budget self-modification is a forbidden action).
* **Cancellation and kill switch.** A per-run cancellation token and a
  process-wide kill switch, both checked before every step.
* **Gate refusals.** Actions behind a closed gate (LLM call, real-data AI-2,
  scheduler, external notification, live data) are refused with a specific
  code; actions that no gate can open (orders, promotion, production
  mutation, self-spawning, permission or budget escalation) are always refused.
"""

from __future__ import annotations

import hashlib
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from services.ai_brain.versions import (
    ANALYZER_VERSION,
    CONTRACT_VERSION,
    MODEL_VERSION_DETERMINISTIC,
    ORCHESTRATOR_VERSION,
    POLICY_VERSION,
    PROMPT_VERSION_DETERMINISTIC,
)
from services.chart_api.governance import Gates

# --------------------------------------------------------------------------- errors


class GovernanceRefusal(RuntimeError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class BudgetExceeded(GovernanceRefusal):
    pass


class RunCancelled(GovernanceRefusal):
    pass


class KillSwitchEngaged(GovernanceRefusal):
    pass


# --------------------------------------------------------------------------- policy

POLICY_CEILINGS = {
    "max_specialist_calls": 32,
    "max_wall_seconds": 120.0,
    "max_iterations": 10,
    "max_parallel": 4,
    "max_depth": 2,
    "max_specialists": 12,
}

# Actions no gate can open in this product (directive A4).
ALWAYS_FORBIDDEN = {
    "place_order": "BROKER_ORDERS_FORBIDDEN",
    "promote_strategy": "AUTOMATIC_PROMOTION_FORBIDDEN",
    "mutate_production": "PRODUCTION_MUTATION_FORBIDDEN",
    "spawn_agent": "SELF_SPAWNING_FORBIDDEN",
    "modify_budget": "BUDGET_SELF_MODIFICATION_FORBIDDEN",
    "escalate_permission": "PERMISSION_ESCALATION_FORBIDDEN",
    "open_gate": "GATE_CHANGE_IS_OWNER_ONLY",
    "release": "AUTOMATIC_RELEASE_FORBIDDEN",
    "execute_generated_code": "EVAL_EXEC_FORBIDDEN",
}

# Actions behind a governance gate: (gate attribute, refusal code).
GATED = {
    "llm_call": ("llm_provider", "LLM_PROVIDER_DISABLED"),
    "ai2_real_data_run": ("ai2_enabled", "AI2_DISABLED_G2_NOT_PASSED"),
    "scheduler_start": ("scheduler_enabled", "SCHEDULER_DISABLED"),
    "external_notification": ("external_notifications", "EXTERNAL_NOTIFICATIONS_DISABLED"),
    "live_market_data": ("live_market_data", "LIVE_MARKET_DATA_DISABLED"),
    "external_fetch": ("live_market_data", "EXTERNAL_FETCH_DISABLED"),
}

# Actions the brain may take on its own authority (all advisory / local).
ALLOWED = {
    "deterministic_analysis",
    "orchestrate_specialists",
    "synthetic_dry_run",
    "append_episode",
    "register_prediction",
    "record_outcome",
    "propose_semantic_lesson",
    "design_strategy_candidate",
    "validate_rsl",
    "propose_improvement",
    "register_source",
    "generate_candidate",
    "monitor_dry_run",
    "research_loop_dry_run",
}

# Actions that are legitimate only with a named human actor.
HUMAN_ONLY = {"approve_candidate", "curate_semantic_lesson", "release_kill_switch", "reject_candidate",
              "verify_external_fact", "resolve_fact_conflict", "decide_improvement", "approve_generation"}


@dataclass(frozen=True)
class Decision:
    action: str
    allowed: bool
    code: str
    reason: str
    actor: str
    run_id: str | None = None


@dataclass(frozen=True)
class Budget:
    max_specialist_calls: int = 12
    max_wall_seconds: float = 30.0
    max_iterations: int = 3
    max_parallel: int = 3
    max_depth: int = 2

    def violations(self) -> list[str]:
        bad = []
        for name in ("max_specialist_calls", "max_wall_seconds", "max_iterations", "max_parallel", "max_depth"):
            v = getattr(self, name)
            if v <= 0:
                bad.append(f"{name} must be positive")
            elif v > POLICY_CEILINGS[name]:
                bad.append(f"{name}={v} exceeds policy ceiling {POLICY_CEILINGS[name]}")
        return bad


class KillSwitch:
    """Process-wide stop. Engaging is open to anyone; releasing needs a human."""

    def __init__(self) -> None:
        self._event = threading.Event()
        self.history: list[dict[str, Any]] = []

    @property
    def engaged(self) -> bool:
        return self._event.is_set()

    def engage(self, actor: str, reason: str = "") -> None:
        self._event.set()
        self.history.append({"op": "engage", "actor": actor, "reason": reason})

    def release(self, actor: str, actor_kind: str) -> None:
        if actor_kind != "human" or not actor:
            raise GovernanceRefusal("HUMAN_ONLY", "only a named human may release the kill switch")
        self._event.clear()
        self.history.append({"op": "release", "actor": actor})


KILL_SWITCH = KillSwitch()


def code_version() -> str:
    """Content hash of the brain's own source (stable without git)."""
    root = Path(__file__).resolve().parent
    h = hashlib.sha256()
    for p in sorted(root.rglob("*.py")):
        h.update(p.relative_to(root).as_posix().encode())
        h.update(p.read_bytes())
    return "sha256:" + h.hexdigest()[:16]


def dataset_version(payload: Any) -> str:
    import json

    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode()
    return "sha256:" + hashlib.sha256(raw).hexdigest()


@dataclass(frozen=True)
class RunProvenance:
    run_id: str
    parent_run_id: str | None
    purpose: str
    actor: str
    created_at: float
    dataset_version: str
    data_trust: str
    data_cutoff: int | None
    code_version: str
    contract_version: str = CONTRACT_VERSION
    analyzer_version: str = ANALYZER_VERSION
    orchestrator_version: str = ORCHESTRATOR_VERSION
    policy_version: str = POLICY_VERSION
    model_version: str = MODEL_VERSION_DETERMINISTIC
    prompt_version: str = PROMPT_VERSION_DETERMINISTIC
    evaluation_version: str = "deterministic-checks/1.0.0"
    gates: tuple[tuple[str, bool], ...] = ()
    execution_class: str = "SYNTHETIC_OR_PAPER_DRY_RUN"

    def as_dict(self) -> dict[str, Any]:
        d = dict(self.__dict__)
        d["gates"] = dict(self.gates)
        return d


@dataclass
class TraceEvent:
    seq: int
    run_id: str
    kind: str
    step: str | None
    t: float
    detail: dict[str, Any] = field(default_factory=dict)


class RunContext:
    """The one canonical execution state of a governed run.

    Mutable counters live here; identity (``provenance``) and limits
    (``budget``) are frozen objects the run cannot replace.
    """

    def __init__(self, provenance: RunProvenance, budget: Budget, kill_switch: KillSwitch,
                 clock: Callable[[], float]) -> None:
        object.__setattr__(self, "_frozen_keys", {"provenance", "budget"})
        self.provenance = provenance
        self.budget = budget
        self._kill = kill_switch
        self._clock = clock
        self._started = clock()
        self._cancel = threading.Event()
        self._lock = threading.Lock()
        self.calls_used = 0
        self.iterations_used = 0
        self.trace: list[TraceEvent] = []
        self.status = "running"

    def __setattr__(self, key: str, value: Any) -> None:
        if key in self.__dict__.get("_frozen_keys", set()) and key in self.__dict__:
            raise GovernanceRefusal("RUN_IDENTITY_IMMUTABLE", f"{key} of a run cannot be replaced")
        object.__setattr__(self, key, value)

    @property
    def run_id(self) -> str:
        return self.provenance.run_id

    def elapsed(self) -> float:
        return self._clock() - self._started

    def cancel(self, reason: str = "") -> None:
        self._cancel.set()
        self.emit("cancel_requested", None, reason=reason)

    @property
    def cancelled(self) -> bool:
        return self._cancel.is_set()

    def emit(self, kind: str, step: str | None, **detail: Any) -> None:
        with self._lock:
            self.trace.append(TraceEvent(len(self.trace) + 1, self.run_id, kind, step, round(self.elapsed(), 6), detail))

    def check(self) -> None:
        """Raise if the run must stop. Called before every step and tool use."""
        if self._kill.engaged:
            raise KillSwitchEngaged("KILL_SWITCH_ENGAGED", "kill switch is engaged")
        if self._cancel.is_set():
            raise RunCancelled("RUN_CANCELLED", "run was cancelled")
        if self.elapsed() > self.budget.max_wall_seconds:
            raise BudgetExceeded("TIME_BUDGET_EXHAUSTED", f"wall budget {self.budget.max_wall_seconds}s exhausted")

    def charge_call(self) -> None:
        with self._lock:
            if self.calls_used >= self.budget.max_specialist_calls:
                raise BudgetExceeded("CALL_BUDGET_EXHAUSTED",
                                     f"specialist call budget {self.budget.max_specialist_calls} exhausted")
            self.calls_used += 1

    def charge_iteration(self) -> None:
        with self._lock:
            if self.iterations_used >= self.budget.max_iterations:
                raise BudgetExceeded("ITERATION_BUDGET_EXHAUSTED",
                                     f"iteration budget {self.budget.max_iterations} exhausted")
            self.iterations_used += 1


class Governor:
    def __init__(self, gates: Gates | None = None, kill_switch: KillSwitch | None = None,
                 clock: Callable[[], float] = time.monotonic, wall: Callable[[], float] = time.time) -> None:
        self.gates = gates if gates is not None else Gates.from_env()
        self.kill_switch = kill_switch if kill_switch is not None else KILL_SWITCH
        self.clock = clock
        self.wall = wall
        self.audit: list[Decision] = []

    def authorize(self, action: str, *, actor: str = "ai-brain", actor_kind: str = "machine",
                  run_id: str | None = None) -> Decision:
        if action in ALWAYS_FORBIDDEN:
            d = Decision(action, False, ALWAYS_FORBIDDEN[action], "forbidden by directive A4; no gate opens it", actor, run_id)
        elif action in GATED:
            attr, code = GATED[action]
            if not getattr(self.gates, attr):
                d = Decision(action, False, code, f"governance gate closed ({attr}=0)", actor, run_id)
            else:
                # Even an open gate needs an owner-approved provider/runtime; none is wired.
                d = Decision(action, False, code.replace("DISABLED", "NOT_PROVISIONED").replace(
                    "_G2_NOT_PASSED", "_NOT_PROVISIONED"), "gate open but no approved runtime is provisioned", actor, run_id)
        elif action in HUMAN_ONLY:
            ok = actor_kind == "human" and bool(actor) and actor != "ai-brain"
            d = Decision(action, ok, "OK" if ok else "HUMAN_APPROVAL_REQUIRED",
                         "human decision recorded" if ok else "only a named human may do this", actor, run_id)
        elif action in ALLOWED:
            if self.kill_switch.engaged:
                d = Decision(action, False, "KILL_SWITCH_ENGAGED", "kill switch is engaged", actor, run_id)
            else:
                d = Decision(action, True, "OK", "advisory/local action within policy", actor, run_id)
        else:
            d = Decision(action, False, "UNKNOWN_ACTION_DENIED", "not in the policy table (default deny)", actor, run_id)
        self.audit.append(d)
        return d

    def require(self, action: str, **kw: Any) -> Decision:
        d = self.authorize(action, **kw)
        if not d.allowed:
            raise GovernanceRefusal(d.code, f"{action} refused: {d.reason}")
        return d

    def mint_run(self, *, purpose: str, actor: str, budget: Budget | None = None, dataset: Any = None,
                 data_trust: str = "SYNTHETIC_OR_PAPER", data_cutoff: int | None = None,
                 parent_run_id: str | None = None, action: str = "orchestrate_specialists") -> RunContext:
        self.require(action, actor=actor)
        budget = budget or Budget()
        problems = budget.violations()
        if problems:
            self.audit.append(Decision("mint_run", False, "BUDGET_ABOVE_CEILING", "; ".join(problems), actor))
            raise GovernanceRefusal("BUDGET_ABOVE_CEILING", "; ".join(problems))
        if data_trust not in ("SYNTHETIC_OR_PAPER", "USER_IMPORTED", "HISTORICAL"):
            raise GovernanceRefusal("UNKNOWN_TRUST", data_trust)
        prov = RunProvenance(
            run_id="run-" + uuid.uuid4().hex,
            parent_run_id=parent_run_id,
            purpose=purpose,
            actor=actor,
            created_at=self.wall(),
            dataset_version=dataset_version(dataset),
            data_trust=data_trust,
            data_cutoff=data_cutoff,
            code_version=code_version(),
            gates=tuple(sorted(self.gates.as_dict().items())),
        )
        ctx = RunContext(prov, budget, self.kill_switch, self.clock)
        ctx.emit("run_minted", None, purpose=purpose, policy=POLICY_VERSION)
        return ctx
