"""Run a snippet against @radar/chart-core in Node and return its JSON output.

The reference tests compare chart-core (JavaScript) with independent Python
derivations. The bridge is the only place the two meet: a JSON document goes in
through stdin, a JSON document comes out on stdout.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
CHART_CORE = REPO_ROOT / "packages" / "chart-core" / "src" / "index.js"


def run_node(body: str, payload: object | None = None, timeout: int = 120) -> object:
    node = shutil.which("node")
    if node is None:  # pragma: no cover - environment guard
        pytest.fail("node is required for the chart-core reference tests")
    script = (
        f"import * as core from {json.dumps(CHART_CORE.as_uri())};\n"
        "let input = '';\n"
        "process.stdin.on('data', (c) => { input += c; });\n"
        "process.stdin.on('end', async () => {\n"
        "  const payload = input ? JSON.parse(input) : null;\n"
        "  const result = await (async () => {" + body + "})();\n"
        "  process.stdout.write(JSON.stringify(result));\n"
        "});\n"
    )
    proc = subprocess.run(
        [node, "--input-type=module", "-e", script],
        input=json.dumps(payload) if payload is not None else "",
        capture_output=True,
        text=True,
        timeout=timeout,
        cwd=str(REPO_ROOT),
    )
    if proc.returncode != 0:
        raise AssertionError(f"node failed: {proc.stderr[-2000:]}")
    return json.loads(proc.stdout)
