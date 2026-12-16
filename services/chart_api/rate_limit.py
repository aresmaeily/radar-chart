"""In-memory token-bucket rate limiting per API principal or client IP.

Scope (see ``security_middleware.RateLimitMiddleware``): mutating methods
(POST/PUT/PATCH/DELETE) on every route, and every method on AI routes
(``/v1/ai/*``, ``/api/v10/chart/analysis``). Reads are not limited.

Bucket key: the authenticated principal when ``X-API-Key`` resolves to one,
otherwise the client IP. Unknown/junk keys fall back to the IP bucket, so
rotating random keys cannot mint fresh buckets.

Configuration (read per request, so operators can tune without restart):

* ``CHART_RATE_LIMIT_PER_MINUTE`` (default 120) / ``CHART_RATE_LIMIT_BURST``
  (default 60) — mutating routes;
* ``CHART_AI_RATE_LIMIT_PER_MINUTE`` / ``CHART_AI_RATE_LIMIT_BURST`` — AI routes;
  default to the general values when those are set, else 30 / 10.

Single-process only: buckets live in this process's memory (documented limit;
a multi-worker deployment needs a shared store).
"""

from __future__ import annotations

import os
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass

MAX_BUCKETS = 10_000


@dataclass
class TokenBucket:
    capacity: float
    refill_per_second: float
    now: float
    tokens: float = -1.0

    def __post_init__(self) -> None:
        if self.tokens < 0:
            self.tokens = self.capacity
        self.updated = self.now

    def _refill(self, now: float) -> None:
        elapsed = max(0.0, now - self.updated)
        self.tokens = min(self.capacity, self.tokens + elapsed * self.refill_per_second)
        self.updated = now

    def take(self, now: float) -> bool:
        self._refill(now)
        if self.tokens >= 1.0:
            self.tokens -= 1.0
            return True
        return False

    def retry_after(self) -> float:
        missing = max(0.0, 1.0 - self.tokens)
        return missing / self.refill_per_second if self.refill_per_second > 0 else 60.0


_BUCKETS: "OrderedDict[tuple[str, str], TokenBucket]" = OrderedDict()
_LOCK = threading.Lock()


def _num(name: str) -> float | None:
    raw = (os.getenv(name) or "").strip()
    if not raw:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if value > 0 else None


def limits(kind: str) -> tuple[float, float]:
    """(per_minute, burst) for 'mutating' or 'ai'."""
    general_rate = _num("CHART_RATE_LIMIT_PER_MINUTE")
    general_burst = _num("CHART_RATE_LIMIT_BURST")
    if kind == "ai":
        rate = _num("CHART_AI_RATE_LIMIT_PER_MINUTE") or general_rate or 30.0
        burst = _num("CHART_AI_RATE_LIMIT_BURST") or general_burst or 10.0
        return rate, burst
    return general_rate or 120.0, general_burst or 60.0


def check(kind: str, key: str, now: float | None = None) -> tuple[bool, float]:
    """Take one token. Returns (allowed, retry_after_seconds)."""
    now = time.monotonic() if now is None else now
    rate, burst = limits(kind)
    with _LOCK:
        bucket = _BUCKETS.get((kind, key))
        if bucket is None or bucket.capacity != burst or abs(bucket.refill_per_second - rate / 60.0) > 1e-12:
            bucket = TokenBucket(capacity=burst, refill_per_second=rate / 60.0, now=now)
            _BUCKETS[(kind, key)] = bucket
        _BUCKETS.move_to_end((kind, key))
        while len(_BUCKETS) > MAX_BUCKETS:
            _BUCKETS.popitem(last=False)
        allowed = bucket.take(now)
        return allowed, (0.0 if allowed else bucket.retry_after())


def reset_buckets() -> None:
    with _LOCK:
        _BUCKETS.clear()
