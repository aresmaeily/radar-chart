"""D16 AI Strategy Designer — deterministic mode.

Natural-language request (Persian or English) → ambiguity clarification →
structured hypothesis → RSL-1 program text → validation by the upstream RSL-1
compiler (imported read-only; its own parser/type-checker/validator, no
``eval``/``exec``) → synthetic sandbox smoke run through the upstream RSL
interpreter → candidate state. Backtests are requested through the
``BacktestHook`` interface that Agent 4 implements; approval is human-only.

The grammar is a closed template grammar, not a language model. It covers
the common shapes listed in ``SUPPORTED`` and asks instead of guessing when a
request is incomplete, unsupported, contradictory or asks for shorting.

States::

    needs_clarification ─(answers)→ hypothesis_ready → candidate | rsl_invalid
    candidate → backtest_requested → backtest_attached → awaiting_human_review
    awaiting_human_review ─(named human)→ approved_for_lifecycle_entry | rejected

``approved_for_lifecycle_entry`` is not promotion: it only records that a
human accepted the candidate as input to the governed lifecycle
(WFO/OOS/robustness/review), which the designer never touches.
"""

from __future__ import annotations

import hashlib
import re
import threading
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from services.ai_brain.analysis.series import ensure_upstream_importable
from services.ai_brain.governor import GovernanceRefusal, Governor
from services.ai_brain.versions import STRATEGY_GRAMMAR_VERSION

ensure_upstream_importable()
from app.engines import strategy_dsl as rsl  # noqa: E402  (upstream RSL-1, read-only)

SUPPORTED = (
    "EMA/SMA crossover of two periods (کراس EMA 20 و 50 / EMA 20/50 crossover)",
    "golden cross (SMA 50/200)",
    "RSI threshold (RSI زیر 30 / RSI below 30, optional period)",
    "price above/below a moving average (قیمت بالای EMA 200 / close above SMA 200)",
    "N-bar high breakout (شکست سقف 20 روزه / 20-bar high breakout)",
    "exit clause after خروج/exit using the same shapes",
    "risk: stop loss / take profit / trailing in % (حد ضرر 2٪، حد سود 4٪)",
)
UNSUPPORTED_WORDS = {
    "macd": "MACD", "ichimoku": "Ichimoku", "ایچیموکو": "Ichimoku", "bollinger": "Bollinger", "بولینگر": "Bollinger",
    "stochastic": "Stochastic", "استوکاستیک": "Stochastic", "fibonacci": "Fibonacci", "فیبوناچی": "Fibonacci",
    "vwap": "VWAP", "obv": "OBV", "ichi": "Ichimoku", "سوپرترند": "SuperTrend", "supertrend": "SuperTrend",
}
_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫٪،", "01234567890123456789.%,")

_PHRASES = [
    ("میانگین متحرک نمایی", " ema "), ("میانگین نمایی", " ema "), ("میانگین متحرک ساده", " sma "),
    ("میانگین ساده", " sma "), ("میانگین متحرک", " ma "), ("moving average", " ma "),
    ("آر اس آی", " rsi "), ("کراس طلایی", " golden cross "), ("کراس مرگ", " death cross "),
]
_MA = r"(ema|sma|ma)"
_NUM = r"(\d+(?:\.\d+)?)"
_LT = r"(?:زیر|کمتر از|پایین‌?تر از|کوچکتر از|below|under|less than|<)"
_GT = r"(?:بالای|بالاتر از|بیشتر از|بزرگتر از|above|over|greater than|>)"
_EXIT_SPLIT = re.compile(r"(?:\bخروج\b|\bexit\b|\bsell when\b|\bبفروش\b|\bclose when\b)")


def normalize(text: str) -> str:
    t = text.translate(_DIGITS).lower().replace("\u200c", " ")
    for a, b in _PHRASES:
        t = t.replace(a, b)
    return re.sub(r"\s+", " ", t).strip()


@dataclass
class Clarification:
    id: str
    question_en: str
    question_fa: str
    blocking: bool
    choices: list[str] = field(default_factory=list)


def _q(cid, en, fa, blocking=True, choices=None) -> Clarification:
    return Clarification(cid, en, fa, blocking, list(choices or []))


def _parse_part(t: str, answers: dict[str, str], where: str, qs: list[Clarification], assumptions: list[str]) -> list[dict]:
    conds: list[dict] = []
    if "golden cross" in t:
        conds.append({"type": "ma_cross", "ma": "sma", "fast": 50, "slow": 200, "direction": "above"})
        assumptions.append("golden cross = SMA 50 crossing above SMA 200")
    if "death cross" in t:
        conds.append({"type": "ma_cross", "ma": "sma", "fast": 50, "slow": 200, "direction": "below"})
    if re.search(r"کراس|تقاطع|cross", t.replace("golden cross", "").replace("death cross", "")):
        m = re.search(_MA + r"\s*\(?\s*(\d+)\s*\)?\s*(?:و|and|/|,|-|با|over|above|across)\s*(?:" + _MA + r")?\s*\(?\s*(\d+)", t)
        ma = m.group(1) if m else (re.search(_MA, t).group(1) if re.search(_MA, t) else None)
        fast = slow = None
        if m:
            a, b = int(m.group(2)), int(m.group(4))
            fast, slow = min(a, b), max(a, b)
        fast = int(answers.get(f"{where}_fast_period", fast or 0)) or None
        slow = int(answers.get(f"{where}_slow_period", slow or 0)) or None
        ma = answers.get(f"{where}_ma_type", ma)
        if ma in (None, "ma"):
            qs.append(_q(f"{where}_ma_type", "Exponential (EMA) or simple (SMA) moving averages?",
                         "میانگین متحرک نمایی (EMA) یا ساده (SMA)؟", choices=["ema", "sma"]))
        if not fast or not slow:
            qs.append(_q(f"{where}_fast_period" if not fast else f"{where}_slow_period",
                         "Which two periods should cross (e.g. 20 and 50)?", "کدام دو دوره با هم کراس کنند (مثلاً ۲۰ و ۵۰)؟"))
        if fast and slow and fast == slow:
            qs.append(_q(f"{where}_slow_period", "The two periods are equal; which slow period?", "دو دوره برابرند؛ دوره‌ی کند چند باشد؟"))
        direction = None
        if re.search(r"(?:کراس|cross\w*)\s*(?:رو به بالا|به بالا|صعودی|up|above)|bullish cross|crosses? above", t):
            direction = "above"
        elif re.search(r"(?:کراس|cross\w*)\s*(?:رو به پایین|به پایین|نزولی|down|below)|bearish cross|crosses? below", t):
            direction = "below"
        if direction is None:
            direction = "below" if where == "exit" else "above"
            assumptions.append(f"{where}: fast {('crosses above' if direction == 'above' else 'crosses below')} slow "
                               "(direction not stated)")
        if ma in ("ema", "sma") and fast and slow and fast != slow:
            conds.append({"type": "ma_cross", "ma": ma, "fast": fast, "slow": slow, "direction": direction})
    for m in re.finditer(r"rsi\s*\(?\s*(\d+)?\s*\)?\s*(" + _LT + "|" + _GT + r")\s*" + _NUM, t):
        period = int(m.group(1) or answers.get("rsi_period", 14))
        if not m.group(1):
            assumptions.append("RSI period 14 (not stated)")
        op = "<" if re.fullmatch(_LT, m.group(2)) else ">"
        level = float(m.group(3))
        if not 0 < level < 100:
            qs.append(_q(f"{where}_rsi_level", "RSI thresholds must be between 0 and 100; which level?", "آستانه‌ی RSI باید بین ۰ و ۱۰۰ باشد؛ چه عددی؟"))
            continue
        conds.append({"type": "rsi", "period": period, "op": op, "level": level})
    if "rsi" in t and not any(c["type"] == "rsi" for c in conds) and not any(q.id.endswith("rsi_level") for q in qs):
        lvl = answers.get(f"{where}_rsi_level")
        if lvl:
            op = answers.get(f"{where}_rsi_op", "<")
            conds.append({"type": "rsi", "period": 14, "op": op, "level": float(lvl)})
        else:
            qs.append(_q(f"{where}_rsi_level", "RSI above or below which level (e.g. below 30)?",
                         "RSI بالای یا زیر چه سطحی (مثلاً زیر ۳۰)؟"))
    for m in re.finditer(r"(?:قیمت|close|price)\s*(" + _LT + "|" + _GT + r")\s*" + _MA + r"\s*\(?\s*(\d+)", t):
        ma = m.group(2)
        if ma == "ma":
            qs.append(_q(f"{where}_ma_type", "Exponential (EMA) or simple (SMA)?", "نمایی (EMA) یا ساده (SMA)؟", choices=["ema", "sma"]))
            continue
        conds.append({"type": "price_ma", "op": "<" if re.fullmatch(_LT, m.group(1)) else ">", "ma": ma, "period": int(m.group(3))})
    m = re.search(r"(?:شکست|breakout|break)\s*(?:of\s*)?(?:the\s*)?(?:سقف|high)\s*(\d+)", t) or re.search(
        r"(\d+)\s*-?\s*(?:day|bar|روزه|کندلی)\s*(?:high)?\s*(?:breakout|شکست)", t)
    if m:
        conds.append({"type": "breakout", "n": int(m.group(1))})
    return conds


def parse_request(text: str, answers: dict[str, str] | None = None) -> dict[str, Any]:
    answers = {k: str(v) for k, v in (answers or {}).items()}
    t = normalize(text)
    qs: list[Clarification] = []
    assumptions: list[str] = []
    for w, name in UNSUPPORTED_WORDS.items():
        if re.search(rf"\b{re.escape(w)}\b", t) or (not w.isascii() and w in t):
            qs.append(_q("unsupported_indicator", f"{name} is not in the RSL-1 function set (sma, ema, rsi, stdev, highest, "
                         "lowest, atr). Rephrase with supported indicators?",
                         f"{name} در مجموعه‌ی توابع RSL-1 نیست. با اندیکاتورهای پشتیبانی‌شده بازنویسی شود؟"))
            break
    if re.search(r"\bshort\b|شورت|فروش استقراضی|death cross", t) and answers.get("side") != "long":
        qs.append(_q("side", "RSL-1 programs are long-only (ENTRY/EXIT). Keep it long-only?",
                     "برنامه‌های RSL-1 فقط خرید (لانگ) هستند. به صورت فقط خرید ادامه دهیم؟", choices=["long"]))
    parts = _EXIT_SPLIT.split(t, maxsplit=1)
    entry_t, exit_t = parts[0], (parts[1] if len(parts) > 1 else "")
    entry = _parse_part(entry_t, answers, "entry", qs, assumptions)
    exit_ = _parse_part(exit_t, answers, "exit", qs, assumptions) if exit_t else []
    risk: dict[str, float] = {}
    for key, pat in (("stop_loss_pct", r"(?:حد ضرر|استاپ لاس|استاپ|stop[- ]?loss|\bsl\b)\s*(?:متحرک\s*)?(?:of\s*)?"),
                     ("take_profit_pct", r"(?:حد سود|تارگت|هدف سود|take[- ]?profit|\btp\b)\s*(?:of\s*)?"),
                     ("trailing_pct", r"(?:حد ضرر متحرک|تریلینگ|trailing(?: stop)?)\s*(?:of\s*)?")):
        m = re.search(pat + _NUM + r"\s*(?:%|درصد|percent)", t)
        if m:
            risk[key] = float(m.group(1))
    if "trailing_pct" in risk and risk.get("stop_loss_pct") == risk["trailing_pct"] and "متحرک" in t:
        risk.pop("stop_loss_pct")
    for k, v in list(risk.items()):
        if not 0 < v <= 100:
            qs.append(_q(k, f"{k} must be within (0, 100]; which value?", f"{k} باید بین ۰ و ۱۰۰ باشد؛ چه مقداری؟"))
            risk.pop(k)
    rsis = [c for c in entry if c["type"] == "rsi"]
    if any(a["op"] == "<" and b["op"] == ">" and a["level"] <= b["level"] for a in rsis for b in rsis):
        qs.append(_q("entry_conflict", "Entry asks RSI to be both below and above incompatible levels; which one?",
                     "شرط ورود همزمان RSI را زیر و بالای سطوح ناسازگار می‌خواهد؛ کدام؟"))
    if not entry and not any(q.blocking for q in qs):
        qs.append(_q("no_strategy", "I could not recognise an entry rule. Supported shapes: " + "; ".join(SUPPORTED),
                     "قانون ورود قابل تشخیص نبود. الگوهای پشتیبانی‌شده: " + "؛ ".join(SUPPORTED)))
    if entry and not exit_:
        cross = next((c for c in entry if c["type"] == "ma_cross"), None)
        if cross:
            exit_ = [dict(cross, direction="below" if cross["direction"] == "above" else "above")]
            assumptions.append("exit on the opposite crossover (no exit stated)")
        elif not risk:
            qs.append(_q("exit_rule", "How should positions exit (e.g. 'exit RSI above 70', stop loss 2%)?",
                         "خروج چگونه باشد (مثلاً «خروج RSI بالای ۷۰» یا حد ضرر ۲٪)؟"))
    tf = answers.get("timeframe")
    if not tf:
        m = re.search(r"\b(1m|5m|15m|30m|1h|4h|1d|1w)\b|روزانه|daily|هفتگی|weekly|ساعتی|hourly|۴ ساعته|4 ساعته", t)
        if m:
            tf = {"روزانه": "1D", "daily": "1D", "هفتگی": "1W", "weekly": "1W", "ساعتی": "1h", "hourly": "1h",
                  "4 ساعته": "4h"}.get(m.group(0), m.group(0).upper() if m.group(0).endswith(("d", "w")) else m.group(0))
    if not tf:
        qs.append(_q("timeframe", "Which timeframe should this be researched on? (RSL is timeframe-agnostic; "
                     "the backtest needs one)", "روی چه تایم‌فریمی بررسی شود؟", blocking=False,
                     choices=["1D", "4h", "1h", "1W"]))
    seen: set[str] = set()
    uniq_q = [q for q in qs if not (q.id in seen or seen.add(q.id))]
    return {"normalized": t, "entry": entry, "exit": exit_, "risk": risk, "timeframe": tf,
            "clarifications": uniq_q, "assumptions": list(dict.fromkeys(assumptions))}


# --------------------------------------------------------------------------- RSL emission


def _expr(c: dict, inputs: dict[str, float], tag: str) -> str:
    def inp(name: str, v: float) -> str:  # one shared INPUT namespace; equal values reuse one INPUT
        key = name
        i = 2
        while key in inputs and inputs[key] != v:
            key = f"{name}_{i}"
            i += 1
        inputs[key] = v
        return key

    if c["type"] == "ma_cross":
        f, s = inp(f"{c['ma']}_fast", c["fast"]), inp(f"{c['ma']}_slow", c["slow"])
        fn = "crossover" if c["direction"] == "above" else "crossunder"
        return f"{fn}({c['ma']}(close, {f}), {c['ma']}(close, {s}))"
    if c["type"] == "rsi":
        return f"rsi(close, {inp('rsi_len', c['period'])}) {c['op']} {inp('rsi_level', c['level'])}"
    if c["type"] == "price_ma":
        return f"close {c['op']} {c['ma']}(close, {inp(c['ma'] + '_len', c['period'])})"
    if c["type"] == "breakout":
        return f"close > ref(highest(high, {inp('breakout_len', c['n'])}), 1)"
    raise ValueError(c["type"])


def _num(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else repr(float(v))


def emit_rsl(h: dict) -> str:
    inputs: dict[str, float] = {}
    entry = " and ".join(_expr(c, inputs, "entry") for c in h["entry"])
    exit_ = " and ".join(_expr(c, inputs, "exit") for c in h["exit"]) if h["exit"] else ""
    lines = [f"INPUT {k} = {_num(v)}" for k, v in inputs.items()]
    if h["risk"]:
        lines.append("RISK " + ", ".join(f"{k} = {_num(v)}" for k, v in h["risk"].items()))
    lines.append(f"ENTRY {entry}")
    if exit_:
        lines.append(f"EXIT {exit_}")
    return "\n".join(lines) + "\n"


def validate_rsl(source: str) -> dict[str, Any]:
    """Validate with the upstream RSL-1 compiler. Never executes the text as Python."""
    try:
        program = rsl.compile_source(source)
    except rsl.DSLError as exc:
        return {"ok": False, "code": getattr(exc, "code", "DSL_ERROR"), "message": str(exc),
                "line": getattr(exc, "line", None), "col": getattr(exc, "col", None), "dsl_version": rsl.DSL_VERSION}
    return {"ok": True, "source_digest": program.source_digest, "dsl_version": rsl.DSL_VERSION,
            "inputs": dict(program.inputs), "nodes": rsl.validator.count_nodes(program) if hasattr(rsl, "validator") else None}


def sandbox_smoke(source: str, bars: list[dict]) -> dict[str, Any]:
    """Run the upstream RSL interpreter over SYNTHETIC bars: proves the program evaluates, nothing more."""
    program = rsl.compile_source(source)
    ctx = rsl.SeriesContext(open=[b["open"] for b in bars], high=[b["high"] for b in bars], low=[b["low"] for b in bars],
                            close=[b["close"] for b in bars], volume=[float(b.get("volume") or 0) for b in bars])
    decisions = rsl.run_over_series(program, ctx)
    entries = sum(d.entry for d in decisions)
    out = {"bars": len(bars), "entries": entries, "exits": sum(d.exit for d in decisions),
           "data": "SYNTHETIC_OR_PAPER", "note": "smoke evaluation only; not a backtest, no performance claim"}
    if entries == 0:
        out["warning_en"] = ("No entry fired on the synthetic sandbox: the entry conditions may rarely co-occur "
                             "(e.g. a bullish crossover seldom coincides with RSI < 30).")
        out["warning_fa"] = "هیچ ورودی روی داده‌ی ساختگی رخ نداد: شرط‌های ورود ممکن است به‌ندرت همزمان شوند."
    return out


def describe(h: dict) -> tuple[str, str]:
    def en(c):
        if c["type"] == "ma_cross":
            return f"{c['ma'].upper()} {c['fast']} crosses {c['direction']} {c['ma'].upper()} {c['slow']}"
        if c["type"] == "rsi":
            return f"RSI({c['period']}) {'below' if c['op'] == '<' else 'above'} {_num(c['level'])}"
        if c["type"] == "price_ma":
            return f"close {'below' if c['op'] == '<' else 'above'} {c['ma'].upper()} {c['period']}"
        return f"close breaks the prior {c['n']}-bar high"

    def fa(c):
        if c["type"] == "ma_cross":
            d = "رو به بالا" if c["direction"] == "above" else "رو به پایین"
            return f"کراس {d} {c['ma'].upper()} {c['fast']} و {c['slow']}"
        if c["type"] == "rsi":
            return f"RSI({c['period']}) {'زیر' if c['op'] == '<' else 'بالای'} {_num(c['level'])}"
        if c["type"] == "price_ma":
            return f"قیمت {'زیر' if c['op'] == '<' else 'بالای'} {c['ma'].upper()} {c['period']}"
        return f"شکست سقف {c['n']} کندل قبل"

    s_en = "Long when " + " and ".join(en(c) for c in h["entry"])
    s_fa = "خرید وقتی " + " و ".join(fa(c) for c in h["entry"])
    if h["exit"]:
        s_en += "; exit when " + " and ".join(en(c) for c in h["exit"])
        s_fa += "؛ خروج وقتی " + " و ".join(fa(c) for c in h["exit"])
    if h["risk"]:
        s_en += "; risk " + ", ".join(f"{k}={_num(v)}%" for k, v in h["risk"].items())
        s_fa += "؛ ریسک " + "، ".join(f"{k}={_num(v)}٪" for k, v in h["risk"].items())
    return s_en, s_fa


# --------------------------------------------------------------------------- backtest hook (Agent 4)


@dataclass(frozen=True)
class BacktestHookRequest:
    candidate_id: str
    rsl_source: str
    source_digest: str
    dsl_version: str
    timeframe: str | None
    risk: dict[str, float]
    # Added in wave 2 (defaults keep wave-1 callers valid). Real-data runs stay refused by the
    # governor (AI2_ENABLED=0), so a hook only ever sees data_mode="synthetic".
    data_mode: str = "synthetic"
    oos_fraction: float = 0.3
    seed: int = 42
    run_id: str | None = None


@dataclass(frozen=True)
class BacktestHookResult:
    status: Literal["not_connected", "queued", "completed", "failed"]
    envelope_id: str | None = None
    dataset_hash: str | None = None
    trust: str = "SYNTHETIC_OR_PAPER"
    metrics: dict[str, Any] = field(default_factory=dict)
    message: str = ""


class BacktestHook(Protocol):
    def submit(self, request: BacktestHookRequest) -> BacktestHookResult: ...


class NotConnectedBacktestHook:
    """Default until Agent 4 wires the deterministic backtest/envelope service."""

    def submit(self, request: BacktestHookRequest) -> BacktestHookResult:
        return BacktestHookResult("not_connected", message="backtest hook not connected; Agent 4 provides the implementation")


# --------------------------------------------------------------------------- candidates


TRANSITIONS = {
    "needs_clarification": {"hypothesis_ready"},
    "hypothesis_ready": {"candidate", "rsl_invalid"},
    "candidate": {"backtest_requested", "awaiting_human_review"},
    "backtest_requested": {"backtest_attached", "candidate"},
    "backtest_attached": {"awaiting_human_review"},
    "awaiting_human_review": {"approved_for_lifecycle_entry", "rejected"},
    "rsl_invalid": set(),
    "approved_for_lifecycle_entry": set(),
    "rejected": set(),
}


class DesignerService:
    def __init__(self, governor: Governor, memory=None, hook: BacktestHook | None = None,
                 sandbox_bars: list[dict] | None = None) -> None:
        self.governor = governor
        self.memory = memory
        self.hook = hook or NotConnectedBacktestHook()
        self._lock = threading.Lock()
        self.candidates: dict[str, dict[str, Any]] = {}
        if sandbox_bars is None:
            from services.ai_brain.fixtures import synthetic_bars

            sandbox_bars = synthetic_bars(400, seed=42)
        self.sandbox_bars = sandbox_bars

    def _record(self, kind: str, payload: dict) -> str | None:
        if self.memory is None:
            return None
        return self.memory.append(kind, payload, actor="ai-brain")["episode_id"]

    def _move(self, cand: dict, target: str, actor: str, note: str = "") -> None:
        if target not in TRANSITIONS[cand["state"]]:
            raise GovernanceRefusal("ILLEGAL_TRANSITION", f"{cand['state']} → {target} is not allowed")
        cand["history"].append({"from": cand["state"], "to": target, "actor": actor, "note": note})
        cand["state"] = target
        self._record("candidate_decision", {"candidate_id": cand["candidate_id"], "to": target, "actor": actor, "note": note})

    def design(self, text: str, *, answers: dict[str, str] | None = None, actor: str = "chart-ui") -> dict[str, Any]:
        self.governor.require("design_strategy_candidate", actor=actor)
        parsed = parse_request(text, answers)
        blocking = [q for q in parsed["clarifications"] if q.blocking]
        base = {"grammar_version": STRATEGY_GRAMMAR_VERSION, "request": text, "normalized": parsed["normalized"],
                "clarifications": [q.__dict__ for q in parsed["clarifications"]], "assumptions": parsed["assumptions"],
                "advisory_only": True}
        if blocking:
            return base | {"state": "needs_clarification", "hypothesis": None, "rsl": None}
        h = {"entry": parsed["entry"], "exit": parsed["exit"], "risk": parsed["risk"], "timeframe": parsed["timeframe"]}
        return self._materialize(h, base, actor)

    def design_structured(self, h: dict[str, Any], *, actor: str = "ai-brain", parent_id: str | None = None,
                          rationale: str = "") -> dict[str, Any]:
        """Materialize a structured hypothesis (e.g. a research-loop variant) through the same
        RSL emission → upstream validation → sandbox path as a natural-language request."""
        self.governor.require("design_strategy_candidate", actor=actor)
        h = {"entry": [dict(c) for c in h["entry"]], "exit": [dict(c) for c in h.get("exit", [])],
             "risk": dict(h.get("risk", {})), "timeframe": h.get("timeframe")}
        base = {"grammar_version": STRATEGY_GRAMMAR_VERSION, "request": f"variant of {parent_id}: {rationale}",
                "normalized": "", "clarifications": [], "assumptions": [], "advisory_only": True,
                "parent_id": parent_id}
        return self._materialize(h, base, actor)

    def _materialize(self, h: dict[str, Any], base: dict[str, Any], actor: str) -> dict[str, Any]:
        s_en, s_fa = describe(h)
        hypothesis = h | {
            "statement_en": s_en, "statement_fa": s_fa,
            "falsification_en": "Rejected if the deterministic backtest with costs, then walk-forward/OOS, shows no "
                                "robust edge versus buy-and-hold on the same data and cutoff.",
            "falsification_fa": "اگر بک‌تست قطعی با هزینه‌ها و سپس walk-forward/خارج از نمونه برتری پایداری نسبت به "
                                "خرید و نگهداری روی همان داده نشان ندهد، رد می‌شود.",
        }
        source = emit_rsl(h)
        self.governor.require("validate_rsl", actor=actor)
        validation = validate_rsl(source)
        cid = "cand-" + uuid.uuid4().hex[:12]
        cand = {"candidate_id": cid, "state": "hypothesis_ready", "hypothesis": hypothesis, "rsl": source,
                "validation": validation, "sandbox": None, "backtest": None, "history": [], "author": actor,
                "duplicate_of": None,
                # SEC-016: kept on the stored record so review/approval can walk the parent chain
                "parent_id": base.get("parent_id")}
        if validation["ok"]:
            with self._lock:
                dup = next((c for c in self.candidates.values() if c["validation"].get("source_digest") ==
                            validation["source_digest"]), None)
            if dup:
                cand["duplicate_of"] = dup["candidate_id"]
            cand["sandbox"] = sandbox_smoke(source, self.sandbox_bars)
            self._move(cand, "candidate", "ai-brain", "RSL-1 validated by upstream compiler; synthetic sandbox evaluated")
        else:
            self._move(cand, "rsl_invalid", "ai-brain", validation.get("code", ""))
        cand["episode_id"] = self._record("strategy_candidate", {k: cand[k] for k in ("candidate_id", "hypothesis", "rsl",
                                                                                       "validation", "sandbox", "duplicate_of")})
        with self._lock:
            self.candidates[cid] = cand
        return base | cand

    def get(self, cid: str) -> dict[str, Any]:
        if cid not in self.candidates:
            raise GovernanceRefusal("UNKNOWN_CANDIDATE", cid)
        return self.candidates[cid]

    def request_backtest(self, cid: str, *, actor: str = "chart-ui", run_id: str | None = None,
                         seed: int = 42) -> dict[str, Any]:
        from services.ai_brain.backtest_hooks import normalize_result

        cand = self.get(cid)
        self._move(cand, "backtest_requested", actor)
        req = BacktestHookRequest(cid, cand["rsl"], cand["validation"]["source_digest"],
                                  cand["validation"]["dsl_version"], cand["hypothesis"]["timeframe"],
                                  dict(cand["hypothesis"]["risk"]), run_id=run_id, seed=seed)
        try:
            res = normalize_result(self.hook.submit(req))
        except Exception as exc:  # a failing hook is isolated: the candidate returns to `candidate`
            res = BacktestHookResult("failed", message=f"hook error: {type(exc).__name__}: {exc}"[:300])
        cand["backtest"] = dict(res.__dict__)
        if res.status == "completed" and res.envelope_id:
            self._move(cand, "backtest_attached", "backtest-hook", f"envelope {res.envelope_id}")
        elif res.status in ("not_connected", "failed"):
            self._move(cand, "candidate", "ai-brain", f"backtest {res.status}")
        return cand

    def submit_for_review(self, cid: str, *, actor: str = "chart-ui") -> dict[str, Any]:
        cand = self.get(cid)
        self._move(cand, "awaiting_human_review", actor,
                   "" if cand["state"] == "backtest_attached" else "submitted without backtest evidence")
        return cand

    def decide(self, cid: str, *, decision: Literal["approve", "reject"], actor: str, actor_kind: str,
               rationale: str) -> dict[str, Any]:
        cand = self.get(cid)
        action = "approve_candidate" if decision == "approve" else "reject_candidate"
        self.governor.require(action, actor=actor, actor_kind=actor_kind)
        if decision == "approve" and not (cand.get("backtest") or {}).get("envelope_id"):
            raise GovernanceRefusal("BACKTEST_EVIDENCE_REQUIRED", "approval needs an attached deterministic backtest envelope")
        if not rationale.strip():
            raise GovernanceRefusal("RATIONALE_REQUIRED", "a human decision needs a rationale")
        self._move(cand, "approved_for_lifecycle_entry" if decision == "approve" else "rejected", actor, rationale)
        return cand


def source_digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()
