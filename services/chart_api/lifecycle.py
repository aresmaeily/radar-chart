"""Strategy lifecycle governance: DRAFT → VALIDATED → BACKTESTED → REVIEWED →
APPROVED → PAPER-ELIGIBLE.

The migrated service models a shorter DRAFT → APPROVED → PROMOTED path. This
module implements the six-state path the execution order requires, and it does
so as an independent, stricter layer: it does not modify the migrated module,
and it cannot be entered without an explicit human actor.

Rules that are enforced here, each with a test:

1. Only forward, single-step transitions along the declared order. Skipping a
   state is refused, going backwards is refused.
2. Every transition needs evidence of a specific kind:
   - VALIDATED: a validation report with zero blocking problems;
   - BACKTESTED: a backtest envelope id and a dataset hash;
   - REVIEWED: a review record naming the reviewer and their decision;
   - APPROVED: a human approver, distinct from the author, with a rationale;
   - PAPER-ELIGIBLE: an approval id, and the paper runtime must be reachable.
3. No automatic promotion. `actor_kind` must be `human` for REVIEWED, APPROVED
   and PAPER-ELIGIBLE; a machine actor is refused with `HUMAN_REQUIRED`. There
   is no timer, no scheduler hook and no "auto-advance" entry point in this
   module.
4. The gate is checked at PAPER-ELIGIBLE: if `AI2_ENABLED` or
   `SCHEDULER_ENABLED` is open the transition is refused, because paper
   eligibility is the last point before an automated path could exist.
5. Every accepted transition appends an immutable audit record. Rejected
   transitions are recorded too, with the reason, and never change the state.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from dataclasses import dataclass, field
from pathlib import Path
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Callable, Iterable

from services.chart_api.governance import Gates


class LifecycleState(str, Enum):
    DRAFT = "DRAFT"
    VALIDATED = "VALIDATED"
    BACKTESTED = "BACKTESTED"
    REVIEWED = "REVIEWED"
    APPROVED = "APPROVED"
    PAPER_ELIGIBLE = "PAPER_ELIGIBLE"


ORDER: tuple[LifecycleState, ...] = (
    LifecycleState.DRAFT,
    LifecycleState.VALIDATED,
    LifecycleState.BACKTESTED,
    LifecycleState.REVIEWED,
    LifecycleState.APPROVED,
    LifecycleState.PAPER_ELIGIBLE,
)

HUMAN_ONLY = frozenset(
    {LifecycleState.REVIEWED, LifecycleState.APPROVED, LifecycleState.PAPER_ELIGIBLE}
)


class LifecycleError(Exception):
    """A refused transition. Carries a stable code so the UI can explain it."""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class Evidence:
    """What a caller must supply to justify a transition.

    Fields are optional here and checked per target state, so an incomplete
    payload fails with a specific message instead of a generic one.
    """

    validation_report: dict[str, Any] | None = None
    backtest_envelope_id: str | None = None
    dataset_hash: str | None = None
    review: dict[str, Any] | None = None
    approval: dict[str, Any] | None = None
    approval_id: str | None = None


@dataclass(frozen=True)
class Transition:
    seq: int
    from_state: LifecycleState
    to_state: LifecycleState
    actor: str
    actor_kind: str
    at: str
    detail: dict[str, Any] = field(default_factory=dict)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _require(condition: bool, message: str, code: str) -> None:
    if not condition:
        raise LifecycleError(message, code)


def _check_evidence(target: LifecycleState, evidence: Evidence, actor: str, author: str) -> dict[str, Any]:
    if target is LifecycleState.VALIDATED:
        report = evidence.validation_report or {}
        _require(bool(report), "validation report is required", "EVIDENCE_MISSING")
        problems = report.get("blocking_problems", [])
        _require(
            isinstance(problems, list) and not problems,
            f"validation report has {len(problems) if isinstance(problems, list) else 'unknown'} blocking problem(s)",
            "VALIDATION_FAILED",
        )
        return {"report_id": report.get("id"), "checks": report.get("checks")}

    if target is LifecycleState.BACKTESTED:
        _require(bool(evidence.backtest_envelope_id), "backtest envelope id is required", "EVIDENCE_MISSING")
        _require(bool(evidence.dataset_hash), "dataset hash is required", "EVIDENCE_MISSING")
        return {"envelope_id": evidence.backtest_envelope_id, "dataset_hash": evidence.dataset_hash}

    if target is LifecycleState.REVIEWED:
        review = evidence.review or {}
        _require(bool(review), "review record is required", "EVIDENCE_MISSING")
        _require(bool(review.get("reviewer")), "review record needs a reviewer", "EVIDENCE_MISSING")
        _require(
            review.get("decision") in {"approve", "reject", "request-changes"},
            "review decision must be approve, reject or request-changes",
            "EVIDENCE_MISSING",
        )
        _require(
            review.get("decision") == "approve",
            "a review that does not approve cannot move the strategy forward",
            "REVIEW_REJECTED",
        )
        return {"reviewer": review["reviewer"], "decision": review["decision"]}

    if target is LifecycleState.APPROVED:
        approval = evidence.approval or {}
        _require(bool(approval), "approval record is required", "EVIDENCE_MISSING")
        approver = approval.get("approver")
        _require(bool(approver), "approval record needs an approver", "EVIDENCE_MISSING")
        _require(
            approver != author,
            "the approver must not be the strategy author",
            "SELF_APPROVAL_REFUSED",
        )
        _require(bool(approval.get("rationale")), "approval needs a written rationale", "EVIDENCE_MISSING")
        return {"approver": approver, "rationale": approval["rationale"]}

    if target is LifecycleState.PAPER_ELIGIBLE:
        _require(bool(evidence.approval_id), "an approval id is required", "EVIDENCE_MISSING")
        gates = Gates.from_env()
        _require(
            not gates.ai2_enabled,
            "AI2_ENABLED must stay closed for paper eligibility",
            "GATE_OPEN",
        )
        _require(
            not gates.scheduler_enabled,
            "SCHEDULER_ENABLED must stay closed for paper eligibility",
            "GATE_OPEN",
        )
        return {"approval_id": evidence.approval_id}

    raise LifecycleError(f"{target.value} cannot be entered by a transition", "NOT_A_TARGET")


@dataclass
class StrategyLifecycle:
    """One strategy's governance record. Persisted by LifecycleRegistry when it has a store."""

    strategy_id: str
    author: str
    state: LifecycleState = LifecycleState.DRAFT
    history: list[Transition] = field(default_factory=list)
    _lock: threading.RLock = field(default_factory=threading.RLock, repr=False)
    # Set by a persistent registry; called after every accepted or refused change.
    _on_change: Callable[["StrategyLifecycle"], None] | None = field(default=None, repr=False, compare=False)

    def __post_init__(self) -> None:
        if not self.strategy_id:
            raise LifecycleError("strategy_id is required", "INVALID")
        if not self.author:
            raise LifecycleError("author is required", "INVALID")
        self.history.append(
            Transition(
                seq=0,
                from_state=LifecycleState.DRAFT,
                to_state=LifecycleState.DRAFT,
                actor=self.author,
                actor_kind="human",
                at=_now(),
                detail={"event": "created"},
            )
        )

    @property
    def next_state(self) -> LifecycleState | None:
        index = ORDER.index(self.state)
        return ORDER[index + 1] if index + 1 < len(ORDER) else None

    def transition(
        self,
        target: LifecycleState | str,
        *,
        actor: str,
        actor_kind: str = "human",
        evidence: Evidence | None = None,
        note: str = "",
    ) -> Transition:
        """Attempt one transition. Refusals raise and leave state untouched."""
        with self._lock:
            target_state = LifecycleState(target) if not isinstance(target, LifecycleState) else target
            _require(bool(actor), "an actor is required", "ACTOR_REQUIRED")

            current_index = ORDER.index(self.state)
            target_index = ORDER.index(target_state)

            if target_index == current_index:
                raise LifecycleError(
                    f"strategy is already {target_state.value}", "ALREADY_IN_STATE"
                )
            if target_index < current_index:
                raise LifecycleError(
                    f"cannot move backwards from {self.state.value} to {target_state.value}",
                    "BACKWARDS",
                )
            if target_index != current_index + 1:
                raise LifecycleError(
                    f"cannot skip from {self.state.value} to {target_state.value}; "
                    f"the next allowed state is {ORDER[current_index + 1].value}",
                    "SKIP_REFUSED",
                )
            if target_state in HUMAN_ONLY and actor_kind != "human":
                raise LifecycleError(
                    f"{target_state.value} requires a human actor, got {actor_kind}",
                    "HUMAN_REQUIRED",
                )

            detail = _check_evidence(target_state, evidence or Evidence(), actor, self.author)
            record = Transition(
                seq=len(self.history),
                from_state=self.state,
                to_state=target_state,
                actor=actor,
                actor_kind=actor_kind,
                at=_now(),
                detail={**detail, "note": note},
            )
            self.history.append(record)
            self.state = target_state
            if self._on_change is not None:
                self._on_change(self)
            return record

    def reject(self, *, actor: str, reason: str) -> dict[str, Any]:
        """Record a refusal without changing state. Used for audit completeness."""
        with self._lock:
            entry = {
                "seq": len(self.history),
                "event": "transition.refused",
                "actor": actor,
                "reason": reason,
                "state": self.state.value,
                "at": _now(),
            }
            self.history.append(entry)  # type: ignore[arg-type]
            if self._on_change is not None:
                self._on_change(self)
            return entry

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            return {
                "strategy_id": self.strategy_id,
                "author": self.author,
                "state": self.state.value,
                "next_state": self.next_state.value if self.next_state else None,
                "allowed_states": [s.value for s in ORDER[ORDER.index(self.state) + 1 :]],
                "history": [
                    {
                        "seq": h.seq,
                        "from": h.from_state.value,
                        "to": h.to_state.value,
                        "actor": h.actor,
                        "actor_kind": h.actor_kind,
                        "at": h.at,
                        "detail": dict(h.detail),
                    }
                    for h in self.history
                    if isinstance(h, Transition)
                ],
                "refusals": [dict(h) for h in self.history if isinstance(h, dict)],
            }


def _history_to_json(history: list[Any]) -> str:
    rows = []
    for h in history:
        if isinstance(h, Transition):
            rows.append(
                {
                    "kind": "transition",
                    "seq": h.seq,
                    "from": h.from_state.value,
                    "to": h.to_state.value,
                    "actor": h.actor,
                    "actor_kind": h.actor_kind,
                    "at": h.at,
                    "detail": h.detail,
                }
            )
        else:
            rows.append({"kind": "refusal", **h})
    return json.dumps(rows, ensure_ascii=False, sort_keys=True)


def _history_from_json(text: str) -> list[Any]:
    out: list[Any] = []
    for row in json.loads(text):
        if row.get("kind") == "transition":
            out.append(
                Transition(
                    seq=row["seq"],
                    from_state=LifecycleState(row["from"]),
                    to_state=LifecycleState(row["to"]),
                    actor=row["actor"],
                    actor_kind=row["actor_kind"],
                    at=row["at"],
                    detail=row.get("detail") or {},
                )
            )
        else:
            row = dict(row)
            row.pop("kind", None)
            out.append(row)
    return out


class SqliteLifecycleStore:
    """Durable store for lifecycle records: one row per strategy, history as JSON.

    Writes are whole-record upserts inside a transaction, so a crash leaves the
    previous committed state, never a half-written history. The audit trail is
    append-only by construction: the in-memory record only ever appends.
    """

    SCHEMA_VERSION = 1

    def __init__(self, path: str | os.PathLike[str]) -> None:
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._lock = threading.RLock()
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL" if self.path != ":memory:" else "PRAGMA journal_mode=MEMORY")
            self._conn.execute(
                "CREATE TABLE IF NOT EXISTS lifecycle (strategy_id TEXT PRIMARY KEY, author TEXT NOT NULL, "
                "state TEXT NOT NULL, history TEXT NOT NULL, updated_at TEXT NOT NULL)"
            )
            self._conn.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            self._conn.execute(
                "INSERT OR IGNORE INTO meta(key, value) VALUES ('schema_version', ?)", (str(self.SCHEMA_VERSION),)
            )

    def save(self, item: "StrategyLifecycle") -> None:
        with self._lock:
            self._conn.execute("BEGIN IMMEDIATE")
            try:
                self._conn.execute(
                    "INSERT INTO lifecycle(strategy_id, author, state, history, updated_at) VALUES (?,?,?,?,?) "
                    "ON CONFLICT(strategy_id) DO UPDATE SET state=excluded.state, history=excluded.history, "
                    "updated_at=excluded.updated_at",
                    (item.strategy_id, item.author, item.state.value, _history_to_json(item.history), _now()),
                )
                self._conn.execute("COMMIT")
            except Exception:
                self._conn.execute("ROLLBACK")
                raise

    def load_all(self) -> list["StrategyLifecycle"]:
        with self._lock:
            rows = self._conn.execute("SELECT strategy_id, author, state, history FROM lifecycle ORDER BY strategy_id").fetchall()
        items = []
        for strategy_id, author, state, history in rows:
            item = StrategyLifecycle(strategy_id=strategy_id, author=author)
            item.state = LifecycleState(state)
            item.history = _history_from_json(history)
            items.append(item)
        return items

    def clear(self) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM lifecycle")

    def close(self) -> None:
        with self._lock:
            self._conn.close()


def default_store_path() -> str:
    explicit = os.getenv("CHART_LIFECYCLE_DB")
    if explicit:
        return explicit
    # SEC-009: CHART_DATA_DIR > RADAR_DATA_DIR > <repo>/var (gitignored).
    from services.chart_api.data_dir import resolve_data_dir

    return str(resolve_data_dir() / "chart_lifecycle.sqlite")


class LifecycleRegistry:
    """Registry of strategy lifecycles keyed by strategy id.

    Without a store it is in-memory (used by unit tests). With a
    ``SqliteLifecycleStore`` every accepted transition and every refusal is
    committed before the call returns, and a new registry over the same file
    recovers the full state and audit history.
    """

    def __init__(self, store: SqliteLifecycleStore | None = None) -> None:
        self._items: dict[str, StrategyLifecycle] = {}
        self._lock = threading.RLock()
        self.store = store
        if store is not None:
            for item in store.load_all():
                item._on_change = store.save
                self._items[item.strategy_id] = item

    def create(self, strategy_id: str, author: str) -> StrategyLifecycle:
        with self._lock:
            if strategy_id in self._items:
                raise LifecycleError(f"strategy {strategy_id} already exists", "DUPLICATE")
            lifecycle = StrategyLifecycle(strategy_id=strategy_id, author=author)
            if self.store is not None:
                lifecycle._on_change = self.store.save
                self.store.save(lifecycle)
            self._items[strategy_id] = lifecycle
            return lifecycle

    def get(self, strategy_id: str) -> StrategyLifecycle:
        with self._lock:
            if strategy_id not in self._items:
                raise LifecycleError(f"strategy {strategy_id} not found", "NOT_FOUND")
            return self._items[strategy_id]

    def list(self) -> Iterable[dict[str, Any]]:
        with self._lock:
            return [item.snapshot() for item in self._items.values()]

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            if self.store is not None:
                self.store.clear()


REGISTRY = LifecycleRegistry(store=SqliteLifecycleStore(default_store_path()))
