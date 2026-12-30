"""S-1.13 (format changes of the source APIs), S-1.14 (call counters and caps), #162 (homestatus keys)."""

import argparse
import json
import os
from pathlib import Path

import httpx
import pytest

from collector import daynote, schema
from collector.api import IntuisClient
from collector.budget import METER, CallCapReached, Meter, caps_from_env
from collector.config import Settings
from collector.schema import FormatError
from collector.storage import Store
from collector.sync import Syncer

FIX = Path(__file__).parent / "fixtures"
SETTINGS = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")


def load(name):
    return json.loads((FIX / name).read_text())


@pytest.fixture(autouse=True)
def _fresh_meter():
    METER.reset()
    yield
    METER.reset()


def intuis(handler) -> IntuisClient:
    return IntuisClient(SETTINGS, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)


def intuis_handler(homesdata=None, measure=None):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=homesdata or load("homesdata.json"))
        if path == "/api/gethomemeasure":
            return httpx.Response(200, json=measure or load("gethomemeasure.json"))
        if path == "/syncapi/v1/homestatus":
            rooms = [
                {"id": "100", "name": "Salon", "open_window": False, "therm_measured_temperature": 19.5},
                {"id": "200", "reachable": True, "therm_setpoint_temperature": 21},
            ]
            modules = [{"id": "m1", "type": "NMH", "reachable": True, "2024-01-01": 3, "Salon détaillé": 1}]
            return httpx.Response(200, json={"body": {"home": {"id": "home1", "rooms": rooms, "modules": modules}}})
        return httpx.Response(404)

    return handler


# ---------------------------------------------------------------- S-1.13 reference schemas
def test_reference_schemas_accept_the_simulated_responses():
    schema.check("Intuis", "homesdata", schema.INTUIS_HOMESDATA, load("homesdata.json"))
    schema.check("Intuis", "gethomemeasure", schema.INTUIS_HOMEMEASURE, load("gethomemeasure.json"))
    schema.check("Intuis", "getroommeasure", schema.INTUIS_ROOMMEASURE, {"body": {"1704063600": [500]}})
    schema.check("Intuis", "getroommeasure", schema.INTUIS_ROOMMEASURE, {"body": []})
    schema.check("Netatmo", "getmeasure", schema.NETATMO_MEASURE, {"body": [{"beg_time": 1, "value": [[1.0]]}]})
    device = {"_id": "main", "type": "NAMain", "modules": [{"_id": "out", "type": "NAModule1"}]}
    schema.check("Netatmo", "getstationsdata", schema.NETATMO_STATIONS, {"body": {"devices": [device]}})
    daily = {"time": ["2024-01-01"], "temperature_2m_min": [1], "temperature_2m_max": [None]}
    schema.check("Open-Meteo", "archive", schema.OPEN_METEO_DAILY, {"daily": {**daily, "temperature_2m_mean": [2.5]}})


def test_no_data_is_not_a_format_change():
    schema.check("Intuis", "homesdata", schema.INTUIS_HOMESDATA, {"body": {"homes": []}})
    schema.check("Intuis", "gethomemeasure", schema.INTUIS_HOMEMEASURE, {"body": {"home": {"rooms": []}}})
    room = {"id": "100", "measures": None}
    schema.check("Intuis", "gethomemeasure", schema.INTUIS_HOMEMEASURE, {"body": {"home": {"rooms": [room]}}})


def test_renamed_field_names_source_endpoint_and_field_but_no_value():
    payload = load("homesdata.json")
    for room in payload["body"]["homes"][0]["rooms"]:
        room["room_id"] = room.pop("id")
    with pytest.raises(FormatError) as err:
        schema.check("Intuis", "/api/homesdata", schema.INTUIS_HOMESDATA, payload)
    assert (err.value.source, err.value.field) == ("Intuis", "body.homes[].rooms[].id")
    assert str(err.value) == (
        "Intuis : format de réponse inattendu (/api/homesdata), champ « body.homes[].rooms[].id » absent"
    )
    wrong_type = {"body": {"homes": [{"id": 12345, "rooms": []}]}}
    with pytest.raises(FormatError, match="body.homes\\[\\].id » n'est plus du type attendu \\(texte\\)") as err:
        schema.check("Intuis", "/api/homesdata", schema.INTUIS_HOMESDATA, wrong_type)
    assert "12345" not in str(err.value)


def test_intuis_format_change_stops_the_sync_instead_of_looking_like_no_data(tmp_path):
    # gethomemeasure: "home" renamed. Not an ApiError, so not swallowed as "this type does not answer".
    client = intuis(intuis_handler(measure={"body": {"maison": {"rooms": []}}}))
    with pytest.raises(FormatError, match="/api/gethomemeasure.*body.home » absent"):
        Syncer(client, Store(tmp_path, "pw")).run(days=10)


def test_sync_failure_on_format_change_writes_a_safe_job_summary(tmp_path, monkeypatch):
    import collector.__main__ as main

    payload = load("homesdata.json")
    payload["body"]["foyers"] = payload["body"].pop("homes")
    monkeypatch.setattr(main, "_client", lambda s: intuis(intuis_handler(homesdata=payload)))
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    with pytest.raises(FormatError):
        main.cmd_sync(Settings(passphrase="pw", data_dir=tmp_path / "data"), argparse.Namespace(days=10))
    text = summary.read_text()
    assert "## Collecte interrompue" in text and "Intuis" in text and "body.homes" in text
    assert "| intuis | 2 |" in text  # token + homesdata
    assert "Salon" not in text and "home1" not in text


def test_netatmo_format_change_is_reported_with_its_field(tmp_path):
    from collector.__main__ import Sources, _format_lines
    from collector.station import Station

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "a", "refresh_token": "r"})
        return httpx.Response(200, json={"body": {"devices": [{"id": "70:ee:50:00:00:01", "type": "NAMain"}]}})

    station = Station(
        Store(tmp_path, "pw"),
        "id",
        "s",
        "seed",
        http=httpx.Client(transport=httpx.MockTransport(handler)),
        min_interval=0,
    )
    with pytest.raises(FormatError) as err:
        station.collect("Europe/Paris", "2024-01-01")
    assert err.value.field == "body.devices[]._id" and "70:ee" not in str(err.value)
    sources = Sources(None)
    sources.error("netatmo", err.value)
    assert sources.state["netatmo"]["format"] == "/api/getstationsdata · body.devices[]._id"
    assert _format_lines(sources.state)[3] == "- ⚠️ netatmo : /api/getstationsdata · body.devices[]._id"
    sources.ok("netatmo")
    assert "format" not in sources.state["netatmo"] and _format_lines(sources.state) == []


def test_netatmo_token_without_refresh_token_is_a_format_change(tmp_path):
    from collector.station import Station

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"access_token": "a"})

    station = Station(
        Store(tmp_path, "pw"), "id", "s", "seed", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    with pytest.raises(FormatError, match="refresh_token » absent"):
        station.login()


def _linky(tmp_path, body):
    from collector.enedis import collect

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=body)

    http = httpx.Client(transport=httpx.MockTransport(handler))
    return collect(Store(tmp_path, "pw"), "tok", "1", "2024-01-01", "Europe/Paris", http=http, min_interval=0)


def test_linky_renamed_fields_are_a_format_change_but_an_empty_answer_is_not(tmp_path):
    renamed = {"grandeur": [{"unite": "Wh", "points": [{"jour": "2024-01-01", "wh": "12345"}]}]}
    with pytest.raises(FormatError) as err:
        _linky(tmp_path, renamed)
    assert "consommation_quotidienne" in str(err.value) and "champs vus : jour, wh" in str(err.value)
    assert "12345" not in str(err.value) and "2024-01-01" not in str(err.value)
    assert _linky(tmp_path, {"grandeur": [{"unite": "Wh", "points": []}]}) == 0
    # Known fields with a null value: no data, not a format change.
    assert _linky(tmp_path, {"grandeur": [{"points": [{"d": "2024-01-01", "v": None}]}]}) == 0


def _linky_store(tmp_path, body, store=None):
    from collector.enedis import collect

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=body)  # daily totals and daily maximum power alike

    store = store or Store(tmp_path, "pw")
    http = httpx.Client(transport=httpx.MockTransport(handler))
    collect(store, "tok", "1", "2024-01-01", "Europe/Paris", http=http, min_interval=0)
    return store


def test_linky_keeps_only_iso_dates_and_counts_the_others_without_their_value(tmp_path, caplog):
    """#838: "2026/12/01" archived as a day made every later collection stop (date.fromisoformat)."""
    points = [{"d": "2024/12/01", "v": "4321"}, {"d": "2024-13-45", "v": "4322"}, {"d": "2024-12-02", "v": "1000"}]
    with caplog.at_level("WARNING", logger="collector.enedis"):
        store = _linky_store(tmp_path, {"grandeur": [{"unite": "Wh", "points": points}]})
    linky = store.doc("linky")
    assert linky["daily"] == {"2024-12-02": 1000.0} and linky["pmax"] == {"2024-12-02": 1.0}
    assert "2 mesures à la date illisible ignorées (consommation_quotidienne)" in caplog.text
    assert "4321" not in caplog.text and "2024/12/01" not in caplog.text
    # Readings present, none with a readable date: a format change, not "no data".
    with pytest.raises(FormatError, match="consommation_quotidienne.*date » illisible \\(1 mesures\\)") as err:
        _linky_store(tmp_path, {"grandeur": [{"unite": "Wh", "points": [{"d": "01/12/2024", "v": "4321"}]}]})
    assert "4321" not in str(err.value) and "01/12/2024" not in str(err.value)


def test_linky_a_non_iso_day_archived_before_never_stops_the_night(tmp_path):
    store = Store(tmp_path, "pw")
    store.put("linky", "daily", "2024/12/01", None, 1000.0)  # as written before #838
    points = [{"d": "2024-12-02", "v": "500"}]
    store = _linky_store(tmp_path, {"grandeur": [{"unite": "Wh", "points": points}]}, store)
    assert store.doc("linky")["daily"]["2024-12-02"] == 500.0


def test_linky_non_finite_values_are_never_archived(tmp_path):
    """#838: "NaN" / "Infinity" made the archive unreadable by the app (JSON.parse) and rewritten every night."""
    points = [{"d": "2024-12-01", "v": "NaN"}, {"d": "2024-12-02", "v": "Infinity"}, {"d": "2024-12-03", "v": "-inf"}]
    points.append({"d": "2024-12-04", "v": "800"})
    store = _linky_store(tmp_path, {"grandeur": [{"unite": "Wh", "points": points}]})
    assert store.doc("linky")["daily"] == {"2024-12-04": 800.0}
    assert store.doc("linky")["pmax"] == {"2024-12-04": 0.8}


def test_encryption_refuses_a_non_finite_value_without_quoting_it():
    from collector.crypto import encrypt_json

    for bad in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError, match="valeur non finie") as err:
            encrypt_json({"daily": {"2024-12-01": bad}}, "pw", os.urandom(16), 1000)
        assert str(err.value) == "chiffrement refusé : une valeur non finie (NaN ou infini) n'est pas du JSON"
    with pytest.raises(ValueError, match="Circular"):  # another error of json.dumps keeps its own message
        loop: dict = {}
        loop["x"] = loop
        encrypt_json(loop, "pw", os.urandom(16), 1000)


@pytest.mark.parametrize("source", ["linky", "shelly"])
def test_an_unexpected_error_of_linky_or_shelly_never_loses_the_night(tmp_path, monkeypatch, source):
    """#838: like Meross and the devices, Linky and Shelly catch everything: the Intuis night is
    written and the source marked failing by the type of the error only."""
    import collector.__main__ as main
    from collector import enedis, shelly

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(main, "_client", lambda s: intuis(intuis_handler()))
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(tmp_path / "summary.md"))

    def boom(*a, **k):
        raise ValueError("Invalid isoformat string: '2024/12/01' 4321")

    monkeypatch.setattr(enedis, "collect", boom)
    monkeypatch.setattr(enedis, "collect_curve", boom)
    monkeypatch.setattr(enedis, "collect_index", boom)
    monkeypatch.setattr(shelly, "collect", boom)
    extra = (
        {"enedis_token": "tok", "enedis_prm": "12345678901234"}
        if source == "linky"
        else {"shelly_auth_key": "K", "shelly_server": "a.shelly.cloud"}
    )
    settings = Settings(passphrase="pw", data_dir=tmp_path / "data", **extra)
    main.cmd_sync(settings, argparse.Namespace(days=10))  # no exception: the night goes on
    store = Store(tmp_path / "data", "pw")
    assert store.year(2024)["100"]["2024-01-01"] == 1200.0  # the Intuis night is written
    state = store.meta["sources"][source]
    assert state["message"] == "erreur ValueError" and "error" in state
    if source == "linky":
        assert store.meta["sources"]["linky-30min"]["message"] == "erreur ValueError"


def test_linky_curve_format_change(tmp_path):
    from datetime import date

    from collector.enedis import collect_curve

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"interval_reading": [{"horodate": "2024-05-31 00:30:00", "w": "800"}]})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    with pytest.raises(FormatError, match="courbe_de_charge_consommation.*champs vus : horodate, w"):
        collect_curve(Store(tmp_path, "pw"), "t", "1", "2024-05-25", "Europe/Paris", http, 0, today=date(2024, 6, 1))


def test_open_meteo_format_change(tmp_path):
    from collector.weather import open_meteo

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"daily": {"date": ["2024-01-01"], "temperature_2m_min": [1.0]}})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    with pytest.raises(FormatError, match="Open-Meteo.*daily.time » absent"):
        open_meteo(Store(tmp_path, "pw"), 48.85, 2.35, "Europe/Paris", "2024-01-01", http=http)


# ---------------------------------------------------------------- S-1.14 call counters and caps
def test_meter_counts_calls_and_stops_at_the_cap(monkeypatch):
    m = Meter({"intuis": 2})
    for _ in range(2):
        with m.call("intuis"):
            pass
    with m.call("linky"):  # no cap for this source here
        pass
    with pytest.raises(CallCapReached, match="plafond de 2 appels.*MAX_CALLS_INTUIS"), m.call("intuis"):
        pass
    assert [(n, c, cap) for n, c, cap, _s in m.rows()] == [("intuis", 2, 2), ("linky", 1, None)]
    assert m.capped == {"intuis"}
    monkeypatch.setenv("MAX_CALLS_OPEN_METEO", "7")
    monkeypatch.setenv("MAX_CALLS_LINKY", "beaucoup")  # ignored
    caps = caps_from_env()
    assert caps["open-meteo"] == 7 and caps["linky"] == 200 and caps["intuis"] == 300
    assert caps_from_env(backfill=True)["intuis"] == 3000


def test_intuis_cap_stops_cleanly_saves_and_resumes_the_backfill_next_time(tmp_path, monkeypatch):
    import collector.__main__ as main

    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("CONTRACT_JSON", raising=False)
    monkeypatch.delenv("CONTRACT_JSON_VARIABLE", raising=False)
    monkeypatch.setattr(main, "_client", lambda s: intuis(intuis_handler()))
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    monkeypatch.setenv("MAX_CALLS_INTUIS", "6")
    settings = Settings(passphrase="pw", data_dir=tmp_path / "data")
    main.cmd_sync(settings, argparse.Namespace(days=10))  # no exception: clean stop
    store = Store(tmp_path / "data", "pw")
    assert store.meta["backfill_pending"] is True
    assert "plafond de 6 appels" in store.meta["sources"]["intuis"]["message"]
    text = summary.read_text()
    assert "### Appels API" in text and "| intuis | 6 ⛔ | 6 |" in text

    # Next night, cap lifted: the backfill goes on and the flag is cleared.
    monkeypatch.delenv("MAX_CALLS_INTUIS")
    main.cmd_sync(settings, argparse.Namespace(days=10))
    store = Store(tmp_path / "data", "pw")
    assert "backfill_pending" not in store.meta
    assert store.year(2024)["100"]["2024-01-01"] == 1200.0
    assert "message" not in store.meta["sources"]["intuis"]  # success clears the cap message


def test_every_source_is_counted(tmp_path):
    from collector.weather import open_meteo

    def handler(request: httpx.Request) -> httpx.Response:
        daily = {
            "time": ["2024-01-01"],
            "temperature_2m_min": [1.0],
            "temperature_2m_max": [3.0],
            "temperature_2m_mean": [2.0],
        }
        return httpx.Response(200, json={"daily": daily})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    open_meteo(Store(tmp_path, "pw"), 48.85, 2.35, "Europe/Paris", "2024-01-01", http=http)
    Syncer(intuis(intuis_handler()), Store(tmp_path / "i", "pw")).run(days=10)
    counts = {n: c for n, c, _cap, _s in METER.rows()}
    assert counts["open-meteo"] == 2  # archive + forecast
    assert counts["intuis"] >= 3


# ---------------------------------------------------------------- #162 homestatus key names
def test_diagnose_prints_only_key_names_of_homestatus(capsys):
    from collector.diagnose import run, status_keys

    client = intuis(intuis_handler())
    keys = status_keys(client.homestatus("home1"))
    assert keys["rooms"] == ["id", "name", "open_window", "reachable", "therm_measured_temperature",
                             "therm_setpoint_temperature"]  # fmt: skip
    assert keys["modules"] == ["id", "reachable", "type"]  # date-like or free-text keys dropped
    run(client, status_only=True)
    out = capsys.readouterr().out
    assert "fenêtre ouverte : open_window présent" in out
    for secret in ("Salon", "19.5", "home1", "100", "m1", "2024-01-01"):
        assert secret not in out


def test_diagnose_without_open_window():
    from collector.diagnose import status_keys

    assert status_keys({"body": {"home": {"rooms": [{"id": "1"}]}}}) == {"rooms": ["id"], "modules": []}
    assert status_keys({}) == {"rooms": [], "modules": []}


def test_a_document_that_cannot_be_written_never_loses_the_others(tmp_path, capsys):
    """#855: one non-finite value made `Store.save` stop there: the documents after it and meta
    were lost with it. The refused document keeps its version of the day before."""
    store = Store(tmp_path, "pw")
    store.put("linky", "daily", "2026-01-01", None, 100.0)
    store.save({"name": "x"}, [])
    store = Store(tmp_path, "pw")
    store.put("linky", "daily", "2026-01-02", None, float("nan"))
    store.put("2027", "daily", "100", "2027-01-01", float("inf"))  # a year whose file does not exist yet
    store.put("shelly", "daily", "p0", "2026-01-02", 5.0)  # after "linky" in the order of the names
    changed = store.save({"name": "x"}, [])
    assert changed == ["shelly.enc.json", "meta.enc.json"]
    out = capsys.readouterr().out
    assert "2 documents non enregistrés (valeur non finie) : 2027, linky" in out
    assert "nan" not in out.lower().replace("finie", "") and "inf" not in out.lower().replace("finie", "")
    again = Store(tmp_path, "pw")
    assert again.doc("linky")["daily"] == {"2026-01-01": 100.0}
    assert again.doc("shelly")["daily"]["p0"] == {"2026-01-02": 5.0}
    assert again.meta["years"] == [] and not (tmp_path / "2027.enc.json").exists()  # never a year without its file


def test_only_a_non_finite_value_is_set_aside(tmp_path):
    """#855: any other error of a document (a bug) still stops the save, loudly."""
    store = Store(tmp_path, "pw")
    store.put("linky", "daily", "2026-01-01", None, object())
    with pytest.raises(TypeError):
        store.save({"name": "x"}, [])


def test_a_first_document_refused_leaves_no_trace_of_a_file(tmp_path, monkeypatch):
    """#855: refused before its first writing, a document is not announced to the app; a whole year missing
    asks the history again; the names reach the file of the failure issue."""
    from collector.reglages import write_refused_file

    store = Store(tmp_path, "pw")
    store.put("linky", "daily", "2026-01-01", None, float("inf"))
    store.put("2025", "daily", "100", "2025-01-01", float("nan"))
    store.put("2026", "daily", "100", "2026-01-01", 1.0)
    store.save({"name": "x"}, [], {"has_linky": True, "has_station": True})
    meta = Store(tmp_path, "pw").meta
    assert "has_linky" not in meta and meta["has_station"] is True
    assert meta["years"] == [2026] and meta["backfill_pending"] is True
    monkeypatch.setenv("REFUSED_FILE", str(tmp_path / "refused.txt"))
    write_refused_file(store.refused)
    assert (tmp_path / "refused.txt").read_text() == "2025, linky"
    # once readable, nothing is refused any more: the issue can close
    store.put("linky", "daily", "2026-01-01", None, 100.0)
    store.save({"name": "x"}, [], {"has_linky": True})
    write_refused_file(store.refused)
    assert store.meta["has_linky"] is True and (tmp_path / "refused.txt").read_text() == ""


def test_the_failure_issue_stays_open_while_a_document_is_refused():
    text = (Path(__file__).parents[1] / ".github/workflows/collect.yml").read_text(encoding="utf-8")
    opening = text.split("- name: Alerte en cas d'échec\n")[1].split("\n")[0]
    closing = text.split("- name: Fermeture de l'alerte\n")[1].split("\n")[0]
    assert opening.strip() == "if: failure() || steps.refus.outputs.noms != ''"
    assert closing.strip().endswith("&& steps.refus.outputs.noms == ''")


def test_a_half_hour_that_is_not_a_number_is_a_half_hour_not_measured():
    """#855: `int(round(nan))` stopped the whole collection."""
    from zoneinfo import ZoneInfo

    from collector.room30 import to_days

    t = 1767225600  # 2026-01-01 00:00 UTC
    days = to_days(
        [(t, [float("nan"), None, None]), (t + 1800, [100.0, None, None])], [(t, [float("inf"), 19.0])], ZoneInfo("UTC")
    )
    hp, _hc, temp, setpoint = days["2026-01-01"]
    assert hp[:2] == [None, 100] and temp[0] is None and setpoint[0] == 19


def test_the_unusual_days_kept_are_the_furthest_as_shown(tmp_path, monkeypatch):
    """#865 L3: the five days sent to Claude are chosen on the gap their own numbers say."""
    from collector import insights, unusual

    days = [{"day": f"2026-01-0{n}", "kwh": 20.0 + n, "expected": 14.0, "z": 3.0} for n in range(1, 6)]
    days.append({"day": "2026-01-06", "kwh": 4.0, "expected": -9.0, "z": 3.0})  # +13 raw, +4 as shown
    monkeypatch.setattr(unusual, "store_anomalies", lambda store: days)
    weather = {d["day"]: [0.0, 0.0, 0.0] for d in days}
    kept = insights._unusual_days(Store(tmp_path, "pw"), weather, "2026-01-01", "2026-01-31")
    assert len(kept) == 5 and all(d["chauffage_kwh"] > 20 for d in kept)


@pytest.fixture(scope="module")
def shell_max_day_notes():
    """MAX_DAY_NOTES set as in a shell: before the fixtures of each test (a module one runs first)."""
    with pytest.MonkeyPatch.context() as mp:
        mp.setenv(daynote.ENV_MAX, "0")
        yield


def test_the_shared_fixture_removes_the_local_max_day_notes(shell_max_day_notes):
    """#865 L5: only the autouse fixture `_fresh_ia_budget` can have removed it here
    (tests/test_jour_explique.py has one of its own, and calls `drop_ia_env` itself)."""
    assert daynote.ENV_MAX not in os.environ


def test_a_year_only_looked_at_is_never_announced(tmp_path):
    """A total of 0 for a month before the first reading made the backfill look at the year before:
    `meta.years` announced a file never written, and the app, which reads them all, did not open."""
    store = Store(tmp_path, "pw")
    store.merge("A", "2026-01-15", 100.0)
    assert store.year(2025) == {}
    assert store.years() == [2026]
    store.save({"id": "h"}, [])
    assert store.meta["years"] == [2026] == Store(tmp_path, "pw").years()
    assert sorted(p.name for p in tmp_path.glob("2*")) == ["2026.enc.json"]
