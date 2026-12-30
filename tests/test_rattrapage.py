"""#569: the catch-up of the missing days ADDS the absent days a source still keeps, and never
rewrites a present one (real, estimated, or a day with at least one half hour). Fictitious data
only: the shapes (keys, units, holes) follow the collector and the public quality report."""

import copy
import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx

from collector.api import IntuisClient
from collector.budget import METER
from collector.config import Settings
from collector.enedis import CURVE_SERIE, catch_up_curve
from collector.rattrapage import Tally, meta_doc, public_lines, run
from collector.station import STATION_SERIE, Station
from collector.storage import Store
from collector.sync import Syncer

FIX = Path(__file__).parent / "fixtures"
TZ = ZoneInfo("Europe/Paris")
DAY = 86400
VALUE = 12345.6  # what the fake source answers for EVERY day it is asked, present days included


def _days(first: str, last: str) -> list[str]:
    d, end, out = date.fromisoformat(first), date.fromisoformat(last), []
    while d <= end:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


def _midnight(day: str) -> int:
    return int(datetime.fromisoformat(day).replace(tzinfo=TZ).timestamp())


# ---------------------------------------------------------------- Intuis
def _intuis(tmp_path, asked: list, heating_family: float = 0, empty: bool = False):
    """Fake Intuis: every room asked gets VALUE (as $1 + $2) for every day of the range, and
    `heating_family` Wh under sum_energy_elec_heating (another family of the same energy)."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=json.loads((FIX / "homesdata.json").read_text()))
        if path == "/api/gethomemeasure":
            req = json.loads(request.content)
            rooms = [r["id"] for r in req["home"]["rooms"]]
            mtype = req["home"]["rooms"][0]["type"] if rooms else ""
            asked.append((mtype, req["date_begin"], req["date_end"], tuple(rooms)))
            first = datetime.fromtimestamp(req["date_begin"], TZ).date() + timedelta(days=1)
            last = datetime.fromtimestamp(req["date_end"] - 1, TZ).date()
            days = [] if empty else _days(first.isoformat(), last.isoformat())  # #581: Intuis gives nothing
            tariffs = mtype.startswith("sum_energy_elec$0")
            row = [None, VALUE - 1000, 1000] if tariffs else [heating_family if "heating" in mtype else 0]
            measures = (
                [{"beg_time": _midnight(days[0]), "step_time": DAY, "value": [row for _ in days]}] if days else []
            )
            return httpx.Response(
                200, json={"body": {"home": {"id": "home1", "rooms": [{"id": r, "measures": measures} for r in rooms]}}}
            )
        return httpx.Response(404)

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    syncer = Syncer(client, Store(tmp_path, "pw"))
    syncer.strategy = ("home", "ALL")
    return syncer


def _archive(store: Store) -> None:
    """Living room 100: January 2024 with a 3-day hole (4 → 6) and one estimated day (8);
    water heater 300: the same month with a hole on the 20th, and a day at 0 kWh (the 25th)."""
    store.meta["rooms"] = [
        {"id": "100", "name": "Salon", "category": "heating"},
        {"id": "200", "name": "Chambre", "category": "heating"},
        {"id": "300", "name": "Chauffe-eau", "category": "water_heater"},
    ]
    for d in _days("2024-01-01", "2024-01-31"):
        if d not in ("2024-01-04", "2024-01-05", "2024-01-06"):
            store.merge("100", d, 1000.0)
        store.merge("200", d, 2000.0)
        if d != "2024-01-20":
            store.merge("300", d, 0.0 if d == "2024-01-25" else 3000.0)
    store.put("2024", "estimated", "100", "2024-01-08", 1)
    store.put("2024", "tariffs", "100", "2024-01-03", [0.0, 600.0, 400.0])
    store.put("2024", "tariffs", "100", "2024-01-05", [0.0, 1.0, 2.0])  # tariffs kept, day lost


def test_catch_up_adds_only_the_missing_days_and_never_a_present_one(tmp_path):
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    before = copy.deepcopy(syncer.store.doc("2024"))
    home = syncer.home()
    tally = run(syncer.store, syncer, home, [])
    after = syncer.store.doc("2024")
    added = {(rid, d) for rid, days in after["daily"].items() for d in days if d not in before["daily"].get(rid, {})}
    assert added == {("100", "2024-01-04"), ("100", "2024-01-05"), ("100", "2024-01-06"), ("300", "2024-01-20")}
    assert after["daily"]["100"]["2024-01-05"] == VALUE and after["daily"]["300"]["2024-01-20"] == VALUE
    # every day present before is exactly as it was: real, estimated, at 0 kWh, and its tariffs
    for rid, days in before["daily"].items():
        for d, v in days.items():
            assert after["daily"][rid][d] == v, (rid, d)
    assert after["estimated"] == before["estimated"]
    assert after["tariffs"]["100"]["2024-01-03"] == [0.0, 600.0, 400.0]
    assert after["tariffs"]["100"]["2024-01-05"] == [0.0, 1.0, 2.0]
    assert after["tariffs"]["100"]["2024-01-04"] == [0.0, VALUE - 1000, 1000.0]  # tariffs of an added day
    # only the rooms with a hole were asked, in one range (holes 14 days apart at most share it)
    assert {rooms for _t, _b, _e, rooms in asked} == {("100", "300")} and len(asked) == 4
    assert tally.months == {"heating": {"2024-01": [3, 3]}, "water": {"2024-01": [1, 1]}}


def test_catch_up_is_idempotent(tmp_path):
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    home = syncer.home()
    run(syncer.store, syncer, home, [])
    snapshot = copy.deepcopy(syncer.store.doc("2024"))
    asked.clear()
    tally = run(syncer.store, syncer, home, [])
    assert asked == [] and tally.total_added() == 0
    assert syncer.store.doc("2024") == snapshot


def test_a_zero_is_not_added_and_a_stopped_room_is_not_asked(tmp_path):
    """A 0 may be a placeholder of the backend: the day stays missing. A room switched off on
    purpose (#346) has no missing day to ask."""

    def zero(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/gethomemeasure":
            req = json.loads(request.content)
            rooms = [r["id"] for r in req["home"]["rooms"]]
            first = datetime.fromtimestamp(req["date_begin"], TZ).date() + timedelta(days=1)
            measures = [{"beg_time": _midnight(first.isoformat()), "step_time": DAY, "value": [[0], [0], [0]]}]
            body = {"body": {"home": {"id": "home1", "rooms": [{"id": r, "measures": measures} for r in rooms]}}}
            return httpx.Response(200, json=body)
        if request.url.path == "/api/homesdata":
            return httpx.Response(200, json=json.loads((FIX / "homesdata.json").read_text()))
        return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(zero)), min_interval=0)
    syncer = Syncer(client, Store(tmp_path, "pw"))
    syncer.strategy = ("home", "sum_energy_elec")
    _archive(syncer.store)
    stopped = [{"room": "300", "from": "2024-01-15", "reason": "retires", "label": ""}]
    tally = run(syncer.store, syncer, syncer.home(), stopped)
    assert "2024-01-04" not in syncer.store.year(2024)["100"]
    assert tally.months == {"heating": {"2024-01": [3, 0]}}  # the water heater: not asked


def test_the_call_cap_stops_cleanly_and_keeps_what_was_added(tmp_path):
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    home = syncer.home()
    METER.reset({"intuis": len(asked) + 1})  # homesdata done: one measure call left (of four families)
    try:
        tally = run(syncer.store, syncer, home, [])
    finally:
        METER.reset()
    assert "plafond" in tally.notes["heating"] and "plafond" in tally.notes["water"]
    assert tally.total_added() == 0  # the four families are needed to pick the largest: nothing half-read
    # B1: a range cut by the cap is not « asked »: the app must not read « Intuis gave nothing »
    assert tally.months == {}
    assert meta_doc({"at": {"water": "2026-01-01"}, "months": {"water": {"2024-01": [2, 2]}}}, tally, "2026-11-14") == {
        "at": {"water": "2026-01-01"},
        "months": {"water": {"2024-01": [2, 2]}},
    }


# ---------------------------------------------------------------- Netatmo station
def _station(tmp_path, calls: list, outdoor: bool = False) -> Station:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/getstationsdata":
            kind = "NAModule1" if outdoor else "NAModule4"
            modules = [{"_id": "kids", "type": kind, "module_name": "Chambre"}]
            device = {"_id": "main", "type": "NAMain", "module_name": "Salon", "modules": modules}
            return httpx.Response(200, json={"body": {"devices": [device]}})
        if request.url.path == "/api/getmeasure":
            p = request.url.params
            begin, end = int(p["date_begin"]), int(p["date_end"])
            calls.append((p.get("module_id") or "main", begin, end))
            # a generous source: one day more on each side of the range (present days, never rewritten)
            first = (datetime.fromtimestamp(begin, TZ).date() - timedelta(days=1)).isoformat()
            last = (datetime.fromtimestamp(end - 1, TZ).date() + timedelta(days=1)).isoformat()
            days = _days(first, last)
            value = [[1.0, 9.0, 5.0, 50, 900] for _ in days]
            return httpx.Response(
                200, json={"body": [{"beg_time": _midnight(days[0]), "step_time": DAY, "value": value}]}
            )
        return httpx.Response(404)

    st = Station(
        Store(tmp_path, "pw"), "id", "secret", "seed", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    st.api.min_interval = 0
    st.access = "token"
    return st


def test_station_catch_up_fills_the_hole_of_one_module_only(tmp_path):
    calls: list = []
    st = _station(tmp_path, calls)
    keys = st.module_keys(st.modules())  # m0 = main, m1 = the bedroom module
    row = [18.0, 21.0, 19.5, 45, 600]
    for d in _days("2026-01-01", "2026-01-31"):
        st.store.put("station", "daily", keys[0], d, row)
        if d not in ("2026-01-10", "2026-01-11", "2026-01-12"):
            st.store.put("station", "daily", keys[1], d, row)
    before = copy.deepcopy(st.store.doc("station")["daily"])
    calls.clear()
    tally = Tally()
    st.catch_up("Europe/Paris", tally)
    after = st.store.doc("station")["daily"]
    assert after[keys[0]] == before[keys[0]]  # no hole: not even asked
    assert [c[0] for c in calls] == ["kids"]
    assert set(after[keys[1]]) - set(before[keys[1]]) == {"2026-01-10", "2026-01-11", "2026-01-12"}
    assert after[keys[1]]["2026-01-11"] == [1.0, 9.0, 5.0, 50, 900]
    assert all(after[keys[1]][d] == row for d in before[keys[1]])
    assert tally.months == {STATION_SERIE: {"2026-01": [3, 3]}}
    calls.clear()
    st.catch_up("Europe/Paris", Tally())  # idempotent
    assert calls == []


def test_station_catch_up_takes_back_the_days_open_meteo_filled(tmp_path):
    st = _station(tmp_path, [], outdoor=True)
    out = st.module_keys(st.modules())[1]
    for d in _days("2026-01-01", "2026-01-31"):
        if d not in ("2026-01-10", "2026-01-11"):
            st.store.put("station", "daily", out, d, [2.0, 6.0, 4.0, 80])
        st.store.put("weather", "outdoor", d, None, [2.0, 6.0, 4.0])
    st.store.set_top("weather", "outdoor_filled", ["2026-01-10"])
    st.catch_up("Europe/Paris", Tally())
    doc = st.store.doc("weather")
    assert doc["outdoor"]["2026-01-10"] == [1.0, 9.0, 5.0] and doc["outdoor_filled"] == []
    assert doc["outdoor"]["2026-01-11"] == [2.0, 6.0, 4.0]  # not a filled day: never rewritten


# ---------------------------------------------------------------- Linky load curve
def _curve_handler(calls: list, refuse: dict | None = None):
    def handler(request: httpx.Request) -> httpx.Response:
        p = request.url.params
        calls.append((p["dateDebut"], p["dateFin"]))
        code = (refuse or {}).get(p["dateDebut"][:7])
        if code:
            return httpx.Response(code, json={"error": "x"})
        points = []
        # a generous source: the day before the range too (a present day, never rewritten)
        first = (date.fromisoformat(p["dateDebut"]) - timedelta(days=1)).isoformat()
        for day in _days(first, (date.fromisoformat(p["dateFin"]) - timedelta(days=1)).isoformat()):
            start = datetime.fromisoformat(f"{day}T00:00:00").replace(tzinfo=TZ)
            for i in range(1, 49):
                points.append({"d": (start + timedelta(minutes=30 * i)).isoformat(), "v": "2000", "p": "PT30M"})
        return httpx.Response(200, json={"grandeur": [{"unite": "W", "points": points}]})

    return handler


def test_linky_curve_catch_up_goes_back_24_months_and_skips_present_days(tmp_path):
    store = Store(tmp_path, "pw")
    today = date(2026, 1, 20)
    # the curve exists from 2025-12-01 (first night), with one half hour on 2025-11-15 (partial day)
    for d in _days("2025-12-01", "2026-01-19"):
        store.put(f"{d[:4]}.linky30", "curve", f"{d}T12:00", None, 111.0)
    store.put("2025.linky30", "curve", "2025-11-15T08:00", None, 222.0)
    before = {y: copy.deepcopy(store.doc(f"{y}.linky30")) for y in (2025, 2026)}
    calls: list = []
    tally = Tally()
    http = httpx.Client(transport=httpx.MockTransport(_curve_handler(calls)))
    catch_up_curve(store, "tok", "1", "2022-10-01", "Europe/Paris", tally, http=http, min_interval=0, today=today)
    assert min(c[0] for c in calls) == "2024-01-21"  # 730 days before today, not the archive's first day
    assert calls == sorted(calls, reverse=True)  # newest first: a refusal at the depth limit ends it
    asked = {d for b, e in calls for d in _days(b, (date.fromisoformat(e) - timedelta(days=1)).isoformat())}
    assert "2025-11-15" not in asked and "2025-12-01" not in asked and max(asked) == "2025-11-30"
    curve25 = store.doc("2025.linky30")["curve"]
    assert curve25["2025-11-15T08:00"] == 222.0 and "2025-11-15T09:00" not in curve25  # partial day untouched
    assert curve25["2025-11-14T09:00"] == 1000.0  # 2000 W over 30 min
    for y, doc in before.items():
        for k, v in doc["curve"].items():
            assert store.doc(f"{y}.linky30")["curve"][k] == v
    assert sum(c[1] for c in tally.months[CURVE_SERIE].values()) == len(asked)


def test_linky_curve_stops_at_the_first_refusal_and_counts_only_answered_days(tmp_path):
    today = date(2026, 1, 20)
    calls: list = []
    tally = Tally()
    http = httpx.Client(transport=httpx.MockTransport(_curve_handler(calls, {"2025-06": 400})))
    store = Store(tmp_path, "pw")
    catch_up_curve(store, "tok", "1", "2022-10-01", "Europe/Paris", tally, http=http, min_interval=0, today=today)
    refused = calls[-1]
    assert refused[0].startswith("2025-06") and all(c[0] > refused[0] for c in calls[:-1])  # stopped there
    assert (
        tally.notes[CURVE_SERIE].startswith("refus d'Enedis avant 2025-0")
        and "(HTTP 400), arrêt" in tally.notes[CURVE_SERIE]
    )
    asked = {d for m in tally.months[CURVE_SERIE].values() for d in [m[0]]}
    assert asked and "2025-05" not in tally.months[CURVE_SERIE]  # the refused range is not « asked »
    assert meta_doc(None, tally, "2026-01-20") == {"at": {}, "months": {}}  # interrupted: nothing kept
    calls.clear()
    tally = Tally()
    http = httpx.Client(transport=httpx.MockTransport(_curve_handler(calls, {"2026-01": 401})))
    catch_up_curve(
        Store(tmp_path / "b", "pw"),
        "tok",
        "1",
        "2022-10-01",
        "Europe/Paris",
        tally,
        http=http,
        min_interval=0,
        today=today,
    )
    assert len(calls) == 1 and tally.months == {}  # a refused token: stop at once, nothing counted


# ---------------------------------------------------------------- public log
def test_public_lines_hold_counts_and_months_only(tmp_path):
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    tally = run(syncer.store, syncer, syncer.home(), [])
    tally.note(CURVE_SERIE, "refus d'Enedis dès 2024-01 (HTTP 400)")
    text = "\n".join(public_lines(tally))
    assert "chauffage (pièces-jours) : 3 ajoutés sur 3 demandés (2024-01 3/3)" in text
    assert "chauffe-eau (jours) : 1 ajoutés sur 1 demandés (2024-01 1/1)" in text
    for secret in ("Salon", "Chambre", "Chauffe-eau", "100", "300", "home1", "12345", "2024-01-04"):
        assert secret not in text
    assert not re.search(r"\d{4}-\d{2}-\d{2}", text)  # never a day, the month at most
    assert public_lines(Tally())[-1].endswith("aucun jour manquant dans les séries suivies.")


# ---------------------------------------------------------------- wiring
def test_the_collection_runs_the_catch_up_only_when_the_case_is_ticked(tmp_path, monkeypatch):
    """Case « rattrapage » of collect.yml → RATTRAPAGE on the step « Collecte » → `_catch_up`."""
    import collector.__main__ as main

    wf = (Path(__file__).parent.parent / ".github" / "workflows" / "collect.yml").read_text()
    assert re.search(r"\n      rattrapage:\n        description: .+\n        type: boolean\n        default: false", wf)
    step = wf.split("- name: Collecte\n", 1)[1].split("- name:", 1)[0]
    assert "RATTRAPAGE: ${{ inputs.rattrapage && 'true' || '' }}" in step
    assert "run: python -m collector -v ${{ inputs.backfill && 'backfill' || 'sync' }}" in step
    src = Path(main.__file__).read_text()
    assert '_catch_up(s, store, syncer, kept) if _flag("RATTRAPAGE") else ([], None)' in src
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    syncer.last_home = syncer.home()  # as the night's collection (Syncer.run) does
    lines, doc = main._catch_up(Settings(), syncer.store, syncer, {})
    assert any("chauffage (pièces-jours) : 3 ajoutés sur 3 demandés" in line for line in lines), lines
    assert doc["months"] == {"heating": {"2024-01": [3, 3]}, "water": {"2024-01": [1, 1]}}
    assert set(doc["at"]) == {"heating", "water"}


def test_the_case_the_app_names_is_the_one_github_shows():
    """Revue v2.4: GitHub shows a workflow_dispatch input by its `description`, not by its id. The
    app (État des données, « Récupérable ? ») and the docs tell the owner to tick « rattrapage »: the
    case he sees must begin with that word, or he looks for a box that is not there."""
    root = Path(__file__).parent.parent
    wf = (root / ".github" / "workflows" / "collect.yml").read_text()
    shown = re.search(r"\n      rattrapage:\n        description: \"([^\"]+)\"", wf).group(1)
    app = (root / "web" / "src" / "data-quality.ts").read_text()
    named = set(re.findall(r"cocher « ([^»]+?) »", app))
    assert named == {"rattrapage"}, named
    for word in named:
        assert shown.lower().startswith(word), f"case affichée « {shown} », l'appli dit de cocher « {word} »"


def test_meta_keeps_older_months_and_replaces_the_months_asked_again():
    first = Tally()
    for d in ("2023-09-01", "2023-09-02", "2024-03-05"):
        first.asked("heating", d)
    first.added("heating", "2024-03-05")
    doc = meta_doc(None, first, "2026-11-13")
    assert doc == {"at": {"heating": "2026-11-13"}, "months": {"heating": {"2023-09": [2, 0], "2024-03": [1, 1]}}}
    again = Tally()
    again.asked("heating", "2023-09-01")
    again.asked("station", "2026-01-10")
    doc = meta_doc({**doc, "months": {**doc["months"], "x": {}}}, again, "2026-11-20")
    assert doc["months"] == {"heating": {"2023-09": [1, 0], "2024-03": [1, 1]}, "station": {"2026-01": [1, 0]}}
    assert doc["at"] == {"heating": "2026-11-20", "station": "2026-11-20"}


# ---------------------------------------------------------------- relecture adverse de #572
def test_a_room_intuis_no_longer_lists_is_neither_asked_nor_counted(tmp_path):
    """B2: a room taken down keeps its history (keep_gone_rooms) but cannot be asked."""
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    syncer.store.meta["rooms"].append({"id": "999", "name": "Retirée", "category": "heating"})
    for d in _days("2024-01-01", "2024-01-31"):
        if d != "2024-01-15":
            syncer.store.merge("999", d, 500.0)
    tally = run(syncer.store, syncer, syncer.home(), [])
    assert tally.months["heating"] == {"2024-01": [3, 3]}  # the hole of room 999 is not counted
    assert all("999" not in rooms for *_x, rooms in asked)
    assert "2024-01-15" not in syncer.store.year(2024)["999"]


def test_the_day_still_being_measured_is_never_asked(tmp_path):
    """M6: today is not a missing day; the nightly collection keeps it."""
    asked: list = []
    syncer = _intuis(tmp_path, asked)
    _archive(syncer.store)
    tally = run(syncer.store, syncer, syncer.home(), [], today="2024-01-20")
    assert tally.months == {"heating": {"2024-01": [3, 3]}}  # the water heater's 20th is today
    assert "2024-01-20" not in syncer.store.year(2024)["300"]


def test_tariffs_of_an_added_day_follow_the_nightly_rule(tmp_path):
    """M2: the tariffs are kept when the tariff family answers, even if another family is larger
    (the same rule as _fetch_with)."""
    asked: list = []
    syncer = _intuis(tmp_path, asked, heating_family=VALUE + 500)
    _archive(syncer.store)
    run(syncer.store, syncer, syncer.home(), [])
    doc = syncer.store.doc("2024")
    assert doc["daily"]["100"]["2024-01-04"] == VALUE + 500  # the largest family, never the sum
    assert doc["tariffs"]["100"]["2024-01-04"] == [0.0, VALUE - 1000, 1000.0]


def test_the_collection_survives_any_error_of_the_catch_up(tmp_path, monkeypatch):
    """C1: the catch-up runs before the night's save; an unexpected error must not lose it."""
    import collector.__main__ as main
    import collector.rattrapage as rattrapage

    def boom(*_a, **_k):
        raise KeyError("x")

    monkeypatch.setattr(rattrapage, "run", boom)
    syncer = _intuis(tmp_path, [])
    _archive(syncer.store)
    syncer.last_home = syncer.home()
    lines, doc = main._catch_up(Settings(), syncer.store, syncer, {})
    assert doc is None
    assert lines == ["Rattrapage des jours manquants (#569) : interrompu (KeyError), rien n'est compté."]


def _two_modules(handler_measure):
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/getstationsdata":
            modules = [{"_id": "out", "type": "NAModule1", "module_name": "Dehors"}]
            device = {"_id": "main", "type": "NAMain", "module_name": "Salon", "modules": modules}
            return httpx.Response(200, json={"body": {"devices": [device]}})
        return handler_measure(request)

    return handler


def test_station_weather_of_a_day_is_added_only_when_absent(tmp_path):
    """M1: the outdoor (NAModule1) and indoor (NAMain) weather of an added day, never rewritten."""

    def measure(request: httpx.Request) -> httpx.Response:
        p = request.url.params
        days = _days(
            datetime.fromtimestamp(int(p["date_begin"]), TZ).date().isoformat(),
            datetime.fromtimestamp(int(p["date_end"]) - 1, TZ).date().isoformat(),
        )
        value = [[1.0, 9.0, 5.0, 50, 900] for _ in days]
        return httpx.Response(200, json={"body": [{"beg_time": _midnight(days[0]), "step_time": DAY, "value": value}]})

    http = httpx.Client(transport=httpx.MockTransport(_two_modules(measure)))
    st = Station(Store(tmp_path, "pw"), "id", "secret", "seed", http=http)
    st.api.min_interval = 0
    st.access = "token"
    keys = st.module_keys(st.modules())
    row = [18.0, 21.0, 19.5, 45, 600]
    for d in _days("2026-01-01", "2026-01-31"):
        if d not in ("2026-01-10", "2026-01-11"):
            st.store.put("station", "daily", keys[0], d, row)
            st.store.put("station", "daily", keys[1], d, row)
    st.store.put("weather", "outdoor", "2026-01-10", None, [-3.0, 4.0, 0.5])  # from Open-Meteo, say
    st.store.put("weather", "indoor", "2026-01-11", None, 20.0)
    st.catch_up("Europe/Paris", Tally())
    weather = st.store.doc("weather")
    assert weather["outdoor"] == {"2026-01-10": [-3.0, 4.0, 0.5], "2026-01-11": [1.0, 9.0, 5.0]}
    assert weather["indoor"] == {"2026-01-10": 5.0, "2026-01-11": 20.0}


def test_a_station_error_counts_nothing_as_asked(tmp_path):
    """B1: a range whose request failed is not « asked », and the series keeps its meta."""
    from collector.rattrapage import _guard

    http = httpx.Client(transport=httpx.MockTransport(_two_modules(lambda _r: httpx.Response(404))))
    st = Station(Store(tmp_path, "pw"), "id", "secret", "seed", http=http)
    st.api.min_interval = 0
    st.access = "token"
    key = st.module_keys(st.modules())[0]
    for d in ("2026-01-01", "2026-01-05"):
        st.store.put("station", "daily", key, d, [1.0, 2.0, 1.5, 50, 400])
    tally = Tally()
    _guard(tally, (STATION_SERIE,), "netatmo", lambda: st.catch_up("Europe/Paris", tally))
    assert tally.months == {} and tally.notes[STATION_SERIE].startswith("interrompu (")
    assert meta_doc(None, tally, "2026-01-20") == {"at": {}, "months": {}}


def test_missing_days_agree_with_the_shared_rule_of_the_app(tmp_path):
    """M3: the days the catch-up asks (Report.missing) are the « manquants » of the rule shared
    with the app (web/src/__fixtures__/quality-rule.json, read by both test suites)."""
    from test_qualite import VECTOR, _vector_store

    from collector.quality import Report

    rep = Report(_vector_store(tmp_path), VECTOR["stopped"])
    per_month: dict[str, dict[str, int]] = {}
    for rid, days in rep.missing.items():
        for d in days:
            cell = per_month.setdefault(d[:7], {})
            cell[rep.kind[rid]] = cell.get(rep.kind[rid], 0) + 1
    expected = {m: {k: c[2] for k, c in kinds.items() if c[2]} for m, kinds in VECTOR["expected"]["months"].items()}
    assert per_month == {m: k for m, k in expected.items() if k}


# ---------------------------------------------------------------- #581: per room, encrypted meta only
ROOMS_FIXTURE = Path(__file__).resolve().parents[1] / "web/src/__fixtures__/catch-up-rooms.json"


def test_the_meta_says_which_room_was_asked_and_the_app_reads_it(tmp_path):
    """#581: room 100 (listed) has a hole in January 2024, asked again in vain; room 999 (no longer
    listed by Intuis) has a hole the same month, never asked. The meta written by the real catch-up
    names the rooms asked; web/src/data-quality-rattrapage.test.ts reads this same file
    (regenerate with CATCH_UP_FIXTURE=1). The public log stays per series and month."""
    import os

    asked: list = []
    syncer = _intuis(tmp_path, asked, empty=True)
    store = syncer.store
    store.meta["rooms"] = [
        {"id": "100", "name": "Salon", "category": "heating"},
        {"id": "200", "name": "Chambre", "category": "heating"},
        {"id": "999", "name": "Retirée", "category": "heating"},
    ]
    holes = {"100": ["2024-01-04", "2024-01-09"], "999": ["2024-01-15", "2024-01-20"]}
    for d in _days("2024-01-01", "2024-01-31"):
        for rid in ("100", "200", "999"):
            lo, hi = holes.get(rid, ["", ""])
            if not lo <= d <= hi:
                store.merge(rid, d, 1000.0)
    tally = run(store, syncer, syncer.home(), [], today="2024-02-01")
    doc = meta_doc(None, tally, "2026-11-14")
    assert doc["rooms"] == {"heating": {"100": {"2024-01": "2026-11-14"}}}
    assert doc["months"] == {"heating": {"2024-01": [6, 0]}}
    text = "\n".join(public_lines(tally))
    assert "100" not in text and "999" not in text and "Salon" not in text
    fixture = {"catch_up": doc, "holes": holes, "month": ["2024-01-01", "2024-01-31"]}
    out = json.dumps(fixture, ensure_ascii=False, indent=1) + "\n"
    if os.environ.get("CATCH_UP_FIXTURE"):
        ROOMS_FIXTURE.write_text(out, encoding="utf-8")
    assert json.loads(ROOMS_FIXTURE.read_text(encoding="utf-8")) == fixture


def test_the_rooms_of_an_older_meta_are_kept_and_a_stopped_series_keeps_its_rooms():
    old = {"at": {"heating": "2026-11-13"}, "months": {"heating": {"2023-09": [2, 0]}}}  # before #581
    t = Tally()
    t.asked("heating", "2024-03-05", "100")
    doc = meta_doc(old, t, "2026-11-20")
    assert doc["rooms"] == {"heating": {"100": {"2024-03": "2026-11-20"}}}
    assert doc["months"]["heating"] == {"2023-09": [2, 0], "2024-03": [1, 0]}
    again = Tally()
    again.asked("heating", "2024-03-06", "200")
    again.note("heating", "interrompu (HTTPError)")
    assert meta_doc(doc, again, "2026-11-21")["rooms"] == doc["rooms"]
    assert "rooms" not in meta_doc(None, Tally(), "2026-11-21")
