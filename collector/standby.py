"""The home's standby base load (talon de veille) from the Linky 30-min curve: one rule with the app (#724).

The talon is the 10th percentile of the night half hours (01:00–05:00, local time) in W; the radiators
and the water heater measured that hour are taken out first when their hourly data exist (they run at
night in winter and in off-peak hours), and the days they do not cover are then skipped. It is the
figure of the app's « Veille » page (web/src/curve.ts `talon`, web/src/views/linky.ts `standby`) and
the `talon_logement_w` of the monthly analysis (collector/insights.py).

#724: the drift. The talon of each of the last `TALON_DERIVE_NUITS` nights is compared to the talon
of the `TALON_REF_JOURS` days before them; the standby is « en hausse » when every one of those nights
is at least `TALON_DERIVE_W` above the reference (one noisy night says nothing). The app shows the
detail on the Usages tab (web/src/standby-drift.ts `standbyDrift`); the collector writes one word to
STANDBY_FILE and the workflow (collect.yml, « Alerte veille en hausse ») opens or closes the issue.

TypeScript and Python cannot share a function: both sides are held to the same cases,
web/src/__fixtures__/standby-drift.json (tests/test_veille_en_hausse.py and
web/src/standby-drift.test.ts, AGENTS.md §5), thresholds included.
"""

from __future__ import annotations

import os
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from .storage import Store, own_year_first

# #724, D111, in place and to be confirmed (docs/bmad/decisions.md): +40 W on 5 nights in a row,
# against the 30 days before them, which must hold at least 20 measured nights.
TALON_DERIVE_W = 40
TALON_DERIVE_NUITS = 5
TALON_REF_JOURS = 30
TALON_REF_MIN_NUITS = 20

NIGHT_FROM, NIGHT_TO = "01:00", "05:00"  # web/src/curve.ts talon
TALON_PERCENTILE = 0.1

# What STANDBY_FILE holds (collect.yml): one word, never a value.
HAUSSE = "hausse"
NORMALE = "normale"

_DAY_S = 86400
_HALF_HOUR_S = 1800


# ------------------------------------------------------------------ time (web/src/curve.ts)
def _next_day(day: str) -> str:
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def _add_days(day: str, n: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


def _local_midnight(tz: str, day: str) -> float:
    return datetime.fromisoformat(f"{day}T00:00:00").replace(tzinfo=ZoneInfo(tz)).timestamp()


_counts: dict[str, dict[str, int] | None] = {}


def half_hour_counts(tz: str, day: str) -> dict[str, int] | None:
    """Number of real half hours behind each local "HH:MM" key of that day; None on a plain 24-hour
    day. Autumn change: 02:00 and 02:30 count twice (web/src/curve.ts halfHourCounts)."""
    k = f"{tz}|{day}"
    if k in _counts:
        return _counts[k]
    start, end = _local_midnight(tz, day), _local_midnight(tz, _next_day(day))
    out: dict[str, int] | None = None
    if end - start != _DAY_S:
        out = {}
        zone = ZoneInfo(tz)
        t = start
        while t < end:
            local = datetime.fromtimestamp(t, zone)
            key = f"{local.hour:02d}:{'00' if local.minute < 30 else '30'}"
            out[key] = out.get(key, 0) + 1
            t += _HALF_HOUR_S
    _counts[k] = out
    return out


def watts(tz: str, key: str, wh: float) -> float:
    """Average power in W over the half hour(s) behind one curve key (web/src/curve.ts watts)."""
    n = (half_hour_counts(tz, key[:10]) or {}).get(key[11:16], 1)
    return wh * 2 / n


def percentile(values: list[float], p: float) -> float | None:
    """Linear interpolation between the closest ranks (web/src/curve.ts percentile)."""
    if not values:
        return None
    s = sorted(values)
    pos = (len(s) - 1) * p
    lo, hi = int(pos // 1), -int(-pos // 1)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


# ------------------------------------------------------------------ the talon
class Measured:
    """W per local hour "YYYY-MM-DDTHH" of the radiators and water heater, and the last day covered."""

    def __init__(self, by_hour: dict[str, float], last: str, last_by_room: dict[str, str] | None = None) -> None:
        self.by_hour = by_hour
        self.last = last
        self.last_by_room = last_by_room or {}  # #724: last day of each room's hourly data


def measured_watts(
    hourly: dict[str, dict[str, float]], rooms: set[str], tz: str, first: str = "", last: str = "￿"
) -> Measured:
    """`hourly` in kWh per room and local hour (web/src/curve.ts measuredWatts)."""
    by_hour: dict[str, float] = {}
    by_room: dict[str, str] = {}
    end = ""
    for room, hours in hourly.items():
        if room not in rooms:
            continue
        for key, kwh in hours.items():
            day = key[:10]
            if day < first or day > last:
                continue
            end = max(end, day)
            by_room[room] = max(by_room.get(room, ""), day)
            n = (half_hour_counts(tz, day) or {}).get(f"{key[11:13]}:00", 1)
            by_hour[key] = by_hour.get(key, 0) + kwh * 1000 / n
    return Measured(by_hour, end, by_room)


def talon(
    curve: dict[str, float], tz: str, first: str, last: str, minus: Measured | None = None
) -> tuple[float, int] | None:
    """(W, samples): the 10th percentile of the night half hours of [first, last], radiators and water
    heater taken out with `minus` (days after minus.last skipped); None without a night
    (web/src/curve.ts talon)."""
    vals: list[float] = []
    for key, wh in curve.items():
        day, hh = key[:10], key[11:16]
        if day < first or day > last or hh < NIGHT_FROM or hh >= NIGHT_TO:
            continue
        if minus is not None and day > minus.last:
            continue
        sub = minus.by_hour.get(key[:13], 0) if minus is not None else 0
        vals.append(max(0.0, watts(tz, key, wh) - sub))
    w = percentile(vals, TALON_PERCENTILE)
    return None if w is None else (w, len(vals))


def standby(curve: dict[str, float], tz: str, first: str, last: str, minus: Measured | None) -> float | None:
    """The talon of the « Veille » page: net of the radiators and water heater when their hourly data
    cover the window, else gross (web/src/views/linky.ts standby)."""
    if minus is not None and minus.by_hour:
        net = talon(curve, tz, first, last, minus)
        if net is not None:
            return net[0]
    t = talon(curve, tz, first, last)
    return None if t is None else t[0]


def drift(curve: dict[str, float], tz: str, minus: Measured | None = None) -> dict | None:
    """#724: the standby of the last nights against the days before them (web/src/standby-drift.ts).

    {last, nights: [[day, W]…], reference, ref_nights, excess, drifting}, or None when it cannot be
    judged: no curve, a missing night among the last ones, a radiator measured in the window but silent
    in the last nights, or fewer than TALON_REF_MIN_NUITS nights of reference. `excess` is the mean of
    the nights minus the reference (W)."""
    if not curve:
        return None
    m = minus if minus is not None and minus.by_hour else None
    last = max(k[:10] for k in curve)
    if m is not None:
        last = min(last, m.last)
    first_night = _add_days(last, 1 - TALON_DERIVE_NUITS)
    # A radiator measured in the window that falls silent before the last nights (out of reach, its module
    # unplugged) still heats: its watts would read as standby. Not judged until it speaks again or leaves
    # the window (the « pièce hors ligne » alert says it, web/src/room-offline.ts).
    ref_first = _add_days(first_night, -TALON_REF_JOURS)
    if m is not None and any(ref_first <= d < first_night for d in m.last_by_room.values()):
        return None
    ref_last = _add_days(first_night, -1)
    window = {k: v for k, v in curve.items() if ref_first <= k[:10] <= last}
    nights: list[list] = []
    for i in range(TALON_DERIVE_NUITS):
        day = _add_days(first_night, i)
        t = talon(window, tz, day, day, m)
        if t is None:
            return None
        nights.append([day, t[0]])
    ref = talon(window, tz, ref_first, ref_last, m)
    ref_nights = sum(
        1 for i in range(TALON_REF_JOURS) if talon(window, tz, _add_days(ref_first, i), _add_days(ref_first, i), m)
    )
    if ref is None or ref_nights < TALON_REF_MIN_NUITS:
        return None
    reference = ref[0]
    return {
        "last": last,
        "nights": nights,
        "reference": reference,
        "ref_nights": ref_nights,
        "excess": sum(w for _, w in nights) / len(nights) - reference,
        "drifting": all(w >= reference + TALON_DERIVE_W for _, w in nights),
    }


# ------------------------------------------------------------------ from the store
def store_curve(store: Store, years: list[int] | None = None) -> dict[str, float]:
    """The Linky curve of the year documents, a key in two files read once (web/src/curve.ts curveOfDocs)."""
    ys = store.linky_curve_years() if years is None else years
    docs = [(str(y), {"c": {"curve": store.doc(f"{y}.linky30").get("curve") or {}}}) for y in ys]
    return own_year_first(docs, "c").get("curve", {})


def store_measured(store: Store, tz: str, first: str, last: str, years: list[int] | None = None) -> Measured:
    """Radiators and water heater of the meta, hourly (Wh in the documents, kWh here, as the app loads them)."""
    rooms = {r["id"] for r in store.meta.get("rooms", []) if r.get("category") in ("heating", "water_heater")}
    ys = store.hourly_years() if years is None else years
    hourly = own_year_first([(str(y), store.doc(f"{y}.hourly")) for y in ys], "hourly")
    kwh = {rid: {k: v / 1000 for k, v in hours.items()} for rid, hours in hourly.items()}
    return measured_watts(kwh, rooms, tz, first, last)


def store_standby(store: Store, tz: str, first: str, last: str) -> float | None:
    """The talon of [first, last] on the archive, as the « Veille » page computes it."""
    years = [y for y in store.linky_curve_years() if first[:4] <= str(y) <= last[:4]]
    curve = {k: v for k, v in store_curve(store, years).items() if first <= k[:10] <= last}
    if not curve:
        return None
    hyears = [y for y in store.hourly_years() if first[:4] <= str(y) <= last[:4]]
    return standby(curve, tz, first, last, store_measured(store, tz, first, last, hyears))


def store_drift(store: Store, tz: str, today: date) -> dict | None:
    """`drift` on the archive, for the nights before `today`. Not judged (None) without a Linky curve or
    when the curve stopped more than TALON_DERIVE_NUITS days ago: a frozen curve says nothing of today."""
    years = [y for y in store.linky_curve_years() if y >= today.year - 1]
    curve = store_curve(store, years)
    if not curve:
        return None
    last = max(k[:10] for k in curve)
    if last < (today - timedelta(days=TALON_DERIVE_NUITS)).isoformat():
        return None
    first = _add_days(last, 1 - TALON_DERIVE_NUITS - TALON_REF_JOURS)
    curve = {k: v for k, v in curve.items() if k[:10] >= first}
    hyears = [y for y in store.hourly_years() if y >= today.year - 1]
    return drift(curve, tz, store_measured(store, tz, first, last, hyears))


def write_standby_file(found: dict | None) -> None:
    """STANDBY_FILE (collect.yml): « hausse », « normale », or empty when not judged. Never a value: the
    issue is public, the app shows the watts and the euros."""
    path = os.environ.get("STANDBY_FILE")
    if path:
        word = "" if found is None else (HAUSSE if found["drifting"] else NORMALE)
        Path(path).write_text(f"{word}\n" if word else "", encoding="utf-8")
