"""#720: the unusual day explained in two or three sentences by Claude, through the harness.

On a fictitious home whose living room has one day far above its signature: the facts the code
computes (gap, degree days, rooms, windows and boost with the bedrooms merged, plugs, Linky), no real
name in them, no request an ordinary day nor an absence day, one text per day, the monthly cap
MAX_DAY_NOTES, the refusal, and the nightly step. No network: the fake client of the harness.
"""

from __future__ import annotations

import json
import os
from datetime import UTC, date, datetime, timedelta

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import __main__ as main
from collector import claude, daynote
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import nightly
from collector.model import HEATING, WATER_HEATER
from collector.reglages import Sources
from collector.review import latest_periods
from collector.storage import Store

DAY = "2025-12-05"  # a Friday, t = 6 °C, the living room 9 kWh above its line
ORDINARY = "2025-12-04"
FIRST = date(2025, 11, 1)
N_DAYS = 40
NAMES = ("Villa Rose", "Salon", "Chambre de Léa", "Chambre 2", "Lave-linge de Léa", "home-4242", "r-salon")
KEY = "sk-ant-FICTIVE-KEY-4242"


@pytest.fixture(autouse=True)
def meter(monkeypatch):
    monkeypatch.delenv(daynote.ENV_MAX, raising=False)
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def t_of(i: int) -> float:
    return 2 + i % 10


def home(tmp_path, away: bool = False) -> Store:
    """40 days of heating exactly on their line (kWh = a - b·t), but the living room +9 kWh on DAY;
    the Linky at 30 kWh a day (45 on DAY), a plug at 1 kWh (3.5 on DAY), window and boost hours on DAY."""
    store = Store(tmp_path, "pw")
    for i in range(N_DAYS):
        d = (FIRST + timedelta(days=i)).isoformat()
        t = t_of(i)
        store.put("weather", "outdoor", d, None, [t - 3, t + 3, t])
        store.merge("r-salon", d, (20 - t + (9 if d == DAY else 0)) * 1000)
        store.merge("r-ch1", d, (10 - t / 2) * 1000)
        store.merge("r-ch2", d, (8 - t / 2) * 1000)
        store.put("linky", "daily", d, None, 45000 if d == DAY else 30000)
        store.put("shelly", "daily", "p1", d, 3500 if d == DAY else 1000)
    store.put("shelly", "plugs", "p1", None, {"name": "Lave-linge de Léa"})
    store.put("shelly", "until", "p1", None, "2025-12-11")
    absent = {"away": 8} if away else {}
    cells = {
        "r-salon": {"open_window_h": 0, "boost_h": 3.0, "mode_h": absent},
        "r-ch1": {"open_window_h": 2.5, "boost_h": 0, "mode_h": absent},
        "r-ch2": {"open_window_h": 1.0, "boost_h": 0.5, "mode_h": absent},
    }
    for rid, cell in cells.items():
        store.put("roomstate", "rooms", rid, DAY, cell)
    rooms = [
        {"id": "r-salon", "name": "Salon", "category": HEATING},
        {"id": "r-ch1", "name": "Chambre de Léa", "category": HEATING},
        {"id": "r-ch2", "name": "Chambre 2", "category": HEATING},
        {"id": "r-ce", "name": "Chauffe-eau", "category": WATER_HEATER},
    ]
    store.save({"id": "home-4242", "name": "Villa Rose"}, rooms, {"has_shelly": True})
    return store


def text_of(facts: dict) -> str:
    """An answer made of numbers of the facts only."""
    heat, room = facts["chauffage"], facts["pieces_les_plus_ecartees"][0]
    return (
        f"Le chauffage a pris {heat['kwh']} kWh pour {heat['attendu_kwh']} attendus. "
        f"{room['piece']} en a pris {room['ecart_kwh']} de plus, peut-être un boost."
    )


# ------------------------------------------------------------------ the facts the code computes
def test_the_times_the_usual_gap_are_not_said_against_a_bounded_expected(tmp_path, monkeypatch):
    """#865: 0.3 kWh for -3.1 expected is unusual (z = 2.07) but shown « 0 attendu, +0,3 »: any ratio
    would contradict one of the two."""
    store = home(tmp_path)
    monkeypatch.setattr(
        daynote.unusual, "unusual_day", lambda *_: {"day": DAY, "kwh": 0.3, "expected": -3.1, "z": 2.07}
    )
    heat = daynote.day_facts(store, DAY)["chauffage"]
    assert heat["ecart_kwh"] == 0.3 and "ecart_en_fois_l_ecart_habituel" not in heat


def test_the_facts_of_an_unusual_day(tmp_path):
    facts = daynote.day_facts(home(tmp_path), DAY)
    assert facts is not None
    assert facts["jour"] == "vendredi 5 décembre 2025"
    heat = facts["chauffage"]
    assert heat["kwh"] == 35.0  # t = 6 °C: the living room 14 + 9, the bedrooms 7 and 5
    assert heat["sens"] == "au-dessus de l'attendu" and 8 < heat["ecart_kwh"] < 9.5
    assert heat["attendu_kwh"] == pytest.approx(heat["kwh"] - heat["ecart_kwh"], abs=0.11)
    assert heat["ecart_en_fois_l_ecart_habituel"] > 2
    # t = 6: 18 - 6 = 12 DJU; the 7 days before have t = 9, 10, 11, 2, 3, 4, 5, so 82 / 7 DJU
    assert facts["meteo"] == {
        "temperature_moyenne": 6.0,
        "temperature_min": 3.0,
        "temperature_max": 9.0,
        "degres_jours": 12.0,
        "degres_jours_moyenne_7_jours_precedents": 11.7,
    }
    # the living room alone is far from its habit; the bedrooms on their line are not named
    (room,) = facts["pieces_les_plus_ecartees"]
    assert room["piece"] == "Pièce A" and 8 < room["ecart_kwh"] < 9.5 and room["kwh"] == 23.0
    # the bedrooms merged into one line (S-13.5), the most hours first
    assert facts["fenetres_et_boost"] == [
        {"piece": "Chambres (regroupées)", "fenetre_ouverte_h": 3.5, "boost_h": 0.5},
        {"piece": "Pièce A", "fenetre_ouverte_h": 0.0, "boost_h": 3.0},
    ]
    assert "absence_logement_h" not in facts
    assert facts["prises"] == [
        {"appareil": "prise 1", "kwh": 3.5, "mediane_jours_precedents_kwh": 1.0, "jours_precedents_mesures": 28}
    ]
    assert facts["compteur_linky"] == {
        "kwh": 45.0,
        "mediane_jours_precedents_kwh": 30.0,
        "jours_precedents_mesures": 28,
    }


def test_the_gap_is_said_against_the_bounded_expected(tmp_path, monkeypatch):
    """#782 (L1): a fit that expects less than nothing on a mild day: « 4 kWh pour 0 attendu, +4 »,
    never « +5,5 » (the gap against the raw −1.5)."""
    store = home(tmp_path)
    monkeypatch.setattr(daynote.unusual, "unusual_day", lambda _s, _d: {"kwh": 4.0, "expected": -1.5, "z": 3.2})
    heat = daynote.day_facts(store, DAY)["chauffage"]
    assert heat["attendu_kwh"] == 0.0
    assert heat["ecart_kwh"] == 4.0
    assert heat["sens"] == "au-dessus de l'attendu"


def test_a_local_max_day_notes_does_not_reach_the_tests(monkeypatch):
    """#782: the shared fixture (tests/conftest.py `_fresh_ia_budget`) removes MAX_DAY_NOTES too, so a
    value left in the shell cannot change the cap the tests of #720 see."""
    from conftest import drop_ia_env

    monkeypatch.setenv(daynote.ENV_MAX, "0")
    drop_ia_env(monkeypatch)
    assert daynote.ENV_MAX not in os.environ
    assert daynote.max_day_notes() == daynote.MAX_DAY_NOTES


def test_no_real_name_nor_id_in_the_facts(tmp_path):
    sent = json.dumps(daynote.day_facts(home(tmp_path), DAY), ensure_ascii=False)
    for real in NAMES:
        assert real not in sent


def test_a_radiator_stopped_on_purpose_is_said(tmp_path):
    store = home(tmp_path)
    store.meta["stopped_rooms"] = [{"room": "r-salon", "from": "2025-12-01", "reason": "poele", "label": "x"}]
    (room,) = daynote.day_facts(store, DAY)["pieces_les_plus_ecartees"]
    assert room["radiateur_arrete_volontairement"] is True
    store.meta["stopped_rooms"][0]["from"] = "2025-12-06"  # stopped after the day: not said
    (room,) = daynote.day_facts(store, DAY)["pieces_les_plus_ecartees"]
    assert "radiateur_arrete_volontairement" not in room


# ------------------------------------------------------------------ when Claude is asked, and when not
def test_an_ordinary_day_makes_no_request(tmp_path):
    store, client = home(tmp_path), FauxClaude()
    assert daynote.day_facts(store, ORDINARY) is None
    assert not daynote.generate(store, ORDINARY, client)
    assert client.created == [] and not store.doc("daynotes")


def test_an_absence_day_makes_no_request(tmp_path):
    store, client = home(tmp_path, away=True), FauxClaude()
    assert not daynote.generate(store, DAY, client)
    assert client.created == []


def test_the_day_is_explained_once_with_the_real_names_put_back(tmp_path):
    store = home(tmp_path)
    facts = daynote.day_facts(store, DAY)
    client = FauxClaude([reponse(text_of(facts), input_tokens=800, output_tokens=60)])
    assert daynote.generate(store, DAY, client)
    (kw,) = client.created
    assert kw["system"] == daynote.SYSTEM and kw["max_tokens"] == daynote.DAY_NOTE.max_tokens
    sent = json.dumps(kw["messages"], ensure_ascii=False)
    assert "Pièce A" in sent and not any(real in sent for real in NAMES)
    note = store.doc("daynotes")["entries"][DAY]
    assert note["markdown"].startswith("Le chauffage a pris 35.0 kWh") and "Salon en a pris" in note["markdown"]
    assert note["verified"] is True and note["facts"] == facts and note["day"] == DAY
    assert note["pseudonyms"]["Pièce A"] == "Salon" and note["usage"]["output_tokens"] == 60
    assert daynote.meta_flag(store) == {"has_day_notes": True}
    # the next night, the same day: nothing asked again
    assert not daynote.generate(store, DAY, client)
    assert len(client.created) == 1


def test_an_invented_number_is_kept_unverified(tmp_path):
    store = home(tmp_path)
    client = FauxClaude([reponse("Le chauffage a pris 123 kWh.")])
    assert daynote.generate(store, DAY, client)
    assert len(client.created) == 2  # one rewrite asked, as the analysis
    assert store.doc("daynotes")["entries"][DAY]["verified"] is False


def test_a_refusal_stores_nothing(tmp_path):
    store = home(tmp_path)
    assert not daynote.generate(store, DAY, FauxClaude([refus()]))
    assert not store.doc("daynotes") and daynote.meta_flag(store) == {}


def test_the_monthly_cap(tmp_path, monkeypatch):
    store = home(tmp_path)
    for d in ("2025-12-01", "2025-12-02", "2025-11-30"):
        store.put("daynotes", "entries", d, None, {"markdown": "…"})
    client = FauxClaude([reponse(text_of(daynote.day_facts(store, DAY)))])
    monkeypatch.setenv(daynote.ENV_MAX, "2")  # two already this month: no request
    assert not daynote.generate(store, DAY, client)
    monkeypatch.setenv(daynote.ENV_MAX, "0")  # 0 stops them
    assert not daynote.generate(store, DAY, client)
    assert client.created == []
    monkeypatch.setenv(daynote.ENV_MAX, "3")  # November's does not count
    assert daynote.generate(store, DAY, client)
    assert sorted(store.doc("daynotes")["entries"]) == ["2025-11-30", "2025-12-01", "2025-12-02", DAY]  # kept
    monkeypatch.setenv(daynote.ENV_MAX, "huit")  # unreadable: the default
    assert daynote.max_day_notes() == daynote.MAX_DAY_NOTES == 8


# ------------------------------------------------------------------ the night
def test_the_night_explains_the_day_before(tmp_path):
    store = home(tmp_path)
    store.replace("insights", {"period": "2025-11"})  # the analysis of the month is already written
    store.replace("electromenager", {"period": "2025-11"})  # #721: and the appliances commented
    store.replace("questions-ia", {"period": "2025-11"})  # #727: and the questions answered
    client = FauxClaude([reponse(text_of(daynote.day_facts(store, DAY)))])
    assert nightly(store, client, today=date(2025, 12, 6), day=DAY) == "clé valide, jour inhabituel expliqué"
    assert len(client.created) == 1 and client.retrieved == []
    # an ordinary day before: no request, the free check of the key only
    other = FauxClaude()
    assert nightly(store, other, today=date(2025, 12, 5), day=ORDINARY) == "clé valide"
    assert other.created == [] and other.retrieved == [claude.MODEL]


def test_the_collection_step_says_it_without_a_value(tmp_path):
    store = home(tmp_path)
    store.replace("insights", {"period": "2025-11"})
    store.replace("electromenager", {"period": "2025-11"})
    for _fn, key in latest_periods(datetime.now(UTC).date()):  # #722: the reviews due today, written
        store.put("bilan", "entries", key, None, {"period": key, "markdown": "Écrit."})
    sources = Sources(None)
    client = FauxClaude([reponse(text_of(daynote.day_facts(store, DAY)))])
    row = main._ia(store, KEY, sources, client=client, day=DAY)
    assert row == "| IA | clé valide, jour inhabituel expliqué |"
    assert "Salon" not in row and "kWh" not in row
