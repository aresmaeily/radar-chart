"""The chart service must stand alone: no website shell, no egress seams."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))

from services.chart_api.app import CHART_ROUTERS, FORBIDDEN_MODULES, create_app  # noqa: E402


def test_service_boots_without_website_modules():
    app = create_app()
    client = TestClient(app)
    health = client.get("/health")
    assert health.status_code == 200
    body = health.json()
    assert body["website_required"] is False
    assert body["data_class"] == "SYNTHETIC_OR_PAPER"


def test_forbidden_modules_are_not_imported():
    """Proved in a clean interpreter, free of this repo's test-only shim."""
    names = ",".join(repr(n) for n in FORBIDDEN_MODULES)
    code = (
        "import sys;sys.path.insert(0,'.');"
        "from services.chart_api.app import create_app;"
        "app=create_app();"
        f"bad=[n for n in ({names},) if n in sys.modules];"
        "print('LEAKED:'+','.join(bad) if bad else 'CLEAN')"
    )
    out = subprocess.run(
        [sys.executable, "-c", code], cwd=REPO_ROOT, capture_output=True, text=True, timeout=180
    )
    assert out.returncode == 0, out.stderr
    assert "CLEAN" in out.stdout, out.stdout + out.stderr


def test_every_mounted_router_is_chart_facing():
    assert CHART_ROUTERS, "no routers mounted"
    for module_name, _ in CHART_ROUTERS:
        assert module_name.startswith("app.api."), module_name
        tail = module_name.split(".")[-1]
        assert tail not in {"routes", "auth", "scheduler_api", "ai2_generation_api", "ai_ma_api"}


def test_governance_endpoint_reports_all_gates_closed(monkeypatch):
    for flag in (
        "AI2_ENABLED",
        "SCHEDULER_ENABLED",
        "LIVE_MARKET_DATA_ENABLED",
        "BROKER_ORDERS_ENABLED",
        "EXTERNAL_NOTIFICATIONS_ENABLED",
        "LLM_PROVIDER_ENABLED",
    ):
        monkeypatch.delenv(flag, raising=False)

    client = TestClient(create_app())
    gates = client.get("/governance").json()["gates"]
    assert all(value is False for value in gates.values()), gates


def test_unsafe_gate_refuses_startup(monkeypatch):
    monkeypatch.setenv("BROKER_ORDERS_ENABLED", "1")
    import pytest

    from services.chart_api.governance import GovernanceViolation, assert_safe

    with pytest.raises(GovernanceViolation):
        assert_safe()


def test_clean_checkout_build_contract():
    """The service imports from a plain checkout with only requirements installed."""
    code = (
        "import sys;sys.path.insert(0,'.');"
        "from services.chart_api.app import create_app;"
        "app=create_app();print(len(app.routes)>0)"
    )
    out = subprocess.run(
        [sys.executable, "-c", code], cwd=REPO_ROOT, capture_output=True, text=True, timeout=180
    )
    assert out.returncode == 0, out.stderr
    assert "True" in out.stdout
