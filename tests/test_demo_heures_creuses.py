"""#1041: the demo has one share of off-peak hours. « Mes plannings » reads the half hours of the rooms,
« Usages » the daily tariff records: both must say the same (they said 4 % and 32 %)."""

from datetime import date

import pytest

from collector import demo, room30
from collector.storage import Store

TODAY = date(2026, 11, 9)  # the day of the published demo


@pytest.fixture(scope="module")
def store(tmp_path_factory):
    out = tmp_path_factory.mktemp("demo")
    demo.generate(out, today=TODAY)
    return Store(out, "demo")


def _share(hp: float, hc: float) -> float:
    return hc / (hp + hc)


def _half_hours(store):
    """{room: {day: (hp, hc)}} in Wh, days with energy only."""
    out: dict = {}
    for room, days in store.doc("2026.room30")["rooms"].items():
        for day, cols in days.items():
            hp, hc = (sum(v or 0 for v in room30.unpack(c)) for c in cols[:2])
            if hp + hc:
                out.setdefault(room, {})[day] = (hp, hc)
    return out


def test_the_tariffs_of_a_day_with_half_hours_are_theirs(store):
    tariffs = store.doc("2026")["tariffs"]
    checked = 0
    for room, days in _half_hours(store).items():
        for day, (hp, hc) in days.items():
            record = tariffs.get(room, {}).get(day)
            if record:
                checked += 1
                # the half hours are rounded to the Wh: a few Wh of play on a small day
                assert _share(record[1], record[2]) == pytest.approx(_share(hp, hc), abs=0.02), (room, day)
    assert checked > 100


def test_the_older_tariffs_follow_the_share_of_the_half_hours(store):
    """Before the half hours, a room's share is the one they give: not a second constant."""
    for room, days in _half_hours(store).items():
        want = _share(sum(v[0] for v in days.values()), sum(v[1] for v in days.values()))
        records = store.doc("2025")["tariffs"].get(room, {}).values()
        assert records, room
        got = _share(sum(r[1] for r in records), sum(r[2] for r in records))
        assert got == pytest.approx(want, abs=0.005), room


def test_demo_sans_releve_par_tarif(tmp_path):
    """#1064: a day before the half hours exist leaves no split to take; the demo is still built."""
    demo.generate(tmp_path, today=date(2025, 1, 1))
