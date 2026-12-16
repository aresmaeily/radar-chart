"""Where the chart service keeps runtime files (SEC-009).

Resolution order:

1. ``CHART_DATA_DIR`` — the chart product's own setting;
2. ``RADAR_DATA_DIR`` — the migrated backend's existing override (the Electron
   shell and the test harness already set it);
3. ``<repo>/var`` — gitignored, outside ``upstream/shekar-saham``.

``ensure_runtime_data_dir`` must run before any ``app.*`` (upstream) module is
imported: the migrated ``app.core.config`` reads ``RADAR_DATA_DIR`` once at
import time and otherwise defaults to ``upstream/shekar-saham/data`` — the
checksummed snapshot.
"""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = REPO_ROOT / "var"
UPSTREAM_ROOT = REPO_ROOT / "upstream" / "shekar-saham"


def resolve_data_dir() -> Path:
    for name in ("CHART_DATA_DIR", "RADAR_DATA_DIR"):
        value = (os.getenv(name) or "").strip()
        if value:
            return Path(value)
    return DEFAULT_DATA_DIR


def ensure_runtime_data_dir() -> Path:
    path = resolve_data_dir()
    resolved = path.resolve()
    if resolved == UPSTREAM_ROOT.resolve() or UPSTREAM_ROOT.resolve() in resolved.parents:
        raise RuntimeError(f"refusing runtime data dir inside the checksummed upstream snapshot: {resolved}")
    path.mkdir(parents=True, exist_ok=True)
    # Hand the same directory to the migrated backend (read once at its import).
    os.environ["RADAR_DATA_DIR"] = str(path)
    return path
