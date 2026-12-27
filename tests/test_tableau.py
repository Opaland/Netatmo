"""#1054: the electrical panel entered in ⚙ Mon logement (secret ELECTRIC_PANEL_JSON) is copied into
the encrypted meta, its shape checked, never printed; a room cut there raises no nightly alert."""

import json
from pathlib import Path

import pytest
import yaml

from collector import __main__ as cli
from collector.panel import MAX_BYTES, PanelError, cut_rooms, cut_stops, parse_panel

ROOT = Path(__file__).resolve().parents[1]
CASES = json.loads((ROOT / "web/src/__fixtures__/panel-cut.json").read_text(encoding="utf-8"))


def panel(*breakers):
    return {"boards": [{"name": "Nom-Secret-77", "rows": [{"rcd": "AC", "breakers": list(breakers)}]}]}


@pytest.fixture
def env(monkeypatch):
    monkeypatch.delenv("ELECTRIC_PANEL_JSON", raising=False)
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    return monkeypatch


@pytest.mark.parametrize("case", CASES["cases"], ids=lambda c: c["name"])
def test_the_cut_rooms_are_the_apps(case):
    assert cut_rooms(panel(*case["breakers"]), CASES["rooms"]) == set(case["cut"])


def test_no_panel_no_room_cut():
    assert cut_rooms(None, CASES["rooms"]) == set()
    assert cut_stops(None, CASES["rooms"]) == []


def test_a_panel_written_by_hand_never_breaks_the_rule():
    broken = {"boards": [None, {"rows": "x"}, {"rows": [None, {"breakers": [None, {"use": [], "room": {}}]}]}]}
    assert cut_rooms(broken, CASES["rooms"]) == set()


def test_a_valid_panel_is_copied_as_it_is(env, capsys):
    p = panel({"use": "radiateur", "room": "r-bureau", "off": True})
    env.setenv("ELECTRIC_PANEL_JSON", json.dumps({**p, "autre": "Nom-Secret-77"}))
    assert cli.electric_panel(None) == p
    assert capsys.readouterr().out == ""


def test_unset_is_not_recorded(env):
    assert cli.electric_panel(panel()) is None


@pytest.mark.parametrize(
    "raw",
    [
        '{"boards": "Nom-Secret-77"',
        '["Nom-Secret-77"]',
        '{"boards": []}',
        json.dumps({"boards": [{"name": "Nom-Secret-77" * 5000}]}),
    ],
)
def test_an_invalid_panel_keeps_the_previous_one_and_never_quotes_it(env, capsys, raw):
    env.setenv("ELECTRIC_PANEL_JSON", raw)
    assert cli.electric_panel(panel()) == panel()
    out = capsys.readouterr().out
    assert "ELECTRIC_PANEL_JSON ignoré" in out and "le tableau précédent est conservé" in out
    assert "Nom-Secret" not in out


def test_the_size_is_bounded():
    with pytest.raises(PanelError):
        parse_panel(json.dumps({"boards": [{"name": "é" * MAX_BYTES}]}))


def test_a_cut_room_raises_no_silent_alert():
    from collector.devices import silent_rooms

    class Archive:
        def daily(self):
            return {"r-salon": {"2026-03-10": 1.0}, "r-bureau": {"2026-03-01": 1.0}}

    rooms = CASES["rooms"]
    assert silent_rooms(Archive(), rooms)  # the witness: the bureau is silent
    p = panel({"use": "radiateur", "room": "r-bureau", "off": True})
    assert silent_rooms(Archive(), rooms, stopped=cut_stops(p, rooms)) == []


def test_the_nightly_alerts_receive_the_panel():
    """Both alert steps of the collection are given the cut rooms, not only the declared stops."""
    src = (ROOT / "collector" / "__main__.py").read_text(encoding="utf-8")
    assert src.count("stopped=_alert_stops(store, ") == 2


def test_the_collection_reads_the_panel_from_a_secret():
    steps = yaml.safe_load((ROOT / ".github" / "workflows" / "collect.yml").read_text())["jobs"]["collect"]["steps"]
    collect = next(s for s in steps if s.get("name") == "Collecte")["env"]
    assert collect["ELECTRIC_PANEL_JSON"] == "${{ secrets.ELECTRIC_PANEL_JSON }}"
    for wf in (ROOT / ".github" / "workflows").glob("*.yml"):
        assert "vars.ELECTRIC_PANEL_JSON" not in wf.read_text(), wf.name


def test_the_alert_stops_hold_the_declared_and_the_cut_rooms(env):
    env.delenv("STOPPED_ROOMS_JSON_VARIABLE", raising=False)
    env.setenv("STOPPED_ROOMS_JSON", json.dumps([{"room": "r-salon", "from": "2026-01-01", "reason": "poele"}]))
    env.setenv("ELECTRIC_PANEL_JSON", json.dumps(panel({"use": "radiateur", "room": "r-bureau", "off": True})))

    class Archive:
        meta: dict = {}

    assert [s["room"] for s in cli._alert_stops(Archive(), CASES["rooms"])] == ["r-salon", "r-bureau"]
