"""Whole-home consumption from the Linky meter, through Conso API (https://conso.boris.sh).

Enedis' own API is reserved to companies; Conso API is the free relay used by the
Home Assistant "ha-linky" integration. The owner consents on the Enedis website and
gets a personal token. Optional: needs ENEDIS_TOKEN and ENEDIS_PRM (14-digit point id).

Besides the daily totals, the 30-minute load curve (S-1.11) is kept in one document per
year, YYYY.linky30.enc.json: {"curve": {"YYYY-MM-DDTHH:MM": Wh}} (local time, key = start
of the half hour), and since #582 {"read": {"YYYY-MM-DD": CURVE_READING}}: the days whose half
hours were all read by the 2026 reading of the curve (#568). An older archive has no "read".
Enedis only records the curve when the customer enabled "collecte de la courbe de charge" on
their account (à vérifier): an empty answer is not an error.
"""

from __future__ import annotations

import base64
import contextlib
import json
import logging
import math
import re
from datetime import UTC, date, datetime, timedelta
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

import httpx

from .errors import SourceError, endpoint_of, raise_for_status
from .http import Paced
from .schema import FormatError, dated_records, safe_keys
from .storage import Store

if TYPE_CHECKING:
    from collections.abc import Iterable

    from .rattrapage import Tally

log = logging.getLogger(__name__)

API = "https://conso.boris.sh/api/consommation_quotidienne"
API_PMAX = "https://conso.boris.sh/api/puissance_conso_max_quotidienne"
API_CURVE = "https://conso.boris.sh/api/courbe_de_charge_consommation"
# S-1.28 (#277): meter index per rate period (Enedis API v2 type, conso.boris.sh/migration-2026).
API_INDEX = "https://conso.boris.sh/api/index_consommation"
INDEX_BACKFILL_DAYS = 365  # first run: the last 12 months (one request), then the last 10 days
MAX_INDEX_SERIES = 16
# Names of a rate period / calendar in the index answer (format à confirmer by the inventory).
LABEL_KEYS = (
    "idClasseTemporelle",
    "classeTemporelle",
    "classe_temporelle",
    "codeCadran",
    "cadran",
    "idCalendrier",
    "calendrier",
    "libelle",
    "label",
    "code",
    "id",
)
USER_AGENT = "intuis-history/1.0 (+https://github.com/Opaland/Netatmo)"
# 2026 Enedis format: {"grandeur": [{"points": [{"d": "2024-01-01", "v": "12345"}]}]};
# older formats used date/value or date/valeur.
DATE_KEYS = ("d", "date", "dateDebut", "date_debut", "debut", "horodatage", "start")
VALUE_KEYS = ("v", "value", "valeur", "val", "consommation")
STEP_KEYS = ("p", "pas", "interval_length")
# Unit of the values: "unite" in the 2026 format ({"grandeur": [{"unite": "Wh", "points": …}]}),
# "unit" in the former one ({"reading_type": {"unit": "Wh"}, "interval_reading": […]}).
UNIT_KEYS = ("unite", "unit", "unité")
# Raw unit → factor to the stored unit (Wh for the daily totals, kVA for the maximum power).
ENERGY_UNITS = {"Wh": 1.0, "kWh": 1000.0}
POWER_UNITS = {"VA": 0.001, "kVA": 1.0, "W": 0.001, "kW": 1.0}

# Load curve: range per request undocumented, 7 days is Enedis' classic limit (à vérifier).
CURVE_CHUNK_DAYS = 7
CURVE_BACKFILL_DAYS = 365  # first run: the last 12 months at most
CURVE_REFRESH_DAYS = 3  # every night: the last days again (Enedis publishes them late)
CURVE_LATE_DAYS = 10  # ... and, when the home has a curve, the days still short of it, as for the daily totals
CURVE_TRIES = 30  # nights an older range Enedis refuses is asked again, then given up
CURVE_MIN_SLOTS = 46  # a complete day has 48 half hours (46 on the spring DST day)
# #569: Enedis keeps the load curve 24 months (Enedis Data Connect documentation, « courbe de charge » :
# 24 mois et 15 jours ; à confirmer par le premier rattrapage, un refus est journalisé avec son code).
CURVE_KEEP_DAYS = 730
# #569: holes at most this many days apart are asked in one request (Intuis, station: 1 024 points
# per call); chosen by judgement, it only changes the number of calls, never what is added.
CATCH_UP_GAP = 14
# Conso API: 5 requests/s and 10 000/h shared by every user → keep at least 0.3 s apart.
MIN_INTERVAL = 0.3


class LinkyError(SourceError):
    """`auth`: token refused, consent expired or revoked. Never the URL (its query holds the
    PRM) nor the response body (S-1.16 #263)."""

    source = "Linky (Conso API)"


class _Paced(Paced):
    """GET with the Conso API token, at most one call every `min_interval` seconds."""

    def __init__(self, http: httpx.Client, token: str, min_interval: float | None) -> None:
        super().__init__(http, "linky", MIN_INTERVAL if min_interval is None else min_interval, LinkyError)
        self.token = token

    def get(self, url: str, params: dict) -> httpx.Response:  # type: ignore[override]
        return self.request("GET", url, params=params, headers={"Authorization": f"Bearer {self.token}"})


def _client() -> httpx.Client:
    return httpx.Client(timeout=60.0, headers={"User-Agent": USER_AGENT})


_ISO_DAY = re.compile(r"\d{4}-\d{2}-\d{2}")


def iso_day(stamp: str) -> str | None:
    """The day "YYYY-MM-DD" a timestamp starts with, None when it is not a real ISO date (#838):
    "2026/12/01" archived as a key would stop every later collection (`date.fromisoformat`)."""
    day = stamp[:10]
    if not _ISO_DAY.fullmatch(day):
        return None
    try:
        date.fromisoformat(day)
    except ValueError:
        return None
    return day


def _readings(obj: object, endpoint: str) -> list[tuple[str, float]]:
    """Find (day, value) pairs anywhere in the response (its format changed in 2026). A reading
    whose date is not ISO is left out and counted in the log (the count only, #838); readings
    present but none with a readable date is a format change."""
    rows: list[tuple[str, float]] = []
    rejected = 0
    for stamp, value, _step in _points(obj):
        day = iso_day(stamp)
        if day is None:
            rejected += 1
        else:
            rows.append((day, value))
    if rejected:
        log.warning("Linky : %d mesures à la date illisible ignorées (%s)", rejected, endpoint)
        if not rows:
            raise FormatError("Linky (Conso API)", endpoint, "date", f"illisible ({rejected} mesures)")
    return rows


def _units(obj: object) -> set[str]:
    """Every unit named in the response (lower case), wherever it is."""
    out: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in UNIT_KEYS and isinstance(v, str):
                out.add(v.strip().lower())
            else:
                out |= _units(v)
    elif isinstance(obj, list):
        for v in obj:
            out |= _units(v)
    return out


def _unit(store: Store, field: str, bodies: list[object], rows: list[tuple[str, float]], units: dict) -> str:
    """Unit of the raw values, decided from the response, never from their size (#266).

    1. a unit named in the response (and known for this series) wins;
    2. else the unit decided before and kept in linky[field];
    3. else, the first time only, a format hint: Enedis gives whole Wh / VA, so a decimal
       value means kWh / kVA; otherwise the unit of the API contract (Wh / VA).
    The result is kept in linky[field], so a quiet week (empty home, holiday house) can never
    change it."""
    known = {u.lower(): u for u in units}
    base, scaled = list(units)[:2]  # contract unit (Wh / VA), then its multiple (kWh / kVA)
    named = {known[u] for body in bodies for u in _units(body) if u in known}
    stored = store.doc("linky").get(field)
    if len(named) == 1:
        unit = next(iter(named))
    elif stored in units:
        unit = stored
    elif any(math.isfinite(v) and v != int(v) for _d, v in rows):
        unit = scaled
    else:
        unit = base
    if unit != stored:
        if stored:
            log.warning("Linky : unité %s annoncée par la réponse (au lieu de %s)", unit, stored)
        store.set_top("linky", field, unit)
    return unit


def _json(resp: httpx.Response, endpoint: str) -> object:
    try:
        return resp.json()
    except ValueError:
        raise FormatError("Linky (Conso API)", endpoint, "(réponse)", "n'est plus du JSON") from None


def _check_found(body: object, found: int, endpoint: str) -> None:
    """S-1.13: readings present (flat objects with a date) but none recognised means the field
    names changed, as Enedis did in 2026; no reading at all is just "no data". The message
    names the fields seen (identifiers only), never a value."""
    if found:
        return
    # A reading with known field names but an unusable value (null) is not a format change.
    records = [
        r for r in dated_records(body) if not (any(k in r for k in DATE_KEYS) and any(k in r for k in VALUE_KEYS))
    ]
    if records:
        fields = ", ".join(safe_keys(k for r in records[:20] for k in r)) or "?"
        raise FormatError("Linky (Conso API)", endpoint, "mesures", f"non reconnu (champs vus : {fields})")


def collect(
    store: Store,
    token: str,
    prm: str,
    first_day: str,
    tz: str,
    http: httpx.Client | None = None,
    min_interval: float | None = None,
) -> int:
    api = _Paced(http or _client(), token, min_interval)
    have = store.doc("linky").get("daily", {})
    today = datetime.now(ZoneInfo(tz)).date()
    # Enedis keeps about 3 years; refresh the last 10 days, fetch the rest once.
    floor = max(date.fromisoformat(first_day), today - timedelta(days=3 * 365))
    start = floor
    days = [d for d in have if iso_day(d) == d]  # #838: a key archived before the check never stops a night
    if days:
        start = max(start, date.fromisoformat(max(days)) - timedelta(days=10))
    rows: list[tuple[str, float]] = []
    bodies: list[object] = []
    chunk_start = start
    while chunk_start < today:
        chunk_end = min(chunk_start + timedelta(days=365), today)
        resp = api.get(API, {"pointId": prm, "dateDebut": chunk_start.isoformat(), "dateFin": chunk_end.isoformat()})
        if resp.status_code in (401, 403):
            raise LinkyError(
                endpoint=endpoint_of(API),
                status=resp.status_code,
                hint="renouvelez l'accord sur conso.boris.sh et mettez le nouveau jeton dans ENEDIS_TOKEN",
                auth=True,
            )
        raise_for_status(resp, LinkyError, endpoint_of(API))
        body = _json(resp, "consommation_quotidienne")
        bodies.append(body)
        found = _readings(body, "consommation_quotidienne")
        _check_found(body, len(found), "consommation_quotidienne")
        if not found:
            log.info("Linky : aucune mesure sur %s → %s", chunk_start, chunk_end)
        rows += found
        chunk_start = chunk_end
    if rows:  # stored first: an error on the maximum power below never loses them (#1132)
        factor = ENERGY_UNITS[_unit(store, "unit", bodies, rows, ENERGY_UNITS)]
        for day, v in rows:
            store.put("linky", "daily", day, None, round(v * factor, 1))
        log.info("Linky : %d jours", len(rows))
    _collect_pmax(store, api, prm, _pmax_start(store, floor, start), today, tz)
    return len(rows)


def _pmax_start(store: Store, floor: date, start: date) -> date:
    """#1133: the maximum power has its own holes (a refused night, a first run without it): asked
    again from the oldest day, within `floor`, that has a consumption and no maximum, else from
    `start` like the daily totals. A day Enedis never gives a maximum for costs at most one request
    per year of history each night."""
    linky = store.doc("linky")
    pmax = linky.get("pmax", {})
    holes = (date.fromisoformat(d) for d in linky.get("daily", {}) if d not in pmax and iso_day(d) == d)
    return min([start, *(d for d in holes if d >= floor)])


def _collect_pmax(store: Store, api: _Paced, prm: str, start: date, today: date, tz: str = "Europe/Paris") -> None:
    """Daily maximum power drawn (kVA): tells whether the subscribed power fits. Best effort: a
    refused slice (a year nobody holds any more) never holds back the next ones."""
    rows: list[tuple[str, float]] = []
    bodies: list[object] = []
    chunk_start = start
    while chunk_start < today:
        chunk_end = min(chunk_start + timedelta(days=365), today)
        resp = api.get(
            API_PMAX, {"pointId": prm, "dateDebut": chunk_start.isoformat(), "dateFin": chunk_end.isoformat()}
        )
        if resp.status_code != 200:
            log.warning("Linky : puissance max indisponible (HTTP %s)", resp.status_code)
            chunk_start = chunk_end
            continue
        body = _json(resp, "puissance_conso_max_quotidienne")
        bodies.append(body)
        try:
            found = _readings(body, "puissance_conso_max_quotidienne")
            _check_found(body, len(found), "puissance_conso_max_quotidienne")
        except FormatError as err:  # best effort: the daily totals are already fetched
            log.warning("%s", err)
            chunk_start = chunk_end
            continue
        rows += found
        chunk_start = chunk_end
    if not rows:
        return
    factor = POWER_UNITS[_unit(store, "pmax_unit", bodies, rows, POWER_UNITS)]
    for day, v in rows:
        store.put("linky", "pmax", day, None, round(v * factor, 2))
    # S-1.25 (#219): the time of each maximum, when the answer dates it (local HH:MM).
    times = 0
    for body in bodies:
        for day, hhmm in peak_times(body, tz).items():
            store.put("linky", "pmax_at", day, None, hhmm)
            times += 1
    log.info("Linky : puissance max sur %d jours (%d avec l'heure du pic)", len(rows), times)


def peak_times(body: object, tz: str) -> dict[str, str]:
    """{"YYYY-MM-DD": "HH:MM"} local time of the daily maximum power, when the timestamp carries
    a time (format à confirmer by the inventory). A bare day gives nothing; a timestamp without
    offset is taken as local time. The day key is the one `pmax` uses (stamp[:10])."""
    zone = ZoneInfo(tz)
    out: dict[str, str] = {}
    for stamp, _v, _step in _points(body):
        if len(stamp) <= 10 or ("T" not in stamp and " " not in stamp) or iso_day(stamp) is None:
            continue
        try:
            at = datetime.fromisoformat(stamp.replace("Z", "+00:00").replace(" ", "T", 1))
        except ValueError:
            continue
        local = at.replace(tzinfo=zone) if at.tzinfo is None else at.astimezone(zone)
        if (local.hour, local.minute, local.second) == (0, 0, 0):
            continue  # midnight on the dot: a day stamp in disguise, not the time of a peak
        out[stamp[:10]] = local.strftime("%H:%M")
    return out


# ---------------------------------------------------------------- index per rate period (#277)
def _label(obj: dict) -> str | None:
    for k in LABEL_KEYS:
        v = obj.get(k)
        if isinstance(v, str) and v.strip():
            text = re.sub(r"[^a-z0-9_]+", "_", v.strip().lower()).strip("_")[:24]
            if text and text[0].isalpha():
                return text
    return None


def parse_index(body: object) -> dict[str, dict[str, float]]:
    """Index answer → {series: {"YYYY-MM-DD": value}}. A series is named by the labels met on the
    way down (calendar, then rate period: "distributeur.hph"), "total" when there is none. The
    format is not documented (migration page of Conso API): any dated reading under a label is
    taken. Labels are identifiers only (never a free text, never the PRM: it starts with a digit)."""
    out: dict[str, dict[str, float]] = {}

    def walk(o: object, path: tuple[str, ...]) -> None:
        if isinstance(o, dict):
            label = _label(o)
            here = path + (label,) if label and label not in path else path
            dk = next((k for k in DATE_KEYS if isinstance(o.get(k), str)), None)
            vk = next((k for k in VALUE_KEYS if k in o), None)
            if dk and vk is not None:
                day = iso_day(o[dk])
                with contextlib.suppress(TypeError, ValueError):
                    v = float(o[vk])
                    if day and math.isfinite(v):
                        out.setdefault(".".join(path) or "total", {})[day] = v
            for v in o.values():
                if isinstance(v, dict | list):
                    walk(v, here)
        elif isinstance(o, list):
            for v in o:
                walk(v, path)

    walk(body, ())
    return dict(sorted(out.items())[:MAX_INDEX_SERIES])


def _repair_index_days(store: Store) -> bool:
    """Index keys archived before the check of the date (#1190). "2026/09/02" or "25/12/2024" name one day only:
    rewritten, unless that day is there. Any other one ("02/09/2026": two days possible) is removed only when each day
    it may stand for is there, else kept, unread. True when some are left."""
    left = False
    for name, days in (store.doc("linky").get("index") or {}).items():
        for d in [d for d in days if iso_day(d) != d]:
            readings = set(_read_as(d, "%Y/%m/%d", "%d/%m/%Y", "%m/%d/%Y"))
            only = next(iter(readings)) if len(readings) == 1 else None  # #1241: « 25/12/2024 »
            if only and only not in days:
                store.put("linky", "index", name, only, days[d])
            if readings and (only or all(o in days for o in readings)):
                store.unflag("linky", "index", name, d)
            else:
                left = True
    return left


def _read_as(text: str, *formats: str) -> list[str]:
    out = []
    for f in formats:
        with contextlib.suppress(ValueError):
            out.append(datetime.strptime(text, f).date().isoformat())  # noqa: DTZ007 - a day, no time
    return out


def collect_index(
    store: Store,
    token: str,
    prm: str,
    first_day: str,
    tz: str,
    http: httpx.Client | None = None,
    min_interval: float | None = None,
    today: date | None = None,
) -> int:
    """Daily meter index per rate period in linky["index"] = {series: {day: Wh}}. The last 12
    months on the first run, then the last 10 days; the 12 months once more, until answered, when a badly
    written day is left (`_repair_index_days`). Best effort: an HTTP error or an empty answer
    (series not served for this meter) is not an error of the collection. Returns the readings."""
    api = _Paced(http or _client(), token, min_interval)
    today = today or datetime.now(ZoneInfo(tz)).date()
    ask_year = _repair_index_days(store) and not store.doc("linky").get("index_year_asked")
    have = store.doc("linky").get("index") or {}
    # a key archived before the check never stops a night (#838, #1190)
    last = max((d for days in have.values() for d in days if iso_day(d) == d), default=None)
    start = max(date.fromisoformat(first_day), today - timedelta(days=INDEX_BACKFILL_DAYS))
    if last and not ask_year:
        start = max(start, date.fromisoformat(last) - timedelta(days=10))
    if start >= today:
        return 0
    resp = api.get(API_INDEX, {"pointId": prm, "dateDebut": start.isoformat(), "dateFin": today.isoformat()})
    if ask_year and resp.status_code == 400:  # not served for this meter; any other error: asked again
        store.set_top("linky", "index_year_asked", True)
    if resp.status_code != 200:
        log.warning("Linky : index par cadran indisponibles (HTTP %s)", resp.status_code)
        store.set_top("linky", "index_status", resp.status_code)
        return 0
    body = _json(resp, "index_consommation")
    if ask_year:  # #1241: only once the answer was read
        store.set_top("linky", "index_year_asked", True)
    series = parse_index(body)
    rows = [(d, v) for days in series.values() for d, v in days.items()]
    if not rows:
        log.info("Linky : aucun index par cadran")
        store.set_top("linky", "index_status", 204)
        return 0
    factor = ENERGY_UNITS[_unit(store, "index_unit", [body], rows, ENERGY_UNITS)]
    for name, days in series.items():
        for d, v in days.items():
            store.put("linky", "index", name, d, round(v * factor))
    _repair_index_days(store)
    store.set_top("linky", "index_status", 200)
    log.info("Linky : %d index (%d cadrans)", len(rows), len(series))
    return len(rows)


# ---------------------------------------------------------------- load curve (S-1.11)
def _points(obj: object, step: str | None = None) -> list[tuple[str, float, str | None]]:
    """(timestamp, value, step) anywhere in the response, keeping the full timestamp. The step is
    the point's own, else the nearest one above it: the 2026 format would give it once, at the top
    of the answer (`pas`), its points carrying only `d` and `v` (#568: the shape of the reference
    client bokub/linky, to be confirmed on the real answer by the inventory)."""
    out: list[tuple[str, float, str | None]] = []
    if isinstance(obj, dict):
        step = next((obj[k] for k in STEP_KEYS if isinstance(obj.get(k), str)), None) or step
        dk = next((k for k in DATE_KEYS if isinstance(obj.get(k), str)), None)
        vk = next((k for k in VALUE_KEYS if k in obj), None)
        if dk and vk is not None:
            with contextlib.suppress(TypeError, ValueError):
                value = float(obj[vk])
                if math.isfinite(value):  # #838: "NaN" / "Infinity" would make the archive unreadable
                    out.append((obj[dk], value, step))
        for v in obj.values():
            out += _points(v, step)
    elif isinstance(obj, list):
        for v in obj:
            out += _points(v, step)
    return out


# #568: a 2026 answer may carry several quantities in `grandeur[]` (format of the reference client
# bokub/linky 3.0.0; whether the real curve does is to be confirmed by the inventory). ONE is kept,
# never added to another: the consumption (`grandeurMetier` CONS) when named, then the active power
# (`grandeurPhysique` PA), then a power or energy unit, then the first. Factor of each unit: to W
# for a power, to Wh for an energy given per step.
ACTIVE_POWER = "PA"
CONSUMPTION = "CONS"
WATT_UNITS = {"w": 1.0, "kw": 1000.0}
ENERGY_STEP_UNITS = {"wh": 1.0, "kwh": 1000.0}


def _code(g: dict, key: str) -> str:
    return str(g.get(key) or "").strip().upper()


def curve_choice(body: object) -> tuple[dict | None, list[dict]]:
    """(the quantity kept, those left out) of a 2026 load curve answer; (None, []) otherwise."""
    if not (isinstance(body, dict) and isinstance(body.get("grandeur"), list)):
        return None, []
    parts = [g for g in body["grandeur"] if isinstance(g, dict)]
    if not parts:
        return None, []
    pool = [g for g in parts if _code(g, "grandeurMetier") == CONSUMPTION] or parts
    units = WATT_UNITS | ENERGY_STEP_UNITS
    kept = next(
        (g for g in pool if _code(g, "grandeurPhysique") == ACTIVE_POWER),
        next((g for g in pool if str(g.get("unite") or "").strip().lower() in units), pool[0]),
    )
    return kept, [g for g in parts if g is not kept]


def _curve_parts(body: object) -> list[tuple[object, str | None, float, bool]]:
    """(part, step, factor, energy) of a load curve answer: the whole former answer (W), or the ONE
    quantity `curve_choice` keeps, with the step given at the top and its unit (energy: Wh per step)."""
    kept, left = curve_choice(body)
    if kept is None:
        return [(body, None, 1.0, False)]
    if left:  # codes only (`safe_keys`): never a value
        log.warning(
            "Linky : courbe à %d grandeurs, gardée : %s, laissées : %s",
            len(left) + 1,
            ", ".join(safe_keys([_code(kept, "grandeurPhysique")])) or "?",
            ", ".join(safe_keys(_code(g, "grandeurPhysique") for g in left)) or "?",
        )
    top = next((body[k] for k in STEP_KEYS if isinstance(body.get(k), str)), None)  # type: ignore[union-attr]
    unit = str(kept.get("unite") or "w").strip().lower()
    if unit in ENERGY_STEP_UNITS:
        return [(kept, top, ENERGY_STEP_UNITS[unit], True)]
    return [(kept, top, WATT_UNITS.get(unit, 1.0), False)]


def _step_minutes(step: str | None, default: int = 30) -> int:
    """Length of a point from its ISO 8601 duration (PT30M, PT10M, PT1H); `default` if unknown."""
    m = re.fullmatch(r"PT(?:(\d+)H)?(?:(\d+)M)?", (step or "").strip().upper())
    minutes = int(m.group(1) or 0) * 60 + int(m.group(2) or 0) if m else 0
    return minutes or default


def parse_curve(body: object, tz: str) -> dict[str, float]:
    """Load curve → {"YYYY-MM-DDTHH:MM" local start of the half hour: Wh}.

    Enedis gives the average power (W) over each step, stamped at the END of the step
    (as ha-linky reads it): Wh = W × minutes / 60. Finer steps (PT10M, PT15M) are summed into
    half hours; the two 02:00 of the autumn DST change are summed as well. The step given once at
    the top and the quantity kept among several are read by `_curve_parts` (#568)."""
    zone = ZoneInfo(tz)
    curve: dict[str, float] = {}
    points = [
        (st, v * factor, sp, energy)
        for part, top, factor, energy in _curve_parts(body)
        for st, v, sp in _points(part, top)
    ]
    if len(points) > 1 and points[0][0] > points[-1][0]:
        points.reverse()  # the latest first: the order tells the two passes of the repeated hour apart
    said: set[datetime] = set()  # the times without a zone
    for stamp, value, step, energy in points:
        try:
            end = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        except ValueError:
            continue
        if len(stamp) <= 10:  # a bare day is not a curve point
            continue
        if end.tzinfo is None:
            # #882: said a second time, it is the second pass of the repeated hour (`fold` changes
            # nothing on any other day)
            again = end in said
            said.add(end)
            end = end.replace(tzinfo=zone, fold=int(again))
        minutes = _step_minutes(step)
        start = (end.astimezone(UTC) - timedelta(minutes=minutes)).astimezone(zone)
        slot = start.replace(minute=start.minute - start.minute % 30, second=0, microsecond=0)
        key = slot.strftime("%Y-%m-%dT%H:%M")
        curve[key] = curve.get(key, 0.0) + (value if energy else value * minutes / 60)
    return {k: round(v, 1) for k, v in curve.items()}


def curve_doc(year: int | str) -> str:
    return f"{year}.linky30"


def _curve_days(store: Store, years: range) -> dict[str, int]:
    """Number of half hours stored per day."""
    count: dict[str, int] = {}
    for y in years:
        for key in store.doc(curve_doc(y)).get("curve", {}):
            count[key[:10]] = count.get(key[:10], 0) + 1
    return count


# #582: the reading of the curve a day was stored with. 2 = the 2026 reading (#568: the step given
# once at the top, ONE quantity among several); days stored before it have no mark. Read by the app
# (web/src/curve.ts CURVE_READING), which says « ancienne lecture » only for a day without it.
CURVE_READING = 2


def _mark_read(store: Store, written: Iterable[str]) -> None:
    """#582: mark the days of `written` (curve keys this run stored) whose stored half hours ALL come
    from this run: a day that keeps one half hour of an earlier reading stays unmarked. Only the
    days written now are touched: nothing stored before is read again or rewritten."""
    by_day: dict[str, set[str]] = {}
    for key in written:
        by_day.setdefault(key[:10], set()).add(key)
    for day, keys in sorted(by_day.items()):
        doc = curve_doc(day[:4])
        stored = {k for k in store.doc(doc).get("curve", {}) if k[:10] == day}
        if stored <= keys:
            store.put(doc, "read", day, None, CURVE_READING)


def day_ranges(days: list[date], size: int, gap: int = 0) -> list[tuple[date, date]]:
    """Consecutive days grouped into [start, end) ranges of at most `size` days. With `gap`, two
    runs at most `gap` days apart share a range (one request instead of two; #569: the days in
    between are present and ignored by the caller)."""
    out: list[tuple[date, date]] = []
    for d in sorted(days):
        if out and (d - out[-1][1]).days <= gap and (d - out[-1][0]).days < size:
            out[-1] = (out[-1][0], d + timedelta(days=1))
        else:
            out.append((d, d + timedelta(days=1)))
    return out


def collect_curve(
    store: Store,
    token: str,
    prm: str,
    first_day: str,
    tz: str,
    http: httpx.Client | None = None,
    min_interval: float | None = None,
    today: date | None = None,
) -> int:
    """Fetch only the missing days of the 30-min load curve: the last 12 months at most on
    the first run, then the last 3 days each night. Returns the number of half hours
    received. The last 3 days are asked first: LinkyError when Enedis refuses them. Then the days
    before, from the newest to the oldest. A range refused there is kept in `curve_pending` with its
    number of refusals and asked again on its own each night, CURVE_TRIES times at most: neither the
    days around it nor the empty ones already answered pay for it. No access or too many requests:
    the ranges left wait for the next night, their count unchanged."""
    api = _Paced(http or _client(), token, min_interval)
    today = today or datetime.now(ZoneInfo(tz)).date()
    linky = store.doc("linky")
    window = max(date.fromisoformat(first_day), today - timedelta(days=CURVE_BACKFILL_DAYS))
    # Days up to `curve_scan` were already asked for: an empty one (curve collection not
    # enabled at the time) is not asked again, except the last few days, more of them when the
    # curve is known to be recorded (an empty day is then a late one).
    scanned = linky.get("curve_scan")
    begin = max(window, date.fromisoformat(scanned) + timedelta(days=1)) if scanned else window
    refresh_from = today - timedelta(days=CURVE_REFRESH_DAYS)
    have = _curve_days(store, range(window.year, today.year + 1))
    if have:
        begin = min(begin, max(window, today - timedelta(days=CURVE_LATE_DAYS)))
    days = [window + timedelta(days=i) for i in range((today - window).days)]
    wanted = [d for d in days if d >= refresh_from or (d >= begin and have.get(d.isoformat(), 0) < CURVE_MIN_SLOTS)]
    recent = day_ranges([d for d in wanted if d >= refresh_from], CURVE_CHUNK_DAYS)
    pending = [
        (date.fromisoformat(a), date.fromisoformat(b), tries)
        for a, b, tries in linky.get("curve_pending", [])
        if date.fromisoformat(b) > window
    ]
    late = day_ranges(
        [d for d in wanted if d < refresh_from and not any(a <= d < b for a, b, _ in pending)], CURVE_CHUNK_DAYS
    )
    older = sorted([*((a, b, 0) for a, b in late), *pending], reverse=True)
    left: list[list] = []
    stopped = False
    received = 0
    for start, end, tries in [*((a, b, 0) for a, b in recent), *older]:
        if stopped:
            left.append([start.isoformat(), end.isoformat(), tries])
            continue
        resp = api.get(API_CURVE, {"pointId": prm, "dateDebut": start.isoformat(), "dateFin": end.isoformat()})
        if resp.status_code != 200 and start < refresh_from:
            log.warning("Linky : courbe refusée avant %s (HTTP %d)", end.isoformat()[:7], resp.status_code)
            stopped = resp.status_code in (401, 403, 429)
            if tries + 1 < CURVE_TRIES:
                left.append([start.isoformat(), end.isoformat(), tries + 1])
            continue
        if resp.status_code != 200:
            raise LinkyError(
                endpoint=endpoint_of(API_CURVE), status=resp.status_code, auth=resp.status_code in (401, 403)
            )
        body = _json(resp, "courbe_de_charge_consommation")
        _check_found(body, len(_points(body)), "courbe_de_charge_consommation")
        curve = parse_curve(body, tz)
        for key, wh in curve.items():
            store.put(curve_doc(key[:4]), "curve", key, None, wh)
        _mark_read(store, curve)
        received += len(curve)
    last = (today - timedelta(days=1)).isoformat()
    if wanted and last > linky.get("curve_scan", ""):
        store.set_top("linky", "curve_scan", last)
    if left:
        store.set_top("linky", "curve_pending", left)
    else:
        store.drop_top("linky", "curve_pending")
    log.info("Linky : courbe de charge, %d demi-heures pour %d jours demandés", received, len(wanted))
    return received


def catch_up_curve(
    store: Store,
    token: str,
    prm: str,
    first_day: str,
    tz: str,
    tally: Tally,
    http: httpx.Client | None = None,
    min_interval: float | None = None,
    today: date | None = None,
) -> None:
    """#569: ask Enedis again the days of the last CURVE_KEEP_DAYS that hold NO half hour (before the
    first night of the curve, or never sent), in CURVE_CHUNK_DAYS ranges from the newest to the
    oldest, and add the half hours of those days only: a day with at least one half hour is never
    asked nor rewritten. The nightly collection keeps the recent days (CURVE_REFRESH_DAYS) for
    itself. The first refusal (any answer but 200: curve not kept that far, no consent, too many
    requests) stops the catch-up and is noted with its HTTP code only; the days of a range count as
    asked only once Enedis has answered it.

    Hypothesis (M4, not testable without the real API): `dateFin` is excluded, as in collect_curve,
    and the half hour ending at midnight of `dateFin` belongs to the last day asked (parse_curve
    keys it by its start); a point of another day is ignored (`wanted`)."""
    api = _Paced(http or _client(), token, min_interval)
    today = today or datetime.now(ZoneInfo(tz)).date()
    start = max(date.fromisoformat(first_day), today - timedelta(days=CURVE_KEEP_DAYS))
    stop = today - timedelta(days=CURVE_REFRESH_DAYS)
    have = _curve_days(store, range(start.year, today.year + 1))
    absent = [
        start + timedelta(days=i)
        for i in range((stop - start).days)
        if not have.get((start + timedelta(days=i)).isoformat())
    ]
    wanted = {d.isoformat() for d in absent}
    for begin, end in reversed(day_ranges(absent, CURVE_CHUNK_DAYS)):
        resp = api.get(API_CURVE, {"pointId": prm, "dateDebut": begin.isoformat(), "dateFin": end.isoformat()})
        if resp.status_code != 200:
            tally.note(CURVE_SERIE, f"refus d'Enedis avant {end.isoformat()[:7]} (HTTP {resp.status_code}), arrêt")
            return
        body = _json(resp, "courbe_de_charge_consommation")
        _check_found(body, len(_points(body)), "courbe_de_charge_consommation")
        for i in range((end - begin).days):
            tally.asked(CURVE_SERIE, (begin + timedelta(days=i)).isoformat())
        added: set[str] = set()
        written: list[str] = []
        for key, wh in parse_curve(body, tz).items():
            curve = store.doc(curve_doc(key[:4])).get("curve", {})
            if key[:10] in wanted and key not in curve:
                store.put(curve_doc(key[:4]), "curve", key, None, wh)
                added.add(key[:10])
                written.append(key)
        _mark_read(store, written)
        for day in sorted(added):
            tally.added(CURVE_SERIE, day)
            wanted.discard(day)


CURVE_SERIE = "linky30"  # key of the catch-up tally (collector/rattrapage.py LABELS)


# ---------------------------------------------------------------- token dates (S-1.12)
def token_dates(token: str) -> tuple[str | None, str | None]:
    """(issued, expires) as YYYY-MM-DD when the Conso API token is a JWT carrying iat / exp
    (format à vérifier); None otherwise. The signature is not checked: these dates only
    drive a reminder, and the token itself is never stored."""
    parts = token.split(".")
    if len(parts) != 3:
        return None, None
    try:
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except ValueError:
        return None, None
    if not isinstance(payload, dict):
        return None, None

    def day(key: str) -> str | None:
        v = payload.get(key)
        if isinstance(v, int | float) and not isinstance(v, bool) and v > 0:
            with contextlib.suppress(OverflowError, OSError, ValueError):
                return datetime.fromtimestamp(v, UTC).date().isoformat()
        return None

    return day("iat"), day("exp")
