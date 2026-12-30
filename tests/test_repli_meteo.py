"""#1068: the Open-Meteo fallback is only announced, and reported "ok", when it really runs.

No network: the station and Open-Meteo are fakes.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import httpx
import pytest

from collector import __main__ as cli
from collector import station, weather
from collector.reglages import Sources
from collector.storage import Store

SETTINGS = SimpleNamespace(netatmo_client_id="c", netatmo_client_secret="s", netatmo_refresh_token="t")
HOME = SimpleNamespace(latitude=48.0, longitude=2.0, timezone="Europe/Paris")


class _Store:
    def __init__(self, source: str | None) -> None:
        self.weather = {"source": source} if source else {}

    def first_day(self) -> str:
        return "2026-01-01"

    def doc(self, name: str) -> dict:
        return self.weather


@pytest.mark.parametrize("source, falls_back", [("netatmo", False), ("open-meteo", True), (None, True)])
def test_le_repli_n_est_dit_que_s_il_a_lieu(monkeypatch, capsys, source, falls_back):
    def refused(*_args, **_kwargs):
        raise station.StationError("jeton refusé")

    calls = []
    monkeypatch.setattr(station, "Station", refused)
    monkeypatch.setattr(weather, "open_meteo", lambda *a, **k: calls.append(a) or 0)
    sources = Sources(None)
    cli._weather(SETTINGS, _Store(source), HOME, sources)
    out = capsys.readouterr()
    said = out.out + out.err
    assert ("— repli sur Open-Meteo" in said) is falls_back
    assert ("pas de repli" in said) is not falls_back
    assert ("ok" in sources.state.get("open-meteo", {})) is falls_back
    assert bool(calls) is falls_back
    assert "error" in sources.state["netatmo"]


# ---------------------------------------------------------------- outdoor module out of reach
TODAY = datetime.now(ZoneInfo("Europe/Paris")).date()


def _day(ago: int) -> str:
    return (TODAY - timedelta(days=ago)).isoformat()


def _open_meteo(asked: list):
    """Open-Meteo double: the archive gives every day of its span, the forecast the last ten."""

    def handler(request: httpx.Request) -> httpx.Response:
        q = request.url.params
        asked.append((request.url.host, q["daily"]))
        start = date.fromisoformat(q["start_date"]) if "start_date" in q else TODAY - timedelta(days=10)
        days = [(start + timedelta(days=k)).isoformat() for k in range((TODAY - start).days + 1)]
        daily = {"time": days, "wind_speed_10m_mean": [9.0] * len(days), "shortwave_radiation_sum": [5.0] * len(days)}
        if "temperature" in q["daily"]:
            daily |= {f"temperature_2m_{k}": [v] * len(days) for k, v in (("min", 1.0), ("max", 7.0), ("mean", 4.0))}
        return httpx.Response(200, json={"daily": daily})

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_les_jours_du_module_exterieur_muet_viennent_d_open_meteo(tmp_path):
    store = Store(tmp_path, "pw")
    store.set_top("weather", "source", "netatmo")
    for ago in (40, 39, 20, 5):
        store.put("weather", "outdoor", _day(ago), None, [10.0, 20.0, 15.0])
    asked: list = []
    weather.open_meteo_wind(store, 48.0, 2.0, "Europe/Paris", _day(60), http=_open_meteo(asked))
    doc = store.doc("weather")
    assert doc["source"] == "netatmo"
    assert set(doc["outdoor"]) == {_day(k) for k in range(1, 41)}  # not before the station, nor today
    assert all(doc["outdoor"][_day(k)] == [10.0, 20.0, 15.0] for k in (40, 39, 20, 5))
    assert doc["outdoor"][_day(30)] == doc["outdoor"][_day(2)] == [1.0, 7.0, 4.0]
    assert set(doc["outdoor_filled"]) == {_day(k) for k in range(1, 41)} - {_day(k) for k in (40, 39, 20, 5)}
    # filled once: the next night does not ask the archive again
    asked.clear()
    weather.open_meteo_wind(store, 48.0, 2.0, "Europe/Paris", _day(60), http=_open_meteo(asked))
    assert [host for host, _ in asked] == ["api.open-meteo.com"]


def test_la_station_reprend_la_place_d_un_jour_comble(tmp_path):
    store = Store(tmp_path, "pw")
    for ago in (3, 2):
        store.put("weather", "outdoor", _day(ago), None, [1.0, 7.0, 4.0])
    store.set_top("weather", "outdoor_filled", [_day(3), _day(2)])
    weather.put_station_outdoor(store, _day(3), [10.0, 20.0, 15.0])
    assert store.doc("weather")["outdoor"][_day(3)] == [10.0, 20.0, 15.0]
    assert store.doc("weather")["outdoor_filled"] == [_day(2)]
