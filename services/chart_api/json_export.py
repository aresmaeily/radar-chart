"""Stdlib JSON bytes encoder standing in for orjson (SEC-006).

Ported unchanged in behaviour from shekar-saham ``backend/app/core/json_export.py``
(upstream commit 3808ef8, "SEC-01 orjson removal"), which replaced
``orjson.dumps`` after pip-audit reported PYSEC-2026-4403 / -4405 / -4406
against orjson 3.11.9 with no fixed release.

This repository may not edit its verbatim upstream snapshot, whose
``app/api/strategy_lab.py`` still does ``import orjson`` for three export
endpoints. ``install_orjson_shim`` binds this encoder under the ``orjson``
module name before that router is imported, so the vulnerable C extension is
never loaded by the chart service and no longer needs to be installed.

Contract (same as upstream's replacement):
  * UTF-8, non-ASCII verbatim, compact separators;
  * NaN / +Inf / -Inf -> ``null`` (orjson behaviour);
  * date/datetime/time -> ISO-8601; dataclasses -> dict;
  * any other non-JSON type raises ``TypeError`` (fail closed).
"""

from __future__ import annotations

import dataclasses
import datetime as _dt
import json
import math
import sys
import types
from typing import Any


def _sanitize(obj: Any) -> Any:
    if isinstance(obj, float):
        return obj if math.isfinite(obj) else None
    if isinstance(obj, dict):
        return {k if isinstance(k, str) else str(k): _sanitize(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_sanitize(v) for v in obj]
    if dataclasses.is_dataclass(obj) and not isinstance(obj, type):
        return _sanitize(dataclasses.asdict(obj))
    return obj


def _default(obj: Any) -> Any:
    if isinstance(obj, (_dt.datetime, _dt.date, _dt.time)):
        return obj.isoformat()
    raise TypeError(f"Type is not JSON serializable: {type(obj).__name__}")


def dumps_bytes(payload: Any, *_args: Any, **_kwargs: Any) -> bytes:
    return json.dumps(
        _sanitize(payload), ensure_ascii=False, separators=(",", ":"), allow_nan=False, default=_default
    ).encode("utf-8")


def loads(data: Any) -> Any:
    if isinstance(data, memoryview):
        data = data.tobytes()
    return json.loads(data)


class JSONDecodeError(json.JSONDecodeError):
    pass


def install_orjson_shim() -> types.ModuleType:
    """Bind the stdlib encoder as ``orjson`` (idempotent).

    Only ``dumps``/``loads`` are provided; any other orjson attribute raises
    AttributeError instead of silently falling back to the C extension.
    """
    current = sys.modules.get("orjson")
    if current is not None and getattr(current, "__radar_stdlib_shim__", False):
        return current
    shim = types.ModuleType("orjson", "stdlib stand-in for orjson (SEC-006); see services/chart_api/json_export.py")
    shim.dumps = dumps_bytes
    shim.loads = loads
    shim.JSONDecodeError = JSONDecodeError
    shim.JSONEncodeError = TypeError
    shim.__radar_stdlib_shim__ = True
    sys.modules["orjson"] = shim
    return shim
