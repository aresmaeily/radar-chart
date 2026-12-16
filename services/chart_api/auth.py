"""API-key authentication and principals for the chart API — fail closed.

Agent 4 (wave 1) introduced fail-closed API keys on mutating lifecycle routes.
Agent 8 (wave 2, SEC-001) binds every key to a *principal* with roles, so the
server — not the request body — decides who is acting.

Configuration (read at request time; keys are never logged or echoed):

* ``CHART_API_PRINCIPALS`` — JSON list, or ``CHART_API_PRINCIPALS_FILE`` — path
  to a JSON file with the same list::

      [{"id": "alice", "roles": ["author"], "key": "<>=16 chars>"},
       {"id": "rita",  "roles": ["reviewer"], "key": "..."},
       {"id": "arthur","roles": ["approver"], "key": "..."},
       {"id": "ops",   "roles": ["operator"], "key": "..."}]

  Roles: ``author`` (create strategies, VALIDATED/BACKTESTED, issue backtest
  envelopes), ``reviewer`` (REVIEWED), ``approver`` (APPROVED,
  PAPER_ELIGIBLE), ``operator`` (migrated alert-ops kill-switch / dispatch /
  dead-letter). Optional ``"kind": "machine"`` marks a non-human principal.
* Legacy ``CHART_API_KEYS`` (comma-separated) / ``CHART_API_KEY``: each key is
  an anonymous single-owner principal ``key-<sha256[:8]>`` with roles
  ``author`` and ``operator`` only. A legacy key can never review or approve.

Failure modes:

* nothing configured, or a malformed principal config -> 503
  ``AUTH_NOT_CONFIGURED`` (no "open when unset" mode);
* missing / wrong ``X-API-Key`` -> 401 ``AUTH_INVALID`` (constant-time compare);
* authenticated but lacking the role -> 403 ``ROLE_REQUIRED``.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from dataclasses import dataclass
from pathlib import Path

from fastapi import Header, HTTPException

API_KEY_HEADER = "X-API-Key"
MIN_KEY_LEN = 16
ROLES = frozenset({"author", "reviewer", "approver", "operator"})
LEGACY_ROLES = frozenset({"author", "operator"})


@dataclass(frozen=True)
class Principal:
    id: str
    roles: frozenset[str]
    kind: str = "human"
    legacy: bool = False

    def has(self, role: str) -> bool:
        return role in self.roles

    def public(self) -> dict:
        return {"id": self.id, "roles": sorted(self.roles), "kind": self.kind}


class AuthConfigError(Exception):
    pass


def _key_fingerprint(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()[:8]


def configured_keys() -> list[str]:
    raw = os.getenv("CHART_API_KEYS") or os.getenv("CHART_API_KEY") or ""
    return [k.strip() for k in raw.split(",") if len(k.strip()) >= MIN_KEY_LEN]


def _principal_entries() -> list[dict] | None:
    raw = os.getenv("CHART_API_PRINCIPALS")
    path = os.getenv("CHART_API_PRINCIPALS_FILE")
    if not raw and path:
        try:
            raw = Path(path).read_text(encoding="utf-8")
        except OSError as exc:
            raise AuthConfigError("principal file unreadable") from exc
    if not raw:
        return None
    try:
        data = json.loads(raw)
    except ValueError as exc:
        raise AuthConfigError("principal config is not valid JSON") from exc
    if not isinstance(data, list):
        raise AuthConfigError("principal config must be a JSON list")
    return data


def load_principals() -> list[tuple[str, Principal]]:
    """(key, principal) pairs. Raises AuthConfigError on any malformed entry."""
    pairs: list[tuple[str, Principal]] = []
    entries = _principal_entries()
    seen_ids: set[str] = set()
    for entry in entries or []:
        if not isinstance(entry, dict):
            raise AuthConfigError("principal entry must be an object")
        pid, key, roles = entry.get("id"), entry.get("key"), entry.get("roles")
        kind = entry.get("kind", "human")
        if not isinstance(pid, str) or not pid.strip() or len(pid) > 128:
            raise AuthConfigError("principal id missing or invalid")
        if pid in seen_ids:
            raise AuthConfigError("duplicate principal id")
        if not isinstance(key, str) or len(key) < MIN_KEY_LEN:
            raise AuthConfigError("principal key missing or shorter than 16 chars")
        if not isinstance(roles, list) or not roles or not set(roles) <= ROLES:
            raise AuthConfigError("principal roles missing or unknown")
        if kind not in ("human", "machine"):
            raise AuthConfigError("principal kind must be human or machine")
        seen_ids.add(pid)
        pairs.append((key, Principal(id=pid, roles=frozenset(roles), kind=kind)))
    for key in configured_keys():
        pairs.append((key, Principal(id=f"key-{_key_fingerprint(key)}", roles=LEGACY_ROLES, legacy=True)))
    keys = [k for k, _ in pairs]
    if len(set(keys)) != len(keys):
        raise AuthConfigError("the same key is assigned to two principals")
    return pairs


def _refuse(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def authenticate(supplied: str | None) -> Principal:
    """Resolve the caller. Raises HTTPException 503/401 (fail closed)."""
    try:
        pairs = load_principals()
    except AuthConfigError:
        raise _refuse(503, "AUTH_NOT_CONFIGURED", "authentication is misconfigured; mutating routes are disabled") from None
    if not pairs:
        raise _refuse(503, "AUTH_NOT_CONFIGURED", "mutating routes are disabled until an API key (>=16 chars) is configured")
    match: Principal | None = None
    if supplied:
        given = supplied.encode()
        for key, principal in pairs:  # compare against every key: no early exit timing signal
            if hmac.compare_digest(given, key.encode()):
                match = principal
    if match is None:
        raise _refuse(401, "AUTH_INVALID", "missing or invalid API key")
    return match


def require_role(principal: Principal, role: str) -> None:
    if not principal.has(role):
        raise _refuse(403, "ROLE_REQUIRED", f"this action needs the {role!r} role")


def check_api_key(supplied: str | None) -> Principal:
    """Backward-compatible entry point (Agent 4): authenticate and return the principal."""
    return authenticate(supplied)


def peek_principal(supplied: str | None) -> Principal | None:
    """Best-effort identification that never raises (rate-limit bucketing, envelope issuance)."""
    if not supplied:
        return None
    try:
        return authenticate(supplied)
    except HTTPException:
        return None


async def require_api_key(x_api_key: str | None = Header(default=None, alias=API_KEY_HEADER)) -> Principal:
    return check_api_key(x_api_key)
