"""The off-peak ranges (heures creuses) the household hands to the collection (#794).

They are typed in ⚙ Contrat et prix and stay on the device (web/src/offpeak.ts); « Faire expliquer ce
changement » seals them in the repository secret OFFPEAK_JSON, and the collection copies them into the
encrypted meta (`meta.offpeak`). Same shape as the app's `TypedRange`: minutes after midnight, an optional
« à compter du » day, an optional season (#797, D142: summer is 1 April → 31 October).

TypeScript and Python cannot share a function: `share_on` is held to the app's `shareOn` on the cases of
web/src/__fixtures__/offpeak-typed.json (AGENTS.md §5).
"""

from __future__ import annotations

import json
import re
from datetime import date

from .room30 import SLOTS

DAY = 1440
MAX_RANGES = 8  # web/src/offpeak.ts MAX_RANGES
SEASONS = ("summer", "winter")


class OffPeakError(ValueError):
    """Invalid OFFPEAK_JSON. Messages never quote the values (public log)."""


def season_of(day: str) -> str:
    """The season of a day « YYYY-MM-DD », read in its text (web/src/offpeak.ts seasonOf)."""
    return "summer" if "04-01" <= day[5:10] <= "10-31" else "winter"


def _is_day(value: object) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def parse_ranges(raw: str) -> list[dict]:
    """[{from, to, since?, season?}, ...] validated and normalised; raises OffPeakError."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as err:
        raise OffPeakError("JSON illisible") from err
    if not isinstance(data, list) or not data:
        raise OffPeakError("liste de plages attendue")
    if len(data) > MAX_RANGES:
        raise OffPeakError(f"plus de {MAX_RANGES} plages")
    out: list[dict] = []
    for i, r in enumerate(data, 1):
        if not isinstance(r, dict):
            raise OffPeakError(f"plage {i} : objet attendu")
        bounds = (r.get("from"), r.get("to"))
        if any(isinstance(m, bool) or not isinstance(m, int) or not 0 <= m < DAY for m in bounds):
            raise OffPeakError(f"plage {i} : minutes entre 0 et {DAY - 1} attendues")
        if bounds[0] == bounds[1]:
            raise OffPeakError(f"plage {i} : début et fin identiques")
        kept: dict = {"from": bounds[0], "to": bounds[1]}
        if r.get("since") is not None:
            if not _is_day(r["since"]):
                raise OffPeakError(f"plage {i} : date AAAA-MM-JJ attendue")
            kept["since"] = r["since"]
        if r.get("season") is not None:
            if r["season"] not in SEASONS:
                raise OffPeakError(f"plage {i} : saison inconnue")
            kept["season"] = r["season"]
        out.append(kept)
    return out


def slot_shares(ranges: list[dict]) -> list[float]:
    """Share (0..1) of each half hour of the day that is off-peak (web/src/offpeak.ts slotShares): a
    range over midnight goes on the next morning, a minute covered twice counts once."""
    on = [False] * DAY
    for r in ranges:
        for k in range((r["to"] - r["from"]) % DAY):
            on[(r["from"] + k) % DAY] = True
    return [sum(on[i * 30 : (i + 1) * 30]) / 30 for i in range(SLOTS)]


def group_on(typed: list[dict], day: str, season: str) -> list[dict]:
    """The typed ranges in force on `day` for `season`: of the last « à compter du » group started on or
    before it that has ranges for that season; [] when none has started."""
    groups: dict[str, list[dict]] = {}
    for r in typed:
        since = r.get("since") or ""
        if since <= day and r.get("season") in (None, season):
            groups.setdefault(since, []).append(r)
    return groups[max(groups)] if groups else []


def share_on(typed: list[dict], day: str) -> list[float] | None:
    """The off-peak share of each half hour of `day` under the typed ranges; None when none is in force."""
    ranges = group_on(typed, day, season_of(day))
    return slot_shares(ranges) if ranges else None
