"""Wave 4 independent review (Agent 8): every mutating route of the full chart
API is either authenticated or explicitly listed as pure computation.

The inventory is read from the running FastAPI app (all routers mounted,
including the verbatim upstream ones). A NEW POST/PUT/PATCH/DELETE route that
is neither guarded nor listed in ``OPEN_PURE`` (with a reason) fails
``test_every_mutating_route_is_classified``. Every guarded route is then hit
anonymously and with a wrong key against the real app and must be refused.

Also covers SEC-W4-001 (upstream strategy version registry: anonymous
``approve: true`` + promote) and SEC-W4-002 (anonymous user-indicator
install/uninstall/enable/disable with a body-claimed author).
"""

from __future__ import annotations

import re

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from tests.security.conftest import h

MUTATING = {"POST", "PUT", "PATCH", "DELETE"}

# Guarded by a FastAPI dependency that authenticates and checks a role.
AUTH_DEPENDENCIES = {"require_ai_role.<locals>._dependency", "require_author", "require_api_key"}

# Guarded inside the handler by services/chart_api/lifecycle_guard.py (principal + role + SoD).
HANDLER_GUARDED = {
    ("POST", "/api/v10/chart/lifecycle"),
    ("POST", "/api/v10/chart/lifecycle/{strategy_id}/transition"),
    ("POST", "/api/v10/chart/lifecycle/{strategy_id}/validation-report"),
    ("POST", "/v1/lifecycle"),
    ("POST", "/v1/lifecycle/{strategy_id}/transition"),
    ("POST", "/v1/lifecycle/{strategy_id}/validation-report"),
}

# Guarded by pure-ASGI middleware in services/chart_api/security_middleware.py.
MIDDLEWARE_GUARDED = {
    ("POST", "/api/alerts/ops/kill-switch"),  # OpsGuard (SEC-004), operator
    ("POST", "/api/alerts/ops/dispatch"),  # OpsGuard (SEC-004), operator
    ("POST", "/api/v10/strategylab/versions"),  # SEC-W4-001, refused for everyone
    ("POST", "/api/v10/strategylab/versions/{version_id}/promote"),  # SEC-W4-001
    ("POST", "/api/v10/user-indicators"),  # SEC-W4-002, author
    ("POST", "/api/v10/user-indicators/import"),
    ("DELETE", "/api/v10/user-indicators/{indicator_id}"),
    ("POST", "/api/v10/user-indicators/{indicator_id}/enable"),
    ("POST", "/api/v10/user-indicators/{indicator_id}/disable"),
}

# Open by decision: pure computation over the request body / seeded synthetic
# data, no server state changed (code-read, wave 4). Rate-limited and body-capped.
OPEN_PURE = {
    ("POST", "/api/v10/chart/backtest/envelope"): "anonymous builds are not issued evidence (issued:false, SEC-002)",
    ("POST", "/api/v10/chart/backtest/envelope/verify"): "digest check only",
    ("POST", "/api/v10/chart/analysis"): "refused while AI2_ENABLED=0 (SEC-008)",
    ("POST", "/v1/ai/analyze"): "deterministic analysis, advisory only",
    ("POST", "/v1/ai/strategy/validate"): "compile only, never executed",
    ("POST", "/v1/ai/explain"): "deterministic explanation",
    ("POST", "/v1/ai/why"): "deterministic explanation",
    ("POST", "/v1/constructions/{construction_id}"): "pure construction over body bars",
    ("POST", "/v1/indicators/{indicator_id}/compute"): "pure indicator compute",
    ("POST", "/v1/indicators/{indicator_id}"): "pure indicator compute (alias)",
    ("POST", "/v1/screener"): "pure screen over body/synthetic bars",
    ("POST", "/v1/screener/columns/validate"): "compile/validate custom columns only, no state (D16)",
    ("POST", "/api/v10/chartpro/{symbol}/derived"): "derived series over seeded data",
    ("POST", "/api/v10/user-indicators/validate"): "compile only",
    ("POST", "/api/v10/strategylab/validate"): "compile only",
    ("POST", "/api/v10/strategylab/spec"): "compile only",
    ("POST", "/api/v10/strategylab/backtest"): "simulation over seeded synthetic bars",
    ("POST", "/api/v10/strategylab/optimize"): "simulation; max_evals<=500 server cap",
    ("POST", "/api/v10/strategylab/backtest/export"): "export of a simulation",
    ("POST", "/api/v10/strategylab/optimize/export"): "export of a simulation",
    ("POST", "/api/v10/strategylab/walkforward/export"): "export of a simulation",
    ("POST", "/api/v10/strategylab/paper-replay"): "paper replay over synthetic window",
    ("POST", "/api/v10/strategylab/alerts/evaluate"): "evaluation only, nothing stored",
    ("POST", "/api/v10/strategylab/walkforward"): "simulation; max_evals_per_fold<=100 cap",
    ("POST", "/api/v07/risk/position-size"): "arithmetic",
}


def _flat(routes, prefix: str = ""):
    for r in routes:
        if isinstance(r, APIRoute):
            yield r, prefix
        elif hasattr(r, "original_router"):  # FastAPI >= 0.140 lazy include
            yield from _flat(r.original_router.routes, prefix + (getattr(r.include_context, "prefix", "") or ""))
        elif hasattr(r, "routes"):
            yield from _flat(r.routes, prefix + (getattr(r, "path", "") or ""))


def _deps(route: APIRoute) -> set[str]:
    out: set[str] = set()

    def walk(d):
        for s in d.dependencies:
            out.add(getattr(s.call, "__qualname__", type(s.call).__name__))
            walk(s)

    walk(route.dependant)
    return out


@pytest.fixture()
def full_app(monkeypatch):
    monkeypatch.delenv("API_KEY", raising=False)
    from services.chart_api.app import create_app

    return create_app(include_routers=True)


def mutating_routes(app) -> list[tuple[str, str, set[str]]]:
    rows = []
    for route, prefix in _flat(app.routes):
        for m in sorted(route.methods & MUTATING):
            rows.append((m, prefix + route.path, _deps(route)))
    return rows


def test_route_enumeration_sees_the_whole_app(full_app):
    rows = mutating_routes(full_app)
    assert len(rows) >= 50, len(rows)  # guards against an enumeration that silently sees nothing


def test_every_mutating_route_is_classified(full_app):
    unclassified = []
    for m, path, deps in mutating_routes(full_app):
        key = (m, path)
        if deps & AUTH_DEPENDENCIES or key in HANDLER_GUARDED or key in MIDDLEWARE_GUARDED or key in OPEN_PURE:
            continue
        unclassified.append(key)
    assert not unclassified, (
        "mutating route(s) without authentication and not listed as pure computation: "
        f"{unclassified}. Add an auth dependency/guard, or list it in OPEN_PURE with a reason."
    )


def test_the_classification_lists_have_no_stale_entries(full_app):
    present = {(m, p) for m, p, _ in mutating_routes(full_app)}
    stale = (set(OPEN_PURE) | HANDLER_GUARDED | MIDDLEWARE_GUARDED) - present
    assert not stale, stale


def test_open_routes_carry_no_auth_dependency_mismatch(full_app):
    # A route listed as open that actually has an auth dependency is a list error, not a hole.
    for m, path, deps in mutating_routes(full_app):
        if (m, path) in OPEN_PURE:
            assert not (deps & AUTH_DEPENDENCIES), (m, path)


# Handler-guarded routes parse the body before the guard runs, so they get a
# well-formed body: the refusal must then come from authentication, not schema.
WELL_FORMED = {
    "/api/v10/chart/lifecycle": {"strategy_id": "s-w4", "author": "mallory"},
    "/v1/lifecycle": {"strategy_id": "s-w4", "author": "mallory"},
    "/api/v10/chart/lifecycle/{strategy_id}/transition": {"target": "VALIDATED", "actor": "mallory", "evidence": {}},
    "/v1/lifecycle/{strategy_id}/transition": {"target": "VALIDATED", "actor": "mallory", "evidence": {}},
    "/api/v10/chart/lifecycle/{strategy_id}/validation-report": {"source": "ENTRY close > sma(close, 20)\n"},
    "/v1/lifecycle/{strategy_id}/validation-report": {"source": "ENTRY close > sma(close, 20)\n"},
}


def _fill(path: str) -> str:
    return re.sub(r"\{[^}]+\}", "x-w4", path)


def _guarded(app) -> list[tuple[str, str]]:
    out = []
    for m, path, deps in mutating_routes(app):
        if (m, path) in OPEN_PURE:
            continue
        out.append((m, path))
    return out


def test_every_guarded_route_refuses_anonymous_callers_with_no_key_configured(full_app):
    client = TestClient(full_app)
    for m, path in _guarded(full_app):
        r = client.request(m, _fill(path), json=WELL_FORMED.get(path, {}))
        assert r.status_code in (401, 403, 503), (m, path, r.status_code, r.text[:200])


def test_every_guarded_route_refuses_missing_and_wrong_keys_when_keys_exist(full_app, principals):
    client = TestClient(full_app)
    for m, path in _guarded(full_app):
        for headers in ({}, {"X-API-Key": "definitely-not-a-key-0000"}):
            r = client.request(m, _fill(path), json=WELL_FORMED.get(path, {}), headers=headers)
            assert r.status_code in (401, 403), (m, path, headers, r.status_code, r.text[:200])


# --- SEC-W4-001: upstream strategy version registry -------------------------------------------

RSL = "ENTRY close > sma(close, 20)\n"


def test_sec_w4_001_exact_repro_anonymous_self_approval_and_promotion_is_refused(full_app):
    client = TestClient(full_app)
    r = client.post("/api/v10/strategylab/versions", json={"name": "anon", "source": RSL, "approve": True, "now_ts": 1})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "LIFECYCLE_GOVERNED", r.text
    r = client.post("/api/v10/strategylab/versions/v0001-deadbeef/promote", json={"now_ts": 2})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "LIFECYCLE_GOVERNED", r.text


def test_sec_w4_001_no_key_or_role_reopens_the_registry(full_app, principals):
    client = TestClient(full_app)
    for who in ("alice", "rita", "arthur", "selfie", "ops"):
        r = client.post("/api/v10/strategylab/versions", headers=h(who),
                        json={"name": "x", "source": RSL, "approve": True, "now_ts": 1})
        assert r.status_code == 403, (who, r.text)
    assert client.get("/api/v10/strategylab/versions").json()["versions"] == [] or all(
        v["status"] != "PROMOTED" for v in client.get("/api/v10/strategylab/versions").json()["versions"]
    )


def test_sec_w4_001_path_tricks_do_not_bypass(full_app):
    client = TestClient(full_app)
    for path in ("/api/v10/strategylab/versions/", "/api/v10//strategylab/versions", "/API/v10/strategylab/versions",
                 "/api/v10/strategylab/versions/v1/promote/"):
        r = client.post(path, json={"name": "x", "source": RSL, "approve": True})
        assert r.status_code != 200, (path, r.status_code)


def test_sec_w4_001_refusals_are_in_the_audit_trail(full_app, principals):
    from services.chart_api.security_store import get_store

    client = TestClient(full_app)
    client.post("/api/v10/strategylab/versions", headers=h("selfie"), json={"name": "x", "source": RSL, "approve": True})
    rows = [e for e in get_store().entries() if e["action"] == "migrated:strategylab-versions"]
    assert rows and rows[-1]["outcome"] == "refused" and rows[-1]["code"] == "LIFECYCLE_GOVERNED"
    assert rows[-1]["principal"] == "selfie"
    assert get_store().verify_chain()


# --- SEC-W4-002: user indicator install/uninstall ---------------------------------------------

BAND = "INDICATOR w4_band\nINPUT len = 20\nPLOT basis = sma(close, len)\n"


@pytest.fixture()
def clean_user_indicators():
    from app.api import user_indicator_api

    def wipe():
        for rid in list(user_indicator_api._store.installed_ids()):
            user_indicator_api._store.uninstall(rid)

    wipe()
    yield
    wipe()


def test_sec_w4_002_exact_repro_anonymous_install_with_claimed_author_is_refused(full_app, clean_user_indicators):
    client = TestClient(full_app)
    r = client.post("/api/v10/user-indicators", json={"source": BAND, "author": "owner"})
    assert r.status_code == 401, r.text
    assert client.get("/api/v10/user-indicators").json()["count"] == 0


def test_sec_w4_002_author_role_required_and_audited(full_app, principals, clean_user_indicators):
    from services.chart_api.security_store import get_store

    client = TestClient(full_app)
    r = client.post("/api/v10/user-indicators", json={"source": BAND}, headers=h("rita"))
    assert r.status_code == 403 and r.json()["detail"]["code"] == "ROLE_REQUIRED"
    r = client.post("/api/v10/user-indicators", json={"source": BAND}, headers=h("alice"))
    assert r.status_code == 200, r.text
    iid = r.json()["id"]
    assert client.post(f"/api/v10/user-indicators/{iid}/enable").status_code == 401
    assert client.post(f"/api/v10/user-indicators/{iid}/enable", headers=h("alice")).status_code == 200
    assert client.delete(f"/api/v10/user-indicators/{iid}", headers=h("ops")).status_code == 403
    rows = [e for e in get_store().entries() if e["action"] == "migrated:user-indicators"]
    outcomes = [(e["outcome"], e["principal"]) for e in rows]
    assert ("refused", "rita") in outcomes and ("accepted", "alice") in outcomes and ("refused", "ops") in outcomes


def test_sec_w4_002_validate_stays_open(full_app):
    client = TestClient(full_app)
    r = client.post("/api/v10/user-indicators/validate", json={"source": BAND})
    assert r.status_code == 200, r.text
