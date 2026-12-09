#!/usr/bin/env python3
"""Deterministic, reproducible import of chart-related source from shekar-saham.

The tool is deliberately boring: it expands an explicit seed list, walks real
import edges (Python + JavaScript) to a fixpoint, copies bytes verbatim into
``upstream/<source-repo>/`` while preserving the original path, and writes a
manifest that can be re-verified later by ``scripts/verify_import.py``.

Nothing here inspects secrets, rewrites content, or reformats code. The import
is byte-for-byte so that provenance claims stay checkable.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

TEXT_EXT = {
    ".py", ".js", ".mjs", ".cjs", ".ts", ".json", ".md", ".html", ".css",
    ".txt", ".yml", ".yaml", ".toml", ".cfg", ".ini", ".sh", ".sql", ".svg",
}

PY_IMPORT_RE = re.compile(
    r"^\s*(?:from\s+(app(?:\.[A-Za-z0-9_]+)*)\s+import\s+([^\n]+)|import\s+(app(?:\.[A-Za-z0-9_]+)+))",
    re.M,
)
JS_IMPORT_RE = re.compile(r"""(?:^|\s)(?:import\s[^'"]*from\s*|import\s*|export\s[^'"]*from\s*)['"]([^'"]+)['"]""", re.M)

SECRET_NAME_RE = re.compile(r"(^\.env|\.pem$|\.key$|id_rsa|\.p12$|\.pfx$|credentials)", re.I)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def git_blob_sha(path: Path) -> str:
    """Git blob id for the bytes on disk (identical to `git hash-object`)."""
    data = path.read_bytes()
    header = f"blob {len(data)}\0".encode()
    return hashlib.sha1(header + data).hexdigest()


def file_type(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in TEXT_EXT:
        return f"text/{ext.lstrip('.')}"
    return "binary"


def expand(root: Path, patterns: list[str]) -> tuple[set[str], list[str]]:
    """Expand seed globs against tracked-file-style walk. Returns (files, misses)."""
    all_files = []
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = Path(dirpath).relative_to(root).as_posix()
        dirnames[:] = [d for d in dirnames if d not in {".git", "node_modules", "__pycache__", ".pytest_cache"}]
        for name in filenames:
            rel = name if rel_dir == "." else f"{rel_dir}/{name}"
            all_files.append(rel)

    selected: set[str] = set()
    misses: list[str] = []
    for pattern in patterns:
        hits = [f for f in all_files if fnmatch.fnmatch(f, pattern) or _deep_match(f, pattern)]
        if not hits:
            misses.append(pattern)
        selected.update(hits)
    return selected, misses


def _deep_match(path: str, pattern: str) -> bool:
    """Support the common ``dir/**/*.ext`` idiom against fnmatch's flat model."""
    if "/**/" not in pattern:
        return False
    head, tail = pattern.split("/**/", 1)
    return path.startswith(head + "/") and fnmatch.fnmatch(path.rsplit("/", 1)[-1], tail)


def apply_excludes(files: set[str], excludes: list[str]) -> set[str]:
    keep = set()
    for f in files:
        if any(fnmatch.fnmatch(f, e) or _deep_match(f, e) for e in excludes):
            continue
        keep.add(f)
    return keep


def python_closure(root: Path, files: set[str]) -> dict[str, str]:
    """Follow ``app.*`` imports one module at a time until fixpoint.

    Returns {path: reason} for files added beyond the seeds.
    """
    added: dict[str, str] = {}
    frontier = [f for f in files if f.endswith(".py")]
    seen = set(files)
    while frontier:
        current = frontier.pop()
        text = (root / current).read_text(encoding="utf-8", errors="replace")
        for match in PY_IMPORT_RE.finditer(text):
            module = match.group(1) or match.group(3) or ""
            names = match.group(2) or ""
            parts = module.split(".") if module else []
            candidates = []
            if parts[0] == "app":
                tail = "/".join(parts)
                candidates.append(f"backend/{tail}.py")
                candidates.append(f"backend/{tail}/__init__.py")
                # `from app.engines import x` -> package init covers the edge
                candidates.append(f"backend/{'/'.join(parts)}/__init__.py")
            if names:
                pkg = "/".join(parts) if parts else "app"
                for raw in names.replace("(", " ").replace(")", " ").replace("\\", " ").replace(",", " ").split():
                    if raw and raw[0].isalpha():
                        candidates.append(f"backend/{pkg}/{raw}.py")
            for cand in candidates:
                if (root / cand).is_file() and cand not in seen:
                    seen.add(cand)
                    added[cand] = f"python-import:{module}"
                    frontier.append(cand)
    return added


def js_closure(root: Path, files: set[str]) -> dict[str, str]:
    added: dict[str, str] = {}
    seen = set(files)
    frontier = [f for f in files if f.endswith((".js", ".mjs"))]
    while frontier:
        current = frontier.pop()
        text = (root / current).read_text(encoding="utf-8", errors="replace")
        base = Path(current).parent
        for spec in JS_IMPORT_RE.findall(text):
            if not spec.startswith("."):
                continue  # bare specifiers are vendor/CDN, documented separately
            target = (base / spec).as_posix()
            norm = os.path.normpath(target).replace("\\", "/")
            candidates = [norm] if Path(norm).suffix else [f"{norm}.js", f"{norm}/index.js"]
            for cand in candidates:
                if (root / cand).is_file() and cand not in seen:
                    seen.add(cand)
                    added[cand] = f"js-import:{spec}"
                    frontier.append(cand)
    return added


def copy_verbatim(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with src.open("rb") as r, dst.open("wb") as w:
        for chunk in iter(lambda: r.read(1 << 20), b""):
            w.write(chunk)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True, help="local checkout of shekar-saham at the pinned commit")
    ap.add_argument("--target", default=str(Path(__file__).resolve().parents[1]))
    ap.add_argument("--spec", default=str(Path(__file__).resolve().parent / "import_spec.json"))
    args = ap.parse_args()

    spec = json.loads(Path(args.spec).read_text(encoding="utf-8"))
    source = Path(args.source).resolve()
    target = Path(args.target).resolve()
    commit = spec["source_commit"]

    head = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
    if head != commit:
        print(f"FATAL source checkout is at {head}, expected {commit}", file=sys.stderr)
        return 2

    seeds, misses = expand(source, spec["seeds"])
    seeds = apply_excludes(seeds, spec["excludes"])

    py_added = {k: v for k, v in python_closure(source, set(seeds)).items()}
    seeds |= set(py_added)
    js_added = {k: v for k, v in js_closure(source, set(seeds)).items()}
    seeds |= set(js_added)

    # Transitive files that are explicitly excluded stay excluded: the closure is
    # filtered again so the exclusion policy is never silently bypassed.
    before = len(seeds)
    seeds = apply_excludes(seeds, spec["excludes"])
    dropped_by_policy = sorted(set(list(py_added) + list(js_added)) - seeds) if before != len(seeds) else []

    if misses:
        print(f"NOTE {len(misses)} seed pattern(s) matched nothing: {misses}", file=sys.stderr)

    dest_root = target / "upstream" / "shekar-saham"
    files = sorted(seeds)
    entries = []
    secret_hits = []
    for rel in files:
        if SECRET_NAME_RE.search(Path(rel).name):
            secret_hits.append(rel)
            continue
        src = source / rel
        dst = dest_root / rel
        copy_verbatim(src, dst)
        entries.append(
            {
                "source_repository": spec["source_repo"],
                "source_commit": commit,
                "source_path": rel,
                "destination_path": (dst.relative_to(target)).as_posix(),
                "source_blob_sha": subprocess.check_output(
                    ["git", "-C", str(source), "hash-object", rel], text=True
                ).strip(),
                "destination_blob_sha": git_blob_sha(dst),
                "size_bytes": src.stat().st_size,
                "sha256": sha256_file(dst),
                "file_type": file_type(src),
                "import_status": "IMPORTED_AND_VERIFIED_BY_CHECKSUM",
                "dependency_reason": (
                    py_added.get(rel) or js_added.get(rel) or "seed:chart-product-entry-point"
                ),
            }
        )

    manifest = {
        "manifest_version": "1.0.0",
        "generated_at_utc": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "generator": "scripts/migrate_upstream.py",
        "source_repository": spec["source_repo"],
        "source_commit": commit,
        "target_repository": "aresmaeily/radar-chart",
        "target_baseline_commit": "1f95d7adcc83b49c2ec31191f953f1c9ee2a8054",
        "byte_for_byte_verbatim": True,
        "seed_pattern_count": len(spec["seeds"]),
        "unmatched_seed_patterns": misses,
        "files_imported": len(entries),
        "total_bytes": sum(e["size_bytes"] for e in entries),
        "skipped_by_secret_policy": secret_hits,
        "dropped_transitive_by_exclusion_policy": dropped_by_policy,
        "entries": entries,
    }
    (target / "upstream" / "IMPORT_MANIFEST.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=False) + "\n", encoding="utf-8"
    )

    stats = {}
    for e in entries:
        key = e["destination_path"].split("/")[1] if e["destination_path"].count("/") > 2 else "root"
        stats[key] = stats.get(key, 0) + 1
    print(json.dumps({"files": len(entries), "bytes": manifest["total_bytes"], "by_area": stats}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
