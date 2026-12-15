"""Central Orchestrator (AI-MA) with bounded specialists as agent-as-tool.

Design (directive E3), and why it is a product-layer implementation rather
than a reuse of upstream ``app/services/multi_agent_runtime.py``: that runtime
depends on ``app.domain.multi_agent`` / ``multi_agent_failure_model``, which
are not part of the checksummed import under ``upstream/shekar-saham``, and
``services/chart_api/app.py`` lists ``app.services.multi_agent_runtime`` in
``FORBIDDEN_MODULES``. The rules are carried over 1:1 (waves, bounded
parallelism, artifact-first results, one trace fabric, failure isolation,
deterministic synthesis); see docs/ai/AI_BRAIN_ARCHITECTURE.md §Reuse.

* One orchestrator, max two levels: orchestrator (level 1) calls specialists
  (level 2) as tools. A specialist receives no handle on the registry or the
  orchestrator; ``SpecialistCall.delegate`` always refuses.
* The registry is sealed at construction: no registration at run time, so no
  self-spawning. Specialist count is capped by policy.
* Bounded parallelism: per wave, at most ``budget.max_parallel`` (≤ policy
  ceiling 4) specialists run concurrently.
* Artifact-first: specialists exchange content-addressed artifacts, never
  shared mutable state. Each artifact records producer, run id and parents.
* Failure isolation: an exception/timeout fails that step only; dependents are
  skipped with an explicit reason; independent steps still run.
* Every step checks budget, cancellation and kill switch first.
"""

from __future__ import annotations

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeout
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Protocol

from services.ai_brain.governor import (
    POLICY_CEILINGS,
    BudgetExceeded,
    GovernanceRefusal,
    Governor,
    KillSwitchEngaged,
    RunCancelled,
    RunContext,
)


class DelegationRefused(GovernanceRefusal):
    pass


@dataclass(frozen=True)
class SpecialistSpec:
    id: str
    name: str
    capability: str
    version: str
    consumes: tuple[str, ...]
    produces: str
    allowed_tools: tuple[str, ...]
    timeout_s: float = 10.0
    authority: str = "advisory"
    description: str = ""


@dataclass(frozen=True)
class Artifact:
    id: str
    kind: str
    producer: str
    run_id: str
    parents: tuple[str, ...]
    content: Mapping[str, Any]


def make_artifact(kind: str, producer: str, run_id: str, parents: tuple[str, ...], content: Mapping[str, Any]) -> Artifact:
    raw = json.dumps({"kind": kind, "content": content}, sort_keys=True, separators=(",", ":"), default=str)
    return Artifact("art-" + hashlib.sha256(raw.encode()).hexdigest()[:20], kind, producer, run_id, parents, content)


class ToolBox:
    """Only the tools a specialist's contract allows are reachable."""

    def __init__(self, tools: Mapping[str, Callable[..., Any]], allowed: tuple[str, ...], ctx: RunContext, step: str):
        self._tools, self._allowed, self._ctx, self._step = tools, allowed, ctx, step

    def call(self, name: str, *args: Any, **kwargs: Any) -> Any:
        if name not in self._allowed:
            self._ctx.emit("tool_refused", self._step, tool=name)
            raise GovernanceRefusal("TOOL_NOT_ALLOWED", f"{self._step} may not use tool {name!r}")
        if name not in self._tools:
            raise GovernanceRefusal("TOOL_UNAVAILABLE", f"tool {name!r} is not provisioned")
        self._ctx.check()
        self._ctx.emit("tool_call", self._step, tool=name)
        return self._tools[name](*args, **kwargs)


@dataclass
class SpecialistCall:
    run_id: str
    step: str
    inputs: Mapping[str, Artifact]
    tools: ToolBox
    _ctx: RunContext

    def check(self) -> None:
        self._ctx.check()

    def delegate(self, *_: Any, **__: Any) -> None:
        self._ctx.emit("delegation_refused", self.step)
        raise DelegationRefused("MAX_DEPTH_2", "specialists are tools at level 2; they cannot spawn or delegate")


class Specialist(Protocol):
    spec: SpecialistSpec

    def run(self, call: SpecialistCall) -> Mapping[str, Any]: ...


class CapabilityRegistry:
    def __init__(self, specialists: list[Specialist], tools: Mapping[str, Callable[..., Any]] | None = None) -> None:
        if len(specialists) > POLICY_CEILINGS["max_specialists"]:
            raise GovernanceRefusal("TOO_MANY_SPECIALISTS", "specialist count exceeds policy ceiling")
        ids = [s.spec.id for s in specialists]
        if len(set(ids)) != len(ids):
            raise GovernanceRefusal("DUPLICATE_SPECIALIST", "duplicate specialist id")
        producers = [s.spec.produces for s in specialists]
        if len(set(producers)) != len(producers):
            raise GovernanceRefusal("DUPLICATE_PRODUCER", "two specialists produce the same artifact kind")
        self._by_id = {s.spec.id: s for s in specialists}
        self._tools = dict(tools or {})
        self._sealed = True

    def register(self, specialist: Specialist) -> None:
        raise GovernanceRefusal("SELF_SPAWNING_FORBIDDEN", "registry is sealed; specialists cannot be added at run time")

    def specs(self) -> list[SpecialistSpec]:
        return [s.spec for s in self._by_id.values()]

    def get(self, sid: str) -> Specialist:
        return self._by_id[sid]

    @property
    def tools(self) -> Mapping[str, Callable[..., Any]]:
        return self._tools


@dataclass
class StepResult:
    step: str
    status: str  # succeeded | failed | timeout | skipped | cancelled | budget_exhausted | refused
    artifact_id: str | None = None
    code: str | None = None
    message: str = ""


@dataclass
class RunResult:
    provenance: dict[str, Any]
    status: str
    steps: list[StepResult]
    artifacts: dict[str, Artifact]
    trace: list[dict[str, Any]]
    synthesis: dict[str, Any]
    calls_used: int
    approval_state: str = "awaiting_human_review"
    advisory_only: bool = True

    def as_dict(self) -> dict[str, Any]:
        return {
            "provenance": self.provenance,
            "status": self.status,
            "approval_state": self.approval_state,
            "advisory_only": self.advisory_only,
            "calls_used": self.calls_used,
            "steps": [s.__dict__ for s in self.steps],
            "artifacts": {k: {"id": a.id, "kind": a.kind, "producer": a.producer, "run_id": a.run_id,
                              "parents": list(a.parents), "content": a.content} for k, a in self.artifacts.items()},
            "trace": self.trace,
            "synthesis": self.synthesis,
        }


def plan_waves(registry: CapabilityRegistry, seeds: set[str], wanted: list[str] | None = None) -> list[list[str]]:
    """Topological waves over consumes→produces; deterministic order (spec id)."""
    specs = {s.id: s for s in registry.specs()}
    chosen = set(wanted) if wanted else set(specs)
    unknown = chosen - set(specs)
    if unknown:
        raise GovernanceRefusal("UNKNOWN_SPECIALIST", f"unknown specialists {sorted(unknown)}")
    producers = {specs[sid].produces: sid for sid in chosen}
    available = set(seeds)
    remaining = sorted(chosen)
    waves: list[list[str]] = []
    while remaining:
        # ready when every input is available or no chosen step could ever produce it
        # (the latter is then skipped at run time with an explicit reason)
        ready = [sid for sid in remaining
                 if all(c in available or c not in producers for c in specs[sid].consumes)]
        if not ready:  # cycle: schedule the rest; missing inputs surface as skips
            ready = remaining[:]
        waves.append(ready)
        for sid in ready:
            available.add(specs[sid].produces)
            remaining.remove(sid)
    return waves


class Orchestrator:
    def __init__(self, governor: Governor, registry: CapabilityRegistry) -> None:
        self.governor = governor
        self.registry = registry

    def run(self, ctx: RunContext, seeds: Mapping[str, Mapping[str, Any]], *, wanted: list[str] | None = None,
            synthesize: Callable[[dict[str, Artifact], list[StepResult]], dict[str, Any]] | None = None) -> RunResult:
        artifacts: dict[str, Artifact] = {
            kind: make_artifact(kind, "caller", ctx.run_id, (), content) for kind, content in seeds.items()
        }
        steps: list[StepResult] = []
        status = "completed"
        ctx.emit("run_started", None, seeds=sorted(seeds))
        try:
            ctx.check()
            waves = plan_waves(self.registry, set(seeds), wanted)
        except GovernanceRefusal as exc:
            ctx.emit("run_refused", None, code=exc.code)
            return self._finish(ctx, "refused" if not isinstance(exc, KillSwitchEngaged) else "killed",
                                [StepResult("*", "refused", code=exc.code, message=str(exc))], artifacts, synthesize)
        failed_kinds: set[str] = set()
        stop: GovernanceRefusal | None = None
        pool = ThreadPoolExecutor(max_workers=min(ctx.budget.max_parallel, POLICY_CEILINGS["max_parallel"]),
                                  thread_name_prefix=f"ai-ma-{ctx.run_id[-6:]}")
        try:
            for wave in waves:
                if stop:
                    steps += [self._halted(ctx, sid, stop) for sid in wave]
                    continue
                pending = []
                for sid in wave:
                    spec = self.registry.get(sid).spec
                    missing = [c for c in spec.consumes if c not in artifacts]
                    if missing:
                        why = "dependency failed" if set(missing) & failed_kinds else "input not available"
                        ctx.emit("step_skipped", sid, missing=missing)
                        steps.append(StepResult(sid, "skipped", code="DEPENDENCY_UNAVAILABLE", message=f"{why}: {missing}"))
                        failed_kinds.add(spec.produces)
                        continue
                    try:
                        ctx.check()
                        ctx.charge_call()
                    except GovernanceRefusal as exc:
                        stop = exc
                        steps.append(self._halted(ctx, sid, exc))
                        failed_kinds.add(spec.produces)
                        continue
                    inputs = {c: artifacts[c] for c in spec.consumes}
                    call = SpecialistCall(ctx.run_id, sid, inputs, ToolBox(self.registry.tools, spec.allowed_tools, ctx, sid), ctx)
                    ctx.emit("step_started", sid, consumes=list(spec.consumes))
                    pending.append((sid, spec, inputs, pool.submit(self.registry.get(sid).run, call)))
                for sid, spec, inputs, fut in pending:  # collected in plan order → deterministic trace
                    try:
                        content = fut.result(timeout=spec.timeout_s)
                        art = make_artifact(spec.produces, sid, ctx.run_id, tuple(a.id for a in inputs.values()), dict(content))
                        artifacts[spec.produces] = art
                        ctx.emit("step_succeeded", sid, artifact=art.id)
                        steps.append(StepResult(sid, "succeeded", artifact_id=art.id))
                    except FutureTimeout:
                        fut.cancel()
                        failed_kinds.add(spec.produces)
                        ctx.emit("step_timeout", sid, timeout_s=spec.timeout_s)
                        steps.append(StepResult(sid, "timeout", code="STEP_TIMEOUT", message=f"exceeded {spec.timeout_s}s; late result discarded"))
                    except (RunCancelled, KillSwitchEngaged, BudgetExceeded) as exc:
                        failed_kinds.add(spec.produces)
                        stop = stop or exc
                        steps.append(self._halted(ctx, sid, exc))
                    except GovernanceRefusal as exc:
                        failed_kinds.add(spec.produces)
                        ctx.emit("step_refused", sid, code=exc.code)
                        steps.append(StepResult(sid, "refused", code=exc.code, message=str(exc)))
                    except Exception as exc:  # failure isolation: one specialist cannot sink the run
                        failed_kinds.add(spec.produces)
                        ctx.emit("step_failed", sid, error=type(exc).__name__)
                        steps.append(StepResult(sid, "failed", code="SPECIALIST_ERROR", message=f"{type(exc).__name__}: {exc}"))
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
        if stop is not None:
            status = {"RunCancelled": "cancelled", "KillSwitchEngaged": "killed"}.get(type(stop).__name__, "budget_exhausted")
        elif any(s.status != "succeeded" for s in steps):
            status = "completed_with_failures"
        return self._finish(ctx, status, steps, artifacts, synthesize)

    def _halted(self, ctx: RunContext, sid: str, exc: GovernanceRefusal) -> StepResult:
        st = {"RunCancelled": "cancelled", "KillSwitchEngaged": "cancelled"}.get(type(exc).__name__, "budget_exhausted")
        ctx.emit(f"step_{st}", sid, code=exc.code)
        return StepResult(sid, st, code=exc.code, message=str(exc))

    def _finish(self, ctx, status, steps, artifacts, synthesize) -> RunResult:
        ctx.status = status
        synthesis = synthesize(artifacts, steps) if synthesize else {}
        ctx.emit("run_finished", None, status=status, calls_used=ctx.calls_used)
        return RunResult(
            provenance=ctx.provenance.as_dict(), status=status, steps=steps, artifacts=artifacts,
            trace=[e.__dict__ for e in ctx.trace], synthesis=synthesis, calls_used=ctx.calls_used,
        )
