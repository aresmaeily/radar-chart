"""BacktestHook resolution: the seam between the AI brain and Agent 4's quant engine.

The brain never runs a backtest itself. It codes against
:class:`services.ai_brain.strategy_designer.BacktestHook` (``submit(request) ->
result``) and resolves an implementation at runtime:

1. ``RADAR_AI_BACKTEST_HOOK=none`` forces the not-connected default.
2. Otherwise the first importable entry of :data:`CANDIDATES` wins — a factory
   (``get_backtest_hook()``) or a class with a no-argument constructor whose
   instances have ``submit``. These are the names Agent 4 was asked to expose
   in ``services/quant`` (see docs/ai/RESEARCH_LOOP_INTEGRATION.md).
3. Nothing importable → :class:`NotConnectedBacktestHook` (status
   ``not_connected``; the research loop then reports "no deterministic
   evidence" instead of inventing metrics).

Results are normalized from a :class:`BacktestHookResult`, a mapping, or any
object with the same attribute names, so Agent 4 may return its own type.
Nothing here performs I/O beyond importing a local module.
"""

from __future__ import annotations

import importlib
import os
from dataclasses import fields
from typing import Any

from services.ai_brain.strategy_designer import BacktestHook, BacktestHookResult, NotConnectedBacktestHook

CANDIDATES: tuple[tuple[str, str], ...] = (
    ("services.quant.backtest_hook", "get_backtest_hook"),
    ("services.quant.backtest_hook", "QuantBacktestHook"),
    ("services.quant.backtest_hook", "BacktestHookImpl"),
    ("services.quant.hooks", "get_backtest_hook"),
    ("services.quant", "get_backtest_hook"),
)

_STATUSES = {"not_connected", "queued", "completed", "failed"}


def resolve_backtest_hook() -> tuple[BacktestHook, dict[str, Any]]:
    """Return ``(hook, info)``; ``info`` says which implementation was chosen and why."""
    if os.getenv("RADAR_AI_BACKTEST_HOOK", "").strip().lower() == "none":
        return NotConnectedBacktestHook(), {"hook": "not_connected", "reason": "RADAR_AI_BACKTEST_HOOK=none"}
    errors: list[str] = []
    for mod_name, attr in CANDIDATES:
        try:
            mod = importlib.import_module(mod_name)
        except ImportError:
            continue
        except Exception as exc:  # a broken module must not take the brain down
            errors.append(f"{mod_name}: {type(exc).__name__}")
            continue
        obj = getattr(mod, attr, None)
        if obj is None:
            continue
        try:
            hook = obj() if callable(obj) else obj
        except Exception as exc:
            errors.append(f"{mod_name}.{attr}(): {type(exc).__name__}")
            continue
        if callable(getattr(hook, "submit", None)):
            return hook, {"hook": f"{mod_name}:{attr}", "reason": "auto-detected"}
        errors.append(f"{mod_name}.{attr}: no submit()")
    info = {"hook": "not_connected", "reason": "no BacktestHook implementation importable from services.quant"}
    if errors:
        info["detection_errors"] = errors
    return NotConnectedBacktestHook(), info


def normalize_result(raw: Any) -> BacktestHookResult:
    if isinstance(raw, BacktestHookResult):
        return raw
    names = [f.name for f in fields(BacktestHookResult)]
    if isinstance(raw, dict):
        data = {k: raw[k] for k in names if k in raw}
    else:
        data = {k: getattr(raw, k) for k in names if hasattr(raw, k)}
    status = str(data.get("status", "failed"))
    if status not in _STATUSES:
        data["message"] = f"unrecognised hook status {status!r}; treated as failed"
        status = "failed"
    data["status"] = status
    trust = str(data.get("trust") or "SYNTHETIC_OR_PAPER")
    # A hook cannot upgrade trust: only HISTORICAL/USER_IMPORTED pass through as stated.
    data["trust"] = trust if trust in ("SYNTHETIC_OR_PAPER", "USER_IMPORTED", "HISTORICAL") else "SYNTHETIC_OR_PAPER"
    data["metrics"] = dict(data.get("metrics") or {})
    return BacktestHookResult(**data)
