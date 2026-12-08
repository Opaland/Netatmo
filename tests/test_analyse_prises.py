"""#717: the smart plugs (Shelly, Meross) in the facts of the monthly analysis (collector/insights.py).

Per plug under its pseudonym (« prise 1 »…): the kWh of the month and of the same month a year ago,
the days measured (a day absent is not 0 Wh, D105–D109) and, with the Linky, the share of the plugs in
the home's total, computed by the code. The request goes through the harness (#728) with the fake
client: no network. Names and values are fictitious.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest
from claude_factice import FauxClaude, reponse

from collector import claude
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import compute_facts, generate, plug_series
from collector.model import HEATING
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/plug-series.json").read_text(encoding="utf-8"))
OCT = [f"2026-10-{d:02d}" for d in range(1, 32)]


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def home(tmp_path, *, shelly=True, meross=True, linky=True) -> Store:
    """October 2026 (and October 2025) of a made-up home:
    - Shelly p0 « Frigo fictif »: 1 kWh every day of October 2026, 0,8 kWh every day of October 2025;
      three of its October days marked estimated (and one of September);
    - Shelly p1 « Tableau fictif », a clamp meter, and its channel p1c0: left out (role unknown here);
    - Meross m0 « Lave-linge fictif »: 2 kWh on 20 days of October 2026 only (offline the other 11);
    - Linky: 10 kWh every day of October 2026.
    """
    store = Store(tmp_path, "pw")
    for d in OCT:
        store.merge("100", d, 5000.0)
    if shelly:
        store.put("shelly", "plugs", "p0", None, {"name": "Frigo fictif", "usable": True})
        store.put("shelly", "plugs", "p1", None, {"name": "Tableau fictif", "channels": 1})
        store.put("shelly", "plugs", "p1c0", None, {"name": "Tableau fictif · canal 1", "parent": "p1"})
        for d in OCT:
            store.put("shelly", "daily", "p0", d, 1000.0)
            store.put("shelly", "daily", "p0", "2025" + d[4:], 800.0)
            store.put("shelly", "daily", "p1c0", d, 7000.0)
        for d in OCT[:3] + ["2026-09-15"]:  # the day of September is not October's
            store.put("shelly", "estimated", "p0", d, 1)
    if meross:
        store.put("meross", "plugs", "m0", None, {"name": "Lave-linge fictif"})
        for d in OCT[:20]:
            store.put("meross", "daily", "m0", d, 2000.0)
    if linky:
        for d in OCT:
            store.put("linky", "daily", d, None, 10000.0)
    extra = {"has_shelly": shelly, "has_meross": meross, "has_linky": linky}
    store.save(
        {"id": "home-fictif", "name": "Maison fictive"}, [{"id": "100", "name": "Salon", "category": HEATING}], extra
    )
    return store


def test_the_plugs_enter_the_facts_per_pseudonym(tmp_path):
    facts = compute_facts(home(tmp_path), "2026-10")
    assert facts["prises"] == {
        "jours_du_mois": 31,
        "total_kwh_mesures": 71.0,  # 31 + 40: the measured days only, nothing extrapolated
        "prises": [
            {
                "appareil": "prise 1",
                "jours_mesures": 31,
                "kwh": 31.0,
                "jours_estimes": 3,
                "kwh_annee_precedente": 24.8,
                "jours_mesures_annee_precedente": 31,
            },
            {"appareil": "prise 2", "jours_mesures": 20, "kwh": 40.0},  # no October 2025: nothing said
        ],
        # Each plug against the Linky of its own days: 1/10 + 2/10 = 30 %, not (31 + 40) / 310 = 23 %
        "part_des_prises_dans_le_logement_pct": 30,
    }


def test_a_missing_day_is_not_zero(tmp_path):
    """The Meross plug offline 11 days: 20 days measured, its share over those 20 days only."""
    store = home(tmp_path, shelly=False)
    plugs = compute_facts(store, "2026-10")["prises"]
    assert plugs["prises"] == [{"appareil": "prise 1", "jours_mesures": 20, "kwh": 40.0}]
    assert plugs["part_des_prises_dans_le_logement_pct"] == 20  # 40 / 200, not 40 / 310 (13 %)


def test_without_linky_no_share_and_without_plugs_nothing(tmp_path):
    facts = compute_facts(home(tmp_path / "a", linky=False), "2026-10")
    assert "part_des_prises_dans_le_logement_pct" not in facts["prises"]
    assert facts["prises"]["total_kwh_mesures"] == 71.0
    assert "prises" not in compute_facts(home(tmp_path / "b", shelly=False, meross=False), "2026-10")


def test_a_document_is_read_when_it_has_days_not_when_the_meta_announces_it(tmp_path):
    """#821: the meta of the previous night does not announce the plugs whose first days came tonight
    (the collection saves `has_meross` after the AI step); they are read all the same. A document
    without days is not read, whatever the meta says (`plugs_measured`, the rule of the flag)."""
    store = home(tmp_path)
    store.save(store.meta["home"], store.meta["rooms"], {"has_shelly": True, "has_linky": True})
    assert [p["appareil"] for p in compute_facts(store, "2026-10")["prises"]["prises"]] == ["prise 1", "prise 2"]
    store.doc("meross")["daily"] = {}
    store.meta["has_meross"] = True
    assert [(doc, key) for doc, key, _ in plug_series(store)] == [("shelly", "p0")]


def test_same_plugs_as_the_app_minus_the_clamp_channels(tmp_path):
    """web/src/__fixtures__/plug-series.json: `app` is what plugsFrom keeps (web/src/breakdown.test.ts),
    `ia` what the analysis reads; the two differ by the clamp-meter channels only."""
    store = Store(tmp_path, "pw")
    for doc, content in VECTOR["docs"].items():
        store.replace(doc, content)
    store.save({}, [], {"has_shelly": True, "has_meross": True})
    keys = [key for _doc, key, _p in plug_series(store)]
    assert keys == VECTOR["ia"]
    channels = {k for k, p in VECTOR["docs"]["shelly"]["plugs"].items() if p.get("parent")}
    assert set(VECTOR["ia"]) == set(VECTOR["app"]) - channels
    assert ("shelly", "m0") in [(d, k) for d, k, _ in plug_series(store)]  # a key in both: Shelly's


def test_the_names_stay_home_and_come_back_in_the_text(tmp_path):
    """Through the harness: the facts carry « prise 1 », never the name; the stored text has the name."""
    store = home(tmp_path)
    client = FauxClaude([reponse("### Bilan\nLa prise 2 a tourné 20 jours sur 31 ; prise 1 : 31 kWh.")])
    assert generate(store, today=date(2026, 11, 9), client=client)
    sent = client.created[0]["messages"][0]["content"]
    assert '"appareil": "prise 1"' in sent and '"appareil": "prise 2"' in sent
    for real in ("Frigo fictif", "Lave-linge fictif", "Tableau fictif"):
        assert real not in sent
    doc = store.doc("insights")
    assert doc["verified"] is True
    assert "La Lave-linge fictif a tourné 20 jours sur 31 ; Frigo fictif : 31 kWh." in doc["markdown"]
    assert doc["pseudonyms"]["prise 1"] == "Frigo fictif" and doc["pseudonyms"]["prise 2"] == "Lave-linge fictif"


def test_a_plug_named_like_its_pseudonym_does_not_block_the_analysis(tmp_path):
    """A plug the owner called « prise » is not found in « prise 1 » (harness PSEUDONYM), nor in a key."""
    store = home(tmp_path)
    store.put("meross", "plugs", "m0", None, {"name": "prise"})
    client = FauxClaude([reponse("### Bilan\nprise 1 : 31 kWh.")])
    assert generate(store, today=date(2026, 11, 9), client=client)
    assert len(client.created) == 1


def test_a_shelly_day_not_complete_yet_is_left_out(tmp_path):
    """Shelly `until`: the days from it on are not complete (as the app reads them, plugsFrom)."""
    store = home(tmp_path, meross=False)
    store.put("shelly", "until", "p0", None, "2026-10-31")
    row = compute_facts(store, "2026-10")["prises"]["prises"][0]
    assert (row["jours_mesures"], row["kwh"]) == (30, 30.0)
