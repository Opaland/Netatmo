"""#1068: the Open-Meteo fallback is only announced, and reported "ok", when it really runs.

No network: the station and Open-Meteo are fakes.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from collector import __main__ as cli
from collector import station, weather
from collector.reglages import Sources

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
