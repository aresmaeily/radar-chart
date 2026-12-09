#!/usr/bin/env python3
"""Independent check of upstream/IMPORT_MANIFEST.json.

Recomputes every checksum from the files on disk, compares against the manifest,
and — when a source checkout is supplied — re-hashes the originals in the source
repository. Exit code is non-zero on any mismatch, so it can gate CI.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

TEXT_EXT = {
    ".py", ".js", ".mjs", ".cjs", ".ts", ".json", ".md", ".html", ".css",
    ".txt", ".yml", ".yaml", ".toml", ".cfg", ".ini", ".sh", ".sql", ".svg",
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def blob_sha(path: Path) -> str:
    data = path.read_bytes()
    return hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()


def verify(target: Path, source: Path | None = None, strict_count: bool = True) -> dict:
    manifest_path = target / "upstream" / "IMPORT_MANIFEST.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    entries = manifest["entries"]

    errors: list[str] = []
    missing: list[str] = []
    mismatched: list[str] = []

    for e in entries:
        dst = target / e["destination_path"]
        if not dst.is_file():
            missing.append(e["destination_path"])
            continue
        if dst.stat().st_size != e["size_bytes"]:
            mismatched.append(f"{e['destination_path']}: size {dst.stat().st_size} != {e['size_bytes']}")
            continue
        if sha256_file(dst) != e["sha256"]:
            mismatched.append(f"{e['destination_path']}: sha256 mismatch")
            continue
        if blob_sha(dst) != e["destination_blob_sha"]:
            mismatched.append(f"{e['destination_path']}: git blob sha mismatch")
        if sha256_file(dst) == e["sha256"] and blob_sha(dst) != e["source_blob_sha"]:
            # Byte drift from the origin, caught without needing the source repo.
            mismatched.append(f"{e['destination_path']}: differs from declared source blob")
        if not e["source_path"] or not e["source_commit"]:
            errors.append(f"{e['destination_path']}: missing provenance fields")

    if strict_count and manifest["files_imported"] != len(entries):
        errors.append(
            f"manifest files_imported={manifest['files_imported']} but {len(entries)} entries present"
        )

    source_checked = 0
    if source:
        if not (source / ".git").exists():
            errors.append(f"{source} is not a git checkout")
        else:
            head = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
            if head != manifest["source_commit"]:
                errors.append(f"source HEAD {head} != manifest source_commit {manifest['source_commit']}")
            for e in entries:
                if e["destination_path"] in missing:
                    continue
                try:
                    out = subprocess.check_output(
                        ["git", "-C", str(source), "hash-object", e["source_path"]], text=True
                    ).strip()
                except subprocess.CalledProcessError:
                    errors.append(f"{e['source_path']}: absent from source checkout")
                    continue
                source_checked += 1
                if out != e["source_blob_sha"]:
                    errors.append(f"{e['source_path']}: source blob changed ({out} != {e['source_blob_sha']})")

    text_files = [e for e in entries if e["file_type"].startswith("text/")]
    return {
        "ok": not (errors or missing or mismatched),
        "entries": len(entries),
        "text_entries": len(text_files),
        "binary_entries": len(entries) - len(text_files),
        "total_bytes": sum(e["size_bytes"] for e in entries),
        "missing": missing,
        "mismatched": mismatched,
        "errors": errors,
        "source_files_rehashed": source_checked,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--target", default=str(Path(__file__).resolve().parents[1]))
    ap.add_argument("--source", default=None, help="optional shekar-saham checkout at the pinned commit")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    report = verify(Path(args.target).resolve(), Path(args.source).resolve() if args.source else None)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(
            f"entries={report['entries']} text={report['text_entries']} "
            f"binary={report['binary_entries']} bytes={report['total_bytes']} "
            f"source_rehashed={report['source_files_rehashed']} ok={report['ok']}"
        )
        for bucket in ("missing", "mismatched", "errors"):
            for item in report[bucket]:
                print(f"  {bucket}: {item}", file=sys.stderr)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
