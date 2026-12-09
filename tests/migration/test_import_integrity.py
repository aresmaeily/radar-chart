"""Integrity tests for the verbatim upstream import (Phase 1 gate)."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts"))

from verify_import import verify  # noqa: E402

MANIFEST = json.loads((REPO_ROOT / "upstream" / "IMPORT_MANIFEST.json").read_text(encoding="utf-8"))
SECRET_RE = re.compile(r"(^\.env|\.pem$|\.key$|id_rsa|\.p12$|\.pfx$|credentials)", re.I)


def test_manifest_checksums_recompute_clean():
    report = verify(REPO_ROOT)
    assert report["ok"], report
    assert report["missing"] == []
    assert report["mismatched"] == []


def test_inventory_covers_and_exceeds_declared_baseline():
    # The execution order carried a baseline of 158 relevant text files and
    # required revalidation rather than blind acceptance.
    report = verify(REPO_ROOT)
    assert report["entries"] >= 158
    assert report["text_entries"] >= 158
    assert MANIFEST["files_imported"] == report["entries"]


def test_every_entry_has_full_provenance():
    required = {
        "source_repository",
        "source_commit",
        "source_path",
        "destination_path",
        "source_blob_sha",
        "destination_blob_sha",
        "size_bytes",
        "sha256",
        "file_type",
        "import_status",
    }
    for entry in MANIFEST["entries"]:
        assert required <= set(entry), entry["destination_path"]
        assert entry["source_repository"] == "aresmaeily/shekar-saham"
        assert entry["source_commit"] == "7a41563968dc5ac5d57f5f3d7ac3a674e735ee58"
        assert entry["destination_path"].startswith("upstream/shekar-saham/")
        assert entry["import_status"] == "IMPORTED_AND_VERIFIED_BY_CHECKSUM"
        assert len(entry["sha256"]) == 64
        assert len(entry["source_blob_sha"]) == 40


def test_no_credentials_or_environment_files_imported():
    for entry in MANIFEST["entries"]:
        assert not SECRET_RE.search(Path(entry["destination_path"]).name), entry["destination_path"]


def test_chart_critical_modules_are_present():
    paths = {e["destination_path"] for e in MANIFEST["entries"]}
    must_have = [
        "upstream/shekar-saham/backend/app/api/chart.py",
        "upstream/shekar-saham/backend/app/api/chart_pro.py",
        "upstream/shekar-saham/backend/app/engines/chart_builder.py",
        "upstream/shekar-saham/backend/app/engines/derived_charts.py",
        "upstream/shekar-saham/backend/app/engines/indicators.py",
        "upstream/shekar-saham/backend/app/engines/strategy_dsl/runtime.py",
        "upstream/shekar-saham/backend/app/engines/backtest.py",
        "upstream/shekar-saham/backend/app/engines/walk_forward.py",
        "upstream/shekar-saham/backend/app/domain/timeframe_spec.py",
        "upstream/shekar-saham/backend/app/domain/market_calendar.py",
        "upstream/shekar-saham/frontend/vendor/lightweight-charts.standalone.production.js",
        "upstream/shekar-saham/frontend/js/modules/render/chart_pro.js",
    ]
    for path in must_have:
        assert path in paths, path


def test_upstream_source_is_not_mutated_by_target_work():
    # Provenance: the import is verbatim, so source and destination blobs agree.
    for entry in MANIFEST["entries"]:
        assert entry["source_blob_sha"] == entry["destination_blob_sha"], entry["destination_path"]
