"""/v1/ai/* refusals use the shared v1 envelope and the closed RefusalCode enum."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from services.ai_brain.http_errors import ai_refusal, v1_code
from services.chart_api.v1.errors import STATUS, RefusalCode


@pytest.mark.parametrize("ai_code,expected", [
    ("LLM_PROVIDER_DISABLED", RefusalCode.ENGINE_UNAVAILABLE),
    ("AI2_DISABLED_G2_NOT_PASSED", RefusalCode.ENGINE_UNAVAILABLE),
    ("KILL_SWITCH_ENGAGED", RefusalCode.ENGINE_UNAVAILABLE),
    ("HUMAN_APPROVAL_REQUIRED", RefusalCode.LIFECYCLE_REFUSED),
    ("BROKER_ORDERS_FORBIDDEN", RefusalCode.LIFECYCLE_REFUSED),
    ("BUDGET_ABOVE_CEILING", RefusalCode.PARAM_OUT_OF_BOUNDS),
    ("UNKNOWN_CANDIDATE", RefusalCode.NOT_FOUND),
    ("NO_BARS_BEFORE_CUTOFF", RefusalCode.INPUT_UNAVAILABLE),
    ("SOMETHING_NEW", RefusalCode.INVALID_INPUT),
])
def test_ai_codes_map_to_closed_v1_codes(ai_code, expected):
    assert v1_code(ai_code) is expected
    r = ai_refusal(ai_code, "m")
    assert r.status == STATUS[expected]
    body = r.body()
    assert body["api_version"] == "1" and body["error"]["detail"]["ai_code"] == ai_code


def test_every_ai_route_documents_422_and_503_with_the_shared_envelope(monkeypatch):
    for g in ("AI2_ENABLED", "LLM_PROVIDER_ENABLED", "SCHEDULER_ENABLED", "LIVE_MARKET_DATA_ENABLED"):
        monkeypatch.delenv(g, raising=False)
    from services.chart_api.app import create_app

    spec = TestClient(create_app(include_routers=False)).get("/openapi.json").json()
    ai = {p: o for p, o in spec["paths"].items() if p.startswith("/v1/ai/")}
    assert len(ai) >= 20
    for path, ops in ai.items():
        for method, op in ops.items():
            for status in ("422", "503"):
                ref = op["responses"][status]["content"]["application/json"]["schema"]["$ref"]
                assert ref.endswith("/RefusalEnvelope"), (method, path, status)
