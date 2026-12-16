"""Strategy adapters for the quant engine.

Contract (same as upstream ``backtest_product.StrategyAdapter``):
``prepare(bars)`` precomputes; ``decide(i)`` returns a decision for bar i that
may consult only bars[0..i]. The engine calls ``decide`` once per bar in
ascending order. Truncation property tests (tests/quant/test_no_lookahead.py)
check that decisions on a prefix equal decisions on the full series.

Two families:
* RSL-1 programs — compiled by the upstream compiler
  (``app.engines.strategy_dsl``, imported read-only; never executed as Python).
* Built-in templates — rules over chart-core indicator outputs. Indicator
  series come from an ``IndicatorProvider`` (the chart-core engine bridge in
  production) so the maths has one implementation.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Protocol

IndicatorProvider = Callable[[list[dict], list[dict]], list[dict]]


class StrategyError(ValueError):
    def __init__(self, code: str, message: str, detail: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Decision:
    entry: bool = False
    exit: bool = False


class Strategy(Protocol):
    strategy_id: str
    risk: dict[str, float]

    def prepare(self, bars: list[dict]) -> None: ...

    def decide(self, i: int) -> Decision: ...


def _cross_up(a, b, i):
    return i > 0 and None not in (a[i], b[i], a[i - 1], b[i - 1]) and a[i] > b[i] and a[i - 1] <= b[i - 1]


def _cross_down(a, b, i):
    return i > 0 and None not in (a[i], b[i], a[i - 1], b[i - 1]) and a[i] < b[i] and a[i - 1] >= b[i - 1]


# ----------------------------------------------------------------------------- templates

TEMPLATES: dict[str, dict[str, Any]] = {
    "ma_cross": {
        "nameFa": "تقاطع میانگین متحرک",
        "params": {"ma": {"type": "enum", "values": ["SMA", "EMA"], "default": "SMA"},
                   "fast": {"type": "int", "min": 1, "max": 400, "default": 10},
                   "slow": {"type": "int", "min": 2, "max": 500, "default": 30}},
        "rule": "entry: MA(fast) crosses above MA(slow) at the bar close; exit: crosses below",
    },
    "rsi_reversion": {
        "nameFa": "بازگشت RSI",
        "params": {"period": {"type": "int", "min": 2, "max": 200, "default": 14},
                   "lower": {"type": "float", "min": 1, "max": 50, "default": 30},
                   "upper": {"type": "float", "min": 50, "max": 99, "default": 70}},
        "rule": "entry: RSI crosses up through `lower`; exit: RSI crosses up through `upper`",
    },
    "donchian_breakout": {
        "nameFa": "شکست کانال دانچیان",
        "params": {"period": {"type": "int", "min": 2, "max": 400, "default": 20}},
        "rule": "entry: close > previous bar's Donchian upper; exit: close < previous bar's Donchian lower",
    },
    "supertrend_follow": {
        "nameFa": "دنبال‌کردن سوپرترند",
        "params": {"period": {"type": "int", "min": 1, "max": 200, "default": 10},
                   "multiplier": {"type": "float", "min": 0.5, "max": 10, "default": 3}},
        "rule": "entry: SuperTrend direction flips to +1; exit: flips to -1",
    },
    "buy_and_hold": {"nameFa": "خرید و نگهداری", "params": {}, "rule": "entry on the first bar; never exits (closed at end of data)"},
}


def resolve_template_params(name: str, params: dict | None) -> dict:
    if name not in TEMPLATES:
        raise StrategyError("UNKNOWN_STRATEGY", f"unknown strategy template {name!r}", {"templates": sorted(TEMPLATES)})
    schema = TEMPLATES[name]["params"]
    params = dict(params or {})
    unknown = set(params) - set(schema)
    if unknown:
        raise StrategyError("INVALID_INPUT", f"unknown parameter(s) for {name}: {sorted(unknown)}")
    out = {}
    for k, s in schema.items():
        v = params.get(k, s["default"])
        if s["type"] == "enum":
            if v not in s["values"]:
                raise StrategyError("PARAM_OUT_OF_BOUNDS", f"{name}.{k} must be one of {s['values']}")
        else:
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise StrategyError("INVALID_INPUT", f"{name}.{k} must be a number")
            if s["type"] == "int" and int(v) != v:
                raise StrategyError("INVALID_INPUT", f"{name}.{k} must be an integer")
            if not s["min"] <= v <= s["max"]:
                raise StrategyError("PARAM_OUT_OF_BOUNDS", f"{name}.{k}={v} outside [{s['min']}, {s['max']}]")
            v = int(v) if s["type"] == "int" else float(v)
        out[k] = v
    if name == "ma_cross" and out["fast"] >= out["slow"]:
        raise StrategyError("PARAM_OUT_OF_BOUNDS", "ma_cross: fast must be shorter than slow")
    if name == "rsi_reversion" and out["lower"] >= out["upper"]:
        raise StrategyError("PARAM_OUT_OF_BOUNDS", "rsi_reversion: lower must be below upper")
    return out


class TemplateStrategy:
    def __init__(self, name: str, params: dict | None, provider: IndicatorProvider) -> None:
        self.name = name
        self.params = resolve_template_params(name, params)
        self.provider = provider
        self.strategy_id = f"template:{name}"
        self.risk: dict[str, float] = {}
        self._decide: Callable[[int], Decision] = lambda i: Decision()

    def describe(self) -> dict:
        return {"kind": "template", "name": self.name, "params": self.params, "rule": TEMPLATES[self.name]["rule"]}

    def prepare(self, bars: list[dict]) -> None:
        p, n = self.params, self.name
        if n == "buy_and_hold":
            self._decide = lambda i: Decision(entry=i == 0)
            return
        if n == "ma_cross":
            f, s = self.provider(bars, [{"id": p["ma"], "params": {"period": p["fast"]}}, {"id": p["ma"], "params": {"period": p["slow"]}}])
            a, b = f[p["ma"]], s[p["ma"]]
            self._decide = lambda i: Decision(entry=_cross_up(a, b, i), exit=_cross_down(a, b, i))
        elif n == "rsi_reversion":
            (r,) = self.provider(bars, [{"id": "RSI", "params": {"period": p["period"]}}])
            x = r["RSI"]
            lo = [p["lower"]] * len(x)
            hi = [p["upper"]] * len(x)
            self._decide = lambda i: Decision(entry=_cross_up(x, lo, i), exit=_cross_up(x, hi, i))
        elif n == "donchian_breakout":
            (d,) = self.provider(bars, [{"id": "DONCHIAN", "params": {"period": p["period"]}}])
            up, lo = d["upper"], d["lower"]
            closes = [b["close"] for b in bars]

            def dec(i: int) -> Decision:
                if i == 0 or up[i - 1] is None:
                    return Decision()
                return Decision(entry=closes[i] > up[i - 1], exit=closes[i] < lo[i - 1])

            self._decide = dec
        elif n == "supertrend_follow":
            (st,) = self.provider(bars, [{"id": "SUPERTREND", "params": {"period": p["period"], "multiplier": p["multiplier"]}}])
            d = st["direction"]
            self._decide = lambda i: Decision(
                entry=i > 0 and d[i] == 1 and d[i - 1] == -1, exit=i > 0 and d[i] == -1 and d[i - 1] == 1
            )

    def decide(self, i: int) -> Decision:
        return self._decide(i)


# ----------------------------------------------------------------------------- RSL-1 (upstream compiler, read-only)

MAX_RSL_SOURCE = 20_000


class RSLStrategy:
    """Adapter from an upstream RSL-1 program to the engine contract."""

    def __init__(self, source: str) -> None:
        from app.engines import strategy_dsl as rsl

        if not isinstance(source, str) or not source.strip():
            raise StrategyError("INVALID_INPUT", "RSL source is empty")
        if len(source) > MAX_RSL_SOURCE:
            raise StrategyError("PAYLOAD_TOO_LARGE", f"RSL source exceeds {MAX_RSL_SOURCE} characters")
        self._rsl = rsl
        try:
            self.program = rsl.compile_source(source)
        except rsl.DSLError as exc:
            raise StrategyError("RSL_INVALID", str(exc), {"code": getattr(exc, "code", None), "line": getattr(exc, "line", None), "col": getattr(exc, "col", None)}) from exc
        self.source_digest = self.program.source_digest
        self.dsl_version = rsl.DSL_VERSION
        self.strategy_id = f"rsl:{self.source_digest[:16]}"
        r = self.program.risk
        self.risk = {k: float(v) for k, v in (
            ("stop_loss_pct", getattr(r, "stop_loss_pct", None)),
            ("take_profit_pct", getattr(r, "take_profit_pct", None)),
            ("max_position_pct", getattr(r, "max_position_pct", None)),
        ) if v is not None} if r is not None else {}
        self._prepared = None

    def describe(self) -> dict:
        return {"kind": "rsl", "dsl_version": self.dsl_version, "source_digest": self.source_digest, "inputs": dict(self.program.inputs), "risk": self.risk}

    def prepare(self, bars: list[dict]) -> None:
        ctx = self._rsl.SeriesContext(
            open=[float(b["open"]) for b in bars], high=[float(b["high"]) for b in bars], low=[float(b["low"]) for b in bars],
            close=[float(b["close"]) for b in bars], volume=[float(b.get("volume") or 0.0) for b in bars],
        )
        try:
            self._prepared = self._rsl.prepare(self.program, ctx)
        except self._rsl.DSLError as exc:
            raise StrategyError("RSL_RUNTIME", str(exc), {"code": getattr(exc, "code", None)}) from exc

    def decide(self, i: int) -> Decision:
        d = self._rsl.evaluate_at(self._prepared, i)
        return Decision(entry=bool(d.entry), exit=bool(d.exit))


def build_strategy(spec: dict, provider: IndicatorProvider):
    """spec = {"template": name, "params": {...}} or {"rsl": source}."""
    if not isinstance(spec, dict):
        raise StrategyError("INVALID_INPUT", "strategy must be an object")
    if ("rsl" in spec) == ("template" in spec):
        raise StrategyError("INVALID_INPUT", "strategy needs exactly one of 'template' or 'rsl'")
    if "rsl" in spec:
        return RSLStrategy(spec["rsl"])
    return TemplateStrategy(spec["template"], spec.get("params"), provider)
