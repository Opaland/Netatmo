"""Meross smart plugs through the Meross cloud (#701): the daily history of each plug, finished days only.

Optional source, never fatal (like Shelly): run by `sync` only when the secrets MEROSS_EMAIL and
MEROSS_PASSWORD exist. Decisions of the owner of 02/12/2026 (docs/bmad/decisions.md): D106 a (the
main account, without double authentication, a new login every night), D107 a (the library
`meross_iot`, collector/meross_cloud.py), D108 a (a document of its own, nothing moved from
`shelly.enc.json`), D109 a (the daily history only: one login per night, nothing in the hourly
snapshot).

Each night: one login, the device list, per online device its abilities and, when it announces
`ConsumptionX` (or `Consumption`), its daily history `[{"date": "AAAA-MM-JJ", "value": Wh}]`
(meross_iot/controller/mixins/consumption.py:21-45); then the logout in a `finally`. The
diagnostic of 02/12 (run 46862479343, #701) saw the current day in the answer: only the days
BEFORE the current day of the home (its time zone, from Intuis) are kept.

Rules of the real data (AGENTS.md § 1, PROJET.md § 7):
- a day already kept is NEVER rewritten: a later answer with another value is counted
  (`differ`, a count in the public log) and left alone;
- a plug offline, without history, or whose answer fails leaves its days absent: never a 0
  written for it (A22). A day the cloud reports at 0 Wh is not kept either: the cloud gives 0 for
  a plug that was unplugged or offline all day, which a real 0 cannot be told from (counted);
- an answer of an unknown form raises FormatError once every plug was read: the source is marked
  failed, the other sources go on, the days already read from the other plugs are kept.

Document `meross.enc.json` (encrypted like every other; the plugs are keyed m0, m1…, never p0,
which is Shelly's; the uuid is never stored, only its salted hash, collector/storage.py KeyMap):
  {"plug_keys": {"salt": "<hex>", "keys": {"<sha256(salt:uuid)[:16]>": "m0"}},
   "plugs":     {"m0": {"name": "<name in the Meross app>"}},
   "daily":     {"m0": {"YYYY-MM-DD": Wh}}}

Nothing about a plug (uuid, name, value, date) is ever logged: GitHub Actions logs are public.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from . import redact
from .budget import METER, CallCapReached
from .errors import SourceError
from .meross_cloud import (
    ABILITY,
    AUTH_CODES,
    CALL_TIMEOUT,
    DEFAULT_API_BASE,
    LOGIN_TEXT,
    MISSING_LIBRARY,
    Cloud,
    Device,
    MerossCloud,
    abilities_of,
    classify,
    end_session,
    history_namespace,
    library_installed,
    list_devices,
    silence_library_logs,
    timed,
)
from .schema import FormatError
from .storage import KeyMap, Store
from .texte import nombre

log = logging.getLogger(__name__)

SOURCE = "Meross"
DOC = "meross"
PREFIX = "m"  # never "p": the Shelly plugs are p0, p1… (#701 critère 2)
NAME_MAX = 60


class MerossError(SourceError):
    """Messages never quote the e-mail, a uuid, a name or a value (public log)."""

    source = "Meross"


# ---------------------------------------------------------------- the answer (pure)
def read_history(payload: object, key: str, endpoint: str = "ConsumptionX") -> tuple[dict[str, float], int]:
    """({day: Wh}, days reported at 0) of a daily-history answer `{key: [{"date", "value"}, …]}`.

    Pure. Raises FormatError when the answer is not a list of such entries (a field path, never a
    value). A date read twice with two values is ambiguous: neither is kept (it stays absent and is
    asked again the next night). The values are kept as the cloud gives them, in Wh."""
    if not isinstance(payload, dict) or not isinstance(payload.get(key), list):
        raise FormatError(SOURCE, endpoint, key, "absent ou n'est pas une liste")
    days: dict[str, float] = {}
    twice: set[str] = set()
    zeros = 0
    for i, row in enumerate(payload[key]):
        if not isinstance(row, dict):
            raise FormatError(SOURCE, endpoint, f"{key}[{i}]", "n'est pas un objet")
        day, value = row.get("date"), row.get("value")
        try:
            if not isinstance(day, str) or len(day) != 10:
                raise ValueError
            date.fromisoformat(day)
        except ValueError:
            raise FormatError(SOURCE, endpoint, f"{key}[{i}].date", "n'est pas une date AAAA-MM-JJ") from None
        if isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value) or value < 0:
            raise FormatError(SOURCE, endpoint, f"{key}[{i}].value", "n'est pas une énergie positive")
        if value == 0:
            zeros += 1
            continue
        if day in days and days[day] != value:
            twice.add(day)
        days[day] = float(value)
    for day in twice:
        del days[day]
    return days, zeros


def finished(days: dict[str, float], today: date) -> dict[str, float]:
    """The days strictly before `today` (the current day of the home): a day still running is never
    kept, since a kept day is never rewritten."""
    limit = today.isoformat()
    return {d: v for d, v in days.items() if d < limit}


# ---------------------------------------------------------------- the night
@dataclass
class Counts:
    """What the public log and the job summary may say: counts only."""

    plugs: int = 0
    online: int = 0
    with_history: int = 0
    added: int = 0  # finished days written tonight
    kept: int = 0  # finished days already in the archive, left as they were
    differ: int = 0  # ... of which the cloud now gives another value (never rewritten)
    current: int = 0  # days of the answer not finished yet (the current day), not written
    zeros: int = 0  # days reported at 0 Wh, not written
    failed: int = 0  # online plugs whose abilities or history could not be read
    # ... why: class names only, never a message (public log: no name, no identifier)
    failures: set[str] = field(default_factory=set)
    unmetered: int = 0  # online devices without any consumption history (a switch)
    logout: str = ""
    format_error: FormatError | None = field(default=None, repr=False)


def plug_keys(store: Store) -> KeyMap:
    return KeyMap(store, DOC, PREFIX, field="plug_keys", reserved=set(store.doc(DOC).get("plugs", {})))


def keep(store: Store, key: str, days: dict[str, float], counts: Counts) -> None:
    """Write the finished days of plug `key` that the archive has not: a kept day is never rewritten."""
    have = store.doc(DOC).get("daily", {}).get(key, {})
    for day, wh in sorted(days.items()):
        if day in have:
            counts.kept += 1
            if round(float(have[day]), 1) != round(wh, 1):
                counts.differ += 1
            continue
        store.put(DOC, "daily", key, day, round(wh, 1))
        counts.added += 1


async def _call(make: Callable[[], Any], timeout: float) -> Any:
    """One call to the cloud, counted against MAX_CALLS_MEROSS (collector/budget.py); the logout is
    not counted, so that a cap reached never skips it."""
    with METER.call("meross"):
        return await timed(make(), timeout)


async def _plug(
    cloud: Cloud, store: Store, keys: KeyMap, d: Device, today: date, counts: Counts, timeout: float
) -> None:
    key = keys.key(d.uuid)
    name = (d.name or "").strip()[:NAME_MAX] or f"Prise {key[len(PREFIX) :]}"
    store.put(DOC, "plugs", key, None, {**(store.doc(DOC).get("plugs", {}).get(key) or {}), "name": name})
    if not d.online:  # manager.py:437-449: an offline device is not asked; its days stay absent
        return
    counts.online += 1
    try:
        abilities = abilities_of(await _call(lambda: cloud.ask(d, ABILITY, {}), timeout))
    except CallCapReached:
        raise
    except Exception as err:  # noqa: BLE001 - the days stay absent and are asked again tomorrow
        counts.failed += 1
        counts.failures.add(type(err).__name__)
        return
    wanted = history_namespace(abilities) if abilities is not None else None
    if wanted is None:
        if abilities is None:
            counts.failed += 1
            counts.failures.add("réponse illisible")
        else:
            counts.unmetered += 1
        return
    namespace, answer_key = wanted
    try:
        answer = await _call(lambda: cloud.ask(d, namespace, {"channel": 0}), timeout)
    except CallCapReached:
        raise
    except Exception as err:  # noqa: BLE001
        counts.failed += 1
        counts.failures.add(type(err).__name__)
        return
    counts.with_history += 1
    try:
        days, zeros = read_history(answer, answer_key, namespace.rsplit(".", 1)[1])
    except FormatError as err:
        counts.format_error = counts.format_error or err
        return
    counts.zeros += zeros
    done = finished(days, today)
    counts.current += len(days) - len(done)
    keep(store, key, done, counts)


async def collect_async(store: Store, cloud: Cloud, tz: str, now: datetime | None = None,
                        timeout: float = CALL_TIMEOUT) -> Counts:  # fmt: skip
    """One login, the devices, the history of each online plug; the logout in a `finally`."""
    today = (now or datetime.now(UTC)).astimezone(ZoneInfo(tz)).date()
    counts = Counts()
    try:
        try:
            await _call(cloud.login, timeout)
        except CallCapReached:
            raise
        except Exception as err:  # noqa: BLE001 - a code, never the library's message
            code = classify(err)
            raise MerossError(
                f"Meross : connexion en échec ({LOGIN_TEXT.get(code, code)})", auth=code in AUTH_CODES
            ) from None
        try:
            with METER.call("meross"):
                devices = await list_devices(cloud, timeout)
        except CallCapReached:
            raise
        except Exception as err:  # noqa: BLE001
            raise MerossError(f"Meross : liste des appareils en échec ({classify(err)})") from None
        keys = plug_keys(store)
        counts.plugs = len(devices)
        try:
            for d in devices:
                await _plug(cloud, store, keys, d, today, counts, timeout)
        finally:
            keys.save()
        return counts
    finally:
        counts.logout = await end_session(cloud, timeout)


def collect(store: Store, email: str, password: str, tz: str, api_base: str = "", now: datetime | None = None,
            cloud: Cloud | None = None) -> Counts:  # fmt: skip
    """The Meross source of `sync`. Returns counts only; raises MerossError (connection, device list,
    missing library) or FormatError (an answer of an unknown form, after every plug was read)."""
    silence_library_logs()
    redact.register(email, password)
    if cloud is None:
        if not library_installed():
            raise MerossError(f"Meross : {MISSING_LIBRARY}")
        cloud = MerossCloud(email, password, (api_base or DEFAULT_API_BASE).rstrip("/"))
    counts = asyncio.run(collect_async(store, cloud, tz, now))
    log.info("Meross : %s", note(counts) or "rien à signaler")
    if counts.format_error is not None:
        raise counts.format_error
    return counts


def note(c: Counts) -> str | None:
    """Informative note for the sources state and the job summary (counts only)."""
    if not c.plugs:
        return "aucun appareil dans ce compte Meross"
    parts = [
        f"{nombre(c.plugs, 'prise')}, {c.online} en ligne, {c.with_history} avec historique",
        f"{nombre(c.added, 'jour terminé ajouté', 'jours terminés ajoutés')}, {c.kept} déjà gardés",
    ]
    if c.differ:
        parts.append(f"{c.differ} dont la valeur a changé dans le cloud (non réécrits)")
    if c.zeros:
        parts.append(f"{c.zeros} à 0 Wh non gardés")
    if c.failed:
        why = f" ({', '.join(sorted(c.failures))})" if c.failures else ""
        parts.append(f"{nombre(c.failed, 'prise')} sans réponse{why}, rattrapée{'s' if c.failed > 1 else ''} demain")
    if c.logout and c.logout != "ok":
        parts.append(f"déconnexion en échec ({c.logout})")
    return " ; ".join(parts)
