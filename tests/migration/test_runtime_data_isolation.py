"""The test harness must not write into the verbatim snapshot.

The migrated backend persists a market cache, history snapshots and a SQLite
database. Its default location is inside the repository, which is also inside the
directory whose files the provenance manifest promises are byte-identical to the
source. A test run that touched them would quietly break that promise, so the
harness redirects the runtime data directory and this test keeps it redirected.
"""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
UPSTREAM = REPO_ROOT / "upstream" / "shekar-saham"


def test_runtime_data_dir_is_set_and_outside_the_snapshot():
    configured = os.environ.get("RADAR_DATA_DIR", "")
    assert configured, "conftest must set RADAR_DATA_DIR before importing app modules"
    resolved = Path(configured).resolve()
    assert not str(resolved).startswith(str((UPSTREAM / "data").resolve()))
    assert UPSTREAM.resolve() not in resolved.parents


def test_the_imported_backend_agrees_with_the_harness():
    from app.core.config import DATA_DIR

    assert Path(DATA_DIR).resolve() == Path(os.environ["RADAR_DATA_DIR"]).resolve()


def test_the_backend_writes_its_cache_outside_the_snapshot():
    from app.core.config import get_settings

    cache = Path(get_settings().cache_path).resolve()
    assert UPSTREAM.resolve() not in cache.parents
