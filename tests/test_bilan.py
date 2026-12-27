"""#722: the review of the heating season and of the year (collector/review.py).

The code computes: the totals of the period and of the same period a year before, « à climat égal » by
the app's rule (held to web/src/__fixtures__/climat-egal.json with web/src/climat-egal.test.ts), the
rooms not measured on both sides left out and named, the detail per room, the cost, and three ways to
save ranked by euros under the simple rule of SAVING_PCT_PER_C % per °C. Claude only writes, through the
harness (#728), with the fake client: no network. Names and values are fictitious.
"""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import claude, review
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import analysis_facts, nightly
from collector.measured_days import common_days
from collector.model import HEATING, WATER_HEATER
from collector.questions import question_facts
from collector.review import (
    LOWER_BY_C,
    MAX_TRACKS,
    MIN_DJU_SPAN,
    SAVING_PCT_PER_C,
    SEASON_REVIEW,
    YEAR_REVIEW,
    generate,
    latest_periods,
    meta_flag,
    per_dju_change,
    review_facts,
    unmeasured_reasons,
)
from collector.storage import Store
from collector.weather import heat_on_weather

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/climat-egal.json").read_text(encoding="utf-8"))
CONTRACT = [{"from": "2023-10-01", "offer": "edf-trv-hphc", "kva": 12}]
SEASON = "saison-2025-2026"
MAY_2 = date(2026, 5, 2)


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


# ------------------------------------------------------------------ one rule with the app (AGENTS.md §5)
def test_the_same_threshold_as_the_app():
    assert VECTOR["min_dju_span"] == MIN_DJU_SPAN


@pytest.mark.parametrize("case", VECTOR["per_dju_change"], ids=lambda c: c["name"])
def test_climate_equal_change_as_the_app(case):
    got = per_dju_change(case["now"], case["now_dju"], case["before"], case["before_dju"], case.get("min_dju", 50))
    assert (got is None) if case["expected"] is None else got == pytest.approx(case["expected"], abs=1e-5)


@pytest.mark.parametrize("case", VECTOR["common_days"], ids=lambda c: c["name"])
def test_days_read_on_both_sides_as_the_app(case):
    daily = {room: dict.fromkeys(days, 1.0) for room, days in case["read"].items()}
    got = common_days(daily, case["from"], case["to"], case["stopped"])
    assert (sorted(got.now), sorted(got.before)) == (case["now"], case["before"])
    assert (got.rooms, got.kept, got.total) == (case["rooms"], len(case["now"]), case["total"])


@pytest.mark.parametrize("case", VECTOR["unmeasured"], ids=lambda c: c["name"])
def test_rooms_left_out_as_the_app(case):
    got = unmeasured_reasons(
        case["days"], case["from"], case["to"], case["prev_from"], case["prev_to"], set(case["keep"])
    )
    assert got == case["expected"]


def lose(store: Store, lost: set[str]) -> None:
    """Take the readings of those days out of every device, their weather kept."""
    for year in {d[:4] for d in lost}:
        for days in store.doc(year)["daily"].values():
            for d in lost & set(days):
                del days[d]


def test_a_day_lost_is_not_a_change_of_the_heating(tmp_path):
    """D172: 60 days lost the year before kept their cold: « +8 % » read far higher, a rise that was not."""
    whole = review_facts(home(tmp_path / "a"), SEASON)["comparaison"]
    assert "jours_compares" not in whole
    store = home(tmp_path / "b")
    lost = set(PREV[40:100])
    lose(store, lost)
    cut = review_facts(store, SEASON)["comparaison"]
    assert cut["evolution_a_climat_egal_pct"] == whole["evolution_a_climat_egal_pct"] == 8
    assert (cut["jours_compares"], cut["jours_de_la_periode"]) == (152, 212)
    assert "evolution_pct" not in cut and "total_kwh" not in cut  # raw totals with days lost: not given
    assert (cut["chauffage_kwh"], cut["chauffage_kwh_periode_precedente"]) == (19 * 152, 19 * 152)
    lose(store, set(PREV[5:]))
    few = review_facts(store, SEASON)["comparaison"]
    assert set(few) == {"jours_compares", "jours_de_la_periode", "pieces_hors_comparaison"}
    assert few["jours_compares"] == 5


def test_a_room_read_too_few_days_is_left_out_and_named(tmp_path):
    """D172: the Salon lost 130 days of the winter before: out of the comparison, and said so."""
    store = home(tmp_path)
    for year in ("2024", "2025"):
        days = store.doc(year)["daily"]["100"]
        for d in PREV[40:170]:
            days.pop(d, None)
    cmp = review_facts(store, SEASON)["comparaison"]
    assert "Pièce A" in cmp["pieces_hors_comparaison"] and "evolution_pct" not in cmp
    assert cmp["chauffage_kwh"] == (6 + 4) * 212


def test_a_room_read_at_zero_both_years_hides_no_total(tmp_path):
    """D172: a radiator read every day and never on loses no day: the raw totals still compare."""
    store = home(tmp_path)
    for d in [*PREV, *NOW]:
        store.merge("300", d, 0.0)
    for d in PREV:
        store.merge("400", d, 0.0)
    cmp = review_facts(store, SEASON)["comparaison"]
    assert "evolution_pct" in cmp and "total_kwh" in cmp and "jours_compares" not in cmp


def test_the_cost_compared_counts_the_common_days(tmp_path):
    """D172: the euros of the month and of the year before on the same days as the kWh."""
    store = home(tmp_path)
    full = analysis_facts(store, "2026-01")["comparaison_annee_precedente"]
    days = store.doc("2025")["daily"]
    for room in ("100", "200", "500", "600"):
        for d in [d for d in PREV if d.startswith("2025-01")][:10]:
            days[room].pop(d, None)
    cut = analysis_facts(store, "2026-01")["comparaison_annee_precedente"]
    assert cut["jours_compares"] == 21
    for key in ("cout_energie_estime_eur", "cout_energie_estime_eur_annee_precedente"):
        assert cut[key] == pytest.approx(full[key] * 21 / 31, rel=0.02)


def test_a_radiator_switched_off_on_purpose_keeps_its_days(tmp_path):
    """#346, D172: the Cuisine off since 1 January and read no more: its silence is a real 0."""
    store = home(tmp_path)
    store.meta["stopped_rooms"][0]["from"] = "2026-01-01"
    for d in list(store.doc("2026")["daily"]["500"]):
        del store.doc("2026")["daily"]["500"][d]
    cmp = review_facts(store, SEASON)["comparaison"]
    assert "jours_compares" not in cmp and cmp["chauffage_kwh"] == 15 * 212 + 4 * 92
    month = analysis_facts(store, "2026-01")["comparaison_annee_precedente"]
    assert "jours_compares" not in month and month["chauffage_kwh"] == 15 * 31


def test_a_day_lost_in_the_month_analysed_either(tmp_path):
    """D172: the same rule in the facts of the analysis of the month, and nothing under a week."""
    whole = analysis_facts(home(tmp_path / "a"), "2026-01")["comparaison_annee_precedente"]
    store = home(tmp_path / "b")
    lose(store, set(_span("2026-01-05", "2026-01-15")))
    facts = analysis_facts(store, "2026-01")
    cut = facts["comparaison_annee_precedente"]
    assert cut["evolution_a_climat_egal_pct"] == whole["evolution_a_climat_egal_pct"]
    assert "jours_compares" not in whole
    assert (cut["jours_compares"], cut["jours_du_mois"]) == (20, 31)
    # every number compared, on the same 20 days: rooms, totals, cold; none left beside it on the whole month
    room = next(p for p in cut["pieces"] if p["piece"] == "Pièce A")
    assert (room["kwh"], room["kwh_annee_precedente"], room["evolution_kwh"]) == (180.0, 200.0, -20.0)
    assert (cut["chauffage_kwh"], cut["chauffage_kwh_annee_precedente"]) == (380.0, 380.0)
    assert (cut["dju"], cut["dju_annee_precedente"]) == (240, 260)
    assert not [k for k in facts if k.endswith("_annee_precedente") and k.startswith(("total", "chauff", "cout"))]
    assert not [p for p in facts["pieces"] if "kwh_annee_precedente" in p]
    lose(store, set(_span("2026-01-04", "2026-01-31")))
    few = analysis_facts(store, "2026-01")
    block = few["comparaison_annee_precedente"]
    assert set(block) == {"jours_compares", "jours_du_mois", "pieces_hors_comparaison"} and block["jours_compares"] == 3
    asked = {q["id"] for q in question_facts(store, "2026-01")["questions"]}
    assert not asked & {"cout", "froid", "piece"}  # nothing to compare with: not asked


# ------------------------------------------------------------------ when (proposed, to be confirmed)
@pytest.mark.parametrize(
    "today,season,year",
    [
        (date(2026, 4, 30), "saison-2024-2025", "annee-2025"),
        (date(2026, 5, 1), "saison-2025-2026", "annee-2025"),
        (date(2026, 12, 31), "saison-2025-2026", "annee-2025"),
        (date(2027, 1, 1), "saison-2025-2026", "annee-2026"),
    ],
)
def test_the_latest_finished_season_and_year(today, season, year):
    assert [(fn.name, key) for fn, key in latest_periods(today)] == [("bilan-saison", season), ("bilan-annee", year)]
    assert review.bounds(season)[1] < today.isoformat() and review.bounds(year)[1] < today.isoformat()


# ------------------------------------------------------------------ a made-up home
def _span(a: str, b: str) -> list[str]:
    d, end, out = date.fromisoformat(a), date.fromisoformat(b), []
    while d <= end:
        out.append(d.isoformat())
        d += timedelta(days=1)
    return out


PREV = _span("2024-10-01", "2025-04-30")
NOW = _span("2025-10-01", "2026-04-30")


def home(tmp_path, *, contract=CONTRACT) -> Store:
    """Two heating seasons, the same days in both (212):
    - « Salon de Zoé » (Pièce A): 10 kWh a day before, 9 now, setpoint 20,5 °C now;
    - « Chambre » (Pièce B): 5 before, 6 now, setpoint 19 °C;
    - « Bureau » (Pièce C): 3 kWh a day from 15 November 2025 only (added since: left out of the comparison);
    - « Garage » (Pièce D), the water heater: 4 kWh a day now only (no reading before: left out);
    - « Cuisine » (Pièce E): 4 kWh a day on both sides (more than the Bureau), switched off on purpose
      (kept in the comparison, no way to save);
    - « Ballon » (Pièce F), a second water heater: 1 kWh a day before, 5 now (in the comparison, not
      in « à climat égal », which is the heating's);
    outdoor 2/8 °C before (13 degree days a day), 3/9 °C now (12)."""
    store = Store(tmp_path, "pw")
    for d in PREV:
        store.merge("100", d, 10000.0)
        store.merge("200", d, 5000.0)
        store.merge("500", d, 4000.0)
        store.merge("600", d, 1000.0)
        store.put("weather", "outdoor", d, None, [2.0, 8.0, 5.0])
    for d in NOV_ON(NOW):
        store.merge("300", d, 3000.0)
    for d in NOW:
        store.merge("100", d, 9000.0)
        store.merge("200", d, 6000.0)
        store.merge("400", d, 4000.0)
        store.merge("500", d, 4000.0)
        store.merge("600", d, 5000.0)
        store.put("weather", "outdoor", d, None, [3.0, 9.0, 6.0])
        store.put(d[:4], "temps", "100", d, [20.0, 20.5])
        store.put(d[:4], "temps", "200", d, [19.0, 19.0])
    rooms = [
        {"id": "100", "name": "Salon de Zoé", "category": HEATING},
        {"id": "200", "name": "Chambre", "category": HEATING},
        {"id": "300", "name": "Bureau", "category": HEATING},
        {"id": "400", "name": "Garage", "category": WATER_HEATER},
        {"id": "500", "name": "Cuisine", "category": HEATING},
        {"id": "600", "name": "Ballon", "category": WATER_HEATER},
    ]
    extra = {"stopped_rooms": [{"room": "500", "from": "2024-01-01", "reason": "poele", "label": ""}]}
    if contract:
        extra["contract"] = contract
    store.save({"id": "home-fictif", "name": "Villa Rose"}, rooms, extra)
    return store


def NOV_ON(days: list[str]) -> list[str]:  # noqa: N802 - reads as the sentence it stands for
    return [d for d in days if d >= "2025-11-15"]


def test_climate_equal_with_the_rooms_measured_on_both_sides(tmp_path):
    facts = review_facts(home(tmp_path), SEASON)
    assert facts["bilan"] == "saison de chauffe 2025-2026"
    assert facts["periode"] == "du 1er octobre 2025 au 30 avril 2026"
    n, added = len(NOW), len(NOV_ON(NOW))
    assert facts["total_kwh"] == round((9 + 6 + 4 + 4 + 5) * n + 3 * added, 1)
    assert facts["chauffage_kwh"] == round((9 + 6 + 4) * n + 3 * added, 1)
    assert facts["chauffe_eau_kwh"] == (4 + 5) * n
    cmp = facts["comparaison"]
    # the Bureau (added since) and the water heater (no reading before) are out of BOTH sides, named
    assert cmp["pieces_hors_comparaison"] == ["Pièce C", "Pièce D"]
    assert cmp["total_kwh"] == (9 + 6 + 4 + 5) * n
    assert cmp["total_kwh_periode_precedente"] == (10 + 5 + 4 + 1) * len(PREV)
    assert cmp["dju"] == 12 * n and cmp["dju_periode_precedente"] == 13 * len(PREV)
    # 19 kWh for 12 degree days against 19 for 13: +8 % per degree day, the app's own perDjuChange
    assert cmp["evolution_a_climat_egal_pct"] == round(per_dju_change(19 * n, 12 * n, 19 * n, 13 * n)) == 8
    assert cmp["evolution_pct"] == 20  # 24 kWh a day against 20, the water heaters included


@pytest.mark.parametrize("case", VECTOR["heat_on_weather"], ids=lambda c: c["name"])
def test_heat_on_weather_is_the_app_s_rule(case):
    daily = {"1": {d: kwh * 1000.0 for d, kwh in case["kwh"].items()}}
    weather = {d: [2.0, 8.0, 5.0] for d in case["weather_days"]}
    assert heat_on_weather(daily, ["1"], weather, case["from"], case["to"]) == case["expected"]


def test_days_without_weather_leave_the_heating_per_degree_day(tmp_path):
    """#841: 9 days of the year before without a temperature. Same heating per degree day as with them:
    before, the whole season's heating was divided by the degree days of part of it."""
    whole = review_facts(home(tmp_path / "a"), SEASON)["comparaison"]
    store = home(tmp_path / "b")
    for d in PREV[:9]:
        del store.doc("weather")["outdoor"][d]
    cut = review_facts(store, SEASON)["comparaison"]
    assert cut["dju_periode_precedente"] == whole["dju_periode_precedente"] - 9 * 13
    assert cut["evolution_a_climat_egal_pct"] == whole["evolution_a_climat_egal_pct"] == 8
    assert cut["chauffage_kwh_par_dju_periode_precedente"] == whole["chauffage_kwh_par_dju_periode_precedente"]
    assert cut["chauffage_kwh_periode_precedente"] == whole["chauffage_kwh_periode_precedente"]  # the total stays


def test_the_rooms_under_pseudonyms_and_no_name_sent(tmp_path):
    store = home(tmp_path)
    facts = review_facts(store, SEASON)
    salon, chambre = facts["pieces"][0], facts["pieces"][1]
    assert salon == {"piece": "Pièce A", "usage": "chauffage", "kwh": 9 * len(NOW), "consigne_moyenne_c": 20.5}
    assert chambre["piece"] == "Pièce B" and chambre["consigne_moyenne_c"] == 19.0
    assert {"piece": "Pièce D", "usage": "chauffe-eau", "kwh": 4 * len(NOW)} in facts["pieces"]
    blob = json.dumps(facts, ensure_ascii=False)
    for name in ("Salon de Zoé", "Chambre", "Bureau", "Garage", "Cuisine", "Ballon", "Villa Rose", "home-fictif"):
        assert not re.search(rf"\b{re.escape(name)}\b", blob)
    assert not re.search(r"\d{4}-\d{2}-\d{2}", blob), "une date ISO part chez l'IA"
    assert claude.leaks(claude.check_facts(SEASON_REVIEW, store, facts), store) == 0


def test_three_ways_to_save_ranked_by_euros_with_their_hypothesis(tmp_path):
    facts = review_facts(home(tmp_path), SEASON)
    tracks = facts["pistes"]
    assert len(tracks) == MAX_TRACKS == 3
    # the rooms that heat the most; the kitchen switched off on purpose is no setpoint to lower (A8)
    assert [t["piste"] for t in tracks] == [f"{LOWER_BY_C} °C de moins sur la consigne de Pièce {x}" for x in "ABC"]
    n = len(NOW)
    assert [t["kwh_economises"] for t in tracks] == [
        round(kwh * SAVING_PCT_PER_C / 100) for kwh in (9 * n, 6 * n, 3 * len(NOV_ON(NOW)))
    ]
    price = facts["cout_energie_estime_eur"] / facts["total_kwh"]
    assert all(abs(t["eur_economises"] - t["kwh_economises"] * price) <= 1 for t in tracks)
    assert [t["rang"] for t in tracks] == [1, 2, 3]
    assert [t["eur_economises"] for t in tracks] == sorted((t["eur_economises"] for t in tracks), reverse=True)
    assert tracks[0]["consigne_moyenne_c"] == 20.5 and tracks[0]["consigne_proposee_c"] == 19.5
    for t in tracks:
        assert f"environ {SAVING_PCT_PER_C} % de chauffage en moins par degré" in t["hypothese"]
        assert "non mesurée sur ce logement" in t["hypothese"]


def test_without_a_contract_the_ways_are_in_kwh_only(tmp_path):
    facts = review_facts(home(tmp_path, contract=None), SEASON)
    assert "cout_energie_estime_eur" not in facts
    assert all("eur_economises" not in t and "prix moyen" not in t["hypothese"] for t in facts["pistes"])


def test_no_heating_in_the_period_no_facts(tmp_path):
    assert review_facts(home(tmp_path), "saison-2022-2023") is None
    assert review_facts(home(tmp_path), "annee-2027") is None


# ------------------------------------------------------------------ the night, through the harness
def text_of(facts: dict) -> str:
    t = facts["pistes"][0]
    return (
        f"### En bref\nLe logement a consommé {facts['total_kwh']} kWh.\n\n### Trois pistes\n"
        f"1. {t['piste']} : environ {t.get('eur_economises', t['kwh_economises'])}, {t['kwh_economises']} kWh."
    )


def test_one_review_a_night_the_season_first_then_the_year(tmp_path):
    store = home(tmp_path)
    season = review_facts(store, SEASON)
    year = review_facts(store, "annee-2025")
    client = FauxClaude([reponse(text_of(season)), reponse(text_of(year))])
    assert generate(store, today=MAY_2, client=client)
    assert len(client.created) == 1 and "saison de chauffe" in client.created[0]["messages"][0]["content"]
    entry = claude.stored(store, SEASON_REVIEW, SEASON)
    assert entry["period"] == SEASON and entry["verified"] is True and entry["usage"]["requests"] == 1
    assert "Salon de Zoé" in entry["markdown"] and "Pièce A" not in entry["markdown"]  # names put back locally
    assert entry["pseudonyms"]["Pièce A"] == "Salon de Zoé"
    assert generate(store, today=MAY_2 + timedelta(days=1), client=client)  # caught up the next night
    assert len(client.created) == 2 and claude.stored(store, YEAR_REVIEW, "annee-2025")["period"] == "annee-2025"
    assert not generate(store, today=MAY_2 + timedelta(days=2), client=client)  # each once
    assert len(client.created) == 2
    assert meta_flag(store) == {"has_bilan": True}


def test_a_refusal_holds_for_its_period_then_the_year_goes_on(tmp_path):
    store = home(tmp_path)
    year = review_facts(store, "annee-2025")
    client = FauxClaude([refus(), reponse(text_of(year))])
    assert not generate(store, today=MAY_2, client=client)
    assert claude.stored(store, SEASON_REVIEW, SEASON) == {} and meta_flag(store) == {}
    assert claude.refusals()["bilan-saison"] == SEASON
    assert generate(store, today=MAY_2 + timedelta(days=1), client=client)  # the year, not the season again
    assert len(client.created) == 2 and "année 2025" in client.created[1]["messages"][0]["content"]
    assert not generate(store, today=MAY_2 + timedelta(days=2), client=client)
    assert len(client.created) == 2
    client = FauxClaude([reponse(text_of(review_facts(store, SEASON)))])
    assert generate(store, today=MAY_2 + timedelta(days=2), client=client, force=True)  # asked by hand


def test_an_invented_number_is_rewritten_once(tmp_path):
    store = home(tmp_path)
    client = FauxClaude([reponse("Le logement a consommé 123456 kWh."), reponse(text_of(review_facts(store, SEASON)))])
    assert generate(store, today=MAY_2, client=client)
    assert "[123456.0]" in client.created[1]["messages"][-1]["content"]
    assert claude.stored(store, SEASON_REVIEW, SEASON)["verified"] is True


def test_the_night_writes_the_review_within_the_cap(tmp_path):
    """May 1st: the analysis of April, the appliances, an unusual day and the review may each ask for a
    rewrite; the cap (« proposé, à confirmer ») holds two requests for each of the four AI steps."""
    store = home(tmp_path)
    store.replace("insights", {"period": "2026-04"})  # the analysis of April already written
    store.replace("questions-ia", {"period": "2026-04"})  # #727: and its questions answered
    client = FauxClaude([reponse("999999 kWh."), reponse(text_of(review_facts(store, SEASON)))])
    assert nightly(store, client, today=MAY_2) == "clé valide, bilan rédigé"
    assert METER.calls[claude.SOURCE] == 2 and client.retrieved == []
    assert DEFAULT_CAPS[claude.SOURCE] == 2 * 4


def test_the_worst_night_fits_the_cap(tmp_path, monkeypatch):
    """#828: the night above only makes two requests. The worst night (the 1st of May or of January)
    runs every step of `nightly`, each asking once and rewriting as many times as its function allows;
    the review is the last step, so it is the one a cap too low would lose. The steps are read from
    `nightly` itself and from the REGISTRY of the harness: a new step, a new AI function, or one more
    rewrite, makes this red until the cap follows. The questions of the month (#727, D133) never run the
    night their analysis is written: their worst night is the next one, counted apart."""
    from collector import appliances, daynote, insights, questions

    ran: list[str] = []
    modules = (insights, daynote, appliances, review, questions)
    for module in modules:
        monkeypatch.setattr(module, "generate", lambda *a, _n=module.__name__, **k: ran.append(_n) and False)
    monkeypatch.setattr(claude, "check_key", lambda client: None)
    nightly(Store(tmp_path, "pw"), FauxClaude([]), today=MAY_2, day="2026-05-01")
    by_step = {
        "collector.insights": [insights.ANALYSE],
        "collector.daynote": [daynote.DAY_NOTE],
        "collector.appliances": [appliances.APPLIANCE_NOTE],
        "collector.review": [review.SEASON_REVIEW, review.YEAR_REVIEW],  # one review a night at most
        "collector.questions": [questions.QUESTIONS_IA],
    }
    assert sorted(ran) == sorted(by_step), "a step of nightly is not counted here"
    declared = {fn.module for fn in claude.REGISTRY.values()}
    assert declared <= set(by_step), f"an AI function of the harness is not counted here: {declared - set(by_step)}"
    cost = {m: max(fn.rewrites + 1 for fn in fns) for m, fns in by_step.items()}
    first_of_month = sum(c for m, c in cost.items() if m != "collector.questions")
    night_after = cost["collector.questions"] + cost["collector.daynote"] + cost["collector.review"]
    assert max(first_of_month, night_after) <= DEFAULT_CAPS[claude.SOURCE]


def test_the_questions_never_run_the_night_of_their_analysis(tmp_path):
    """D133, what the cap above leans on: the analysis written tonight, the questions wait a night."""
    from collector import questions

    store = home(tmp_path)
    store.replace("insights", {"period": "2026-04", "generated": "2026-05-01T03:00:00+00:00"})
    assert questions.due_month(store, date(2026, 5, 1)) is None
    assert questions.due_month(store, date(2026, 5, 2)) == "2026-04"


def test_every_surface_says_the_cap_of_the_collector():
    """AGENTS.md §5: the README and docs/api-notes.md say the cap DEFAULT_CAPS holds."""
    cap = DEFAULT_CAPS[claude.SOURCE]
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    notes = (ROOT / "docs/api-notes.md").read_text(encoding="utf-8")
    assert f"| Appels par collecte | {cap} | `MAX_CALLS_IA` |" in readme
    assert f"| Anthropic (IA) | {cap} (" in notes
    assert "bilan de la saison ou de l'année, #722 : 2 au plus" in notes
