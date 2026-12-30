import json
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import pytest

from collector.api import IntuisClient, chunk_ranges
from collector.config import Settings
from collector.crypto import DecryptError, decrypt_json, encrypt_json
from collector.model import HEATING, WATER_HEATER, classify_room, parse_homes, parse_room_measures, to_local_day
from collector.storage import Store
from collector.sync import Syncer

FIX = Path(__file__).parent / "fixtures"


def load(name):
    return json.loads((FIX / name).read_text())


def test_parse_homes_classifies_rooms():
    (home,) = parse_homes(load("homesdata.json"))
    assert home.bridge_id == "gw"
    cats = {r.name: r.category for r in home.rooms}
    assert cats == {
        "Salon": HEATING,
        "Chambre": HEATING,
        "Chauffe-eau": WATER_HEATER,
    }


def test_override_and_name_heuristics():
    assert classify_room("Ballon d'eau chaude", ["NMH"]) == WATER_HEATER
    assert classify_room("Salon", ["NMH"], override="ignore") == "ignore"


def test_parse_measures_sums_tariff_columns():
    data = parse_room_measures(load("gethomemeasure.json"), 86400)
    assert data["100"] == [(1704063600, 1200.0), (1704150000, 1500.0)]
    assert data["300"] == []


def test_local_day_handles_midnight_buckets():
    # 2024-01-01 00:00 Paris == 2023-12-31 23:00 UTC
    assert to_local_day(1704063600, "Europe/Paris") == "2024-01-01"
    # Bucket reported at noon stays on the same day
    assert to_local_day(1704063600 + 12 * 3600, "Europe/Paris") == "2024-01-01"


def test_chunk_ranges_respects_point_limit():
    chunks = chunk_ranges(0, 3000 * 86400, "1day")
    assert all((e - b) / 86400 < 1024 for b, e in chunks)
    assert chunks[0][0] == 0 and chunks[-1][1] == 3000 * 86400


def test_crypto_roundtrip_and_wrong_passphrase():
    env = encrypt_json({"a": 1}, "secret", b"0" * 16, 600_000)
    assert decrypt_json(env, "secret") == {"a": 1}
    with pytest.raises(DecryptError):
        decrypt_json(env, "nope")
    # Unknown format or KDF: refused before any derivation (#236)
    for bad in (
        {**env, "v": 3},
        {**env, "v": True},
        {**env, "kdf": "scrypt"},
        {k: v for k, v in env.items() if k != "v"},
    ):
        with pytest.raises(DecryptError, match="Format"):
            decrypt_json(bad, "secret")


def test_csv_text_neutralises_formulas():
    from collector.__main__ import csv_text

    for v in ("=1+1", "+33", "-x", "@a", "\tx", "\rx"):
        assert csv_text(v) == "'" + v
    assert csv_text("Salon = bureau") == "Salon = bureau"
    assert csv_text("") == ""


def test_store_is_idempotent(tmp_path):
    s = Store(tmp_path, "pw")
    s.merge("100", "2024-01-01", 1200.0)
    assert set(s.save({"id": "h"}, [])) == {"2024.enc.json", "meta.enc.json"}
    s2 = Store(tmp_path, "pw")
    s2.merge("100", "2024-01-01", 1200.0)
    assert s2.save({"id": "h"}, []) == []
    assert s2.year(2024) == {"100": {"2024-01-01": 1200.0}}


def test_sync_end_to_end_with_mock_api(tmp_path):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            body = dict(x.split("=") for x in request.content.decode().split("&"))
            assert body["grant_type"] == "password" and body["user_prefix"] == "muller"
            return httpx.Response(200, json={"access_token": "t", "refresh_token": "r", "expires_in": 10800})
        assert request.headers["Authorization"] == "Bearer t"
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        if path == "/api/gethomemeasure":
            req = json.loads(request.content)
            seen.append(req["home"]["rooms"][0]["type"])
            assert req["home"]["rooms"][0]["bridge"] == "gw"
            return httpx.Response(200, json=load("gethomemeasure.json"))
        return httpx.Response(404)

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    store = Store(tmp_path, "pw")
    changed = Syncer(client, store).run(days=10)
    assert "2024.enc.json" in changed
    assert store.year(2024)["100"]["2024-01-01"] == 1200.0
    assert store.meta["rooms"][2]["category"] == WATER_HEATER
    assert seen[0].count("sum_energy_elec") == 3


def test_fallback_to_room_endpoint_when_home_measure_is_empty(tmp_path):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        if path == "/api/gethomemeasure":
            return httpx.Response(200, json={"body": {"home": {"rooms": [{"id": "100", "measures": []}]}}})
        if path == "/api/getroommeasure":
            form = dict(x.split("=") for x in request.content.decode().split("&"))
            if form["room_id"] != "100":
                return httpx.Response(200, json={"body": []})
            return httpx.Response(200, json={"body": {"1704063600": [500], "1704150000": [None]}})
        return httpx.Response(404)

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    syncer = Syncer(client, Store(tmp_path, "pw"))
    syncer.run()
    assert syncer.strategy[0] == "room"
    assert syncer.store.year(2024)["100"] == {"2024-01-01": 500.0}


def test_water_heater_is_read_at_module_level(tmp_path):
    """The room holding an NMW returns nothing; the module itself carries the energy."""
    requests = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        if path == "/api/gethomemeasure":
            req = json.loads(request.content)
            requests.append(req)
            body = load("gethomemeasure.json")
            body["body"]["home"]["modules"] = [
                {"id": m["id"], "measures": [{"beg_time": 1704063600, "step_time": 86400, "value": [[None, 700, 50]]}]}
                for m in req["home"].get("modules", [])
            ]
            return httpx.Response(200, json=body)
        return httpx.Response(404)

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    store = Store(tmp_path, "pw")
    Syncer(client, store).run(days=10)
    assert requests[0]["home"]["modules"] == [
        {"id": "m4", "bridge": "gw", "type": requests[0]["home"]["rooms"][0]["type"]}
    ]
    assert store.year(2024)["300"] == {"2024-01-01": 750.0}
    assert store.year(2024)["100"]["2024-01-01"] == 1200.0


def test_water_heater_combines_room_and_module_levels_without_double_count(tmp_path):
    """Old installation measured at room level, the new Aqua Manager at module level."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        req = json.loads(request.content)
        rooms = [
            {"id": r["id"], "measures": [{"beg_time": 1704063600, "step_time": 86400, "value": [[400], [300]]}]}
            for r in req["home"]["rooms"]
        ]
        modules = [
            {"id": m["id"], "measures": [{"beg_time": 1704150000, "step_time": 86400, "value": [[500], [600]]}]}
            for m in req["home"].get("modules", [])
        ]
        return httpx.Response(200, json={"body": {"home": {"rooms": rooms, "modules": modules}}})

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    store = Store(tmp_path, "pw")
    store.merge("300", "2023-06-01", 999.0)  # a day the source no longer serves: kept (#1130)
    Syncer(client, store).run(backfill=True)
    assert store.year(2023)["300"] == {"2023-06-01": 999.0}
    # day 1: room only; day 2: max(room 300, module 500); day 3: module only
    assert store.year(2024)["300"] == {"2024-01-01": 400.0, "2024-01-02": 500.0, "2024-01-03": 600.0}


def test_water_heater_outside_any_room_becomes_virtual_room():
    payload = load("homesdata.json")
    home = payload["body"]["homes"][0]
    home["rooms"] = [r for r in home["rooms"] if r["id"] != "300"]
    home["modules"][-1]["name"] = "Ballon"
    (parsed,) = parse_homes(payload)
    assert parsed.water_heaters == {"m4": "m4"}
    virtual = parsed.rooms[-1]
    assert (virtual.id, virtual.category, virtual.virtual) == ("m4", WATER_HEATER, True)
    assert "m4" not in parsed.api_room_ids()


def test_measure_families_are_combined_with_max_not_sum(tmp_path):
    """Old days answer only under _heating, recent ones under tariffs; overlaps keep the max."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        mtype = json.loads(request.content)["home"]["rooms"][0]["type"]
        values = {
            "sum_energy_elec_heating": [[100], [None]],  # 1 Jan only
            "sum_energy_elec": [[90], [200]],  # overlaps 1 Jan, has 2 Jan
            "sum_energy_elec$0,sum_energy_elec$1,sum_energy_elec$2": [[None, None, None], [150, 60, None]],
            "temperature,sp_temperature": [[19.46, 19], [None, None]],
        }.get(mtype, [])
        room = {"id": "100", "measures": [{"beg_time": 1704063600, "step_time": 86400, "value": values}]}
        return httpx.Response(200, json={"body": {"home": {"rooms": [room]}}})

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    syncer = Syncer(client, Store(tmp_path, "pw"))
    syncer.run(days=10)
    assert syncer.strategy == ("home", "ALL")
    assert syncer.store.year(2024)["100"] == {"2024-01-01": 100.0, "2024-01-02": 210.0}
    # tariff columns kept apart for the cost, temperatures stored per room and day
    assert syncer.store.doc("2024")["tariffs"]["100"] == {"2024-01-02": [150.0, 60.0, 0.0]}
    assert syncer.store.doc("2024")["temps"]["100"] == {"2024-01-01": [19.5, 19.0]}
    assert syncer.store.meta["has_tariffs"] and syncer.store.meta["has_temps"]


def test_open_meteo_fills_outdoor_temperatures(tmp_path):
    from collector.weather import open_meteo

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["latitude"] == "48.85"
        daily = {
            "time": ["2024-01-01", "2024-01-02"],
            "temperature_2m_min": [1.0, None],
            "temperature_2m_max": [7.0, 9.0],
            "temperature_2m_mean": [None, 5.0],
        }
        return httpx.Response(200, json={"daily": daily})

    store = Store(tmp_path, "pw")
    http = httpx.Client(transport=httpx.MockTransport(handler))
    open_meteo(store, 48.8534, 2.3488, "Europe/Paris", "2024-01-01", http=http)
    weather = store.doc("weather")
    assert weather["source"] == "open-meteo"
    assert weather["outdoor"] == {"2024-01-01": [1.0, 7.0, 4.0]}  # mean computed, incomplete day dropped


def test_station_rotates_refresh_token_and_reads_every_module(tmp_path):
    from collector.station import Station

    tokens = []

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            form = dict(x.split("=") for x in request.content.decode().split("&"))
            tokens.append(form["refresh_token"])
            return httpx.Response(200, json={"access_token": "a", "refresh_token": f"r{len(tokens)}"})
        if path == "/api/getstationsdata":
            modules = [
                {"_id": "out", "type": "NAModule1", "module_name": "Extérieur"},
                {"_id": "kids", "type": "NAModule4", "module_name": "Chambre enfants"},
                {"_id": "cave", "type": "NAModule4", "module_name": "Cave"},
                {"_id": "wind", "type": "NAModule2", "module_name": "Anémomètre"},
            ]
            return httpx.Response(
                200,
                json={
                    "body": {"devices": [{"_id": "main", "type": "NAMain", "module_name": "Salon", "modules": modules}]}
                },
            )
        if path == "/api/getmeasure":
            module = request.url.params.get("module_id")
            # G4 (#221): the anemometer is never asked anything (it has no temperature)
            assert module != "wind"
            if "pressure" in request.url.params["type"]:
                assert module is None and request.url.params["scale"] == "1day"  # main module only
                return httpx.Response(
                    200, json={"body": {"1704063600": [1016.4, 1012.0, 1019.9], "1704150000": [1009.2, 1005.1, 1013.3]}}
                )
            assert ("co2" in request.url.params["type"]) == (module != "out")
            if request.url.params["scale"] == "1hour":
                return httpx.Response(200, json={"body": []})
            values = {
                "out": [-2.0, 6.0, None, 85],
                "kids": [18.0, 20.0, 19.1, 55, 900],
                "cave": [12.0, 13.0, 12.5, 70, 500],
            }
            return httpx.Response(200, json={"body": {"1704063600": values.get(module, [19.0, 21.0, 20.2, 50, 700])}})
        return httpx.Response(404)

    store = Store(tmp_path, "pw")
    http = httpx.Client(transport=httpx.MockTransport(handler))
    Station(store, "id", "secret", "seed", http=http, min_interval=0).collect("Europe/Paris", "2024-01-01")
    Station(store, "id", "secret", "seed", http=http, min_interval=0).collect("Europe/Paris", "2024-01-01")
    assert tokens == ["seed", "r1"]  # second run uses the rotated token
    weather = store.doc("weather")
    assert weather["source"] == "netatmo"
    assert weather["outdoor"]["2024-01-01"] == [-2.0, 6.0, 2.0]
    assert weather["indoor"]["2024-01-01"] == 20.2
    station = store.doc("station")
    names = [m["name"] for m in station["modules"].values()]
    assert names == ["Salon", "Extérieur", "Chambre enfants", "Cave", "Anémomètre"]
    assert station["daily"]["m2"]["2024-01-01"] == [18.0, 20.0, 19.1, 55, 900]
    assert station["daily"]["m1"]["2024-01-01"] == [-2.0, 6.0, 2.0, 85, None]
    assert "m4" not in station["daily"]  # the anemometer has no daily temperature
    # S-11.4 (#220): pressure of the main module, with the trend vs the day before
    assert station["pressure"]["m0"] == {
        "2024-01-01": [1016.4, 1012.0, 1019.9, None],
        "2024-01-02": [1009.2, 1005.1, 1013.3, -7.2],
    }
    assert "noise" not in station  # opt-in only (STATION_NOISE)


def test_station_noise_is_opt_in_and_kept_as_noisy_hours_per_day(tmp_path):
    from collector.station import NOISY_ABOVE, Station, noisy_hours

    zone = ZoneInfo("Europe/Paris")
    base = int(datetime(2024, 1, 1, 0, tzinfo=zone).timestamp())
    points = [(base + h * 3600, [40 + h]) for h in range(24)] + [(base + 86400, [None])]
    days = noisy_hours(points, zone)
    assert days == {"2024-01-01": {"n": 24, "loud": sum(1 for h in range(24) if 40 + h > NOISY_ABOVE)}}

    asked = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "a", "refresh_token": "r"})
        if request.url.path == "/api/getstationsdata":
            return httpx.Response(200, json={"body": {"devices": [{"_id": "main", "type": "NAMain", "modules": []}]}})
        asked.append(request.url.params["type"])
        if request.url.params["type"] == "noise":
            return httpx.Response(
                200, json={"body": {str(base + h * 3600): [70 if h in (20, 21) else 38] for h in range(24)}}
            )
        return httpx.Response(200, json={"body": []})

    http = httpx.Client(transport=httpx.MockTransport(handler))
    Station(Store(tmp_path / "a", "pw"), "id", "s", "seed", http=http, min_interval=0).collect(
        "Europe/Paris", "2024-01-01"
    )
    assert "noise" not in asked  # off by default
    store = Store(tmp_path / "b", "pw")
    Station(store, "id", "s", "seed", http=http, min_interval=0, noise=True).collect("Europe/Paris", "2024-01-01")
    assert "noise" in asked
    assert store.doc("station")["noise"]["m0"] == {"2024-01-01": {"n": 24, "loud": 2}}
    assert set(store.doc("station")["noise"]["m0"]["2024-01-01"]) == {"n", "loud"}  # never an hour


def test_linky_parser_accepts_unknown_shapes_and_kwh(tmp_path):
    from collector.enedis import collect

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer tok"
        assert request.url.params["pointId"] == "12345678901234"
        if request.url.path.endswith("puissance_conso_max_quotidienne"):
            return httpx.Response(200, json={"mesures": [{"date": "2024-01-01", "valeur": 7350}]})
        return httpx.Response(
            200,
            json={
                "mesures": [
                    {"date": "2024-01-01", "valeur": 21.5},
                    {"date": "2024-01-02T00:00:00+01:00", "valeur": "18"},
                ]
            },
        )

    store = Store(tmp_path, "pw")
    n = collect(
        store,
        "tok",
        "12345678901234",
        "2024-01-01",
        "Europe/Paris",
        http=httpx.Client(transport=httpx.MockTransport(handler)),
        min_interval=0,
    )
    assert n > 0
    assert store.doc("linky")["daily"]["2024-01-01"] == 21500.0  # kWh payload converted to Wh
    assert store.doc("linky")["pmax"]["2024-01-01"] == 7.35  # VA converted to kVA


def test_monthly_totals_fill_days_lost_by_the_backend(tmp_path):
    """Daily values missing for part of a month, monthly total intact: spread the gap."""

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if path == "/api/homesdata":
            return httpx.Response(200, json=load("homesdata.json"))
        req = json.loads(request.content)
        if req["home"]["rooms"][0]["type"] != "sum_energy_elec":
            return httpx.Response(200, json={"body": {"home": {"rooms": []}}})
        if req["scale"] == "1month":
            measures = [{"beg_time": 1706742000, "step_time": 2592000, "value": [[31000]]}]  # Feb 2024
        elif req["scale"] == "1day":
            # only 1-27 Feb 2024 at 1000 Wh, 28-29 lost
            measures = [{"beg_time": 1706742000, "step_time": 86400, "value": [[1000]] * 27}]
        else:
            measures = []
        rooms = [{"id": "100", "measures": measures}]
        return httpx.Response(200, json={"body": {"home": {"rooms": rooms}}})

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base="https://x")
    client = IntuisClient(settings, http=httpx.Client(transport=httpx.MockTransport(handler)), min_interval=0)
    store = Store(tmp_path, "pw")
    Syncer(client, store).run(backfill=True)
    feb = {d: v for d, v in store.year(2024)["100"].items() if d.startswith("2024-02")}
    assert sum(feb.values()) == 31000.0
    assert feb["2024-02-28"] == feb["2024-02-29"] == 2000.0
    assert store.doc("2024")["estimated"]["100"] == {"2024-02-28": 1, "2024-02-29": 1}
    # S-1.10: coverage per month, written at save time
    assert store.doc("2024")["coverage"]["100"]["2024-02"] == [27, 2, 0]


def test_coverage_counts_real_estimated_and_missing_days_of_stored_years(tmp_path):
    """Years stored before coverage existed get it on the next save (S-1.10)."""
    store = Store(tmp_path, "pw")
    for d in range(1, 11):  # 1-10 March real
        store.merge("r1", f"2024-03-{d:02d}", 500.0)
    for d in range(11, 16):  # 11-15 estimated from the monthly total
        store.merge("r1", f"2024-03-{d:02d}", 700.0)
        store.put("2024", "estimated", "r1", f"2024-03-{d:02d}", 1)
    store.merge("r1", "2024-04-02", 500.0)  # 16 Mar - 1 Apr lost, nothing after 2 Apr
    store.merge("r2", "2024-04-01", 100.0)  # a room that starts later
    store.merge("r2", "2024-04-02", 100.0)
    store.save({"id": "h"}, [])
    assert "coverage" not in Store(tmp_path, "pw").doc("2024")  # plain save: unchanged format

    again = Store(tmp_path, "pw")
    again.update_coverage()
    again.save({"id": "h"}, [])
    cov = Store(tmp_path, "pw").doc("2024")["coverage"]
    assert cov["r1"] == {"2024-03": [10, 5, 16], "2024-04": [1, 0, 1]}
    assert cov["r2"] == {"2024-04": [2, 0, 0]}


def test_insights_use_only_computed_numbers(tmp_path):
    from datetime import date
    from types import SimpleNamespace

    from collector.insights import compute_facts, generate, unknown_numbers

    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("100", f"2024-01-{d:02d}", 10000.0)
        store.merge("100", f"2023-01-{d:02d}", 12000.0)
    store.save({"id": "h"}, [{"id": "100", "name": "Salon", "category": HEATING}])
    facts = compute_facts(store, "2024-01")
    assert facts["chauffage_kwh"] == 310.0 and facts["chauffage_kwh_annee_precedente"] == 372.0
    assert unknown_numbers("Pièce A : 310 kWh contre 372 kWh", facts) == []
    assert unknown_numbers("soit 999 kWh", facts) == [999.0]

    calls = []

    def create(**kw):
        calls.append(kw)
        text = "### Bien\n310 kWh, 999 kWh" if len(calls) == 1 else "### Bien\nPièce A : 310 kWh contre 372 kWh."
        usage = SimpleNamespace(input_tokens=1000, output_tokens=500, cache_read_input_tokens=None)
        return SimpleNamespace(
            stop_reason="end_turn",
            model="claude-opus-5-5",
            usage=usage,
            content=[SimpleNamespace(type="text", text=text)],
        )

    client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
    assert generate(store, today=date(2024, 2, 10), client=client)
    assert len(calls) == 2  # invented number → one rewrite
    assert calls[0]["model"] == "claude-opus-5-5" and calls[0]["fallbacks"] == "default"
    assert calls[0]["betas"] == ["server-side-fallback-2026-07-01"]
    assert calls[0]["output_config"] == {"effort": "medium"}
    doc = store.doc("insights")
    assert doc["period"] == "2024-01" and doc["verified"]
    assert doc["markdown"] == "### Bien\nSalon : 310 kWh contre 372 kWh."  # real name restored locally
    assert doc["pseudonyms"] == {"Pièce A": "Salon"}
    # S-5.8: 2 requests × (1000 in × $4 + 500 out × $20) / 1e6 = $0.028
    u = doc["usage"]
    assert u["requests"] == 2 and u["input_tokens"] == 2000 and u["output_tokens"] == 1000
    assert u["cost_usd"] == pytest.approx(0.028) and u["served_by"] == ["claude-opus-5-5"]
    assert u["cost_eur"] == pytest.approx(0.028 * u["eur_per_usd"], abs=1e-4)
    assert not generate(store, today=date(2024, 2, 11), client=client)  # once per month


def test_insights_never_send_room_or_module_names(tmp_path):
    """S-5.7: pseudonyms in everything sent; real names only in the stored text."""
    from datetime import date
    from types import SimpleNamespace

    from collector.insights import generate, restore_names

    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("id-kids", f"2024-01-{d:02d}", 8000.0)
        store.merge("id-kids", f"2023-01-{d:02d}", 6000.0)
        store.merge("id-ce", f"2024-01-{d:02d}", 3000.0)
        store.put("2024", "temps", "id-kids", f"2024-01-{d:02d}", [19.5, 19.0])
        store.put("station", "daily", "m2", f"2024-01-{d:02d}", [18.0, 20.0, 19.0, 55, 1100 if d < 10 else 800])
        store.put("station", "nightly", "m2", f"2024-01-{d:02d}", {"n": 9, "co2_max": 1500, "h_co2_1000": 2})
        store.put("station", "hours", "m2", f"2024-01-{d:02d}", {"n": 24, "humid": 1, "cold": 3})
    store.set_top(
        "station",
        "modules",
        {
            "m1": {"name": "Jardin", "type": "NAModule1", "indoor": False},
            "m2": {"name": "Chambre des enfants", "type": "NAModule4", "indoor": True},
        },
    )
    store.save(
        {"id": "home-xyz", "name": "Villa Rose"},
        [
            {"id": "id-kids", "name": "Chambre des enfants", "category": HEATING},
            {"id": "id-ce", "name": "Chauffe-eau", "category": WATER_HEATER},
        ],
    )
    sent = []

    def create(**kw):
        sent.append(json.dumps(kw["messages"], ensure_ascii=False) + kw["system"])
        text = "### Bilan\nLa pièce A a consommé 248 kWh ; Capteur A : 1500 ppm au plus fort."
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=text)])

    client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
    assert generate(store, today=date(2024, 2, 3), client=client)
    blob = "".join(sent)
    for secret in ("Chambre des enfants", "Chauffe-eau", "id-kids", "id-ce", "Villa Rose", "home-xyz", "Jardin", "m2"):
        assert secret not in blob
    assert "Pièce A" in blob and "Pièce B" in blob and "Capteur A" in blob
    doc = store.doc("insights")
    facts = doc["facts"]
    comfort = facts["station_confort"]["Capteur A"]
    assert comfort["co2_moyen_ppm"] == 887 and comfort["jours_co2_moyen_sup_1000_ppm"] == 9
    assert comfort["heures_nuit_co2_sup_1000_ppm"] == 62 and comfort["heures_sous_19_degres"] == 93
    assert facts["temperatures_pieces_moyenne_et_consigne"] == {"Pièce A": [19.5, 19.0]}
    assert "Chambre des enfants" not in json.dumps(facts, ensure_ascii=False)
    assert (
        doc["markdown"]
        == "### Bilan\nLa Chambre des enfants a consommé 248 kWh ; Chambre des enfants : 1500 ppm au plus fort."
    )
    assert doc["verified"]  # checked on the text as received
    assert "usage" in doc and doc["usage"]["requests"] == 1  # no usage in the response: counted, no tokens
    # "Pièce AB" is not "Pièce A" + "B"
    assert restore_names("Pièce AB et Pièce A.", {"Pièce A": "Salon", "Pièce AB": "Cave"}) == "Cave et Salon."


def test_insights_facts_cost_unusual_days_linky_and_quality(tmp_path):
    """S-5.6: euros under the shared contract, unusual days, Linky baseload, coverage."""
    from collector.insights import compute_facts, unknown_numbers

    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        day = f"2025-01-{d:02d}"
        tmean = -2 + d % 10  # varied outdoor temperatures for the signature
        store.put("weather", "outdoor", day, None, [tmean - 3, tmean + 3, tmean])
        kwh = 40 - 2 * tmean + (25 if d == 15 else 0)  # the 15th: 25 kWh more than the signature
        store.merge("h", day, kwh * 1000)
        store.merge("w", day, 4000.0)
        store.put("2025", "tariffs", "w", day, [0, 1000, 3000])  # water heater mostly in $2 → $2 is off-peak
        store.put("linky", "daily", day, None, 60000)
        store.put("linky", "pmax", day, None, 7.5 if d == 20 else 5.0)
        for h in range(48):
            store.put("2025.linky30", "curve", f"{day}T{h // 2:02d}:{30 * (h % 2):02d}", None, 150 if h == 8 else 400)
    for d in range(1, 32):
        store.merge("h", f"2024-01-{d:02d}", 30000.0)
    store.put("2025", "coverage", "h", "2025-01", [29, 2, 0])
    store.put("2025", "coverage", "w", "2025-01", [31, 0, 0])
    store.save(
        {"id": "x"},
        [{"id": "h", "name": "Séjour", "category": HEATING}, {"id": "w", "name": "Cumulus", "category": WATER_HEATER}],
        {"contract": [{"from": "2020-01-01", "offer": "edf-trv-hphc", "kva": 9}]},
    )
    facts = compute_facts(store, "2025-01")
    # #689, D101: 75 % off-peak (the water heater's detail) for the room without detail, the year before
    # too. 2025: 1 117 kWh × (0,75 × 0,2068 + 0,25 × 0,27) + 31 × (3 × 0,2068 + 1 × 0,27) = 276,25 €;
    # 2024: 930 kWh × (0,75 × 0,1828 + 0,25 × 0,246) = 184,70 € (9 kVA, the bundled CRE file)
    assert facts["cout_energie_estime_eur"] == 276 and facts["cout_energie_estime_eur_annee_precedente"] == 185
    assert facts["prix_kwh_heures_creuses_eur"] < facts["prix_kwh_heures_pleines_eur"]
    assert facts["abonnement_eur_par_mois"] > 0
    assert [u["jour"] for u in facts["jours_inhabituels"]] == ["15 janvier"]
    assert facts["talon_logement_w"] == 300 and facts["puissance_max_appelee_kva"] == 7.5
    assert facts["qualite_donnees"] == {
        "jours_pieces_reels": 60,
        "jours_pieces_estimes": 2,
        "jours_pieces_manquants": 0,
    }
    # the new numbers are verified like the others
    cost = facts["cout_energie_estime_eur"]
    assert unknown_numbers(f"environ {cost} € ce mois-ci, talon de 300 W", facts) == []
    assert unknown_numbers(f"environ {cost + 57} €", facts) == [float(cost + 57)]
    # no shared contract → no euros (never a made-up price)
    store.meta.pop("contract")
    assert "cout_energie_estime_eur" not in compute_facts(store, "2025-01")


def test_insights_facts_windows_and_boost_grouped(tmp_path):
    """S-5.10: monthly open-window and boost hours per pseudonym, bedrooms merged (S-13.5),
    nothing daily, numbers verified like the others."""
    from collector.insights import BEDROOMS_ALIAS, compute_facts, is_bedroom, unknown_numbers

    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        day = f"2025-01-{d:02d}"
        for rid in ("salon", "ch1", "ch2", "ce"):
            store.merge(rid, day, 5000.0)
        store.put("roomstate", "seen", day, None, 0xFFFFFF if d != 3 else 0xFFFF00)
        store.put("roomstate", "rooms", "salon", day, {"n": 24, "open_window_h": 0.5, "boost_h": 1.0 if d < 3 else 0})
        store.put("roomstate", "rooms", "ch1", day, {"n": 24, "open_window_h": 2.0 if d < 11 else 0, "boost_h": 0})
        store.put("roomstate", "rooms", "ch2", day, {"n": 24, "open_window_h": 1.0 if d == 5 else 0, "boost_h": 0.5})
        store.put("roomstate", "rooms", "ce", day, {"n": 24, "contactor_h": {"auto": 24}})
    store.put("roomstate", "rooms", "salon", "2025-02-01", {"n": 24, "open_window_h": 9.0})  # other month
    store.save(
        {"id": "x"},
        [
            {"id": "salon", "name": "Salon", "category": HEATING},
            {"id": "ch1", "name": "Chambre parentale", "category": HEATING},
            {"id": "ch2", "name": "Chambre d'Émile", "category": HEATING},
            {"id": "ce", "name": "Chauffe-eau", "category": WATER_HEATER},
        ],
    )
    facts = compute_facts(store, "2025-01")
    wb = facts["fenetres_et_boost"]
    assert wb["couverture_releve_pct"] == round((31 * 24 - 8) / (31 * 24) * 100)
    pieces = {p["piece"]: p for p in wb["pieces"]}
    assert set(pieces) == {"Pièce A", BEDROOMS_ALIAS}  # the two bedrooms in one line, the water heater left out
    assert pieces[BEDROOMS_ALIAS] == {
        "piece": BEDROOMS_ALIAS,
        "fenetre_ouverte_h": 21.0,
        "boost_h": 15.5,
        "jours_fenetre_ouverte_1h_ou_plus": 11,
    }
    assert pieces["Pièce A"]["fenetre_ouverte_h"] == 15.5 and pieces["Pièce A"]["boost_h"] == 2.0
    blob = json.dumps(facts, ensure_ascii=False)
    assert "Émile" not in blob and "Chambre parentale" not in blob and "2025-01-05" not in blob
    assert unknown_numbers("fenêtre ouverte 21 h dans les chambres, boost 15,5 h", facts) == []
    assert unknown_numbers("fenêtre ouverte 77 h", facts) == [77.0]
    assert is_bedroom("CHAMBRE d'amis") and not is_bedroom("Salon")
    # no snapshot this month: no entry at all
    assert "fenetres_et_boost" not in compute_facts(store, "2024-12")


def test_rekey_reencrypts_everything_and_rates_strength(tmp_path):
    from collector.rekey import rekey, strength_bits

    store = Store(tmp_path, "ancienne phrase")
    store.merge("100", "2024-01-01", 1200.0)
    store.save({"id": "h"}, [])
    old_salt = (tmp_path / "keyinfo.json").read_text()
    files = rekey(tmp_path, "ancienne phrase", "pivoine tracteur lagune moustache onze")
    assert "2024.enc.json" in files and (tmp_path / "keyinfo.json").read_text() != old_salt
    assert Store(tmp_path, "pivoine tracteur lagune moustache onze").year(2024) == {"100": {"2024-01-01": 1200.0}}
    with pytest.raises(DecryptError):
        Store(tmp_path, "ancienne phrase")
    assert strength_bits("motdepasse") < 50 <= strength_bits("pivoine tracteur lagune moustache onze")


def test_linky_reads_the_2026_enedis_format(tmp_path):
    from collector.enedis import collect

    def handler(request: httpx.Request) -> httpx.Response:
        meta = {"idPrm": "12345678901234", "etapeMetier": "BRUT", "periode": {}, "typeValeur": "x", "pas": "P1D"}
        if request.url.path.endswith("puissance_conso_max_quotidienne"):
            points = [{"d": "2024-01-01T19:20:00+01:00", "v": "8120", "p": "P1D"}]
        else:
            points = [{"d": "2024-01-01", "v": "23500"}, {"d": "2024-01-02", "v": None}]
        return httpx.Response(200, json={**meta, "grandeur": [{"unite": "Wh", "points": points}], "contexte": {}})

    store = Store(tmp_path, "pw")
    http = httpx.Client(transport=httpx.MockTransport(handler))
    collect(store, "tok", "12345678901234", "2024-01-01", "Europe/Paris", http=http, min_interval=0)
    assert store.doc("linky")["daily"] == {"2024-01-01": 23500.0}
    assert store.doc("linky")["pmax"]["2024-01-01"] == 8.12


def test_sources_keep_last_success_and_failure():
    from collector.__main__ import Sources

    s = Sources({"linky": {"ok": "2026-01-01T00:00:00+00:00"}})
    s.ok("intuis")
    s.failed("linky", "HTTP 401 " + "x" * 300)
    assert s.state["intuis"]["ok"] == s.now
    assert s.state["linky"]["ok"] == "2026-01-01T00:00:00+00:00"
    assert s.state["linky"]["error"] == s.now and len(s.state["linky"]["message"]) == 160
    s.ok("linky")
    assert "message" not in s.state["linky"]


def test_settings_strip_pasted_whitespace(monkeypatch):
    monkeypatch.setenv("NETATMO_REFRESH_TOKEN", " abc|def \n")
    monkeypatch.setenv("INTUIS_USERNAME", "moi@example.com ")
    s = Settings.from_env()
    assert s.netatmo_refresh_token == "abc|def" and s.username == "moi@example.com"


def test_station_explains_which_credential_is_refused(tmp_path):
    from collector.station import Station, StationError

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": "invalid_client"})

    st = Station(
        Store(tmp_path, "pw"), "id", "secret", "seed", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    with pytest.raises(StationError, match="NETATMO_CLIENT_ID"):
        st.login()


# ---------------------------------------------------------------- S-1.11 Linky load curve
def _curve_points(day: str, step: str = "PT30M", watts: int = 1000) -> list[dict]:
    """One day of points stamped at the END of each step, Enedis style (winter, +01:00)."""
    from datetime import datetime, timedelta

    minutes = int(step[2:-1])
    start = datetime.fromisoformat(f"{day}T00:00:00+01:00")
    return [
        {"d": (start + timedelta(minutes=minutes * (i + 1))).isoformat(), "v": str(watts), "p": step}
        for i in range(24 * 60 // minutes)
    ]


def test_load_curve_converts_watts_to_wh_for_30_and_10_minute_steps():
    from collector.enedis import parse_curve

    half = parse_curve({"grandeur": [{"points": _curve_points("2024-01-01", "PT30M", 1000)}]}, "Europe/Paris")
    assert len(half) == 48
    assert half["2024-01-01T00:00"] == 500.0  # 1000 W over 30 min, stamped 00:30 = start 00:00
    assert half["2024-01-01T23:30"] == 500.0
    ten = parse_curve({"grandeur": [{"points": _curve_points("2024-01-01", "PT10M", 600)}]}, "Europe/Paris")
    assert len(ten) == 48 and ten["2024-01-01T00:00"] == 300.0  # 3 × 600 W × 10 min
    # Point without step: 30 min assumed; UTC stamps converted to Paris time; bare days ignored.
    body = [{"date": "2024-07-01T10:00:00Z", "value": 2000}, {"d": "2024-07-01", "v": "9"}]
    assert parse_curve(body, "Europe/Paris") == {"2024-07-01T11:30": 1000.0}


def _v2_curve(day: str, step: str, grandeurs: dict[str, tuple[str, int]]) -> dict:
    """The 2026 answer (Enedis « mesures synchrones v2 », the shape of the reference client
    bokub/linky 3.0.0, `APIResponse`): the step once at the top (`pas`), points `{d, v}` only,
    one entry of `grandeur` per measured quantity (code -> (unit, value))."""
    return {
        "idPrm": "x",
        "etapeMetier": "BEST",
        "periode": {"dateDebut": day, "dateFin": day},
        "typeValeur": "x",
        "modeCalcul": "x",
        "pas": step,
        "grandeur": [
            {
                "grandeurMetier": "CONS",
                "grandeurPhysique": code,
                "unite": unit,
                "points": [{"d": p["d"], "v": str(v)} for p in _curve_points(day, step, v)],
                "calendrier": [],
            }
            for code, (unit, v) in grandeurs.items()
        ],
        "contexte": [],
    }


def test_load_curve_without_a_zone_on_the_day_of_25_hours():
    """#882: a naive time said twice is the second hour of the autumn change, not the first one again:
    a steady 1 kW had a peak of 2 kW at 01:30 and a dip at 02:30. The shape is supposed, never seen."""
    from collector.enedis import parse_curve

    times = [f"{m // 60:02d}:{m % 60:02d}" for m in range(30, 24 * 60, 30)]
    i = times.index("02:30") + 1
    times = times[:i] + ["02:00", "02:30"] + times[i:]
    points = [{"date": f"2025-10-26 {t}:00", "value": "1000", "interval_length": "PT30M"} for t in times]
    points.append({"date": "2025-10-27 00:00:00", "value": "1000", "interval_length": "PT30M"})
    assert len(points) == 50
    curve = parse_curve({"interval_reading": points}, "Europe/Paris")
    assert curve.pop("2025-10-26T02:00") == curve.pop("2025-10-26T02:30") == 1000.0  # two periods each
    assert len(curve) == 46 and set(curve.values()) == {500.0}
    # the latest first: the same curve, each pass with its own value
    for n, p in enumerate(points):
        p["value"] = str(100 * n)
    up = parse_curve({"interval_reading": points}, "Europe/Paris")
    assert parse_curve({"interval_reading": points[::-1]}, "Europe/Paris") == up


def test_load_curve_reads_the_step_given_once_at_the_top_of_the_2026_answer():
    """#568: in the 2026 shape of the reference client, `pas` is given once, not per point. Read
    before, a 15-min curve (96 points a day: the count the inventory saw on the real account, 672
    points for 7 days, whatever its cause) would have been read as 30-min points, two per half
    hour, each counted 30 min: the half hours twice their energy."""
    from collector.enedis import parse_curve

    half = parse_curve(_v2_curve("2024-01-01", "PT15M", {"PA": ("W", 1000)}), "Europe/Paris")
    assert len(half) == 48 and set(half.values()) == {500.0}  # 2 × 1000 W × 15 min
    half = parse_curve(_v2_curve("2024-01-01", "PT30M", {"PA": ("W", 1000)}), "Europe/Paris")
    assert len(half) == 48 and set(half.values()) == {500.0}


def test_load_curve_keeps_the_active_power_when_the_answer_has_several_quantities():
    """#568: two quantities in one answer (active power and another one) would have been added into
    the same half hour: a day above the meter's total, the more so as the other quantity weighs."""
    from collector.enedis import parse_curve

    body = _v2_curve("2024-07-01", "PT30M", {"PRI": ("VAr", 300), "PA": ("W", 1000)})
    curve = parse_curve(body, "Europe/Paris")
    assert len(curve) == 48 and set(curve.values()) == {500.0}
    kw = parse_curve(_v2_curve("2024-07-01", "PT30M", {"PA": ("kW", 1)}), "Europe/Paris")
    assert set(kw.values()) == {500.0}  # a curve in kW is converted, never read as W


def test_load_curve_keeps_one_quantity_never_a_sum(caplog):
    """#568 review: unnamed quantities without unit were still added (+30 % here); one is kept, the
    consumption before another `grandeurMetier`, an energy per step (Wh) is not read as watts, and
    the log names the codes left out (never a value)."""
    from collector.enedis import parse_curve

    def part(v, **kw):
        return {**kw, "points": [{"d": p["d"], "v": str(v)} for p in _curve_points("2024-01-01", "PT30M", v)]}

    def body(*parts):
        return {"pas": "PT30M", "grandeur": list(parts)}

    unnamed = parse_curve(body(part(1000), part(300)), "Europe/Paris")
    assert len(unnamed) == 48 and set(unnamed.values()) == {500.0}
    metier = body(
        part(4000, grandeurMetier="PROD", grandeurPhysique="PA", unite="W"), part(1000, grandeurMetier="CONS")
    )
    assert set(parse_curve(metier, "Europe/Paris").values()) == {500.0}
    energy = body(part(250, grandeurPhysique="PA", unite="Wh"))
    assert set(parse_curve(energy, "Europe/Paris").values()) == {250.0}  # Wh per step, as is
    caplog.clear()
    with caplog.at_level("WARNING", logger="collector.enedis"):
        parse_curve(
            body(part(1000, grandeurPhysique="PA", unite="W"), part(300, grandeurPhysique="PRI")), "Europe/Paris"
        )
    assert "gardée : PA, laissées : PRI" in caplog.text and "300" not in caplog.text


def _curve_handler(calls: list, empty: bool = False):
    from datetime import date, timedelta

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/api/courbe_de_charge_consommation"
        assert request.headers["Authorization"] == "Bearer tok"
        start, end = request.url.params["dateDebut"], request.url.params["dateFin"]
        calls.append((start, end))
        points = []
        d = date.fromisoformat(start)
        while not empty and d < date.fromisoformat(end):
            points += _curve_points(d.isoformat())
            d += timedelta(days=1)
        return httpx.Response(200, json={"grandeur": [{"unite": "W", "points": points}]})

    return handler


# ------------------------------------------------------------------ station: hourly readings (S-11)
PARIS = "Europe/Paris"


def _ts(local: str) -> int:
    from datetime import datetime
    from zoneinfo import ZoneInfo

    return int(datetime.fromisoformat(local).replace(tzinfo=ZoneInfo(PARIS)).timestamp())


def test_station_hourly_points_land_on_local_hours_across_dst():
    from zoneinfo import ZoneInfo

    from collector.station import local_hours

    zone = ZoneInfo(PARIS)
    # 2025-03-30: 01:00 UTC is 03:00 CEST, there is no 02 h local.
    spring = [(1743292800 + i * 3600, [10.0 + i, 50.0, 600.0]) for i in range(3)]  # 00:00 → 02:00 UTC
    hours = local_hours(spring, zone, indoor=True)
    assert sorted(hours) == ["2025-03-30T01", "2025-03-30T03", "2025-03-30T04"]
    assert hours["2025-03-30T03"] == [11.0, 50, 600]
    # 2025-10-26: 00:00 and 01:00 UTC are both 02 h local → averaged; timestamps mid-hour stay in it.
    autumn = [(1761436800 + 1800, [10.0, 60.0, 1000.0]), (1761440400 + 1800, [12.0, 70.0, 1200.0])]
    assert local_hours(autumn, zone, indoor=True) == {"2025-10-26T02": [11.0, 65, 1100]}
    # Outdoor module: never a CO₂ value, even if a column comes back.
    assert local_hours([(1761436800, [3.04, 88.4, 400.0])], zone, indoor=False) == {"2025-10-26T02": [3.0, 88, None]}


def _hourly_station(calls):
    """Mock: one main module (living room), kids' bedroom, outdoor. Hourly values depend on
    the local hour: the kids' CO₂ is 1600 ppm from 23 h to 2 h, 1200 at 22 h and 6 h, 600
    otherwise; the living room is 18 °C from 0 h to 5 h; outdoor is humid."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    zone = ZoneInfo(PARIS)

    def value(module, ts):
        h = datetime.fromtimestamp(ts, zone).hour
        if module == "out":
            return [5.0, 90.0]
        if module == "kids":
            co2 = 1600 if h in (23, 0, 1, 2) else 1200 if h in (22, 6) else 600
            return [19.5, 55.0, co2]
        return [18.0 if h < 6 else 20.0, 66.0 if h == 12 else 50.0, 700]

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/oauth2/token":
            return httpx.Response(200, json={"access_token": "a", "refresh_token": "r"})
        if path == "/api/getstationsdata":
            modules = [
                {"_id": "out", "type": "NAModule1", "module_name": "Extérieur"},
                {"_id": "kids", "type": "NAModule4", "module_name": "Chambre enfants"},
                {"_id": "wind", "type": "NAModule2", "module_name": "Vent"},
            ]
            device = {"_id": "main", "type": "NAMain", "module_name": "Salon", "modules": modules}
            return httpx.Response(200, json={"body": {"devices": [device]}})
        if path == "/api/getmeasure":
            p = request.url.params
            module = p.get("module_id") or "main"
            if p["scale"] != "1hour":
                return httpx.Response(200, json={"body": {}})
            assert module != "wind"
            assert ("co2" in p["type"]) == (module != "out")
            begin, end = int(p["date_begin"]), int(p["date_end"])
            calls.append((module, begin, end))
            t0 = begin - begin % 3600
            values = [value(module, t) for t in range(t0, end, 3600)]
            return httpx.Response(200, json={"body": [{"beg_time": t0, "step_time": 3600, "value": values}]})
        return httpx.Response(404)

    return handler


def test_load_curve_backfills_by_7_days_then_only_missing_days(tmp_path):
    from datetime import date

    from collector.enedis import collect_curve

    calls: list = []
    store = Store(tmp_path, "pw")
    kw = {"http": httpx.Client(transport=httpx.MockTransport(_curve_handler(calls))), "min_interval": 0}
    n = collect_curve(store, "tok", "1", "2023-12-15", "Europe/Paris", today=date(2024, 1, 2), **kw)
    assert n == 18 * 48
    assert calls == [
        ("2023-12-30", "2024-01-02"),  # the last 3 days first
        ("2023-12-29", "2023-12-30"),
        ("2023-12-22", "2023-12-29"),
        ("2023-12-15", "2023-12-22"),
    ]
    assert store.doc("2023.linky30")["curve"]["2023-12-31T23:30"] == 500.0
    assert store.doc("linky")["curve_scan"] == "2024-01-01"
    store.merge("100", "2024-01-01", 1.0)
    store.save({"id": "h"}, [])
    assert store.meta["linky_curve_years"] == [2023, 2024] and store.meta["years"] == [2024]

    calls.clear()
    collect_curve(Store(tmp_path, "pw"), "tok", "1", "2023-12-15", "Europe/Paris", today=date(2024, 1, 3), **kw)
    assert calls == [("2023-12-31", "2024-01-03")]  # the last 3 days again, nothing older


def test_load_curve_initial_backfill_is_capped_to_a_year_and_tolerates_empty_answers(tmp_path):
    from datetime import date

    from collector.enedis import collect_curve

    calls: list = []
    kw = {"http": httpx.Client(transport=httpx.MockTransport(_curve_handler(calls, empty=True))), "min_interval": 0}
    store = Store(tmp_path, "pw")
    assert collect_curve(store, "tok", "1", "2020-01-01", "Europe/Paris", today=date(2024, 6, 1), **kw) == 0
    assert calls[-1][0] == "2023-06-02" and len(calls) == 53
    # Empty answer (curve collection not enabled): not an error, and not asked again.
    calls.clear()
    collect_curve(store, "tok", "1", "2020-01-01", "Europe/Paris", today=date(2024, 6, 2), **kw)
    assert calls == [("2024-05-30", "2024-06-02")]
    assert store.linky_curve_years() == []


def test_load_curve_published_a_week_late_is_still_read(tmp_path):
    """Enedis silent for six days, then everything at once: only the last 3 days were asked again, and
    the others stayed without half hours while their daily totals came back."""
    from datetime import date, timedelta

    from collector.enedis import collect_curve

    def night(day: date, empty: bool) -> list:
        calls: list = []
        http = httpx.Client(transport=httpx.MockTransport(_curve_handler(calls, empty=empty)))
        store = Store(tmp_path, "pw")
        collect_curve(store, "tok", "1", "2026-12-01", "Europe/Paris", today=day, http=http, min_interval=0)
        store.save({"id": "h"}, [])
        return calls

    night(date(2026, 12, 26), empty=False)
    for n in range(27, 33):
        night(date(2026, 12, 1) + timedelta(days=n - 1), empty=True)
    assert night(date(2027, 1, 2), empty=False) == [("2026-12-30", "2027-01-02"), ("2026-12-26", "2026-12-30")]
    store = Store(tmp_path, "pw")
    keys = {*store.doc("2026.linky30")["curve"], *store.doc("2027.linky30")["curve"]}
    assert {k[:10] for k in keys} == {(date(2026, 12, 1) + timedelta(days=i)).isoformat() for i in range(32)}
    assert night(date(2027, 1, 3), empty=False) == [("2026-12-31", "2027-01-03")]  # nothing missing any more


def test_an_old_day_of_the_load_curve_refused_does_not_stop_the_recent_ones(tmp_path):
    """The oldest range was asked first: refused, no recent day was read either, night after night."""
    from datetime import date, timedelta

    from collector.enedis import LinkyError, collect_curve

    calls: list = []
    answer = _curve_handler(calls)

    def night(store: Store, day: date, first: str, refused_before: str) -> set[str]:
        def handler(request: httpx.Request) -> httpx.Response:
            start = request.url.params["dateDebut"]
            return httpx.Response(400) if start < refused_before else answer(request)

        http = httpx.Client(transport=httpx.MockTransport(handler))
        collect_curve(store, "tok", "1", first, "Europe/Paris", today=day, http=http, min_interval=0)
        return {k[:10] for y in store.linky_curve_years() for k in store.doc(f"{y}.linky30")["curve"]}

    def days(first: date, n: int) -> set[str]:
        return {(first + timedelta(days=i)).isoformat() for i in range(n)}

    # a curve known up to the 20th, then an old day left empty and refused
    store = Store(tmp_path / "a", "pw")
    night(store, date(2026, 12, 21), "2026-12-10", "")
    store.doc("2026.linky30")["curve"] = {
        k: v for k, v in store.doc("2026.linky30")["curve"].items() if k[:10] != "2026-12-15"
    }
    got = night(store, date(2026, 12, 22), "2026-12-10", "2026-12-16")
    assert "2026-12-21" in got and "2026-12-15" not in got
    # first run, Enedis refusing what is before the activation: all the rest is read, and read once
    store = Store(tmp_path / "b", "pw")
    assert night(store, date(2026, 12, 21), "2026-11-01", "2026-11-28") == days(date(2026, 11, 29), 22)
    assert store.doc("linky")["curve_scan"] == "2026-12-20"
    calls.clear()
    assert night(store, date(2026, 12, 22), "2026-11-01", "") == days(date(2026, 11, 1), 51)
    assert "curve_pending" not in store.doc("linky")
    with pytest.raises(LinkyError):  # the recent days refused: the source is failing
        night(Store(tmp_path / "c", "pw"), date(2026, 12, 22), "2026-11-01", "9999")


@pytest.mark.parametrize("status", [400, 403])
def test_a_refused_range_of_the_load_curve_costs_one_request_a_night_then_is_given_up(tmp_path, status):
    """Refused for good, in the middle of the first year, the days before it answered empty: those before it are
    read, nothing empty is asked again, and the range itself is let go after CURVE_TRIES nights."""
    from datetime import date, timedelta

    from collector.enedis import CURVE_TRIES, collect_curve

    asked: list = []
    answer = _curve_handler([])

    def handler(request: httpx.Request) -> httpx.Response:
        start, end = request.url.params["dateDebut"], request.url.params["dateFin"]
        asked.append(start)
        if start <= "2026-11-20" < end:
            return httpx.Response(status)
        return answer(request) if start < "2026-10-01" or start >= "2026-11-01" else httpx.Response(200, json={})

    store = Store(tmp_path, "pw")
    nights = []
    for i in range(CURVE_TRIES + 2):
        asked.clear()
        http = httpx.Client(transport=httpx.MockTransport(handler))
        day = date(2026, 12, 21) + timedelta(days=i)
        collect_curve(store, "tok", "1", "2026-06-01", "Europe/Paris", today=day, http=http, min_interval=0)
        nights.append([a for a in asked if a < "2026-12-01"])
    assert "2026-06-01T12:00" in store.doc("2026.linky30")["curve"]
    refused = 0 if status == 400 else 1  # no access: the night stops there, the days before wait for the end
    assert len(nights[1]) == 1 and len(nights[CURVE_TRIES - 1]) >= 1
    assert nights[-1] == [] and "curve_pending" not in store.doc("linky")
    assert (len(nights[0]) > 5) is (refused == 0)


def test_sync_keeps_going_without_load_curve_consent_and_flags_expired_token(tmp_path, monkeypatch):
    import collector.enedis as enedis
    from collector.__main__ import Sources, _linky

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("courbe_de_charge_consommation"):
            return httpx.Response(403, json={"error": "no consent"})
        return httpx.Response(200, json={"grandeur": [{"points": [{"d": "2024-01-01", "v": "23500"}]}]})

    def refused(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, json={"error": "expired"})

    monkeypatch.setattr(enedis, "MIN_INTERVAL", 0)
    monkeypatch.setattr(enedis, "_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    store = Store(tmp_path, "pw")
    store.merge("100", "2024-01-01", 1.0)
    settings = Settings(enedis_token="tok", enedis_prm="1")
    sources = Sources(None)
    _linky(settings, store, "Europe/Paris", sources)
    assert sources.state["linky"]["ok"] and "auth_expired" not in sources.state["linky"]
    assert "HTTP 403" in sources.state["linky-30min"]["message"]
    assert store.doc("linky")["daily"]["2024-01-01"] == 23500.0
    assert "tok" not in json.dumps(sources.state)  # only a hash of the secret

    monkeypatch.setattr(enedis, "_client", lambda: httpx.Client(transport=httpx.MockTransport(refused)))
    _linky(settings, store, "Europe/Paris", sources)
    assert sources.state["linky"]["auth_expired"] is True
    assert any(a.startswith("Renouveler le jeton linky") for a in sources.alerts())


# ---------------------------------------------------------------- S-1.12 expiry reminders
def test_expiry_is_estimated_and_announced_30_days_ahead():
    import base64
    from datetime import date

    from collector.__main__ import LINKY_CONSENT_DAYS, Sources
    from collector.enedis import token_dates

    s = Sources(None)
    s.credential("linky", "secret-a")
    s.ok("linky")
    s.state["linky"]["since"] = "2023-12-01"
    s.expiry("linky", None, None, LINKY_CONSENT_DAYS)
    assert s.state["linky"]["expires"] == "2026-11-30" and s.state["linky"]["expires_estimated"]
    assert s.alerts(date(2026, 10, 1)) == []
    assert "le 2026-11-30 —" in s.alerts(date(2026, 11, 1))[0]
    # A new token restarts the clock.
    s.credential("linky", "secret-b")
    assert "since" not in s.state["linky"] and "expires" not in s.state["linky"]
    # A JWT carrying exp gives the real date.
    payload = base64.urlsafe_b64encode(json.dumps({"iat": 1700000000, "exp": 1794700000}).encode()).decode()
    assert token_dates(f"h.{payload.rstrip('=')}.sig") == ("2023-11-14", "2026-11-14")
    assert token_dates("not-a-jwt") == (None, None)


def test_netatmo_invalid_grant_marks_the_token_expired(tmp_path):
    from collector.__main__ import Sources
    from collector.station import Station, StationError

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"error": "invalid_grant"})

    st = Station(
        Store(tmp_path, "pw"), "id", "secret", "seed", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    with pytest.raises(StationError) as err:
        st.login()
    assert err.value.auth
    s = Sources(None)
    s.credential("netatmo", "seed")
    s.failed("netatmo", str(err.value), auth=err.value.auth)
    assert "NETATMO_REFRESH_TOKEN" in s.alerts()[0]
    s.ok("netatmo")
    assert s.alerts() == [] and s.state["netatmo"]["since"]


def test_station_an_unreadable_hourly_answer_does_not_stop_the_other_modules(tmp_path):
    """As for the pressure and the noise: best effort, the daily series are already stored."""
    from collector.station import Station

    answer = _hourly_station([])

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("getmeasure") and "module_id" not in request.url.params:  # the main module
            return httpx.Response(200, text="<html>")
        return answer(request)

    store = Store(tmp_path, "pw")
    http = httpx.Client(transport=httpx.MockTransport(handler))
    station = Station(store, "id", "secret", "seed", http=http, min_interval=0)
    station.login()
    station.collect_hourly(PARIS, now=_ts("2026-01-15T12:00"))
    assert sorted(store.doc("2026.station_h")["hourly"]) == ["m1", "m2"]


def test_station_hourly_backfills_a_year_in_chunks_then_three_days(tmp_path):
    from collector.station import DAY, HOURLY_CHUNK_DAYS, Station

    calls = []
    store = Store(tmp_path, "pw")
    station = Station(
        store,
        "id",
        "secret",
        "seed",
        http=httpx.Client(transport=httpx.MockTransport(_hourly_station(calls))),
        min_interval=0,
    )
    station.login()
    now = _ts("2026-01-15T12:00")
    station.collect_hourly(PARIS, now=now)
    for module in ("main", "kids", "out"):
        ranges = [(b, e) for m, b, e in calls if m == module]
        assert len(ranges) == 10  # 365 days / 40
        assert ranges[0][0] == now - 365 * DAY and ranges[-1][1] == now
        assert all(e - b <= HOURLY_CHUNK_DAYS * DAY for b, e in ranges)
        assert all(ranges[i][1] == ranges[i + 1][0] for i in range(len(ranges) - 1))
        assert all((e - b) // 3600 <= 1024 for b, e in ranges)
    # Stored per year and local hour; the outdoor module has no CO₂ (m0 main, m1 out, m2 kids).
    assert store.doc("2025.station_h")["hourly"]["m2"]["2025-12-01T23"] == [19.5, 55, 1600]
    assert store.doc("2026.station_h")["hourly"]["m1"]["2026-01-10T03"] == [5.0, 90, None]
    assert "m3" not in store.doc("2026.station_h")["hourly"]  # wind gauge: no hourly readings
    assert store.station_hourly_years() == [2025, 2026]

    # Next night: only the last 3 days.
    calls.clear()
    station.collect_hourly(PARIS, now=now + DAY)
    assert sorted(m for m, _b, _e in calls) == ["kids", "main", "out"]
    assert all(b == now - 2 * DAY and e == now + DAY for _m, b, e in calls)

    # Daily aggregates in the station document.
    doc = store.doc("station")
    night = doc["nightly"]["m2"]["2025-12-01"]  # 1 Dec 22:00 → 2 Dec 07:00
    assert night == {"n": 9, "co2_max": 1600, "h_co2_1000": 6, "h_co2_1400": 4, "h_co2_1500": 4}
    assert "m1" not in doc["nightly"]  # outdoor: no CO₂
    assert doc["hours"]["m0"]["2025-12-01"] == {"n": 24, "humid": 1, "cold": 6}
    assert doc["hours"]["m1"]["2025-12-01"] == {"n": 24, "humid": 24}  # outdoor: no « cold »

    # Saved: meta lists the years, yearly energy years are not polluted by "YYYY.station_h".
    store.save({"id": "h", "name": "n", "timezone": PARIS}, [])
    assert (tmp_path / "2025-12.station_h.enc.json").exists()  # #988: a file per month
    assert store.meta["station_hourly_years"] == [2025, 2026]
    assert store.meta["years"] == []


def test_station_night_crosses_midnight_and_counts_thresholds(tmp_path):
    from datetime import date

    from collector.station import aggregate_days

    store = Store(tmp_path, "pw")
    # Night of 31 Dec 2025: 22 h and 23 h of the 31st, 0 h to 6 h of 1 Jan 2026 (other year
    # document); 7 h and 21 h fall outside.
    readings = {
        "2025-12-31T21": [18.0, 70, 2500],
        "2025-12-31T22": [18.5, 66, 1000],  # not above 1000
        "2025-12-31T23": [19.0, 60, 1001],
        "2026-01-01T00": [19.2, 60, 1400],
        "2026-01-01T01": [19.2, 60, 1401],
        "2026-01-01T03": [19.2, 60, 1501],
        "2026-01-01T06": [19.2, 60, None],
        "2026-01-01T07": [19.2, 60, 3000],
    }
    for hour, v in readings.items():
        store.put(f"{hour[:4]}.station_h", "hourly", "m2", hour, v)
    aggregate_days(store, "m2", True, date(2025, 12, 30), date(2026, 1, 1))
    nightly = store.doc("station")["nightly"]["m2"]
    assert nightly["2025-12-31"] == {"n": 5, "co2_max": 1501, "h_co2_1000": 4, "h_co2_1400": 2, "h_co2_1500": 1}
    assert "2025-12-30" not in nightly  # no reading that night
    assert "2026-01-01" not in nightly  # 7 h (3000 ppm) is morning, not night
    hours = store.doc("station")["hours"]["m2"]
    assert hours["2025-12-31"] == {"n": 3, "humid": 2, "cold": 2}  # 70, 66 > 65; 19.0 is not < 19
    assert hours["2026-01-01"] == {"n": 5, "humid": 0, "cold": 0}


# ---------------------------------------------------------------- S-12.1 shared contract
def test_contract_json_is_validated_without_quoting_values():
    from collector.__main__ import ContractError, parse_contract

    ok = (
        '[{"from": "2022-01-01", "offer": "edf-trv-hphc", "kva": 12},'
        ' {"from": "2025-10-14", "offer": "edf-trv-hphc", "kva": 9.0}]'
    )
    assert parse_contract(ok) == [
        {"from": "2022-01-01", "offer": "edf-trv-hphc", "kva": 12},
        {"from": "2025-10-14", "offer": "edf-trv-hphc", "kva": 9},
    ]
    p = lambda day, offer="edf-trv-base", kva="9": f'{{"from": "{day}", "offer": "{offer}", "kva": {kva}}}'  # noqa: E731
    bad = {
        "{": "illisible",
        "[]": "liste",
        p("2022-01-01"): "liste",
        f"[{p('2022-13-01')}]": "date",
        f"[{p('1/1/2022')}]": "date",
        f"[{p('2022-01-01', 'secret-offer')}]": "offre inconnue",
        f"[{p('2022-01-01', kva='10')}]": "puissance",
        f"[{p('2022-01-01', kva='true')}]": "puissance",
        f"[{p('2023-01-01')}, {p('2022-01-01')}]": "triées",
    }
    for raw, why in bad.items():
        with pytest.raises(ContractError, match=why) as err:
            parse_contract(raw)
        assert "secret-offer" not in str(err.value) and "2022-13-01" not in str(err.value)


def test_shared_contract_goes_into_the_encrypted_meta_and_only_a_count_in_the_summary(tmp_path, monkeypatch, capsys):
    from collector.__main__ import _job_summary, shared_contract

    store = Store(tmp_path, "pw")
    store.merge("100", "2024-01-01", 1.0)
    previous = [{"from": "2022-01-01", "offer": "edf-trv-hphc", "kva": 12}]
    monkeypatch.delenv("CONTRACT_JSON", raising=False)
    monkeypatch.delenv("CONTRACT_JSON_VARIABLE", raising=False)
    assert shared_contract(previous) is None  # setting removed: no shared contract any more
    monkeypatch.setenv("CONTRACT_JSON", "not json")
    assert shared_contract(previous) == previous  # invalid: keep the last good one
    assert "not json" not in capsys.readouterr().out
    monkeypatch.setenv(
        "CONTRACT_JSON",
        '[{"from": "2022-01-01", "offer": "edf-trv-hphc", "kva": 12},'
        ' {"from": "2025-10-14", "offer": "edf-trv-hphc", "kva": 9}]',
    )
    contract = shared_contract(None)
    store.save({"id": "h"}, [], {"contract": contract})
    assert Store(tmp_path, "pw").meta["contract"][1] == {"from": "2025-10-14", "offer": "edf-trv-hphc", "kva": 9}
    assert "2025-10-14" not in (tmp_path / "meta.enc.json").read_text()  # encrypted
    summary = tmp_path / "summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(summary))
    _job_summary(store, Syncer(None, store), [])  # type: ignore[arg-type]
    text = summary.read_text()
    assert "| Contrat partagé | oui (2 périodes) |" in text
    assert "2025-10-14" not in text and "edf-trv" not in text


def test_renew_file_lists_only_what_must_be_renewed(tmp_path, monkeypatch):
    from collector.__main__ import Sources, write_renew_file

    path = tmp_path / "renew.txt"
    monkeypatch.setenv("RENEW_FILE", str(path))
    s = Sources(None)
    s.credential("netatmo", "seed-secret")
    s.failed("netatmo", "invalid_grant", auth=True)
    write_renew_file(s.alerts())
    text = path.read_text()
    assert text.startswith("- Renouveler le jeton netatmo") and text.count("\n") == 1
    assert "seed-secret" not in text
    s.ok("netatmo")
    write_renew_file(s.alerts())
    assert path.read_text() == ""
    monkeypatch.delenv("RENEW_FILE")
    write_renew_file(["x"])  # no file asked: nothing written, no error


def test_demo_shows_every_data_quality_case_and_the_contract(tmp_path):
    """S-1.8 / S-1.10: the demo has lost, estimated and suspect days, a contract and Linky."""
    from collector.__main__ import parse_contract
    from collector.demo import generate

    generate(tmp_path)
    s = Store(tmp_path, "demo")
    cov = s.doc("2024")["coverage"]
    assert cov["r-salon"]["2024-02"][2] == 18  # lost at Intuis, every room
    assert cov["r-ch1"]["2024-11"] == [30, 0, 0]  # the second gap touches two rooms only
    assert cov["r-salon"]["2024-11"][2] == 14
    assert "2024-02-20" not in s.year(2024)["r-salon"]
    assert s.doc("linky")["daily"]["2024-02-20"] > 20000  # the meter saw the lost day
    est = s.doc("2023")["estimated"]["r-salon"]
    assert sorted(est) == [f"2023-12-0{d}" for d in range(4, 9)]
    assert len({s.year(2023)["r-salon"][d] for d in est}) == 1  # spread evenly
    assert s.year(2025)["r-salon"]["2025-01-14"] < 0.3 * s.year(2025)["r-salon"]["2025-01-13"]
    assert parse_contract(json.dumps(s.meta["contract"])) == s.meta["contract"]
    assert s.meta["sources"]["linky"]["expires_estimated"] is True


def test_station_keys_stay_stable_when_a_module_is_added(tmp_path):
    from collector.station import Station

    store = Store(tmp_path, "pw")
    st = Station(store, "id", "secret", "tok", http=object())
    main = {"id": "70:ee", "module": None, "type": "NAMain"}
    out = {"id": "70:ee", "module": "02:aa", "type": "NAModule1"}
    kids = {"id": "70:ee", "module": "03:bb", "type": "NAModule4"}
    cellar = {"id": "70:ee", "module": "03:cc", "type": "NAModule4"}
    # First run after the change: keys follow today's order, like before.
    assert st.module_keys([main, out, kids, cellar]) == ["m0", "m1", "m2", "m3"]
    # A new indoor module listed in the middle by the API gets the next free key.
    new = {"id": "70:ee", "module": "03:dd", "type": "NAModule4"}
    assert st.module_keys([main, out, new, kids, cellar]) == ["m0", "m1", "m4", "m2", "m3"]
    # Still the same after a save and reload.
    store.save({"id": "h"}, [])
    st2 = Station(Store(tmp_path, "pw"), "id", "secret", "tok", http=object())
    assert st2.module_keys([cellar, new, main, out, kids]) == ["m3", "m4", "m0", "m1", "m2"]


# ---------------------------------------------------------------- S-3.12 (#221) wind and rain
def test_open_meteo_asks_wind_and_rain_in_the_same_calls(tmp_path):
    from collector.weather import open_meteo

    asked = []

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append(request.url.params["daily"])
        daily = {
            "time": ["2024-01-01", "2024-01-02"],
            "temperature_2m_min": [1.0, 2.0],
            "temperature_2m_max": [7.0, 9.0],
            "temperature_2m_mean": [4.0, 5.0],
            "wind_speed_10m_mean": [18.24, None],
            "wind_gusts_10m_max": [61.7, 40.0],
            "precipitation_sum": [3.25, 0.0],
        }
        return httpx.Response(200, json={"daily": daily})

    store = Store(tmp_path, "pw")
    open_meteo(
        store, 48.85, 2.35, "Europe/Paris", "2024-01-01", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    assert len(asked) == 2 and all("wind_speed_10m_mean" in a and "temperature_2m_mean" in a for a in asked)
    w = store.doc("weather")
    assert w["wind"] == {"2024-01-01": [18.2, 62]}  # a day without the mean wind is not kept
    assert w["rain"] == {"2024-01-01": 3.2, "2024-01-02": 0.0}
    assert w["wind_source"] == "open-meteo"


def test_open_meteo_keeps_the_temperatures_when_the_wind_is_refused(tmp_path):
    from collector.weather import open_meteo

    def handler(request: httpx.Request) -> httpx.Response:
        if "wind" in request.url.params["daily"]:
            return httpx.Response(400, json={"reason": "Cannot initialize WeatherVariable"})
        daily = {
            "time": ["2024-01-01"],
            "temperature_2m_min": [1.0],
            "temperature_2m_max": [7.0],
            "temperature_2m_mean": [4.0],
        }
        return httpx.Response(200, json={"daily": daily})

    store = Store(tmp_path, "pw")
    open_meteo(
        store, 48.85, 2.35, "Europe/Paris", "2024-01-01", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    assert store.doc("weather")["outdoor"] == {"2024-01-01": [1.0, 7.0, 4.0]}
    assert "wind" not in store.doc("weather")


def test_wind_alone_when_the_station_gives_the_temperatures(tmp_path):
    from collector.weather import open_meteo_wind

    asked = []

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append((request.url.host, request.url.params["daily"]))
        daily = {"time": ["2024-01-01"], "wind_speed_10m_mean": [9.0]}
        if "temperature" in request.url.params["daily"]:
            daily |= {"temperature_2m_min": [1.0], "temperature_2m_max": [7.0], "temperature_2m_mean": [4.0]}
        return httpx.Response(200, json={"daily": daily})

    store = Store(tmp_path, "pw")
    store.set_top("weather", "source", "netatmo")
    open_meteo_wind(
        store, 48.85, 2.35, "Europe/Paris", "2024-01-01", http=httpx.Client(transport=httpx.MockTransport(handler))
    )
    # the archive is asked the wind alone; the forecast call also carries the temperatures of the
    # days to come (#799), and a past temperature it returns never replaces the station's
    assert [host for host, _ in asked] == ["archive-api.open-meteo.com", "api.open-meteo.com"]
    assert "temperature" not in asked[0][1] and "temperature_2m_mean" in asked[1][1]
    assert store.doc("weather")["wind"] == {"2024-01-01": [9.0, None]}
    assert store.doc("weather")["source"] == "netatmo"  # the temperatures stay the station's
    assert "outdoor" not in store.doc("weather")


# ---------------------------------------------------------------- #799 the forecast of the days to come
def _forecast_handler(days_ahead: int, seen: list | None = None):
    """An Open-Meteo double: the archive gives yesterday, the forecast today and `days_ahead` days after."""
    today = datetime.now(ZoneInfo("Europe/Paris")).date()

    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.append(dict(request.url.params))
        ahead = days_ahead if request.url.host == "api.open-meteo.com" else 0
        days = [today + timedelta(days=k) for k in range(-1, ahead + 1)]
        daily = {
            "time": [d.isoformat() for d in days],
            "temperature_2m_min": [float(k) for k in range(len(days))],
            "temperature_2m_max": [float(k + 6) for k in range(len(days))],
            "temperature_2m_mean": [float(k + 3) for k in range(len(days))],
            "wind_speed_10m_mean": [10.0] * len(days),
        }
        return httpx.Response(200, json={"daily": daily})

    return today, handler


def test_open_meteo_keeps_the_seven_days_to_come_apart_from_the_measures(tmp_path):
    from collector.weather import FORECAST_DAYS, open_meteo

    seen: list = []
    today, handler = _forecast_handler(9, seen)
    store = Store(tmp_path, "pw")
    first = (today - timedelta(days=1)).isoformat()
    open_meteo(store, 48.85, 2.35, "Europe/Paris", first, http=httpx.Client(transport=httpx.MockTransport(handler)))
    w = store.doc("weather")
    days = [(today + timedelta(days=k)).isoformat() for k in range(1, FORECAST_DAYS + 1)]
    assert list(w["forecast"]) == days  # tomorrow first, seven days, never today nor the ninth
    assert w["forecast"][days[0]] == [2.0, 8.0, 5.0]
    assert w["forecast_made"] == today.isoformat()
    # a forecast is never a measure: no day after today in the temperatures, the wind or the rain
    assert max(w["outdoor"]) == today.isoformat() and max(w["wind"]) == today.isoformat()
    # no call more: the forecast rides on the one that fills the last days
    assert len(seen) == 1 and seen[0]["forecast_days"] == str(1 + FORECAST_DAYS)


def test_the_forecast_of_the_night_before_is_replaced_or_dropped(tmp_path):
    from collector.weather import open_meteo

    today, handler = _forecast_handler(3)
    store = Store(tmp_path, "pw")
    store.set_top("weather", "forecast", {"2020-01-01": [0.0, 1.0, 0.5]})
    store.set_top("weather", "forecast_made", "2019-12-31")
    first = (today - timedelta(days=1)).isoformat()
    open_meteo(store, 48.85, 2.35, "Europe/Paris", first, http=httpx.Client(transport=httpx.MockTransport(handler)))
    assert len(store.doc("weather")["forecast"]) == 3 and "2020-01-01" not in store.doc("weather")["forecast"]
    # nothing announced: the old forecast goes, rather than pass for the days to come
    _, none = _forecast_handler(0)
    open_meteo(store, 48.85, 2.35, "Europe/Paris", first, http=httpx.Client(transport=httpx.MockTransport(none)))
    assert "forecast" not in store.doc("weather") and "forecast_made" not in store.doc("weather")


def test_the_forecast_comes_with_the_wind_when_the_station_gives_the_temperatures(tmp_path):
    from collector.weather import open_meteo_wind

    today, handler = _forecast_handler(7)
    store = Store(tmp_path, "pw")
    store.set_top("weather", "source", "netatmo")
    first = (today - timedelta(days=1)).isoformat()
    http = httpx.Client(transport=httpx.MockTransport(handler))
    open_meteo_wind(store, 48.85, 2.35, "Europe/Paris", first, http=http)
    w = store.doc("weather")
    assert len(w["forecast"]) == 7 and min(w["forecast"]) == (today + timedelta(days=1)).isoformat()
    assert "outdoor" not in w and w["source"] == "netatmo"


# ---------------------------------------------------------------- #280 incident log
def test_incidents_hours_cut_off_and_failed_sources(tmp_path):
    from collector.devices import note_failures, observe_offline

    store = Store(tmp_path, "pw")
    t = datetime(2026, 11, 3, 14, 20, tzinfo=ZoneInfo("Europe/Paris")).timestamp()
    assert not observe_offline(store, t, [True, False], "Europe/Paris")  # one radiator only: not a cut
    assert not observe_offline(store, t, [], "Europe/Paris")
    assert observe_offline(store, t, [True, True], "Europe/Paris")
    assert observe_offline(store, t + 600, [True, True], "Europe/Paris")  # same hour, kept once
    assert store.doc("devices")["gateway"]["offline"] == ["2026-11-03T14"]
    state = {"linky": {"error": "2026-11-03T03:10:00+00:00"}, "intuis": {"ok": "2026-11-03T03:10:00+00:00"}}
    state["netatmo"] = {"error": "2026-10-01T03:10:00+00:00"}  # an old failure is not tonight's
    assert note_failures(store, state, "2026-11-03T03:10:00+00:00", "Europe/Paris") == ["linky"]
    assert store.doc("devices")["failures"] == {"2026-11-03": ["linky"]}


def test_snapshots_with_every_radiator_out_of_reach_mark_the_hour(tmp_path):
    from collector.roomstate import merge_snapshots

    store = Store(tmp_path, "pw")
    z = ZoneInfo("Europe/Paris")
    t0 = int(datetime(2026, 11, 3, 9, 5, tzinfo=z).timestamp())
    snaps = [
        {"t": t0, "rooms": {}, "modules": {"a": {"reachable": False}, "b": {"reachable": False}}},
        {"t": t0 + 3600, "rooms": {}, "modules": {"a": {"reachable": True}, "b": {"reachable": False}}},
    ]
    merge_snapshots(store, snaps, "Europe/Paris", {}, today="2026-11-05")
    assert store.doc("devices")["gateway"]["offline"] == ["2026-11-03T09"]


def test_noise_threshold_is_the_same_in_the_collector_and_the_app():
    """#220: the app writes « au-dessus de N dB » with the threshold the collection counted with."""
    import re
    from pathlib import Path

    from collector.station import NOISY_ABOVE

    src = (Path(__file__).resolve().parents[1] / "web" / "src" / "pressure.ts").read_text(encoding="utf-8")
    assert int(re.search(r"export const NOISY_DB = (\d+);", src).group(1)) == NOISY_ABOVE


# ---------------------------------------------------------------- #452 daily radiation
def test_open_meteo_collects_the_radiation_and_fetches_it_back_once(tmp_path):
    """#452: the global radiation of each day (MJ/m²) comes with the wind; a home whose wind is
    already complete still fetches the radiation of its past days, once."""
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo

    from collector.weather import open_meteo

    asked = []
    today = datetime.now(ZoneInfo("Europe/Paris")).date()  # the day open_meteo itself reads
    days = [(today - timedelta(days=i)).isoformat() for i in range(3, 0, -1)]

    def handler(request: httpx.Request) -> httpx.Response:
        asked.append((request.url.path, request.url.params["daily"], request.url.params.get("start_date")))
        daily = {
            "time": days,
            "temperature_2m_min": [1.0] * 3,
            "temperature_2m_max": [7.0] * 3,
            "temperature_2m_mean": [4.0] * 3,
            "wind_speed_10m_mean": [10.0] * 3,
            "precipitation_sum": [0.0] * 3,
            "shortwave_radiation_sum": [2.34, None, 11.0],
        }
        return httpx.Response(200, json={"daily": daily})

    store = Store(tmp_path, "pw")
    first = (today - timedelta(days=15)).isoformat()
    for i in range(16):  # wind and temperatures already there: before #452, no archive was asked
        d = (today - timedelta(days=15 - i)).isoformat()
        store.put("weather", "outdoor", d, None, [1.0, 7.0, 4.0])
        store.put("weather", "wind", d, None, [10.0, None])
    http = httpx.Client(transport=httpx.MockTransport(handler))
    open_meteo(store, 48.85, 2.35, "Europe/Paris", first, http=http)
    assert all("shortwave_radiation_sum" in a[1] for a in asked)
    assert any(a[0].endswith("/archive") and a[2] == first for a in asked)
    assert store.doc("weather")["sun"] == {days[0]: 2.3, days[2]: 11.0}  # a day without value is not kept


def test_a_water_heater_room_is_named_water_heater_in_ai_texts(tmp_path):
    """A water heater placed in a room named after its place (« Garage ») is restored as « Chauffe-eau »
    in the AI texts, never as a heated room; a room already named after the water heater keeps its name."""
    from collector.insights import alias_names, restore_names

    store = Store(tmp_path, "pw")
    store.save(
        {"id": "home-xyz", "name": "Villa Rose"},
        [
            {"id": "id-salon", "name": "Salon", "category": HEATING},
            {"id": "id-garage", "name": "Garage", "category": WATER_HEATER},
            {"id": "id-ballon", "name": "Ballon d'eau chaude", "category": WATER_HEATER},
        ],
    )
    names = alias_names(store)
    assert names == {"Pièce A": "Salon", "Pièce B": "Chauffe-eau", "Pièce C": "Ballon d'eau chaude"}
    assert restore_names("Pièce B : 90 kWh.", names) == "Chauffe-eau : 90 kWh."
