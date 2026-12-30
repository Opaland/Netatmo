"""The committed demo (web/public/demo) says what the generator says: its example of « Analyse IA »
used to contradict « Expliquer un mois » after the text was fixed in demo.py only."""

from pathlib import Path

import pytest

from collector.demo import EXAMPLE_INSIGHT, HEAT_ROOMS, HEAT_SPELLS
from collector.room30 import unpack
from collector.storage import Store

PUBLISHED = Path(__file__).resolve().parents[1] / "web" / "public" / "demo"


def test_published_example_is_the_text_of_the_generator():
    assert Store(PUBLISHED, "demo").doc("insights")["markdown"] == EXAMPLE_INSIGHT


def test_published_tariffs_follow_the_published_half_hours():
    """#1041: the committed files were generated again with the one share of off-peak hours."""
    store = Store(PUBLISHED, "demo")
    tariffs = store.doc("2026")["tariffs"]
    checked = 0
    for room, days in store.doc("2026.room30")["rooms"].items():
        for day, cols in days.items():
            hp, hc = (sum(v or 0 for v in unpack(c)) for c in cols[:2])
            record = tariffs.get(room, {}).get(day)
            if record and hp + hc:
                checked += 1
                assert record[2] / (record[1] + record[2]) == pytest.approx(hc / (hp + hc), abs=0.02), (room, day)
    assert checked > 100


def test_the_committed_demo_holds_its_hot_spells():
    """#1197: the two hot spells are in the committed demo, in both summers, and no radiator ran then
    (they were added without moving a consumption figure)."""
    store = Store(PUBLISHED, "demo")
    for first, last, _peak, _rooms in HEAT_SPELLS:
        hours = store.doc(f"{first.year}.station_h")["hourly"]["m2"]
        inside = [v[0] for h, v in hours.items() if first.isoformat() <= h[:10] <= last.isoformat()]
        assert len(inside) == 24 * ((last - first).days + 1)
        assert max(inside) > 28
        for rid in HEAT_ROOMS:
            days = store.year(first.year).get(rid, {})
            assert days or rid == "r-cuisine"  # its radiator is switched off since October 2025
            assert not any(wh for d, wh in days.items() if first.isoformat() <= d <= last.isoformat()), rid
