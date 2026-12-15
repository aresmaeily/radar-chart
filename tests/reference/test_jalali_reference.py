"""Independent validation of chart-core's Jalali conversion.

chart-core uses an arithmetic break-year scheme. This test derives the Iranian
calendar from its *definition* instead: the year starts on the day whose
Tehran-meridian (52.5°E) true noon follows the March equinox. The equinox comes
from Meeus, *Astronomical Algorithms* (2nd ed.), ch. 27 (mean equinox
polynomial + 24 periodic terms), converted TT->UT with the Espenak–Meeus ΔT
polynomials, with the equation of time for true noon. None of this code is
shared with, or ported from, chart-core.

Any year whose equinox lies within ``MARGIN_MIN`` minutes of true noon is
reported as astronomically ambiguous at this algorithm's accuracy and excluded
from the strict comparison (and listed); every other year must match exactly.
"""

from __future__ import annotations

import math
from datetime import date, datetime, timedelta, timezone

from tests.reference.node_bridge import run_node

MARGIN_MIN = 10.0

PERIODIC = [
    (485, 324.96, 1934.136), (203, 337.23, 32964.467), (199, 342.08, 20.186),
    (182, 27.85, 445267.112), (156, 73.14, 45036.886), (136, 171.52, 22518.443),
    (77, 222.54, 65928.934), (74, 296.72, 3034.906), (70, 243.58, 9037.513),
    (58, 119.81, 33718.147), (52, 297.17, 150.678), (50, 21.02, 2281.226),
    (45, 247.54, 29929.562), (44, 325.15, 31555.956), (29, 60.93, 4443.417),
    (18, 155.12, 67555.328), (17, 288.79, 4562.452), (16, 198.04, 62894.029),
    (14, 199.76, 31436.921), (12, 95.39, 14577.848), (12, 287.11, 31931.756),
    (12, 320.81, 34777.259), (9, 227.73, 1222.114), (8, 15.45, 16859.074),
]


def delta_t_seconds(y: float) -> float:
    if y < 1941:
        t = y - 1920
        return 21.20 + 0.84493 * t - 0.07610 * t**2 + 0.0020936 * t**3
    if y < 1961:
        t = y - 1950
        return 29.07 + 0.407 * t - t**2 / 233 + t**3 / 2547
    if y < 1986:
        t = y - 1975
        return 45.45 + 1.067 * t - t**2 / 260 - t**3 / 718
    if y < 2005:
        t = y - 2000
        return 63.86 + 0.3345 * t - 0.060374 * t**2 + 0.0017275 * t**3 + 0.000651814 * t**4 + 0.00002373599 * t**5
    if y < 2050:
        t = y - 2000
        return 62.92 + 0.32217 * t + 0.005589 * t**2
    if y < 2150:
        return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y)
    u = (y - 1820) / 100
    return -20 + 32 * u * u


def march_equinox_utc(year: int) -> datetime:
    Y = (year - 2000) / 1000
    jde0 = 2451623.80984 + 365242.37404 * Y + 0.05169 * Y**2 - 0.00411 * Y**3 - 0.00057 * Y**4
    T = (jde0 - 2451545.0) / 36525
    W = math.radians(35999.373 * T - 2.47)
    dl = 1 + 0.0334 * math.cos(W) + 0.0007 * math.cos(2 * W)
    S = sum(a * math.cos(math.radians(b + c * T)) for a, b, c in PERIODIC)
    jde = jde0 + 0.00001 * S / dl
    jd_ut = jde - delta_t_seconds(year + 0.22) / 86400
    # JD 2440587.5 == 1970-01-01T00:00Z
    return datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(days=jd_ut - 2440587.5)


def equation_of_time_minutes(d: date) -> float:
    n = d.timetuple().tm_yday
    B = math.radians(360 / 365 * (n - 81))
    return 9.87 * math.sin(2 * B) - 7.53 * math.cos(B) - 1.5 * math.sin(B)


def nowruz_by_definition(jy: int) -> tuple[date, float]:
    """Gregorian date of 1 Farvardin, and minutes between equinox and true noon."""
    eq = march_equinox_utc(jy + 621)
    day = eq.date()
    # Mean noon at 52.5°E is 08:30 UTC; true noon = mean noon - EoT.
    noon = datetime(day.year, day.month, day.day, 8, 30, tzinfo=timezone.utc) - timedelta(
        minutes=equation_of_time_minutes(day)
    )
    margin = (eq - noon).total_seconds() / 60
    return (day if eq < noon else day + timedelta(days=1)), margin


def test_nowruz_and_leap_years_match_the_astronomical_definition_1300_1500():
    js = run_node(
        "const out = {};"
        "for (let y = 1300; y <= 1501; y += 1) { out[y] = core.toGregorian(y, 1, 1); }"
        "return out;"
    )
    ambiguous = []
    mismatches = []
    for jy in range(1300, 1502):
        expected, margin = nowruz_by_definition(jy)
        g = js[str(jy)]
        got = date(g["gy"], g["gm"], g["gd"])
        if abs(margin) < MARGIN_MIN:
            ambiguous.append((jy, round(margin, 1)))
            continue
        if got != expected:
            mismatches.append((jy, str(got), str(expected), round(margin, 1)))
    assert not mismatches, f"chart-core disagrees with the astronomical definition: {mismatches}"
    assert len(ambiguous) <= 6, f"too many near-noon years to be a meaningful check: {ambiguous}"


def test_leap_flags_equal_year_lengths_from_independent_nowruz():
    js = run_node(
        "const out = {};"
        "for (let y = 1300; y <= 1500; y += 1) out[y] = core.isJalaliLeapYear(y);"
        "return out;"
    )
    for jy in range(1300, 1501):
        a, ma = nowruz_by_definition(jy)
        b, mb = nowruz_by_definition(jy + 1)
        if abs(ma) < MARGIN_MIN or abs(mb) < MARGIN_MIN:
            continue
        assert js[str(jy)] == ((b - a).days == 366), jy


def test_every_day_1300_1500_converts_consistently_with_independent_year_starts():
    """Full-day check: Python builds Jalali dates from its own Nowruz dates."""
    js = run_node(
        "const out = [];"
        "for (let y = 1300; y <= 1500; y += 1) {"
        "  for (let m = 1; m <= 12; m += 1) {"
        "    for (let d = 1; d <= core.jalaliMonthLength(y, m); d += 1) {"
        "      const g = core.toGregorian(y, m, d); out.push([y, m, d, g.gy, g.gm, g.gd]);"
        "    }"
        "  }"
        "}"
        "return out;"
    )
    starts = {}
    for jy in range(1300, 1502):
        starts[jy], margin = nowruz_by_definition(jy)
        if abs(margin) < MARGIN_MIN:
            starts[jy] = None
    checked = 0
    for jy, jm, jd, gy, gm, gd in js:
        if starts[jy] is None or starts[jy + 1] is None:
            continue
        offset = (jm - 1) * 31 + jd - 1 if jm <= 7 else 186 + (jm - 7) * 30 + jd - 1
        assert date(gy, gm, gd) == starts[jy] + timedelta(days=offset), (jy, jm, jd)
        checked += 1
    assert checked > 70000


def test_directive_anchor_dates():
    assert nowruz_by_definition(1403)[0] == date(2024, 3, 20)
    assert nowruz_by_definition(1404)[0] == date(2025, 3, 21)
    js = run_node("return [core.toGregorian(1403,1,1), core.toGregorian(1404,1,1)];")
    assert js == [{"gy": 2024, "gm": 3, "gd": 20}, {"gy": 2025, "gm": 3, "gd": 21}]
