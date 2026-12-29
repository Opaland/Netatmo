"""#727: ready answers to fixed questions about the month (collector/questions.py).

The code computes the facts of each question from the monthly analysis's own facts and the app's rules
(rooms not measured on both sides, one degree less); a question without enough facts is left out. Claude
only writes, in ONE request for all the questions, through the harness (#728), with the fake client: no
network. Names and values are fictitious.
"""

from __future__ import annotations

import json
from datetime import date, timedelta

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import claude
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import ANALYSE, nightly
from collector.model import HEATING, WATER_HEATER
from collector.questions import (
    QUESTIONS,
    QUESTIONS_IA,
    due_month,
    generate,
    meta_flag,
    question_facts,
    split_answers,
)
from collector.review import SAVING_PCT_PER_C
from collector.storage import Store

CONTRACT = [{"from": "2023-10-01", "offer": "edf-trv-hphc", "kva": 12}]
MONTH = "2025-11"
DEC_2 = date(2025, 12, 2)  # the night after the analysis of November (written on December 1st)


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def _days(year: int) -> list[str]:
    start = date(year, 11, 1)
    return [(start + timedelta(days=i)).isoformat() for i in range(30)]


NOW, PREV = _days(2025), _days(2024)


def home(tmp_path, *, contract=CONTRACT, linky=40000.0, linky_days=30, weather=True, water_before=True) -> Store:
    """November 2025 against November 2024, 30 days each:
    - « Salon de Zoé » (Pièce A): 10 kWh a day before, 12 now (+60 kWh), setpoint 20,5 °C now;
    - « Chambre » (Pièce B): 5 before, 4 now (−30 kWh);
    - « Bureau » (Pièce C): 3 kWh a day from 15 November 2025 only (added since: never compared);
    - « Garage » (Pièce D), the water heater: 4 kWh a day before, 3,5 now on 20 days only (10 days lost);
    - « Cuisine » (Pièce E): 15 kWh a day on both sides, the most, switched off on purpose (#346: no
      degree to take off it);
    outdoor 2/8 °C before (13 degree days a day), 3/9 °C now (12); the Linky 40 kWh a day now."""
    store = Store(tmp_path, "pw")
    for d in PREV:
        store.merge("100", d, 10000.0)
        store.merge("200", d, 5000.0)
        store.merge("500", d, 15000.0)
        if water_before:
            store.merge("400", d, 4000.0)
        if weather:
            store.put("weather", "outdoor", d, None, [2.0, 8.0, 5.0])
    for i, d in enumerate(NOW):
        store.merge("100", d, 12000.0)
        store.merge("200", d, 4000.0)
        store.merge("500", d, 15000.0)
        if d >= "2025-11-15":
            store.merge("300", d, 3000.0)
        if i < 20:
            store.merge("400", d, 3500.0)
        if weather:
            store.put("weather", "outdoor", d, None, [3.0, 9.0, 6.0])
        if linky and i < linky_days:
            store.put("linky", "daily", d, None, linky)
        store.put("2025", "temps", "100", d, [20.0, 20.5])
    rooms = [
        {"id": "100", "name": "Salon de Zoé", "category": HEATING},
        {"id": "200", "name": "Chambre", "category": HEATING},
        {"id": "300", "name": "Bureau", "category": HEATING},
        {"id": "400", "name": "Garage", "category": WATER_HEATER},
        {"id": "500", "name": "Cuisine", "category": HEATING},
    ]
    extra = {"stopped_rooms": [{"room": "500", "from": "2024-01-01", "reason": "poele", "label": ""}]}
    if contract:
        extra["contract"] = contract
    store.save({"id": "home-fictif", "name": "Villa Rose"}, rooms, extra)
    return store


def analysed(store: Store, when: str = "2025-12-01T04:30:00+00:00") -> Store:
    """The analysis of November stored, written on the night of `when`."""
    store.replace(ANALYSE.document, {"period": MONTH, "generated": when, "markdown": "### Bilan"})
    return store


def asked(facts: dict) -> dict[str, dict]:
    return {q["id"]: q["faits"] for q in facts["questions"]}


def text_of(facts: dict) -> str:
    """An answer made of numbers of the facts only, one block per asked question."""
    out = []
    for q in facts["questions"]:
        nums = [v for v in q["faits"].values() if isinstance(v, int | float) and not isinstance(v, bool)]
        out += [f"### {q['id']}", f"Pièce A : {nums[0]} kWh, une réponse courte."]
    return "\n".join(out)


# ------------------------------------------------------------------ the facts, computed by the code
def test_each_question_gets_the_facts_the_code_computes(tmp_path):
    facts = question_facts(home(tmp_path), MONTH)
    assert facts["mois"] == "novembre 2025" and facts["comparaison"] == "novembre 2024"
    got = asked(facts)
    assert list(got) == [qid for qid, _label in QUESTIONS]  # the six, in the app's order
    assert [q["question"] for q in facts["questions"]] == [label for _qid, label in QUESTIONS]

    # the Bureau, added since, is measured on one side only, and the Garage lost 10 days of 30 (#1024): out
    # of the year's comparison, named (`review.not_compared`), for the cost and the cold as for the room
    cost = got["cout"]
    assert cost["total_kwh"] == round(12 * 30 + 4 * 30 + 15 * 30, 1)
    assert cost["total_kwh_annee_precedente"] == (10 + 5 + 15) * 30
    assert cost["pieces_hors_comparaison"] == ["Pièce C", "Pièce D"] and "jours_hors_comparaison" not in cost
    assert cost["ecart_eur"] == cost["cout_energie_estime_eur"] - cost["cout_energie_estime_eur_annee_precedente"]

    cold = got["froid"]
    assert cold["dju"] == 12 * 30 and cold["dju_annee_precedente"] == 13 * 30
    assert cold["chauffage_kwh"] == (12 + 4 + 15) * 30 and cold["pieces_hors_comparaison"] == ["Pièce C", "Pièce D"]
    assert cold["evolution_a_climat_egal_pct"] == round(((12 + 4 + 15) / 12) / ((10 + 5 + 15) / 13) * 100 - 100)
    assert cold["evolution_a_climat_egal_pct"] == cost["evolution_a_climat_egal_pct"]

    # the Salon moved the most (+60 kWh, against −30 for the Chambre); the Bureau, added since, is never
    # compared and is named; the Cuisine (switched off on purpose) stays in, unchanged
    room = got["piece"]
    assert room["piece"] == "Pièce A" and room["evolution_kwh"] == 60.0 and room["evolution_pct"] == 20
    assert room["kwh"] == 360.0 and room["kwh_annee_precedente"] == 300.0 and room["consigne_moyenne_c"] == 20.5
    assert room["pieces_hors_comparaison"] == ["Pièce C"] and room["pieces_comparees"] == 3

    # per MEASURED day: 3,5 kWh on 20 days against 4 on 30 (A22: the 10 lost days are not 0)
    water = got["chauffe-eau"]
    assert water["kwh_par_jour"] == 3.5 and water["kwh_par_jour_annee_precedente"] == 4.0
    assert water["jours_mesures"] == 20 and water["jours_du_mois"] == 30 and water["evolution_par_jour_pct"] == -12

    # the rest of the home: every room, the Bureau included (no year compared here), on the 20 days the
    # water heater was read too (#839: its 10 lost days are unknown, not 0 counted to the other uses)
    other = got["autres-usages"]
    assert other["logement_total_kwh_linky"] == 40 * 20 and other["jours_linky"] == 20
    assert other["chauffage_et_chauffe_eau_kwh"] == (12 + 4 + 15 + 3.5) * 20 + 3 * 6  # the Bureau from the 15th
    assert other["autres_usages_kwh"] == round(800 - other["chauffage_et_chauffe_eau_kwh"], 1)
    assert other["part_autres_usages_pct"] == round(other["autres_usages_kwh"] / 800 * 100)

    # the Cuisine heats the most but is switched off on purpose: the Salon's degree, the review's rule
    step = got["premier-geste"]
    assert step["piste"] == "1 °C de moins sur la consigne de Pièce A"
    assert step["kwh_economises"] == round(360 * SAVING_PCT_PER_C / 100)
    assert step["consigne_proposee_c"] == 19.5 and "eur_economises" in step and "non mesurée" in step["hypothese"]


def test_the_other_uses_count_the_days_of_the_meter_and_of_every_room_only(tmp_path):
    """#839: the Linky read on 25 days of 30, the water heater on 20: both totals on the 20 days read on
    both sides only. A day without the water heater kept its Linky and counted all of it to the other
    uses (the defect this test held before #839)."""
    other = asked(question_facts(home(tmp_path, linky_days=25), MONTH))["autres-usages"]
    radiators = (12 + 4 + 15 + 3.5) * 20 + 3 * 6  # the Bureau from the 15th (its first reading), 6 of them
    assert other["logement_total_kwh_linky"] == 800.0 and other["chauffage_et_chauffe_eau_kwh"] == radiators
    assert other["autres_usages_kwh"] == round(800 - radiators, 1)
    assert other["jours_linky"] == 20 and other["jours_du_mois"] == 30


def test_a_room_added_or_switched_off_on_purpose_does_not_hide_a_day(tmp_path):
    """#839, the rule of the days counted: before its first reading a room was not there (its 0 is
    true), and from the day it was declared switched off on purpose it may send nothing; neither leaves
    the day out. Any other day without its reading does (here the Salon's 5 November)."""
    store = Store(tmp_path, "pw")
    for d in PREV + NOW:
        if d != "2025-11-05":
            store.merge("100", d, 10000.0)  # Salon
        if d < "2025-11-10":
            store.merge("500", d, 15000.0)  # Cuisine, nothing from its stop on
        if d >= "2025-11-15":
            store.merge("300", d, 3000.0)  # Bureau, added on the 15th
        if d in NOW:
            store.put("linky", "daily", d, None, 40000.0)
    rooms = [
        {"id": "100", "name": "Salon de Zoé", "category": HEATING},
        {"id": "300", "name": "Bureau", "category": HEATING},
        {"id": "500", "name": "Cuisine", "category": HEATING},
    ]
    stopped = [{"room": "500", "from": "2025-11-10", "reason": "poele", "label": ""}]
    store.save({"id": "home-fictif", "name": "Villa Rose"}, rooms, {"stopped_rooms": stopped})
    other = asked(question_facts(store, MONTH))["autres-usages"]
    assert other["jours_linky"] == 29 and other["logement_total_kwh_linky"] == 40 * 29
    assert other["chauffage_et_chauffe_eau_kwh"] == 10 * 29 + 15 * 8 + 3 * 16  # Cuisine: 1–9 Nov. less the 5th


def test_no_name_and_no_day_in_the_facts(tmp_path):
    blob = json.dumps(question_facts(home(tmp_path), MONTH), ensure_ascii=False)
    for name in ("Salon de Zoé", "Chambre", "Bureau", "Garage", "Cuisine", "Villa Rose", "home-fictif"):
        assert name not in blob
    assert "2025-11" not in blob and "T0" not in blob


def test_a_question_without_enough_facts_is_left_out(tmp_path):
    """No contract: no « cout », the first step without euros; no Linky: no « autres-usages »; no water
    heater a year before: no « chauffe-eau »; no weather: no « froid ». Never answered by guess."""
    facts = question_facts(home(tmp_path / "a", contract=None, linky=None), MONTH)
    assert set(asked(facts)) == {"froid", "piece", "chauffe-eau", "premier-geste"}
    assert "eur_economises" not in asked(facts)["premier-geste"]
    facts = question_facts(home(tmp_path / "b", weather=False, water_before=False), MONTH)
    assert set(asked(facts)) == {"cout", "piece", "autres-usages", "premier-geste"}
    # a meter below the radiators (10 kWh a day): no rest to speak of, never a negative one
    assert "autres-usages" not in asked(question_facts(home(tmp_path / "c", linky=10000.0), MONTH))


def test_no_consumption_no_question(tmp_path):
    assert question_facts(home(tmp_path), "2025-06") is None


# ------------------------------------------------------------------ reading the answer
def test_each_answer_is_read_under_its_own_id():
    text = "Intro.\n### cout\nMoins cher.\n\nDeux phrases.\n### inconnu\nRien.\n## piece\n\n"
    text += "### cout\nRedit.\n### froid\n"
    assert split_answers(text, ["cout", "piece", "froid"]) == {"cout": "Moins cher.\n\nDeux phrases."}


# ------------------------------------------------------------------ when: the night after the analysis
def test_asked_the_night_after_the_analysis_only(tmp_path):
    store = home(tmp_path)
    assert due_month(store, DEC_2) is None  # no analysis of November
    analysed(store, "2025-12-02T04:30:00+00:00")
    assert due_month(store, DEC_2) is None  # written tonight: tomorrow (D133, the cap of the night)
    analysed(store)
    assert due_month(store, DEC_2) == MONTH
    assert due_month(store, date(2026, 1, 3)) is None  # December is due, its analysis is not written


def test_one_request_for_every_question_stored_with_the_real_names(tmp_path):
    store = analysed(home(tmp_path))
    facts = question_facts(store, MONTH)
    client = FauxClaude([reponse(text_of(facts), input_tokens=1200, output_tokens=400)])
    assert generate(store, today=DEC_2, client=client)
    (kw,) = client.created
    assert kw["messages"][0]["content"].startswith(QUESTIONS_IA.intro)
    stored = claude.stored(store, QUESTIONS_IA)
    assert stored["period"] == MONTH and stored["verified"] is True and stored["facts"] == facts
    assert [a["id"] for a in stored["answers"]] == [qid for qid, _label in QUESTIONS]
    assert stored["answers"][0]["question"] == QUESTIONS[0][1]
    assert stored["answers"][0]["markdown"].startswith("Salon de Zoé :")  # the name put back locally
    assert stored["usage"]["requests"] == 1 and stored["usage"]["cost_usd"] > 0
    assert meta_flag(store) == {"has_ia_questions": True}
    assert not generate(store, today=DEC_2, client=client) and len(client.created) == 1  # once a month


def test_an_answer_the_model_left_out_is_not_shown(tmp_path):
    store = analysed(home(tmp_path))
    client = FauxClaude([reponse("### cout\nMoins cher que l'an dernier.\n### rien\nAutre.")])
    assert generate(store, today=DEC_2, client=client)
    assert [a["id"] for a in claude.stored(store, QUESTIONS_IA)["answers"]] == ["cout"]


def test_no_answer_stored_no_flag(tmp_path):
    """A document written without any answer (possible before #1178) is not announced to the app."""
    store = analysed(home(tmp_path))
    store.replace("questions-ia", {"period": MONTH, "answers": []})
    assert claude.stored(store, QUESTIONS_IA)["answers"] == [] and meta_flag(store) == {}


def test_an_invented_number_is_rewritten_once(tmp_path):
    store = analysed(home(tmp_path))
    facts = question_facts(store, MONTH)
    client = FauxClaude([reponse("### cout\n123456 kWh."), reponse(text_of(facts))])
    assert generate(store, today=DEC_2, client=client)
    assert "[123456.0]" in client.created[1]["messages"][-1]["content"]
    assert claude.stored(store, QUESTIONS_IA)["verified"] is True


def test_a_number_of_another_question_is_not_verified(tmp_path):
    """#834: each answer is checked against « mois », « comparaison » and its own facts, never those of
    the other questions: a number right for one question, said under another, is asked again, and kept
    as unverified when it stays."""
    store = analysed(home(tmp_path))
    facts = question_facts(store, MONTH)
    own = asked(facts)
    common = {"mois": facts["mois"], "comparaison": facts["comparaison"]}
    # a number of the other questions' facts that the cost question's facts do not hold (the precondition)
    other = next(
        v
        for qid, f in own.items()
        if qid != "cout"
        for v in f.values()
        if isinstance(v, int | float)
        and not isinstance(v, bool)
        and v > 31
        and claude.unknown_numbers(f"{v} kWh", {**common, "faits": own["cout"]})
    )
    assert not claude.unknown_numbers(f"{other} kWh", facts)  # the whole facts hold it: the old check passed
    crossed = f"### cout\n{other} kWh, environ."
    client = FauxClaude([reponse(crossed)])
    assert generate(store, today=DEC_2, client=client)
    assert len(client.created) == 2 and f"[{float(other)}]" in client.created[1]["messages"][-1]["content"]
    assert claude.stored(store, QUESTIONS_IA)["verified"] is False
    # the same number under its own question is verified
    qid = next(q for q, f in own.items() if not claude.unknown_numbers(f"{other} kWh", {**common, "faits": f}))
    store2 = analysed(home(tmp_path / "b"))
    assert generate(store2, today=DEC_2, client=FauxClaude([reponse(f"### {qid}\n{other} kWh, environ.")]))
    assert claude.stored(store2, QUESTIONS_IA)["verified"] is True


def test_a_refusal_stores_nothing_and_holds_for_the_month(tmp_path):
    store = analysed(home(tmp_path))
    client = FauxClaude([refus()])
    assert not generate(store, today=DEC_2, client=client)
    assert claude.stored(store, QUESTIONS_IA) == {}
    assert not generate(store, today=DEC_2 + timedelta(days=1), client=client) and len(client.created) == 1
    assert generate(store, today=DEC_2, client=FauxClaude([reponse("### cout\nRien.")]), force=True)


@pytest.mark.parametrize("text", ["", "### cout :\nEnviron.\n", "Rien à dire."])
def test_a_text_without_a_readable_answer_counts_as_a_refusal(tmp_path, text):
    """#1178: it was stored with no answer at all, « verified », and never asked again for the month."""
    store = analysed(home(tmp_path))
    client = FauxClaude([reponse(text)])
    assert not generate(store, today=DEC_2, client=client)
    assert claude.stored(store, QUESTIONS_IA) == {} and meta_flag(store) == {}
    assert not generate(store, today=DEC_2 + timedelta(days=1), client=client) and len(client.created) == 1
    assert generate(store, today=DEC_2, client=FauxClaude([reponse("### cout\nRien.")]), force=True)


# ------------------------------------------------------------------ the night and the cap
def test_the_night_after_the_analysis_answers_within_the_cap(tmp_path):
    store = analysed(home(tmp_path))
    store.replace("electromenager", {"period": MONTH})
    for key in ("saison-2024-2025", "annee-2024"):  # the reviews due on December 2nd, written
        store.put("bilan", "entries", key, None, {"period": key, "markdown": "Écrit."})
    client = FauxClaude([reponse("### cout\n999999 kWh."), reponse(text_of(question_facts(store, MONTH)))])
    assert nightly(store, client, today=DEC_2) == "clé valide, questions du mois répondues"
    assert METER.calls[claude.SOURCE] == 2 and client.retrieved == []


def test_never_the_night_the_analysis_is_written(tmp_path):
    """December 1st: the analysis of November is written; the questions wait for the next night, so that
    the worst night (analysis, appliances, unusual day, review: 2 each) stays within MAX_CALLS_IA."""
    store = home(tmp_path)
    store.replace("electromenager", {"period": MONTH})
    for key in ("saison-2024-2025", "annee-2024"):
        store.put("bilan", "entries", key, None, {"period": key, "markdown": "Écrit."})
    client = FauxClaude([reponse("### Bilan\nPièce A, rien.")])
    note = nightly(store, client, today=date(2025, 12, 1))
    assert note == "clé valide, analyse du mois rédigée" and len(client.created) == 1
    assert claude.stored(store, QUESTIONS_IA) == {}
    assert DEFAULT_CAPS[claude.SOURCE] == 2 * 4  # unchanged by #727
