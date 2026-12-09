"""AI chart analysis with AI-2 disabled.

The feature is a seam, and the seam's live behaviour is refusal. These tests
require the refusal, require it to be specific and auditable, and require the
module to contain no network or execution surface.
"""

from __future__ import annotations

import inspect

import pytest

from services.chart_api import ai_analysis
from services.chart_api.ai_analysis import (
    ADVISORY_ONLY,
    AnalysisDisabled,
    AnalysisRequest,
    analyse,
    audit_record,
)
from services.chart_api.governance import Gates


def bars(count: int = 50) -> list[dict]:
    return [
        {"time": 1_700_000_000_000 + i * 86_400_000, "open": 100 + i, "high": 102 + i, "low": 99 + i, "close": 101 + i}
        for i in range(count)
    ]


def request(**overrides) -> AnalysisRequest:
    base = dict(symbol="TEST", timeframe="1D", bars=bars(), question="what is the trend?")
    base.update(overrides)
    return AnalysisRequest(**base)


@pytest.fixture(autouse=True)
def closed_gates(monkeypatch: pytest.MonkeyPatch):
    for name in (
        "AI2_ENABLED",
        "SCHEDULER_ENABLED",
        "LIVE_MARKET_DATA_ENABLED",
        "BROKER_ORDERS_ENABLED",
        "EXTERNAL_NOTIFICATIONS_ENABLED",
        "LLM_PROVIDER_ENABLED",
    ):
        monkeypatch.delenv(name, raising=False)


def test_analysis_refuses_while_ai2_is_disabled():
    with pytest.raises(AnalysisDisabled) as exc:
        analyse(request())
    assert exc.value.code == "AI2_DISABLED"
    assert "AI2_ENABLED=0" in str(exc.value)


def test_the_refusal_survives_an_llm_provider_gate_being_open(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("LLM_PROVIDER_ENABLED", "1")
    with pytest.raises(AnalysisDisabled) as exc:
        analyse(request())
    assert exc.value.code == "AI2_DISABLED"


def test_an_open_ai2_gate_still_produces_no_analysis_without_a_provider(monkeypatch: pytest.MonkeyPatch):
    """Opening the gate is a governance decision, not an implementation of AI-2."""
    monkeypatch.setenv("AI2_ENABLED", "1")
    with pytest.raises(AnalysisDisabled) as exc:
        analyse(request())
    assert exc.value.code == "AI2_NO_PROVIDER"


def test_the_audit_record_is_produced_even_when_the_call_is_refused():
    record = audit_record(request())
    assert record.outcome == "refused"
    assert record.advisory_only is True
    assert record.prompt_version == "chart-analysis/1"
    assert record.fields["mode"] == ADVISORY_ONLY
    assert record.fields["gate_open"] is False
    assert record.fields["summary"]["window"] == 50


def test_the_audit_record_reports_the_gate_state_honestly(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AI2_ENABLED", "1")
    record = audit_record(request(), gates=Gates.from_env())
    assert record.fields["gate_open"] is True
    assert record.outcome == "attempted"


def test_the_prompt_is_bounded_to_a_window_not_the_whole_series():
    record = audit_record(request(bars=bars(2000)))
    assert record.bar_count == 2000
    assert record.fields["summary"]["window"] == ai_analysis.MAX_BARS_IN_PROMPT


def test_a_request_needs_bars_and_a_symbol():
    with pytest.raises(ValueError):
        AnalysisRequest(symbol="", timeframe="1D", bars=bars())
    with pytest.raises(ValueError):
        AnalysisRequest(symbol="TEST", timeframe="1D", bars=[])


def test_synthetic_data_is_carried_into_the_audit_record():
    record = audit_record(request())
    assert record.trust == "SYNTHETIC_OR_PAPER"


def test_the_module_has_no_network_or_execution_surface():
    source = inspect.getsource(ai_analysis)
    for forbidden in ("requests", "httpx", "urllib", "aiohttp", "openai", "anthropic", "socket"):
        assert forbidden not in source, f"ai_analysis must not reference {forbidden}"
    assert "subprocess" not in source
    assert "exec(" not in source


def test_the_module_cannot_change_a_lifecycle_state():
    source = inspect.getsource(ai_analysis)
    assert "lifecycle" not in source.lower() or "lifecycle registry" in source
    assert "LifecycleState" not in source
