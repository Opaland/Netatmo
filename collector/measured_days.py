"""D172: the days a comparison with the year before may count, the app's rule (web/src/measured-days.ts).

A lost day is not a saving: its kWh are missing while its cold is there, so a heating per degree day
over the whole span reads too low on the side that lost days. Both sides count the same days, those on
which every room compared was read, for the kWh and for the degree days. Held to the `common_days` cases
of web/src/__fixtures__/climat-egal.json by both test suites (AGENTS.md §5).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta


def minus_year(day: str) -> str:
    """The same day a year before (web/src/aggregate.ts minusYears): 29 February reads 28."""
    return f"{int(day[:4]) - 1}{day[4:]}" if day[5:] != "02-29" else f"{int(day[:4]) - 1}-02-28"


def too_few_days(kept: int, total: int) -> bool:
    """web/src/measured-days.ts tooFewDays: under a week and under half of the span, nothing is concluded."""
    return kept < total and kept < 7 and kept * 2 < total


def stopped_since(meta: dict) -> dict[str, str]:
    """The rooms switched off on purpose (#346), each with the day declared: from then on, no reading is a 0."""
    rows = [s for s in meta.get("stopped_rooms") or [] if isinstance(s, dict) and s.get("room") and s.get("from")]
    return {str(s["room"]): str(s["from"]) for s in rows}


@dataclass(frozen=True)
class CommonDays:
    now: set[str]  # the days kept of the span
    before: set[str]  # and of the year before
    rooms: list[str]  # the rooms compared
    out: set[str]  # the rooms read on half of the days or fewer, left out (TS `out`)
    kept: int
    total: int


def common_days(daily: dict[str, dict], first: str, last: str, stopped: dict[str, str] | None = None) -> CommonDays:
    """web/src/measured-days.ts commonDays: the days of [first, last] read, as the same day a year before,
    in every room of `daily`; a room read on half of them or fewer is left out rather than emptying them."""
    stopped = stopped or {}
    pfirst, plast = minus_year(first), minus_year(last)
    rooms = [r for r, ds in daily.items() if any(first <= d <= last or pfirst <= d <= plast for d in ds)]

    def off(room: str, day: str) -> bool:
        return stopped.get(room, "9999") <= day

    def read(room: str, day: str) -> bool:
        if day in daily[room]:
            return True
        if not off(room, day):
            return False
        # a day lost for every other device says nothing of the room switched off either
        others = [r for r in daily if daily[r] and not off(r, day)]
        return not others or any(day in daily[r] for r in others)

    span = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
    days = [(date.fromisoformat(first) + timedelta(days=i)).isoformat() for i in range(span)]
    both = {r: {d for d in days if read(r, d) and read(r, minus_year(d))} for r in rooms}
    # lost for every device on one side: no room is to blame
    some = [d for d in days if any(read(r, d) for r in rooms) and any(read(r, minus_year(d)) for r in rooms)]
    left = [r for r in rooms if sum(d in both[r] for d in some) * 2 > len(some)]
    kept = [d for d in some if all(d in both[r] for r in left)] if left else []
    return CommonDays(set(kept), {minus_year(d) for d in kept}, left, set(rooms) - set(left), len(kept), span)
