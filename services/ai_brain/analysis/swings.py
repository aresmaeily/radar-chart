"""Confirmed swing detection and HH/HL structure classification.

A swing high at index ``i`` is confirmed only when ``k`` bars exist on BOTH
sides inside the window: ``high[i]`` is strictly greater than the ``k`` highs
to its right and greater than or equal to the ``k`` highs to its left (ties
resolve to the earlier bar, so a flat top yields one pivot). Swing lows
mirror this. Because confirmation needs ``k`` later bars, the last ``k`` bars
of a window can never hold a swing — this is what makes the detector free of
look-ahead: appending future bars can add new swings but can never change or
remove a swing confirmed at an earlier cutoff.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class Swing:
    index: int
    time: int
    price: float
    side: Literal["high", "low"]


def find_swings(bars: list[dict], k: int = 3) -> list[Swing]:
    out: list[Swing] = []
    n = len(bars)
    for i in range(k, n - k):
        h = bars[i]["high"]
        if all(h >= bars[j]["high"] for j in range(i - k, i)) and all(
            h > bars[j]["high"] for j in range(i + 1, i + k + 1)
        ):
            out.append(Swing(i, bars[i]["time"], h, "high"))
        lo = bars[i]["low"]
        if all(lo <= bars[j]["low"] for j in range(i - k, i)) and all(
            lo < bars[j]["low"] for j in range(i + 1, i + k + 1)
        ):
            out.append(Swing(i, bars[i]["time"], lo, "low"))
    return out


Structure = Literal["uptrend", "downtrend", "range", "insufficient"]


def classify(swings: list[Swing]) -> tuple[Structure, dict]:
    """HH+HL → uptrend; LH+LL → downtrend; anything else → range.

    Uses the last two confirmed highs and the last two confirmed lows.
    Returns the label and the swings it used (for evidence linking).
    """
    highs = [s for s in swings if s.side == "high"]
    lows = [s for s in swings if s.side == "low"]
    if len(highs) < 2 or len(lows) < 2:
        return "insufficient", {"highs": highs[-2:], "lows": lows[-2:]}
    h1, h2 = highs[-2], highs[-1]
    l1, l2 = lows[-2], lows[-1]
    hh = h2.price > h1.price
    lh = h2.price < h1.price
    hl = l2.price > l1.price
    ll = l2.price < l1.price
    if hh and hl:
        label: Structure = "uptrend"
    elif lh and ll:
        label = "downtrend"
    else:
        label = "range"
    return label, {
        "highs": [h1, h2],
        "lows": [l1, l2],
        "high_tag": "HH" if hh else ("LH" if lh else "EH"),
        "low_tag": "HL" if hl else ("LL" if ll else "EL"),
    }
