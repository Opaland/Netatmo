"""#821: three behaviours of the AI step read in the code by the review of 07/12 (#817), each proved
here by a scenario played night after night, with the fake client of the harness (no network) and
fictitious homes (tests/test_electromenager.py, tests/test_jour_explique.py, tests/test_cle_ia.py).

1. A refusal of the model was recorded nowhere: the paid request was made again every night until the
   end of the month. Now the harness keeps, per AI function, the period refused (`LEDGER`, the encrypted
   meta `ia_budget`), and asks again only for the next period or with `force`.
2. The night the plugs appear, `plug_series` read the flags of the previous night's meta (`has_meross`
   is set by the save at the end of the collection, after the AI step): the plugs were left out that
   night. Now the flag and the series read one rule, the plug document itself (`plugs_measured`).
3. An error at the appliances step made the « IA » line of the summary say « clé non vérifiée » though
   the analysis of the month was written the same night. Now the line says what was done, then the
   error.
"""

from __future__ import annotations

from datetime import date, timedelta
from functools import partial

import pytest
from claude_factice import KEY, FauxClaude, erreur, refus, reponse, tronquee
from test_cle_ia import january
from test_electromenager import TODAY, text_of
from test_electromenager import home as appliance_home
from test_jour_explique import DAY
from test_jour_explique import home as day_home

from collector import __main__ as main
from collector import appliances, claude, daynote, insights
from collector.appliances import appliance_facts
from collector.budget import DEFAULT_CAPS, METER
from collector.claude import MODEL
from collector.claude_budget import LEDGER
from collector.insights import nightly, plug_series
from collector.reglages import Sources


@pytest.fixture(autouse=True)
def meter(monkeypatch):
    monkeypatch.delenv(daynote.ENV_MAX, raising=False)
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def next_night() -> None:
    """What a collection keeps from one night to the next: the ledger saved in the meta (`snapshot`),
    reopened by the next run (`open`), and a fresh per-run cap."""
    LEDGER.open(LEDGER.snapshot())
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})


# ------------------------------------------------------------------ 1. the refusal of the model
def test_a_refused_analysis_is_not_asked_again_the_next_nights(tmp_path):
    store = january(tmp_path)
    client = FauxClaude([refus()])
    night = date(2024, 2, 10)
    assert nightly(store, client=client, today=night) == "clé valide, analyse du mois : refus du modèle"
    assert len(client.created) == 1
    for n in range(1, 4):  # three more nights of the same month: the key is checked, nothing is billed
        next_night()
        assert nightly(store, client=client, today=night + timedelta(days=n)) == "clé valide"
    assert len(client.created) == 1 and client.retrieved == [MODEL] * 3
    assert store.doc("insights") == {}  # the refusal is not a text: the app shows nothing new
    # asked by hand (`python -m collector insights --force`): the refusal does not hold
    client.script = [reponse("Rien.")]
    assert insights.generate(store, today=night, force=True, client=client)
    assert len(client.created) == 2 and store.doc("insights")["period"] == "2024-01"


def test_a_refused_month_is_asked_again_the_next_month(tmp_path):
    store = january(tmp_path)
    for d in range(1, 30):  # February has consumption too
        store.merge("100", f"2024-02-{d:02d}", 10000.0)
    client = FauxClaude([refus()])
    assert not insights.generate(store, today=date(2024, 2, 10), client=client)
    next_night()
    assert not insights.generate(store, today=date(2024, 2, 11), client=client)
    assert len(client.created) == 1
    next_night()
    client.script = [reponse("Rien.")]
    assert insights.generate(store, today=date(2024, 3, 1), client=client)  # February: a new period
    assert len(client.created) == 2 and store.doc("insights")["period"] == "2024-02"


def test_a_refused_appliance_comment_is_not_asked_again(tmp_path):
    store = appliance_home(tmp_path)
    client = FauxClaude([refus()])
    assert not appliances.generate(store, today=TODAY, client=client)
    for n in range(1, 4):
        next_night()
        assert not appliances.generate(store, today=TODAY + timedelta(days=n), client=client)
    assert len(client.created) == 1 and claude.stored(store, appliances.APPLIANCE_NOTE) == {}
    client.script = [reponse(text_of(appliance_facts(store, "2026-11")))]
    assert appliances.generate(store, today=TODAY, client=client, force=True)
    assert len(client.created) == 2


def test_a_refused_day_is_not_asked_again_by_a_second_run_the_same_day(tmp_path):
    """The note of the day changes day every night, so a refusal was not paid again the next night;
    a second collection the same day (a rerun) asked again: the same rule now holds it."""
    store = day_home(tmp_path)
    client = FauxClaude([refus()])
    assert not daynote.generate(store, DAY, client)
    next_night()
    assert not daynote.generate(store, DAY, client)
    assert len(client.created) == 1


def test_while_the_refusal_rule_is_off_the_request_is_made_again(tmp_path, monkeypatch):
    """The constant is « proposée, à confirmer » (#821): off, the behaviour before it."""
    monkeypatch.setattr(claude, "REFUSAL_HOLDS_PERIOD", False)
    store = january(tmp_path)
    client = FauxClaude([refus()])
    assert not insights.generate(store, today=date(2024, 2, 10), client=client)
    next_night()
    assert not insights.generate(store, today=date(2024, 2, 11), client=client)
    assert len(client.created) == 2


def test_the_refusal_is_kept_in_the_ledger_without_a_text_nor_a_value(tmp_path):
    store = january(tmp_path)
    insights.generate(store, today=date(2024, 2, 10), client=FauxClaude([refus()]))
    assert LEDGER.snapshot()["refusals"] == {"analyse": "2024-01"}
    LEDGER.open({"refusals": {"analyse": 7, 3: "2024-01", "electromenager": "2024-01"}})  # read defensively
    assert LEDGER.state["refusals"] == {"electromenager": "2024-01"}


# ------------------------------------------------------------------ 1 bis. an answer without text (#1178)
@pytest.mark.parametrize("empty", [tronquee(""), reponse(" \n")], ids=["cut before any text", "blank"])
def test_an_answer_without_text_counts_as_a_refusal(tmp_path, empty):
    """It was stored as a written, verified analysis: an empty card for the whole month."""
    store = january(tmp_path)
    client = FauxClaude([empty])
    night = date(2024, 2, 10)
    assert nightly(store, client=client, today=night) == "clé valide, analyse du mois : refus du modèle"
    assert store.doc("insights") == {}
    spent = LEDGER.month_cost("analyse")
    assert spent > 0  # paid, so counted
    for n in range(1, 4):  # paid once for the month, not every night
        next_night()
        assert nightly(store, client=client, today=night + timedelta(days=n)) == "clé valide"
    assert len(client.created) == 1 and LEDGER.month_cost("analyse") == spent
    client.script = [reponse("Rien.")]
    assert insights.generate(store, today=night, force=True, client=client)
    assert store.doc("insights")["markdown"] == "Rien."
    # an empty answer to a forced request leaves the text already written
    assert not insights.generate(store, today=night, force=True, client=FauxClaude([empty]))
    assert store.doc("insights")["markdown"] == "Rien."


@pytest.mark.parametrize(
    "empty", [tronquee(""), reponse(" \n"), refus()], ids=["cut before any text", "blank", "refused by the model"]
)
def test_an_empty_rewrite_keeps_the_first_text_unverified(tmp_path, empty):
    """#1190: it counted as a refusal, and the first text, paid for, was lost for the month. Same rule as
    a rewrite held by a cap (#841)."""
    store = january(tmp_path)
    client = FauxClaude([reponse("98765 kWh."), empty])
    night = date(2024, 2, 10)
    assert insights.generate(store, today=night, client=client)
    doc = store.doc("insights")
    assert doc["markdown"] == "98765 kWh." and doc["verified"] is False
    assert doc["usage"]["requests"] == 2  # both are paid, so both are counted
    assert LEDGER.refused("analyse") is None
    next_night()
    assert not insights.generate(store, today=night + timedelta(days=1), client=client)
    assert len(client.created) == 2  # written: not asked again


def test_a_day_or_an_appliance_comment_without_text_is_not_stored(tmp_path):
    day = day_home(tmp_path / "jour")
    assert not daynote.generate(day, DAY, FauxClaude([tronquee("")]))
    assert not day.doc("daynotes") and daynote.meta_flag(day) == {}
    plugs = appliance_home(tmp_path / "prises")
    assert not appliances.generate(plugs, today=TODAY, client=FauxClaude([tronquee("")]))
    assert claude.stored(plugs, appliances.APPLIANCE_NOTE) == {}


# ------------------------------------------------------------------ 2. the first night of the plugs
def test_the_night_the_plugs_appear_they_are_read(tmp_path):
    """The collection sets `has_meross` in the meta at its save, AFTER the AI step (cmd_sync): the first
    night the Meross plugs have days, the meta of the previous night does not announce them yet."""
    store = appliance_home(tmp_path)
    del store.meta["has_meross"]  # the meta as the previous night saved it: no plug yet
    assert [key for _doc, key, _p in plug_series(store)] == ["m0", "m1", "m2", "m3"]
    assert appliance_facts(store, "2026-11") is not None
    assert "prises" in insights.compute_facts(store, "2026-11")  # the analysis of the month reads them too
    assert appliances.generate(store, today=TODAY, client=FauxClaude([reponse("Rien.")]))


def test_the_flag_and_the_series_read_one_rule(tmp_path):
    store = appliance_home(tmp_path)
    assert insights.plugs_measured(store, "meross") and not insights.plugs_measured(store, "shelly")
    store.put("shelly", "plugs", "p0", None, {"name": "Prise fictive"})  # a plug without any day
    assert not insights.plugs_measured(store, "shelly")
    assert [doc for doc, _k, _p in plug_series(store)] == ["meross"] * 4


# ------------------------------------------------------------------ 3. the line of the summary
@pytest.fixture
def the_night(monkeypatch):
    """`_ia` reads the real day: from January 1st the review of the year is due instead of the analysis."""
    monkeypatch.setattr(insights, "nightly", partial(nightly, today=TODAY))


def test_an_error_at_the_appliances_step_keeps_what_the_night_did(tmp_path, the_night):
    store = appliance_home(tmp_path)
    sources = Sources(None)
    client = FauxClaude([reponse("Rien."), erreur("500")])  # the analysis, then the appliances fail
    row = main._ia(store, KEY, sources, client=client)
    assert row == "| IA | clé valide, analyse du mois rédigée ; puis erreur InternalServerError |"
    assert "non vérifiée" not in row
    assert store.doc("insights")["period"] == "2026-11"  # written, and saved by the collection
    assert "error" in sources.state["ia"] and not sources.state["ia"].get("auth_expired")


def test_a_refused_key_after_a_written_analysis_still_opens_the_alert(tmp_path, the_night):
    store = appliance_home(tmp_path)
    sources = Sources(None)
    row = main._ia(store, KEY, sources, client=FauxClaude([reponse("Rien."), erreur("400 billing_error")]))
    assert row == "| IA | clé valide, analyse du mois rédigée ; puis clé refusée |"
    assert sources.state["ia"].get("auth_expired")


def test_an_error_before_any_request_still_says_the_key_is_not_checked(tmp_path):
    store = appliance_home(tmp_path)
    row = main._ia(store, KEY, Sources(None), client=FauxClaude([erreur("500")]))
    assert row == "| IA | clé non vérifiée (erreur InternalServerError) |"


# ------------------------------------------------------------------ 4. one text that cannot be written
def test_a_text_that_cannot_be_sent_does_not_hold_the_others(tmp_path, monkeypatch, the_night):
    """The analysis comes first and stays due until the end of the month: its error, the same every night,
    also cost the unusual days, the appliances and the word of the week."""
    store = appliance_home(tmp_path)

    def leaking(*_a, **_k):
        return {"total_kwh": 1.0, "piece": store.meta["home"]["name"]}

    monkeypatch.setattr(insights, "analysis_facts", leaking)
    sources, client = Sources(None), FauxClaude([reponse("Rien.")])
    row = main._ia(store, KEY, sources, client=client)
    assert row == "| IA | clé valide, électroménager commenté ; puis erreur ContractError |"
    assert claude.stored(store, appliances.APPLIANCE_NOTE)["period"] == "2026-11"
    assert "error" in sources.state["ia"]  # said all the same
    next_night()
    row = main._ia(store, KEY, sources, client=client)
    assert row == "| IA | clé valide, aucun autre texte à écrire ; puis erreur ContractError |"
    assert len(client.created) == 1 and client.retrieved == [MODEL]


@pytest.mark.parametrize("name", sorted(claude.FACT_WORDS))
def test_a_plug_named_as_a_word_of_the_facts_does_not_stop_the_analysis(tmp_path, name):
    store = january(tmp_path)
    store.put("shelly", "plugs", "p1", None, {"name": name})
    store.put("shelly", "daily", "p1", "2024-01-05", 900.0)
    assert nightly(store, client=FauxClaude([reponse("Rien.")]), today=date(2024, 2, 10)).endswith("rédigée")
    assert claude.leaks(f"{name} de Paul", store) == 0
    store.put("shelly", "plugs", "p1", None, {"name": f"{name} de Paul"})  # a real name is still refused
    assert claude.leaks(f"{name} de Paul", store) == 1
