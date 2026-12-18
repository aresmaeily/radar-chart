"""Auth for mutating quant routes: Agent 8's principals (services/chart_api/auth.py).

Mutating quant routes (POST /v1/backtest, POST /v1/walkforward, POST/DELETE
/v1/alerts*, POST /v1/alerts/evaluate) need an API key whose principal holds
the ``author`` role. Fail closed, with the same envelope as the /v1/ai routes
(services/chart_api/ai_authz.py, SEC-016) so a client handles one shape:
no principals configured -> 401 AUTH_INVALID, ``detail.ai_code`` AUTH_NOT_CONFIGURED
(was 503 before wave 3); missing/wrong key -> 401 AUTH_INVALID, ``ai_code``
AUTH_INVALID; wrong role -> 403 FORBIDDEN, ``ai_code`` ROLE_REQUIRED.
Body size and rate limits come from Agent 8's app-wide middleware.
Read-only computation routes (indicator compute, screener, catalogs, GET
results) stay open like /v1/constructions.
"""

from __future__ import annotations

from fastapi import Header, HTTPException

from services.chart_api.auth import API_KEY_HEADER, Principal, authenticate, require_role
from services.chart_api.v1.errors import Refusal, RefusalCode

_MAP = {"ROLE_REQUIRED": "FORBIDDEN"}


async def require_author(x_api_key: str | None = Header(default=None, alias=API_KEY_HEADER)) -> Principal:
    try:
        principal = authenticate(x_api_key)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        code = detail.get("code", "AUTH_INVALID")
        raise Refusal(RefusalCode.AUTH_INVALID, detail.get("message", "missing or invalid API key"),
                      {"ai_code": code, "header": API_KEY_HEADER}) from None
    try:
        require_role(principal, "author")
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {}
        code = detail.get("code", "ROLE_REQUIRED")
        raise Refusal(_MAP.get(code, code), detail.get("message", "forbidden"),
                      {"ai_code": code, "required_role": "author"}) from None
    return principal
