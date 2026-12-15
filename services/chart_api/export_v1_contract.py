"""Write docs/contracts/chart-api-v1.openapi.json from the running app.

Usage: .venv/bin/python -m services.chart_api.export_v1_contract
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def main() -> int:
    sys.path.insert(0, str(REPO))
    from services.chart_api.app import create_app
    from services.chart_api.v1 import CONTRACT_VERSION

    spec = create_app(include_routers=False).openapi()
    v1_paths = {p: ops for p, ops in spec["paths"].items() if p.startswith("/v1/")}
    out = {
        "openapi": spec["openapi"],
        "info": {"title": "RADAR CHART API v1", "version": CONTRACT_VERSION},
        "x-contract-version": CONTRACT_VERSION,
        "paths": v1_paths,
        "components": spec.get("components", {}),
    }
    target = REPO / "docs" / "contracts" / "chart-api-v1.openapi.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"wrote {target} ({len(v1_paths)} paths)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
