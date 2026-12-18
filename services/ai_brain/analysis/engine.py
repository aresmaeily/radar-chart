"""Deterministic chart analyzers and the AI-1 analysis entry point.

``analyze(AnalysisInput) -> AnalysisOutput``. Pure: no clock, no network, no
randomness. Same input → same output digest.

Analyzers (each abstains with an explicit uncertainty item instead of
guessing): observed facts, trend structure (confirmed HH/HL swings + EMA
arrangement), momentum (Wilder RSI, MACD histogram), volatility regime (ATR%
percentile, realised volatility), volume (ratio to SMA20, OBV vs price),
support/resistance (swing clusters + volume-profile POC), multi-timeframe
comparison (closed higher-timeframe bars only), indicator conflicts, regime
summary, and level-anchored scenarios with invalidation.

No look-ahead: bars after ``data_cutoff`` are dropped before any computation;
higher-timeframe bars are used only if closed by the end of the cutoff bar;
swings need ``k`` confirming bars inside the window.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from services.ai_brain.analysis import series as S
from services.ai_brain.analysis import deep as D
from services.ai_brain.analysis.swings import Swing, classify, find_swings
from services.ai_brain.analysis.text import fa, num, pct, render, when
from services.ai_brain.contracts import (
    AnalysisInput,
    AnalysisOutput,
    BarsWindow,
    Claim,
    Conflict,
    Evidence,
    Level,
    Narrative,
    NarrativeLine,
    Scenario,
    Uncertainty,
    canonical_digest,
)
from services.ai_brain.versions import NARRATIVE_TEMPLATE_VERSION

SWING_K = 3
MIN_BARS = 30
CONF_READ = 0.55
CONF_STRUCT = 0.60
CONF_FAVOURED = 0.55
CONF_OPPOSED = 0.35
CONF_NEUTRAL = 0.45


class AnalysisRefused(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class _B:
    cutoff: int
    scale: int
    evidence: dict[str, Evidence] = field(default_factory=dict)
    facts: list[Claim] = field(default_factory=list)
    metrics: list[Claim] = field(default_factory=list)
    interps: list[Claim] = field(default_factory=list)
    levels: list[Level] = field(default_factory=list)
    scenarios: list[Scenario] = field(default_factory=list)
    conflicts: list[Conflict] = field(default_factory=list)
    uncertainty: list[Uncertainty] = field(default_factory=list)
    seq: dict[str, int] = field(default_factory=dict)

    def _id(self, prefix: str) -> str:
        n = self.seq.get(prefix, 0) + 1
        self.seq[prefix] = n
        return f"{prefix}:{n}"

    def ev(self, eid: str, kind: str, tf: str, method: str, times: list[int], values: dict[str, float]) -> str:
        if eid not in self.evidence:
            self.evidence[eid] = Evidence(
                id=eid, kind=kind, timeframe=tf, method=method, times=times,
                values={k: float(v) for k, v in values.items()}, cutoff=self.cutoff,
            )
        return eid

    def bar_ev(self, tf: str, bar: dict) -> str:
        return self.ev(
            f"ev:{tf}:bar:{bar['time']}", "bar", tf, "input-bar", [bar["time"]],
            {k: bar[k] for k in ("open", "high", "low", "close")} | {"volume": float(bar.get("volume") or 0.0)},
        )

    def swing_ev(self, tf: str, s: Swing) -> str:
        return self.ev(f"ev:{tf}:swing_{s.side}:{s.time}", "swing", tf, f"confirmed-pivot(k={SWING_K})",
                       [s.time], {"price": s.price})

    def claim(self, cat: str, analyzer: str, key: str, eids: list[str], conf: float | None = None, **kw) -> str:
        en, fa_t = render(key, **kw)
        bucket = {"observed_fact": self.facts, "calculated_metric": self.metrics, "interpretation": self.interps}[cat]
        short = {"observed_fact": "fact", "calculated_metric": "metric", "interpretation": "interp"}[cat]
        cid = self._id(f"{short}:{analyzer}")
        bucket.append(Claim(id=cid, category=cat, analyzer=analyzer, statement_en=en, statement_fa=fa_t,
                            evidence_ids=list(dict.fromkeys(eids)), cutoff=self.cutoff, confidence=conf))
        return cid

    def unc(self, code: str, key: str, eids: list[str] | None = None, **kw) -> None:
        en, fa_t = render(key, **kw)
        if any(u.code == code for u in self.uncertainty):
            return
        self.uncertainty.append(Uncertainty(code=code, statement_en=en, statement_fa=fa_t, evidence_ids=eids or []))

    def text_of(self, cid: str) -> tuple[str, str]:
        for c in self.facts + self.metrics + self.interps:
            if c.id == cid:
                return c.statement_en, c.statement_fa
        raise KeyError(cid)


@dataclass
class _Reading:
    """What one timeframe's analysis concluded (feeds MTF, conflicts, regime)."""

    tf: str
    structure: str = "insufficient"
    structure_claim: str | None = None
    structure_eids: list[str] = field(default_factory=list)
    ema_dir: str | None = None
    ema_claim: str | None = None
    rsi: float | None = None
    rsi_claim: str | None = None
    macd: float | None = None
    macd_claim: str | None = None
    vol_state: str | None = None
    vol_claim: str | None = None
    atr: float | None = None
    obv_div: tuple[str, str] | None = None  # (price-change metric claim id, kind)
    obv_claim: str | None = None
    last_ev: str | None = None
    swings: list[Swing] = field(default_factory=list)


def _bars(window: BarsWindow) -> list[dict]:
    return [b.model_dump() for b in window.bars]


def _structure(b: _B, tf: str, bars: list[dict], r: _Reading) -> list[Swing]:
    swings = find_swings(bars, SWING_K)
    label, used = classify(swings)
    r.structure = label
    if label == "insufficient":
        b.unc(f"{tf}:structure_insufficient", "u_structure", [r.last_ev] if r.last_ev else None, tf=tf)
        return swings
    he = [b.swing_ev(tf, s) for s in used["highs"]]
    le = [b.swing_ev(tf, s) for s in used["lows"]]
    b.claim("calculated_metric", "structure", "swing_highs", he, tf=tf,
            a=num(used["highs"][0].price), b=num(used["highs"][1].price), tag=used["high_tag"])
    b.claim("calculated_metric", "structure", "swing_lows", le, tf=tf,
            a=num(used["lows"][0].price), b=num(used["lows"][1].price), tag=used["low_tag"])
    key = {"uptrend": "structure_up", "downtrend": "structure_down", "range": "structure_range"}[label]
    r.structure_eids = he + le
    r.structure_claim = b.claim("interpretation", "structure", key, he + le, CONF_STRUCT,
                                tf=tf, h=used["high_tag"], l=used["low_tag"])
    return swings


def _ema(b: _B, tf: str, bars: list[dict], r: _Reading) -> None:
    closes = [x["close"] for x in bars]
    e20, e50 = S.ema(closes, 20), S.ema(closes, 50)
    if e50[-1] is None or e20[-1] is None:
        return
    t = bars[-1]["time"]
    eid = b.ev(f"ev:{tf}:ema20_50:{t}", "indicator", tf, "ema(20),ema(50) sma-seeded", [t],
               {"ema20": e20[-1], "ema50": e50[-1], "close": closes[-1]})
    b.claim("calculated_metric", "trend", "ema", [eid], tf=tf, a=num(e20[-1]), b=num(e50[-1]))
    r.ema_dir = "bull" if e20[-1] > e50[-1] else ("bear" if e20[-1] < e50[-1] else "flat")
    r.ema_claim = b.claim("interpretation", "trend", {"bull": "ema_up", "bear": "ema_down", "flat": "ema_flat"}[r.ema_dir],
                          [eid], CONF_READ, tf=tf)


def _momentum(b: _B, tf: str, bars: list[dict], r: _Reading) -> None:
    closes = [x["close"] for x in bars]
    rs = S.rsi_wilder(closes, 14)
    t = bars[-1]["time"]
    if rs[-1] is not None:
        eid = b.ev(f"ev:{tf}:rsi14:{t}", "indicator", tf, "rsi(14) wilder", [t], {"rsi14": rs[-1]})
        b.claim("calculated_metric", "momentum", "rsi", [eid], tf=tf, v=num(rs[-1]))
        v = rs[-1]
        key = "rsi_ob" if v > 70 else "rsi_os" if v < 30 else "rsi_bull" if v > 50 else "rsi_bear" if v < 50 else "rsi_mid"
        r.rsi = v
        r.rsi_claim = b.claim("interpretation", "momentum", key, [eid], CONF_READ)
    if len(bars) >= 35:
        h = S.macd_hist(bars)
        t0 = bars[-2]["time"]
        eid = b.ev(f"ev:{tf}:macd_hist:{t}", "indicator", tf, "macd(12,26,9) histogram (upstream engine)",
                   [t0, t], {"macd_hist": h[-1], "macd_hist_prev": h[-2]})
        b.claim("calculated_metric", "momentum", "macd", [eid], v=num(h[-1]), p=num(h[-2]))
        rising = h[-1] > h[-2]
        dir_en, dir_fa = ("rising", "رو به افزایش") if rising else ("falling", "رو به کاهش")
        r.macd = h[-1]
        if h[-1] != 0:
            r.macd_claim = b.claim("interpretation", "momentum", "macd_pos" if h[-1] > 0 else "macd_neg", [eid],
                                   CONF_READ, dir_en=dir_en, dir_fa=dir_fa)


def _volatility(b: _B, tf: str, bars: list[dict], r: _Reading) -> None:
    atr = S.atr_series(bars, 14)
    pairs = [(bars[i]["time"], a, a / bars[i]["close"] * 100) for i, a in enumerate(atr)
             if a is not None and bars[i]["close"] > 0]
    if len(pairs) >= 20:
        t, a, ap = pairs[-1]
        rank = S.percentile_rank([p[2] for p in pairs], ap)
        eid = b.ev(f"ev:{tf}:atr14:{t}", "indicator", tf, "atr(14) wilder (upstream engine); percentile vs window",
                   [pairs[0][0], t], {"atr14": a, "atr_pct": ap, "atr_pct_percentile": rank})
        b.claim("calculated_metric", "volatility", "atr", [eid], v=num(a), p=pct(ap), r=f"{rank:.2f}")
        r.atr = a
        r.vol_state = "compressed" if rank <= 0.30 else "elevated" if rank >= 0.70 else "normal"
        r.vol_claim = b.claim("interpretation", "volatility", f"vol_{r.vol_state}", [eid], CONF_READ)
    closes = [x["close"] for x in bars]
    if len(closes) >= 21 and all(c > 0 for c in closes[-21:]):
        rets = [math.log(closes[i] / closes[i - 1]) for i in range(len(closes) - 20, len(closes))]
        mu = sum(rets) / len(rets)
        sd = math.sqrt(sum((x - mu) ** 2 for x in rets) / (len(rets) - 1)) * 100
        eid = b.ev(f"ev:{tf}:rv20:{bars[-1]['time']}", "derived", tf, "stdev(log returns, 20) sample",
                   [bars[-21]["time"], bars[-1]["time"]], {"realised_vol_pct": sd})
        b.claim("calculated_metric", "volatility", "rv", [eid], p=pct(sd))


def _volume(b: _B, tf: str, bars: list[dict], r: _Reading) -> bool:
    vols = [float(x.get("volume") or 0.0) for x in bars]
    if len(vols) < 21 or any(v <= 0 for v in vols[-21:]):
        b.unc(f"{tf}:volume_unavailable", "u_volume", [r.last_ev] if r.last_ev else None)
        return False
    t = bars[-1]["time"]
    m = sum(vols[-20:]) / 20
    ratio = vols[-1] / m
    eid = b.ev(f"ev:{tf}:volume20:{t}", "derived", tf, "volume / sma(volume,20)", [bars[-20]["time"], t],
               {"volume": vols[-1], "volume_sma20": m, "ratio": ratio})
    b.claim("calculated_metric", "volume", "volume_ratio", [eid], r=f"{ratio:.2f}", v=num(vols[-1]), m=num(m))
    key = "volume_above" if ratio >= 1.5 else "volume_below" if ratio <= 0.5 else "volume_near"
    b.claim("interpretation", "volume", key, [eid], CONF_READ)
    ob = S.obv_series(bars)
    dc = bars[-1]["close"] - bars[-21]["close"]
    do = ob[-1] - ob[-21]
    oid = b.ev(f"ev:{tf}:obv20:{t}", "indicator", tf, "obv (upstream engine), 20-bar change",
               [bars[-21]["time"], t], {"close_now": bars[-1]["close"], "close_20_ago": bars[-21]["close"],
                                        "obv_now": ob[-1], "obv_20_ago": ob[-21]})
    r.obv_claim = b.claim("calculated_metric", "volume", "obv", [oid], pc=num(dc), ob=num(do))
    if dc > 0 and do < 0:
        r.obv_div = (r.obv_claim, "bearish")
    elif dc < 0 and do > 0:
        r.obv_div = (r.obv_claim, "bullish")
    return True


def _levels(b: _B, tf: str, bars: list[dict], swings: list[Swing], r: _Reading, has_volume: bool) -> None:
    last = bars[-1]["close"]
    tol = 0.5 * r.atr if r.atr else 0.005 * last
    pts = sorted(swings, key=lambda s: (s.price, s.time))
    clusters: list[list[Swing]] = []
    for s in pts:
        if clusters and s.price - clusters[-1][0].price <= tol:
            clusters[-1].append(s)
        else:
            clusters.append([s])
    cand: list[tuple[float, Level]] = []
    for cl in clusters:
        rep = sorted(cl, key=lambda s: (s.price, s.time))[(len(cl) - 1) // 2]  # an observed swing price
        side = "support" if rep.price < last else "resistance" if rep.price > last else None
        if side is None:
            continue
        eids = [b.swing_ev(tf, s) for s in sorted(cl, key=lambda s: s.time)]
        cand.append((abs(rep.price - last), Level(id="", side=side, price=rep.price, method="swing_cluster",
                                                  touches=len(cl), evidence_ids=eids)))
    if has_volume:
        lo, hi = min(x["low"] for x in bars), max(x["high"] for x in bars)
        if hi > lo:
            nb = 24
            w = (hi - lo) / nb
            vol = [0.0] * nb
            for x in bars:
                tp = (x["high"] + x["low"] + x["close"]) / 3
                vol[min(nb - 1, int((tp - lo) / w))] += float(x.get("volume") or 0.0)
            tot = sum(vol)
            if tot > 0:
                i = max(range(nb), key=lambda j: (vol[j], -j))
                plo, phi = lo + i * w, lo + (i + 1) * w
                mid = (plo + phi) / 2
                eid = b.ev(f"ev:{tf}:vp_poc:{bars[-1]['time']}", "volume_profile", tf,
                           "volume profile, 24 bins, typical price", [bars[0]["time"], bars[-1]["time"]],
                           {"poc_low": plo, "poc_high": phi, "poc_mid": mid, "poc_volume_share": vol[i] / tot})
                b.claim("calculated_metric", "levels", "vp", [eid], lo=num(plo), hi=num(phi), s=pct(vol[i] / tot * 100))
                side = "support" if mid < last else "resistance" if mid > last else None
                if side:
                    cand.append((abs(mid - last), Level(id="", side=side, price=mid, method="volume_profile",
                                                        touches=1, evidence_ids=[eid])))
    for side in ("support", "resistance"):
        chosen = sorted([c for c in cand if c[1].side == side], key=lambda c: (c[0], c[1].method))[:3]
        for _, lv in chosen:
            lid = b._id(f"lvl:{tf}:{side}")
            lv = lv.model_copy(update={"id": lid})
            b.levels.append(lv)
            b.claim("calculated_metric", "levels", "level", lv.evidence_ids, v=num(lv.price), n=lv.touches,
                    side_en="Support" if side == "support" else "Resistance",
                    side_fa="حمایت" if side == "support" else "مقاومت",
                    method_en="swing cluster" if lv.method == "swing_cluster" else "volume profile",
                    method_fa="خوشه‌ی نقاط چرخش" if lv.method == "swing_cluster" else "پروفایل حجم")


def _read_window(b: _B, tf: str, bars: list[dict], full: bool) -> _Reading:
    r = _Reading(tf=tf)
    r.last_ev = b.bar_ev(tf, bars[-1])
    if full:
        b.claim("observed_fact", "facts", "last_close", [r.last_ev], tf=tf, v=num(bars[-1]["close"]),
                at=when(bars[-1]["time"], b.scale))
        hi_bar = max(bars, key=lambda x: (x["high"], x["time"]))
        lo_bar = min(bars, key=lambda x: (x["low"], -x["time"]))
        b.claim("observed_fact", "facts", "window_range", [b.bar_ev(tf, lo_bar), b.bar_ev(tf, hi_bar)],
                n=len(bars), lo=num(lo_bar["low"]), hi=num(hi_bar["high"]))
        if bars[0]["close"] > 0:
            ch = (bars[-1]["close"] / bars[0]["close"] - 1) * 100
            b.claim("observed_fact", "facts", "window_change", [b.bar_ev(tf, bars[0]), r.last_ev], p=pct(ch))
    swings = _structure(b, tf, bars, r)
    r.swings = swings
    _ema(b, tf, bars, r)
    _momentum(b, tf, bars, r)
    if full:
        _volatility(b, tf, bars, r)
        has_vol = _volume(b, tf, bars, r)
        _levels(b, tf, bars, swings, r, has_vol)
    return r


def _direction(r: _Reading) -> str | None:
    return {"uptrend": "bull", "downtrend": "bear", "range": "flat"}.get(r.structure)


def _add_conflict(b: _B, code: str, a: str, c: str) -> None:
    (ae, af), (ce, cf) = b.text_of(a), b.text_of(c)
    eids = []
    for cid in (a, c):
        for cl in b.facts + b.metrics + b.interps:
            if cl.id == cid:
                eids += cl.evidence_ids
    b.conflicts.append(Conflict(id=b._id("conflict"), code=code, claim_ids=[a, c],
                                statement_en=f"Conflict: {ae.rstrip('.')} — but {ce}",
                                statement_fa=f"تعارض: {af.rstrip('.')} — اما {cf}",
                                evidence_ids=list(dict.fromkeys(eids))))


def _conflicts(b: _B, r: _Reading) -> None:
    def add(code: str, a: str, c: str) -> None:
        _add_conflict(b, code, a, c)

    d = _direction(r)
    if r.structure_claim and d in ("bull", "bear"):
        if r.rsi_claim and r.rsi is not None and ((d == "bull" and r.rsi < 50) or (d == "bear" and r.rsi > 50)):
            add("momentum_vs_structure", r.structure_claim, r.rsi_claim)
        if r.macd_claim and r.macd is not None and ((d == "bull" and r.macd < 0) or (d == "bear" and r.macd > 0)):
            add("macd_vs_structure", r.structure_claim, r.macd_claim)
        if r.ema_claim and r.ema_dir in ("bull", "bear") and r.ema_dir != d:
            add("ema_vs_structure", r.structure_claim, r.ema_claim)
    if r.obv_div and r.structure_claim and (d, r.obv_div[1]) in (("bull", "bearish"), ("bear", "bullish")):
        add(f"volume_divergence_{r.obv_div[1]}", r.structure_claim, r.obv_div[0])
    if r.rsi_claim and r.macd_claim and r.rsi is not None and r.macd is not None:
        if (r.rsi > 50 and r.macd < 0) or (r.rsi < 50 and r.macd > 0):
            add("rsi_vs_macd", r.rsi_claim, r.macd_claim)


def _mtf(b: _B, readings: list[_Reading]) -> dict[str, Any]:
    usable = [r for r in readings if _direction(r) is not None and r.structure_claim]
    if len(usable) < 2:
        b.unc("mtf_insufficient", "u_mtf")
        return {"state": "INSUFFICIENT_DATA", "timeframes": {r.tf: r.structure for r in readings}}
    dirs = {r.tf: _direction(r) for r in usable}
    vals = set(dirs.values())
    state = "AGREE" if len(vals) == 1 else "DISAGREE" if {"bull", "bear"} <= vals else "PARTIAL"
    detail = ", ".join(f"{tf}: {d}" for tf, d in dirs.items())
    eids = [e for r in usable for e in r.structure_eids]
    cid = b.claim("interpretation", "mtf", f"mtf_{state.lower()}", eids, CONF_READ if state == "AGREE" else CONF_NEUTRAL,
                  detail=detail)
    if state == "DISAGREE":
        bull = next(r for r in usable if dirs[r.tf] == "bull")
        bear = next(r for r in usable if dirs[r.tf] == "bear")
        (ae, af), (ce, cf) = b.text_of(bull.structure_claim), b.text_of(bear.structure_claim)
        b.conflicts.append(Conflict(id=b._id("conflict"), code="mtf_disagreement",
                                    claim_ids=[bull.structure_claim, bear.structure_claim],
                                    statement_en=f"Conflict: {ae.rstrip('.')} — but {ce}",
                                    statement_fa=f"تعارض: {af.rstrip('.')} — اما {cf}",
                                    evidence_ids=bull.structure_eids + bear.structure_eids))
    return {"state": state, "timeframes": dirs, "claim_id": cid}


_REGIME_FA = {"trending_up": "روند صعودی", "trending_down": "روند نزولی", "range": "رنج/خنثی",
              "undetermined": "نامشخص", "compressed": "نوسان فشرده", "normal": "نوسان عادی",
              "elevated": "نوسان بالا", "unknown": "نوسان نامعلوم"}


def _regime(b: _B, r: _Reading) -> dict[str, Any]:
    direction = {"uptrend": "trending_up", "downtrend": "trending_down", "range": "range"}.get(r.structure, "undetermined")
    vol = r.vol_state or "unknown"
    eids = list(r.structure_eids)
    for cid in (r.vol_claim, r.ema_claim):
        if cid:
            eids += next(c.evidence_ids for c in b.interps if c.id == cid)
    if not eids:
        eids = [r.last_ev]
    n_conf = len(b.conflicts)
    if direction == "undetermined":
        conf = CONF_OPPOSED
    elif n_conf == 0 and (r.ema_dir is None or r.ema_dir == _direction(r) or direction == "range"):
        conf = CONF_STRUCT
    else:
        conf = CONF_NEUTRAL
    label_en = f"{direction.replace('_', ' ')}, {vol} volatility" + (f", {n_conf} conflict(s)" if n_conf else "")
    label_fa = f"{_REGIME_FA[direction]}، {_REGIME_FA[vol]}" + (fa(f"، {n_conf} تعارض") if n_conf else "")
    cid = b.claim("interpretation", "regime", "regime", eids, conf, label_en=label_en, label_fa=label_fa)
    return {"direction": direction, "volatility": vol, "conflicts": n_conf, "label_en": label_en,
            "label_fa": label_fa, "claim_id": cid, "confidence": conf}


def _scenarios(b: _B, tf: str, last: float, r: _Reading) -> None:
    sup = sorted([l for l in b.levels if l.side == "support" and l.id.startswith(f"lvl:{tf}:")], key=lambda l: last - l.price)
    res = sorted([l for l in b.levels if l.side == "resistance" and l.id.startswith(f"lvl:{tf}:")], key=lambda l: l.price - last)
    if not sup and not res:
        b.unc("no_levels", "u_levels")
        return
    d = _direction(r)
    if sup:
        s = sup[0]
        conf = CONF_FAVOURED if d == "bull" else CONF_OPPOSED if d == "bear" else CONF_NEUTRAL
        ce, cf = render("scn_bull_cond", v=num(s.price))
        ie, if_ = render("scn_bull_inv", v=num(s.price))
        b.scenarios.append(Scenario(id=b._id("scenario"), direction="bullish", condition_en=ce, condition_fa=cf,
                                    invalidation_en=ie, invalidation_fa=if_, invalidation_level_id=s.id,
                                    evidence_ids=list(dict.fromkeys(s.evidence_ids + r.structure_eids + [r.last_ev])),
                                    confidence=conf))
    if res:
        x = res[0]
        conf = CONF_FAVOURED if d == "bear" else CONF_OPPOSED if d == "bull" else CONF_NEUTRAL
        ce, cf = render("scn_bear_cond", v=num(x.price))
        ie, if_ = render("scn_bear_inv", v=num(x.price))
        b.scenarios.append(Scenario(id=b._id("scenario"), direction="bearish", condition_en=ce, condition_fa=cf,
                                    invalidation_en=ie, invalidation_fa=if_, invalidation_level_id=x.id,
                                    evidence_ids=list(dict.fromkeys(x.evidence_ids + r.structure_eids + [r.last_ev])),
                                    confidence=conf))


def _htf_closed(window: BarsWindow, cutoff: int, primary_tf: str, scale: int) -> tuple[list[dict] | None, int]:
    dur = S.timeframe_seconds(window.timeframe)
    pdur = S.timeframe_seconds(primary_tf)
    if dur is None or pdur is None:
        return None, 0
    end = cutoff + pdur * scale  # the cutoff bar closes here
    bars = _bars(window)
    closed = [x for x in bars if x["time"] + dur * scale <= end]
    dropped = len([x for x in bars if x["time"] <= cutoff]) - len(closed)
    return closed, dropped


def analyze(inp: AnalysisInput, session_lookup: "D.SessionLookup | None" = None) -> AnalysisOutput:
    all_bars = _bars(inp.primary)
    cutoff = inp.data_cutoff if inp.data_cutoff is not None else all_bars[-1]["time"]
    bars = [x for x in all_bars if x["time"] <= cutoff]
    if not bars:
        raise AnalysisRefused("NO_BARS_BEFORE_CUTOFF", "no primary bar at or before the data cutoff")
    dropped = len(all_bars) - len(bars)
    scale = S.time_scale(bars[-1]["time"])
    b = _B(cutoff=cutoff, scale=scale)
    tf = inp.timeframe
    trust = inp.primary.effective_trust

    full = len(bars) >= MIN_BARS
    primary = _read_window(b, tf, bars, full=True)
    if not full:
        b.unc("short_window", "u_short", [primary.last_ev], n=len(bars))

    readings = [primary]
    for w in inp.higher_timeframes:
        closed, open_dropped = _htf_closed(w, cutoff, tf, scale)
        if closed is None:
            b.unc(f"{w.timeframe}:tf_unknown", "u_tf_unknown", tf=w.timeframe)
            continue
        if open_dropped > 0:
            b.unc(f"{w.timeframe}:htf_open_dropped", "u_htf_open", n=open_dropped, tf=w.timeframe)
        if not closed:
            b.unc(f"{w.timeframe}:structure_insufficient", "u_structure", tf=w.timeframe)
            continue
        readings.append(_read_window(b, w.timeframe, closed, full=False))

    patterns = D.detect_patterns(b, tf, bars, primary.swings, primary.atr) if full else []
    D.detect_candles(b, tf, bars, primary.atr)
    divergences = D.detect_divergences(b, tf, bars, primary.swings) if full else []

    _conflicts(b, primary)
    d = _direction(primary)
    for dv in divergences:
        if dv["type"] == "regular" and primary.structure_claim and (d, dv["bias"]) in (("bull", "bearish"), ("bear", "bullish")):
            _add_conflict(b, f"divergence_vs_structure_{dv['bias']}", primary.structure_claim, dv["claim_id"])
    for p in patterns:
        if primary.structure_claim and (d, p.bias) in (("bull", "bearish"), ("bear", "bullish")):
            _add_conflict(b, f"pattern_vs_structure_{p.kind}", primary.structure_claim, p.claim_id)
    mtf = _mtf(b, readings)
    regime = _regime(b, primary)
    regime["mtf"] = mtf
    rc = D.regime_class(b, tf, bars, primary)
    if rc:
        regime.update(rc)
    regime["divergences"] = divergences
    conf = D.confluence(b, readings, tf)
    _scenarios(b, tf, bars[-1]["close"], primary)
    risk = D.risk_context(b, tf, bars, primary, inp.risk_illustration)
    market: dict[str, Any] = {}
    if inp.market_context is not None or bars[-1].get("upperLimit") is not None:
        market = D.iran_context(b, tf, bars, inp.market_context, scale, cutoff, session_lookup)

    for ind in inp.indicators:
        pts = [p for p in ind.values if p.time <= cutoff and p.value is not None and math.isfinite(p.value)]
        label = ind.name + (("(" + ",".join(f"{k}={v}" for k, v in sorted(ind.params.items())) + ")") if ind.params else "")
        if not pts:
            b.unc(f"indicator:{ind.name}:empty", "u_indicator_empty", name=label)
            continue
        p = pts[-1]
        eid = b.ev(f"ev:{tf}:input:{ind.name}:{p.time}", "input_indicator", tf, f"caller-supplied {label}", [p.time],
                   {"value": p.value})
        b.claim("observed_fact", "inputs", "input_indicator", [eid], name=label, v=num(p.value), at=when(p.time, scale))

    if trust == "SYNTHETIC_OR_PAPER":
        b.unc("synthetic_data", "u_synthetic", [primary.last_ev])
    elif trust == "USER_IMPORTED":
        b.unc("user_imported_data", "u_user_import", [primary.last_ev])
    if dropped:
        b.unc("bars_after_cutoff_ignored", "u_cutoff_drop", n=dropped)
    if inp.question.strip():
        b.unc("free_form_question_not_answered", "u_question")
    b.unc("no_fundamentals", "u_fundamentals")

    trust_note = {
        "SYNTHETIC_OR_PAPER": "verified=False → SYNTHETIC_OR_PAPER; never a live or verified market reading",
        "USER_IMPORTED": "user-imported series; trust stays USER_IMPORTED",
        "HISTORICAL": "verified historical provider series (still not live)",
    }[trust]
    if inp.primary.trust == "HISTORICAL" and trust != "HISTORICAL":
        trust_note += " (HISTORICAL requested without verified=True: downgraded)"

    narrative = _narrative(b, inp.symbol, tf, cutoff, trust, regime)
    out = AnalysisOutput(
        symbol=inp.symbol, timeframe=tf, data_cutoff=cutoff,
        cutoff_source="request" if inp.data_cutoff is not None else "last_bar",
        trust=trust, trust_note=trust_note, bars_used=len(bars), bars_dropped_after_cutoff=dropped,
        evidence=sorted(b.evidence.values(), key=lambda e: e.id),
        observed_facts=b.facts, calculated_metrics=b.metrics, interpretations=b.interps,
        scenarios=b.scenarios, levels=b.levels, conflicts=b.conflicts, uncertainty=b.uncertainty,
        regime=regime, patterns=patterns, confluence=conf, market_context=market, risk=risk,
        narrative=narrative,
    )
    return out.model_copy(update={"output_digest": canonical_digest(out.model_dump(mode="json"))})


def _narrative(b: _B, sym: str, tf: str, cutoff: int, trust: str, regime: dict) -> Narrative:
    he, hf = render("header", sym=sym, tf=tf, at=when(cutoff, b.scale), trust=trust)
    en = [NarrativeLine(ref="header", text=he)]
    fa_l = [NarrativeLine(ref="header", text=hf)]
    order = [regime["claim_id"]] + [c.id for c in b.interps if c.id != regime["claim_id"]]
    by_id = {c.id: c for c in b.interps}
    for cid in order:
        c = by_id[cid]
        en.append(NarrativeLine(ref=cid, text=c.statement_en))
        fa_l.append(NarrativeLine(ref=cid, text=c.statement_fa))
    for c in b.metrics:
        if c.analyzer in ("levels", "confluence", "risk", "iran_context"):
            en.append(NarrativeLine(ref=c.id, text=c.statement_en))
            fa_l.append(NarrativeLine(ref=c.id, text=c.statement_fa))
    for s in b.scenarios:
        en.append(NarrativeLine(ref=s.id, text=f"{s.condition_en} {s.invalidation_en}"))
        fa_l.append(NarrativeLine(ref=s.id, text=f"{s.condition_fa} {s.invalidation_fa}"))
    for k in b.conflicts:
        en.append(NarrativeLine(ref=k.id, text=k.statement_en))
        fa_l.append(NarrativeLine(ref=k.id, text=k.statement_fa))
    for u in b.uncertainty:
        en.append(NarrativeLine(ref=u.code, text=u.statement_en))
        fa_l.append(NarrativeLine(ref=u.code, text=u.statement_fa))
    return Narrative(template_version=NARRATIVE_TEMPLATE_VERSION, fa=fa_l, en=en)
