"""Typed refusals for the v1 API.

Every non-2xx answer from a /v1 route has the same body:
``{"api_version": "1", "error": {"code": <RefusalCode>, "message": str, "detail": any}}``.
Codes are a closed enum so clients can branch on them; messages are for humans.
"""

from __future__ import annotations

from enum import Enum
from typing import Any

from pydantic import BaseModel


class RefusalCode(str, Enum):
    INVALID_INPUT = "INVALID_INPUT"
    UNKNOWN_INSTRUMENT = "UNKNOWN_INSTRUMENT"
    AMBIGUOUS_INSTRUMENT = "AMBIGUOUS_INSTRUMENT"
    UNKNOWN_CALENDAR = "UNKNOWN_CALENDAR"
    UNKNOWN_CONSTRUCTION = "UNKNOWN_CONSTRUCTION"
    UNKNOWN_INDICATOR = "UNKNOWN_INDICATOR"
    INPUT_UNAVAILABLE = "INPUT_UNAVAILABLE"
    UNSUPPORTED_TIMEFRAME = "UNSUPPORTED_TIMEFRAME"
    INVALID_TRANSFORMATION = "INVALID_TRANSFORMATION"
    PARAM_OUT_OF_BOUNDS = "PARAM_OUT_OF_BOUNDS"
    LIVE_DATA_GATED = "LIVE_DATA_GATED"
    RANGE_TOO_LARGE = "RANGE_TOO_LARGE"
    PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"
    VERSION_UNSUPPORTED = "VERSION_UNSUPPORTED"
    AUTH_NOT_CONFIGURED = "AUTH_NOT_CONFIGURED"
    AUTH_INVALID = "AUTH_INVALID"
    FORBIDDEN = "FORBIDDEN"  # Agent 8: authenticated principal lacks the role / separation-of-duties
    RATE_LIMITED = "RATE_LIMITED"  # Agent 8: token bucket exhausted (emitted by security middleware)
    NOT_FOUND = "NOT_FOUND"
    CONFLICT = "CONFLICT"
    LIFECYCLE_REFUSED = "LIFECYCLE_REFUSED"
    ENGINE_UNAVAILABLE = "ENGINE_UNAVAILABLE"
    ENGINE_ERROR = "ENGINE_ERROR"


STATUS = {
    RefusalCode.INVALID_INPUT: 422,
    RefusalCode.UNKNOWN_INSTRUMENT: 404,
    RefusalCode.AMBIGUOUS_INSTRUMENT: 409,
    RefusalCode.UNKNOWN_CALENDAR: 404,
    RefusalCode.UNKNOWN_CONSTRUCTION: 404,
    RefusalCode.UNKNOWN_INDICATOR: 404,
    RefusalCode.INPUT_UNAVAILABLE: 422,
    RefusalCode.UNSUPPORTED_TIMEFRAME: 422,
    RefusalCode.INVALID_TRANSFORMATION: 422,
    RefusalCode.PARAM_OUT_OF_BOUNDS: 422,
    RefusalCode.LIVE_DATA_GATED: 403,
    RefusalCode.RANGE_TOO_LARGE: 422,
    RefusalCode.PAYLOAD_TOO_LARGE: 413,
    RefusalCode.VERSION_UNSUPPORTED: 400,
    RefusalCode.AUTH_NOT_CONFIGURED: 503,
    RefusalCode.AUTH_INVALID: 401,
    RefusalCode.FORBIDDEN: 403,
    RefusalCode.RATE_LIMITED: 429,
    RefusalCode.NOT_FOUND: 404,
    RefusalCode.CONFLICT: 409,
    RefusalCode.LIFECYCLE_REFUSED: 409,
    RefusalCode.ENGINE_UNAVAILABLE: 503,
    RefusalCode.ENGINE_ERROR: 500,
}


class RefusalBody(BaseModel):
    code: RefusalCode
    message: str
    detail: Any = None


class RefusalEnvelope(BaseModel):
    api_version: str = "1"
    error: RefusalBody


class Refusal(Exception):
    def __init__(self, code: RefusalCode | str, message: str, detail: Any = None) -> None:
        try:
            self.code = RefusalCode(code)
        except ValueError:
            self.code = RefusalCode.ENGINE_ERROR
            detail = {"engine_code": str(code), **({"detail": detail} if detail is not None else {})}
        super().__init__(message)
        self.message = message
        self.detail = detail

    @property
    def status(self) -> int:
        return STATUS[self.code]

    def body(self) -> dict[str, Any]:
        return RefusalEnvelope(error=RefusalBody(code=self.code, message=self.message, detail=self.detail)).model_dump(mode="json")


REFUSAL_RESPONSES = {
    400: {"model": RefusalEnvelope},
    401: {"model": RefusalEnvelope},
    403: {"model": RefusalEnvelope},
    404: {"model": RefusalEnvelope},
    409: {"model": RefusalEnvelope},
    413: {"model": RefusalEnvelope},
    422: {"model": RefusalEnvelope},
    503: {"model": RefusalEnvelope},
}
