"""#365: the strongest privacy promises of the screens, held by tests on the demo rather than by a
reading. What the app says is sent to the AI (web/src/legal.ts, views/settings.ts,
views/insight.ts, README, docs/juridique.md): the month's totals and at most five unusual days,
rooms, sensors and (#717) plugs under a pseudonym, never their names; and (#720) the night after an
unusual day, the facts of that day, at most MAX_DAY_NOTES a month, never a date nor an hour; and (#721)
once a month, the figures of the appliances, each under its pseudonym and its generic type; and (#722)
once a season and once a year, the totals of the review, rooms under their pseudonym; and (#727) once a
month, the facts of the fixed questions, rooms and plugs under their pseudonym."""

import json
import re
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

from collector.daynote import MAX_DAY_NOTES
from collector.insights import MAX_UNUSUAL_DAYS, plug_series
from collector.storage import Store

ROOT = Path(__file__).parent.parent
WORDS = {5: "cinq", 8: "huit"}

TODAY = date(2026, 11, 9)


@pytest.fixture(scope="module")
def sent(tmp_path_factory):
    """Generate the demo, then ask for its analysis with a fake client: what would leave."""
    from collector.demo import generate as demo
    from collector.insights import generate

    path = tmp_path_factory.mktemp("demo")
    demo(path, "demo", today=TODAY)
    store = Store(path, "demo")
    calls = []

    def create(**kw):
        calls.append(kw)
        return SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text="### Bilan\nRien.")])

    client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
    assert generate(store, today=TODAY, force=True, client=client)
    assert calls, "aucun appel à l'IA : le test ne prouverait rien"
    blob = "".join(json.dumps(c["messages"], ensure_ascii=False) + c["system"] for c in calls)
    return store, blob, store.doc("insights")["facts"]


def test_no_room_module_or_home_name_reaches_the_ai(sent):
    store, blob, _facts = sent
    rooms = store.meta["rooms"]
    modules = store.doc("station")["modules"]
    names = [r["name"] for r in rooms] + [m["name"] for m in modules.values()]
    names += [p["name"] for p in store.doc("shelly")["plugs"].values()]  # #717
    assert len(names) >= 8  # the demo's rooms and station modules: the test would prove nothing without them
    for name in names:
        # as typed (the usage « chauffe-eau », in lower case, is a category, not the room's name)
        assert not re.search(rf"\b{re.escape(name)}\b", blob), "un nom de pièce ou de module part chez l'IA"
    for secret in [r["id"] for r in rooms] + [store.meta["home"]["name"]]:
        assert secret not in blob
    assert "Pièce A" in blob and "prise 1" in blob  # pseudonyms instead


def test_only_the_month_totals_and_at_most_five_unusual_days(sent):
    _store, blob, facts = sent
    # no ISO day nor hour anywhere in what is sent
    assert not re.search(r"\d{4}-\d{2}-\d{2}", blob)
    # the only daily values: the unusual days, five at most
    assert len(facts.get("jours_inhabituels", [])) <= MAX_UNUSUAL_DAYS

    def lists(o, path=""):
        if isinstance(o, dict):
            for k, v in o.items():
                yield from lists(v, f"{path}/{k}")
        elif isinstance(o, list):
            yield path, o
            for v in o:
                yield from lists(v, path)

    for path, value in lists(facts):
        # a list of more than five items would be a series (days, hours), not a total; the rooms and
        # (#717) the plugs are one total each, as many as the home has
        assert len(value) <= MAX_UNUSUAL_DAYS or path in ("/pieces", "/prises/prises"), (
            f"série envoyée à l'IA : {path} ({len(value)} éléments)"
        )


def test_the_day_explained_sends_one_day_of_facts_under_pseudonyms(sent):
    """#720: what leaves for « Pourquoi ce jour-là ? » on the demo: no name, no id, no ISO date nor hour,
    no series (a few rooms, a few plugs, never one value per day or per hour)."""
    from claude_factice import FauxClaude, reponse

    from collector import daynote

    store, _blob, _facts = sent
    day = "2026-01-29"  # an unusual day of the demo, outside an absence (tests/test_claude.py)
    store.replace("daynotes", {})
    client = FauxClaude([reponse("Rien.")])
    assert daynote.generate(store, day, client)
    blob = "".join(json.dumps(c["messages"], ensure_ascii=False) + c["system"] for c in client.created)
    rooms = store.meta["rooms"]
    names = [r["name"] for r in rooms] + [p["name"] for p in store.doc("shelly")["plugs"].values()]
    for name in names + [store.meta["home"]["name"]]:
        assert not re.search(rf"\b{re.escape(name)}\b", blob), "un nom part chez l'IA"
    for secret in [r["id"] for r in rooms]:
        assert secret not in blob
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:", blob), "une date ou une heure part chez l'IA"
    facts = store.doc("daynotes")["entries"][day]["facts"]
    sent_facts = json.dumps(facts, ensure_ascii=False)
    assert re.search(r"Pièce [A-Z]", sent_facts)  # pseudonyms instead (the plugs: tests/test_jour_explique.py)
    assert 0 < len(facts["pieces_les_plus_ecartees"]) <= daynote.MAX_ROOMS
    assert len(facts.get("prises", [])) <= len(plug_series(store))  # one value per plug, never a series


def test_the_appliances_send_monthly_figures_under_pseudonyms_and_types(sent):
    """#721: what leaves for « Électroménager commenté » on the demo: no name, no id, no ISO date, one row
    per recognised appliance (never a series), the generic type in place of the name."""
    from claude_factice import FauxClaude, reponse

    from collector import appliances

    store, _blob, _facts = sent
    client = FauxClaude([reponse("Rien.")])
    assert appliances.generate(store, today=TODAY, client=client, force=True)
    blob = "".join(json.dumps(c["messages"], ensure_ascii=False) + c["system"] for c in client.created)
    plugs = [p["name"] for doc in ("shelly", "meross") for p in store.doc(doc)["plugs"].values()]
    assert any(p["name"] for p in store.doc("meross")["plugs"].values())  # #817 B4: the commented plugs' names
    names = [r["name"] for r in store.meta["rooms"]] + plugs
    for name in names + [store.meta["home"]["name"]]:
        assert not re.search(rf"\b{re.escape(name)}\b", blob), "un nom part chez l'IA"
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:", blob), "une date ou une heure part chez l'IA"
    facts = store.doc(appliances.APPLIANCE_NOTE.document)["facts"]
    rows = facts["appareils_a_cycles"] + facts.get("froid", [])  # the demo's fridges are Shelly (#817 M1)
    assert {r["type"] for r in rows} <= {appliances.WASHER, appliances.DRYER, appliances.COLD}
    assert all(re.fullmatch(r"prise \d+", r["appareil"]) for r in rows)
    assert len(rows) <= len(plug_series(store))  # one row per plug, never a series


def test_the_review_sends_period_totals_under_pseudonyms(sent):
    """#722: what leaves for the review of the demo's season and year: no name, no id, no ISO date,
    one row per room (never a series), rooms under their pseudonym."""
    from claude_factice import FauxClaude, reponse

    from collector import review

    store, _blob, _facts = sent
    client = FauxClaude([reponse("Rien.")])
    assert review.generate(store, today=TODAY, client=client)  # the season, then the year the next night
    assert review.generate(store, today=TODAY, client=client)
    assert len(client.created) == 2
    sent_periods = [c["messages"][0]["content"].split("\n", 1)[0] for c in client.created]
    assert "hiver" in sent_periods[0] and "année" in sent_periods[1], sent_periods
    blob = "".join(json.dumps(c["messages"], ensure_ascii=False) + c["system"] for c in client.created)
    names = [r["name"] for r in store.meta["rooms"]] + [p["name"] for p in store.doc("shelly")["plugs"].values()]
    for name in names + [store.meta["home"]["name"]]:
        assert not re.search(rf"\b{re.escape(name)}\b", blob), "un nom part chez l'IA"
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:", blob), "une date ou une heure part chez l'IA"
    for c in client.created:
        facts = json.loads(c["messages"][0]["content"].split(":\n", 1)[1])
        assert all(re.fullmatch(r"Pièce [A-Z]+", p["piece"]) for p in facts["pieces"])
        assert len(facts["pieces"]) <= len(store.meta["rooms"])  # one row per room, never a series


def test_the_questions_send_month_facts_under_pseudonyms(sent):
    """#727: what leaves for the questions of the demo's last month, the night after its analysis: one
    request, no name, no id, no ISO date, rooms and plugs under their pseudonym, never a series."""
    from claude_factice import FauxClaude, reponse

    from collector import questions

    store, _blob, _facts = sent
    store.replace("insights", {"period": "2026-10", "generated": "2026-11-08T04:30:00+00:00", "markdown": "x"})
    client = FauxClaude([reponse("### cout\nRien.")])
    assert questions.generate(store, today=TODAY, client=client)
    (call,) = client.created
    blob = json.dumps(call["messages"], ensure_ascii=False) + call["system"]
    names = [r["name"] for r in store.meta["rooms"]] + [p["name"] for p in store.doc("shelly")["plugs"].values()]
    for name in names + [store.meta["home"]["name"]]:
        assert not re.search(rf"\b{re.escape(name)}\b", blob), "un nom part chez l'IA"
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:", blob), "une date ou une heure part chez l'IA"
    facts = json.loads(call["messages"][0]["content"].split(":\n", 1)[1])
    rooms = [q["faits"]["piece"] for q in facts["questions"] if "piece" in q["faits"]]
    plugs = [p["appareil"] for q in facts["questions"] for p in q["faits"].get("prises", {}).get("prises", [])]
    assert rooms and all(re.fullmatch(r"Pièce [A-Z]+", r) for r in rooms)
    assert plugs and all(re.fullmatch(r"prise \d+", p) for p in plugs)
    assert len(plugs) <= len(plug_series(store))  # one row per plug, never a series


APPLIANCES = "une fois par mois, les chiffres de l'électroménager"
REVIEW = "une fois par hiver (d’octobre à avril) et par année, les totaux du bilan"
QUESTIONS = "une fois par mois, les faits des questions toutes faites"
WEEK = "une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande"
TARIFF = (
    "à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le "
    "nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, "
    "chauffe-eau, appareils à recaler ; jamais l’heure des plages)"
)
ABSENCE = "les jours d’absence du logement sur ces deux semaines"
SETTINGS = (
    "une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et "
    "en journée, nombre de jours d’absence"
)

# Every surface that says what leaves for the AI says the same thing, with the collector's number.
SURFACES = {
    "web/src/legal.ts": "Anthropic (analyse IA",
    "web/src/settings.ts": "platform.claude.com",
    "web/src/views/settings.ts": "'Anthropic (Claude)'",
    "README.md": "Ce qui est envoyé à Anthropic",
    "docs/juridique.md": "**IA** : seuls",
    "CONTRIBUTING.md": "**IA** : seuls",
    "docs/PROJET.md": "- IA : seuls",
}


@pytest.mark.parametrize("path", sorted(SURFACES))
def test_every_surface_promises_what_the_collector_sends(path):
    text = (ROOT / path).read_text(encoding="utf-8")
    i = text.index(SURFACES[path])
    # the sentence about the AI, wrapped lines joined (#721, #722, #727 made the README longer)
    near = " ".join(text[i : i + 2200].split())
    assert f"au plus {WORDS[MAX_UNUSUAL_DAYS]} jours inhabituels" in near, f"{path} : limite des jours envoyés non dite"
    day = f"la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus {WORDS[MAX_DAY_NOTES]} par mois)"
    assert day in near, f"{path} : l'explication d'un jour inhabituel (#720) n'est pas dite"
    appliances = near.replace("\\'", "'")  # the TypeScript sources escape the apostrophe
    assert APPLIANCES in appliances, f"{path} : l'électroménager commenté (#721) n'est pas dit"
    assert REVIEW in near, f"{path} : le bilan de la saison et de l'année (#722) n'est pas dit"
    assert QUESTIONS in near, f"{path} : les questions du mois (#727) ne sont pas dites"
    assert WEEK in near, f"{path} : le mot de la semaine (#793) n'est pas dit"
    assert ABSENCE in near, f"{path} : les jours d'absence du mot de la semaine (#1122) ne sont pas dits"
    assert SETTINGS in near, f"{path} : les réglages proposés (#792) ne sont pas dits"
    assert TARIFF in near, f"{path} : le nouveau tarif expliqué (#794) n'est pas dit"
    assert "pseudonyme" in near, f"{path} : les pseudonymes ne sont pas dits"
    for wrong in ("seuls des totaux mensuels", "seuls des agrégats mensuels", "et les noms des pièces"):
        assert wrong not in near, f"{path} : « {wrong} » promet autre chose que ce qui est envoyé"
