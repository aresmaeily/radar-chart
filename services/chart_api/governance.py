"""Fail-closed governance gates for the independent chart product.

Every flag defaults to the safe value and can only be turned on by an explicit
environment variable. The chart service refuses to start when a gate is set to
an unsafe combination, so a misconfigured deployment fails loudly instead of
silently enabling an egress path.
"""

from __future__ import annotations

import os
from dataclasses import dataclass


def _flag(name: str) -> bool:
    return os.getenv(name, "0").strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Gates:
    ai2_enabled: bool
    scheduler_enabled: bool
    live_market_data: bool
    broker_orders: bool
    external_notifications: bool
    llm_provider: bool

    @classmethod
    def from_env(cls) -> "Gates":
        return cls(
            ai2_enabled=_flag("AI2_ENABLED"),
            scheduler_enabled=_flag("SCHEDULER_ENABLED"),
            live_market_data=_flag("LIVE_MARKET_DATA_ENABLED"),
            broker_orders=_flag("BROKER_ORDERS_ENABLED"),
            external_notifications=_flag("EXTERNAL_NOTIFICATIONS_ENABLED"),
            llm_provider=_flag("LLM_PROVIDER_ENABLED"),
        )

    def violations(self) -> list[str]:
        """Gates the chart product must never open on its own authority."""
        bad = []
        if self.ai2_enabled:
            bad.append("AI2_ENABLED=1 (needs independent validation + owner approval)")
        if self.scheduler_enabled:
            bad.append("SCHEDULER_ENABLED=1 (chart product runs no background scheduler)")
        if self.live_market_data:
            bad.append("LIVE_MARKET_DATA_ENABLED=1 (no live provider without owner approval)")
        if self.broker_orders:
            bad.append("BROKER_ORDERS_ENABLED=1 (no autonomous trading in this product)")
        if self.external_notifications:
            bad.append("EXTERNAL_NOTIFICATIONS_ENABLED=1 (no external notification egress)")
        if self.llm_provider:
            bad.append("LLM_PROVIDER_ENABLED=1 (no external LLM without owner approval)")
        return bad

    def as_dict(self) -> dict[str, bool]:
        return {
            "ai2_enabled": self.ai2_enabled,
            "scheduler_enabled": self.scheduler_enabled,
            "live_market_data": self.live_market_data,
            "broker_orders": self.broker_orders,
            "external_notifications": self.external_notifications,
            "llm_provider": self.llm_provider,
        }


class GovernanceViolation(RuntimeError):
    """Raised when a governance gate is opened without authorization."""


def assert_safe(gates: Gates | None = None) -> Gates:
    gates = gates or Gates.from_env()
    problems = gates.violations()
    if problems:
        raise GovernanceViolation("; ".join(problems))
    return gates
