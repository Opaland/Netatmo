"""The owner's archive: a source that fails or returns less never removes stored data (#1130-#1137)."""

from __future__ import annotations

from datetime import date, timedelta

from collector import sync
from collector.model import WATER_HEATER, Home, Room
from collector.storage import Store


def test_a_later_backfill_keeps_the_water_heater_days_no_longer_served(tmp_path):
    """#1130: the hourly series is only served for a year, and a backfill stopped by the cap
    must not leave an empty water heater."""
    store = Store(tmp_path, "pw")
    old = (date.today() - timedelta(days=600)).isoformat()
    store.merge("W", old, 6000.0)
    store.put(f"{old[:4]}.hourly", "hourly", "W", f"{old}T02", 2000.0)
    home = Home("h", "n", "Europe/Paris", "b", [Room("W", "x", WATER_HEATER, [])], water_heaters={"mod": "W"})

    class Stopped(sync.Syncer):
        def home(self):
            return home

        def detect_strategy(self, h, now):
            return ("home", "sum_energy_elec")

        def _backfill(self, *args):
            pass  # nothing served any more

        def _hourly(self, *args):
            return 0

        def _room30(self, *args, **kwargs):
            pass

    Stopped(object(), store).run(backfill=True, save=False)  # type: ignore[arg-type]
    assert store.daily()["W"] == {old: 6000.0}
    assert store.doc(f"{old[:4]}.hourly")["hourly"]["W"] == {f"{old}T02": 2000.0}
