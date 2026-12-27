"""Unusual heating days: the one rule of the app and the collector (S-4.8, S-5.6, #725).

A heating day is unusual when it is far from its season's energy signature: residual above
`UNUSUAL_SIGMAS` σ of the season and above `UNUSUAL_MIN_KWH`. The days not fully measured (lost or
estimated at Intuis, S-1.10) and the days touched by a power or Internet cut (#394) are left out of
the fit and of the list: they say nothing of the household's habits.

The same rule lives in the app (web/src/analysis.ts `anomalies`, web/src/checks.ts `notJudged`,
web/src/away.ts `homeAwayHours`): TypeScript and Python cannot share a function, so both sides are
held to the same cases, web/src/__fixtures__/unusual-days.json (tests/test_jour_inhabituel.py and
web/src/unusual-days.test.ts, AGENTS.md §5).

#725: the nightly alert. When the day before (the home's local day) is unusual, outside a home
absence, the collector writes its date — and nothing else — to UNUSUAL_FILE; the workflow
(collect.yml, « Alerte jour inhabituel ») opens or comments the issue « ⚠️ Jour inhabituel » with a
link to the app, which shows the room and the gap. #720 (the explanation written by Claude) uses the
same trigger: `unusual_day`, and `room_gaps` (the app's `roomGaps`) for the rooms of that day.
"""

from __future__ import annotations

import math
import os
from datetime import date, datetime, timedelta
from pathlib import Path

from .storage import Store

# The rule (web/src/analysis.ts anomalies; the screens say « plus de 2 fois l'écart habituel et plus de 3 kWh »)
UNUSUAL_SIGMAS = 2
UNUSUAL_MIN_KWH = 3
# A heating day of the signature: outdoor mean below 15 °C and some consumption (fitSeason)
HEATING_MAX_T = 15
HEATING_MIN_KWH = 0.2
MIN_POINTS = 10  # linearFit: fewer heating days, no signature

# #725, D119, in place and to be confirmed (docs/bmad/decisions.md): no alert on a day the whole home
# spent at least this many hours in an absence mode (the radiators' own « absence » or frost guard,
# web/src/away.ts MIN_RUN_H): a week away is unusual by design, not a forgotten window.
ALERT_AWAY_MIN_H = 6
ABSENCE_MODES = ("away", "hg", "frost_guard")  # web/src/windows.ts ABSENCE_MODES

# M2 (code review of 03/12), D128, in place and to be confirmed (docs/bmad/decisions.md): the backend
# fills a room's values in late (up to a day, sync.py) and the night runs at 04:17 UTC, so yesterday
# can miss a heating room that is still reporting. A heating room with values in the last
# ACTIVE_ROOM_DAYS days before a day, and none on it, leaves that day out — even after the room's own
# last day: its heating is not counted yet. Past that, the room is taken as gone (radiator removed).
# Held to the app's value by web/src/__fixtures__/unusual-days.json (`active_room_days`).
ACTIVE_ROOM_DAYS = 3


def season_of(day: str) -> str:
    """Heating season, September first (web/src/aggregate.ts seasonOf)."""
    y = int(day[:4])
    return f"{y}-{y + 1}" if int(day[5:7]) >= 9 else f"{y - 1}-{y}"


def heating_by_day(daily: dict[str, dict[str, float]], categories: dict[str, str]) -> dict[str, float]:
    """kWh of the heating rooms per day; a room the meta does not know counts as heating, as the app
    reads it (web/src/aggregate.ts toRecords)."""
    out: dict[str, float] = {}
    for rid, days in daily.items():
        if categories.get(rid, "heating") != "heating":
            continue
        for d, wh in days.items():
            out[d] = out.get(d, 0) + wh / 1000
    return out


def linear_fit(points: list[tuple[float, float]]) -> tuple[float, float] | None:
    """(slope, intercept) of the least squares line, None under MIN_POINTS points or when every x is the
    same (web/src/analysis.ts linearFit)."""
    n = len(points)
    if n < MIN_POINTS:
        return None
    sx = sum(p[0] for p in points)
    sy = sum(p[1] for p in points)
    sxx = sum(p[0] * p[0] for p in points)
    sxy = sum(p[0] * p[1] for p in points)
    den = n * sxx - sx * sx
    if den == 0:
        return None
    slope = (n * sxy - sx * sy) / den
    return slope, (sy - slope * sx) / n


def anomalies(heat: dict[str, float], weather: dict, exclude: set[str] | frozenset[str] = frozenset()) -> list[dict]:
    """Unusual days of every season, newest first: {day, kwh, expected, z} (web/src/analysis.ts anomalies).
    `weather`: day → [min, max, mean] outdoor; `exclude`: days not judged (`not_judged`)."""
    seasons: dict[str, list[tuple[float, float, str]]] = {}
    for d in sorted(heat):
        if d in weather and d not in exclude:
            seasons.setdefault(season_of(d), []).append((weather[d][2], heat[d], d))
    out = []
    for pts in seasons.values():
        heating = [p for p in pts if p[0] < HEATING_MAX_T and p[1] > HEATING_MIN_KWH]
        fit = linear_fit([(t, k) for t, k, _ in heating])
        if fit is None:
            continue
        slope, intercept = fit
        n = len(heating)
        res = [k - (slope * t + intercept) for t, k, _ in heating]
        sigma = math.sqrt(sum(r * r for r in res) / max(1, n - 2))
        for (t, k, d), r in zip(heating, res, strict=True):
            if abs(r) > UNUSUAL_SIGMAS * sigma and abs(r) > UNUSUAL_MIN_KWH:
                out.append({"day": d, "kwh": k, "expected": slope * t + intercept, "z": r / sigma})
    return sorted(out, key=lambda a: a["day"], reverse=True)


def shown_expected(a: dict) -> float:
    """#782 (L1): the expected heating of an unusual day as the alert note and the screens say it, never
    below 0 (a mild day can make the fit expect less than nothing)."""
    return max(0.0, a["expected"])


def shown_gap(a: dict) -> float:
    """#782 (L1): the gap of an unusual day against the BOUNDED expected (« 4 kWh pour 0 attendu, +4 »,
    never « +5,5 »). web/src/analysis.ts shownExpected / shownGap, held to the same cases
    (`shown_gaps` of web/src/__fixtures__/unusual-days.json)."""
    return a["kwh"] - shown_expected(a)


def shown_sigmas(a: dict) -> float:
    """#865 (L3): the shown gap in times the usual one: the same gap as the kWh said beside it."""
    return abs(a["z"] * shown_gap(a) / (a["kwh"] - a["expected"]))


def room_gaps(
    daily: dict[str, dict[str, float]],
    categories: dict[str, str],
    weather: dict,
    day: str,
    exclude: set[str] | frozenset[str] = frozenset(),
) -> list[dict]:
    """#720: each heating room on `day` against its own signature of the season, furthest first:
    {room, kwh, expected} (web/src/analysis.ts roomGaps, the « Le jour signalé » block of #725). Held to
    the same cases as the app (`room_gaps` of web/src/__fixtures__/unusual-days.json)."""
    if day not in weather:
        return []
    t0, season = weather[day][2], season_of(day)
    out = []
    for rid, days in daily.items():
        if categories.get(rid, "heating") != "heating":
            continue
        kept = [d for d in days if d not in exclude and season_of(d) == season and d in weather]
        pts = [(weather[d][2], days[d] / 1000) for d in kept]
        fit = linear_fit([(t, k) for t, k in pts if t < HEATING_MAX_T and k > HEATING_MIN_KWH])
        if fit is None:
            continue
        on_day = days[day] / 1000 if day in kept else 0.0
        out.append({"room": rid, "kwh": on_day, "expected": max(0.0, fit[0] * t0 + fit[1])})
    return sorted(out, key=lambda g: -abs(g["kwh"] - g["expected"]))


def _hour_add(hour: str, n: int) -> str:
    """ "YYYY-MM-DDTHH" plus n hours (web/src/incidents.ts hourAdd, on the clock face, no time zone)."""
    return (datetime.fromisoformat(hour[:10]) + timedelta(hours=int(hour[11:13]) + n)).strftime("%Y-%m-%dT%H")


def _days(a: str, b: str) -> list[str]:
    out, d = [], date.fromisoformat(a)
    while d.isoformat() <= b:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def _next(day: str) -> str:
    return (date.fromisoformat(day) + timedelta(days=1)).isoformat()


def cut_days(gateway: dict | None) -> set[str]:
    """Days touched by a power or Internet cut, from the gateway of devices.enc.json
    (web/src/incidents.ts incidents + cutCauses): hours with the home out of reach, and the restarts
    of the gateway (the oldest one kept is the start before monitoring)."""
    g = gateway or {}
    boots = sorted(g.get("boots") or [])[1:]
    used: set[str] = set()
    out: set[str] = set()
    runs: list[list[str]] = []
    for h in sorted(set(g.get("offline") or [])):
        if runs and _hour_add(runs[-1][1], 1) == h:
            runs[-1][1] = h
        else:
            runs.append([h, h])
    for a, b in runs:
        end = _hour_add(b, 1)
        boot = next((x for x in boots if a <= x[:13] <= end), None)
        if boot:
            used.add(boot)
        out.update(_days(a[:10], b[:10]))
    out.update(b[:10] for b in boots if b not in used)
    return out


def not_judged(
    daily: dict[str, dict[str, float]],
    categories: dict[str, str],
    estimated: dict[str, dict],
    gateway: dict | None,
    last: str,
) -> set[str]:
    """Days left out of the rule (web/src/checks.ts notJudged): a room's day estimated from the
    month's total, a day missing between a room's first and last days, a cut day, and (M2) a day up to
    `last` within ACTIVE_ROOM_DAYS after a heating room's last day: its value may not have come yet."""
    out: set[str] = set()
    for rid, days in daily.items():
        if categories.get(rid, "heating") == "ignore" or not days:
            continue
        est = estimated.get(rid) or {}
        out.update(d for d in days if d <= last and d in est)
        have = sorted(days)
        out.update(d for d in _days(have[0], min(have[-1], last)) if d not in days)
        if categories.get(rid, "heating") == "heating" and have[-1] < last:
            end = (date.fromisoformat(have[-1]) + timedelta(days=ACTIVE_ROOM_DAYS)).isoformat()
            out.update(_days(_next(have[-1]), min(end, last)))
    return out | cut_days(gateway)


def home_away_hours(rooms: dict[str, dict[str, dict]]) -> dict[str, float]:
    """Hours of absence of the home per day: the absence mode on every radiator room, the least of
    them (web/src/away.ts homeAwayHours). `rooms`: roomstate.enc.json "rooms"."""
    out: dict[str, float] = {}
    for cells in rooms.values():
        for d, c in cells.items():
            if not any(k in c for k in ("boost_h", "mode_h", "open_window_h")):
                continue  # the water heater has a contactor, no setpoint mode
            h = min(24, sum((c.get("mode_h") or {}).get(m, 0) for m in ABSENCE_MODES))
            out[d] = min(out.get(d, math.inf), h)
    return out


# ------------------------------------------------------------------ from the store
def _categories(store: Store) -> dict[str, str]:
    return {r["id"]: r.get("category", "heating") for r in store.meta.get("rooms", [])}


def _judged(store: Store) -> tuple[dict, dict[str, str], dict, set[str]]:
    """(daily, categories, outdoor weather, days not judged) of the archive."""
    weather = store.doc("weather").get("outdoor", {})
    daily, cats = store.daily(), _categories(store)
    last = store.last_day() or "0000-01-01"
    out = not_judged(daily, cats, store.section("estimated"), store.doc("devices").get("gateway"), last)
    return daily, cats, weather, out


def store_anomalies(store: Store) -> list[dict]:
    """`anomalies` on the archive, as the app's « Jours inhabituels » computes them."""
    if not store.doc("weather").get("outdoor"):
        return []
    daily, cats, weather, out = _judged(store)
    return anomalies(heating_by_day(daily, cats), weather, out)


def store_room_gaps(store: Store, day: str) -> list[dict]:
    """#720: `room_gaps` on the archive, as « Le jour signalé » computes them (#725)."""
    daily, cats, weather, out = _judged(store)
    return room_gaps(daily, cats, weather, day, out)


def unusual_day(store: Store, day: str) -> dict | None:
    """#725 (and #720): the anomaly of `day` when it is unusual and the home was not away, else None."""
    found = next((a for a in store_anomalies(store) if a["day"] == day), None)
    if not found:
        return None
    if home_away_hours(store.doc("roomstate").get("rooms", {})).get(day, 0) >= ALERT_AWAY_MIN_H:
        return None
    return found


def yesterday(today: date) -> str:
    return (today - timedelta(days=1)).isoformat()


def write_unusual_file(day: str | None) -> None:
    """UNUSUAL_FILE (collect.yml): the date of the unusual day before, alone; empty otherwise. Never a
    value nor a room name: the issue is public, the app shows the rest."""
    path = os.environ.get("UNUSUAL_FILE")
    if path:
        Path(path).write_text(f"{day}\n" if day else "", encoding="utf-8")
