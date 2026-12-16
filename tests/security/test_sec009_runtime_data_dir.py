"""SEC-009 (Medium): running the API with defaults must not write into the
checksummed upstream tree. Runtime files go to a configurable data dir
(default ``<repo>/var``, gitignored).

The check runs the service in a fresh interpreter with RADAR_DATA_DIR and
CHART_DATA_DIR removed, i.e. exactly ``uvicorn services.chart_api.app:app``
defaults, makes requests that touch the stores, then compares every file under
``upstream/shekar-saham`` byte for byte and re-runs ``verify_import``.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
UPSTREAM = REPO / "upstream" / "shekar-saham"


def tree_digest() -> dict[str, str]:
    out = {}
    for p in sorted(UPSTREAM.rglob("*")):
        if p.is_file() and "__pycache__" not in p.parts and p.suffix != ".pyc":
            out[str(p.relative_to(UPSTREAM))] = hashlib.sha256(p.read_bytes()).hexdigest()
    return out


SCRIPT = r"""
import json, os, sys
sys.path.insert(0, os.getcwd())
from fastapi.testclient import TestClient
from services.chart_api.app import app
from services.chart_api.data_dir import resolve_data_dir
c = TestClient(app)
codes = [c.get(p).status_code for p in ("/health", "/api/v10/chartpro/TEST", "/api/alerts/ops/status", "/api/alerts/inbox")]
import app.core.config as cfg
print(json.dumps({"codes": codes, "data_dir": str(resolve_data_dir()), "upstream_data_dir": str(cfg.DATA_DIR), "radar_env": os.environ.get("RADAR_DATA_DIR")}))
"""


def test_sec009_default_run_leaves_the_upstream_tree_untouched(tmp_path):
    env = {k: v for k, v in os.environ.items() if k not in {"RADAR_DATA_DIR", "CHART_DATA_DIR", "CHART_LIFECYCLE_DB", "CHART_SECURITY_DB"}}
    before = tree_digest()
    proc = subprocess.run([sys.executable, "-c", SCRIPT], cwd=REPO, env=env, capture_output=True, text=True, timeout=110)
    assert proc.returncode == 0, proc.stderr[-2000:]
    info = json.loads(proc.stdout.strip().splitlines()[-1])
    after = tree_digest()
    changed = sorted(k for k in set(before) | set(after) if before.get(k) != after.get(k))
    assert changed == [], f"runtime wrote into the upstream snapshot: {changed}"

    expected = (REPO / "var").resolve()
    assert Path(info["data_dir"]).resolve() == expected
    assert Path(info["upstream_data_dir"]).resolve() == expected, info
    assert UPSTREAM.resolve() not in Path(info["upstream_data_dir"]).resolve().parents

    verify = subprocess.run([sys.executable, "scripts/verify_import.py"], cwd=REPO, env=env, capture_output=True, text=True, timeout=110)
    assert verify.returncode == 0 and "ok=True" in verify.stdout, verify.stdout[-800:]


def test_the_data_dir_is_configurable_and_gitignored(monkeypatch, tmp_path):
    from services.chart_api.data_dir import resolve_data_dir

    monkeypatch.delenv("RADAR_DATA_DIR", raising=False)
    monkeypatch.setenv("CHART_DATA_DIR", str(tmp_path / "d"))
    assert resolve_data_dir() == tmp_path / "d"
    monkeypatch.delenv("CHART_DATA_DIR")
    assert resolve_data_dir() == REPO / "var"
    ignored = subprocess.run(["git", "check-ignore", "-q", "var/x.sqlite"], cwd=REPO)
    assert ignored.returncode == 0, "var/ must be gitignored"


def test_lifecycle_and_security_stores_default_into_the_data_dir(monkeypatch, tmp_path):
    from services.chart_api.lifecycle import default_store_path
    from services.chart_api.security_store import default_security_db_path

    for k in ("CHART_LIFECYCLE_DB", "CHART_SECURITY_DB", "RADAR_DATA_DIR"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("CHART_DATA_DIR", str(tmp_path))
    assert Path(default_store_path()).parent == tmp_path
    assert Path(default_security_db_path()).parent == tmp_path
