"""SEC-006 (Medium): orjson 3.11.9 carries PYSEC-2026-4403/4405/4406 and no
fixed release exists (3.13.0 is still listed as affected). The only users are
three ``orjson.dumps`` export calls in the verbatim upstream strategy_lab
module, which this repository may not edit. Upstream removed orjson in
shekar-saham 3808ef8 ("SEC-01 orjson removal") in favour of a stdlib encoder;
the chart service reuses that encoder and binds it under the ``orjson`` name
before the upstream router is imported, and the product requirements no longer
install orjson."""

from __future__ import annotations

import math
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def test_product_requirements_do_not_install_orjson():
    text = (REPO / "requirements.txt").read_text(encoding="utf-8").lower()
    lines = [ln.split("#")[0].strip() for ln in text.splitlines()]
    assert not any(ln.startswith("orjson") for ln in lines)
    assert not any("upstream/shekar-saham/backend/requirements.txt" in ln for ln in lines if ln.startswith("-r"))
    dev = [ln.strip() for ln in (REPO / "requirements-dev.txt").read_text(encoding="utf-8").splitlines()]
    assert "-r requirements.txt" in dev
    assert not any(ln.startswith("-r upstream") for ln in dev)


def test_the_service_binds_the_stdlib_encoder_under_the_orjson_name():
    import services.chart_api.app  # noqa: F401  (installs the binding before routers import)
    from services.chart_api import json_export

    mod = sys.modules["orjson"]
    assert getattr(mod, "__radar_stdlib_shim__", False) is True
    assert mod.dumps is json_export.dumps_bytes
    import app.api.strategy_lab as lab

    assert lab.orjson is mod


def test_the_stdlib_encoder_matches_orjson_defaults():
    from services.chart_api.json_export import dumps_bytes

    assert dumps_bytes({"a": [1, 2.5, math.nan, math.inf], "ن": "رادار"}) == '{"a":[1,2.5,null,null],"ن":"رادار"}'.encode()
    deep = [[[[[[[[1]]]]]]]] * 3
    import json

    assert dumps_bytes(deep) == json.dumps(deep, separators=(",", ":")).encode()
    try:
        dumps_bytes({"x": object()})
    except TypeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("unknown types must fail closed")


def test_strategy_lab_json_export_works_through_the_shim():
    """The upstream export path that called orjson.dumps now runs on the stdlib encoder."""
    import importlib.util
    import json

    from fastapi.testclient import TestClient

    from services.chart_api.app import create_app

    spec = importlib.util.spec_from_file_location("_wf", REPO / "upstream/shekar-saham/backend/tests/test_walk_forward.py")
    wf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(wf)
    client = TestClient(create_app(include_routers=True))
    r = client.post("/api/v10/strategylab/walkforward/export", json={**wf.WF_BASE, "format": "json"})
    assert r.status_code == 200, r.text[:500]
    assert r.headers["content-type"].startswith("application/json")
    body = json.loads(r.content)
    assert body and "NaN" not in r.text and "Infinity" not in r.text
