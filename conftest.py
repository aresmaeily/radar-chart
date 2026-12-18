"""Test harness for the independent chart product.

The migrated upstream tests were written against the website shell module
``app.main``. This product does not ship that module, and it must not: importing
it would drag in authentication, the scheduler and the AI-2 seams.

Instead of editing the verbatim upstream tests, this conftest installs an
explicit compatibility binding: ``app.main.app`` resolves to the independent
chart application. That keeps the imported tests byte-identical while making
them exercise the standalone service, which is the point of the migration.
"""

from __future__ import annotations

import os
import sys
import tempfile
import types
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent
UPSTREAM_BACKEND = REPO_ROOT / "upstream" / "shekar-saham" / "backend"

# The migrated backend keeps its runtime files (market cache, history snapshots,
# SQLite database) under ``<repo>/data`` by default, which is inside the verbatim
# snapshot. Tests that touch those stores would then dirty files that the
# provenance manifest promises are untouched. The backend already reads
# ``RADAR_DATA_DIR`` for exactly this case, so the harness points it at a
# throwaway directory before any ``app`` module is imported.
_RUNTIME_DATA_DIR = Path(tempfile.mkdtemp(prefix="radar-chart-runtime-"))
os.environ["RADAR_DATA_DIR"] = str(_RUNTIME_DATA_DIR)

# The chart API rate-limits mutating and AI routes per caller (Agent 8,
# SEC hardening). Every TestClient request comes from the same synthetic
# client "testclient", so the whole suite would share one bucket. The harness
# raises the ceiling unless a run sets it explicitly; tests/security sets
# tight limits itself and asserts the 429 behaviour.
os.environ.setdefault("CHART_RATE_LIMIT_PER_MINUTE", "1000000")
os.environ.setdefault("CHART_RATE_LIMIT_BURST", "1000000")

for path in (REPO_ROOT, UPSTREAM_BACKEND):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))


# SEC-W4-002 (wave 4) made the user-indicator mutations require an ``author``
# principal. The migrated upstream tests (not editable) post without a key, so
# the harness acts as a configured test author for exactly those routes: the
# shim app adds a test-only key header on /api/v10/user-indicators requests
# that carry none, and the autouse fixture below configures that principal
# only for upstream tests. Product code and assertions are unchanged; the
# guard itself is exercised by tests/security/test_route_authz_inventory.py.
UPSTREAM_TEST_AUTHOR_KEY = "upstream-test-author-key-0001"
UPSTREAM_TEST_PRINCIPALS = (
    '[{"id": "upstream-test-author", "key": "%s", "roles": ["author"], "kind": "machine"}]'
    % UPSTREAM_TEST_AUTHOR_KEY
)


class _UpstreamTestAuthor:
    def __init__(self, app) -> None:
        self._app = app

    def __getattr__(self, name):
        return getattr(self._app, name)

    async def __call__(self, scope, receive, send):
        if scope.get("type") == "http" and scope.get("path", "").startswith("/api/v10/user-indicators"):
            headers = list(scope.get("headers") or [])
            if not any(k.lower() == b"x-api-key" for k, _ in headers):
                headers.append((b"x-api-key", UPSTREAM_TEST_AUTHOR_KEY.encode()))
                scope = dict(scope, headers=headers)
        await self._app(scope, receive, send)


def _install_app_main_shim() -> None:
    if "app.main" in sys.modules:
        return
    import app as upstream_pkg  # the migrated package

    resolved = Path(getattr(upstream_pkg, "__file__", "")).resolve()
    if UPSTREAM_BACKEND.resolve() not in resolved.parents:
        raise RuntimeError(f"'app' package resolved outside the migrated snapshot: {resolved}")

    from services.chart_api.app import app as chart_app

    shim = types.ModuleType("app.main")
    shim.app = _UpstreamTestAuthor(chart_app)
    shim.create_app = lambda: shim.app
    sys.modules["app.main"] = shim
    setattr(upstream_pkg, "main", shim)


_install_app_main_shim()

# The migrated tests address a few artefacts with repository-relative paths
# (``app/engines/...``). They were authored to run from the backend directory,
# so the harness reproduces that working directory rather than rewriting them.
os.chdir(UPSTREAM_BACKEND)

# Two migrated tests target website-shell endpoints (``/api/analyze`` and
# ``/api/fundamental``) that live in ``app.api.routes``. That module is excluded
# from this product by policy, so the endpoints genuinely do not exist here.
# They are skipped — never deleted or edited — and the chart-side equivalent
# trust propagation is covered by services/chart_api/tests/test_trust_rules.py.
WEBSITE_ONLY_TESTS = {
    "test_data_trust_hardening.py::test_api_propagates_data_trust_and_no_false_live",
    "test_data_trust_hardening.py::test_fundamental_output_labels_synthetic",
}


def pytest_collection_modifyitems(config, items):
    import pytest

    for item in items:
        for marker in WEBSITE_ONLY_TESTS:
            if item.nodeid.endswith(marker):
                item.add_marker(
                    pytest.mark.skip(
                        reason="website-only endpoint /api/analyze|/api/fundamental is not part of the chart product"
                    )
                )


import pytest as _pytest  # noqa: E402


@_pytest.fixture(autouse=True)
def _upstream_test_author(request, monkeypatch):
    if "upstream/shekar-saham/backend/tests" in str(request.node.fspath).replace("\\", "/"):
        if not any(os.getenv(k) for k in ("CHART_API_KEY", "CHART_API_KEYS", "CHART_API_PRINCIPALS", "CHART_API_PRINCIPALS_FILE")):
            monkeypatch.setenv("CHART_API_PRINCIPALS", UPSTREAM_TEST_PRINCIPALS)
    yield
