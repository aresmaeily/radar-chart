"""AI-5 proactive intelligence seam: monitor specifications and a gated scheduler.

A ``MonitorSpec`` declares everything directive E6 requires before a monitor
may ever run: an explicit source universe, a trigger (schedule or event),
rate limit, budget, retries, idempotency, and a per-monitor kill switch
(default engaged, i.e. fail-closed).

``GatedScheduler.start`` asks the Governor for ``scheduler_start`` and is
refused while ``SCHEDULER_ENABLED=0``. ``dry_run`` evaluates one monitor once
over caller-supplied data (synthetic/paper in tests), records events with
idempotency keys, and cannot notify anyone (``external_notification`` is
refused). This is a design-and-dry-run seam, not a running monitor.

Implemented detectors (deterministic): ``data_freshness`` (last bar age vs
expected timeframe), ``prediction_maturity`` (predictions whose horizon has
ended and await outcome), ``price_level_cross`` (close crossed a
user-specified level between the two latest bars). Anything else is
reported as an unsupported detector rather than silently skipped.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from typing import Any, Literal

from services.ai_brain.analysis.series import time_scale, timeframe_seconds
from services.ai_brain.governor import GovernanceRefusal, Governor

DETECTORS = ("data_freshness", "prediction_maturity", "price_level_cross")


@dataclass(frozen=True)
class MonitorSpec:
    monitor_id: str
    detector: str
    source_universe: tuple[str, ...]  # explicit source / watchlist ids; empty → refused
    trigger: Literal["schedule", "event"]
    schedule: str | None = None  # cron-like text, recorded only
    max_runs_per_hour: int = 4
    max_events_per_run: int = 50
    max_retries: int = 2
    params: dict[str, Any] = field(default_factory=dict)
    kill_switch: Literal["ENGAGED", "RELEASED"] = "ENGAGED"
    owner_approved: bool = False

    def problems(self) -> list[str]:
        p = []
        if self.detector not in DETECTORS:
            p.append(f"unsupported detector {self.detector!r}")
        if not self.source_universe:
            p.append("empty source universe (no implicit 'whole market/internet' monitors)")
        if self.trigger == "schedule" and not self.schedule:
            p.append("schedule trigger without a schedule")
        if not (1 <= self.max_runs_per_hour <= 60):
            p.append("max_runs_per_hour outside 1..60")
        if not (0 <= self.max_retries <= 5):
            p.append("max_retries outside 0..5")
        return p


class GatedScheduler:
    def __init__(self, governor: Governor) -> None:
        self.governor = governor
        self.specs: dict[str, MonitorSpec] = {}
        self.seen_keys: set[str] = set()
        self.runs: list[dict[str, Any]] = []

    def register(self, spec: MonitorSpec) -> None:
        bad = spec.problems()
        if bad:
            raise GovernanceRefusal("MONITOR_SPEC_INVALID", "; ".join(bad))
        self.specs[spec.monitor_id] = spec

    def start(self) -> None:
        self.governor.require("scheduler_start")  # refused: SCHEDULER_DISABLED

    def notify(self, event: dict[str, Any]) -> None:
        self.governor.require("external_notification")  # refused: EXTERNAL_NOTIFICATIONS_DISABLED

    def dry_run(self, monitor_id: str, *, now: float, data: dict[str, Any]) -> dict[str, Any]:
        self.governor.require("monitor_dry_run")
        spec = self.specs[monitor_id]
        hour = int(now // 3600)
        recent = [r for r in self.runs if r["monitor_id"] == monitor_id and r["hour"] == hour]
        if len(recent) >= spec.max_runs_per_hour:
            return {"monitor_id": monitor_id, "status": "rate_limited", "events": []}
        events = []
        if spec.detector == "data_freshness":
            for sid, bars in data.get("series", {}).items():
                if sid not in spec.source_universe or not bars:
                    continue
                tf = spec.params.get("timeframe", "1D")
                dur = timeframe_seconds(tf)
                age = now - bars[-1]["time"] / time_scale(bars[-1]["time"])
                if dur and age > spec.params.get("max_age_bars", 2) * dur:
                    events.append({"type": "stale_data", "source": sid, "age_seconds": age, "last_time": bars[-1]["time"]})
        elif spec.detector == "prediction_maturity":
            for p in data.get("predictions", []):
                if now >= p["horizon_end"] and not p.get("has_outcome"):
                    events.append({"type": "prediction_matured_awaiting_outcome", "prediction_id": p["prediction_id"]})
        elif spec.detector == "price_level_cross":
            level = float(spec.params["level"])
            for sid, bars in data.get("series", {}).items():
                if sid not in spec.source_universe or len(bars) < 2:
                    continue
                a, b = bars[-2]["close"], bars[-1]["close"]
                if (a - level) * (b - level) < 0 or (a != level and b == level):
                    events.append({"type": "level_cross", "source": sid, "level": level, "time": bars[-1]["time"],
                                   "direction": "up" if b > a else "down"})
        fresh = []
        for e in events[: spec.max_events_per_run]:
            key = hashlib.sha256(f"{monitor_id}|{sorted(e.items())}".encode()).hexdigest()[:24]
            if key in self.seen_keys:
                continue
            self.seen_keys.add(key)
            fresh.append(e | {"idempotency_key": key, "delivered": False, "delivery": "in-app record only"})
        run = {"monitor_id": monitor_id, "hour": hour, "status": "dry_run", "events": fresh,
               "truncated": max(0, len(events) - spec.max_events_per_run)}
        self.runs.append(run)
        return run
