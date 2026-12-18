"""Challenge / Skeptic specialist — deterministic critiques of a backtest result.

It never praises a result; it only looks for reasons to distrust it. Each
finding names the metric keys (evidence) it read, so the critique is auditable.
A missing metric is reported as *unverifiable*, never assumed fine.

Verdicts: ``rejected`` (any blocking finding), ``inconclusive`` (warnings
only), ``survives_challenge`` (no warnings). There is deliberately no
"validated" verdict: surviving a challenge on synthetic data is not validation
(G2 / owner acceptance governs that).

Metric keys read from ``BacktestHookResult.metrics`` (Agent 4 contract, see
docs/ai/RESEARCH_LOOP_INTEGRATION.md): ``trades``, ``sharpe``,
``net_return_pct``, ``max_drawdown_pct``, ``in_sample`` / ``out_of_sample``
(each a mapping with ``sharpe``, ``net_return_pct``, ``trades``; aliases
``is``/``oos``), ``variants_tested``, ``look_ahead_check``
(``passed``/``failed``), ``cost_model``.
"""

from __future__ import annotations

import math
import re
from dataclasses import asdict, dataclass, field
from typing import Any, Literal

from services.ai_brain.versions import SKEPTIC_VERSION

MIN_TRADES_BLOCK = 10
MIN_TRADES_WARN = 30
OOS_KEEP_RATIO = 0.5
VARIANTS_WARN = 5
VARIANTS_BLOCK = 20
SUSPICIOUS_SHARPE = 3.0
MAX_DD_WARN = 40.0

Severity = Literal["block", "warn", "info"]


@dataclass(frozen=True)
class Finding:
    code: str
    severity: Severity
    statement_en: str
    statement_fa: str
    evidence_keys: list[str] = field(default_factory=list)
    values: dict[str, Any] = field(default_factory=dict)


def _num(x: Any) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _section(m: dict, *names: str) -> dict:
    for n in names:
        if isinstance(m.get(n), dict):
            return m[n]
    return {}


_FUTURE_REF = re.compile(r"\bref\s*\([^,()]*(?:\([^()]*\)[^,()]*)*,\s*-\s*\d")


_FLAT = ("sharpe", "total_return", "max_drawdown", "trades", "win_rate", "cagr")


def canonical_metrics(raw: dict[str, Any]) -> dict[str, Any]:
    """Accept both metric shapes: the nested one in the contract (``in_sample``/``out_of_sample``) and the
    flat one Agent 4's ``services.quant`` hook emits (``is_sharpe``, ``oos_total_return`` as fractions,
    ``costs_preset``). Original keys are kept; derived keys are only added when absent."""
    m = dict(raw)
    flat_is = {k[3:]: v for k, v in raw.items() if k.startswith("is_") and k[3:] in _FLAT}
    flat_oos = {k[4:]: v for k, v in raw.items() if k.startswith("oos_") and k[4:] in _FLAT}

    def seg(d: dict) -> dict:
        out: dict[str, Any] = {}
        if _num(d.get("sharpe")) is not None:
            out["sharpe"] = _num(d["sharpe"])
        if _num(d.get("total_return")) is not None:
            out["net_return_pct"] = _num(d["total_return"]) * 100.0  # fraction → percent
        if _num(d.get("trades")) is not None:
            out["trades"] = _num(d["trades"])
        if _num(d.get("max_drawdown")) is not None:
            out["max_drawdown_pct"] = _num(d["max_drawdown"]) * 100.0
        return out

    if flat_is and "in_sample" not in m and "is" not in m:
        m["in_sample"] = seg(flat_is)
    if flat_oos and "out_of_sample" not in m and "oos" not in m:
        m["out_of_sample"] = seg(flat_oos)
    ins, oos = m.get("in_sample") or {}, m.get("out_of_sample") or {}
    if "trades" not in m and (ins.get("trades") is not None or oos.get("trades") is not None):
        m["trades"] = (ins.get("trades") or 0) + (oos.get("trades") or 0)
    if "sharpe" not in m and ins.get("sharpe") is not None:
        m["sharpe"] = ins["sharpe"]
    if "max_drawdown_pct" not in m:
        dds = [x["max_drawdown_pct"] for x in (ins, oos) if x.get("max_drawdown_pct") is not None]
        if dds:
            m["max_drawdown_pct"] = max(dds)
    if not m.get("cost_model") and raw.get("costs_preset"):
        m["cost_model"] = raw["costs_preset"]
    return m


def critique(result: dict[str, Any], *, rsl: str, variants_in_loop: int, data_mode: str = "synthetic") -> dict[str, Any]:
    """Critique one backtest result dict (``BacktestHookResult.__dict__``)."""
    f: list[Finding] = []
    status = result.get("status")
    m = canonical_metrics(dict(result.get("metrics") or {}))

    if _FUTURE_REF.search(rsl or ""):
        f.append(Finding("LOOK_AHEAD_IN_RULES", "block", "The rules reference a future bar (negative ref offset).",
                         "قواعد به کندل آینده ارجاع می‌دهند (ref با فاصله‌ی منفی).", ["rsl"]))
    if status != "completed":
        f.append(Finding("NO_DETERMINISTIC_EVIDENCE", "block",
                         f"No completed deterministic backtest (hook status: {status}); nothing can be concluded.",
                         f"هیچ بک‌تست قطعی کاملی وجود ندارد (وضعیت: {status})؛ نتیجه‌ای قابل استنتاج نیست.", ["status"],
                         {"status": status, "message": result.get("message", "")}))
        return _verdict(f, m, variants_in_loop)

    trades = _num(m.get("trades"))
    if trades is None:
        f.append(Finding("TRADES_UNVERIFIABLE", "warn", "Trade count not reported; sample size cannot be judged.",
                         "تعداد معاملات گزارش نشده؛ اندازه‌ی نمونه قابل قضاوت نیست.", ["trades"]))
    elif trades < MIN_TRADES_BLOCK:
        f.append(Finding("TOO_FEW_TRADES", "block", f"Only {int(trades)} trades: far too few to separate skill from luck.",
                         f"فقط {int(trades)} معامله: برای تفکیک مهارت از شانس بسیار کم است.", ["trades"], {"trades": trades}))
    elif trades < MIN_TRADES_WARN:
        f.append(Finding("FEW_TRADES", "warn", f"{int(trades)} trades: below the {MIN_TRADES_WARN}-trade comfort level.",
                         f"{int(trades)} معامله: کمتر از حد {MIN_TRADES_WARN} معامله.", ["trades"], {"trades": trades}))

    ins, oos = _section(m, "in_sample", "is"), _section(m, "out_of_sample", "oos")
    is_s, oos_s = _num(ins.get("sharpe")), _num(oos.get("sharpe"))
    is_r, oos_r = _num(ins.get("net_return_pct")), _num(oos.get("net_return_pct"))
    if not oos:
        f.append(Finding("OOS_UNVERIFIED", "warn", "No out-of-sample segment reported; in-sample results alone are not evidence.",
                         "بخش خارج از نمونه گزارش نشده؛ نتایج درون‌نمونه به‌تنهایی شاهد نیستند.", ["out_of_sample"]))
    else:
        degraded = False
        if is_s is not None and oos_s is not None:
            degraded = (is_s > 0 and oos_s < OOS_KEEP_RATIO * is_s) or (is_s > 0 >= oos_s)
        elif is_r is not None and oos_r is not None:
            degraded = (is_r > 0 and oos_r < OOS_KEEP_RATIO * is_r) or (is_r > 0 >= oos_r)
        else:
            f.append(Finding("OOS_UNVERIFIED", "warn", "OOS segment lacks comparable sharpe/return metrics.",
                             "بخش خارج از نمونه معیار قابل مقایسه ندارد.", ["in_sample", "out_of_sample"]))
        if degraded:
            sign_flip = (is_s or is_r or 0) > 0 >= (oos_s if oos_s is not None else (oos_r or 0))
            f.append(Finding("OOS_DEGRADATION", "block" if sign_flip else "warn",
                             f"Out-of-sample performance degrades (IS sharpe {is_s}, OOS sharpe {oos_s}; IS return {is_r}%, OOS return {oos_r}%).",
                             f"عملکرد خارج از نمونه افت می‌کند (شارپ درون {is_s}، بیرون {oos_s}؛ بازده درون {is_r}٪، بیرون {oos_r}٪).",
                             ["in_sample", "out_of_sample"], {"is_sharpe": is_s, "oos_sharpe": oos_s, "is_return": is_r,
                                                               "oos_return": oos_r}))

    hook_variants = int(_num(m.get("variants_tested")) or 1)
    n = max(1, hook_variants) * max(1, variants_in_loop)
    sharpe = _num(m.get("sharpe")) if _num(m.get("sharpe")) is not None else is_s
    if n >= VARIANTS_BLOCK and not (oos and not any(x.code == "OOS_DEGRADATION" for x in f)):
        f.append(Finding("OVERFITTING_MULTIPLE_TESTING", "block",
                         f"{n} variants were tested without a clean OOS check: the best one is likely a selection artefact.",
                         f"{n} نسخه آزموده شده بدون آزمون خارج از نمونه‌ی سالم: بهترین نسخه احتمالاً حاصل انتخاب است.",
                         ["variants_tested"], {"variants": n}))
    elif n >= VARIANTS_WARN:
        haircut = math.sqrt(2 * math.log(n))
        f.append(Finding("OVERFITTING_RISK", "warn",
                         f"{n} variants tested; expected best-of-{n} luck ≈ {haircut:.2f} standard deviations (multiple-testing haircut).",
                         f"{n} نسخه آزموده شده؛ شانس بهترینِ {n} نسخه حدود {haircut:.2f} انحراف معیار است.",
                         ["variants_tested"], {"variants": n, "haircut_sd": haircut}))
    if sharpe is not None and sharpe > SUSPICIOUS_SHARPE:
        f.append(Finding("SUSPICIOUS_SHARPE", "warn", f"Sharpe {sharpe:.2f} is implausibly high; check for leakage or bugs.",
                         f"شارپ {sharpe:.2f} به‌طور نامعقولی بالاست؛ نشت داده یا خطا بررسی شود.", ["sharpe"], {"sharpe": sharpe}))

    la = m.get("look_ahead_check")
    if la == "failed":
        f.append(Finding("LOOK_AHEAD_DETECTED", "block", "The quant engine's look-ahead check failed.",
                         "بررسی نگاه به آینده در موتور کمّی رد شد.", ["look_ahead_check"]))
    elif la != "passed":
        f.append(Finding("LOOK_AHEAD_UNVERIFIED", "warn", "No look-ahead check was reported by the quant engine.",
                         "موتور کمّی بررسی نگاه به آینده را گزارش نکرده است.", ["look_ahead_check"]))
    if not m.get("cost_model"):
        f.append(Finding("COSTS_UNVERIFIED", "warn", "No cost model reported; gross results overstate any edge.",
                         "مدل هزینه گزارش نشده؛ نتایج ناخالص برتری را بزرگ‌نمایی می‌کنند.", ["cost_model"]))
    dd = _num(m.get("max_drawdown_pct"))
    if dd is not None and abs(dd) > MAX_DD_WARN:
        f.append(Finding("DEEP_DRAWDOWN", "warn", f"Max drawdown {abs(dd):.1f}% exceeds {MAX_DD_WARN:.0f}%.",
                         f"بیشترین افت سرمایه {abs(dd):.1f}٪ و بیش از {MAX_DD_WARN:.0f}٪ است.", ["max_drawdown_pct"]))
    if result.get("trust") != "HISTORICAL" or data_mode != "real":
        f.append(Finding("SYNTHETIC_ONLY", "info", "Evaluated on SYNTHETIC_OR_PAPER data: says nothing about real markets.",
                         "روی داده‌ی ساختگی/کاغذی ارزیابی شده: چیزی درباره‌ی بازار واقعی نمی‌گوید.", ["trust"]))
    return _verdict(f, m, variants_in_loop)


def _verdict(f: list[Finding], m: dict, variants_in_loop: int) -> dict[str, Any]:
    if any(x.severity == "block" for x in f):
        v = "rejected"
    elif any(x.severity == "warn" for x in f):
        v = "inconclusive"
    else:
        v = "survives_challenge"
    return {"skeptic_version": SKEPTIC_VERSION, "verdict": v, "findings": [asdict(x) for x in f],
            "blocking": [x.code for x in f if x.severity == "block"], "variants_in_loop": variants_in_loop,
            "metric_keys_seen": sorted(m)}
