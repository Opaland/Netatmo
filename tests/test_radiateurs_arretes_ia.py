"""#1030: a radiator switched off on purpose is said in the facts sent to the AI (its fall has a known cause),
by its pseudonym and its day; the reason and the free text of the home never leave. #1032: the demo's example
review says what the prompt asks of the real ones. Fictitious names and values."""

import json
from datetime import date, timedelta

import pytest

from collector import demo
from collector.insights import SYSTEM as ANALYSIS
from collector.insights import analysis_facts
from collector.model import HEATING
from collector.questions import SYSTEM as QUESTIONS
from collector.questions import question_facts
from collector.review import STOPPED_FACT, review_facts, season_key
from collector.review import SYSTEM as REVIEW
from collector.storage import Store

SAID = [{"piece": "Pièce A", "depuis": "le 14 novembre 2024"}]


def home(tmp_path, stopped: str) -> Store:
    """Two heated rooms from October 2023 to April 2025, the first switched off on `stopped`."""
    store = Store(tmp_path, "pw")
    d = date(2023, 10, 1)
    while d <= date(2025, 4, 30):
        day = d.isoformat()
        if day < stopped:
            store.merge("100", day, 10000.0)
        store.merge("200", day, 8000.0)
        store.put("weather", "outdoor", day, None, [2.0, 8.0, 5.0])
        d += timedelta(days=1)
    rooms = [{"id": r, "name": f"Pièce fictive {r}", "category": HEATING} for r in ("100", "200")]
    store.save({"id": "home-fictif", "name": "Villa fictive"}, rooms)
    store.meta["stopped_rooms"] = [
        {"room": "100", "from": stopped, "reason": "inoccupee", "label": "chambre de Camille fictive"}
    ]
    store.meta["contract"] = [{"from": "2023-01-01", "offer": "edf-trv-base", "kva": 9}]
    return store


def test_the_three_functions_say_the_radiator_and_its_day(tmp_path):
    store = home(tmp_path, "2024-11-14")
    month = analysis_facts(store, "2025-01")
    asked = {q["id"]: q["faits"] for q in question_facts(store, "2025-01")["questions"]}
    season = review_facts(store, season_key(2025))
    assert month[STOPPED_FACT] == season["comparaison"][STOPPED_FACT] == SAID
    assert {q for q, f in asked.items() if STOPPED_FACT in f} == {"cout", "froid", "piece"}
    assert asked["cout"][STOPPED_FACT] == SAID
    for facts in (month, asked, season):
        sent = json.dumps(facts, ensure_ascii=False)
        assert not any(word in sent for word in ("inoccup", "Camille", "fictive"))


@pytest.mark.parametrize("stopped", ["2023-12-31", "2024-01-01", "2025-02-01"])
def test_a_stop_outside_the_two_periods_explains_nothing(tmp_path, stopped):
    """Before January 2024 both Januaries are without it; after January 2025, neither."""
    assert STOPPED_FACT not in analysis_facts(home(tmp_path, stopped), "2025-01")


def test_every_prompt_tells_what_the_fact_means():
    for system in (ANALYSIS, QUESTIONS, REVIEW):
        assert f"« {STOPPED_FACT} »" in system and "pas d'un effort ni d'une panne" in system


def test_the_example_review_says_the_days_and_the_radiator(tmp_path):
    store = home(tmp_path, "2024-11-14")
    for rid in ("100", "200"):
        for i in range(1, 6):
            store.doc("2023")["daily"][rid].pop(f"2023-12-{i:02d}")
    demo.review_notes(store, date(2025, 5, 2))
    text = store.doc("bilan")["entries"][season_key(2025)]["markdown"]
    assert "5 jours sans relevé sont retirés des deux périodes." in text
    assert "radiateur arrêté exprès depuis le 14 novembre 2024, sa baisse vient de là." in text
