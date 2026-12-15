"""RADAR quant services: deterministic backtest, walk-forward, Monte Carlo, alerts, screener.

All results are SYNTHETIC_OR_PAPER. ``get_backtest_hook`` is the factory the AI
brain auto-detects (services/ai_brain/backtest_hooks.py)."""

from services.quant.backtest_hook import get_backtest_hook  # noqa: F401
