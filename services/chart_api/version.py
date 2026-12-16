"""DEF-W3-009: the product version, read from the repo-root ``VERSION`` file (single source).

Used for ``/health``, OpenAPI ``info.version`` and ``/v1/meta.product_version``. The API
contract (``CONTRACT_VERSION`` / ``X-API-Version``) and the engine version are separate
component versions and do not follow the product version (docs/release/VERSIONING.md).
"""

from __future__ import annotations

import os
import re
from pathlib import Path

_SEMVER = re.compile(r"^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$")
VERSION_FILE = Path(__file__).resolve().parents[2] / "VERSION"


def read_product_version(path: Path = VERSION_FILE) -> str:
    """The product version; an explicit ``RADAR_PRODUCT_VERSION`` (packaged sidecar) wins when valid."""
    env = os.getenv("RADAR_PRODUCT_VERSION", "").strip()
    if env and _SEMVER.match(env):
        return env
    try:
        text = path.read_text(encoding="utf-8").strip()
    except OSError:
        return "0.0.0-unknown"
    return text if _SEMVER.match(text) else "0.0.0-unknown"


PRODUCT_VERSION = read_product_version()
