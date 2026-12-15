"""API-key authentication for mutating chart API routes — fail closed.

* Keys come from ``CHART_API_KEYS`` (comma-separated) or ``CHART_API_KEY``.
  They are read from the environment at request time and never logged or
  echoed.
* No key configured -> every mutating route answers 503 ``AUTH_NOT_CONFIGURED``.
  There is no "open when unset" mode.
* Missing or wrong ``X-API-Key`` -> 401 ``AUTH_INVALID``. Comparison is
  constant-time.

Read-only routes stay public; a mutation is anything that changes server-side
state (today: the strategy lifecycle registry).
"""

from __future__ import annotations

import hmac
import os

from fastapi import Header, HTTPException

API_KEY_HEADER = "X-API-Key"


def configured_keys() -> list[str]:
    raw = os.getenv("CHART_API_KEYS") or os.getenv("CHART_API_KEY") or ""
    return [k.strip() for k in raw.split(",") if len(k.strip()) >= 16]


def check_api_key(supplied: str | None) -> None:
    keys = configured_keys()
    if not keys:
        raise HTTPException(
            status_code=503,
            detail={"code": "AUTH_NOT_CONFIGURED", "message": "mutating routes are disabled until an API key (>=16 chars) is configured"},
        )
    if not supplied or not any(hmac.compare_digest(supplied.encode(), k.encode()) for k in keys):
        raise HTTPException(status_code=401, detail={"code": "AUTH_INVALID", "message": "missing or invalid API key"})


async def require_api_key(x_api_key: str | None = Header(default=None, alias=API_KEY_HEADER)) -> None:
    check_api_key(x_api_key)
