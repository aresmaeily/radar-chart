"""Pure-ASGI security middleware for the chart API (Agent 8, wave 2).

Installed by ``app.create_app`` in this order (outermost first)::

    SecurityHeadersMiddleware  -> every response, including 413/429/401
    RateLimitMiddleware        -> token bucket on mutating + AI routes
    BodyLimitMiddleware        -> SEC-005, 413 before the app parses anything
    OpsGuardMiddleware         -> SEC-004, fail-closed guard for migrated alert-ops
    MigratedMutationGuardMiddleware -> SEC-W4-001/002, upstream version registry + user indicators
    (CORS, request-id, routers)

All refusals use the legacy ``{"detail": {"code", "message"}}`` body, or the
v1 refusal envelope for ``/v1/*`` paths.
"""

from __future__ import annotations

import json
import os
import re
from typing import Any, Awaitable, Callable

from fastapi import HTTPException

from services.chart_api import rate_limit
from services.chart_api.auth import authenticate, peek_principal, require_role

Scope = dict[str, Any]
Receive = Callable[[], Awaitable[dict[str, Any]]]
Send = Callable[[dict[str, Any]], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

DEFAULT_MAX_BODY = 1_048_576
BODY_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
MUTATING = BODY_METHODS
AI_PREFIXES = ("/v1/ai/", "/api/v10/chart/analysis")
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
DOCS_PATHS = ("/docs", "/redoc")


def max_body_bytes() -> int:
    raw = (os.getenv("CHART_MAX_BODY_BYTES") or "").strip()
    try:
        value = int(raw) if raw else DEFAULT_MAX_BODY
    except ValueError:
        value = DEFAULT_MAX_BODY
    return value if value > 0 else DEFAULT_MAX_BODY


def _header(scope: Scope, name: bytes) -> str | None:
    for k, v in scope.get("headers") or []:
        if k.lower() == name:
            return v.decode("latin-1")
    return None


def _normalise(path: str) -> str:
    return re.sub(r"/{2,}", "/", path).lower()


async def _refuse(scope: Scope, send: Send, status: int, code: str, message: str, extra_headers: list[tuple[bytes, bytes]] | None = None) -> None:
    path = scope.get("path", "")
    if path.startswith("/v1/"):
        body = {"api_version": "1", "error": {"code": code, "message": message, "detail": None}}
    else:
        body = {"detail": {"code": code, "message": message}}
    raw = json.dumps(body).encode()
    headers = [(b"content-type", b"application/json"), (b"content-length", str(len(raw)).encode())] + (extra_headers or [])
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": raw})


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope.get("path", "")
        is_docs = path.startswith(DOCS_PATHS)

        async def send_with_headers(message: dict[str, Any]) -> None:
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in {
                    b"x-content-type-options", b"referrer-policy", b"x-frame-options", b"content-security-policy"}]
                headers += [
                    (b"x-content-type-options", b"nosniff"),
                    (b"referrer-policy", b"no-referrer"),
                    (b"x-frame-options", b"DENY"),
                ]
                if not is_docs:  # Swagger UI needs its own inline bootstrap; docs are opt-in (CHART_API_DOCS=1)
                    headers.append((b"content-security-policy", API_CSP.encode()))
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


class BodyLimitMiddleware:
    """Refuse bodies over ``CHART_MAX_BODY_BYTES`` (default 1 MiB) with 413.

    A declared Content-Length over the limit is refused without reading. Bodies
    are otherwise read (up to the limit) and replayed to the app, so a chunked
    or lying-Content-Length body is still capped before the app parses it.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method", "GET").upper() not in BODY_METHODS:
            await self.app(scope, receive, send)
            return
        limit = max_body_bytes()
        declared = _header(scope, b"content-length")
        if declared is not None:
            try:
                if int(declared) > limit:
                    await _refuse(scope, send, 413, "PAYLOAD_TOO_LARGE", f"request body exceeds {limit} bytes")
                    return
            except ValueError:
                await _refuse(scope, send, 400, "INVALID_INPUT", "invalid Content-Length")
                return
        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            size += len(chunk)
            if size > limit:
                await _refuse(scope, send, 413, "PAYLOAD_TOO_LARGE", f"request body exceeds {limit} bytes")
                return
            chunks.append(chunk)
            if not message.get("more_body", False):
                break
        body = b"".join(chunks)
        replayed = False

        async def replay() -> dict[str, Any]:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = _normalise(scope.get("path", ""))
        method = scope.get("method", "GET").upper()
        kind = "ai" if path.startswith(AI_PREFIXES) else ("mutating" if method in MUTATING else None)
        if kind is None or method == "OPTIONS":
            await self.app(scope, receive, send)
            return
        principal = peek_principal(_header(scope, b"x-api-key"))
        if principal is not None:
            key = f"p:{principal.id}"
        else:
            client = scope.get("client") or ("unknown", 0)
            key = f"ip:{client[0]}"
        allowed, retry = rate_limit.check(kind, key)
        if not allowed:
            seconds = max(1, int(retry + 0.999))
            await _refuse(scope, send, 429, "RATE_LIMITED", f"too many requests; retry in {seconds}s",
                          [(b"retry-after", str(seconds).encode())])
            return
        await self.app(scope, receive, send)


class OpsGuardMiddleware:
    """SEC-004: the migrated alert-ops kill-switch / dispatch / dead-letter routes
    fail open upstream when its own API_KEY is unset. Guard them here with the
    chart principals: an ``operator`` role is required; no configured key means
    nobody is authorised (401), never "open"."""

    PREFIX = "/api/alerts/ops"
    PUBLIC = {("GET", "/api/alerts/ops/status")}

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = _normalise(scope.get("path", "")).rstrip("/") or "/"
        method = scope.get("method", "GET").upper()
        if (path == self.PREFIX or path.startswith(self.PREFIX + "/")) and (method, path) not in self.PUBLIC and method != "OPTIONS":
            try:
                principal = authenticate(_header(scope, b"x-api-key"))
                require_role(principal, "operator")
            except HTTPException as exc:
                detail = exc.detail if isinstance(exc.detail, dict) else {"code": "AUTH_INVALID", "message": "unauthorized"}
                status = 401 if exc.status_code == 503 else exc.status_code
                await _refuse(scope, send, status, detail["code"], detail["message"])
                return
        await self.app(scope, receive, send)


class MigratedMutationGuardMiddleware:
    """SEC-W4-001 / SEC-W4-002 (wave 4): mutating routes of the verbatim
    upstream routers that chart_api mounts without any authentication.

    * ``POST /api/v10/strategylab/versions[/{id}/promote]`` — the upstream
      in-memory version registry takes ``approve: true`` from the request body
      and promotes on any caller's word: anonymous self-approval with no author
      identity, so author/reviewer/approver separation cannot be enforced there.
      The governed lifecycle is ``/v1/lifecycle``; these two routes are refused
      for everyone (403 ``LIFECYCLE_GOVERNED``). ``GET /versions`` stays open.
    * ``/api/v10/user-indicators`` install / import / uninstall / enable /
      disable change shared server state and recorded a body-claimed author:
      an ``author`` principal is now required (``POST /validate`` is pure
      computation and stays open).

    Every refusal and every accepted guarded attempt writes a hash-chained
    ``audit_log`` row (action ``migrated:<route>``). The upstream modules are
    not edited.
    """

    VERSIONS = "/api/v10/strategylab/versions"
    USER_INDICATORS = "/api/v10/user-indicators"
    OPEN = {("POST", "/api/v10/user-indicators/validate")}

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    @staticmethod
    def _audit(action: str, outcome: str, principal: Any, code: str | None, path: str, method: str) -> None:
        from services.chart_api.security_store import get_store

        get_store().audit(
            action=action, outcome=outcome, strategy_id=None,
            principal=getattr(principal, "id", None), roles=tuple(getattr(principal, "roles", ()) or ()),
            code=code, detail={"path": path, "method": method},
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        method = scope.get("method", "GET").upper()
        if method not in MUTATING:
            await self.app(scope, receive, send)
            return
        path = _normalise(scope.get("path", "")).rstrip("/") or "/"
        if path == self.VERSIONS or path.startswith(self.VERSIONS + "/"):
            principal = peek_principal(_header(scope, b"x-api-key"))
            self._audit("migrated:strategylab-versions", "refused", principal, "LIFECYCLE_GOVERNED", path, method)
            await _refuse(scope, send, 403, "LIFECYCLE_GOVERNED",
                          "strategy approval/promotion is governed by /v1/lifecycle (author, reviewer and approver are "
                          "separate authenticated principals); the unauthenticated upstream version registry is disabled")
            return
        if (path == self.USER_INDICATORS or path.startswith(self.USER_INDICATORS + "/")) and (method, path) not in self.OPEN:
            try:
                principal = authenticate(_header(scope, b"x-api-key"))
                require_role(principal, "author")
            except HTTPException as exc:
                detail = exc.detail if isinstance(exc.detail, dict) else {"code": "AUTH_INVALID", "message": "unauthorized"}
                status = 401 if exc.status_code == 503 else exc.status_code
                self._audit("migrated:user-indicators", "refused", peek_principal(_header(scope, b"x-api-key")),
                            detail["code"], path, method)
                await _refuse(scope, send, status, detail["code"], detail["message"])
                return
            self._audit("migrated:user-indicators", "accepted", principal, None, path, method)
        await self.app(scope, receive, send)
