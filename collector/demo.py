"""Generate realistic fake data so the PWA can be tried without an Intuis account."""

from __future__ import annotations

import json
import math
import random
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from . import room30
from .audit import local_exists
from .daynote import meta_flag as day_note_flag
from .devices import collect_status
from .homeassistant import import_bytes
from .model import HEATING, WATER_HEATER
from .roomstate import merge_snapshots, snapshot
from .station import NOISY_ABOVE, aggregate_days, pressure_trends
from .storage import KeyMap, Store
from .stove import evening_from
from .tariff import meta_flag as tariff_note_flag
from .weekly import meta_flag as week_note_flag

PARIS = ZoneInfo("Europe/Paris")
ROOMS = [
    ("r-salon", "Salon", HEATING, 2.2, 20.0),
    ("r-cuisine", "Cuisine", HEATING, 1.0, 19.5),
    ("r-ch1", "Chambre parentale", HEATING, 1.2, 18.0),
    ("r-ch2", "Chambre enfant", HEATING, 1.0, 19.0),
    ("r-sdb", "Salle de bain", HEATING, 0.8, 21.0),
    ("r-bureau", "Bureau", HEATING, 0.9, 19.5),
    ("r-ce", "Chauffe-eau", WATER_HEATER, 1.0, None),
]
# Hourly shape of heating (relances matin / soir) and water heater (heures creuses la nuit).
HEAT_SHAPE = [3, 3, 3, 3, 3, 4, 9, 10, 7, 5, 4, 4, 4, 4, 4, 4, 5, 7, 9, 9, 8, 6, 4, 3]
WATER_SHAPE = [14, 16, 16, 15, 12, 6, 0, 0, 0, 0, 0, 0, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 6, 10]
# Kids' bedroom CO₂ (ppm above the day level), door closed from 21 h, window opened at 7 h.
# Linky load curve, other usages (W above the ~250 W standby), per half hour: breakfast,
# lunch (mostly at weekends), cooking and evening lights/TV.
_EVENING_WEEKDAY = [300, 450, 1400, 1300, 700, 500, 450, 400, 300, 150, 100, 80]
_EVENING_WEEKEND = [500, 900, 1500, 1300, 800, 600, 500, 400, 300, 200, 150, 120]
OTHER_WEEKDAY = [60, 60] + [0] * 10 + [150, 500, 700, 600, 250, 80] + [60] * 6 + [700, 350, 80] + [60] * 9
OTHER_WEEKDAY += _EVENING_WEEKDAY
OTHER_WEEKEND = [120, 120] + [0] * 12 + [200, 400, 600, 500, 350, 300, 300, 350] + [400, 900, 1300, 1100, 400]
OTHER_WEEKEND += [300] * 9 + _EVENING_WEEKEND
CURVE_DAYS = 60
# S-1.8 / S-1.10: data-quality cases shown by the demo, like those of the real account.
# Days lost at Intuis (neither the day nor the month): every room, then two rooms only.
LOST = [
    (date(2024, 2, 12), date(2024, 3, 8), None),
    (date(2024, 11, 4), date(2024, 11, 17), {"r-salon", "r-cuisine"}),
]
# Days spread from a monthly total (estimated), heating rooms.
ESTIMATED = (date(2023, 12, 4), date(2023, 12, 8))
# Real days recorded far too low by Intuis (Linky saw the real consumption): "suspects".
SUSPECT = {date(2025, 1, 14): 0.12, date(2025, 1, 15): 0.15}
# #794: the off-peak hours announced to the demo home for 1 April 2027 (meta.offpeak, secret OFFPEAK_JSON),
# as the second phase of the CRE reform allows: eight hours a day, other ones in summer and in winter.
OFFPEAK = [
    {"from": 60, "to": 420, "since": "2027-04-01", "season": "winter"},
    {"from": 870, "to": 990, "since": "2027-04-01", "season": "winter"},
    {"from": 120, "to": 420, "since": "2027-04-01", "season": "summer"},
    {"from": 690, "to": 870, "since": "2027-04-01", "season": "summer"},
]
# Contract periods (meta.contract, S-12.1): Base, then HP/HC from October 2023 (12 kVA).
CONTRACT = [
    {"from": "2022-01-01", "offer": "edf-trv-base", "kva": 12},
    {"from": "2023-10-01", "offer": "edf-trv-hphc", "kva": 12},
]


# #346: two rooms whose radiator sends nothing more to Intuis (no energy, temperature, half hours):
# - the kitchen, switched off on purpose (like the owner's living room): a wood stove heats it, the
#   meter sees nothing of it either; declared in STOPPED (meta.stopped_rooms, STOPPED_ROOMS_JSON);
# - the kids' bedroom, out of reach for a few days without explanation: the meter still sees it,
#   running on its last local setting (no schedule, no absence mode): the app warns after 48 h.
STOPPED_ROOM = ("r-cuisine", date(2025, 10, 14))
STOPPED = [{"room": "r-cuisine", "from": "2025-10-14", "reason": "poele", "label": "chauffée par un poêle à bois"}]
# #366: the wood bought for that stove (meta.wood, WOOD_JSON): fictitious, in the usual range
WOOD = {
    "purchases": [
        {"day": "2025-09-27", "steres": 0.5, "species": "chene", "moisture": 20, "price": 55},
        {"day": "2026-01-24", "steres": 0.25, "species": "hetre", "moisture": 25, "price": 30},
        {"day": "2026-06-13", "steres": 1, "species": "melange", "moisture": 18, "price": 95},
    ],
    "efficiency": 70,
}
OFFLINE_ROOM = ("r-ch2", date(2026, 11, 5))
OFFLINE_EXTRA = 1.5
# #337: a cold spell in January 2026 (°C below the drawn mean), applied after the draws.
COLD_SPELL = (date(2026, 1, 5), date(2026, 1, 18), 4.0)
# #337: the parents' bedroom asked for 1 °C more for six weeks of the 2025-2026 winter (≈ +7 %).
WARMER = ("r-ch1", date(2025, 12, 20), date(2026, 1, 31), 1.0)


# #280: the home cut off (every radiator out of reach): hours before the two restarts of the gateway
# (power cuts) and two evenings without Internet (no restart); sources failed some nights.
CUT_HOURS = ((80, (1, 2)), (26, (13,)), (47, (8,)), (9, (19, 20, 21)))  # (days before today, hours)
SUN_SEED = 4520
FORECAST_SEED = 799  # #799: the forecast of the days to come, its own stream
WIND_SEED = 222  # S-3.12: wind and rain stream of the demo (one where the rain shows no chance effect)
FAILED_NIGHTS = ((12, ["linky"]), (33, ["netatmo"]))


def _wind_day(rnd: random.Random, d: date, tmean: float, ratio: float | None) -> list:
    """S-3.12 (#221): mean wind (km/h) and gust. Windier in winter; on heating days, the heating
    above (below) what the cold explains comes with more (less) wind: the effect the app finds."""
    cold = max(0.0, 15 - tmean) / 15
    mean = 11 + 6 * cold + rnd.gauss(0, 3.5)
    if ratio is not None:
        mean += 160 * (ratio - 1)
    mean = max(1.5, mean)
    return [round(mean, 1), round(mean * rnd.uniform(1.6, 2.3))]


def _station_v16(store: Store, today: date, start: date) -> None:
    """S-11.4 (#220): pressure of the main module (every day) and, the opt-in being on in the demo,
    its noisy hours per day over the last year (evenings, more at weekends)."""
    rnd = random.Random(220)
    p = 1016.0
    d = start
    while d < today:
        p = 1016 + 0.82 * (p - 1016) + rnd.gauss(0, 4.2)
        lo, hi = p - rnd.uniform(1, 4), p + rnd.uniform(1, 4)
        store.put("station", "pressure", "m0", d.isoformat(), [round(p, 1), round(lo, 1), round(hi, 1), None])
        if (today - d).days <= 365:
            weekend = d.weekday() >= 5
            loud = rnd.choice((0, 1, 1, 2, 2, 3)) + (rnd.choice((1, 2, 3)) if weekend else 0)
            store.put("station", "noise", "m0", d.isoformat(), {"n": 24, "loud": loud})
        d += timedelta(days=1)
    pressure_trends(store, "m0")
    assert NOISY_ABOVE  # the demo counts hours above the same threshold as the collection


# #1197: two hot spells of the demo, for « Pièces trop chaudes l'été »: (first day, last day, °C added
# outdoors at the peak, °C reached above the usual temperature by each room, day and night). The
# children's bedroom, under the roof, heats up most and stays hot at night. No radiator runs on these
# days (mean outdoors above 17 °C) and the energy is drawn before: no consumption figure moves.
HEAT_SPELLS = (
    (date(2025, 8, 9), date(2025, 8, 13), 7.0, {"m0": (6.8, 5.6), "m2": (9.6, 8.0)}),
    (date(2026, 7, 14), date(2026, 7, 25), 9.0, {"m0": (8.2, 7.2), "m2": (12.4, 10.0)}),
)
# The radiator probes follow the room where they are; a room without a module, the living room.
HEAT_ROOMS = {"r-salon": "m0", "r-cuisine": "m0", "r-ch1": "m0", "r-ch2": "m2", "r-sdb": "m0", "r-bureau": "m0"}
# #1197: the station's hours of the previous summer, so that the two summers can be compared.
LAST_SUMMER = (date(2025, 6, 1), date(2025, 9, 15))


def _last_summer(store: Store, before: date) -> None:
    """The hourly readings of LAST_SUMMER (only the days before the demo's usual hourly history)."""
    rnd = random.Random(1197)  # separate stream: the rest of the demo stays identical
    outdoor = store.doc("weather").get("outdoor", {})
    d = LAST_SUMMER[0]
    while d <= LAST_SUMMER[1] and d < before:
        if row := outdoor.get(d.isoformat()):
            tmin, tmax, tmean = row
            _station_hours(store, rnd, d, tmean, tmin, tmax)
        d += timedelta(days=1)


def _heat_spells(store: Store, before: date) -> None:
    """HEAT_SPELLS added to the outdoor temperature, the station (hours and days) and the radiator
    probes: a rise over two days, the peak, then a last day that cools. No random draw."""
    weather, station = store.doc("weather"), store.doc("station")
    for first, last, peak, rooms in HEAT_SPELLS:
        d = first
        while d <= last and d < before:
            day = d.isoformat()
            force = min(1.0, ((d - first).days + 1) / 3, ((last - d).days + 1) / 2)
            up = {"m1": (peak * force, peak * force)} | {k: (a * force, b * force) for k, (a, b) in rooms.items()}
            hourly = store.doc(f"{d.year}.station_h").get("hourly", {})
            for key, (by_day, by_night) in up.items():
                mean = (by_day * 16 + by_night * 8) / 24
                for h in range(24):
                    hour = f"{day}T{h:02d}"
                    if value := hourly.get(key, {}).get(hour):
                        rise = by_night if h < 6 or h >= 22 else by_day
                        row = [round(value[0] + rise, 1), *value[1:]]
                        store.put(f"{d.year}.station_h", "hourly", key, hour, row)
                if value := station.get("daily", {}).get(key, {}).get(day):
                    row = [round(value[0] + by_night, 1), round(value[1] + by_day, 1), round(value[2] + mean, 1)]
                    store.put("station", "daily", key, day, [*row, *value[3:]])
                for rid in (r for r, m in HEAT_ROOMS.items() if m == key):
                    if probe := store.doc(str(d.year)).get("temps", {}).get(rid, {}).get(day):
                        store.put(str(d.year), "temps", rid, day, [round(probe[0] + mean, 1), probe[1]])
            if value := weather.get("outdoor", {}).get(day):
                store.put("weather", "outdoor", day, None, [round(v + peak * force, 1) for v in value])
            d += timedelta(days=1)


# #467: a station module named « Grenier », put in the parents' bedroom some months ago and never
# linked to it: it follows the radiator probe of that room, 1.5 °C above (the probe sits against the
# radiator). The app proposes to link them.
ATTIC_KEY, ATTIC_ROOM, ATTIC_DAYS, ATTIC_ABOVE = "m4", "r-ch1", 120, 1.5


def _station_attic(store: Store, today: date) -> None:
    rnd = random.Random(467)  # separate stream: the rest of the demo stays identical
    first = today - timedelta(days=ATTIC_DAYS)
    d = first
    while d < today:
        probe = store.doc(str(d.year)).get("temps", {}).get(ATTIC_ROOM, {}).get(d.isoformat())
        if probe:
            tm = probe[0] + ATTIC_ABOVE + rnd.gauss(0, 0.12)
            hum = 50 + rnd.gauss(0, 3)
            row = [round(tm - 1.1, 1), round(tm + 1.3, 1), round(tm, 1), round(hum), round(820 + rnd.gauss(0, 90))]
            store.put("station", "daily", ATTIC_KEY, d.isoformat(), row)
            for h in range(24):
                night = h < 7 or h >= 22
                t = tm + (-0.5 if night else 0.35) + rnd.gauss(0, 0.2)
                co2 = 520 + KIDS_CO2[h] * 0.7 + rnd.gauss(0, 50)
                hour = f"{d.isoformat()}T{h:02d}"
                store.put(
                    f"{d.year}.station_h",
                    "hourly",
                    ATTIC_KEY,
                    hour,
                    [round(t, 1), round(hum + rnd.gauss(0, 2)), round(co2)],
                )
        d += timedelta(days=1)
    aggregate_days(store, ATTIC_KEY, True, first, today)


def is_lost(rid: str, d: date) -> bool:
    return any(a <= d <= b and (rooms is None or rid in rooms) for a, b, rooms in LOST) or is_offline(rid, d)


def is_offline(rid: str, d: date) -> bool:
    """Nothing reaches Intuis from this room's radiator that day (switched off or out of reach)."""
    return any(rid == r and d >= since for r, since in (OFFLINE_ROOM, STOPPED_ROOM))


def is_stopped(rid: str, d: date) -> bool:
    return rid == STOPPED_ROOM[0] and d >= STOPPED_ROOM[1]


def warmer(rid: str, d: date) -> float:
    """Setpoint raised (°C) that day in that room, 0 otherwise."""
    return WARMER[3] if rid == WARMER[0] and WARMER[1] <= d <= WARMER[2] else 0.0


KIDS_CO2 = [700, 780, 840, 890, 930, 960, 980, 900, 250, 80, 0, 0, 0, 0, 0, 0, 50, 80, 100, 120, 150, 300, 450, 600]


def _station_hours(store: Store, rnd: random.Random, d: date, tmean: float, tmin: float, tmax: float) -> None:
    """Hourly readings of the four station modules for one day (S-11): living room (m0),
    outdoor (m1), kids' bedroom (m2, CO₂ rising at night), cellar (m3, humid)."""
    cold = max(0.0, 15 - tmean) / 15  # windows stay closed when it is cold
    cellar_hum = 70 + 3 * cold + rnd.gauss(0, 1.5)
    for h in range(24):
        hour = f"{d.isoformat()}T{h:02d}"
        wave = -math.cos((h - 4) / 24 * 2 * math.pi)  # coldest around 4 h
        out_t = tmean + (tmax - tmin) / 2 * wave
        night = h < 7 or h >= 22
        salon_t = (18.6 if night else 20.2) - 0.6 * cold * night + rnd.gauss(0, 0.25)
        salon_co2 = 550 + (350 if 18 <= h <= 22 else 0) + 250 * cold + rnd.gauss(0, 60)
        kids_t = (18.8 if night else 19.6) - 0.5 * cold + rnd.gauss(0, 0.25)
        kids_co2 = 520 + KIDS_CO2[h] * (0.75 + 0.6 * cold) + rnd.gauss(0, 50)
        rows = {
            "m0": [salon_t, 48 + 4 * wave + rnd.gauss(0, 2), salon_co2],
            "m1": [out_t, min(98, 80 - 8 * wave + rnd.gauss(0, 4)), None],
            "m2": [kids_t, 52 + KIDS_CO2[h] / 100 + rnd.gauss(0, 2), kids_co2],
            "m3": [11 + 0.35 * tmean + rnd.gauss(0, 0.15), cellar_hum + rnd.gauss(0, 1), 470 + rnd.gauss(0, 25)],
        }
        if not local_exists(hour, PARIS):  # #532: skipped by the spring change (same draws above)
            continue
        for key, (t, hum, co2) in rows.items():
            value = [round(t, 1), round(hum), None if co2 is None else round(co2)]
            store.put(f"{d.year}.station_h", "hourly", key, hour, value)


def _curve_day(store: Store, rnd: random.Random, d: date, hours_wh: list[float], other: float, weekend: bool) -> float:
    """30-min Linky curve of one day (S-1.11): radiators and water heater as recorded by the
    hourly data, plus a ~250 W standby and the other usages shaped over the day so that the
    day adds up to `other` Wh. Returns the day total (Wh), used as the Linky daily value."""
    shape = OTHER_WEEKEND if weekend else OTHER_WEEKDAY
    standby = [250 + rnd.gauss(0, 12) for _ in range(48)]  # fridge cycling, box, VMC
    rest = max(0.0, other - sum(standby) / 2)
    scale = rest / (sum(shape) / 2)
    total = 0.0
    for i in range(48):
        watts = standby[i] + shape[i] * scale * rnd.uniform(0.8, 1.2)
        wh = round(watts / 2 + hours_wh[i // 2] / 2, 1)
        store.put(f"{d.year}.linky30", "curve", f"{d.isoformat()}T{i // 2:02d}:{30 * (i % 2):02d}", None, wh)
        total += wh
    return round(total, 1)


SHELLY_DAYS = 90
# S-1.17: Shelly plugs of the demo (name, model, mean W, washing cycles): the fridge and the
# freezer run around the clock; the washing machine runs ~1 kWh cycles 3 or 4 times a week;
# the TV box plug only gives its instantaneous power (not usable without a hub).
SHELLY_PLUGS = [
    ("p0", "Réfrigérateur", "SNPL-00112EU", 38.0),
    ("p1", "Congélateur", "SNPL-00112EU", 31.0),
    ("p2", "Lave-linge", "SHPLG-S", 0.0),
    ("p3", "Box TV", "SNPL-00112EU", None),
]
# S-1.30 (#279): a Shelly EM Gen3 with two clamps (water heater circuit, kitchen), one series per
# channel. Last 30 days only (installed recently).
CLAMP_DAYS = 30


def _plan_room(pid: str, name: str, box: tuple[int, int, int, int], room: str = "", module: str = "") -> dict:
    x, y, w, h = box
    links = {**({"room": room} if room else {}), **({"module": module} if module else {})}
    return {"id": pid, "name": name, "x": x, "y": y, "w": w, "h": h, **links}


def _plan_device(pid: str, kind: str, ref: str, x: int, y: int) -> dict:
    return {"id": pid, "kind": kind, "ref": ref, "x": x, "y": y}


def _breaker(label: str, amps: int, use: str, room: str = "", off: bool = False) -> dict:
    return {"label": label, "amps": amps, "use": use, "room": room, "off": off}


# #1054: the electrical panel of the demo house (meta.electric_panel, secret ELECTRIC_PANEL_JSON),
# fictitious: one radiator circuit per heated room, all on (only a spare breaker is noted off).
ELECTRIC_PANEL = {
    "boards": [
        {
            "name": "Entrée",
            "rows": [
                {
                    "rcd": "AC",
                    "breakers": [
                        _breaker(f"Radiateur {name.lower()}", 16, "radiateur", rid)
                        for rid, name, category, _w, _t in ROOMS
                        if category == HEATING
                    ],
                },
                {
                    "rcd": "A",
                    "breakers": [
                        _breaker("Chauffe-eau", 20, "chauffe-eau", "r-ce"),
                        _breaker("Plaques", 32, "cuisson", "r-cuisine"),
                        _breaker("Lave-linge", 20, "electromenager"),
                        _breaker("Réserve", 16, "reserve", off=True),
                    ],
                },
            ],
        }
    ]
}


# #202: the plan of the demo house (meta.floor_plan, secret FLOOR_PLAN_JSON), fictitious: rectangles
# on a grid of 50 cm, the two default levels and the optional cellar (station module « Cave »).
FLOOR_PLAN = {
    "levels": [
        {
            "id": "cave",
            "rooms": [_plan_room("p1", "Cave", (0, 0, 10, 8), module="m3")],
            "devices": [_plan_device("a1", "station", "m3", 8, 1)],
        },
        {
            "id": "rdc",
            "rooms": [
                _plan_room("p2", "Salon", (0, 0, 12, 10), "r-salon", "m0"),
                _plan_room("p3", "Cuisine", (12, 0, 8, 6), "r-cuisine"),
                _plan_room("p4", "Cellier", (12, 6, 8, 4)),
            ],
            "devices": [
                _plan_device("a2", "radiateur", "r-salon", 0, 4),
                _plan_device("a3", "station", "m0", 6, 5),
                _plan_device("a4", "volet", "", 5, 9),
                _plan_device("a5", "radiateur", "r-cuisine", 19, 2),
                _plan_device("a6", "prise", "p0", 13, 1),
                _plan_device("a7", "prise", "p1", 14, 1),
                _plan_device("a8", "chauffe-eau", "r-ce", 18, 8),
                _plan_device("a9", "prise", "p2", 15, 8),
                _plan_device("a10", "compteur", "", 13, 9),
                _plan_device("a11", "station", "m1", 21, 4),
            ],
        },
        {
            "id": "etage",
            "rooms": [
                _plan_room("p5", "Chambre parentale", (0, 0, 8, 6), "r-ch1"),
                _plan_room("p6", "Chambre enfant", (8, 0, 6, 6), "r-ch2", "m2"),
                _plan_room("p7", "Salle de bain", (14, 0, 6, 4), "r-sdb"),
                _plan_room("p8", "Bureau", (0, 6, 8, 4), "r-bureau"),
                _plan_room("p9", "Palier", (8, 6, 12, 4)),
            ],
            "devices": [
                _plan_device("a12", "radiateur", "r-ch1", 0, 2),
                _plan_device("a13", "radiateur", "r-ch2", 13, 2),
                _plan_device("a14", "station", "m2", 9, 1),
                _plan_device("a15", "radiateur", "r-sdb", 19, 1),
                _plan_device("a16", "radiateur", "r-bureau", 0, 8),
                _plan_device("a17", "volet", "", 3, 0),
            ],
        },
    ]
}


def _shelly(store: Store, today: date) -> None:
    """Daily kWh of the demo Shelly plugs, last SHELLY_DAYS days (separate random stream)."""
    rnd = random.Random(158)
    start = today - timedelta(days=SHELLY_DAYS)
    for key, name, model, watts in SHELLY_PLUGS:
        store.put(
            "shelly",
            "plugs",
            key,
            None,
            {
                "name": name,
                "model": model,
                "gen": "G1" if model == "SHPLG-S" else "G2",
                "usable": watts is not None,
            },
        )
        if watts is None:
            continue
        total = 0.0
        d = start
        while d < today:
            if watts:
                cold = max(0.0, math.cos((d.timetuple().tm_yday - 200) / 365 * 2 * math.pi))
                wh = watts * 24 * (0.9 + 0.15 * (1 - cold)) * rnd.uniform(0.93, 1.07)
            else:
                wh = rnd.uniform(850, 1250) if rnd.random() < (0.6 if d.weekday() >= 5 else 0.4) else rnd.uniform(1, 3)
            store.put("shelly", "daily", key, d.isoformat(), round(wh, 1))
            total += wh
            d += timedelta(days=1)
        store.put("shelly", "until", key, None, today.isoformat())
        store.put("shelly", "last", key, None, {"ts": 0, "total": round(total, 2)})
    clamp = random.Random(279)  # separate stream
    base = {"model": "S1EM-001PCEU", "gen": "G3", "usable": True}
    store.put("shelly", "plugs", "p4", None, {**base, "name": "Tableau électrique", "channels": 2})
    for i, label in enumerate(("Tableau électrique · canal 1", "Tableau électrique · canal 2")):
        key = f"p4c{i}"
        channel = {**base, "parent": "p4", "channel": f"em1data:{i}", "name": label}
        store.put("shelly", "plugs", key, None, channel)
        total = 0.0
        for back in range(CLAMP_DAYS, 0, -1):
            d = today - timedelta(days=back)
            wh = clamp.uniform(3800, 5200) if i == 0 else clamp.uniform(1200, 2600)
            store.put("shelly", "daily", key, d.isoformat(), round(wh, 1))
            total += wh
        store.put("shelly", "until", key, None, today.isoformat())
        store.put("shelly", "last", key, None, {"ts": 0, "total": round(total, 2)})


MEROSS_DAYS = 90
# #703: Meross plugs of the demo (D105 b, « Électroménager »), generic names and made-up values,
# never a real name, model or hour. Written by the collection itself (meross.collect_async, A20),
# from a made-up account that answers in the form of meross_iot (controller/mixins/consumption.py:
# 21-45, as tests/test_meross.py): the dryer every day of the last MEROSS_DAYS; the dishwasher the
# same days but MEROSS_GAP (days before today) reported at 0 Wh by the cloud, as it does for a plug
# unplugged all day: the collection keeps none of them (absent, never 0, A22); the wine cellar's
# plug announces no daily history (a plug without metering): named, without any day.
MEROSS_PLUGS = [
    ("demo-meross-0", "Sèche-linge", (1800.0, 3200.0), 0.35),
    ("demo-meross-1", "Lave-vaisselle", (900.0, 1400.0), 0.55),
    ("demo-meross-2", "Cave à vin", None, 0.0),
]
MEROSS_GAP = (26, 20)  # days before today, both included: a week the cloud lost
TOGGLEX = "Appliance.Control.ToggleX"  # meross_iot/model/enums.py (switching only)


class _DemoMerossAccount:
    """A made-up Meross account (collector/meross_cloud.py `Cloud`): the INPUT of the collection, no
    network. Each plug answers its abilities, then its daily history up to the current day (which
    the collection leaves out, as the real answer has it)."""

    region = None

    def __init__(self, today: date) -> None:
        from .meross_cloud import ABILITY, CONSUMPTIONX

        rnd = random.Random(703)  # separate stream: the rest of the demo stays identical
        self.answers: dict[tuple[str, str], dict] = {}
        for uuid, _name, cycle, chance in MEROSS_PLUGS:
            if cycle is None:  # a plug that switches only: no daily history announced
                self.answers[(uuid, ABILITY)] = {"ability": {"Appliance.System.All": {}, TOGGLEX: {}}}
                continue
            self.answers[(uuid, ABILITY)] = {"ability": {"Appliance.System.All": {}, CONSUMPTIONX: {}}}
            rows = []
            for back in range(MEROSS_DAYS, -1, -1):
                d = today - timedelta(days=back)
                cycles = rnd.random() < chance * (1.3 if d.weekday() >= 5 else 1.0)
                wh = rnd.uniform(*cycle) if cycles else rnd.uniform(4.0, 12.0)  # a cycle, else standby
                if uuid == MEROSS_PLUGS[1][0] and MEROSS_GAP[1] <= back <= MEROSS_GAP[0]:
                    wh = 0  # the cloud's answer for a day it has not
                ts = int(datetime(d.year, d.month, d.day, 23, 59, tzinfo=PARIS).timestamp())
                rows.append({"date": d.isoformat(), "time": ts, "value": round(wh)})
            self.answers[(uuid, CONSUMPTIONX)] = {"consumptionx": rows}

    async def login(self) -> None:
        return None

    async def devices(self) -> list:
        from .meross_cloud import Device

        return [Device(uuid=u, name=n, online=True) for u, n, _c, _p in MEROSS_PLUGS]

    async def ask(self, device, namespace: str, payload: dict) -> dict:
        return self.answers[(device.uuid, namespace)]

    async def logout(self) -> None:
        return None

    def close(self) -> None:
        return None


def _meross(store: Store, today: date, sources: dict) -> None:
    """#703: the Meross plugs of the demo, written by the collection (meross.collect_async) from the
    made-up account, and the state of the source as the collection writes it (collector/__main__.py
    `_meross`: a credential hash, its first night, the last success and its note, counts only). The
    call meter and the values registered for the public log are left as they were: the demo is not
    a collection."""
    import asyncio

    from . import meross, redact
    from .budget import METER
    from .reglages import Sources

    calls, seconds, registered = dict(METER.calls), dict(METER.seconds), redact.registered()
    try:
        night = datetime(today.year, today.month, today.day, 4, 12, tzinfo=PARIS)
        counts = asyncio.run(meross.collect_async(store, _DemoMerossAccount(today), "Europe/Paris", night))
    finally:
        METER.calls, METER.seconds = calls, seconds
        redact.reset()
        redact.register(*registered)
    state = Sources(sources)
    state.now = f"{(today - timedelta(days=MEROSS_DAYS)).isoformat()}T04:12:00+00:00"  # its first night
    state.credential("meross", "demo@exemple.fr\nmot-de-passe-fictif")
    state.ok("meross")
    state.now = f"{today.isoformat()}T04:12:00+00:00"  # the hour of the demo's sources (`_sources`)
    state.ok("meross", meross.note(counts))
    sources.clear()
    sources.update(state.state)


ROOMSTATE_DAYS = 365
# Demo absence (mode « absence » on every radiator, contactor off): a week, a month and a half ago.
ABSENCE = (45, 39)  # days before today
# S-13.7 (#210): the radiators switch to the absence mode about 12 h after the last presence
# detected: the household left on the morning of the day before ABSENCE[0] (mode from 20 h) and
# came back at 17 h on the last day. The energy of the demo keeps whole days (ABSENCE).
AWAY_FROM_H = 20  # hour the mode started, the day before ABSENCE[0]
AWAY_BACK_H = 17  # hour of the return, on ABSENCE[1]
# A room alone in frost guard (not an absence of the home): the office, closed for a few days.
OFFICE_HG = (120, 117)


def away_mode(back: int, h: int) -> bool:
    """Whether the absence mode is on at hour `h` of the day `back` days before today."""
    if back == ABSENCE[0] + 1:
        return h >= AWAY_FROM_H
    if back == ABSENCE[1]:
        return h < AWAY_BACK_H
    return ABSENCE[1] < back <= ABSENCE[0]


def _room_states(store: Store, today: date) -> dict[date, list[int]]:
    """S-13.2: the hourly homestatus snapshots of the last 365 days, as the hourly workflow
    would have taken them (about 4 % of runs missed), aggregated by the real code. Returns the
    hours the office window was really open, for the Home Assistant sensor of the demo."""
    office: dict[date, list[int]] = {}
    rnd = random.Random(13)  # separate stream: the rest of the demo stays identical
    tz = ZoneInfo("Europe/Paris")
    heated = [r for r, _n, c, _w, _s in ROOMS if c == HEATING]
    mod_room = {f"m-{r}": r for r, *_ in ROOMS}
    rnd15 = random.Random(1520)  # v1.5 fields: separate stream, the rest of the demo stays identical
    snaps = []
    for back in range(ROOMSTATE_DAYS, 0, -1):
        d = today - timedelta(days=back)
        doy = d.timetuple().tm_yday
        cold = max(0.0, min(1.0, (15 - (11.5 - 8.5 * math.cos((doy - 20) / 365 * 2 * math.pi))) / 12))
        away = ABSENCE[1] <= back <= ABSENCE[0]
        weekend = d.weekday() >= 5
        long_open = rnd.random() < 0.07  # the office aired for a whole morning
        for h in range(24):
            if rnd.random() < 0.04:
                continue  # GitHub skipped the scheduled run
            rooms, modules = [], []
            for rid in heated:
                window = {
                    "r-ch1": h in (7, 8) and rnd.random() < 0.6,
                    "r-ch2": h == 8 and rnd.random() < 0.4,
                    "r-cuisine": h == 19 and rnd.random() < 0.25,
                    "r-bureau": long_open and 9 <= h <= 12 and not weekend,
                    "r-salon": h == 14 and rnd.random() < 0.05,
                }.get(rid, False)
                if rid == "r-bureau" and window:
                    office.setdefault(d, []).append(h)
                boost = not away and (
                    (rid == "r-sdb" and h == 7 and not weekend and rnd.random() < 0.5)
                    or (rid == "r-salon" and h == 20 and rnd.random() < 0.08)
                )
                manual = rid == "r-bureau" and weekend and h > 9
                mode = "away" if away_mode(back, h) else ("manual" if manual else "schedule")
                if rid == "r-bureau" and OFFICE_HG[1] <= back <= OFFICE_HG[0] and not away:
                    mode = "hg"
                rooms.append(
                    {
                        "id": rid,
                        "open_window": window,
                        "boost_status": "enabled" if boost else "disabled",
                        "therm_setpoint_mode": mode,
                    }
                )
                p = HEAT_SHAPE[h] / 10 * cold * (0.3 if away else 1.0)
                heating = not window and rnd.random() < p
                offload = heating and cold > 0.75 and 18 <= h <= 20 and rnd.random() < 0.3
                modules.append(
                    {"id": f"m-{rid}"}  # an unreachable radiator reports no state (#346)
                    if is_offline(rid, d)
                    else {"id": f"m-{rid}", "radiator_state": "heating" if heating else "idle", "offload": offload}
                )
            modules.append({"id": "m-r-ce", "contactor_mode": "off" if away else "auto"})
            ts = int(datetime(d.year, d.month, d.day, h, 23, tzinfo=tz).timestamp())
            _v15_snapshot(rnd15, back, h, ts, rooms, modules, away)
            snaps.append(snapshot({"body": {"home": {"rooms": rooms, "modules": modules}}}, ts, calls=2))
    merge_snapshots(store, snaps, "Europe/Paris", mod_room, today=today.isoformat())
    return office


# v1.5 (#214, #218, #276, #278): the kids' bedroom radiator lost its radio link for a day, three
# weeks ago (OFFLINE_BACK); the gateway restarted after two power cuts (BOOTS_BACK, local time);
# rooms anticipate the morning schedule and lower the setpoint at night.
OFFLINE_BACK = 21
BOOTS_BACK = ((80, 3, 12), (26, 14, 7))  # (days before today, hour, minute) of each restart
GATEWAY_SINCE = 400  # days: the gateway runs since then (first start)
TEMPO_FILE = Path(__file__).resolve().parent.parent / "web" / "public" / "tarifs" / "tempo_jours.json"
TEMPO_NAMES = {1: "blue", 2: "white", 3: "red"}


def _tempo_days() -> dict[str, int]:
    try:
        return {k: v for k, v in json.loads(TEMPO_FILE.read_text()).items() if v in TEMPO_NAMES}
    except (OSError, ValueError):
        return {}


_TEMPO = _tempo_days()


def _v15_snapshot(rnd: random.Random, back: int, h: int, ts: int, rooms: list, modules: list, away: bool) -> None:
    """Fields the v1.5 snapshots keep, added to the demo snapshot of hour h, `back` days ago."""
    for r in rooms:
        r["anticipating"] = not away and h in (5, 6) and r["id"] in ("r-salon", "r-sdb", "r-ch2") and rnd.random() < 0.8
        r["lowering"] = not away and (h >= 22 or h < 5) and r["id"] != "r-sdb"
    day = datetime.fromtimestamp(ts, ZoneInfo("Europe/Paris")).date()
    silent = {f"m-{r}" for r, _since in (OFFLINE_ROOM, STOPPED_ROOM) if is_offline(r, day)}
    for m in modules:
        m["reachable"] = not (m["id"] == "m-r-ch2" and back == OFFLINE_BACK) and m["id"] not in silent
    start = GATEWAY_SINCE
    boot_ts = None
    for b_back, b_h, b_m in BOOTS_BACK:
        if back < b_back or (back == b_back and h > b_h):
            start, boot_ts = b_back, (b_h, b_m)
    d = datetime.fromtimestamp(ts, ZoneInfo("Europe/Paris"))
    origin = (d - timedelta(days=start - back)).replace(hour=0, minute=0)
    if boot_ts:
        origin = origin.replace(hour=boot_ts[0], minute=boot_ts[1])
    tempo_day = (d - timedelta(hours=6)).date().isoformat()
    color = TEMPO_NAMES.get(_TEMPO.get(tempo_day, 1), "blue")
    if back == 33:
        color = "white"  # one day where the gateway disagrees with api-couleur-tempo.fr (if blue there)
    modules.append(
        {
            "id": "m-gw",
            "type": "NMG",
            "uptime": int(ts - origin.timestamp()),
            "wifi_strength": round(58 + 6 * rnd.random() + (14 if back in (12, 13) else 0)),
            "therm_setpoint_day_color_type": color,
        }
    )


def _devices(store: Store, today: date) -> None:
    """v1.5 nightly reads of the last 60 nights, through the real code (#214, #216): radiator
    firmware updated 18 days ago, the kids' bedroom radiator silent 3 weeks ago; station health
    (#215): the outdoor module's battery runs low."""
    tz = ZoneInfo("Europe/Paris")
    rnd = random.Random(2150)  # separate stream
    mod_room = {f"m-{r}": r for r, *_ in ROOMS}
    types = {r: ("NMW" if c == WATER_HEATER else "NMH") for r, _n, c, _w, _s in ROOMS}
    setup = int(datetime(2021, 11, 15, 10, tzinfo=tz).timestamp())
    homesdata = {
        "body": {
            "homes": [
                {
                    "id": "demo",
                    "modules": [{"id": "m-gw", "type": "NMG", "setup_date": setup}]
                    + [{"id": f"m-{r}", "type": t, "setup_date": setup + 3600} for r, t in types.items()],
                }
            ]
        }
    }
    for back in range(60, 0, -1):
        d = today - timedelta(days=back)
        now = datetime(d.year, d.month, d.day, 5, 12, tzinfo=tz).timestamp()
        mods = [
            {
                "id": f"m-{r}",
                "type": t,
                "reachable": not (r == "r-ch2" and back == OFFLINE_BACK) and not is_offline(r, d),
                "firmware_revision": 104 if back > 18 else 106,
                "last_seen": int(now) - 600,
            }
            for r, t in types.items()
        ]
        rooms_: list = []
        gw_mods: list = []
        _v15_snapshot(random.Random(back), back, 5, int(now), rooms_, gw_mods, False)
        gw = {**gw_mods[0], "firmware_revision": 312 if back > 45 else 318}
        collect_status(store, homesdata, {"body": {"home": {"modules": [gw, *mods]}}}, "Europe/Paris", mod_room, now)
    # Station health: m0 main (Wi-Fi), m1 outdoor (battery running low), m2 / m3 indoor modules.
    for back in range(90, 0, -1):
        day = (today - timedelta(days=back)).isoformat()
        store.put("station", "health", "m0", day, [None, 52 + rnd.randint(0, 6), 1])
        store.put("station", "health", "m1", day, [max(9, 34 - (90 - back) // 3), 74 + rnd.randint(0, 8), 1])
        store.put("station", "health", "m2", day, [88 - (90 - back) // 15, 66 + rnd.randint(0, 6), 1])
        store.put("station", "health", "m3", day, [71 - (90 - back) // 15, 81 + rnd.randint(0, 6), int(back != 40)])
    station = (("m0", "NAMain", "181"), ("m1", "NAModule1", "50"), ("m2", "NAModule4", "50"), ("m3", "NAModule4", "50"))
    for key, t, fw in station:
        store.put("devices", "modules", key, None, {"type": t, "fw": fw})
    store.put("devices", "firmware", "m0", None, [[(today - timedelta(days=52)).isoformat(), "178", "181"]])
    cut = sorted(f"{(today - timedelta(days=back)).isoformat()}T{h:02d}" for back, hours in CUT_HOURS for h in hours)
    store.put("devices", "gateway", "offline", None, cut)
    store.set_top(
        "devices",
        "failures",
        {(today - timedelta(days=b)).isoformat(): f for b, f in sorted(FAILED_NIGHTS, reverse=True)},
    )


# Intuis's view of the contract (#278): set to Base 9 kVA in the Intuis app while the shared contract
# says HP/HC 12 kVA: the demo shows the warning.
INTUIS_CONTRACT = {"tariff": "edf", "tariff_option": "base", "price_type": "base", "power_unit": "kva", "kva": 9.0}


def _linky_v15(store: Store, today: date) -> None:
    """#219: time of each daily peak; #277: index per rate period (HP / HC) over the last 120 days,
    with one day where the index disagrees with the daily total (shown by the quality view)."""
    rnd = random.Random(2190)  # separate stream
    linky = store.doc("linky")
    for day in sorted(linky.get("pmax", {})):
        h = rnd.choice([7, 7, 8, 12, 19, 19, 19, 20, 20, 21])
        store.put("linky", "pmax_at", day, None, f"{h:02d}:{rnd.randint(0, 59):02d}")
    hp, hc = 41_250_000.0, 28_730_000.0
    daily = linky.get("daily", {})
    for back in range(120, 0, -1):
        d = (today - timedelta(days=back)).isoformat()
        if d not in daily:
            continue
        total = daily[d] * (1.035 if back == 15 else 1.0)
        share = 0.36 + rnd.uniform(-0.03, 0.03)
        hc += total * share
        hp += total * (1 - share)
        read = (today - timedelta(days=back - 1)).isoformat()  # read at the start of the next day
        store.put("linky", "index", "distributeur.hch", read, round(hc))
        store.put("linky", "index", "distributeur.hph", read, round(hp))
    store.set_top("linky", "index_status", 200)


ROOM30_DAYS = 42
HC_SLOTS = set(range(0, 12)) | {44, 45, 46, 47}  # heures creuses 22 h → 6 h


AWAY_SETPOINT = 16.0  # requested temperature of the absence mode (S-13.7)


def _plan(rid: str, d: date):
    """S-4.13 (#211): the weekly schedule of a room in the demo (comfort half hours) and how fast
    its temperature follows the setpoint. Most rooms: comfort 7 h → 22 h, a warm-up in peak hours
    just after the off-peak ones (the tool suggests starting earlier); the bathroom: a short
    morning slot from 6 h it never quite reaches; the office: weekdays 8 h → 18 h, slow to warm."""
    weekend = d.weekday() >= 5
    if rid == "r-sdb":
        return (lambda i: 12 <= i < 16 or 36 <= i < 44), 0.3
    if rid == "r-bureau":
        return (lambda i: not weekend and 16 <= i < 36), 0.18
    return (lambda i: 14 <= i < 44), 0.35


# #804: how fast each room cools once its radiator stops: its time constant, in hours (the room
# loses 10 / TAU °C per hour when it is 10 °C warmer than outdoors). Fictitious, and different on
# purpose: the parents' bedroom (north wall) loses nearly three times as fast as the living room.
COOLING_TAU = {"r-salon": 60.0, "r-cuisine": 40.0, "r-ch1": 22.0, "r-ch2": 36.0, "r-sdb": 28.0, "r-bureau": 45.0}
COOLING_FROM = 0.5  # °C above the setpoint: the radiator stops and the room cools on its own
RELAUNCH_SLOTS = 4  # half hours of the warm-up that follows, heavier by what the night saved


def night_outdoor(outdoor: dict, d: date, slot: int) -> float | None:
    """#804: the outdoor temperature of a half hour, from the daily figures the app has: the mean of
    the evening's day and the minimum of the next morning's, halved (web/src/cooling.ts reads the
    same two figures: the demo's rooms cool towards the temperature the app computes with)."""
    evening = d if slot >= 24 else d - timedelta(days=1)
    a = outdoor.get(evening.isoformat())
    b = outdoor.get((evening + timedelta(days=1)).isoformat())
    if not a or not b:
        return None
    return (a[2] + b[0]) / 2


# #469: the kitchen's wood stove burns some evenings; the two bedrooms next to it warm up while their
# radiators stop (warmer than the setpoint), as the owner reports it: +1 to +2 °C between about 19 h
# and 23 h. Fictitious: lit more often the colder the day (°C, daily mean outdoors), never above 15.
STOVE_NEIGHBOURS = ("r-ch1", "r-ch2")
STOVE_ODDS = ((11.0, 0.8), (13.0, 0.5), (15.0, 0.2))
STOVE_RISE = (1.0, 2.0)  # °C over the burn, per neighbour


def stove_evenings(store: Store, today: date) -> dict[date, tuple[int, int, dict[str, float]]]:
    """#469: the demo's fires: day -> (first half hour, half hours of burn, rise per neighbour)."""
    rnd = random.Random(4690)  # separate stream: the rest of the demo stays identical
    outdoor = store.doc("weather").get("outdoor", {})
    out = {}
    for back in range(ROOM30_DAYS, 0, -1):
        d = today - timedelta(days=back)
        mean = outdoor.get(d.isoformat(), [None, None, 99.0])[2]
        odds = next((p for t, p in STOVE_ODDS if mean < t), 0.0)
        lit, late, burn = rnd.random(), rnd.randint(0, 2), rnd.randint(6, 9)
        rises = [rnd.uniform(*STOVE_RISE) for _ in STOVE_NEIGHBOURS]
        if lit < odds and not is_offline(STOVE_NEIGHBOURS[0], d) and d >= STOPPED_ROOM[1]:
            dusk = max(37, evening_from(d, None, None, "Europe/Paris"))  # lit at dusk, from 18 h 30
            out[d] = (dusk + late, burn, dict(zip(STOVE_NEIGHBOURS, rises, strict=True)))
    return out


def stove_fires_of(store: Store, today: date) -> dict:
    """#469: the fires the collection reads in the demo (collector/stove.py, as at night)."""
    from .stove import detect_fires, room30_of

    stopped = {s["room"] for s in STOPPED}
    candidates = [r for r, _n, c, _w, _sp in ROOMS if c == HEATING and r not in stopped]
    outdoor = store.doc("weather").get("outdoor", {})
    return detect_fires(room30_of(store), candidates, outdoor, None, None, "Europe/Paris")


def _keep_day(hp: list[float], hc: list[float], day_wh: float) -> None:
    """#532: a fire evening stops the radiator for a few half hours, but the demo's day (and its
    hours, tariffs, Linky) is drawn before the fires: the energy of the stopped half hours goes to
    the other heated half hours of the day, so that they still add up to the day (as Intuis's do)."""
    left = sum(hp) + sum(hc)
    if left <= 0 or day_wh <= 0:
        return
    scale = day_wh / left
    for col in (hp, hc):
        for i, wh in enumerate(col):
            col[i] = wh * scale


def _room30(store: Store, today: date, office: dict[date, list[int]]) -> None:
    """S-1.26: six weeks of per-room half hours, consistent with the hourly energy of the demo:
    each hour split in two, HP / HC by the clock, a setpoint lowered by 2 °C at night, the measured
    temperature following it with some lag, and sharp drops when a window is opened (the office
    mornings of the room-state snapshots, the parents' bedroom aired at 7 h some days). #804: when
    the setpoint goes down the radiator stops (0 Wh) and the room cools on its own towards the
    outdoor temperature, at its time constant (COOLING_TAU), until it meets the new setpoint; what
    the night did not burn weighs on the warm-up that follows."""
    rnd = random.Random(2630)  # separate stream: the rest of the demo stays identical
    fires = stove_evenings(store, today)
    outdoor = store.doc("weather").get("outdoor", {})
    state: dict[str, float] = {}  # #804: the temperature carries over midnight (a night is one fall)
    cooling: set[str] = set()
    for back in range(ROOM30_DAYS, 0, -1):
        d = today - timedelta(days=back)
        day = d.isoformat()
        aired = rnd.random() < 0.5
        for rid, _name, _cat, _w, setpoint in ROOMS:
            hours = store.doc(f"{d.year}.hourly").get("hourly", {}).get(rid, {})
            hp, hc = [0.0] * 48, [0.0] * 48
            draws = [rnd.uniform(0.7, 1.3) for _ in range(48)]
            for i in range(48):
                # #532: the two halves of an hour add up to the hour (same draws as before)
                pair = draws[i - i % 2] + draws[i - i % 2 + 1]
                wh = hours.get(f"{day}T{i // 2:02d}", 0.0) * draws[i] / pair
                (hc if i in HC_SLOTS else hp)[i] = wh
            t: list[float | None] = [None] * 48
            sp: list[float | None] = [None] * 48
            drawn = (list(hp), list(hc))
            burning: set[int] = set()  # half hours a fire keeps the radiator off
            owed, relaunch = 0.0, 0  # #804: Wh the cooling room did not burn, half hours left to burn them
            if setpoint is not None:
                open_slots = set()
                if rid == "r-bureau":
                    open_slots = {h * 2 + k for h in office.get(d, []) for k in (0, 1)}
                elif rid == "r-ch1" and aired:
                    open_slots = {14, 15}
                cur = state.get(rid, setpoint - 1.5)
                comfort, inertia = _plan(rid, d)
                fire = fires.get(d) if rid in STOVE_NEIGHBOURS else None
                for i in range(48):
                    sp[i] = AWAY_SETPOINT if away_mode(back, i // 2) else (setpoint if comfort(i) else setpoint - 2)
                    if i in open_slots:
                        cur -= rnd.uniform(1.2, 2.0)  # cold air: a fast fall the radiator cannot hold
                        t[i] = cur
                        continue
                    noise = rnd.gauss(0, 0.08)  # the same draws, fire or not
                    if fire and fire[0] <= i < fire[0] + fire[1]:
                        cur += fire[2][rid] / fire[1] + noise / 4  # the stove's heat through the wall
                        hp[i] = hc[i] = 0.0  # warmer than asked: the radiator stops
                        burning.add(i)
                    elif fire and i >= fire[0] and cur > sp[i]:
                        cur += (sp[i] - cur) * 0.08 + noise / 4  # cooling slowly, the radiator still off
                        hp[i] = hc[i] = 0.0
                        burning.add(i)
                    else:
                        out = night_outdoor(outdoor, d, i)
                        if cur - sp[i] > COOLING_FROM and out is not None:
                            cooling.add(rid)  # #804: the setpoint went down, the radiator stops
                        elif cur <= sp[i]:
                            cooling.discard(rid)
                        if rid in cooling and out is not None:
                            # the room alone: it loses (indoors - outdoors) / TAU per hour; the noise
                            # is the probe's, it does not add up from one half hour to the next
                            cur -= (cur - out) / COOLING_TAU[rid] / 2
                            owed += hp[i] + hc[i]
                            relaunch = RELAUNCH_SLOTS
                            hp[i] = hc[i] = 0.0
                            t[i] = cur + noise / 2
                            continue
                        if relaunch:
                            # what the night did not burn is burnt to warm the room up again
                            (hc if i in HC_SLOTS else hp)[i] += owed / relaunch
                            owed -= owed / relaunch
                            relaunch -= 1
                        cur += (sp[i] - cur) * inertia + noise
                    t[i] = cur
                state[rid] = cur
            if not sum(hp) + sum(hc):
                # #804: a room that cooled the whole day (the first day of an absence) keeps the
                # half hours drawn: the day's energy has to be somewhere (the audit adds them up)
                hp, hc = ([0.0 if i in burning else wh for i, wh in enumerate(col)] for col in drawn)
            _keep_day(hp, hc, sum(hours.get(f"{day}T{h:02d}", 0.0) for h in range(24)))
            if not is_offline(rid, d):  # random draws above stay the same
                room30.merge_day(store, rid, day, room30.to_days_from_columns(hp, hc, t, sp))


def _tariffs(store: Store, days: list[tuple[str, str, float]]) -> None:
    """#1041: the peak / off-peak records follow the half hours, the demo's one source of that split
    (« Mes plannings » reads the half hours, « Usages » the records). A day with half hours takes its
    own split; an older day, the room's share over all its half hours; a room without any, the share
    of the other heating rooms (the water heater has its own)."""
    split: dict[str, dict[str, tuple[float, float]]] = {}
    for year in sorted({day[:4] for _rid, day, _wh in days}):
        for rid, by_day in store.doc(room30.doc_name(year)).get("rooms", {}).items():
            for day, cols in by_day.items():
                hp, hc = (sum(v or 0 for v in room30.unpack(c)) for c in cols[:2])
                if hp + hc:
                    split.setdefault(rid, {})[day] = (hp, hc)

    def share(values) -> float:
        hp, hc = (sum(column) for column in zip(*values, strict=True))
        return hc / (hp + hc)

    if not any(rid in split for rid, _n, cat, _w, _sp in ROOMS if cat == HEATING):
        return  # #1064: no half hours at all (a date before they exist): nothing to take a split from
    rooms = {rid: share(by_day.values()) for rid, by_day in split.items()}
    heating = share([v for rid, _n, cat, _w, _sp in ROOMS if cat == HEATING for v in split.get(rid, {}).values()])
    for rid, day, wh in days:
        own = split.get(rid, {}).get(day)
        hc_share = share([own]) if own else rooms.get(rid, heating)
        record = [0.0, round(wh * (1 - hc_share), 1), round(wh * hc_share, 1)]
        store.put(day[:4], "tariffs", rid, day, record)


HA_DAYS = 120


def _home_assistant(store: Store, today: date, office: dict[date, list[int]]) -> None:
    """S-1.18: what `import-ha` would make of a Home Assistant export: the office window contact
    (Zigbee) over 120 days, with the short airings the radiator cannot see, and a fridge plug
    and a bedroom probe as long-term statistics. Imported by the real code."""
    rnd = random.Random(18)  # separate stream
    tz = ZoneInfo("Europe/Paris")
    start = today - timedelta(days=HA_DAYS)
    attrs = {"device_class": "window", "friendly_name": "Fenêtre bureau"}
    states = [
        {
            "entity_id": "binary_sensor.fenetre_bureau",
            "state": "off",
            "last_changed": datetime(start.year, start.month, start.day, tzinfo=tz).isoformat(),
            "attributes": attrs,
        }
    ]

    def event(d: date, h: int, m: int, on: bool) -> None:
        states.append(
            {
                "state": "on" if on else "off",
                "last_changed": datetime(d.year, d.month, d.day, h, m, tzinfo=tz).isoformat(),
            }
        )

    for back in range(HA_DAYS, 0, -1):
        d = today - timedelta(days=back)
        hours = office.get(d, [])
        if hours:  # the radiator saw it too
            event(d, min(hours), rnd.randint(0, 10), True)
            event(d, max(hours), rnd.randint(40, 59), False)
        if rnd.random() < 0.15:  # a 40-minute airing on a mild day: no drop the radiator can see
            event(d, 13, 5, True)
            event(d, 13, 45, False)
    event(today, 0, 0, False)
    import_bytes(store, json.dumps([states]).encode(), "Europe/Paris")
    stats: dict[str, list[dict]] = {"sensor.prise_frigo_energy": [], "sensor.sonde_chambre_enfant": []}
    total = 820.0
    for back in range(HA_DAYS, 0, -1):
        d = today - timedelta(days=back)
        ms = int(datetime(d.year, d.month, d.day, tzinfo=tz).timestamp() * 1000)
        change = round(rnd.uniform(0.9, 1.3), 3)
        total += change
        stats["sensor.prise_frigo_energy"].append({"start": ms, "sum": round(total, 3), "change": change})
        mean = 19.2 + rnd.gauss(0, 0.5)
        stats["sensor.sonde_chambre_enfant"].append(
            {"start": ms, "mean": round(mean, 2), "min": round(mean - 1.3, 2), "max": round(mean + 1.1, 2)}
        )
    doc = {"units": {"sensor.prise_frigo_energy": "kWh", "sensor.sonde_chambre_enfant": "°C"}, "statistics": stats}
    import_bytes(store, json.dumps(doc).encode(), "Europe/Paris")


def _volets(store: Store, today: date) -> None:
    """#200: three fictitious Wiser shutters read by a NAS, the last 120 days. Through the same
    aggregation as the real journals (collector/volets.py). A few days without any journal (NAS
    off), a few hours without readings (hub unreachable), and a failure reported alone."""
    from .volets import Journal, merge

    rnd = random.Random(200)  # separate stream: the rest of the demo stays identical
    tz = ZoneInfo("Europe/Paris")
    names = {"1": "Salon", "2": "Chambre parentale", "3": "Bureau"}
    state = {"1": 0, "2": 0, "3": 0}
    for back in range(120, 0, -1):
        d = today - timedelta(days=back)
        if back in (41, 42, 43):  # NAS off: nothing received, the days stay unknown
            continue
        if back == 40:
            merge(store, None, d.isoformat(), "aucun_releve", "Europe/Paris")
            continue
        j = Journal(d.isoformat(), names=dict(names))

        def ev(minute: int, sid: str, lift: int, src: str, day: date = d, journal: Journal = j) -> None:
            t = datetime(day.year, day.month, day.day, minute // 60, minute % 60, tzinfo=tz)
            journal.events.append((int(t.timestamp()), sid, lift, "Stopped", src))
            state[sid] = lift

        for sid in names:
            ev(5, sid, state[sid], "Other")
        doy = d.timetuple().tm_yday
        dusk = int(17.8 * 60 + 110 * math.sin((doy - 80) / 365 * 2 * math.pi))  # sunset, roughly
        ev(7 * 60 + 30 + rnd.randint(-5, 25), "1", 100, "FromSchedule")
        ev(dusk + rnd.randint(-5, 10), "1", 0, "FromSchedule")
        ev(7 * 60 + 50 + rnd.randint(0, 60), "2", 100, "FromManualControl")
        # bedroom: closed by hand, often after 22 h, forgotten one evening in eight
        if rnd.random() > 0.125:
            ev(20 * 60 + 30 + rnd.randint(0, 180), "2", 0, "FromManualControl")
        ev(8 * 60 + 15 + rnd.randint(0, 40), "3", 60, "FromManualControl")
        if rnd.random() > 0.3:
            ev(dusk + rnd.randint(30, 120), "3", 0, "FromManualControl")
        if back == 9:  # hub unreachable for three hours
            j.cov = [0 if 13 <= h < 16 else 6 for h in range(24)]
            j.failed, j.errors = 18, ["hub_injoignable"]
        else:
            j.cov = [6] * 24
        merge(store, j, d.isoformat(), None, "Europe/Paris")


def _sources(today: date) -> dict:
    """State of the sources (S-1.7, S-1.12) as the settings screen shows it."""
    ok = f"{today.isoformat()}T04:12:00+00:00"
    linky_since = date(today.year - 1, 3, 2)
    return {
        "intuis": {"ok": ok},
        "open-meteo": {"ok": ok},
        "netatmo": {"ok": ok, "since": "2023-11-20", "note": "pile faible : 1 module"},
        "linky": {
            "ok": ok,
            "since": linky_since.isoformat(),
            "expires": linky_since.replace(year=linky_since.year + 3).isoformat(),
            "expires_estimated": True,
        },
        "linky-30min": {"ok": ok},
        "shelly": {
            "ok": ok,
            "since": (today - timedelta(days=SHELLY_DAYS)).isoformat(),
            "note": "1 prise sans compteur d'énergie : non exploitable sans hub",
        },
        "releve-horaire": {"ok": ok, "note": "161 relevés sur 168 heures (7 derniers jours)"},
        "appareils": {
            "ok": ok,
            "note": "8 modules, 2 modules injoignables, 0 mise à jour de firmware détectée, "
            "passerelle redémarrée 0 fois (7 j)",
        },
        "ia": {"ok": ok},
    }


# #204 + #356: a fictitious location (no real home: a point in a field, rounded to ≈ 1 km) and
# two garden-shed roofs, with a production profile computed here (no PVGIS call): sun height
# from the date and the hour, a clear-sky model and a cloudiness drawn per day.
SOLAR_LOCATION = {
    "v": 1,
    "lat": 46.0,
    "lon": 4.5,
    "precision": 2,
    "commune": "Commune d'exemple",
    "roofs": [
        {"name": "Abri 6 × 4 m", "azimuth": 160, "tilt": 15, "kwc": 3.6, "loss": 14},
        {"name": "Abri 3 × 3 m", "azimuth": 220, "tilt": 15, "kwc": 1.3, "loss": 16},
    ],
}


def _solar_hours(rnd: random.Random, roof: dict, year: int = 2023) -> dict[str, list[float]]:
    lat, lon = math.radians(SOLAR_LOCATION["lat"]), SOLAR_LOCATION["lon"]
    tilt, az = math.radians(roof["tilt"]), math.radians(roof["azimuth"])
    keep = 1 - roof["loss"] / 100
    out: dict[str, list[float]] = {}
    d = date(year, 1, 1)
    while d.year == year:
        doy = d.timetuple().tm_yday
        decl = math.radians(23.44) * math.sin(2 * math.pi * (284 + doy) / 365)
        clouds = min(1.0, max(0.15, rnd.betavariate(3, 1.2) + 0.1 * math.sin(2 * math.pi * (doy - 80) / 365)))
        row = []
        for h in range(24):
            solar_hour = h + 0.5 + lon / 15  # UTC hour → solar time
            ha = math.radians(15 * (solar_hour - 12))
            sin_el = math.sin(lat) * math.sin(decl) + math.cos(lat) * math.cos(decl) * math.cos(ha)
            if sin_el <= 0.02:
                row.append(0.0)
                continue
            el = math.asin(sin_el)
            sun_az = math.atan2(math.sin(ha), math.cos(ha) * math.sin(lat) - math.tan(decl) * math.cos(lat)) + math.pi
            cos_i = math.sin(el) * math.cos(tilt) + math.cos(el) * math.sin(tilt) * math.cos(sun_az - az)
            beam = 1050 * 0.72 ** (1 / sin_el) ** 0.678 * max(0.0, cos_i)
            diffuse = 120 * sin_el * (1 + math.cos(tilt)) / 2
            row.append(round(min(1000.0, (beam * clouds + diffuse) * keep), 1))
        out[d.strftime("%m-%d")] = row
        d += timedelta(days=1)
    return out


def _solar(store: Store, today: date) -> None:
    rnd = random.Random(356)  # separate stream: the rest of the demo stays identical
    store.replace(
        "solar",
        {
            "source": "demo",
            "database": "profil fictif de démonstration",
            "year": 2023,
            "fetched": today.isoformat(),
            "location": SOLAR_LOCATION,
            "roofs": [
                {"name": r["name"], "kwc": r["kwc"], "hours": _solar_hours(rnd, r)} for r in SOLAR_LOCATION["roofs"]
            ],
        },
    )


# The example of « Analyse IA » shown in the demo: it says the same as « Expliquer un mois » on
# the same data (tests/test_demo_publiee.py keeps the committed demo on this text).
EXAMPLE_INSIGHT = (
    "### Un mois un peu moins gourmand, surtout parce qu'il est plus doux\n"
    "Le chauffage a consommé un peu moins que l'an dernier à la même période : "
    "le mois a été plus doux, et les températures demandées n'ont pas changé.\n"
    "### Ce qui a compté\n"
    "- **Salon** : toujours la première pièce, mais en baisse.\n"
    "- **Chauffe-eau** : stable, il chauffe surtout la nuit en heures creuses.\n"
    "### À essayer\n"
    "- Baisser la consigne de la **salle de bain** hors des créneaux du matin.\n"
    "- Vérifier que le **bureau** reste en veille le week-end."
)


def generate(out_dir: Path, passphrase: str = "demo", start_year: int = 2022, today: date | None = None) -> list[str]:
    rnd = random.Random(42)
    rnd_hours = random.Random(11)  # separate stream: the rest of the demo stays identical
    # #988: compressed, read by every browser of the e2e; yearly files, the committed demo does not change
    store = Store(out_dir, passphrase, compress=True, monthly=False)
    today = today or datetime.now(ZoneInfo("Europe/Paris")).date()  # --today: the same demo another day
    d = date(start_year, 1, 1)
    hourly_from = today - timedelta(days=365)
    curve_from = today - timedelta(days=CURVE_DAYS)
    rnd_curve = random.Random(30)  # separate stream as well
    rnd_wind = random.Random(WIND_SEED)  # S-3.12: wind and rain, separate stream (the rest is unchanged)
    rnd_sun = random.Random(SUN_SEED)  # #452: daily radiation, separate stream (the rest is unchanged)
    tariffs_from = date(2025, 1, 1)
    # The house gets a little better each year (réglages, isolation).
    efficiency = {y: 1.0 - 0.05 * (y - start_year) for y in range(start_year, today.year + 1)}
    winter_noise: dict[int, float] = {}
    spread: dict[str, dict[str, float]] = {}  # estimated days: room -> day -> real Wh
    tariffed: list[tuple[str, str, float]] = []  # heating + water heater days with a tariff record
    while d < today:
        doy = d.timetuple().tm_yday
        # Outdoor temperature: seasonal curve + a different winter each year + daily weather.
        season_key = d.year if d.month >= 7 else d.year - 1
        winter_noise.setdefault(season_key, rnd.uniform(-1.8, 1.8))
        tmean = 11.5 - 8.5 * math.cos((doy - 20) / 365 * 2 * math.pi) + winter_noise[season_key] + rnd.gauss(0, 2.2)
        if COLD_SPELL[0] <= d <= COLD_SPELL[1]:
            tmean -= COLD_SPELL[2]
        tmin, tmax = tmean - rnd.uniform(2.5, 5), tmean + rnd.uniform(2.5, 6)
        store.put("weather", "outdoor", d.isoformat(), None, [round(tmin, 1), round(tmax, 1), round(tmean, 1)])
        store.put("weather", "indoor", d.isoformat(), None, round(19.6 + rnd.gauss(0, 0.4), 1))
        # Netatmo station: living room (main), kids' bedroom, cellar, outdoor
        cold = max(0.0, 15 - tmean) / 15
        for key, base, hum, co2 in (("m0", 19.8, 50, 750), ("m2", 19.0, 55, 950), ("m3", 11 + 0.35 * tmean, 72, 480)):
            tm = base + rnd.gauss(0, 0.4)
            c = co2 + 350 * cold + rnd.gauss(0, 120)
            store.put(
                "station",
                "daily",
                key,
                d.isoformat(),
                [round(tm - 1.2, 1), round(tm + 1.4, 1), round(tm, 1), round(hum + rnd.gauss(0, 4)), round(c)],
            )
        store.put(
            "station",
            "daily",
            "m1",
            d.isoformat(),
            [round(tmin, 1), round(tmax, 1), round(tmean, 1), round(78 - tmean + rnd.gauss(0, 6)), None],
        )
        if d >= hourly_from:
            _station_hours(store, rnd_hours, d, tmean, tmin, tmax)
        dju = max(0.0, 18 - tmean)
        weekend = d.weekday() >= 5
        day_total = 0.0
        heat_num = heat_den = 0.0  # S-3.12: heating drawn vs what the cold alone asks (wind of the demo)
        hours_wh = [0.0] * 24  # heating + water heater per hour, for the load curve
        for rid, _name, cat, weight, setpoint in ROOMS:
            if cat == WATER_HEATER:
                kwh = 3.4 + 0.09 * dju + (0.6 if weekend else 0) + rnd.gauss(0, 0.3)
            else:
                base = 0.42 * dju * weight * efficiency[d.year]
                if rid == "r-bureau" and weekend:
                    base *= 0.4
                kwh = base * rnd.uniform(0.85, 1.15) if dju > 1.5 else 0.0
                heat_num, heat_den = heat_num + kwh, heat_den + (base if dju > 1.5 else 0.0)
                kwh *= 1 + 0.07 * warmer(rid, d)  # about 7 % per °C asked in more
                if is_offline(rid, d):
                    kwh *= OFFLINE_EXTRA  # its last local setting, whatever the schedule or the absence
                elif ABSENCE[1] <= (today - d).days <= ABSENCE[0]:
                    kwh *= 0.15  # mode « absence » (S-13.4): radiators kept at a low setpoint
            wh = round(max(kwh, 0) * 1000, 1)
            seen = 0.0 if is_stopped(rid, d) else wh  # a stove heats the room: the meter sees nothing
            day_total += seen  # what the meter saw, whatever Intuis kept
            lost = is_lost(rid, d)  # random draws stay the same: the rest of the demo is unchanged
            if cat == HEATING and d in SUSPECT:
                wh = round(wh * SUSPECT[d], 1)
            if not lost and cat == HEATING and ESTIMATED[0] <= d <= ESTIMATED[1]:
                spread.setdefault(rid, {})[d.isoformat()] = wh
            if not lost:
                store.merge(rid, d.isoformat(), wh)
            if d >= tariffs_from and wh and not lost:
                tariffed.append((rid, d.isoformat(), wh))  # written once the half hours are drawn
            if setpoint is not None:
                measured = setpoint - (0.4 if dju > 12 else 0) + rnd.gauss(0, 0.3)
                if not lost:
                    sp = setpoint + warmer(rid, d)
                    store.put(str(d.year), "temps", rid, d.isoformat(), [round(measured + warmer(rid, d), 1), sp])
            if d >= hourly_from and wh:
                shape = WATER_SHAPE if cat == WATER_HEATER else HEAT_SHAPE
                s = sum(shape)
                drawn = {h: wh * w / s * rnd.uniform(0.8, 1.2) for h, w in enumerate(shape) if w}
                # #532: the hours of a day add up to the day (as Intuis's do), and the hour skipped
                # by the spring change does not exist; the same draws, the rest of the demo unchanged
                drawn = {h: v for h, v in drawn.items() if local_exists(f"{d.isoformat()}T{h:02d}", PARIS)}
                scale = wh / sum(drawn.values())
                for h, raw in drawn.items():
                    key = f"{d.isoformat()}T{h:02d}"
                    v = round(raw * scale, 1)
                    if not is_offline(rid, d):  # the meter sees it, Intuis does not
                        store.put(f"{d.year}.hourly", "hourly", rid, key, v)
                    if seen:
                        hours_wh[h] += v
        ratio = heat_num / heat_den if heat_den else None
        store.put("weather", "wind", d.isoformat(), None, _wind_day(rnd_wind, d, tmean, ratio))
        if rnd_wind.random() < 0.45:
            store.put("weather", "rain", d.isoformat(), None, round(rnd_wind.expovariate(1 / 4.5), 1))
        else:
            store.put("weather", "rain", d.isoformat(), None, 0.0)
        # #452: global radiation (MJ/m²): a clear-sky curve around 45° N (≈ 5 in December, ≈ 29 in
        # June) times a cloud factor of the day — fictitious, for « jours peu ensoleillés »
        clear = 17 + 12 * math.cos((doy - 172) / 365 * 2 * math.pi)
        store.put("weather", "sun", d.isoformat(), None, round(clear * rnd_sun.uniform(0.15, 1.0), 1))
        if d >= date(start_year + 1, 1, 1):  # Linky history shorter than the radiators'
            other = 9500 + (1800 if weekend else 0) + 900 * math.cos((doy - 15) / 365 * 2 * math.pi) + rnd.gauss(0, 900)
            other = max(other, 7000)
            if d >= curve_from:
                total = _curve_day(store, rnd_curve, d, hours_wh, other, weekend)
                store.put("linky", "daily", d.isoformat(), None, total)
            else:
                store.put("linky", "daily", d.isoformat(), None, round(day_total + other, 1))
            store.put("linky", "pmax", d.isoformat(), None, round(min(11.8, 3.2 + 0.28 * dju + rnd.uniform(0, 2.5)), 2))
        d += timedelta(days=1)
    # Estimated days: Intuis kept the month, the collector spread it evenly (S-1.10).
    for rid, days in spread.items():
        share = round(sum(days.values()) / len(days), 1)
        for day in days:
            store.merge(rid, day, share)
            store.put(day[:4], "estimated", rid, day, 1)
    store.update_coverage()
    _shelly(store, today)
    sources = _sources(today)
    _meross(store, today, sources)
    office = _room_states(store, today)
    _devices(store, today)
    _linky_v15(store, today)
    _room30(store, today, office)
    _tariffs(store, tariffed)
    _home_assistant(store, today, office)
    _solar(store, today)
    _last_summer(store, min(hourly_from, today))
    _heat_spells(store, today)
    for key in ("m0", "m1", "m2", "m3"):
        aggregate_days(store, key, key != "m1", hourly_from, today)
        aggregate_days(store, key, key != "m1", LAST_SUMMER[0], min(hourly_from, LAST_SUMMER[1]))
    _station_v16(store, today, date(start_year, 1, 1))
    _station_attic(store, today)
    store.set_top("weather", "source", "open-meteo")
    store.set_top("weather", "wind_source", "open-meteo")
    # #799: the days to come, as the collection of `today` keeps them (weather.py): tomorrow and the six
    # days after; today itself is in `outdoor` on a real account, the first forecast day here. A cold
    # week is announced (3 °C under the season), so that the card has something to say. Own stream.
    rnd_ahead = random.Random(FORECAST_SEED)
    ahead = {}
    for k in range(7):
        day = today + timedelta(days=k)
        tmean = 11.5 - 8.5 * math.cos((day.timetuple().tm_yday - 20) / 365 * 2 * math.pi) - 3 + rnd_ahead.gauss(0, 1.5)
        # + 0.0: never « -0.0 »
        ahead[day.isoformat()] = [round(tmean - 3.5, 1) + 0.0, round(tmean + 4, 1), round(tmean, 1)]
    store.set_top("weather", "forecast", ahead)
    store.set_top("weather", "forecast_made", today.isoformat())
    store.set_top(
        "station",
        "modules",
        {
            "m0": {"name": "Salon", "type": "NAMain", "indoor": True},
            "m1": {"name": "Extérieur", "type": "NAModule1", "indoor": False},
            "m2": {"name": "Chambre enfants", "type": "NAModule4", "indoor": True},
            "m3": {"name": "Cave", "type": "NAModule4", "indoor": True},
            ATTIC_KEY: {"name": "Grenier", "type": "NAModule4", "indoor": True},
        },
    )
    # Stable module keys (collector/station.py): salted hashes of made-up ids, never the ids.
    keys = KeyMap(store, "station", "m")
    for mid in (
        "70:ee:50:00:00:00",
        "02:00:00:00:00:01",
        "03:00:00:00:00:02",
        "03:00:00:00:00:03",
        "03:00:00:00:00:04",
    ):
        keys.key(mid)
    keys.save()
    rooms = [
        {"id": r, "name": n, "category": c, "module_types": ["NMH"] if c == HEATING else ["NMW"], "virtual": False}
        for r, n, c, _w, _sp in ROOMS
    ]
    extra = {
        "has_tariffs": True,
        "has_temps": True,
        "has_linky": True,
        "has_station": True,
        "has_shelly": True,
        "has_meross": True,  # #703 (collector/__main__.py: the flag once a plug has a day)
        "has_roomstate": True,
        "has_ha": True,
        "has_solar": True,
        "weather_source": "open-meteo",
        "contract": CONTRACT,
        "offpeak": OFFPEAK,  # #794
        "intuis_contract": INTUIS_CONTRACT,
        "sources": sources,
        "stopped_rooms": STOPPED,
        "wood": WOOD,
        "floor_plan": FLOOR_PLAN,  # #202
        "electric_panel": ELECTRIC_PANEL,  # #1054
        "stove_fires": stove_fires_of(store, today),  # #469
    }
    store.replace(
        "insights",
        {
            "period": "exemple",
            "generated": today.isoformat(),
            "model": "exemple (démo)",
            "verified": True,
            "markdown": EXAMPLE_INSIGHT,
            # What would have been sent: pseudonyms only (S-5.7), and the usage of the call (S-5.8)
            "facts": {
                "mois": "exemple",
                "pieces": [{"piece": "Pièce A", "usage": "chauffage", "kwh": 310.0, "kwh_annee_precedente": 340.0}],
                "station_confort": {"Capteur A": {"co2_moyen_ppm": 870, "heures_nuit_co2_sup_1000_ppm": 42}},
                "fenetres_et_boost": {
                    "couverture_releve_pct": 96,
                    "pieces": [
                        {"piece": "Chambres (regroupées)", "fenetre_ouverte_h": 41.3, "boost_h": 0.0},
                        {"piece": "Pièce A", "fenetre_ouverte_h": 1.0, "boost_h": 2.1},
                    ],
                },
            },
            "pseudonyms": {"Pièce A": "Salon", "Capteur A": "Chambre enfants"},
            "usage": {
                "requests": 1,
                "input_tokens": 2100,
                "output_tokens": 900,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.0264,
                "cost_eur": 0.023,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    _volets(store, today)
    home = {"id": "demo", "name": "Maison démo", "timezone": "Europe/Paris"}
    changed = store.save(home, rooms, extra)
    flags: dict = {}
    if day_note(store):  # #720: computed on the saved demo (its rooms are in the meta)
        flags |= day_note_flag(store)
    if week_note(store):  # #793: same
        flags |= week_note_flag(store)
    if tariff_note(store):  # #794: same
        flags |= tariff_note_flag(store)
    changed += [f for f in store.save(home, rooms, {**extra, **flags}) if f not in changed]
    return changed


def tariff_note(store: Store) -> str | None:
    """#794: the new off-peak hours of the demo (OFFPEAK) explained, as the night would store it: the facts
    the collector computes, a text made of their numbers only (an example, not Claude's). Returns the day of
    the change, None without enough readings."""
    from .insights import alias_names, restore_names
    from .tariff import TARIFF_NOTE, latest_change, tariff_facts

    change = latest_change(store)
    facts = tariff_facts(store, change) if change else None
    if not change or not facts or "chauffe_eau" not in facts:
        return None
    gap, water = facts["ecart_eur"], facts["chauffe_eau"]
    lost, won = (
        facts[f"kwh_passes_d_heures_{a}_en_heures_{b}"] for a, b in (("creuses", "pleines"), ("pleines", "creuses"))
    )
    peak, spared = (
        water[k]
        for k in ("kwh_en_heures_pleines_apres_sans_recalage", "economie_possible_eur_si_tout_en_heures_creuses")
    )
    text = (
        f"À usage égal, vos nouvelles heures creuses {'coûteraient' if gap >= 0 else 'feraient économiser'} environ "
        f"{abs(gap)} € {'de plus ' if gap >= 0 else ''}par an : {lost} "
        f"kWh passeraient en heures pleines, {won} kWh feraient "
        "le chemin inverse.\n\n"
        f"Le chauffe-eau est à vérifier : s'il garde ses horaires, {peak} "
        "kWh seraient chauffés en heures pleines. Commandé par le compteur, il suivra seul ; avec sa propre "
        f"programmation, la recaler évite environ {spared} € par an."
    )
    names = alias_names(store)
    store.replace(
        TARIFF_NOTE.document,
        {
            "period": change.period,
            "day": change.day,
            "markdown": restore_names(text, names),
            "facts": facts,
            "pseudonyms": names,
            "generated": f"{store.meta['last_day']}T04:40:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 1,
                "input_tokens": 1500,
                "output_tokens": 220,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.0104,
                "cost_eur": 0.009,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return change.day


def week_note(store: Store) -> str | None:
    """#793: « Le mot de la semaine » of the demo's last week, as the night would store it: the facts the
    collector computes, a text made of their numbers only (an example, not Claude's). Returns the week,
    None without a reading."""
    from .insights import alias_names, restore_names
    from .weekly import TOOLS, WEEK_NOTE, week_end, week_facts, week_of

    facts = week_facts(store)
    if not facts or "chauffage_kwh" not in facts:
        return None

    def fr(v: float) -> str:
        return f"{v:.1f}".replace(".", ",").removesuffix(",0")

    text = f"Le chauffage a pris {fr(facts['chauffage_kwh'])} kWh cette semaine"
    if "chauffage_semaine_precedente_kwh" in facts:
        text += f", contre {fr(facts['chauffage_semaine_precedente_kwh'])} la semaine d'avant"
    text += ".\n"
    looked = TOOLS[0].run(store, {})  # what the example looked at, as the agent would
    rows = looked["pieces"]
    heated = next((r for r in rows if r["usage"] == "chauffage" and "kwh" in r), None)
    if heated:
        text += f"{heated['piece']} en tête, avec {fr(heated['kwh'])} kWh."
    names = alias_names(store)
    last = week_end(store)
    store.replace(
        WEEK_NOTE.document,
        {
            "period": week_of(last),
            "from": (date.fromisoformat(last) - timedelta(days=6)).isoformat(),
            "to": last,
            "markdown": restore_names(text.strip(), names),
            "facts": facts,
            "tool_results": [{"outil": TOOLS[0].name, "demande": {}, "reponse": looked}],
            "pseudonyms": names,
            "generated": f"{last}T04:40:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 3,
                "input_tokens": 5200,
                "output_tokens": 260,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.026,
                "cost_eur": 0.0226,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return week_of(last)


def day_note(store: Store, day: str | None = None) -> str | None:
    """#720: « Pourquoi ce jour-là ? » for `day` (default: the latest unusual day of the demo), as the
    night would store it: the facts the collector computes, a text made of their numbers only (an
    example, not Claude's). Returns the day, None when it is not unusual. Also the fixture
    « jour-explique-hier »."""
    from .claude import ENTRIES
    from .daynote import DAY_NOTE, day_facts
    from .insights import alias_names, restore_names
    from .unusual import store_anomalies, unusual_day

    day = day or next((a["day"] for a in store_anomalies(store) if unusual_day(store, a["day"])), None)
    facts = day_facts(store, day) if day else None
    if not day or not facts:
        return None

    def fr(v: float) -> str:
        return f"{abs(v):.1f}".replace(".", ",")

    heat = facts["chauffage"]
    text = (
        f"Le chauffage a pris {fr(heat['kwh'])} kWh pour {fr(heat['attendu_kwh'])} attendus à cette température, "
        f"soit {fr(heat['ecart_kwh'])} kWh {'de plus' if heat['ecart_kwh'] > 0 else 'de moins'}."
    )
    room = next(
        (r for r in facts.get("pieces_les_plus_ecartees", []) if not r.get("radiateur_arrete_volontairement")), None
    )
    if room:
        text += (
            f" La pièce la plus écartée de son habitude : {room['piece']}, "
            f"{fr(room['kwh'])} kWh pour {fr(room['attendu_kwh'])}."
        )
    window = next((w for w in facts.get("fenetres_et_boost", []) if w["fenetre_ouverte_h"]), None)
    if window:
        text += (
            f" {window['piece']} : fenêtre ouverte {fr(window['fenetre_ouverte_h'])} h, peut-être une journée aérée."
        )
    names = alias_names(store)
    store.put(
        DAY_NOTE.document,
        ENTRIES,
        day,
        None,
        {
            "day": day,
            "markdown": restore_names(text, names),
            "facts": facts,
            "pseudonyms": names,
            "generated": f"{store.meta['last_day']}T04:40:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 1,
                "input_tokens": 950,
                "output_tokens": 90,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.0056,
                "cost_eur": 0.0049,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return day


def appliance_note(store: Store, today: date) -> str | None:
    """#721: « Électroménager commenté » for the month before `today`, as the night would store it: the
    facts the collector computes (collector/appliances.py), a text made of their numbers only (an
    example, not Claude's). Returns the month, None without a recognised appliance. The fixture
    « electromenager-commente »."""
    from .appliances import APPLIANCE_NOTE, appliance_facts, last_month
    from .insights import alias_names, restore_names

    month = last_month(today)
    facts = appliance_facts(store, month)
    if not facts:
        return None

    def fr(v: float) -> str:
        return f"{v:g}".replace(".", ",")

    sentences = []
    for row in facts.get("appareils_a_cycles", []):
        sentence = f"{row['appareil']} a tourné {row['jours_de_fonctionnement']} jours ce mois-ci"
        if "kwh_par_jour_de_fonctionnement" in row:
            sentence += f", environ {fr(row['kwh_par_jour_de_fonctionnement'])} kWh par jour de fonctionnement"
        if "cout_estime_eur" in row:
            sentence += f", soit environ {fr(row['cout_estime_eur'])} €"
        sentences.append(sentence + ".")
    for row in facts.get("froid", []):
        if row.get("derive_au_dela_du_seuil"):
            # #817 B3: the days really measured and the outdoor margin admitted, numbers of the facts
            ref, window = row["jours_mesures_90_jours_precedents"], facts["jours_de_reference"]
            before = f"sur {ref} jours mesurés des {window} d'avant" if ref < window else f"les {window} jours d'avant"
            sentences.append(
                f"{row['appareil']} consomme {fr(row['kwh_par_jour_30_derniers_jours'])} kWh par jour, "
                f"{row['evolution_pct']} % de plus que {before}, avec au plus "
                f"{fr(facts['ecart_de_temperature_admis'])} °C de plus dehors : "
                "un joint de porte ou un réglage à vérifier, peut-être."
            )
    saving = next(
        (r for r in facts.get("appareils_a_cycles", []) if r.get("economie_si_tout_en_heures_creuses_eur")), None
    )
    if saving:
        sentences.append(
            f"Conseil : lancer {saving['appareil']} en heures creuses aurait économisé environ "
            f"{fr(saving['economie_si_tout_en_heures_creuses_eur'])} €."
        )
    names = alias_names(store)
    store.replace(
        APPLIANCE_NOTE.document,
        {
            "period": month,
            "markdown": restore_names(" ".join(sentences), names),
            "facts": facts,
            "pseudonyms": names,
            "generated": f"{today.isoformat()}T04:40:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 1,
                "input_tokens": 1100,
                "output_tokens": 140,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.0072,
                "cost_eur": 0.0063,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return month


def review_notes(store: Store, today: date) -> list[str]:
    """#722: the reviews of the latest finished season and year before `today`, as the night would store
    them: the facts the collector computes (collector/review.py), a text made of their numbers only (an
    example, not Claude's). Returns the periods written. The fixture « bilan-redige »."""
    from .claude import ENTRIES
    from .insights import alias_names, restore_names
    from .review import HEADINGS, STOPPED_FACT, latest_periods, review_facts

    def fr(v: float) -> str:
        return f"{abs(v):g}".replace(".", ",")

    names = alias_names(store)
    written = []
    for fn, key in latest_periods(today):
        facts = review_facts(store, key)
        if not facts:
            continue
        cmp = facts.get("comparaison", {})
        article = "l'" if facts["bilan"].startswith("année") else "la "
        lines = [
            f"### {HEADINGS[0]}",
            f"Pour {article}{facts['bilan']}, le logement a consommé {fr(facts['total_kwh'])} kWh",
        ]
        if "cout_energie_estime_eur" in facts:
            lines[-1] += f", pour environ {fr(facts['cout_energie_estime_eur'])} € d'énergie"
        lines[-1] += "."
        if "evolution_a_climat_egal_pct" in cmp:
            pct = cmp["evolution_a_climat_egal_pct"]
            lines.append(
                f"À climat égal, le chauffage a {'baissé' if pct < 0 else 'augmenté'} de {fr(pct)} % "
                f"par degré-jour ({fr(cmp['chauffage_kwh_par_dju'])} kWh contre "
                f"{fr(cmp['chauffage_kwh_par_dju_periode_precedente'])})."
            )
        # what the prompt asks of the real texts (#1032, #1030)
        if gone := cmp.get("jours_hors_comparaison"):
            s = "s" if gone > 1 else ""
            lines.append(f"{gone} jour{s} sans relevé {'sont' if s else 'est'} retiré{s} des deux périodes.")
        for r in cmp.get(STOPPED_FACT, []):
            lines.append(f"{r['piece']} : radiateur arrêté exprès depuis {r['depuis']}, sa baisse vient de là.")
        first = facts["pieces"][0]
        lines += [
            "",
            f"### {HEADINGS[1]}",
            f"{first['piece']} reste la pièce la plus consommatrice, {fr(first['kwh'])} kWh.",
        ]
        lines += ["", f"### {HEADINGS[2]}"]
        for t in facts["pistes"]:
            kwh = f"{fr(t['kwh_economises'])} kWh"
            gain = f"environ {fr(t['eur_economises'])} € ({kwh})" if "eur_economises" in t else f"environ {kwh}"
            lines.append(f"- {t['piste']} : {gain}, une estimation.")
        store.put(
            fn.document,
            ENTRIES,
            key,
            None,
            {
                "period": key,
                "markdown": restore_names("\n".join(lines), names),
                "facts": facts,
                "pseudonyms": names,
                "generated": f"{today.isoformat()}T04:45:00+00:00",
                "model": "exemple (démo)",
                "verified": True,
                "usage": {
                    "requests": 1,
                    "input_tokens": 2600,
                    "output_tokens": 520,
                    "cache_read_input_tokens": 0,
                    "cache_creation_input_tokens": 0,
                    "cost_usd": 0.0208,
                    "cost_eur": 0.0181,
                    "eur_per_usd": 0.87,
                    "served_by": ["claude-opus-5-5"],
                },
            },
        )
        written.append(key)
    return written


def setting_proposals(store: Store, today: date) -> str | None:
    """#792: the proposed changes of the schedule for the month before `today`, as the night would store
    them: the changes the collector finds (collector/programmation.py), each text made of its numbers only
    (an example, not Claude's). Returns the month, None without a change. The fixture « reglages-proposes »."""
    from .appliances import last_month
    from .insights import alias_names
    from .programmation import DOCUMENT, MAX_PROPOSALS, find_tracks, proposals_of

    month = last_month(today)
    facts, rooms = find_tracks(store, month)
    if not facts:
        return None

    def fr(v: float) -> str:
        return f"{v:g}".replace(".", ",")

    def words(t: dict) -> str:
        gain = f"environ {fr(t['eur_economises'])} €, " if "eur_economises" in t else ""
        only = "Si la pièce est vide en semaine, demander" if "lundi" in t["moment"] else "Demander"
        return (
            f"{t['piece']} reste à {fr(t['consigne_du_moment_c'])} °C {t['moment']}, "
            "comme au plus chaud de la journée. "
            f"{only} {fr(t['consigne_proposee_c'])} °C à ce moment ferait gagner {gain}"
            f"{fr(t['kwh_economises'])} kWh sur le mois."
        )

    text = "\n".join(f"### {t['id']}\n{words(t)}" for t in facts["pistes"][:MAX_PROPOSALS])
    store.replace(
        DOCUMENT,
        {
            "period": month,
            "month": facts["mois"],
            "proposals": proposals_of(store, text, facts, rooms),
            "facts": facts,
            "pseudonyms": alias_names(store),
            "generated": f"{today.isoformat()}T04:50:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 1,
                "input_tokens": 1900,
                "output_tokens": 420,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.016,
                "cost_eur": 0.0139,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return month


def question_answers(store: Store, today: date) -> str | None:
    """#727: the answers to the fixed questions of the month before `today`, as the night would store them:
    the facts the collector computes (collector/questions.py), each answer made of its numbers only (an
    example, not Claude's). Returns the month, None without a question answerable. The fixture
    « questions-repondues »."""
    from .appliances import last_month
    from .insights import alias_names, restore_names
    from .questions import DOCUMENT, question_facts

    month = last_month(today)
    facts = question_facts(store, month)
    if not facts:
        return None

    def fr(v: float) -> str:
        return f"{abs(v):g}".replace(".", ",")

    def more(v: float) -> str:
        return "de plus" if v > 0 else "de moins"

    def answer(qid: str, f: dict) -> str:
        if qid == "cout":
            return (
                f"Ce mois a coûté environ {fr(f['cout_energie_estime_eur'])} € d'énergie, contre "
                f"{fr(f['cout_energie_estime_eur_annee_precedente'])} € un an avant, soit {fr(f['ecart_eur'])} € "
                f"{more(f['ecart_eur'])}. Le logement a consommé {fr(f['total_kwh'])} kWh, contre "
                f"{fr(f['total_kwh_annee_precedente'])} kWh."
            )
        if qid == "froid":
            return (
                f"Le mois a compté {fr(f['dju'])} degrés-jours, contre {fr(f['dju_annee_precedente'])} un an avant. "
                f"Par degré-jour, le chauffage a pris {fr(f['chauffage_kwh_par_dju'])} kWh contre "
                f"{fr(f['chauffage_kwh_par_dju_annee_precedente'])} : à climat égal, "
                f"{fr(f['evolution_a_climat_egal_pct'])} % {more(f['evolution_a_climat_egal_pct'])}."
            )
        if qid == "piece":
            return (
                f"{f['piece']} a le plus bougé : {fr(f['kwh'])} kWh contre {fr(f['kwh_annee_precedente'])} "
                f"un an avant, {fr(f['evolution_pct'])} % {more(f['evolution_pct'])}."
            )
        if qid == "chauffe-eau":
            return (
                f"Le chauffe-eau a pris {fr(f['kwh_par_jour'])} kWh par jour mesuré, contre "
                f"{fr(f['kwh_par_jour_annee_precedente'])} un an avant : rien d'inhabituel à ce rythme."
            )
        if qid == "autres-usages":
            text = (
                f"Le compteur a vu {fr(f['logement_total_kwh_linky'])} kWh, dont {fr(f['autres_usages_kwh'])} kWh "
                f"hors chauffage et chauffe-eau, {fr(f['part_autres_usages_pct'])} % du total."
            )
            if "prises" in f:
                text += f" Les prises mesurées en expliquent {fr(f['prises']['total_kwh_mesures'])} kWh."
            return text
        gain = f"environ {fr(f['eur_economises'])} €, " if "eur_economises" in f else ""
        return f"{f['piste']} : {gain}{fr(f['kwh_economises'])} kWh de moins sur le mois, une estimation."

    names = alias_names(store)
    store.replace(
        DOCUMENT,
        {
            "period": month,
            "answers": [
                {
                    "id": q["id"],
                    "question": q["question"],
                    "markdown": restore_names(answer(q["id"], q["faits"]), names),
                }
                for q in facts["questions"]
            ],
            "facts": facts,
            "pseudonyms": names,
            "generated": f"{today.isoformat()}T04:50:00+00:00",
            "model": "exemple (démo)",
            "verified": True,
            "usage": {
                "requests": 1,
                "input_tokens": 1800,
                "output_tokens": 480,
                "cache_read_input_tokens": 0,
                "cache_creation_input_tokens": 0,
                "cost_usd": 0.0168,
                "cost_eur": 0.0146,
                "eur_per_usd": 0.87,
                "served_by": ["claude-opus-5-5"],
            },
        },
    )
    return month
