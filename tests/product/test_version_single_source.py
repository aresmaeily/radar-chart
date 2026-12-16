"""DEF-W3-009: one product version (repo-root VERSION) across web, desktop, Android, API and CHANGELOG."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from services.chart_api.app import create_app
from services.chart_api.version import PRODUCT_VERSION, read_product_version

ROOT = Path(__file__).resolve().parents[2]
VERSION = (ROOT / "VERSION").read_text(encoding="utf-8").strip()


def test_version_file_is_semver_and_is_what_the_api_reads():
    assert re.fullmatch(r"\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?", VERSION)
    assert PRODUCT_VERSION == VERSION


def test_every_client_and_the_changelog_carry_the_product_version():
    for rel in ("apps/web/package.json", "apps/desktop/package.json", "apps/android/package.json"):
        assert json.loads((ROOT / rel).read_text())["version"] == VERSION, rel
    for rel in ("apps/web/package-lock.json", "apps/desktop/package-lock.json", "apps/android/package-lock.json"):
        lock = json.loads((ROOT / rel).read_text())
        assert lock["version"] == VERSION and lock["packages"][""]["version"] == VERSION, rel
    assert json.loads((ROOT / "apps/android/radar.android.json").read_text())["versionName"] == VERSION
    assert re.search(r'versionName "([^"]+)"', (ROOT / "apps/android/android/app/build.gradle").read_text()).group(1) == VERSION
    assert re.search(r"^## \[([^\]]+)\]", (ROOT / "CHANGELOG.md").read_text(), re.M).group(1) == VERSION


def test_api_health_openapi_and_meta_report_the_product_version():
    c = TestClient(create_app(include_routers=False))
    assert c.get("/health").json()["version"] == VERSION
    assert c.get("/openapi.json").json()["info"]["version"] == VERSION
    meta = c.get("/v1/meta").json()
    assert meta["product_version"] == VERSION
    assert meta["contract_version"].startswith("chart-api-v1"), "the contract keeps its own version"


def test_env_override_and_bad_file_fallback(tmp_path, monkeypatch):
    monkeypatch.setenv("RADAR_PRODUCT_VERSION", "9.9.9")
    assert read_product_version(tmp_path / "missing") == "9.9.9"
    monkeypatch.setenv("RADAR_PRODUCT_VERSION", "not-semver")
    bad = tmp_path / "VERSION"
    bad.write_text("garbage\n")
    assert read_product_version(bad) == "0.0.0-unknown"
    assert read_product_version(tmp_path / "missing") == "0.0.0-unknown"


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_version_script_check_passes_and_detects_drift(tmp_path):
    r = subprocess.run(["node", "scripts/release/version.mjs", "--check"], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    # a drifted copy of the tree is caught
    for rel in ("VERSION", "CHANGELOG.md", "scripts/release/version.mjs"):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / rel, tmp_path / rel)
    for rel in ("apps/web", "apps/desktop", "apps/android"):
        (tmp_path / rel).mkdir(parents=True, exist_ok=True)
        for name in ("package.json", "package-lock.json"):
            shutil.copy(ROOT / rel / name, tmp_path / rel / name)
    shutil.copy(ROOT / "apps/android/radar.android.json", tmp_path / "apps/android/radar.android.json")
    (tmp_path / "apps/android/android/app").mkdir(parents=True)
    shutil.copy(ROOT / "apps/android/android/app/build.gradle", tmp_path / "apps/android/android/app/build.gradle")
    pkg = tmp_path / "apps/web/package.json"
    pkg.write_text(pkg.read_text().replace(f'"version": "{VERSION}"', '"version": "0.0.1"', 1))
    r = subprocess.run(["node", str(tmp_path / "scripts/release/version.mjs"), "--check"], cwd=tmp_path, capture_output=True, text=True)
    assert r.returncode == 1 and "apps/web/package.json has 0.0.1" in r.stderr
    r = subprocess.run(["node", str(tmp_path / "scripts/release/version.mjs"), "--write"], cwd=tmp_path, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert json.loads(pkg.read_text())["version"] == VERSION
