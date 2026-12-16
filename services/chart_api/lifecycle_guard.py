"""Server-side authorization and evidence checks for lifecycle transitions.

SEC-001: the acting identity is the authenticated principal, never a body
string. Body ``author`` / ``actor`` are kept only as ``claimed_actor`` in the
audit log. ``review.reviewer`` / ``approval.approver`` may be omitted (the
principal is used) but if supplied they must equal the principal, otherwise the
attempt is refused with ``IDENTITY_MISMATCH``.

Role and separation-of-duties rules (server-side):

=============== =========== ==================================================
target          role        additional rule
=============== =========== ==================================================
create          author      strategy author := principal
validation-     author      principal must be the strategy's author; the
report                      server compiles the RSL with the upstream compiler
                            and issues the report (SEC-002 remainder)
VALIDATED       author      principal must be the strategy's author;
                            validation_report.id must be *issued* for this
                            strategy; blocking_problems/checks are taken from
                            the issued report, never from the body
BACKTESTED      author      principal must be the strategy's author;
                            envelope id must be *issued* (SEC-002)
REVIEWED        reviewer    reviewer != author (SELF_REVIEW_REFUSED)
APPROVED        approver    approver != author (SELF_APPROVAL_REFUSED),
                            approver != reviewer (DISTINCT_APPROVER_REQUIRED);
                            server mints the approval id
PAPER_ELIGIBLE  approver    != author; approval id must be the one issued for
                            this strategy (SEC-002)
=============== =========== ==================================================

Every attempt — accepted, refused by these rules, refused by the domain state
machine, or refused at authentication — is appended to the audit log.
The domain module ``lifecycle.py`` is unchanged and still enforces ordering,
evidence shape, human-only steps and the closed gates.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from typing import Any

from fastapi import HTTPException

from services.chart_api.auth import Principal, authenticate
from services.chart_api.lifecycle import (
    HUMAN_ONLY,
    ORDER,
    REGISTRY,
    Evidence,
    LifecycleError,
    LifecycleState,
    StrategyLifecycle,
)
from services.chart_api.security_store import get_store

KIND_ENVELOPE = "backtest_envelope"
KIND_APPROVAL = "approval"
KIND_VALIDATION = "validation_report"

ROLE_FOR = {
    LifecycleState.VALIDATED: "author",
    LifecycleState.BACKTESTED: "author",
    LifecycleState.REVIEWED: "reviewer",
    LifecycleState.APPROVED: "approver",
    LifecycleState.PAPER_ELIGIBLE: "approver",
}


@dataclass
class GuardError(Exception):
    status: int
    code: str
    message: str

    def __str__(self) -> str:  # pragma: no cover - trivial
        return self.message


def _audit(action: str, outcome: str, strategy_id: str | None, principal: Principal | None, *, code: str | None = None,
           claimed: str | None = None, detail: dict[str, Any] | None = None) -> None:
    get_store().audit(
        action=action,
        outcome=outcome,
        strategy_id=strategy_id,
        principal=principal.id if principal else None,
        roles=sorted(principal.roles) if principal else (),
        code=code,
        claimed_actor=claimed if (claimed and (principal is None or claimed != principal.id)) else None,
        detail=detail,
    )


def authenticate_for(action: str, strategy_id: str | None, supplied_key: str | None, claimed: str | None = None) -> Principal:
    try:
        return authenticate(supplied_key)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        _audit(action, "refused", strategy_id, None, code=detail.get("code"), claimed=claimed)
        raise


def _fail(status: int, code: str, message: str) -> GuardError:
    return GuardError(status, code, message)


def create_strategy(principal: Principal, strategy_id: str, claimed_author: str | None) -> StrategyLifecycle:
    try:
        if not principal.has("author"):
            raise _fail(403, "ROLE_REQUIRED", "creating a strategy needs the 'author' role")
        try:
            lifecycle = REGISTRY.create(strategy_id, principal.id)
        except LifecycleError as exc:
            raise _fail(409, exc.code, str(exc)) from exc
    except GuardError as err:
        _audit("create", "refused", strategy_id, principal, code=err.code, claimed=claimed_author)
        raise
    _audit("create", "accepted", strategy_id, principal, claimed=claimed_author)
    return lifecycle


def _reviewer_of(lifecycle: StrategyLifecycle) -> str | None:
    for item in reversed(lifecycle.history):
        if getattr(item, "to_state", None) is LifecycleState.REVIEWED:
            return item.actor
    return None


def _precheck(lifecycle: StrategyLifecycle, target: LifecycleState, actor_kind: str) -> None:
    """State-machine refusals that do not depend on who is asking (same codes as lifecycle.py).

    Checked before roles so a caller learns "skip refused" / "human required"
    exactly as before authentication was bound to principals.
    """
    current, wanted = ORDER.index(lifecycle.state), ORDER.index(target)
    if wanted == current:
        raise _fail(409, "ALREADY_IN_STATE", f"strategy is already {target.value}")
    if wanted < current:
        raise _fail(409, "BACKWARDS", f"cannot move backwards from {lifecycle.state.value} to {target.value}")
    if wanted != current + 1:
        raise _fail(409, "SKIP_REFUSED", f"cannot skip from {lifecycle.state.value} to {target.value}; "
                    f"the next allowed state is {ORDER[current + 1].value}")
    if target in HUMAN_ONLY and actor_kind != "human":
        raise _fail(409, "HUMAN_REQUIRED", f"{target.value} requires a human actor, got {actor_kind}")


def _authorize(principal: Principal, lifecycle: StrategyLifecycle, target: LifecycleState,
               evidence: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Return (evidence bound to the principal, extra issued ids). Raises GuardError."""
    role = ROLE_FOR.get(target)
    if role is None:
        raise _fail(409, "NOT_A_TARGET", f"{target.value} cannot be entered by a transition")
    if not principal.has(role):
        raise _fail(403, "ROLE_REQUIRED", f"{target.value} needs the {role!r} role")
    bound = dict(evidence)
    for name in ("validation_report", "review", "approval"):
        if bound.get(name) is not None and not isinstance(bound[name], dict):
            raise _fail(409, "EVIDENCE_MISSING", f"evidence.{name} must be an object")
    for name in ("backtest_envelope_id", "dataset_hash", "approval_id"):
        if bound.get(name) is not None and not isinstance(bound[name], str):
            raise _fail(409, "EVIDENCE_MISSING", f"evidence.{name} must be a string")
    issued: dict[str, Any] = {}

    if role == "author" and principal.id != lifecycle.author:
        raise _fail(403, "NOT_STRATEGY_AUTHOR", "only the strategy's author may advance it to this state")

    if target is LifecycleState.VALIDATED and bound.get("validation_report"):
        # an absent report keeps the domain's EVIDENCE_MISSING refusal
        report_id = bound["validation_report"].get("id")
        rows = get_store().lookup(KIND_VALIDATION, str(report_id)) if isinstance(report_id, str) and report_id else []
        if not rows:
            raise _fail(409, "EVIDENCE_UNKNOWN", "validation_report.id was never issued by this server; "
                        "POST .../lifecycle/{strategy_id}/validation-report first")
        mine = [r for r in rows if r["strategy_id"] == lifecycle.strategy_id]
        if not mine:
            raise _fail(409, "EVIDENCE_MISMATCH", "the validation report was issued for a different strategy")
        issued_report = mine[0]["detail"]
        bound["validation_report"] = {"id": report_id, "blocking_problems": list(issued_report.get("blocking_problems", [])),
                                      "checks": issued_report.get("checks"), "source_digest": issued_report.get("source_digest")}

    if target is LifecycleState.BACKTESTED:
        env_id = bound.get("backtest_envelope_id")
        if env_id:
            rows = get_store().lookup(KIND_ENVELOPE, str(env_id))
            if not rows:
                raise _fail(409, "EVIDENCE_UNKNOWN", "backtest_envelope_id was never issued by this server")
            mine = [r for r in rows if r["strategy_id"] == lifecycle.strategy_id]
            if not mine:
                raise _fail(409, "EVIDENCE_MISMATCH", "the envelope was issued for a different strategy")
            if bound.get("dataset_hash") and bound["dataset_hash"] != mine[0]["dataset_hash"]:
                raise _fail(409, "EVIDENCE_MISMATCH", "dataset_hash does not match the issued envelope")

    if target is LifecycleState.REVIEWED:
        review = dict(bound.get("review") or {})
        if review.get("reviewer") not in (None, "", principal.id):
            raise _fail(403, "IDENTITY_MISMATCH", "review.reviewer must be the authenticated principal")
        if principal.id == lifecycle.author:
            raise _fail(403, "SELF_REVIEW_REFUSED", "the author cannot review their own strategy")
        if review:
            review["reviewer"] = principal.id
            bound["review"] = review

    if target is LifecycleState.APPROVED:
        approval = dict(bound.get("approval") or {})
        if approval.get("approver") not in (None, "", principal.id):
            raise _fail(403, "IDENTITY_MISMATCH", "approval.approver must be the authenticated principal")
        if principal.id == lifecycle.author:
            raise _fail(403, "SELF_APPROVAL_REFUSED", "the approver must not be the strategy author")
        if principal.id == _reviewer_of(lifecycle):
            raise _fail(403, "DISTINCT_APPROVER_REQUIRED", "the approver must be a different principal from the reviewer")
        if approval:
            approval["approver"] = principal.id
            bound["approval"] = approval
        issued["approval_id"] = f"ap-{secrets.token_hex(12)}"

    if target is LifecycleState.PAPER_ELIGIBLE:
        if principal.id == lifecycle.author:
            raise _fail(403, "SELF_APPROVAL_REFUSED", "the author cannot make their own strategy paper-eligible")
        approval_id = bound.get("approval_id")
        if approval_id:
            rows = [r for r in get_store().lookup(KIND_APPROVAL, str(approval_id)) if r["strategy_id"] == lifecycle.strategy_id]
            if not rows:
                raise _fail(409, "EVIDENCE_UNKNOWN", "approval_id was never issued for this strategy")

    return bound, issued


def transition(principal: Principal, strategy_id: str, target: LifecycleState | str, *, claimed_actor: str | None,
               actor_kind: str, evidence: dict[str, Any], note: str) -> tuple[Any, StrategyLifecycle, dict[str, Any]]:
    target_state = LifecycleState(target)
    action = f"transition:{target_state.value}"
    try:
        lifecycle = REGISTRY.get(strategy_id)
    except LifecycleError as exc:
        _audit(action, "refused", strategy_id, principal, code=exc.code, claimed=claimed_actor)
        raise _fail(404, exc.code, str(exc)) from exc
    kind = "machine" if principal.kind == "machine" else actor_kind
    try:
        _precheck(lifecycle, target_state, kind)
        bound, issued = _authorize(principal, lifecycle, target_state, evidence)
        try:
            record = lifecycle.transition(target_state, actor=principal.id, actor_kind=kind, evidence=Evidence(**bound), note=note)
        except LifecycleError as exc:
            raise _fail(409, exc.code, str(exc)) from exc
    except GuardError as err:
        lifecycle.reject(actor=principal.id, reason=err.message)
        _audit(action, "refused", strategy_id, principal, code=err.code, claimed=claimed_actor)
        raise
    if issued.get("approval_id"):
        get_store().issue(KIND_APPROVAL, issued["approval_id"], strategy_id=strategy_id, issued_by=principal.id)
    _audit(action, "accepted", strategy_id, principal, claimed=claimed_actor,
           detail={"seq": record.seq, "from": record.from_state.value, "to": record.to_state.value, **issued})
    return record, lifecycle, issued


def issue_envelope(principal: Principal | None, envelope: dict[str, Any], strategy_id: str) -> bool:
    """Register an envelope as issued evidence when an author principal built it."""
    if principal is None or not principal.has("author"):
        return False
    get_store().issue(
        KIND_ENVELOPE,
        envelope["envelope_id"],
        strategy_id=strategy_id,
        issued_by=principal.id,
        dataset_hash=envelope["dataset_hash"],
        detail={"trust": envelope["trust"], "verified": envelope["verified"], "bar_count": envelope["bar_count"]},
    )
    return True


def audit_entries(strategy_id: str) -> list[dict[str, Any]]:
    return get_store().entries(strategy_id)


def issue_validation_report(principal: Principal, strategy_id: str, source: str) -> dict[str, Any]:
    """SEC-002 remainder: the server, not the client, produces the validation report.

    The strategy's author submits the RSL-1 source; the upstream compiler
    (``app.engines.strategy_dsl`` via ``validate_rsl`` — parse/compile only, never
    executed as Python) decides. The report is stored as issued evidence (kind
    ``validation_report``) bound to the strategy; a failing compile is issued too
    and carries its blocking problem, so VALIDATED is then refused by the domain
    (``VALIDATION_FAILED``) with the server's own findings.
    """
    import hashlib
    from datetime import datetime, timezone

    action = "validation-report"
    try:
        if not principal.has("author"):
            raise _fail(403, "ROLE_REQUIRED", "issuing a validation report needs the 'author' role")
        try:
            lifecycle = REGISTRY.get(strategy_id)
        except LifecycleError as exc:
            raise _fail(404, exc.code, str(exc)) from exc
        if principal.id != lifecycle.author:
            raise _fail(403, "NOT_STRATEGY_AUTHOR", "only the strategy's author may request its validation report")
    except GuardError as err:
        _audit(action, "refused", strategy_id, principal, code=err.code)
        raise

    from services.ai_brain.strategy_designer import validate_rsl

    result = validate_rsl(source)
    problems: list[dict[str, Any]] = []
    if not result.get("ok"):
        problems.append({k: result.get(k) for k in ("code", "message", "line", "col")})
    report = {
        "id": f"vr-{secrets.token_hex(12)}",
        "strategy_id": strategy_id,
        "ok": bool(result.get("ok")),
        "blocking_problems": problems,
        "checks": ["rsl1_parse_and_compile"],
        "compiler": "upstream app.engines.strategy_dsl (RSL-1)",
        "dsl_version": result.get("dsl_version"),
        "source_digest": hashlib.sha256(source.encode("utf-8")).hexdigest(),
        "program_digest": result.get("source_digest"),
        "issued_by": principal.id,
        "issued_at": datetime.now(timezone.utc).isoformat(),
    }
    get_store().issue(KIND_VALIDATION, report["id"], strategy_id=strategy_id, issued_by=principal.id, detail=report)
    _audit(action, "accepted", strategy_id, principal, detail={"report_id": report["id"], "ok": report["ok"]})
    return report
