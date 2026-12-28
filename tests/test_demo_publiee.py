"""The committed demo (web/public/demo) says what the generator says: its example of « Analyse IA »
used to contradict « Expliquer un mois » after the text was fixed in demo.py only."""

from pathlib import Path

import pytest

from collector.demo import EXAMPLE_INSIGHT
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
