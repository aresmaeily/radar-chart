"""Independent Python reference implementations for the chart-core indicator specs.

Written from the formulas declared in packages/chart-core/src/indicators/specs.js,
NOT translated from the JavaScript kernels: naive window loops (O(n*period)),
slicing, ``math``/``statistics`` helpers, Python's own ``zoneinfo`` for session
buckets and the astronomical Nowruz derivation (tests/reference/test_jalali_reference.py)
for Jalali months. Nothing here imports or shells out to chart-core.

Every function takes ``bars`` (list of dicts with time/open/high/low/close/volume)
and keyword params, and returns ``{output_name: list}`` with ``None`` during warm-up.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo

N = None


def C(bars):
    return [b["close"] for b in bars]


def _first(seq):
    for i, v in enumerate(seq):
        if v is not None:
            return i
    return None


def mean(xs):
    return sum(xs) / len(xs)


def r_sma(xs, n):
    return [None if i < n - 1 else mean(xs[i - n + 1 : i + 1]) for i in range(len(xs))]


def r_ema(xs, n):
    """EMA seeded with the SMA of the first n values of the non-null tail."""
    out = [None] * len(xs)
    f = _first(xs)
    if f is None or len(xs) - f < n:
        return out
    a = 2.0 / (n + 1)
    prev = mean(xs[f : f + n])
    out[f + n - 1] = prev
    for i in range(f + n, len(xs)):
        prev = a * xs[i] + (1 - a) * prev
        out[i] = prev
    return out


def r_wilder(xs, n):
    out = [None] * len(xs)
    f = _first(xs)
    if f is None or len(xs) - f < n:
        return out
    prev = mean(xs[f : f + n])
    out[f + n - 1] = prev
    for i in range(f + n, len(xs)):
        prev = prev + (xs[i] - prev) / n
        out[i] = prev
    return out


def r_tail_sma(xs, n):
    out = [None] * len(xs)
    f = _first(xs)
    if f is None:
        return out
    for i in range(f + n - 1, len(xs)):
        out[i] = mean(xs[i - n + 1 : i + 1])
    return out


def r_wma(xs, n):
    out = [None] * len(xs)
    f = _first(xs)
    if f is None:
        return out
    w = list(range(1, n + 1))  # oldest .. newest
    for i in range(f + n - 1, len(xs)):
        win = xs[i - n + 1 : i + 1]
        out[i] = sum(a * b for a, b in zip(w, win)) / sum(w)
    return out


def pstd(xs):
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / len(xs))


def tr(bars):
    out = []
    for i, b in enumerate(bars):
        if i == 0:
            out.append(b["high"] - b["low"])
        else:
            pc = bars[i - 1]["close"]
            out.append(max(b["high"] - b["low"], abs(b["high"] - pc), abs(b["low"] - pc)))
    return out


def comb(a, b, f):
    return [None if x is None or y is None else f(x, y) for x, y in zip(a, b)]


def hh(bars, i, n, key="high"):
    return max(b[key] for b in bars[i - n + 1 : i + 1])


def ll(bars, i, n, key="low"):
    return min(b[key] for b in bars[i - n + 1 : i + 1])


# ----------------------------------------------------------------------------- legacy ten

def ref_sma(bars, period=20):
    return {"SMA": r_sma(C(bars), period)}


def ref_ema(bars, period=20):
    return {"EMA": r_ema(C(bars), period)}


def _rsi(closes, n):
    ch = [None] + [closes[i] - closes[i - 1] for i in range(1, len(closes))]
    g = r_wilder([None if c is None else max(c, 0.0) for c in ch], n)
    l = r_wilder([None if c is None else max(-c, 0.0) for c in ch], n)
    out = []
    for a, b in zip(g, l):
        if a is None:
            out.append(None)
        elif b == 0:
            out.append(50.0 if a == 0 else 100.0)
        else:
            out.append(100 - 100 / (1 + a / b))
    return out


def ref_rsi(bars, period=14):
    return {"RSI": _rsi(C(bars), period)}


def ref_atr(bars, period=14):
    return {"ATR": r_wilder(tr(bars), period)}


def ref_adx(bars, period=14):
    n = len(bars)
    pdm, mdm = [None], [None]
    for i in range(1, n):
        up = bars[i]["high"] - bars[i - 1]["high"]
        dn = bars[i - 1]["low"] - bars[i]["low"]
        pdm.append(up if up > dn and up > 0 else 0.0)
        mdm.append(dn if dn > up and dn > 0 else 0.0)
    t = [None] + tr(bars)[1:]
    sp, sm, st = r_wilder(pdm, period), r_wilder(mdm, period), r_wilder(t, period)
    pdi = [None if a is None or c in (None, 0) else 100 * a / c for a, c in zip(sp, st)]
    mdi = [None if a is None or c in (None, 0) else 100 * a / c for a, c in zip(sm, st)]
    dx = comb(pdi, mdi, lambda a, b: 0.0 if a + b == 0 else 100 * abs(a - b) / (a + b))
    return {"ADX": r_wilder(dx, period), "plusDI": pdi, "minusDI": mdi}


def ref_cci(bars, period=20):
    tp = [(b["high"] + b["low"] + b["close"]) / 3 for b in bars]
    out = []
    for i in range(len(bars)):
        if i < period - 1:
            out.append(None)
            continue
        w = tp[i - period + 1 : i + 1]
        m = mean(w)
        md = mean([abs(x - m) for x in w])
        out.append(0.0 if md == 0 else (tp[i] - m) / (0.015 * md))
    return {"CCI": out}


def ref_williams_r(bars, period=14):
    out = []
    for i in range(len(bars)):
        if i < period - 1:
            out.append(None)
            continue
        h, l = hh(bars, i, period), ll(bars, i, period)
        out.append(-50.0 if h == l else -100 * (h - bars[i]["close"]) / (h - l))
    return {"WILLIAMS_R": out}


def ref_macd(bars, fast=12, slow=26, signal=9):
    line = comb(r_ema(C(bars), fast), r_ema(C(bars), slow), lambda a, b: a - b)
    sig = r_ema(line, signal)
    return {"macd": line, "signal": sig, "histogram": comb(line, sig, lambda a, b: a - b)}


def ref_bollinger(bars, period=20, mult=2):
    c = C(bars)
    mid, up, lo = [], [], []
    for i in range(len(c)):
        if i < period - 1:
            mid.append(None); up.append(None); lo.append(None)
            continue
        w = c[i - period + 1 : i + 1]
        m, s = mean(w), pstd(w)
        mid.append(m); up.append(m + mult * s); lo.append(m - mult * s)
    return {"middle": mid, "upper": up, "lower": lo}


def _raw_stoch(bars, n):
    out = []
    for i in range(len(bars)):
        if i < n - 1:
            out.append(None)
            continue
        h, l = hh(bars, i, n), ll(bars, i, n)
        out.append(50.0 if h == l else 100 * (bars[i]["close"] - l) / (h - l))
    return out


def ref_stochastic(bars, period=14, smooth=3):
    k = r_tail_sma(_raw_stoch(bars, period), smooth)
    return {"k": k, "d": r_tail_sma(k, smooth)}


# ----------------------------------------------------------------------------- upstream-parity set

def ref_obv(bars):
    out, run = [], 0.0
    for i, b in enumerate(bars):
        if i == 0:
            run = b["volume"]
        else:
            d = b["close"] - bars[i - 1]["close"]
            run += b["volume"] if d > 0 else (-b["volume"] if d < 0 else 0)
        out.append(run)
    return {"OBV": out}


TZ = {"IR_TSE": "Asia/Tehran", "IR_IFB": "Asia/Tehran", "FOREX_24X5": "America/New_York", "US_INDEX_NYSE": "America/New_York"}


def trading_day(cal, ms):
    dt = datetime.fromtimestamp(ms / 1000, tz=timezone.utc).astimezone(ZoneInfo(TZ[cal]))
    d = dt.date()
    if cal == "FOREX_24X5" and (dt.hour, dt.minute) >= (17, 0):
        d = d + timedelta(days=1)
    return d


@lru_cache(maxsize=None)
def _nowruz(jy):
    from tests.reference.test_jalali_reference import nowruz_by_definition

    return nowruz_by_definition(jy)[0]


def jalali_month_of(d: date):
    jy = d.year - 621
    while _nowruz(jy) > d:
        jy -= 1
    while _nowruz(jy + 1) <= d:
        jy += 1
    off = (d - _nowruz(jy)).days
    jm = off // 31 + 1 if off < 186 else 7 + (off - 186) // 30
    return (jy, jm)


def period_key(cal, ms, anchor):
    d = trading_day(cal, ms)
    if anchor == "session":
        return ("D", d)
    ir = cal.startswith("IR_")
    if anchor == "week":
        # Saturday-start for Iran, Monday-start otherwise
        back = (d.weekday() - 5) % 7 if ir else d.weekday()
        return ("W", d - timedelta(days=back))
    if anchor == "month":
        return ("J",) + jalali_month_of(d) if ir else ("G", d.year, d.month)
    raise ValueError(anchor)


def ref_vwap(bars, anchor="session", calendarId="IR_TSE"):
    out, key, pv, vv = [], object(), 0.0, 0.0
    for b in bars:
        k = "all" if anchor == "none" else period_key(calendarId, b["time"], anchor)
        if k != key:
            key, pv, vv = k, 0.0, 0.0
        pv += (b["high"] + b["low"] + b["close"]) / 3 * b["volume"]
        vv += b["volume"]
        out.append(pv / vv if vv > 0 else None)
    return {"VWAP": out}


def mfm(b):
    s = b["high"] - b["low"]
    return 0.0 if s == 0 else ((b["close"] - b["low"]) - (b["high"] - b["close"])) / s


def ref_ad(bars):
    out, run = [], 0.0
    for b in bars:
        run += mfm(b) * b["volume"]
        out.append(run)
    return {"AD": out}


def ref_adl(advances, declines):
    out, run = [], 0
    for a, d in zip(advances, declines):
        run = run + a - d
        out.append(run)
    return {"ADL": out}


def ref_new_high_rate(bars, lookback=20):
    c = C(bars)
    high = [j >= 19 and c[j] >= max(c[j - 19 : j + 1]) for j in range(len(c))]
    start = 19 + lookback - 1
    return {"NEW_HIGH_RATE": [None if i < start else sum(high[i - lookback + 1 : i + 1]) / lookback for i in range(len(c))]}


# ----------------------------------------------------------------------------- trend

def ref_wma(bars, period=20):
    return {"WMA": r_wma(C(bars), period)}


def ref_hma(bars, period=9):
    c = C(bars)
    half, root = max(1, period // 2), max(1, int(math.isqrt(period)))
    d = comb(r_wma(c, half), r_wma(c, period), lambda a, b: 2 * a - b)
    return {"HMA": r_wma(d, root)}


def ref_dema(bars, period=20):
    e1 = r_ema(C(bars), period)
    e2 = r_ema(e1, period)
    return {"DEMA": comb(e1, e2, lambda a, b: 2 * a - b)}


def ref_tema(bars, period=20):
    e1 = r_ema(C(bars), period)
    e2 = r_ema(e1, period)
    e3 = r_ema(e2, period)
    return {"TEMA": [None if None in (a, b, c) else 3 * a - 3 * b + c for a, b, c in zip(e1, e2, e3)]}


def ref_vwma(bars, period=20):
    out = []
    for i in range(len(bars)):
        if i < period - 1:
            out.append(None)
            continue
        w = bars[i - period + 1 : i + 1]
        v = sum(b["volume"] for b in w)
        out.append(None if v == 0 else sum(b["close"] * b["volume"] for b in w) / v)
    return {"VWMA": out}


def ref_kama(bars, period=10, fast=2, slow=30):
    c = C(bars)
    out = [None] * len(c)
    if len(c) < period + 1:
        return {"KAMA": out}
    f2, s2 = 2 / (fast + 1), 2 / (slow + 1)
    out[period - 1] = c[period - 1]
    for i in range(period, len(c)):
        noise = sum(abs(c[j] - c[j - 1]) for j in range(i - period + 1, i + 1))
        er = 0.0 if noise == 0 else abs(c[i] - c[i - period]) / noise
        sc = (er * (f2 - s2) + s2) ** 2
        out[i] = out[i - 1] + sc * (c[i] - out[i - 1])
    return {"KAMA": out}


def ref_alma(bars, period=9, offset=0.85, sigma=6):
    c = C(bars)
    m, s = offset * (period - 1), period / sigma
    w = [math.exp(-((j - m) ** 2) / (2 * s * s)) for j in range(period)]
    return {"ALMA": [None if i < period - 1 else sum(wj * cj for wj, cj in zip(w, c[i - period + 1 : i + 1])) / sum(w) for i in range(len(c))]}


def ref_ichimoku(bars, conversion=9, base=26, spanB=52, displacement=26):
    def mid(n):
        return [None if i < n - 1 else (hh(bars, i, n) + ll(bars, i, n)) / 2 for i in range(len(bars))]

    t, k = mid(conversion), mid(base)
    return {"tenkan": t, "kijun": k, "senkouA": comb(t, k, lambda a, b: (a + b) / 2), "senkouB": mid(spanB), "chikou": C(bars)}


def ref_supertrend(bars, period=10, multiplier=3):
    a = r_wilder(tr(bars), period)
    st, dr = [None] * len(bars), [None] * len(bars)
    fu = fl = None
    d = 0
    for i, b in enumerate(bars):
        if a[i] is None:
            continue
        m = (b["high"] + b["low"]) / 2
        bu, bl = m + multiplier * a[i], m - multiplier * a[i]
        if fu is None:
            fu, fl, d = bu, bl, (1 if b["close"] >= m else -1)
        else:
            pc = bars[i - 1]["close"]
            fu = bu if (bu < fu or pc > fu) else fu
            fl = bl if (bl > fl or pc < fl) else fl
            if d == -1 and b["close"] > fu:
                d = 1
            elif d == 1 and b["close"] < fl:
                d = -1
        st[i] = fl if d == 1 else fu
        dr[i] = d
    return {"supertrend": st, "direction": dr}


def ref_psar(bars, step=0.02, max=0.2):  # noqa: A002 - spec param name
    n = len(bars)
    out, dr = [None] * n, [None] * n
    if n < 2:
        return {"psar": out, "direction": dr}
    H = [b["high"] for b in bars]
    L = [b["low"] for b in bars]
    up = bars[1]["close"] >= bars[0]["close"]
    ep = max_(H[0], H[1]) if up else min(L[0], L[1])
    sar = min(L[0], L[1]) if up else max_(H[0], H[1])
    af = step
    out[1], dr[1] = sar, (1 if up else -1)
    for i in range(2, n):
        cand = sar + af * (ep - sar)
        if up:
            cand = min(cand, L[i - 1], L[i - 2])
            if L[i] < cand:
                up, cand, ep, af = False, ep, L[i], step
            elif H[i] > ep:
                ep, af = H[i], min(af + step, max)
        else:
            cand = max_(cand, H[i - 1], H[i - 2])
            if H[i] > cand:
                up, cand, ep, af = True, ep, H[i], step
            elif L[i] < ep:
                ep, af = L[i], min(af + step, max)
        sar = cand
        out[i], dr[i] = sar, (1 if up else -1)
    return {"psar": out, "direction": dr}


max_ = max


def ref_aroon(bars, period=25):
    up, dn, osc = [], [], []
    for i in range(len(bars)):
        if i < period:
            up.append(None); dn.append(None); osc.append(None)
            continue
        idx = list(range(i - period, i + 1))
        top = max(bars[j]["high"] for j in idx)
        bot = min(bars[j]["low"] for j in idx)
        hi_j = max(j for j in idx if bars[j]["high"] == top)
        lo_j = max(j for j in idx if bars[j]["low"] == bot)
        u = 100 * (period - (i - hi_j)) / period
        d = 100 * (period - (i - lo_j)) / period
        up.append(u); dn.append(d); osc.append(u - d)
    return {"up": up, "down": dn, "oscillator": osc}


def ref_linreg(bars, period=20):
    c = C(bars)
    val, slope, r2 = [None] * len(c), [None] * len(c), [None] * len(c)
    xs = list(range(period))
    for i in range(period - 1, len(c)):
        ys = c[i - period + 1 : i + 1]
        if period == 1:
            val[i], slope[i] = ys[0], 0.0
            continue
        # normal equations, solved directly
        sx, sy = sum(xs), sum(ys)
        sxx = sum(x * x for x in xs)
        sxy = sum(x * y for x, y in zip(xs, ys))
        b = (period * sxy - sx * sy) / (period * sxx - sx * sx)
        a = (sy - b * sx) / period
        val[i], slope[i] = a + b * (period - 1), b
        ym = sy / period
        sst = sum((y - ym) ** 2 for y in ys)
        sse = sum((y - (a + b * x)) ** 2 for x, y in zip(xs, ys))
        r2[i] = None if sst == 0 else 1 - sse / sst
    return {"value": val, "slope": slope, "r2": r2}


def ref_envelope(bars, period=20, percent=2.5):
    m = r_sma(C(bars), period)
    return {"middle": m, "upper": [None if x is None else x * (1 + percent / 100) for x in m], "lower": [None if x is None else x * (1 - percent / 100) for x in m]}


def ref_donchian(bars, period=20):
    u = [None if i < period - 1 else hh(bars, i, period) for i in range(len(bars))]
    l = [None if i < period - 1 else ll(bars, i, period) for i in range(len(bars))]
    return {"upper": u, "lower": l, "middle": comb(u, l, lambda a, b: (a + b) / 2)}


def ref_keltner(bars, period=20, atrPeriod=10, multiplier=2):
    m = r_ema(C(bars), period)
    a = r_wilder(tr(bars), atrPeriod)
    return {"middle": comb(m, a, lambda x, y: x), "upper": comb(m, a, lambda x, y: x + multiplier * y), "lower": comb(m, a, lambda x, y: x - multiplier * y)}


def ref_vortex(bars, period=14):
    t = tr(bars)
    p, m = [], []
    for i in range(len(bars)):
        if i < period:
            p.append(None); m.append(None)
            continue
        js = range(i - period + 1, i + 1)
        st = sum(t[j] for j in js)
        vp = sum(abs(bars[j]["high"] - bars[j - 1]["low"]) for j in js)
        vm = sum(abs(bars[j]["low"] - bars[j - 1]["high"]) for j in js)
        p.append(None if st == 0 else vp / st)
        m.append(None if st == 0 else vm / st)
    return {"plus": p, "minus": m}


def ref_chop(bars, period=14):
    t = tr(bars)
    out = []
    for i in range(len(bars)):
        if i < period - 1:
            out.append(None)
            continue
        rng = hh(bars, i, period) - ll(bars, i, period)
        out.append(None if rng == 0 else 100 * math.log10(sum(t[i - period + 1 : i + 1]) / rng) / math.log10(period))
    return {"CHOP": out}


def ref_mass_index(bars, emaPeriod=9, sumPeriod=25):
    rng = [b["high"] - b["low"] for b in bars]
    e1 = r_ema(rng, emaPeriod)
    e2 = r_ema(e1, emaPeriod)
    ratio = comb(e1, e2, lambda a, b: 0.0 if b == 0 else a / b)
    f = _first(ratio)
    out = [None] * len(bars)
    if f is not None:
        for i in range(f + sumPeriod - 1, len(bars)):
            out[i] = sum(ratio[i - sumPeriod + 1 : i + 1])
    return {"MASS_INDEX": out}


# ----------------------------------------------------------------------------- momentum

def _roc(c, n):
    return [None if i < n or c[i - n] == 0 else 100 * (c[i] - c[i - n]) / c[i - n] for i in range(len(c))]


def ref_roc(bars, period=12):
    return {"ROC": _roc(C(bars), period)}


def ref_momentum(bars, period=10):
    c = C(bars)
    return {"MOMENTUM": [None if i < period else c[i] - c[i - period] for i in range(len(c))]}


def ref_stoch_rsi(bars, rsiPeriod=14, stochPeriod=14, k=3, d=3):
    r = _rsi(C(bars), rsiPeriod)
    raw = []
    for i in range(len(r)):
        lo = i - stochPeriod + 1
        if lo < 0 or r[lo] is None:
            raw.append(None)
            continue
        w = r[lo : i + 1]
        raw.append(50.0 if max(w) == min(w) else 100 * (r[i] - min(w)) / (max(w) - min(w)))
    kk = r_tail_sma(raw, k)
    return {"k": kk, "d": r_tail_sma(kk, d)}


def ref_trix(bars, period=15):
    e3 = r_ema(r_ema(r_ema(C(bars), period), period), period)
    return {"TRIX": [None if i == 0 or e3[i] is None or e3[i - 1] in (None, 0) else 100 * (e3[i] - e3[i - 1]) / e3[i - 1] for i in range(len(e3))]}


def ref_tsi(bars, long=25, short=13, signal=13):
    c = C(bars)
    pc = [None] + [c[i] - c[i - 1] for i in range(1, len(c))]
    num = r_ema(r_ema(pc, long), short)
    den = r_ema(r_ema([None if x is None else abs(x) for x in pc], long), short)
    t = comb(num, den, lambda a, b: 0.0 if b == 0 else 100 * a / b)
    return {"tsi": t, "signal": r_ema(t, signal)}


def ref_ultimate(bars, short=7, medium=14, long=28):
    bp, trr = [None], [None]
    for i in range(1, len(bars)):
        pc = bars[i - 1]["close"]
        lo, hi = min(bars[i]["low"], pc), max(bars[i]["high"], pc)
        bp.append(bars[i]["close"] - lo)
        trr.append(hi - lo)

    def avg(i, p):
        t = sum(trr[i - p + 1 : i + 1])
        return 0.0 if t == 0 else sum(bp[i - p + 1 : i + 1]) / t

    top = max(short, medium, long)
    return {"ULTIMATE": [None if i < top else 100 * (4 * avg(i, short) + 2 * avg(i, medium) + avg(i, long)) / 7 for i in range(len(bars))]}


def _ao(bars, fast, slow):
    m = [(b["high"] + b["low"]) / 2 for b in bars]
    return comb(r_sma(m, fast), r_sma(m, slow), lambda a, b: a - b)


def ref_ao(bars, fast=5, slow=34):
    return {"AO": _ao(bars, fast, slow)}


def ref_ac(bars, fast=5, slow=34, signal=5):
    ao = _ao(bars, fast, slow)
    return {"AC": comb(ao, r_tail_sma(ao, signal), lambda a, b: a - b)}


def ref_cmo(bars, period=9):
    c = C(bars)
    out = []
    for i in range(len(c)):
        if i < period:
            out.append(None)
            continue
        ch = [c[j] - c[j - 1] for j in range(i - period + 1, i + 1)]
        su = sum(x for x in ch if x > 0)
        sd = -sum(x for x in ch if x < 0)
        out.append(0.0 if su + sd == 0 else 100 * (su - sd) / (su + sd))
    return {"CMO": out}


def ref_dpo(bars, period=20):
    c = C(bars)
    s = r_sma(c, period)
    k = period // 2 + 1
    return {"DPO": [None if i - k < 0 or s[i - k] is None else c[i] - s[i - k] for i in range(len(c))]}


def ref_coppock(bars, wmaPeriod=10, longRoc=14, shortRoc=11):
    c = C(bars)
    return {"COPPOCK": r_wma(comb(_roc(c, longRoc), _roc(c, shortRoc), lambda a, b: a + b), wmaPeriod)}


def ref_kst(bars, r1=10, r2=15, r3=20, r4=30, s1=10, s2=10, s3=10, s4=15, signal=9):
    c = C(bars)
    parts = [r_tail_sma(_roc(c, r), s) for r, s in ((r1, s1), (r2, s2), (r3, s3), (r4, s4))]
    line = [None if any(p[i] is None for p in parts) else sum((w + 1) * p[i] for w, p in enumerate(parts)) for i in range(len(c))]
    return {"kst": line, "signal": r_tail_sma(line, signal)}


def ref_ppo(bars, fast=12, slow=26, signal=9):
    c = C(bars)
    line = comb(r_ema(c, fast), r_ema(c, slow), lambda a, b: None if b == 0 else 100 * (a - b) / b)
    sig = r_ema(line, signal)
    return {"ppo": line, "signal": sig, "histogram": comb(line, sig, lambda a, b: a - b)}


def ref_elder_ray(bars, period=13):
    e = r_ema(C(bars), period)
    return {"bull": [None if x is None else b["high"] - x for x, b in zip(e, bars)], "bear": [None if x is None else b["low"] - x for x, b in zip(e, bars)]}


# ----------------------------------------------------------------------------- volatility

def ref_pct_b(bars, period=20, mult=2):
    bb = ref_bollinger(bars, period, mult)
    out = []
    for c, u, l in zip(C(bars), bb["upper"], bb["lower"]):
        if u is None:
            out.append(None)
        else:
            out.append(0.5 if u == l else (c - l) / (u - l))
    return {"PCT_B": out}


def ref_bbw(bars, period=20, mult=2):
    bb = ref_bollinger(bars, period, mult)
    return {"BBW": [None if m is None or m == 0 else (u - l) / m for m, u, l in zip(bb["middle"], bb["upper"], bb["lower"])]}


def ref_natr(bars, period=14):
    a = r_wilder(tr(bars), period)
    return {"NATR": [None if x is None or b["close"] == 0 else 100 * x / b["close"] for x, b in zip(a, bars)]}


def ref_stddev(bars, period=20):
    c = C(bars)
    return {"STDDEV": [None if i < period - 1 else pstd(c[i - period + 1 : i + 1]) for i in range(len(c))]}


def ref_hv(bars, period=20, annualization=252):
    import statistics

    c = C(bars)
    out = []
    for i in range(len(c)):
        if i < period:
            out.append(None)
            continue
        rets = [math.log(c[j] / c[j - 1]) for j in range(i - period + 1, i + 1)]
        out.append(100 * statistics.stdev(rets) * math.sqrt(annualization))
    return {"HV": out}


# ----------------------------------------------------------------------------- volume

def ref_cmf(bars, period=20):
    out = []
    for i in range(len(bars)):
        if i < period - 1:
            out.append(None)
            continue
        w = bars[i - period + 1 : i + 1]
        v = sum(b["volume"] for b in w)
        out.append(None if v == 0 else sum(mfm(b) * b["volume"] for b in w) / v)
    return {"CMF": out}


def ref_mfi(bars, period=14):
    tp = [(b["high"] + b["low"] + b["close"]) / 3 for b in bars]
    out = []
    for i in range(len(bars)):
        if i < period:
            out.append(None)
            continue
        pos = sum(tp[j] * bars[j]["volume"] for j in range(i - period + 1, i + 1) if tp[j] > tp[j - 1])
        neg = sum(tp[j] * bars[j]["volume"] for j in range(i - period + 1, i + 1) if tp[j] < tp[j - 1])
        out.append((50.0 if pos == 0 else 100.0) if neg == 0 else 100 - 100 / (1 + pos / neg))
    return {"MFI": out}


def ref_force(bars, period=13):
    raw = [None] + [(bars[i]["close"] - bars[i - 1]["close"]) * bars[i]["volume"] for i in range(1, len(bars))]
    return {"FORCE": r_ema(raw, period)}


def ref_eom(bars, period=14, divisor=10000):
    raw = [None]
    for i in range(1, len(bars)):
        b, p = bars[i], bars[i - 1]
        span = b["high"] - b["low"]
        if span == 0 or b["volume"] == 0:
            raw.append(0.0)
        else:
            move = (b["high"] + b["low"]) / 2 - (p["high"] + p["low"]) / 2
            box = (b["volume"] / divisor) / span
            raw.append(move / box)
    return {"EOM": r_tail_sma(raw, period)}


def ref_pvt(bars):
    out, run = [], 0.0
    for i, b in enumerate(bars):
        if i:
            pc = bars[i - 1]["close"]
            run += 0.0 if pc == 0 else b["volume"] * (b["close"] - pc) / pc
        out.append(run)
    return {"PVT": out}


def _vol_index(bars, start, cond):
    out, run = [], float(start)
    for i, b in enumerate(bars):
        if i and cond(b["volume"], bars[i - 1]["volume"]) and bars[i - 1]["close"] != 0:
            run = run * (b["close"] / bars[i - 1]["close"])
        out.append(run)
    return out


def ref_nvi(bars, start=1000):
    return {"NVI": _vol_index(bars, start, lambda v, pv: v < pv)}


def ref_pvi(bars, start=1000):
    return {"PVI": _vol_index(bars, start, lambda v, pv: v > pv)}


def ref_chaikin_osc(bars, fast=3, slow=10):
    ad = ref_ad(bars)["AD"]
    return {"CHAIKIN_OSC": comb(r_ema(ad, fast), r_ema(ad, slow), lambda a, b: a - b)}


def ref_volume_profile(bars, rows=24, valueAreaPct=70, range="fixed", **kw):  # noqa: A002
    lo_i = kw.get("from", 0)
    hi_i = kw.get("to", -1)
    hi_i = len(bars) - 1 if hi_i == -1 else hi_i
    win = bars[lo_i : hi_i + 1]
    lo = min(b["low"] for b in win)
    hi = max(b["high"] for b in win)
    total = sum(b["volume"] for b in win)
    vol = [0.0] * rows
    if hi == lo:
        vol[0] = total
        return {"profile": {"poc": lo, "vah": hi, "val": lo, "totalVolume": total, "rows": [{"low": lo, "high": hi if r == rows - 1 else lo, "volume": vol[r]} for r in builtins_range(rows)]}}
    h = (hi - lo) / rows
    edges = [lo + r * h for r in builtins_range(rows)] + [hi]
    for b in win:
        if b["high"] == b["low"]:
            r = min(rows - 1, int((b["close"] - lo) // h))
            vol[r] += b["volume"]
            continue
        for r in builtins_range(rows):
            a, z = max(b["low"], edges[r]), min(b["high"], edges[r + 1])
            if z > a:
                vol[r] += b["volume"] * (z - a) / (b["high"] - b["low"])
    poc = min(r for r in builtins_range(rows) if vol[r] == max(vol))
    inc = {poc}
    acc = vol[poc]
    while acc < total * valueAreaPct / 100 and len(inc) < rows:
        top, bot = max(inc), min(inc)
        above = vol[top + 1] if top + 1 < rows else -1
        below = vol[bot - 1] if bot > 0 else -1
        if above >= below:
            inc.add(top + 1); acc += above
        else:
            inc.add(bot - 1); acc += below
    return {"profile": {"poc": edges[poc] + h / 2, "vah": edges[max(inc) + 1], "val": edges[min(inc)], "totalVolume": total, "rows": [{"low": edges[r], "high": edges[r + 1], "volume": vol[r]} for r in builtins_range(rows)]}}


import builtins as _b  # noqa: E402

builtins_range = _b.range


# ----------------------------------------------------------------------------- structure

def _levels(method, H, L, Cc):
    R = H - L
    if method == "camarilla":
        return {"P": (H + L + Cc) / 3, "R1": Cc + R * 1.1 / 12, "R2": Cc + R * 1.1 / 6, "R3": Cc + R * 1.1 / 4, "R4": Cc + R * 1.1 / 2,
                "S1": Cc - R * 1.1 / 12, "S2": Cc - R * 1.1 / 6, "S3": Cc - R * 1.1 / 4, "S4": Cc - R * 1.1 / 2}
    if method == "fibonacci":
        p = (H + L + Cc) / 3
        return {"P": p, "R1": p + 0.382 * R, "R2": p + 0.618 * R, "R3": p + R, "S1": p - 0.382 * R, "S2": p - 0.618 * R, "S3": p - R, "R4": None, "S4": None}
    p = (H + L + Cc) / 3 if method == "classic" else (H + L + 2 * Cc) / 4
    return {"P": p, "R1": 2 * p - L, "S1": 2 * p - H, "R2": p + R, "S2": p - R, "R3": H + 2 * (p - L), "S3": L - 2 * (H - p), "R4": None, "S4": None}


def ref_pivots(bars, method="classic", anchor="session", calendarId="IR_TSE"):
    keys = [period_key(calendarId, b["time"], anchor) for b in bars]
    # group consecutive runs
    groups = []
    for i, k in enumerate(keys):
        if not groups or groups[-1][0] != k:
            groups.append([k, i, i])
        else:
            groups[-1][2] = i
    names = ["P", "R1", "R2", "R3", "R4", "S1", "S2", "S3", "S4"]
    out = {n: [None] * len(bars) for n in names}
    for gi in range(1, len(groups)):
        _, a, z = groups[gi - 1]
        w = bars[a : z + 1]
        lv = _levels(method, max(b["high"] for b in w), min(b["low"] for b in w), w[-1]["close"])
        for i in builtins_range(groups[gi][1], groups[gi][2] + 1):
            for n in names:
                out[n][i] = lv[n]
    return out


def ref_zigzag(bars, deviation=5):
    d = deviation / 100
    n = len(bars)
    H = [b["high"] for b in bars]
    L = [b["low"] for b in bars]
    zz, conf = [None] * n, [None] * n
    mode = "undecided"
    hi_j = lo_j = 0
    for i in builtins_range(1, n):
        if mode == "undecided":
            if H[i] > H[hi_j]:
                hi_j = i
            if L[i] < L[lo_j]:
                lo_j = i
            if lo_j < hi_j and H[hi_j] >= L[lo_j] * (1 + d):
                zz[lo_j] = L[lo_j]; conf[i] = L[lo_j]; mode = "up"
            elif hi_j < lo_j and L[lo_j] <= H[hi_j] * (1 - d):
                zz[hi_j] = H[hi_j]; conf[i] = H[hi_j]; mode = "down"
        elif mode == "up":
            if H[i] > H[hi_j]:
                hi_j = i
            elif L[i] <= H[hi_j] * (1 - d):
                zz[hi_j] = H[hi_j]; conf[i] = H[hi_j]; mode = "down"; lo_j = i
        else:
            if L[i] < L[lo_j]:
                lo_j = i
            elif H[i] >= L[lo_j] * (1 + d):
                zz[lo_j] = L[lo_j]; conf[i] = L[lo_j]; mode = "up"; hi_j = i
    if mode == "up":
        zz[hi_j] = H[hi_j]
    elif mode == "down":
        zz[lo_j] = L[lo_j]
    return {"zigzag": zz, "confirmed": conf}


def ref_fractals(bars, n=2):
    up, dn = [None] * len(bars), [None] * len(bars)
    for j in builtins_range(n, len(bars) - n):
        side = [bars[j + k] for k in builtins_range(-n, n + 1) if k != 0]
        if all(bars[j]["high"] > s["high"] for s in side):
            up[j + n] = bars[j]["high"]
        if all(bars[j]["low"] < s["low"] for s in side):
            dn[j + n] = bars[j]["low"]
    return {"up": up, "down": dn}
