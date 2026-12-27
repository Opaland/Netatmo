"""#839: the numbers of the monthly analysis (collector/insights.py) put side by side over the same rooms
and the same days only.

- The year's comparison leaves out the rooms measured on one side only (the review's and the questions'
  rule, `review.not_compared`): a water heater without any reading a year before (A22) counted 0 there.
- The share of the radiators in the Linky divides the radiators of the days the meter was read by the
  meter of those days, never the heating of the whole month by the meter of 21 days.

The request goes through the harness (#728) with the fake client: no network. Names and values are
fictitious.
"""

from __future__ import annotations

import json
import re
from datetime import date
from pathlib import Path

import pytest
from claude_factice import FauxClaude, reponse

from collector import claude
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import SYSTEM, analysis_facts, compute_facts, generate
from collector.model import HEATING, WATER_HEATER
from collector.review import LOST_SHARE, MIN_COMPARED_DAYS, not_compared
from collector.storage import Store

JAN = [f"2024-01-{d:02d}" for d in range(1, 32)]
JAN_BEFORE = [f"2023-01-{d:02d}" for d in range(1, 32)]


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def home(tmp_path, *, water_before=False, linky_days=0, salon_days=31) -> Store:
    """January 2024 against January 2023: « Salon fictif » (Pièce A) 10 kWh a day on both sides (on its
    first `salon_days` days in 2024); « Ballon fictif » (Pièce B), the water heater, 5 kWh a day in
    2024, and a year before only with `water_before`; the Linky 20 kWh a day on `linky_days` days."""
    store = Store(tmp_path, "pw")
    for i, (d, p) in enumerate(zip(JAN, JAN_BEFORE, strict=True)):
        store.merge("100", p, 10000.0)
        if i < salon_days:
            store.merge("100", d, 10000.0)
        store.merge("200", d, 5000.0)
        if water_before:
            store.merge("200", p, 5000.0)
        if i < linky_days:
            store.put("linky", "daily", d, None, 20000.0)
    rooms = [
        {"id": "100", "name": "Salon fictif", "category": HEATING},
        {"id": "200", "name": "Ballon fictif", "category": WATER_HEATER},
    ]
    store.save({"id": "home-fictif", "name": "Villa fictive"}, rooms)
    return store


# ------------------------------------------------------------------ the year's comparison
def test_a_room_measured_on_one_side_is_out_of_the_year_comparison_and_named(tmp_path):
    """The water heater has no reading in January 2023: before #839, 465 kWh against 310 and the water
    heater « +155 kWh ». Now the month keeps every room, the comparison only the Salon, and says why."""
    facts = analysis_facts(home(tmp_path), "2024-01")
    assert facts["total_kwh"] == 465.0 and facts["chauffe_eau_kwh"] == 155.0  # the month: every room
    for key in ("total_kwh_annee_precedente", "chauffe_eau_kwh_annee_precedente", "chauffage_kwh_annee_precedente"):
        assert key not in facts
    cmp = facts["comparaison_annee_precedente"]
    assert cmp == {
        "total_kwh": 310.0,
        "total_kwh_annee_precedente": 310.0,
        "chauffage_kwh": 310.0,
        "chauffage_kwh_annee_precedente": 310.0,
        "pieces_hors_comparaison": ["Pièce B"],
    }
    water = next(p for p in facts["pieces"] if p["piece"] == "Pièce B")
    assert water == {"piece": "Pièce B", "usage": "chauffe-eau", "kwh": 155.0}  # no year before, no evolution


def test_the_first_year_of_data_names_no_room_and_sends_no_zero(tmp_path):
    """Nothing in January 2023: no « 0 kWh » a year before, no room said « not measured enough »."""
    store = home(tmp_path)
    store.doc("2023")["daily"].clear()
    facts = analysis_facts(store, "2024-01")
    assert not [k for k in facts if k.endswith("kwh_annee_precedente") or k.endswith("eur_annee_precedente")]
    assert not [p for p in facts["pieces"] if "kwh_annee_precedente" in p or "evolution_kwh" in p]
    assert "comparaison_annee_precedente" not in facts


def test_rooms_measured_on_both_sides_keep_the_facts_as_before(tmp_path):
    store = home(tmp_path, water_before=True)
    facts = analysis_facts(store, "2024-01")
    assert facts == compute_facts(store, "2024-01") and "comparaison_annee_precedente" not in facts
    assert facts["total_kwh_annee_precedente"] == 465.0


def test_the_analysis_sends_the_comparison_and_its_rule(tmp_path):
    """What the model reads: the comparison block and the rule of the system prompt that tells it not to
    compare the rooms named there (the review's wording)."""
    client = FauxClaude([reponse("### Bilan\n310 kWh contre 310 kWh.")])
    assert generate(home(tmp_path), today=date(2024, 2, 10), force=True, client=client)
    (kw,) = client.created
    sent = json.loads(kw["messages"][0]["content"].split("\n", 1)[1])
    assert sent["comparaison_annee_precedente"]["pieces_hors_comparaison"] == ["Pièce B"]
    assert "« pieces_hors_comparaison » n'ont pas été mesurées sur les deux mois" in SYSTEM
    assert "comparaison_annee_precedente" in kw["system"]


def test_days_without_weather_leave_the_heating_per_degree_day(tmp_path):
    """#841: January 2023 with 9 days without a temperature: same heating per degree day, not +41 %."""
    store = home(tmp_path, water_before=True)
    for d, p in zip(JAN, JAN_BEFORE, strict=True):
        store.put("weather", "outdoor", d, None, [2.0, 8.0, 5.0])
        store.put("weather", "outdoor", p, None, [2.0, 8.0, 5.0])
    for p in JAN_BEFORE[:9]:
        del store.doc("weather")["outdoor"][p]
    facts = compute_facts(store, "2024-01")
    assert facts["dju_annee_precedente"] == 22 * 13
    assert facts["evolution_a_climat_egal_pct"] == 0
    assert facts["chauffage_kwh_par_dju"] == facts["chauffage_kwh_par_dju_annee_precedente"]


# ------------------------------------------------------------------ days without a reading (#1024)
def lose(store: Store, days: list[str], rooms=("100", "200")) -> Store:
    for rid in rooms:
        for d in days:
            store.doc(d[:4])["daily"][rid].pop(d, None)
    for d in JAN + JAN_BEFORE:
        store.put("weather", "outdoor", d, None, [2.0, 8.0, 5.0])
    return store


@pytest.mark.parametrize("days", [JAN[5:14], JAN_BEFORE[5:14]], ids=["this year", "the year before"])
def test_the_days_nobody_was_read_leave_both_years(tmp_path, days):
    """The same use every day, nine days lost: « −29 % » or « +41 % » at equal climate before #1024."""
    facts = analysis_facts(lose(home(tmp_path, water_before=True), days), "2024-01")
    cmp = facts["comparaison_annee_precedente"]
    assert cmp["jours_hors_comparaison"] == 9 and "pieces_hors_comparaison" not in cmp
    assert cmp["total_kwh"] == cmp["total_kwh_annee_precedente"] == 22 * 15
    assert cmp["evolution_a_climat_egal_pct"] == 0
    assert [p["evolution_kwh"] for p in cmp["pieces"]] == [0, 0]
    # the month keeps its measured total, with no year before beside it
    assert facts["total_kwh"] == (22 if days[0] in JAN else 31) * 15
    assert "total_kwh_annee_precedente" not in facts and "evolution_a_climat_egal_pct" not in facts
    assert all("evolution_kwh" not in p for p in facts["pieces"])


def test_a_room_silent_for_long_leaves_alone_and_a_short_gap_takes_its_days(tmp_path):
    store = lose(home(tmp_path / "a", water_before=True), JAN[5:14], rooms=("200",))
    assert not_compared(store, JAN[0], JAN[-1]) == ({"200"}, frozenset())
    store = lose(home(tmp_path / "b", water_before=True), JAN[5:7], rooms=("200",))
    assert not_compared(store, JAN[0], JAN[-1]) == (set(), frozenset(JAN[5:7] + JAN_BEFORE[5:7]))


def test_a_room_switched_off_on_purpose_loses_no_day(tmp_path):
    store = lose(home(tmp_path, water_before=True), JAN[5:], rooms=("200",))
    store.meta["stopped_rooms"] = [{"room": "200", "from": JAN[5], "reason": "autre"}]
    assert not_compared(store, JAN[0], JAN[-1]) == (set(), frozenset())


def test_the_first_year_of_an_archive_misses_no_day(tmp_path):
    store = home(tmp_path, water_before=True)
    for rid in ("100", "200"):
        store.doc("2023")["daily"].pop(rid, None)
    assert not_compared(store, JAN[0], JAN[-1]) == ({"100", "200"}, frozenset())
    assert "comparaison_annee_precedente" not in analysis_facts(store, "2024-01")


def test_half_a_month_compared_keeps_its_climate(tmp_path):
    facts = analysis_facts(lose(home(tmp_path, water_before=True), JAN[5:19]), "2024-01")
    cmp = facts["comparaison_annee_precedente"]
    assert cmp["jours_hors_comparaison"] == 14 and cmp["evolution_a_climat_egal_pct"] == 0
    assert cmp["dju"] == cmp["dju_annee_precedente"] == 17 * 13


def test_a_february_29th_lost_goes_alone(tmp_path):
    store = Store(tmp_path, "pw")
    for year, n in (("2023", 28), ("2024", 28)):
        for i in range(1, n + 1):
            store.merge("100", f"{year}-02-{i:02d}", 10000.0)
    store.merge("100", "2024-03-01", 10000.0)
    store.save({"id": "x", "name": "x"}, [{"id": "100", "name": "Salon", "category": HEATING}], {})
    assert not_compared(store, "2024-02-01", "2024-02-29") == (set(), frozenset({"2024-02-29"}))


def test_the_limits_are_those_of_the_app():
    web = Path(__file__).parent.parent / "web" / "src"
    for file, name, value in (
        ("room-offline.ts", "LOST_SHARE", LOST_SHARE),
        ("room-offline.ts", "MIN_COMPARED_DAYS", MIN_COMPARED_DAYS),
    ):
        found = re.search(rf"const {name} = ([\d.]+);", (web / file).read_text(encoding="utf-8"))
        assert found and float(found[1]) == value, name


def test_fewer_than_a_week_in_common_is_no_comparison(tmp_path):
    facts = analysis_facts(lose(home(tmp_path, water_before=True), JAN[4:]), "2024-01")
    assert facts["comparaison_annee_precedente"] == {"jours_hors_comparaison": 27, "pieces": []}


# ------------------------------------------------------------------ the share of the radiators in the Linky
def test_the_share_of_the_heating_counts_the_days_of_the_meter_only(tmp_path):
    """The Linky read on 21 days of 31: 420 kWh, said over its 21 days; the radiators and the water
    heater of those 21 days (315 kWh) against it, 75 %, never the whole month's 465 / 420 = 111 %."""
    facts = compute_facts(home(tmp_path, water_before=True, linky_days=21), "2024-01")
    assert facts["logement_total_kwh_linky"] == 420.0
    assert facts["jours_mesures_linky"] == 21 and facts["jours_du_mois"] == 31
    assert facts["part_chauffage_et_chauffe_eau_pct"] == 75
    assert "jours_de_la_part_chauffage" not in facts  # every day of the meter is counted


def test_a_day_without_the_radiators_leaves_the_share(tmp_path):
    """The Linky read every day, the Salon lost its last 10 days: the share on the 21 days read on both
    sides (315 / 420), said with its days, never 365 / 620 = 59 % (a lost day is unknown, not 0, A22)."""
    facts = compute_facts(home(tmp_path, water_before=True, linky_days=31, salon_days=21), "2024-01")
    assert facts["logement_total_kwh_linky"] == 620.0 and "jours_mesures_linky" not in facts
    assert facts["part_chauffage_et_chauffe_eau_pct"] == 75 and facts["jours_de_la_part_chauffage"] == 21
