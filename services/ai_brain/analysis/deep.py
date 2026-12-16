"""Deeper deterministic analyzers (contract 1.1).

* Chart patterns from **confirmed** swings only: double top/bottom, head and
  shoulders (and inverse), triangles, wedges, channels, flags. Each finding
  carries its geometry (pivot points, fitted lines) and every coordinate is a
  value of the evidence it cites, so the contract validator can reject an
  invented line.
* Candlestick patterns on the cutoff bar (and the two before it).
* Regular and hidden divergence between price swings and RSI / MACD histogram.
* Multi-timeframe confluence score in [-1, 1] (closed higher-TF bars only).
* Regime classification (ADX + efficiency ratio + volatility percentile).
* Risk context: ATR stop distance, structural invalidation and an
  *educational* position-sizing illustration (never advice).
* Iran-market context: دامنه نوسان (daily price band) position, queue-risk
  heuristics marked **Provisional**, and the session phase at the cutoff from
  chart-core's versioned calendars.

Everything reads only bars at or before the cutoff. Swings need ``k`` later
bars inside the window, so a pattern cannot be confirmed by a future bar.
All confidences stay ≤ 0.60 (contract ceiling 0.65): these are rules, not
forecasts.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from services.ai_brain.analysis import series as S
from services.ai_brain.analysis.swings import Swing
from services.ai_brain.analysis.text import BIAS, CANDLE_NAMES, PATTERN_NAMES, STATUS_T, fa, num, pct
from services.ai_brain.contracts import PatternFinding, PatternLine, PatternPoint

CONF_PATTERN_FORMING = 0.40
CONF_PATTERN_CONFIRMED = 0.50
CONF_CANDLE = 0.35
CONF_DIVERGENCE = 0.45
CONF_CONTEXT = 0.45
CONF_QUEUE = 0.35
CONF_QUEUE_LOCKED = 0.45


class SessionLookup(Protocol):
    """Read-only access to chart-core's session calendars (via the engine bridge)."""

    def calendar(self, calendar_id: str) -> dict: ...

    def status(self, calendar_id: str, date: str) -> dict: ...


# --------------------------------------------------------------------------- helpers


def alternate(swings: list[Swing]) -> list[Swing]:
    """Collapse consecutive same-side swings to the most extreme one."""
    out: list[Swing] = []
    for s in sorted(swings, key=lambda x: (x.index, 0 if x.side == "high" else 1)):
        if out and out[-1].side == s.side:
            keep_new = s.price > out[-1].price if s.side == "high" else s.price < out[-1].price
            if keep_new:
                out[-1] = s
        else:
            out.append(s)
    return out


def _fit(points: list[Swing]) -> tuple[float, float]:
    """Least-squares line price = a + slope*index through pivot points."""
    n = len(points)
    xs = [p.index for p in points]
    ys = [p.price for p in points]
    mx, my = sum(xs) / n, sum(ys) / n
    den = sum((x - mx) ** 2 for x in xs)
    slope = 0.0 if den == 0 else sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den
    return my - slope * mx, slope


def _tol(last: float, atr: float | None) -> float:
    return max(0.5 * atr if atr else 0.0, 0.004 * abs(last)) or 1e-9


def _bias_kw(bias: str) -> dict:
    return {"bias_en": BIAS[bias][0], "bias_fa": BIAS[bias][1]}


# --------------------------------------------------------------------------- chart patterns


def _emit_pattern(b, tf: str, bars: list[dict], kind: str, family: str, bias: str, status: str,
                  pivots: list[tuple[str, Swing]], extra_values: dict[str, float],
                  lines: list[tuple[str, int, float, int, float]], inv: float | None, geom: str,
                  pivot_eids: list[str] | None = None) -> PatternFinding:
    # Pivots are confirmed swings unless the caller cites other evidence (flag poles are bar closes).
    swing_eids = pivot_eids if pivot_eids is not None else [b.swing_ev(tf, s) for _, s in pivots]
    values = {f"{role}": s.price for role, s in pivots} | extra_values
    for role, t1, p1, t2, p2 in lines:
        values[f"{role}_p1"] = p1
        values[f"{role}_p2"] = p2
    if inv is not None:
        values["invalidation"] = inv
    times = sorted({s.time for _, s in pivots} | {t for _, t1, _, t2, _ in lines for t in (t1, t2)})
    pid_ev = b.ev(f"ev:{tf}:pattern:{kind}:{pivots[0][1].time}", "pattern", tf,
                  f"pattern-geometry/{kind} (confirmed pivots k=3, tolerance max(0.5·ATR, 0.4%))", times, values)
    eids = swing_eids + [pid_ev]
    name_en, name_fa = PATTERN_NAMES[kind]
    b.claim("calculated_metric", "patterns", "pattern_geom", eids, tf=tf, name_en=name_en, name_fa=name_fa,
            geom=geom, geom_fa=fa(geom))
    conf = CONF_PATTERN_CONFIRMED if status == "confirmed" else CONF_PATTERN_FORMING
    kw = dict(tf=tf, name_en=name_en, name_fa=name_fa, status_en=STATUS_T[status][0],
              status_fa=STATUS_T[status][1], **_bias_kw(bias))
    if inv is not None:
        cid = b.claim("interpretation", "patterns", "pattern", eids, conf, inv=num(inv), **kw)
    else:
        cid = b.claim("interpretation", "patterns", "pattern_noinv", eids, conf, **kw)
    return PatternFinding(
        id=b._id("pattern"), kind=kind, family=family, bias=bias, status=status, claim_id=cid,
        points=[PatternPoint(role=r, time=s.time, price=s.price) for r, s in pivots],
        lines=[PatternLine(role=r, t1=t1, p1=p1, t2=t2, p2=p2) for r, t1, p1, t2, p2 in lines],
        invalidation_price=inv, evidence_ids=eids, confidence=conf,
    )


def _double(b, tf, bars, alt, tol) -> PatternFinding | None:
    closes = [x["close"] for x in bars]
    last_t = bars[-1]["time"]
    for i in range(len(alt) - 3, max(-1, len(alt) - 6), -1):
        a, m, c = alt[i], alt[i + 1], alt[i + 2]
        if c.index - a.index < 6:
            continue
        if a.side == "high" and m.side == "low" and c.side == "high":
            top = max(a.price, c.price)
            if abs(a.price - c.price) > tol or min(a.price, c.price) - m.price < 3 * tol:
                continue
            after = closes[c.index + 1:]
            if any(x > top for x in after):
                continue  # failed / invalidated
            status = "confirmed" if any(x < m.price for x in after) else "forming"
            return _emit_pattern(b, tf, bars, "double_top", "reversal", "bearish", status,
                                 [("top1", a), ("neckline", m), ("top2", c)], {"tolerance": tol},
                                 [("neckline", m.time, m.price, last_t, m.price)], top,
                                 f"tops {num(a.price)} / {num(c.price)}, neckline {num(m.price)}")
        if a.side == "low" and m.side == "high" and c.side == "low":
            bot = min(a.price, c.price)
            if abs(a.price - c.price) > tol or m.price - max(a.price, c.price) < 3 * tol:
                continue
            after = closes[c.index + 1:]
            if any(x < bot for x in after):
                continue
            status = "confirmed" if any(x > m.price for x in after) else "forming"
            return _emit_pattern(b, tf, bars, "double_bottom", "reversal", "bullish", status,
                                 [("bottom1", a), ("neckline", m), ("bottom2", c)], {"tolerance": tol},
                                 [("neckline", m.time, m.price, last_t, m.price)], bot,
                                 f"bottoms {num(a.price)} / {num(c.price)}, neckline {num(m.price)}")
    return None


def _hs(b, tf, bars, alt, tol) -> PatternFinding | None:
    closes = [x["close"] for x in bars]
    n = len(bars)
    last_t = bars[-1]["time"]
    for i in range(len(alt) - 5, max(-1, len(alt) - 8), -1):
        s1, n1, hd, n2, s2 = alt[i:i + 5]
        inverse = s1.side == "low"
        sign = -1 if inverse else 1
        if [x.side for x in (s1, n1, hd, n2, s2)] != (["low", "high", "low", "high", "low"] if inverse
                                                      else ["high", "low", "high", "low", "high"]):
            continue
        head_ok = sign * (hd.price - (max if not inverse else min)(s1.price, s2.price)) >= 2 * tol
        shoulders_ok = abs(s1.price - s2.price) <= 3 * tol
        if not (head_ok and shoulders_ok):
            continue
        slope = (n2.price - n1.price) / (n2.index - n1.index)
        neck_at = lambda j: n1.price + slope * (j - n1.index)  # noqa: E731
        neck_last = neck_at(n - 1)
        after = range(s2.index + 1, n)
        if any(sign * (closes[j] - hd.price) > 0 for j in after):
            continue
        status = "confirmed" if any(sign * (closes[j] - neck_at(j)) < 0 for j in after) else "forming"
        kind = "inverse_head_and_shoulders" if inverse else "head_and_shoulders"
        return _emit_pattern(
            b, tf, bars, kind, "reversal", "bullish" if inverse else "bearish", status,
            [("left_shoulder", s1), ("neck1", n1), ("head", hd), ("neck2", n2), ("right_shoulder", s2)],
            {"tolerance": tol, "neckline_slope_per_bar": slope},
            [("neckline", n1.time, n1.price, last_t, neck_last)], s2.price,
            f"head {num(hd.price)}, shoulders {num(s1.price)} / {num(s2.price)}, neckline {num(n1.price)}→{num(neck_last)}",
        )
    return None


def _lines(b, tf, bars, swings, tol) -> PatternFinding | None:
    n = len(bars)
    window_start = max(0, n - 80)
    highs = [s for s in swings if s.side == "high" and s.index >= window_start][-3:]
    lows = [s for s in swings if s.side == "low" and s.index >= window_start][-3:]
    if len(highs) < 2 or len(lows) < 2:
        return None
    ah, sh = _fit(highs)
    al, sl = _fit(lows)
    if any(abs(p.price - (ah + sh * p.index)) > 1.5 * tol for p in highs) or \
            any(abs(p.price - (al + sl * p.index)) > 1.5 * tol for p in lows):
        return None  # pivots do not sit on a line
    i0 = min(highs[0].index, lows[0].index)
    i1 = n - 1
    span = i1 - i0
    if span < 10:
        return None
    hi0, hi1, lo0, lo1 = ah + sh * i0, ah + sh * i1, al + sl * i0, al + sl * i1
    w0, w1 = hi0 - lo0, hi1 - lo1
    if w0 <= 0 or w1 <= 0:
        return None
    flat = lambda s: abs(s) * span <= tol  # noqa: E731
    dh = "flat" if flat(sh) else ("up" if sh > 0 else "down")
    dl = "flat" if flat(sl) else ("up" if sl > 0 else "down")
    converging = w1 < 0.75 * w0
    parallel = abs(w1 - w0) <= max(tol, 0.25 * w0)
    kind = family = bias = None
    if converging:
        table = {("flat", "up"): ("ascending_triangle", "continuation", "bullish"),
                 ("down", "flat"): ("descending_triangle", "continuation", "bearish"),
                 ("down", "up"): ("symmetrical_triangle", "bilateral", "neutral"),
                 ("up", "up"): ("rising_wedge", "reversal", "bearish"),
                 ("down", "down"): ("falling_wedge", "reversal", "bullish")}
        if (dh, dl) in table:
            kind, family, bias = table[(dh, dl)]
    elif parallel and dh == dl:
        kind, family, bias = {"up": ("ascending_channel", "continuation", "bullish"),
                              "down": ("descending_channel", "continuation", "bearish"),
                              "flat": ("horizontal_channel", "bilateral", "neutral")}[dh]
    if kind is None:
        return None
    last = bars[-1]["close"]
    if last > hi1 + tol:
        brk = "bullish"
    elif last < lo1 - tol:
        brk = "bearish"
    else:
        brk = None
    if brk is None:
        status = "forming"
    elif bias == "neutral" or brk == bias:
        status, bias = "confirmed", brk
    else:
        return None  # broke against the pattern's bias: failed
    t0, t1 = bars[i0]["time"], bars[i1]["time"]
    pivots = [(f"high{j + 1}", s) for j, s in enumerate(highs)] + [(f"low{j + 1}", s) for j, s in enumerate(lows)]
    inv = lows[-1].price if bias == "bullish" else highs[-1].price if bias == "bearish" else None
    return _emit_pattern(
        b, tf, bars, kind, family, bias, status, pivots,
        {"tolerance": tol, "upper_slope_per_bar": sh, "lower_slope_per_bar": sl, "width_start": w0, "width_end": w1},
        [("upper", t0, hi0, t1, hi1), ("lower", t0, lo0, t1, lo1)], inv,
        f"upper {num(hi0)}→{num(hi1)}, lower {num(lo0)}→{num(lo1)}, width {num(w0)}→{num(w1)}",
    )


def _flag(b, tf, bars, atr) -> PatternFinding | None:
    if not atr:
        return None
    n = len(bars)
    closes = [x["close"] for x in bars]
    pole_len = 8
    for c in range(5, 16):
        i_end = n - c - 1
        i_start = i_end - pole_len
        if i_start < 0:
            break
        pole = closes[i_end] - closes[i_start]
        if abs(pole) < 3 * atr:
            continue
        cons = bars[n - c:]
        hi = max(x["high"] for x in cons)
        lo = min(x["low"] for x in cons)
        if hi - lo > 0.5 * abs(pole):
            continue
        xs = list(range(c))
        ys = [x["close"] for x in cons]
        mx, my = sum(xs) / c, sum(ys) / c
        slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
        bull = pole > 0
        if bull and (closes[i_end] - lo > 0.5 * pole or slope > 0.1 * atr):
            continue
        if not bull and (hi - closes[i_end] > 0.5 * -pole or slope < -0.1 * atr):
            continue
        prior = cons[:-1]
        trig = max(x["high"] for x in prior) if bull else min(x["low"] for x in prior)
        status = "confirmed" if (closes[-1] > trig if bull else closes[-1] < trig) else "forming"
        s0 = Swing(i_start, bars[i_start]["time"], closes[i_start], "low" if bull else "high")
        s1 = Swing(i_end, bars[i_end]["time"], closes[i_end], "high" if bull else "low")
        pole_eids = [b.bar_ev(tf, bars[i_start]), b.bar_ev(tf, bars[i_end])]  # pole ends are bar closes
        t0, t1 = cons[0]["time"], cons[-1]["time"]
        kind = "bull_flag" if bull else "bear_flag"
        return _emit_pattern(
            b, tf, bars, kind, "continuation", "bullish" if bull else "bearish", status,
            [("pole_start", s0), ("pole_end", s1)],
            {"pole_move": pole, "atr14": atr, "flag_high": hi, "flag_low": lo, "flag_slope_per_bar": slope,
             "trigger": trig},
            [("flag_upper", t0, hi, t1, hi), ("flag_lower", t0, lo, t1, lo)], lo if bull else hi,
            f"pole {num(closes[i_start])}→{num(closes[i_end])} ({num(pole / atr)}×ATR), flag {num(lo)}–{num(hi)} over {c} bars",
            pivot_eids=pole_eids,
        )
    return None


def detect_patterns(b, tf: str, bars: list[dict], swings: list[Swing], atr: float | None) -> list[PatternFinding]:
    if len(bars) < 30:
        return []
    tol = _tol(bars[-1]["close"], atr)
    alt = alternate(swings)
    found = [p for p in (_hs(b, tf, bars, alt, tol), _double(b, tf, bars, alt, tol),
                         _lines(b, tf, bars, swings, tol), _flag(b, tf, bars, atr)) if p is not None]
    if not found:
        b.unc(f"{tf}:no_patterns", "u_patterns", [b.bar_ev(tf, bars[-1])])
    return found


# --------------------------------------------------------------------------- candlesticks


def detect_candles(b, tf: str, bars: list[dict], atr: float | None) -> list[str]:
    if len(bars) < 6:
        return []
    c3, c2, c1 = bars[-3], bars[-2], bars[-1]

    def parts(x):
        body = abs(x["close"] - x["open"])
        rng = x["high"] - x["low"]
        return body, rng, x["high"] - max(x["open"], x["close"]), min(x["open"], x["close"]) - x["low"]

    body, rng, uw, lw = parts(c1)
    pb, prng, _, _ = parts(c2)
    if rng <= 0:
        return []
    bull = lambda x: x["close"] > x["open"]  # noqa: E731
    bear = lambda x: x["close"] < x["open"]  # noqa: E731
    prior_up = bars[-2]["close"] > bars[-6]["close"]
    big = atr * 0.5 if atr else 0.0
    found: list[tuple[str, str, list[dict]]] = []
    if bear(c3) and parts(c3)[0] >= max(big, 0.5 * parts(c3)[1]) and pb <= 0.3 * parts(c3)[0] and bull(c1) \
            and c1["close"] > (c3["open"] + c3["close"]) / 2:
        found.append(("morning_star", "bullish", [c3, c2, c1]))
    elif bull(c3) and parts(c3)[0] >= max(big, 0.5 * parts(c3)[1]) and pb <= 0.3 * parts(c3)[0] and bear(c1) \
            and c1["close"] < (c3["open"] + c3["close"]) / 2:
        found.append(("evening_star", "bearish", [c3, c2, c1]))
    if bear(c2) and bull(c1) and c1["open"] <= c2["close"] and c1["close"] >= c2["open"] and body > pb:
        found.append(("bullish_engulfing", "bullish", [c2, c1]))
    elif bull(c2) and bear(c1) and c1["open"] >= c2["close"] and c1["close"] <= c2["open"] and body > pb:
        found.append(("bearish_engulfing", "bearish", [c2, c1]))
    elif pb >= big and pb > 0 and max(c1["open"], c1["close"]) < max(c2["open"], c2["close"]) and \
            min(c1["open"], c1["close"]) > min(c2["open"], c2["close"]):
        if bear(c2) and bull(c1):
            found.append(("bullish_harami", "bullish", [c2, c1]))
        elif bull(c2) and bear(c1):
            found.append(("bearish_harami", "bearish", [c2, c1]))
    if body <= 0.1 * rng:
        found.append(("doji", "neutral", [c1]))
    elif lw >= 2 * body and uw <= max(0.1 * rng, 0.5 * body):
        found.append(("hanging_man", "bearish", [c1]) if prior_up else ("hammer", "bullish", [c1]))
    elif uw >= 2 * body and lw <= max(0.1 * rng, 0.5 * body):
        found.append(("shooting_star", "bearish", [c1]) if prior_up else ("inverted_hammer", "bullish", [c1]))
    elif body >= 0.9 * rng:
        found.append(("bullish_marubozu", "bullish", [c1]) if bull(c1) else ("bearish_marubozu", "bearish", [c1]))
    if c1["high"] < c2["high"] and c1["low"] > c2["low"]:
        found.append(("inside_bar", "neutral", [c2, c1]))
    if not found:
        return []
    shape_ev = b.ev(f"ev:{tf}:candle:{c1['time']}", "candle", tf, "candle anatomy (body/range/wicks)",
                    [c1["time"]], {"body": body, "range": rng, "upper_wick": uw, "lower_wick": lw,
                                   "prev_body": pb, "prev_range": prng})
    bar_eids = [b.bar_ev(tf, c1)]
    b.claim("calculated_metric", "candles", "candle_shape", [shape_ev] + bar_eids, body=num(body), rng=num(rng),
            uw=num(uw), lw=num(lw))
    out = []
    for name, bias, used in found:
        eids = [shape_ev] + [b.bar_ev(tf, x) for x in used]
        out.append(b.claim("interpretation", "candles", "candle", eids, CONF_CANDLE,
                           name_en=CANDLE_NAMES[name][0], name_fa=CANDLE_NAMES[name][1], **_bias_kw(bias)))
    return out


# --------------------------------------------------------------------------- divergence


def detect_divergences(b, tf: str, bars: list[dict], swings: list[Swing]) -> list[dict]:
    n = len(bars)
    closes = [x["close"] for x in bars]
    oscs: dict[str, list[float | None]] = {"RSI(14)": S.rsi_wilder(closes, 14)}
    if n >= 35:
        h = S.macd_hist(bars)
        off = n - len(h)
        oscs["MACD-hist"] = [None] * off + list(h)
    out = []
    for side in ("high", "low"):
        piv = [s for s in swings if s.side == side and s.index >= n - 60]
        if len(piv) < 2:
            continue
        p1, p2 = piv[-2], piv[-1]
        if p2.index - p1.index < 5 or p2.index < n - 30:
            continue
        for osc, vals in oscs.items():
            o1, o2 = vals[p1.index], vals[p2.index]
            if o1 is None or o2 is None:
                continue
            eps = 1.0 if osc.startswith("RSI") else 1e-9
            if side == "high":
                if p2.price > p1.price and o2 < o1 - eps:
                    label, bias = ("regular", "bearish")
                elif p2.price < p1.price and o2 > o1 + eps:
                    label, bias = ("hidden", "bearish")
                else:
                    continue
            else:
                if p2.price < p1.price and o2 > o1 + eps:
                    label, bias = ("regular", "bullish")
                elif p2.price > p1.price and o2 < o1 - eps:
                    label, bias = ("hidden", "bullish")
                else:
                    continue
            key = osc.split("(")[0].split("-")[0].lower()
            dev = b.ev(f"ev:{tf}:div:{key}:{side}:{p2.time}", "divergence", tf,
                       f"{osc} sampled at confirmed price swings (k=3)", [p1.time, p2.time],
                       {"price_1": p1.price, "price_2": p2.price, "osc_1": o1, "osc_2": o2})
            eids = [b.swing_ev(tf, p1), b.swing_ev(tf, p2), dev]
            kind_en, kind_fa = ("high", "سقف") if side == "high" else ("low", "کف")
            b.claim("calculated_metric", "divergence", "div_metric", eids, osc=osc, kind_en=kind_en, kind_fa=kind_fa,
                    p1=num(p1.price), p2=num(p2.price), o1=num(o1), o2=num(o2))
            lab_fa = {"regular": "معمولی", "hidden": "مخفی"}[label]
            cid = b.claim("interpretation", "divergence", "divergence", eids, CONF_DIVERGENCE,
                          label_en=label.capitalize(), label_fa=lab_fa, osc=osc, **_bias_kw(bias))
            out.append({"claim_id": cid, "oscillator": osc, "type": label, "bias": bias,
                        "times": [p1.time, p2.time], "evidence_ids": eids})
    return out


# --------------------------------------------------------------------------- confluence


def confluence(b, readings: list, primary_tf: str) -> dict[str, Any]:
    pdur = S.timeframe_seconds(primary_tf) or 1
    total_w = acc = 0.0
    eids: list[str] = []
    per_tf: dict[str, float] = {}
    used_claims: list[str] = []
    for r in readings:
        sig: list[tuple[float, str]] = []
        if r.structure_claim:
            sig.append(({"uptrend": 1.0, "downtrend": -1.0}.get(r.structure, 0.0), r.structure_claim))
        if r.ema_claim and r.ema_dir:
            sig.append(({"bull": 1.0, "bear": -1.0}.get(r.ema_dir, 0.0), r.ema_claim))
        if r.rsi_claim and r.rsi is not None:
            sig.append((1.0 if r.rsi > 55 else -1.0 if r.rsi < 45 else 0.0, r.rsi_claim))
        if r.macd_claim and r.macd is not None:
            sig.append((1.0 if r.macd > 0 else -1.0 if r.macd < 0 else 0.0, r.macd_claim))
        if len(sig) < 2:
            continue
        dur = S.timeframe_seconds(r.tf) or pdur
        w = 1.0 + 0.5 * math.log2(max(1.0, dur / pdur))
        s = sum(v for v, _ in sig) / len(sig)
        per_tf[r.tf] = s
        acc += w * s
        total_w += w
        for _, cid in sig:
            used_claims.append(cid)
            eids += next(c.evidence_ids for c in b.facts + b.metrics + b.interps if c.id == cid)
    if not per_tf:
        return {"state": "INSUFFICIENT_DATA"}
    score = acc / total_w
    t = max(x for e in eids for x in b.evidence[e].times)
    detail = ", ".join(f"{k}: {v:+.2f}" for k, v in per_tf.items())
    cev = b.ev(f"ev:confluence:{t}", "confluence", primary_tf,
               "confluence = Σw·mean(structure, EMA20/50, RSI>55|<45, MACD sign) / Σw; w = 1 + ½·log2(tf/primary)",
               [t], {"score": score, **{f"tf_score_{k}": v for k, v in per_tf.items()}})
    eids = list(dict.fromkeys(eids + [cev]))
    b.claim("calculated_metric", "confluence", "confluence_metric", eids, score=f"{score:+.2f}", n=len(per_tf),
            detail=detail)
    label = ("strong_bull" if score >= 0.6 else "bull" if score >= 0.2 else "strong_bear" if score <= -0.6
             else "bear" if score <= -0.2 else "mixed")
    conf = 0.55 if label.startswith("strong") and len(per_tf) >= 2 else 0.45
    cid = b.claim("interpretation", "confluence", f"confluence_{label}", eids, conf)
    return {"state": label.upper(), "score": round(score, 6), "per_timeframe": per_tf, "claim_id": cid,
            "inputs": used_claims}


# --------------------------------------------------------------------------- regime class

_CLASS_FA = {"strong_trend_up": "روند صعودی قوی", "strong_trend_down": "روند نزولی قوی",
             "trend_up": "روند صعودی", "trend_down": "روند نزولی",
             "range_compressed": "رنج فشرده (احتمال شکست)", "range_volatile": "رنج پرنوسان (پرریسک)",
             "range": "رنج", "transition": "گذار/نامشخص"}


def regime_class(b, tf: str, bars: list[dict], r) -> dict[str, Any] | None:
    if len(bars) < 40:
        return None
    raw = S.upstream_indicators.adx(bars, 14)
    if not raw["adx"]:
        return None
    adx, pdi, mdi = raw["adx"][-1]["value"], raw["plus_di"][-1]["value"], raw["minus_di"][-1]["value"]
    closes = [x["close"] for x in bars]
    path = sum(abs(closes[i] - closes[i - 1]) for i in range(len(closes) - 20, len(closes)))
    er = abs(closes[-1] - closes[-21]) / path if path > 0 else 0.0
    t = bars[-1]["time"]
    eid = b.ev(f"ev:{tf}:adx14:{t}", "indicator", tf, "adx(14) (upstream engine); efficiency ratio(20)",
               [bars[-21]["time"], t], {"adx14": adx, "plus_di": pdi, "minus_di": mdi, "er20": er})
    b.claim("calculated_metric", "regime", "adx_metric", [eid], adx=num(adx), pdi=num(pdi), mdi=num(mdi), er=f"{er:.2f}")
    up = pdi > mdi
    vol = r.vol_state
    if adx >= 25 and er >= 0.3:
        cls = "strong_trend_up" if up else "strong_trend_down"
    elif adx >= 20:
        cls = "trend_up" if up else "trend_down"
    elif vol == "compressed":
        cls = "range_compressed"
    elif vol == "elevated":
        cls = "range_volatile"
    elif adx < 20 and er < 0.3:
        cls = "range"
    else:
        cls = "transition"
    eids = [eid] + ([e for c in b.interps if c.id == r.vol_claim for e in c.evidence_ids] if r.vol_claim else [])
    label_en = cls.replace("_", " ")
    cid = b.claim("interpretation", "regime", "regime_class", eids, 0.50 if cls != "transition" else 0.35,
                  label_en=label_en, label_fa=_CLASS_FA[cls])
    return {"class": cls, "adx14": adx, "er20": er, "class_claim_id": cid}


# --------------------------------------------------------------------------- risk context


def risk_context(b, tf: str, bars: list[dict], r, ill) -> dict[str, Any]:
    if not r.atr:
        return {"state": "INSUFFICIENT_DATA"}
    last = bars[-1]["close"]
    k = ill.atr_multiple
    rpu = k * r.atr
    sl, ss = last - rpu, last + rpu
    units = (ill.capital * ill.risk_pct / 100.0) / rpu
    notional = units * last
    t = bars[-1]["time"]
    eid = b.ev(f"ev:{tf}:risk:{t}", "risk", tf,
               "educational: stop = close ∓ k·ATR(14); units = capital·risk% / (k·ATR) — illustration parameters supplied or defaulted",
               [t], {"close": last, "atr14": r.atr, "atr_multiple": k, "stop_long": sl, "stop_short": ss,
                     "risk_per_unit": rpu, "capital_illustrative": ill.capital, "risk_pct": ill.risk_pct,
                     "units_illustrative": units, "notional_illustrative": notional})
    c1 = b.claim("calculated_metric", "risk", "risk_stop", [eid], k=num(k), sl=num(sl), ss=num(ss), rpu=num(rpu))
    b.metrics[-1] = b.metrics[-1].model_copy(update={"educational": True})
    c2 = b.claim("calculated_metric", "risk", "risk_size", [eid], rp=pct(ill.risk_pct), cap=num(ill.capital),
                 units=num(units), notional=num(notional))
    b.metrics[-1] = b.metrics[-1].model_copy(update={"educational": True})
    out = {"educational_only": True, "atr_stop_long": sl, "atr_stop_short": ss, "risk_per_unit": rpu,
           "units_illustrative": units, "claim_ids": [c1, c2]}
    sup = sorted([lv for lv in b.levels if lv.side == "support" and lv.id.startswith(f"lvl:{tf}:")],
                 key=lambda lv: last - lv.price)
    if sup:
        c3 = b.claim("calculated_metric", "risk", "risk_struct", sup[0].evidence_ids, v=num(sup[0].price))
        b.metrics[-1] = b.metrics[-1].model_copy(update={"educational": True})
        out["structural_invalidation_level_id"] = sup[0].id
        out["claim_ids"].append(c3)
    return out


# --------------------------------------------------------------------------- Iran market context


def _phase_at(b, tf: str, cutoff: int, scale: int, mc, lookup: SessionLookup | None) -> dict | None:
    if not mc or not mc.calendar_id:
        return None
    dur = S.timeframe_seconds(tf)
    if dur is None or dur >= 86400:
        b.unc("session_phase_skipped", "u_session", why="session phase applies to intraday timeframes only")
        return None
    if lookup is None:
        b.unc("session_phase_skipped", "u_session", why="no calendar engine attached")
        return None
    try:
        cal = lookup.calendar(mc.calendar_id)
        ms = cutoff * (1000 // scale)
        tz = ZoneInfo(cal.get("timeZone") or "UTC")
        day = datetime.fromtimestamp(ms / 1000, tz=timezone.utc).astimezone(tz).strftime("%Y-%m-%d")
        st = lookup.status(mc.calendar_id, day)
    except Exception as exc:  # engine down / unknown calendar → explicit abstention
        b.unc("session_phase_skipped", "u_session", why=f"calendar lookup failed ({type(exc).__name__})")
        return None
    windows = st.get("windows") or []
    phase, ws, we = "CLOSED", 0.0, 0.0
    if not st.get("trading"):
        phase = f"CLOSED ({st.get('reason', 'NON_TRADING')})"
    else:
        for w in windows:
            if w["startMs"] <= ms < w["endMs"]:
                phase, ws, we = w["phase"], float(w["startMs"]), float(w["endMs"])
                break
        else:
            if windows and ms < windows[0]["startMs"]:
                phase = "BEFORE_OPEN"
            elif windows:
                phase = "AFTER_CLOSE"
    ver = st.get("calendarVersion", "unknown")
    eid = b.ev(f"ev:{tf}:calendar:{cutoff}", "calendar", tf, f"chart-core calendar {ver} ({cal.get('status', 'n/a')})",
               [cutoff], {"cutoff_ms": float(ms), "window_start_ms": ws, "window_end_ms": we,
                          "trading_day": 1.0 if st.get("trading") else 0.0})
    b.claim("observed_fact", "iran_context", "session_phase", [eid], cal=mc.calendar_id, phase=phase, ver=ver)
    if str(cal.get("status", "")).upper() == "PROVISIONAL":
        b.facts[-1] = b.facts[-1].model_copy(update={"provisional": True})
    return {"phase": phase, "calendar_version": ver, "calendar_status": cal.get("status"), "date": day}


def iran_context(b, tf: str, bars: list[dict], mc, scale: int, cutoff: int,
                 lookup: SessionLookup | None) -> dict[str, Any]:
    out: dict[str, Any] = {}
    sess = _phase_at(b, tf, cutoff, scale, mc, lookup)
    if sess:
        out["session"] = sess
    last = bars[-1]
    if last.get("upperLimit") and last.get("lowerLimit"):
        up, lo, src, src_fa = last["upperLimit"], last["lowerLimit"], "bar limits", "سقف و کف همان کندل"
        derived = False
    elif mc and mc.price_limit_pct and len(bars) >= 2:
        ref = last.get("reference") or bars[-2]["close"]
        up, lo = ref * (1 + mc.price_limit_pct / 100), ref * (1 - mc.price_limit_pct / 100)
        src, src_fa, derived = f"±{mc.price_limit_pct:g}% of reference {num(ref)}, tick rounding ignored", \
            f"±{mc.price_limit_pct:g}٪ قیمت مرجع {num(ref)}، بدون گرد کردن تیک", True
    else:
        return out
    if up <= lo:
        return out
    c = last["close"]
    pos = (c - lo) / (up - lo)
    du = (up - c) / c * 100 if c > 0 else 0.0
    eid = b.ev(f"ev:{tf}:band:{last['time']}", "market_context", tf,
               "daily price band (دامنه نوسان) " + ("from bar limits" if not derived else "derived from price_limit_pct"),
               [last["time"]], {"upper_limit": up, "lower_limit": lo, "close": c, "band_position": pos,
                                "pct_below_upper": du})
    bar_e = b.bar_ev(tf, last)
    b.claim("calculated_metric", "iran_context", "band", [eid, bar_e], lo=num(lo), hi=num(up), src=src, src_fa=src_fa,
            c=num(c), pos=f"{pos:.2f}", du=pct(du))
    if derived:
        b.metrics[-1] = b.metrics[-1].model_copy(update={"provisional": True})
    key = "band_upper" if pos >= 0.9 else "band_lower" if pos <= 0.1 else "band_mid"
    out["band"] = {"upper": up, "lower": lo, "position": pos, "derived": derived,
                   "claim_id": b.claim("interpretation", "iran_context", key, [eid], CONF_CONTEXT)}
    eps = (mc.tick_size if mc and mc.tick_size else 0.0) or 0.001 * c
    locked = (last["high"] - last["low"]) <= eps

    def streak(side: str) -> int:
        k = 0
        for x in reversed(bars):
            lim = x.get("upperLimit" if side == "up" else "lowerLimit")
            if lim is None:
                break
            if (side == "up" and x["close"] >= lim - eps) or (side == "down" and x["close"] <= lim + eps):
                k += 1
            else:
                break
        return k

    q = None
    if c >= up - eps and (locked or last["close"] >= last["high"] - eps):
        q = ("queue_buy", "buy_queue_risk", max(1, streak("up")))
    elif c <= lo + eps and (locked or last["close"] <= last["low"] + eps):
        q = ("queue_sell", "sell_queue_risk", max(1, streak("down")))
    if q:
        key, code, nstreak = q
        cid = b.claim("interpretation", "iran_context", key, [eid, bar_e], CONF_QUEUE_LOCKED if locked else CONF_QUEUE,
                      n=nstreak, locked_en=" with a locked (single-price) bar" if locked else "",
                      locked_fa=" با کندل قفل‌شده (تک‌قیمتی)" if locked else "")
        b.interps[-1] = b.interps[-1].model_copy(update={"provisional": True})
        out["queue"] = {"code": code, "provisional": True, "locked": locked, "consecutive": nstreak, "claim_id": cid}
    return out


def engine_session_lookup() -> SessionLookup:
    """Default lookup backed by chart-core through the engine bridge (read-only ops)."""
    from services.chart_api.engine_bridge import get_engine

    class _L:
        def calendar(self, calendar_id: str) -> dict:
            return get_engine().call("calendars.get", {"id": calendar_id})

        def status(self, calendar_id: str, date: str) -> dict:
            return get_engine().call("calendars.status", {"id": calendar_id, "date": date})

    return _L()


__all__ = ["detect_patterns", "detect_candles", "detect_divergences", "confluence", "regime_class",
           "risk_context", "iran_context", "engine_session_lookup", "SessionLookup", "alternate"]

