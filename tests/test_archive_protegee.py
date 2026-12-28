"""The owner's archive: a source that fails or returns less never removes stored data (#1130-#1137)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import test_room30 as t30

from collector import sync
from collector.budget import METER
from collector.model import WATER_HEATER, Home, Room
from collector.storage import Store


def test_a_later_backfill_keeps_the_water_heater_days_no_longer_served(tmp_path):
    """#1130: the hourly series is only served for a year, and a backfill stopped by the cap
    must not leave an empty water heater."""
    store = Store(tmp_path, "pw")
    old = (datetime.now(UTC).date() - timedelta(days=600)).isoformat()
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


def test_a_failed_30_min_window_is_neither_empty_nor_done(tmp_path):
    """#1131: an Intuis error is not an empty window: the history waits and is asked again."""
    store = Store(tmp_path, "pw")
    METER.reset()
    home = t30._home(("100",))
    down = t30.FakeIntuis(depth=200, fail="sum_energy")
    t30._run(store, down, home)
    t30._run(store, down, home, today=t30.TODAY + timedelta(days=1))
    assert not store.doc("room30").get("progress", {}).get("100", {}).get("done")

    t30._run(store, t30.FakeIntuis(depth=200), home, today=t30.TODAY + timedelta(days=1))
    days = store.doc("2026.room30")["rooms"]["100"]
    assert min(days) <= (t30.TODAY - timedelta(days=190)).isoformat()


def test_failed_temperatures_do_not_move_the_30_min_history_on(tmp_path):
    """#1131: an archive that holds temperatures waits for them; one that never had any goes on."""
    METER.reset()
    home = t30._home(("100",))
    never = Store(tmp_path / "never", "pw")
    t30._run(never, t30.FakeIntuis(depth=60, fail="temperature"), home)
    assert never.doc("room30")["progress"]["100"]["done"]

    had = Store(tmp_path / "had", "pw")
    had.put("2025", "temps", "100", "2025-12-01", [19.0, 19.0])
    t30._run(had, t30.FakeIntuis(depth=60, fail="temperature"), home)
    assert not had.doc("room30").get("progress", {}).get("100", {}).get("done")
    assert had.doc("2026.room30")["rooms"]["100"]  # the energy received is stored all the same
