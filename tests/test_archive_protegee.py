"""The owner's archive: a source that fails or returns less never removes stored data (#1130-#1137)."""

from __future__ import annotations

import argparse
import contextlib
import json
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
import test_room30 as t30

from collector import __main__ as main
from collector import enedis, homeassistant, insights, room30, station, sync
from collector.api import ApiError
from collector.budget import METER
from collector.config import Settings
from collector.model import HEATING, WATER_HEATER, Home, Room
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


def test_a_zero_of_one_measure_family_does_not_replace_what_another_gave(tmp_path):
    """#1150: when a family is refused, one family alone is read that night; the energy of a room filed under
    another is then 0. The archived day (and hour) stays; a zero of all the families is the measure."""
    midnight = int(datetime(2026, 12, 1, tzinfo=ZoneInfo("Europe/Paris")).timestamp())
    home = Home("h", "n", "Europe/Paris", "b", [Room("R", "x", HEATING, []), Room("S", "y", HEATING, [])])

    def night(strategy, read):
        syncer = sync.Syncer(object(), store)  # type: ignore[arg-type]
        syncer.strategy = strategy
        syncer._fetch_with = lambda *_a, **_k: read  # type: ignore[method-assign]
        syncer._merge(home, read)
        syncer._hourly(home, strategy, 0, 1)
        hours = store.doc("2026.hourly")["hourly"]
        return {rid: (days["2026-12-01"], hours[rid]["2026-12-01T00"]) for rid, days in store.daily().items()}

    store = Store(tmp_path, "pw")
    assert night(("home", sync.ALL), {"R": [(midnight, 900.0)]}) == {"R": (900.0, 900.0)}
    alone = {"R": [(midnight, 0.0)], "S": [(midnight, 0.0)]}
    assert night(("home", sync.TARIFFS), alone) == {"R": (900.0, 900.0), "S": (0.0, 0.0)}
    assert night(("home", sync.TARIFFS), {"R": [(midnight, 950.0)]})["R"] == (950.0, 950.0)
    assert night(("home", sync.ALL), {"R": [(midnight, 0.0)]})["R"] == (0.0, 0.0)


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


def _linky(pmax):
    """A Conso API answering one day of consumption per day asked; `pmax` handles the other series."""
    asked: list[tuple[str, str]] = []

    def handler(request):
        endpoint = request.url.path.rsplit("/", 1)[-1]
        d0 = date.fromisoformat(request.url.params["dateDebut"])
        d1 = date.fromisoformat(request.url.params["dateFin"])
        asked.append((endpoint, d0.isoformat()))
        if endpoint.startswith("puissance"):
            return pmax(request, d0, d1)
        return httpx.Response(200, json=_days(d0, d1, "Wh"))

    return httpx.Client(transport=httpx.MockTransport(handler)), asked


def _days(d0, d1, unit):
    points = [{"d": (d0 + timedelta(days=i)).isoformat(), "v": "5"} for i in range((d1 - d0).days)]
    return {"grandeur": [{"unite": unit, "points": points}]}


def _timeout(request, d0, d1):
    raise httpx.ReadTimeout("x", request=request)


def _html(request, d0, d1):
    return httpx.Response(200, text="<html>maintenance</html>")


@pytest.mark.parametrize("pmax", [_timeout, _html])
def test_an_error_on_the_maximum_power_keeps_the_daily_consumption(tmp_path, pmax):
    """#1132: the daily totals received are stored before the maximum power is asked."""
    store = Store(tmp_path, "pw")
    first = (datetime.now(UTC).date() - timedelta(days=20)).isoformat()
    http, _ = _linky(pmax)
    with contextlib.suppress(Exception):
        enedis.collect(store, "t", "1" * 14, first, "Europe/Paris", http=http, min_interval=0)
    assert len(store.doc("linky").get("daily", {})) >= 19


def test_a_hole_in_the_maximum_power_is_asked_again(tmp_path):
    """#1133: the maximum power resumes from its own first hole, not from the daily totals."""
    store = Store(tmp_path, "pw")
    first = (datetime.now(UTC).date() - timedelta(days=100)).isoformat()
    refused, _ = _linky(lambda request, d0, d1: httpx.Response(503))
    enedis.collect(store, "t", "1" * 14, first, "Europe/Paris", http=refused, min_interval=0)
    served, _ = _linky(lambda request, d0, d1: httpx.Response(200, json=_days(d0, d1, "VA")))
    enedis.collect(store, "t", "1" * 14, first, "Europe/Paris", http=served, min_interval=0)
    linky = store.doc("linky")
    assert min(linky["pmax"]) == min(linky["daily"]) == first

    complete, asked = _linky(lambda request, d0, d1: httpx.Response(200, json=_days(d0, d1, "VA")))
    enedis.collect(store, "t", "1" * 14, first, "Europe/Paris", http=complete, min_interval=0)
    start = (datetime.now(UTC).date() - timedelta(days=11)).isoformat()
    assert all(d >= start for _endpoint, d in asked), "no hole left: only the last days again"


@pytest.mark.parametrize("hour", [0, 13])
def test_the_noise_re_read_starts_at_local_midnight(tmp_path, hour):
    """#1134: a day re-read from noon would replace the count of the whole day by half of it; nor
    does a shorter answer replace a stored day."""
    paris = ZoneInfo("Europe/Paris")
    store = Store(tmp_path, "pw")
    now = int(datetime(2026, 12, 20, 20, tzinfo=paris).timestamp())
    for day in ("2026-12-17", "2026-12-19"):
        store.put("station", "noise", "m0", day, {"n": 24, "loud": 8})
    st = station.Station(store, "a", "b", "c", http=object(), noise=True)  # type: ignore[arg-type]

    def points(device, module, types, begin, end):
        start = (begin // 3600 + 1) * 3600 if begin % 3600 else begin
        rows = [
            (t, [60.0 if 8 <= datetime.fromtimestamp(t, paris).hour < 16 else 40.0]) for t in range(start, end, 3600)
        ]
        return [r for r in rows if datetime.fromtimestamp(r[0], paris).day != 18 or r[0] % 86400 == hour * 3600]

    st._hourly_points = points  # type: ignore[method-assign]
    store.put("station", "noise", "m0", "2026-12-18", {"n": 24, "loud": 8})
    st.collect_noise("m0", {"id": "x", "module": None}, paris, now)
    noise = store.doc("station")["noise"]["m0"]
    assert noise["2026-12-17"] == {"n": 24, "loud": 8}
    assert noise["2026-12-18"] == {"n": 24, "loud": 8}  # one hour answered: the stored day stays


META_OF_A_SYNC = {
    "floor_plan": {"x": 1},
    "electric_panel": {"y": 1},
    "stopped_rooms": [{"room": "A"}],
    "wood": {"purchases": []},
    "stove_fires": {"d": 1},
    "room30_history": {"rooms": 1},
}


@pytest.mark.parametrize("command", ["import-ha", "insights"])
def test_a_command_other_than_sync_keeps_every_meta_key(tmp_path, monkeypatch, command):
    """#1135: what only the collection computes stays until the next collection."""
    store = Store(tmp_path / "data", "pw")
    store.merge("A", "2026-12-01", 1.0)
    store.save({"id": "h", "timezone": "Europe/Paris"}, [{"id": "A", "category": "heating"}], dict(META_OF_A_SYNC))
    settings = Settings(passphrase="pw", data_dir=tmp_path / "data")
    if command == "import-ha":
        export = tmp_path / "export.json"
        rows = [{"entity_id": "sensor.t", "state": "20", "last_changed": "2026-12-01T00:00:00+01:00"}]
        rows.append({"state": "21", "last_changed": "2026-12-03T12:00:00+01:00"})
        export.write_text(json.dumps([rows]))
        main.cmd_import_ha(settings, argparse.Namespace(file=str(export), dry_run=False))
    else:

        def generate(store, force=False):
            store.set_top("insights", "markdown", "x")
            return True

        monkeypatch.setattr(insights, "generate", generate)
        main.cmd_insights(settings, argparse.Namespace(force=True))
    meta = Store(tmp_path / "data", "pw").meta
    assert {k: meta.get(k) for k in META_OF_A_SYNC} == META_OF_A_SYNC
    assert meta["last_day"] == "2026-12-01"


def test_a_re_import_without_attributes_keeps_the_type_of_the_sensor(tmp_path):
    """#1136: a CSV holds no unit: the kWh counter imported before stays a counter."""
    store = Store(tmp_path, "pw")
    rows = [(1, "00", 10), (1, "12", 11), (2, "00", 12), (2, "12", 13), (3, "12", 14), (4, "00", 15)]
    states = [
        {"entity_id": "sensor.four", "state": str(v), "last_changed": f"2026-12-0{d}T{h}:00:00+01:00"}
        for d, h, v in rows
    ]
    with_unit = [states[0] | {"attributes": {"unit_of_measurement": "Wh", "device_class": "energy"}}, *states[1:]]
    homeassistant.import_bytes(store, json.dumps([with_unit]).encode(), "Europe/Paris")
    before = json.loads(json.dumps(store.doc("ha")["daily"]))

    lines = [f"sensor.four,{s['state']},{s['last_changed']}" for s in states]
    csv = "\n".join(["entity_id,state,last_changed", *lines])
    homeassistant.import_bytes(store, csv.encode(), "Europe/Paris")
    sensor = store.doc("ha")["sensors"]["h0"]
    assert (sensor["kind"], sensor["unit"]) == ("energy", "Wh")
    assert store.doc("ha")["daily"] == before


def test_temperatures_refused_during_a_backfill_are_asked_again(tmp_path):
    """#1137: a failed request leaves its period to ask again, without redoing the whole history."""
    store = Store(tmp_path, "pw")
    home = Home("h", "n", "Europe/Paris", "b", [Room("A", "x", HEATING, [])])
    now = int(datetime.now(UTC).timestamp())
    down = {"temperatures": True}
    asked: list[tuple[int, int]] = []

    class Sy(sync.Syncer):
        def home(self):
            return home

        def detect_strategy(self, h, now):
            return ("home", "sum_energy_elec")

        def _fetch_with(self, strategy, h, begin, end, scale="1day"):
            return {"A": [(end - 3 * 86400, 100.0)] if end > now - 400 * 86400 else []}

        def _fetch_cols(self, endpoint, mtype, h, begin, end, scale, **kwargs):
            asked.append((begin, end))
            if down["temperatures"]:
                raise ApiError(endpoint="/api/gethomemeasure", status=500)
            return {"A": [(begin + 86400, [19.0, 19.0])]}

        def _fill_from_monthly(self, *args):
            return 0

        def _hourly(self, *args):
            return 0

        def _room30(self, *args, **kwargs):
            pass

    first = Sy(object(), store)  # type: ignore[arg-type]
    first.run(backfill=True, save=False)
    first.save(home)
    missed = list(asked)
    assert missed and not any(store.doc(str(y)).get("temps") for y in store.years())

    for failing in (True, False):
        down["temperatures"] = failing
        asked.clear()
        night = Sy(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
        night.run(days=35, save=False)
        night.save(home)
        # #1150: while the source is down, the night asks its own days only
        assert set(missed).isdisjoint(asked) if failing else set(missed) <= set(asked)
    after = Store(tmp_path, "pw")
    assert "temps_pending" not in after.meta
    assert sum(len(after.doc(str(y)).get("temps", {}).get("A", {})) for y in after.years()) >= 2


class _Nights(sync.Syncer):
    """The nightly collection with only the temperatures answered: `refused(begin, end)` says which are not."""

    refused = staticmethod(lambda begin, end: False)
    asked: list[tuple[int, int]]

    def home(self):
        return Home("h", "n", "Europe/Paris", "b", [Room("A", "x", HEATING, [])])

    def detect_strategy(self, h, now):
        return ("home", "sum_energy_elec")

    def _fetch_with(self, *args, **kwargs):
        return {"A": [(int(sync.time.time()) - 2 * 86400, 100.0)]}

    def _fetch_cols(self, endpoint, mtype, h, begin, end, scale, **kwargs):
        self.asked.append((begin, end))
        if self.refused(begin, end):
            raise ApiError(endpoint="/api/gethomemeasure", status=500)
        return {"A": [(ts, [19.0, 19.0]) for ts in range(begin, end, 86400)]}

    def _hourly(self, *args):
        return 0

    def _room30(self, *args, **kwargs):
        pass


def _night(tmp_path, monkeypatch, at: datetime, refused) -> _Nights:
    monkeypatch.setattr(sync.time, "time", lambda: at.timestamp())
    night = _Nights(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
    night.asked, night.refused = [], refused
    night.run(save=False)
    night.save(night.last_home)
    return night


def _archive_with_temperatures(tmp_path):
    store = Store(tmp_path, "pw")
    store.merge("A", "2026-01-01", 100.0)
    store.meta = {"has_temps": True}
    store.save({"id": "h"}, [], {"has_temps": True})


def test_an_outage_of_the_temperatures_longer_than_the_nightly_window_leaves_no_hole(tmp_path, monkeypatch):
    """#1150: the night only asks 35 days again."""
    _archive_with_temperatures(tmp_path)
    start = datetime(2026, 2, 10, 5, tzinfo=UTC)
    for n in range(60):
        _night(tmp_path, monkeypatch, start + timedelta(days=n), lambda b, e: True)
    assert len(Store(tmp_path, "pw").meta["temps_pending"]) == 1  # one outage, one period
    back = _night(tmp_path, monkeypatch, start + timedelta(days=60), lambda b, e: False)
    days = set(Store(tmp_path, "pw").doc("2026")["temps"]["A"])
    want = {(start.date() + timedelta(days=i)).isoformat() for i in range(-30, 60)}
    assert want <= days
    assert "temps_pending" not in back.store.meta


def test_an_outage_never_shortens_a_period_of_the_backfill(tmp_path, monkeypatch):
    _archive_with_temperatures(tmp_path)
    start = datetime(2026, 2, 10, 5, tzinfo=UTC)
    year = [int(start.timestamp()) - 366 * 86400, int(start.timestamp()) - 86400]
    Store(tmp_path, "pw").save({"id": "h"}, [], {"has_temps": True, "temps_pending": [year]})
    for n in range(3):
        _night(tmp_path, monkeypatch, start + timedelta(days=n), lambda b, e: True)
    kept, outage = Store(tmp_path, "pw").meta["temps_pending"]
    assert kept == year
    assert outage[1] == int((start + timedelta(days=2)).timestamp()) and outage[0] <= year[1]


def test_an_outage_that_starts_with_the_first_collection_leaves_no_hole(tmp_path, monkeypatch):
    """The backfill noted its period, but no temperature was ever served yet."""
    store = Store(tmp_path, "pw")
    store.merge("A", "2026-01-01", 100.0)
    start = datetime(2026, 2, 10, 5, tzinfo=UTC)
    first = [int(start.timestamp()) - 366 * 86400, int(start.timestamp()) - 86400]
    store.save({"id": "h"}, [], {"temps_pending": [first]})
    for n in range(60):
        _night(tmp_path, monkeypatch, start + timedelta(days=n), lambda b, e: True)
    _night(tmp_path, monkeypatch, start + timedelta(days=60), lambda b, e: False)
    days = set(Store(tmp_path, "pw").doc("2026")["temps"]["A"])
    assert {(start.date() + timedelta(days=i)).isoformat() for i in range(-30, 60)} <= days


def test_a_period_asked_again_fills_the_holes_and_keeps_what_is_there(tmp_path, monkeypatch):
    """Its last day stops at the hour of the refused night: that mean must not replace the whole day's."""
    _archive_with_temperatures(tmp_path)
    at = datetime(2026, 2, 10, 5, tzinfo=UTC)
    _night(tmp_path, monkeypatch, at, lambda b, e: True)

    class Whole(_Nights):
        def _fetch_cols(self, endpoint, mtype, h, begin, end, scale, **kwargs):
            value = 9.0 if end < at.timestamp() + 3600 else 19.0
            return {"A": [(ts, [value, 19.0]) for ts in range(begin, end, 86400)]}

    monkeypatch.setattr(sync.time, "time", lambda: (at + timedelta(days=1)).timestamp())
    night = Whole(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
    night.run(save=False)
    temps = night.store.doc("2026")["temps"]["A"]
    assert temps["2026-02-09"][0] == 19.0
    assert temps["2026-01-06"][0] == 9.0  # only the refused night's window reaches it


def test_the_night_notes_the_radiator_means_of_the_day_under_way(tmp_path):
    """#1157: through the collection itself, on the real clock."""
    store = Store(tmp_path, "pw")
    night = _Nights(object(), store)  # type: ignore[arg-type]
    today = datetime.now(ZoneInfo("Europe/Paris")).date()
    midnight = [
        int(datetime.combine(today - timedelta(days=n), datetime.min.time(), ZoneInfo("Europe/Paris")).timestamp())
        for n in (1, 0)
    ]
    night._fetch_cols = lambda *a, **k: {"A": [(ts, [9.0, 19.0]) for ts in midnight]}  # type: ignore[method-assign]
    night._temperatures(night.home(), midnight[0], midnight[1])
    assert store.partial_means == {"A": [today.isoformat()]}


def test_a_collection_stopped_for_weeks_leaves_no_hole(tmp_path, monkeypatch):
    """The night only asked 35 days of daily values and 4 of hourly ones: a longer stop of the collection
    (a workflow GitHub has disabled, a changed password) left the days before them empty for good."""
    paris = ZoneInfo("Europe/Paris")
    stop, back = datetime(2026, 11, 10, 4, tzinfo=UTC), datetime(2027, 1, 2, 4, tzinfo=UTC)
    windows: list[tuple[str, int]] = []

    class Whole(_Nights):
        _hourly = sync.Syncer._hourly

        def _fetch_with(self, strategy, h, begin, end, scale="1day"):
            windows.append((scale, begin))
            step = 3600 if scale == "1hour" else 86400
            return {"A": [(ts, 100.0) for ts in range(begin - begin % step, end, step)]}

    def night(at: datetime) -> Store:
        monkeypatch.setattr(sync.time, "time", lambda: at.timestamp())
        n = Whole(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
        n.asked = []
        n.run(save=False)
        n.save(n.last_home)
        return Store(tmp_path, "pw")

    _archive_with_temperatures(tmp_path)
    night(stop)
    windows.clear()
    store = night(back)
    days = [(date(2026, 11, 7) + timedelta(days=i)).isoformat() for i in range(56)]  # to 1 January 2027
    assert days[-1] == "2027-01-01"
    assert [d for d in days if d not in store.daily()["A"]] == []
    assert [d for d in days if d not in store.section("temps")["A"]] == []
    hours = {**store.doc("2026.hourly")["hourly"]["A"], **store.doc("2027.hourly")["hourly"]["A"]}
    assert [d for d in days if f"{d}T12" not in hours] == []
    # the next night asks its usual windows again
    windows.clear()
    night(back + timedelta(days=1))
    now = int((back + timedelta(days=1)).timestamp())
    assert windows == [("1day", now - 35 * 86400), ("1hour", now - sync.HOURLY_DAYS_SYNC * 86400)]
    # an hourly series stopped for longer than the source serves it asks no more than that year
    windows.clear()
    night(datetime(2028, 6, 1, 4, tzinfo=UTC))
    far = datetime(2028, 6, 1, 4, tzinfo=UTC).timestamp()
    assert windows[1] == ("1hour", int(far) - sync.HOURLY_DAYS_SYNC * 86400)
    assert min(b for scale, b in windows if scale == "1hour") == int(datetime(2027, 6, 2, tzinfo=paris).timestamp())
    assert windows[0] == ("1day", int(datetime(2027, 1, 2, tzinfo=paris).timestamp()))


def test_an_old_hourly_period_always_refused_does_not_hold_the_others_back(tmp_path, monkeypatch):
    """After a stop, the hours were asked in one go: one old period refused, and no hour came any more."""
    refused = int(datetime(2026, 11, 20, 12, tzinfo=UTC).timestamp())
    old: list[int] = []
    down: list[int] = []

    class Hours(_Nights):
        _hourly = sync.Syncer._hourly

        def _fetch_with(self, strategy, h, begin, end, scale="1day"):
            if scale == "1hour":
                old.append(begin) if begin <= refused < end else None
                if begin <= refused < end or down:
                    raise ApiError(endpoint="/api/gethomemeasure", status=500)
            step = 3600 if scale == "1hour" else 86400
            return {"A": [(ts, 100.0) for ts in range(begin - begin % step, end, step)]}

    def night(at: datetime) -> dict:
        monkeypatch.setattr(sync.time, "time", lambda: at.timestamp())
        n = Hours(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
        n.asked = []
        n.run(save=False)
        n.save(n.last_home)
        return Store(tmp_path, "pw").meta

    def days() -> set[str]:
        store = Store(tmp_path, "pw")
        return {h[:10] for y in store.hourly_years() for h in store.doc(f"{y}.hourly")["hourly"]["A"]}

    _archive_with_temperatures(tmp_path)
    night(datetime(2026, 11, 10, 4, tzinfo=UTC))
    back = datetime(2027, 1, 20, 4, tzinfo=UTC)
    down.append(1)
    assert "hourly_pending" not in night(back)  # the recent days are refused too: the next night does it all
    down.clear()
    old.clear()
    meta = night(back + timedelta(days=1))
    assert {"2027-01-20", "2027-01-10", "2026-12-15"} <= days() and "2026-11-20" not in days()
    assert len(meta["hourly_pending"]) == 1  # the trace of what is still missing
    for n in range(2, 40):
        meta = night(back + timedelta(days=n))
    assert "2027-02-27" in days()
    assert len(old) == sync.TEMPS_NIGHTS and "hourly_pending" not in meta  # given up, not asked for ever


class _FirstHours(_Nights):
    """The hourly energy from the first collection on; `refused(begin, end)` says which requests are."""

    _hourly = sync.Syncer._hourly

    def _backfill(self, home, strategy, now):
        self.store.merge("A", sync.to_local_day(now - 86400, home.timezone), 100.0)

    def _temperatures(self, *args, **kwargs):
        return 0

    def _fetch_with(self, strategy, h, begin, end, scale="1day"):
        if scale == "1day":
            return {"A": [(end - 86400, 100.0)]}
        self.asked.append((begin, end))
        if self.refused(begin, end):
            raise ApiError(endpoint="/api/gethomemeasure", status=500)
        return {"A": [(ts, 100.0) for ts in range(begin - begin % 3600, end, 3600)]}


def _first_hours(tmp_path, monkeypatch, at: datetime, refused, backfill: bool = False) -> tuple[_FirstHours, set[str]]:
    monkeypatch.setattr(sync.time, "time", lambda: at.timestamp())
    night = _FirstHours(object(), Store(tmp_path, "pw"))  # type: ignore[arg-type]
    night.asked, night.refused = [], refused
    night.run(backfill=backfill, save=False)
    night.save(night.last_home)
    store = Store(tmp_path, "pw")
    return night, {
        h[:10] for y in store.hourly_years() for h in store.doc(f"{y}.hourly").get("hourly", {}).get("A", {})
    }


def _span(first: date, last: date) -> set[str]:
    return {(first + timedelta(days=i)).isoformat() for i in range((last - first).days + 1)}


@pytest.mark.parametrize("backfill", [False, True])
def test_a_refused_period_does_not_block_the_first_year_of_hours(tmp_path, monkeypatch, backfill):
    """#1190: the year was asked in one go: one old period refused, no hour came, and none was asked again."""
    start = datetime(2026, 12, 30, 5, tzinfo=UTC)
    bad = datetime(2026, 5, 20, 12, tzinfo=UTC).timestamp()
    if backfill:
        store = Store(tmp_path, "pw")
        store.merge("A", "2026-12-29", 100.0)
        store.save({"id": "h"}, [])
    night, days = _first_hours(tmp_path, monkeypatch, start, lambda b, e: b <= bad < e, backfill)
    year = _span(date(2025, 12, 30), date(2026, 12, 30))
    assert "2026-05-20" not in days and len(year - days) == sync.HOURLY_LATE_DAYS
    assert len(night.asked) == 14  # the usual days, then 13 periods
    (kept,) = night.store.meta["hourly_pending"]
    assert kept[0] <= bad < kept[1]
    night, days = _first_hours(tmp_path, monkeypatch, start + timedelta(days=1), lambda b, e: False)
    assert year <= days and len(night.asked) == 2 and "hourly_pending" not in night.store.meta


def test_a_first_collection_whose_recent_hours_are_refused_loses_none(tmp_path, monkeypatch):
    start = datetime(2026, 12, 1, 5, tzinfo=UTC)
    for n in range(20):
        night, days = _first_hours(tmp_path, monkeypatch, start + timedelta(days=n), lambda b, e: True)
        assert len(night.asked) == 1 and not days  # the source is down: one request a night, no night counted
    back = start + timedelta(days=20)
    night, days = _first_hours(tmp_path, monkeypatch, back, lambda b, e: False)
    assert _span(date(2025, 12, 1), date(2026, 12, 21)) <= days
    assert "hourly_pending" not in night.store.meta


def test_old_periods_all_refused_do_not_fill_the_night(tmp_path, monkeypatch):
    """A refusal takes minutes (5 tries): two a night, each night others, and each given up after its 30."""
    start = datetime(2026, 12, 30, 5, tzinfo=UTC)
    old = datetime(2026, 12, 20, tzinfo=UTC).timestamp()
    seen: list[int] = []
    for n in range(200):
        at = start + timedelta(days=n)
        night, days = _first_hours(tmp_path, monkeypatch, at, lambda b, e: b < old)
        refused = [b for b, _e in night.asked if b < old]
        assert len(refused) <= sync.REFUSED_PER_NIGHT and at.date().isoformat() in days
        seen += refused
        if n == 6:
            assert len(set(seen)) == 12  # none waits behind the refused ones
    assert "hourly_pending" not in night.store.meta
    assert {seen.count(b) for b in seen} == {sync.TEMPS_NIGHTS}


def test_an_account_without_temperatures_notes_no_outage(tmp_path, monkeypatch):
    store = Store(tmp_path, "pw")
    store.merge("A", "2026-01-01", 100.0)
    store.save({"id": "h"}, [])
    night = _night(tmp_path, monkeypatch, datetime(2026, 2, 10, 5, tzinfo=UTC), lambda b, e: True)
    assert "temps_pending" not in night.store.meta


def test_a_period_always_refused_is_given_up_after_a_while(tmp_path, monkeypatch):
    """#1150: one request a night, for ever, for temperatures the source no longer has."""
    _archive_with_temperatures(tmp_path)
    start = datetime(2026, 2, 10, 5, tzinfo=UTC)
    old = [int(start.timestamp()) - 800 * 86400, int(start.timestamp()) - 435 * 86400]
    store = Store(tmp_path, "pw")
    store.save({"id": "h"}, [], {"has_temps": True, "temps_pending": [old]})  # as version 3.3.1 wrote it
    asked = 0
    for n in range(sync.TEMPS_NIGHTS + 5):
        nights = []
        for hour in (0, 3):  # a collection started again by hand the same day counts once
            at = start + timedelta(days=n, hours=hour)
            nights.append(_night(tmp_path, monkeypatch, at, lambda b, e: b == old[0]))
        asked += any(tuple(old) in night.asked for night in nights)
    assert asked == sync.TEMPS_NIGHTS
    assert "temps_pending" not in Store(tmp_path, "pw").meta


def test_a_long_outage_of_the_temperatures_never_holds_back_the_energy(tmp_path, monkeypatch):
    """Review of lot 3: only the temperatures fail, for longer than one window."""
    home = t30._home()
    had = Store(tmp_path, "pw")
    had.put("2025", "temps", "100", "2025-12-01", [19.0, 19.0])
    t30._run(had, t30.FakeIntuis(depth=400), home)
    later = t30.TODAY + timedelta(days=60)
    fake = t30.FakeIntuis(depth=400, fail="temperature")
    monkeypatch.setattr(t30, "NOW", t30.NOW + 60 * 86400)  # the fake serves up to then
    t30._run(had, fake, home, 1000, later)
    docs = [had.doc(room30.doc_name(y)) for y in ("2026", "2027")]
    energy = [d for doc in docs for days in doc.get("rooms", {}).values() for d in days]
    assert max(energy) >= (later - timedelta(days=1)).isoformat()


def test_a_refused_old_slice_of_the_maximum_power_keeps_the_recent_one(tmp_path):
    store, today = Store(tmp_path, "pw"), date(2026, 12, 28)
    old = date(2024, 2, 1)
    store.put("linky", "daily", old.isoformat(), None, 1.0)
    asked = []

    def answer(request):
        d0, d1 = (date.fromisoformat(request.url.params[k]) for k in ("dateDebut", "dateFin"))
        asked.append(d0)
        if d0 == old:
            return httpx.Response(404)
        day = (d1 - timedelta(days=1)).isoformat()
        return httpx.Response(200, json={"interval_reading": [{"date": day, "value": "3000"}]})

    api = enedis._Paced(httpx.Client(transport=httpx.MockTransport(answer)), "t", 0)
    enedis._collect_pmax(store, api, "1" * 14, old, today)
    assert (today - timedelta(days=1)).isoformat() in store.doc("linky")["pmax"]
