"""#804: the demo's rooms cool at a known speed once their radiator stops, each at its own.

The app measures that speed from the half hours (web/src/cooling.ts, tested on its own synthetic
series); here: the demo's half hours do hold the time constants written in collector/demo.py, so
that the card of the demo has something true to find."""

from datetime import date, timedelta
from statistics import median

import pytest

from collector import demo, room30
from collector.storage import Store

TODAY = date(2026, 11, 9)


@pytest.fixture(scope="module")
def store(tmp_path_factory) -> Store:
    out = tmp_path_factory.mktemp("demo-refroidissement")
    demo.generate(out, today=TODAY)
    return Store(out, "demo")


def _nights(store: Store, rid: str) -> list[float]:
    """1 / hours: one figure per night, from the half hours at 0 Wh between midnight and 6 h."""
    outdoor = store.doc("weather")["outdoor"]
    out = []
    for day, cols in sorted(store.doc(f"{TODAY.year}.room30")["rooms"].get(rid, {}).items()):
        hp, hc, t = (room30.unpack(c) for c in cols[:3])
        d = date.fromisoformat(day)
        if d == date(2026, 10, 25):  # the clock change: 02:00 lasts two hours
            continue
        idle = [i for i in range(12) if hp[i] == 0 and hc[i] == 0 and t[i] is not None]
        if idle != list(range(12)) or hp[47] is None:
            continue
        cold = demo.night_outdoor(outdoor, d, 0)
        gap = sum(t[i] - cold for i in range(11)) / 11
        if gap >= 5 and max(t[i + 1] - t[i] for i in range(11)) < 0.3:
            out.append((t[0] - t[11]) / (gap * 5.5))
    return out


def test_each_room_cools_at_its_own_time_constant(store):
    found = {}
    for rid in ("r-salon", "r-ch1", "r-ch2", "r-sdb", "r-bureau"):
        nights = _nights(store, rid)
        assert len(nights) >= 10, rid  # enough nights for the app to show a figure (cooling.ts MIN_NIGHTS)
        found[rid] = 1 / median(nights)
        assert found[rid] == pytest.approx(demo.COOLING_TAU[rid], rel=0.1), rid
    # different on purpose: the parents' bedroom loses more than twice as fast as the living room
    assert sorted(found, key=found.get) == ["r-ch1", "r-sdb", "r-ch2", "r-bureau", "r-salon"]
    assert found["r-salon"] > 2 * found["r-ch1"]


def test_a_cooling_room_does_not_heat_and_the_day_still_adds_up(store):
    hourly = store.doc(f"{TODAY.year}.hourly")["hourly"]
    for rid in ("r-salon", "r-ch1"):
        for day, cols in store.doc(f"{TODAY.year}.room30")["rooms"][rid].items():
            hp, hc = room30.unpack(cols[0]), room30.unpack(cols[1])
            total = sum(hourly[rid].get(f"{day}T{h:02d}", 0.0) for h in range(24))
            assert sum(hp) + sum(hc) == pytest.approx(total, abs=30), (rid, day)  # rounded half hours


def test_the_night_outdoor_temperature_is_the_one_the_app_uses():
    outdoor = {"2026-01-10": [2.0, 9.0, 6.0], "2026-01-11": [1.0, 8.0, 5.0]}
    d = date(2026, 1, 10)
    assert demo.night_outdoor(outdoor, d, 44) == 3.5  # the evening: (mean of the 10th + min of the 11th) / 2
    assert demo.night_outdoor(outdoor, d + timedelta(days=1), 6) == 3.5  # the same night, after midnight
    assert demo.night_outdoor(outdoor, d, 6) is None  # the night before: no 9th
