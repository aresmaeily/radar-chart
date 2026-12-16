"""SEC-016: authentication, roles and separation of duties for ``/v1/ai/*``.

Before this module every mutating AI route was anonymous: anyone could release
the AI kill switch, approve a strategy candidate, curate a research lesson or
write into the hash-chained research memory, naming any human in the body.

Policy (server-side; the body never decides who is acting):

* **Open** (rate limited by the AI bucket only): pure deterministic computation
  with no persistence and no authority — ``analyze``, ``explain``, ``why``,
  ``strategy/validate`` — plus every ``GET``.
* **Guarded** — ``ROLE_OF`` below. The caller presents ``X-API-Key``; the key
  resolves to a principal (``services/chart_api/auth.py``, same principal
  config as the lifecycle routes) which must hold the role.

Refusals use the shared v1 envelope with the brain-level reason in
``error.detail.ai_code``:

* no principals configured -> 401 ``AUTH_INVALID`` / ai_code ``AUTH_NOT_CONFIGURED``
  (fail closed; there is no "open when unset" mode);
* missing / wrong key -> 401 ``AUTH_INVALID`` / ``AUTH_INVALID``;
* principal lacks the role -> 403 ``FORBIDDEN`` / ``ROLE_REQUIRED`` (+ ``required_role``);
* body names someone else on an authority action -> 403 ``IDENTITY_MISMATCH``;
* separation of duties -> 403 ``SELF_REVIEW_REFUSED`` / ``SELF_APPROVAL_REFUSED`` /
  ``DISTINCT_APPROVER_REQUIRED`` / ``SELF_CURATION_REFUSED`` / ``NOT_CANDIDATE_AUTHOR``.

Identity binding: the acting identity is always the principal. On *authority*
actions (kill switch, candidate decision, lesson curation) a body ``actor`` that
differs from the principal is refused. On *authoring* actions (orchestrate,
design, research/run) the old free-text ``actor`` field is kept for client
compatibility but is only a claim: recorded in the audit log, never used.
``actor_kind`` can only *downgrade* a human principal to machine; a machine
principal is always machine, so governor human-only rules cannot be bypassed.

Every attempt on a guarded route — refused at authentication, refused by role,
refused later by these rules or by the brain's governor, or accepted — is
appended to the same hash-chained audit log as the lifecycle routes, under the
action ``ai:<route>`` (e.g. ``ai:kill-switch``). Keys are never written.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Iterable

from fastapi import Depends, HTTPException, Request
from fastapi.security import APIKeyHeader

from services.chart_api.auth import API_KEY_HEADER, Principal, authenticate
from services.chart_api.security_store import get_store
from services.chart_api.v1.errors import Refusal, RefusalCode

API_KEY_SCHEME = APIKeyHeader(
    name=API_KEY_HEADER,
    scheme_name="ApiKeyAuth",
    auto_error=False,
    description="Per-principal API key (CHART_API_PRINCIPALS). Required on guarded /v1/ai and lifecycle routes.",
)

PUBLIC_POST = frozenset({"/v1/ai/analyze", "/v1/ai/explain", "/v1/ai/why", "/v1/ai/strategy/validate"})

ROLE_OF: dict[str, str] = {
    "/v1/ai/orchestrate": "author",
    "/v1/ai/narrate": "author",
    "/v1/ai/kill-switch": "operator",
    "/v1/ai/research/run": "author",
    "/v1/ai/strategy/design": "author",
    "/v1/ai/strategy/candidates/{cid}/backtest": "author",
    "/v1/ai/strategy/candidates/{cid}/review": "reviewer",
    "/v1/ai/strategy/candidates/{cid}/decision": "approver",
    "/v1/ai/memory/lessons": "author",
    "/v1/ai/memory/lessons/{lesson_id}/curate": "reviewer",
    "/v1/ai/predictions": "author",
    "/v1/ai/predictions/{pid}/mature": "author",
}

# Issued-evidence kind recording who ran the research loop that proposed a lesson,
# so a lesson proposed by the loop on a principal's behalf counts as theirs.
KIND_LESSON_ORIGIN = "ai_lesson_origin"


def forbidden(ai_code: str, message: str, **extra: Any) -> Refusal:
    return Refusal(RefusalCode.FORBIDDEN, message, {"ai_code": ai_code, **extra})


@dataclass
class AICaller:
    """The authenticated principal acting on one guarded AI request."""

    principal: Principal
    route: str
    claimed: str | None = None
    detail: dict[str, Any] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return self.principal.id

    def kind(self, requested: str | None = "human") -> str:
        """Machine principals are always machine; a human may only downgrade to machine."""
        if self.principal.kind == "machine" or requested == "machine":
            return "machine"
        return "human"

    def bind(self, claimed: str | None, *, strict: bool) -> str:
        """Return the acting id (the principal). ``strict`` refuses a body name that differs."""
        if claimed and claimed != self.principal.id:
            self.claimed = claimed
            if strict:
                raise forbidden("IDENTITY_MISMATCH", "actor must be the authenticated principal (or omitted)",
                                principal=self.principal.id)
        return self.principal.id


def _route_name(request: Request) -> str:
    route = request.scope.get("route")
    path = getattr(route, "path_format", None) or getattr(route, "path", None) or request.url.path
    return path[len("/v1/ai/"):] if path.startswith("/v1/ai/") else path


def _audit(route: str, outcome: str, principal: Principal | None, *, code: str | None = None,
           claimed: str | None = None, detail: dict[str, Any] | None = None) -> None:
    get_store().audit(
        action=f"ai:{route}",
        outcome=outcome,
        strategy_id=None,
        principal=principal.id if principal else None,
        roles=sorted(principal.roles) if principal else (),
        code=code,
        claimed_actor=claimed,
        detail=detail,
    )


def _refusal_code(exc: Exception) -> str:
    if isinstance(exc, Refusal):
        d = exc.detail if isinstance(exc.detail, dict) else {}
        return str(d.get("ai_code") or exc.code.value)
    return type(exc).__name__


def require_ai_role(role: str) -> Callable[..., Any]:
    """FastAPI dependency: authenticate ``X-API-Key``, require ``role``, audit the outcome."""

    async def _dependency(request: Request, x_api_key: str | None = Depends(API_KEY_SCHEME)):
        route = _route_name(request)
        params = dict(request.path_params)
        try:
            principal = authenticate(x_api_key)
        except HTTPException as exc:
            d = exc.detail if isinstance(exc.detail, dict) else {}
            ai_code = d.get("code", "AUTH_INVALID")
            _audit(route, "refused", None, code=ai_code, detail=params)
            raise Refusal(RefusalCode.AUTH_INVALID, d.get("message", "missing or invalid API key"),
                          {"ai_code": ai_code, "header": API_KEY_HEADER}) from None
        if not principal.has(role):
            _audit(route, "refused", principal, code="ROLE_REQUIRED", detail=params)
            raise forbidden("ROLE_REQUIRED", f"this action needs the {role!r} role", required_role=role)
        caller = AICaller(principal, route, detail=params)
        try:
            yield caller
        except BaseException as exc:
            _audit(route, "refused", principal, code=_refusal_code(exc), claimed=caller.claimed, detail=caller.detail)
            raise
        _audit(route, "accepted", principal, claimed=caller.claimed, detail=caller.detail)

    _dependency.__name__ = f"require_ai_{role}"
    return _dependency


def guard(role: str) -> Any:
    """``caller: AICaller = guard("author")`` — the dependency, ended before the response is sent."""
    return Depends(require_ai_role(role), scope="function")


# --------------------------------------------------------------------------- separation of duties


def originators(candidate: dict[str, Any] | None, lookup: Callable[[str], dict[str, Any] | None],
                max_depth: int = 64) -> set[str]:
    """Every author along a candidate's parent chain.

    A research-loop variant is authored by ``"research-loop"`` with ``parent_id``
    pointing at the root candidate the principal designed; the variant is still
    that principal's own work for review/approval purposes.
    """
    out: set[str] = set()
    seen: set[str] = set()
    cur = candidate
    while cur is not None and len(seen) < max_depth:
        cid = cur.get("candidate_id")
        if cid in seen:
            break
        seen.add(cid)
        if cur.get("author"):
            out.add(cur["author"])
        parent = cur.get("parent_id")
        cur = lookup(parent) if parent else None
    return out


def reviewer_of(candidate: dict[str, Any]) -> str | None:
    for item in reversed(candidate.get("history") or []):
        if item.get("to") == "awaiting_human_review":
            return item.get("actor")
    return None


def check_candidate_author(caller: AICaller, owners: Iterable[str]) -> None:
    if caller.id not in set(owners):
        raise forbidden("NOT_CANDIDATE_AUTHOR", "only the candidate's author may request its backtest")


def check_reviewer(caller: AICaller, owners: Iterable[str]) -> None:
    if caller.id in set(owners):
        raise forbidden("SELF_REVIEW_REFUSED", "the author cannot submit their own candidate for review")


def check_approver(caller: AICaller, owners: Iterable[str], reviewer: str | None) -> None:
    if caller.id in set(owners):
        raise forbidden("SELF_APPROVAL_REFUSED", "the approver must not be the candidate's author")
    if reviewer is not None and caller.id == reviewer:
        raise forbidden("DISTINCT_APPROVER_REQUIRED", "the approver must be a different principal from the reviewer")


def record_lesson_origin(lesson_id: str, principal_id: str) -> None:
    get_store().issue(KIND_LESSON_ORIGIN, lesson_id, strategy_id=lesson_id, issued_by=principal_id)


def lesson_proposers(lesson_id: str, first_version: dict[str, Any] | None) -> set[str]:
    out = {r["issued_by"] for r in get_store().lookup(KIND_LESSON_ORIGIN, lesson_id)}
    if first_version and first_version.get("actor"):
        out.add(first_version["actor"])
    return out


def check_curator(caller: AICaller, proposers: Iterable[str]) -> None:
    if caller.id in set(proposers):
        raise forbidden("SELF_CURATION_REFUSED", "the proposer cannot curate their own lesson")
