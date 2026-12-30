"""S-12.5: prolonged cold in a living room, checked by the nightly collection.

Configuration: the repository secret COLD_ALERT_JSON (#497: sealed in the browser like the other
household settings, read by the collector through ``household_setting``; disabled when unset),
for example ``{"threshold": 14, "days": 1, "rooms": ["1234567890", "70:ee:50:00:00:01"]}``:
Intuis room ids (radiator probe, daily mean) or indoor station modules (daily mean).

A room is « cold » when its daily mean stayed below the threshold on its last ``days``
measured days (a daily mean covers 24 h; the day of the collection, still under way, is not one of
them, nor is a day the next collections never read again once over, #1157). A day without a reading
counts neither for nor against, up to MAX_SILENT_DAYS in a row (#1190). Same rule as the web app (web/src/cold.ts).

Public output only: the alert file lists pseudonyms (« Pièce A » = first room of the list) and the first
cold day of each, never a room name, an id or a temperature; the log prints counts. The real names are shown
by the app (Paramètres → Alerte froid prolongé), on the owner's devices only.
"""

from __future__ import annotations

import json
import math
import os
from collections.abc import Collection
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from .devices import stopped_on
from .reglages import alert_text
from .storage import Store

MAX_ROOMS = 10
MAX_SILENT_DAYS = 2  # days in a row without a reading before nothing is said of a room (web/src/cold.ts)


class ColdError(ValueError):
    """Invalid COLD_ALERT_JSON. Messages never quote the values (public log)."""


def parse_cold_alert(raw: str) -> dict | None:
    """Validated configuration, None when disabled (empty list of rooms)."""
    try:
        data = json.loads(raw)
    except ValueError as err:
        raise ColdError("JSON illisible") from err
    if not isinstance(data, dict):
        raise ColdError("objet attendu")
    threshold = data.get("threshold")
    days = data.get("days", 1)
    rooms = data.get("rooms")
    if isinstance(threshold, bool) or not isinstance(threshold, int | float) or not 5 <= threshold <= 22:
        raise ColdError("seuil hors de 5 à 22 °C")
    if isinstance(days, bool) or not isinstance(days, int) or not 1 <= days <= 7:
        raise ColdError("durée hors de 1 à 7 jours")
    if not isinstance(rooms, list) or not all(isinstance(r, str) and 0 < len(r) <= 64 for r in rooms):
        raise ColdError("liste de pièces attendue")
    rooms = list(dict.fromkeys(rooms))
    if len(rooms) > MAX_ROOMS:
        raise ColdError(f"plus de {MAX_ROOMS} pièces")
    if not rooms:
        return None
    return {"threshold": threshold, "days": days, "rooms": rooms}


def cold_unreadable(raw: str) -> bool:
    """A setting is there and cannot be read: the rooms to follow are unknown, nothing is judged (#1174)."""
    try:
        if raw.strip():
            parse_cold_alert(raw)
    except ColdError:
        return True
    return False


def cold_config(raw: str, warn) -> dict | None:
    """COLD_ALERT_JSON if set and valid; None otherwise (an invalid value is reported, not quoted)."""
    raw = raw.strip()
    if not raw:
        return None
    try:
        return parse_cold_alert(raw)
    except ColdError as err:
        warn(f"Réglage COLD_ALERT_JSON ignoré ({err}) : alerte froid désactivée")
        return None


def pseudonym(i: int) -> str:
    return f"Pièce {chr(65 + i % 26)}"


def daily_means(store: Store, room: str) -> dict[str, float]:
    """Daily mean temperature of an Intuis room (radiator probe) or of a station module, without the
    means of a few hours (`Store.partial_means`, #1157)."""
    out: dict[str, float] = {}
    for year in store.years():
        for day, v in store.doc(str(year)).get("temps", {}).get(room, {}).items():
            if isinstance(v, list) and v and isinstance(v[0], int | float):
                out[day] = float(v[0])
    for day, v in store.doc("station").get("daily", {}).get(room, {}).items():
        if isinstance(v, list) and len(v) > 2 and isinstance(v[2], int | float):
            out[day] = float(v[2])
    for day in store.partial_means.get(room, []):
        out.pop(day, None)
    return out


def _measured(means: dict[str, float], collected: str | None) -> dict[str, float]:
    """The means that count: finite (#841), and not of `collected`, the home's day of the collection (#1150)."""
    return {d: v for d, v in means.items() if math.isfinite(v) and (collected is None or d < collected)}


def cold_status(
    means: dict[str, float], threshold: float, days: int, archive_last: str, collected: str | None = None
) -> tuple[str, int]:
    """("cold" | "ok" | "stale", measured days below the threshold in a row, ending on the last reading).
    Up to MAX_SILENT_DAYS days without a reading do not cut the series and are not counted (#1190).
    A mean that is not a finite number is no reading (web/src/cold.ts coldStatus, #841), nor is the one
    of `collected`, the home's day of the collection: a few hours, not 24 (#1150)."""
    means = _measured(means, collected)
    if not means:
        return "stale", 0
    ordered = sorted(means)
    last = ordered[-1]
    if date.fromisoformat(last) < date.fromisoformat(archive_last) - timedelta(days=MAX_SILENT_DAYS):
        return "stale", 0
    streak = 0
    after = date.fromisoformat(last)
    for day in reversed(ordered):
        silent = (after - date.fromisoformat(day)).days - 1
        if silent > MAX_SILENT_DAYS or means[day] >= threshold:
            break
        streak += 1
        after = date.fromisoformat(day)
    return ("cold" if streak >= days else "ok"), streak


def cold_alerts(
    store: Store, cfg: dict | None, today: date | None = None, stopped: list[dict] | None = None
) -> tuple[list[str], dict[str, int], list[str]]:
    """Lines for the public issue (pseudonyms only), counts for the log, and the pseudonyms of the rooms
    not judged. #1174: a followed room
    without recent reading (« sans_mesure ») is not judged, and an open alert waits for it; a room
    switched off on purpose (`stopped`) is expected to be silent and holds nothing."""
    counts = {"suivies": 0, "froides": 0, "sans_mesure": 0}
    last = store.last_day()
    if not cfg:
        return [], counts, []
    if not last:
        everyone = [pseudonym(i) for i in range(len(cfg["rooms"]))]
        return [], {**counts, "suivies": len(everyone), "sans_mesure": len(everyone)}, everyone
    zone = store.meta.get("home", {}).get("timezone") or "Europe/Paris"
    collected = (today or datetime.now(ZoneInfo(zone)).date()).isoformat()
    lines, silent = [], []
    for i, room in enumerate(cfg["rooms"]):
        counts["suivies"] += 1
        means = daily_means(store, room)
        status, streak = cold_status(means, cfg["threshold"], cfg["days"], last, collected)
        if status == "stale":
            if not stopped_on(stopped, room, last):
                counts["sans_mesure"] += 1
                silent.append(pseudonym(i))
        elif status == "cold":
            counts["froides"] += 1
            # the first cold day, never a day count: a line that changes every night would comment the issue
            # and notify every night (as `expiry_alerts`, #1175)
            since = sorted(_measured(means, collected))[-streak]
            # measured days: one or two without a reading may stand between them (#1190)
            lines.append(
                f"{pseudonym(i)} : sous le seuil choisi tous les jours relevés depuis le {since} (moyenne journalière)"
            )
    return lines, counts, silent


def letters_moved(before: dict | None, cfg: dict | None) -> list[str]:
    """The pseudonyms that named another room the night before (the followed rooms were changed): what the
    open issue says of them is about the other room."""
    old, new = ((c or {}).get("rooms") or [] for c in (before, cfg))
    return [pseudonym(i) for i, (a, b) in enumerate(zip(old, new, strict=False)) if a != b]


REMPLACEE = "remplacee"  # first line of COLD_FILE when a cold room has a moved letter: told, even the same text
ATTENTE = "attente"  # none cold among the rooms measured, but one was not: the open alert says so and waits


def write_cold_file(
    lines: list[str], counts: dict[str, int], silent: list[str], unreadable: bool = False, moved: Collection[str] = ()
) -> None:
    """One line per cold room for the workflow's alert issue (never a name or a value), else a word
    (`alert_text`): nothing when no followed room has a recent reading or the setting is `unreadable`.
    After the lines, « ~ » and the pseudonym of each room not judged: the issue may say it is cold, and goes
    on saying so until it is measured again; « ! » when its letter `moved`: what the issue says is about
    another room, and is taken back (#1190)."""
    path = os.environ.get("COLD_FILE")
    if not path:
        return
    text = alert_text(lines, not counts["sans_mesure"] and not unreadable)
    if not text and (counts["suivies"] > counts["sans_mesure"] or any(name in moved for name in silent)):
        text = f"{ATTENTE}\n"
    if any(line.startswith(f"{name} :") for line in lines for name in moved):
        text = f"{REMPLACEE}\n{text}"
    if text:
        text += "".join(f"{'!' if name in moved else '~'} {name}\n" for name in silent)
    Path(path).write_text(text, encoding="utf-8")
