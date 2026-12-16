"""Test-only API keys for the AI Brain HTTP tests (Agent 8, SEC-016).

Since SEC-016 every mutating ``/v1/ai/*`` route except analyze / explain / why /
strategy/validate needs ``X-API-Key`` and a role. The AI tests were written
before that and exercise brain behaviour, not authentication (which is covered
by ``tests/security/test_sec016_ai_routes_authz.py``). This fixture only
supplies credentials; no request body and no assertion in ``tests/ai`` changes.

Principals (test strings, created per test):

* ``qa``    — human, ``author`` + ``operator``: designs, runs, proposes, engages the switch;
* ``owner`` — human, ``reviewer`` + ``approver`` + ``operator``: reviews, curates, decides, releases;
* ``bot``   — **machine**, ``reviewer`` + ``approver`` + ``operator``: the governor's
  human-only rules must still refuse it (the tests assert exactly that).

Which key a request carries: the principal named by the body ``actor`` when it
is one of the three, otherwise the default holder of the route's role
(author -> qa, reviewer/approver -> owner, operator -> qa). A request that
already sets ``X-API-Key`` is left untouched.
"""

from __future__ import annotations

import json
import re

import pytest
from fastapi.testclient import TestClient

KEYS = {
    "qa": "qa-author-operator-key-0123456789",
    "owner": "owner-reviewer-approver-key-01234",
    "bot": "bot-machine-reviewer-key-0123456",
}

PRINCIPALS = [
    {"id": "qa", "roles": ["author", "operator"], "key": KEYS["qa"]},
    {"id": "owner", "roles": ["reviewer", "approver", "operator"], "key": KEYS["owner"]},
    {"id": "bot", "roles": ["reviewer", "approver", "operator"], "kind": "machine", "key": KEYS["bot"]},
]

DEFAULT_FOR_ROLE = {"author": "qa", "reviewer": "owner", "approver": "owner", "operator": "qa"}


def _route_patterns() -> list[tuple[re.Pattern[str], str]]:
    from services.chart_api.ai_authz import ROLE_OF

    return [(re.compile("^" + re.sub(r"\\\{[^}]+\\\}", "[^/]+", re.escape(p)) + "$"), role) for p, role in ROLE_OF.items()]


@pytest.fixture(autouse=True)
def ai_test_keys(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHART_API_PRINCIPALS", json.dumps(PRINCIPALS))
    patterns = _route_patterns()
    original = TestClient.request

    def request(self, method, url, *args, **kwargs):
        headers = dict(kwargs.get("headers") or {})
        if method.upper() == "POST" and not any(k.lower() == "x-api-key" for k in headers):
            path = str(url).split("?", 1)[0]
            role = next((r for rx, r in patterns if rx.match(path)), None)
            if role is not None:
                body = kwargs.get("json")
                actor = body.get("actor") if isinstance(body, dict) else None
                who = actor if actor in KEYS else DEFAULT_FOR_ROLE[role]
                headers["X-API-Key"] = KEYS[who]
                kwargs["headers"] = headers
        return original(self, method, url, *args, **kwargs)

    monkeypatch.setattr(TestClient, "request", request)
    yield
