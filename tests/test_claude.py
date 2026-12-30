"""#728: the harness through which every call to Claude goes (collector/claude.py), and the rules that
keep it the only way: the contract of each declared function, the structural guard of the repository,
the guard of the tests and the rules of the review workflow (`revue-agents.yml`).

Every guard is seen red here, not by a reading: a real name in the facts, an invented number, a call
past the cap, an undeclared function, a client built outside the harness, a real client in a test, and
each rule of the workflow broken on a copy of its text. No network: the fake client of
tests/claude_factice.py, the demo data only.
"""

from __future__ import annotations

import ast
import hashlib
import importlib
import json
import logging
import pkgutil
import re
import sys
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest
from claude_factice import FauxClaude, erreur, refus, reponse, tronquee

import collector
from collector import claude, redact
from collector import claude_budget as cb
from collector.budget import DEFAULT_CAPS, METER, CallCapReached
from collector.claude_budget import LEDGER
from collector.insights import ANALYSE, BEDROOMS_ALIAS, compute_facts, generate, nightly
from collector.model import HEATING
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
TODAY = date(2026, 11, 9)  # the demo's day, as tests/test_promesses.py
DEMO_MONTH = "2026-10"
DEMO_UNUSUAL_DAY = "2026-01-29"  # #720: an unusual day of the demo, outside an absence
MARK = "zéphyr-témoin"  # a word of the generated text, looked for where it must not be


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


@pytest.fixture(scope="module")
def demo_dir(tmp_path_factory):
    from collector.demo import generate as demo

    path = tmp_path_factory.mktemp("demo")
    demo(path, "demo", today=TODAY)
    return path


def january(tmp_path) -> Store:
    """A store whose analysis of January 2024 is due (31 days of heating in the « Salon »)."""
    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("100", f"2024-01-{d:02d}", 10000.0)
    store.save({"id": "home-xyz", "name": "Villa Rose"}, [{"id": "100", "name": "Salon", "category": HEATING}])
    return store


# ------------------------------------------------------------------ non-regression of the migration
def test_the_analysis_sends_the_same_request_as_before_the_harness(demo_dir, tmp_path):
    """The request of the analysis of the demo, recorded with the code of before #728
    (tests/fixtures/claude-analyse-demo.json): same facts, same parameters, same system prompt. #1041: the
    demo's tariff records changed, so the four cost and tariff facts of the record were updated by hand; and the two
    tariff columns are named since (off-peak, peak)."""
    import shutil

    shutil.copytree(demo_dir, tmp_path / "d")
    client = FauxClaude([reponse("### Bilan\nRien.")])
    store = Store(tmp_path / "d", "demo")
    # #703: the demo has Meross plugs since; the request was recorded on the demo without them (the
    # Meross plugs in the facts are held by tests/test_analyse_prises.py)
    assert store.meta.pop("has_meross") is True
    store.replace("meross", {})  # #821: the plugs read are those of a document with days, not of the meta
    assert generate(store, today=TODAY, force=True, client=client)
    (kw,) = client.created
    sent = {k: v for k, v in kw.items() if k != "system"}
    sent["system_sha256"] = hashlib.sha256(kw["system"].encode()).hexdigest()
    before = json.loads((ROOT / "tests" / "fixtures" / "claude-analyse-demo.json").read_text(encoding="utf-8"))
    assert sent == before


# ------------------------------------------------------------------ the contract of every declared function
def _import_all() -> None:
    """Every module of the collector, so that every `declare` has run."""
    for info in pkgutil.iter_modules(collector.__path__):
        importlib.import_module(f"collector.{info.name}")


def _copy(demo_dir: Path, path: Path) -> Store:
    import shutil

    shutil.copytree(demo_dir, path)
    return Store(path, "demo")


def _client(text: str) -> FauxClaude:
    return FauxClaude([reponse(text, input_tokens=1000, output_tokens=500)])


def _scenario_analyse(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    facts = compute_facts(Store(demo_dir, "demo"), DEMO_MONTH)
    assert facts["prises"]["prises"]  # #717: the plugs are sent too
    client = _client(f"### Bilan {MARK}\nPièce A : {facts['pieces'][1]['kwh']} kWh, {facts['total_kwh']} kWh en tout.")
    store = _copy(demo_dir, path)
    assert generate(store, today=TODAY, force=True, client=client)
    return store, claude.stored(store, ANALYSE), client


def _scenario_jour_inhabituel(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    from collector import daynote

    facts = daynote.day_facts(Store(demo_dir, "demo"), DEMO_UNUSUAL_DAY)
    assert facts and facts.get("compteur_linky") and facts.get("fenetres_et_boost")
    heat, room = facts["chauffage"], facts["pieces_les_plus_ecartees"][0]
    text = f"{MARK} : {heat['kwh']} kWh pour {heat['attendu_kwh']} attendus ; {room['piece']} à {room['kwh']} kWh."
    client = _client(text)
    store = _copy(demo_dir, path)
    store.replace("daynotes", {})  # the demo's own example aside
    assert daynote.generate(store, DEMO_UNUSUAL_DAY, client)
    return store, claude.stored(store, daynote.DAY_NOTE, DEMO_UNUSUAL_DAY), client


def _scenario_electromenager(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    from collector import appliances

    facts = appliances.appliance_facts(Store(demo_dir, "demo"), DEMO_MONTH)
    # #721: the demo's Meross dryer; its Shelly washer and fridges are left out (#817 M1: Meross only)
    assert facts and facts["appareils_a_cycles"] and "froid" not in facts
    dryer = facts["appareils_a_cycles"][0]
    text = (
        f"{MARK} : {dryer['appareil']} a tourné {dryer['jours_de_fonctionnement']} jours, "
        f"environ {dryer['cout_estime_eur']} €."
    )
    client = _client(text)
    store = _copy(demo_dir, path)
    assert appliances.generate(store, today=TODAY, client=client)
    return store, claude.stored(store, appliances.APPLIANCE_NOTE), client


def _scenario_bilan(key: str):
    """#722: the review of the demo's latest season or year (`latest_periods` of TODAY)."""

    def run(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
        from collector import review

        facts = review.review_facts(Store(demo_dir, "demo"), key)
        assert facts and facts["comparaison"]["evolution_a_climat_egal_pct"] is not None and len(facts["pistes"]) == 3
        track = facts["pistes"][0]
        client = _client(
            f"### En bref {MARK}\n{facts['total_kwh']} kWh, à climat égal "
            f"{facts['comparaison']['evolution_a_climat_egal_pct']} %.\n\n### Trois pistes\n1. {track['piste']} : "
            f"environ {track['eur_economises']} €, {track['kwh_economises']} kWh."
        )
        store = _copy(demo_dir, path)
        fn = {f.name: f for f, _k in review.latest_periods(TODAY)}
        name = "bilan-saison" if key.startswith("saison") else "bilan-annee"
        for _f, k in review.latest_periods(TODAY):  # the other one written already: one review a night
            if k != key:
                store.put("bilan", "entries", k, None, {"period": k, "markdown": "Écrit."})
        assert review.generate(store, today=TODAY, client=client)
        return store, claude.stored(store, fn[name], key), client

    return run


def _scenario_questions(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    """#727: the questions of the demo's last month, the night after its analysis."""
    from collector import questions

    facts = questions.question_facts(Store(demo_dir, "demo"), DEMO_MONTH)
    assert facts and len(facts["questions"]) >= 5
    cost, room = facts["questions"][0]["faits"], facts["questions"][2]["faits"]
    client = _client(
        f"### cout\n{MARK} : environ {cost['cout_energie_estime_eur']} €, {cost['total_kwh']} kWh.\n"
        f"### piece\n{room['piece']} : {room['kwh']} kWh."
    )
    store = _copy(demo_dir, path)
    store.replace("insights", {"period": DEMO_MONTH, "generated": "2026-11-08T04:30:00+00:00", "markdown": "Écrit."})
    assert questions.generate(store, today=TODAY, client=client)
    return store, claude.stored(store, questions.QUESTIONS_IA), client


def _scenario_semaine(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    """#793: the week note; the agent's own loop is in tests/test_agent.py."""
    import os

    from collector import weekly

    os.environ.pop(weekly.ENV_OFF, None)  # restored by the monkeypatch of tests/conftest.py
    facts = weekly.week_facts(Store(demo_dir, "demo"))
    client = _client(f"{MARK} : {facts['chauffage_kwh']} kWh de chauffage.")
    store = _copy(demo_dir, path)
    store.doc(weekly.WEEK_NOTE.document).clear()
    assert weekly.generate(store, client=client)
    return store, claude.stored(store, weekly.WEEK_NOTE), client


def _scenario_programmation(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    """#792: the changes of the schedule of the demo's last month, the night after its analysis."""
    from collector import programmation

    facts, _rooms = programmation.find_tracks(Store(demo_dir, "demo"), DEMO_MONTH)
    track = facts["pistes"][0]
    client = _client(f"### {track['id']}\n{MARK} : {track['piece']}, environ {track['kwh_economises']} kWh.")
    store = _copy(demo_dir, path)
    store.replace("insights", {"period": DEMO_MONTH, "generated": "2026-11-08T04:30:00+00:00", "markdown": "Écrit."})
    assert programmation.generate(store, today=TODAY, client=client)
    return store, claude.stored(store, programmation.PROGRAMMATION), client


def _scenario_tarif(path: Path, demo_dir: Path) -> tuple[Store, dict, FauxClaude]:
    """#794: the new off-peak hours of the demo; the computation is in tests/test_tarif.py."""
    import os

    from collector import tariff

    os.environ.pop(tariff.ENV_OFF, None)  # restored by the monkeypatch of tests/conftest.py
    store = _copy(demo_dir, path)
    store.doc(tariff.TARIFF_NOTE.document).clear()
    facts = tariff.tariff_facts(store, tariff.latest_change(store))
    client = _client(f"{MARK} : environ {facts['ecart_eur']} € par an, {facts['consommation_kwh']} kWh.")
    assert tariff.generate(store, client=client)
    return store, claude.stored(store, tariff.TARIFF_NOTE), client


# One scenario per declared function: how to run it on the demo with the fake client, the text of the
# answer made of numbers of its own facts (and MARK). Returns the store, what was stored, the client. A
# new function without its scenario fails `test_every_declared_function_has_its_contract_scenario`.
SCENARIOS = {
    "analyse": _scenario_analyse,
    "jour-inhabituel": _scenario_jour_inhabituel,
    "electromenager": _scenario_electromenager,
    "bilan-saison": _scenario_bilan("saison-2025-2026"),
    "bilan-annee": _scenario_bilan("annee-2025"),
    "questions": _scenario_questions,
    "semaine": _scenario_semaine,
    "programmation": _scenario_programmation,
    "tarif": _scenario_tarif,
}


def test_every_declared_function_has_its_contract_scenario():
    _import_all()
    assert claude.REGISTRY, "aucune fonction IA déclarée : le test ne prouverait rien"
    assert set(claude.REGISTRY) == set(SCENARIOS)
    for name, fn in claude.REGISTRY.items():
        module = sys.modules[fn.module]
        assert any(v is fn for v in vars(module).values()), f"{name} : déclarée hors de son module"
        assert fn.document and fn.system and fn.intro and "{bad}" in fn.rewrite


@pytest.mark.parametrize("name", sorted(SCENARIOS))
def test_the_contract_holds_for_each_declared_function(name, demo_dir, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    store, record, client = SCENARIOS[name](tmp_path / "s", demo_dir)
    fn = claude.REGISTRY[name]

    # 1. nothing real leaves: every name and id of the demo, read here independently of the harness
    sent = "".join(json.dumps(kw["messages"], ensure_ascii=False) for kw in client.created)
    rooms = store.meta["rooms"]
    modules = store.doc("station")["modules"]
    names = [r["name"] for r in rooms] + [m["name"] for m in modules.values()] + [store.meta["home"]["name"]]
    names += [p["name"] for p in store.doc("shelly")["plugs"].values()]  # #717: the plugs are sent too
    assert len(names) >= 8
    for real in names:
        assert not re.search(rf"(?<!\w){re.escape(real)}(?!\w)", sent), "un nom réel part chez Claude"
    for real in [r["id"] for r in rooms if len(str(r["id"])) >= 4] + [store.meta["home"]["id"]]:
        assert str(real) not in sent
    # 2. every number of the text is in the facts
    assert record["verified"] is True and len(client.created) == 1
    # 3. stored encrypted, the log carries counts only
    store.save(store.meta.get("home", {}), store.meta.get("rooms", []), {})
    assert MARK in json.dumps(Store(tmp_path / "s", "demo").doc(fn.document), ensure_ascii=False)
    for f in (tmp_path / "s").iterdir():
        assert MARK.encode() not in f.read_bytes() and "zéphyr".encode() not in f.read_bytes()
    logged = "\n".join(r.getMessage() for r in caplog.records)
    assert MARK not in logged and not any(n in logged for n in names)
    # 4. the cost is in the document
    u = record["usage"]
    assert u["requests"] == 1 and u["input_tokens"] == 1000 and u["output_tokens"] == 500
    assert u["cost_usd"] == pytest.approx((1000 * 4 + 500 * 20) / 1e6) and u["cost_eur"] > 0
    assert record["model"] == claude.MODEL


# ------------------------------------------------------------------ each guard, seen red
def test_a_real_name_in_the_facts_is_refused_before_leaving(tmp_path):
    store = january(tmp_path)
    facts = compute_facts(store, "2024-01")
    client = FauxClaude()
    claude.ask(ANALYSE, store, facts, client)  # the facts as computed: accepted
    METER.reset({claude.SOURCE: 4})
    for leak in ("Salon", "Villa Rose", "home-xyz"):
        with pytest.raises(claude.ContractError) as caught:
            claude.ask(ANALYSE, store, {**facts, "note": f"dans le {leak}"}, client)
        assert leak not in str(caught.value)  # a count only (public log)
    assert len(client.created) == 1 and METER.calls.get(claude.SOURCE, 0) == 0  # nothing sent, nothing counted


def test_names_of_plugs_modules_and_registered_values_are_refused_too(tmp_path):
    store = january(tmp_path)
    store.set_top("meross", "plugs", {"m0": {"name": "Lave-linge"}})
    store.set_top("shelly", "plugs", {"p0": {"name": "Congélateur"}})
    store.set_top("station", "modules", {"m1": {"name": "Bureau de Zoé", "indoor": True}})
    redact.register("motdepasse-zorglub")
    facts = compute_facts(store, "2024-01")
    for leak in ("Lave-linge", "Congélateur", "Bureau de Zoé", "motdepasse-zorglub", "m1"):
        with pytest.raises(claude.ContractError):
            claude.ask(ANALYSE, store, {**facts, "x": leak}, FauxClaude())


def test_pseudonyms_labels_and_numbers_are_not_names(tmp_path):
    """A room called « Chambres » or « Pièce » is not found in « Chambres (regroupées) » or « Pièce A »,
    and a short numeric id (« 100 ») is a number of the facts, not an id to refuse."""
    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("100", f"2024-01-{d:02d}", 10000.0)
    store.save(
        {"id": "h"},
        [
            {"id": "100", "name": "Chambres", "category": HEATING},
            {"id": "piece-x", "name": "Pièce", "category": HEATING},
        ],
    )
    facts = {**compute_facts(store, "2024-01"), "fenetres_et_boost": {"pieces": [{"piece": BEDROOMS_ALIAS}]}}
    facts["valeur"] = 100
    assert "Pièce A" in json.dumps(facts, ensure_ascii=False)
    client = FauxClaude()
    claude.ask(ANALYSE, store, facts, client)
    assert len(client.created) == 1
    with pytest.raises(claude.ContractError):  # the label is not a blanket pass for the name itself
        claude.ask(ANALYSE, store, {**facts, "x": "les Chambres"}, client)


def test_an_invented_number_is_rewritten_once_then_stored_unverified(tmp_path, caplog):
    store = january(tmp_path)
    client = FauxClaude([reponse("### Bien\n999 kWh."), reponse("### Bien\n998 kWh.")])
    assert generate(store, today=date(2024, 2, 10), client=client)
    assert len(client.created) == 2
    assert "Ces nombres ne figurent pas dans les données : [999.0]" in client.created[1]["messages"][-1]["content"]
    doc = store.doc("insights")
    assert doc["verified"] is False and doc["usage"]["requests"] == 2
    assert "999" not in caplog.text and "998" not in caplog.text  # counts only


@pytest.mark.parametrize("space", [" ", " ", " "])
def test_a_number_with_a_thousands_space_is_read_whole(space):
    """Code review of 03/12, H1: « 9 999 » with a narrow or non-breaking space was skipped (float
    failed on the space left in), so the text passed as verified."""
    assert claude.unknown_numbers(f"9{space}999 kWh", {"total_kwh": 1234}) == [9999.0]
    assert claude.unknown_numbers(f"1{space}234 kWh", {"total_kwh": 1234}) == []


def test_a_line_break_or_a_plain_space_does_not_join_two_numbers():
    """H1: a line break is never a thousands separator, and « 2026 18 » is two numbers, not 202618."""
    assert claude.unknown_numbers("999\n77", {}) == [999.0, 77.0]
    assert claude._numbers("en 2026 18 jours") == [2026.0, 18.0]
    assert claude.unknown_numbers("en 2026 18 jours", {"a": 2026}) == []
    assert claude._numbers("2026 180 jours, 12 345,5 kWh") == [2026.0, 180.0, 12345.5]


def test_a_small_number_with_a_unit_must_be_in_the_facts():
    """#839: 0 to 31 stay allowed bare (a day, a count of tips), never as a measure: a share, an energy, a
    cost, a temperature or a power recomputed by the model is caught, however small."""
    facts = {"chauffage_kwh": 310.0, "chauffage_kwh_annee_precedente": 372.0}
    assert claude.unknown_numbers("Le chauffage a baissé de 17 % (310 kWh contre 372 kWh).", facts) == [17.0]
    for text in ("17\u00a0%", "17 pour cent", "25 kWh", "3 €", "4 euros", "19,5 °C", "20°", "4 W", "6 kVA", "12 Wh"):
        assert claude.unknown_numbers(text, facts) == [float(text.split()[0].rstrip("°").replace(",", "."))], text
    assert claude.unknown_numbers("2 conseils, le 12 janvier, 3 jours, 2 à 4 fois", facts) == []
    assert claude.unknown_numbers("base 18 °C des degrés-jours", facts) == []  # weather.DJU_BASE
    assert claude.unknown_numbers("12 % de plus", {"part_pct": 12}) == []  # in the facts: allowed
    assert claude.unknown_numbers("17 wagons, 3 watts", facts) == [3.0]  # a word is not a unit; watts is


def test_the_per_run_cap_stops_the_call_and_the_rewrite(tmp_path):
    store = january(tmp_path)
    METER.reset({claude.SOURCE: 1})
    client = FauxClaude([reponse("### Bien\n999 kWh.")])
    # the rewrite would be the second call: not made, and the paid first text is kept, unverified (#841)
    assert generate(store, today=date(2024, 2, 10), client=client)
    assert len(client.created) == 1 and claude.SOURCE in METER.capped
    doc = store.doc("insights")
    assert "999 kWh" in doc["markdown"] and doc["verified"] is False and doc["usage"]["requests"] == 1
    METER.reset({claude.SOURCE: 0})
    with pytest.raises(CallCapReached):  # the FIRST request of a function still raises
        generate(store, today=date(2024, 2, 10), force=True, client=client)
    assert len(client.created) == 1


def test_a_budget_cap_on_the_rewrite_keeps_the_paid_text(tmp_path, monkeypatch):
    """#841: the day's cap reached by the first request: the rewrite is not made, the text is stored
    unverified, and the alert still knows the AI was held."""
    monkeypatch.setenv(cb.ENV_DAY, "1")
    LEDGER.open(None)
    store = january(tmp_path)
    client = FauxClaude([reponse("### Bien\n999 kWh.")])
    assert generate(store, today=date(2024, 2, 10), client=client)
    assert len(client.created) == 1 and store.doc("insights")["verified"] is False
    assert "plafond-jour" in LEDGER.blocks()


def test_an_undeclared_function_cannot_call(tmp_path):
    store = january(tmp_path)
    rogue = claude.IAFunction(name="analyse", module=__name__, document="x", system="s", intro="i", rewrite="{bad}")
    client = FauxClaude()
    with pytest.raises(claude.UndeclaredFunction):
        claude.ask(rogue, store, {"a": 1}, client)
    with pytest.raises(claude.UndeclaredFunction):
        claude.store_answer(store, rogue, claude.Answer("t", True, claude.new_usage()))
    assert client.created == []
    with pytest.raises(ValueError):  # and the registry keeps its first declaration
        claude.declare(rogue)


def test_a_refusal_stores_nothing_and_a_cut_answer_is_said(tmp_path, caplog):
    store = january(tmp_path)
    assert not generate(store, today=date(2024, 2, 10), client=FauxClaude([refus()]))
    assert store.doc("insights") == {}
    # #821: the refusal holds for the month (tests/test_ia_nuits.py); asked by hand, it does not
    assert not generate(store, today=date(2024, 2, 11), client=FauxClaude([tronquee()]))
    assert generate(store, today=date(2024, 2, 10), force=True, client=FauxClaude([tronquee()]))
    assert "réponse coupée" in caplog.text and store.doc("insights")["verified"] is True  # as before #728


@pytest.mark.parametrize("name", ["401", "429", "500", "réseau"])
def test_sdk_errors_reach_the_caller_as_they_are(tmp_path, name):
    client = FauxClaude(erreur(name))
    with pytest.raises(type(erreur(name))):
        nightly(january(tmp_path), client=client, today=date(2024, 2, 10))
    assert len(client.created) == 1


def test_the_budget_hooks_of_729_see_every_request(tmp_path, monkeypatch):
    """#729 plugs its caps in `_before_call` (raising prevents the request) and its ledger in
    `_after_call` (the tokens and cost of each request, None for the free key check)."""
    seen = []
    monkeypatch.setattr(claude, "_after_call", lambda name, usage, kind=None: seen.append((name, usage)))
    store = january(tmp_path)
    client = FauxClaude([reponse("### Bien\n999 kWh."), reponse("### Bien\n310 kWh.", input_tokens=100)])
    assert generate(store, today=date(2024, 2, 10), client=client)
    claude.check_key(client)
    assert [n for n, _ in seen] == ["analyse", "analyse", "verification-cle"]
    assert seen[1][1]["input_tokens"] == 100 and seen[1][1]["cost_usd"] > 0 and seen[2][1] is None

    def closed(name):
        raise RuntimeError("budget atteint")

    monkeypatch.setattr(claude, "_before_call", closed)
    with pytest.raises(RuntimeError):
        claude.ask(ANALYSE, store, compute_facts(store, "2024-01"), client)
    with pytest.raises(RuntimeError):
        claude.check_key(client)
    assert len(client.created) == 2 and client.retrieved == [claude.MODEL]  # nothing more sent


def test_the_factory_builds_the_client_without_argument(monkeypatch):
    """Key or federation (D110, #718): the SDK finds the credentials itself; nothing in our code."""
    built = []
    fake_sdk = SimpleNamespace(Anthropic=lambda *a, **kw: built.append((a, kw)) or "client")
    monkeypatch.setitem(sys.modules, "anthropic", fake_sdk)
    assert claude.client() == "client" and built == [((), {})]


def test_a_real_client_in_a_test_fails_it(tmp_path):
    """The autouse guard of conftest.py: whatever builds the real client (the factory, a forgotten
    `client=`), the test fails instead of calling Anthropic."""
    with pytest.raises(pytest.fail.Exception, match="vrai client Anthropic"):
        claude.client()
    with pytest.raises(pytest.fail.Exception, match="vrai client Anthropic"):
        nightly(january(tmp_path), today=date(2024, 2, 10))  # no client given


# ------------------------------------------------------------------ structural guard of the repository
HARNESS = "collector/claude.py"
FAKE = "tests/claude_factice.py"
_RULES = [
    # (what, pattern, files allowed)
    ("import du SDK", re.compile(r"^\s*(?:import\s+anthropic\b|from\s+anthropic\b)", re.M), {HARNESS, FAKE}),
    ("import dynamique du SDK", re.compile(r"(?:__import__|import_module)\(\s*['\"]anthropic"), {HARNESS}),
    ("client construit", re.compile(r"Anthropic\w*\("), {HARNESS}),
    ("adresse de l'API", re.compile(r"api\.anthropic\.com"), {HARNESS, FAKE}),
    ("requête au SDK", re.compile(r"\.(?:messages\.create|models\.retrieve)\s*\("), {HARNESS}),
]


def outside_the_harness(files: dict[str, str]) -> list[str]:
    """`path : rule` for every way to reach Claude written outside the harness."""
    found = []
    for path, text in sorted(files.items()):
        for what, pattern, allowed in _RULES:
            if path not in allowed and pattern.search(text):
                found.append(f"{path} : {what}")
    return found


def _dotted(node: ast.expr) -> str:
    """`a.b.c` of a Name or an Attribute chain, else ""."""
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        head = _dotted(node.value)
        return f"{head}.{node.attr}" if head else ""
    return ""


def _harness_aliases(tree: ast.Module) -> set[str]:
    """#782: every name the harness module goes by in a file (`from . import claude as x`,
    `from collector import claude as x`, `import collector.claude [as x]`), `claude` always."""
    out = {"claude"}
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and (n.module == "collector" or (n.module is None and n.level)):
            out |= {a.asname or a.name for a in n.names if a.name == "claude"}
        elif isinstance(n, ast.Import):
            out |= {a.asname or a.name for a in n.names if a.name == "collector.claude"}
    return out


def undeclared_calls(files: dict[str, str]) -> list[str]:
    """Calls to `claude.ask` (the harness module under whatever name, or `ask` imported from it under
    whatever name) whose function is not a declared function of the calling module."""
    _import_all()
    found = []
    for path, text in sorted(files.items()):
        if not path.startswith("collector/") or path == HARNESS:
            continue
        module = "collector." + Path(path).stem
        tree = ast.parse(text)
        # `ask` imported from the harness, under whatever name
        names = {
            a.asname or a.name
            for n in ast.walk(tree)
            if isinstance(n, ast.ImportFrom) and n.module in ("claude", "collector.claude")
            for a in n.names
            if a.name == "ask"
        }
        modules = _harness_aliases(tree)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            f = node.func
            is_ask = (isinstance(f, ast.Attribute) and f.attr == "ask" and _dotted(f.value) in modules) or (
                isinstance(f, ast.Name) and f.id in names
            )
            if not is_ask:
                continue
            arg = node.args[0] if node.args else None
            fn = getattr(sys.modules.get(module), arg.id, None) if isinstance(arg, ast.Name) else None
            if not (isinstance(fn, claude.IAFunction) and claude.REGISTRY.get(fn.name) is fn and fn.module == module):
                found.append(f"{path}:{node.lineno} : fonction IA non déclarée")
        found += [f"{path}:{n} : harnais pris sans appel direct à claude.ask" for n in _hidden(tree, modules, names)]
    return found


def _hidden(tree: ast.Module, modules: set[str], names: set[str]) -> list[int]:
    """#865 L2: the lines that take the harness module, or its `ask`, other than to call it there: kept
    under another name, handed to `getattr`, or imported by its name in a string."""
    called = {id(n.func) for n in ast.walk(tree) if isinstance(n, ast.Call)}
    # a part of a longer name (`claude` in `claude.MODEL`, `collector` in `collector.claude`)
    parts = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Attribute)}
    lines = []
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and _dotted(n.func).split(".")[-1] in ("import_module", "__import__"):
            text = [a.value for a in n.args if isinstance(a, ast.Constant)]
            if any(isinstance(v, str) and v.split(".")[-1] == "claude" for v in text):
                lines.append(n.lineno)
        elif isinstance(n, ast.Name | ast.Attribute) and isinstance(n.ctx, ast.Load):
            name = _dotted(n)
            module = name in modules and id(n) not in parts
            ask = isinstance(n, ast.Attribute) and n.attr == "ask" and _dotted(n.value) in modules
            if module or ((ask or name in names) and id(n) not in called):
                lines.append(n.lineno)
    return lines


def _python_files() -> dict[str, str]:
    skip = {".git", "node_modules", ".venv", "venv", "__pycache__", ".claude", "dist"}
    out = {}
    for p in ROOT.rglob("*.py"):
        rel = p.relative_to(ROOT)
        if not skip & set(rel.parts):
            out[rel.as_posix()] = p.read_text(encoding="utf-8")
    return out


def test_no_call_to_claude_outside_the_harness():
    files = _python_files()
    assert HARNESS in files and "collector/insights.py" in files  # the scan sees the repository
    assert outside_the_harness(files) == []
    assert undeclared_calls(files) == []


@pytest.mark.parametrize(
    "line",
    [
        "import " + "anthropic",
        "from " + "anthropic import Anthropic",
        "sdk = importlib.import_module('" + "anthropic')",
        "c = anthropic.Anthro" + "pic(api_key=k)",
        "c = AsyncAnthro" + "pic()",
        "url = 'https://api." + "anthropic.com/v1/messages'",
        "r = client.beta.messages" + ".create(model=m)",
        "client.models" + ".retrieve(m)",
    ],
)
def test_the_structural_guard_sees_each_way_around(line):
    assert outside_the_harness({"collector/nouvelle.py": f"x = 1\n{line}\n"}) != []
    assert outside_the_harness({HARNESS: f"{line}\n"}) == []


def test_the_structural_guard_sees_an_undeclared_function():
    rogue = (
        "from . import claude\nROGUE = object()\n\ndef run(store, facts):\n    return claude.ask(ROGUE, store, facts)\n"
    )
    assert undeclared_calls({"collector/insights.py": rogue}) == ["collector/insights.py:5 : fonction IA non déclarée"]
    good = "from . import claude\n\ndef run(store, facts):\n    return claude.ask(ANALYSE, store, facts)\n"
    renamed = "from .claude import ask as demander\nROGUE = 1\n\ndef run(s, f):\n    return demander(ROGUE, s, f)\n"
    assert undeclared_calls({"collector/insights.py": renamed}) == [
        "collector/insights.py:5 : fonction IA non déclarée"
    ]
    assert undeclared_calls({"collector/insights.py": "def ask(x):\n    pass\n\nask(1)\n"}) == []  # another `ask`
    # #782: the harness module under another name
    for imp, call in (
        ("from . import claude as x", "x.ask"),
        ("from collector import claude as ia", "ia.ask"),
        ("import collector.claude as cl", "cl.ask"),
        ("import collector.claude", "collector.claude.ask"),
    ):
        aliased = f"{imp}\nROGUE = 1\n\ndef run(s, f):\n    return {call}(ROGUE, s, f)\n"
        assert undeclared_calls({"collector/insights.py": aliased}) == [
            "collector/insights.py:5 : fonction IA non déclarée"
        ], imp
    # #865 L2: `ask`, or the module, kept under another name before the call
    for way in ("c = claude\n    return c.ask", "f = claude.ask\n    return f", "return getattr(claude, 'ask')"):
        hidden = f"from . import claude\n\ndef run(s, f):\n    {way}(ANALYSE, s, f)\n"
        assert undeclared_calls({"collector/insights.py": hidden}) == [
            "collector/insights.py:4 : harnais pris sans appel direct à claude.ask"
        ], way
    for way in ("importlib.import_module('collector.claude')", "importlib.import_module('.claude', 'collector')"):
        assert undeclared_calls({"collector/insights.py": f"m = {way}\n"}) == [
            "collector/insights.py:1 : harnais pris sans appel direct à claude.ask"
        ], way
    kept = "from .claude import ask\n\ndef run(s, f):\n    g = ask\n    return g(ANALYSE, s, f)\n"
    assert undeclared_calls({"collector/insights.py": kept}) == [
        "collector/insights.py:4 : harnais pris sans appel direct à claude.ask"
    ]
    other = "from . import storage as x\n\ndef run(s):\n    return x.ask(1)\n"
    assert undeclared_calls({"collector/insights.py": other}) == []  # the `ask` of another module
    assert undeclared_calls({"collector/insights.py": good}) == []
    assert undeclared_calls({"collector/meross.py": good}) != []  # declared, but by another module


# ------------------------------------------------------------------ the review agents (revue-agents.yml)
WF = ROOT / ".github" / "workflows"
ACTION = "anthropics/claude-code-action@"
MAX_TURNS = 80  # the current bound; raising it is a decision, so it changes this test too


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip())


def _code(text: str) -> list[str]:
    return [line for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]


def _block(lines: list[str], i: int) -> list[str]:
    """The lines under lines[i], more indented than it."""
    out = []
    for line in lines[i + 1 :]:
        if _indent(line) <= _indent(lines[i]):
            break
        out.append(line)
    return out


def _job(lines: list[str], name: str) -> list[str]:
    jobs = lines.index("jobs:")
    i = next(k for k in range(jobs + 1, len(lines)) if lines[k] == f"  {name}:")
    return _block(lines, i)


def _steps(job: list[str]) -> tuple[list[str], list[list[str]]]:
    """(the job's lines before `steps:`, every step as its lines)."""
    i = next(k for k, line in enumerate(job) if line.strip() == "steps:")
    steps: list[list[str]] = []
    for line in _block(job, i):
        if line.lstrip().startswith("- ") and _indent(line) == _indent(job[i]) + 2:
            steps.append([])
        steps[-1].append(line)
    return job[:i], steps


def review_rules(text: str) -> list[str]:
    """What breaks the rules of the review workflow: the key on the action step alone, the validator
    copied out of the checkout before the agent runs, a read-only token, a bounded number of turns."""
    lines = _code(text)
    bad = []
    head, steps = _steps(_job(lines, "revue"))
    actions = [k for k, s in enumerate(steps) if any(f"uses: {ACTION}" in line for line in s)]
    if len(actions) != 1:
        return ["une seule étape de l'action d'agent attendue"]
    a = actions[0]
    action = "\n".join(steps[a])
    # 1. the key: given to the action step alone (the job only tests that it exists)
    key_lines = [line.strip() for line in lines if "secrets.ANTHROPIC_API_KEY" in line]
    allowed = {"HAS_KEY: ${{ secrets.ANTHROPIC_API_KEY != '' }}", "anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}"}
    if any(k not in allowed for k in key_lines) or "anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}" not in action:
        bad.append("la clé est donnée ailleurs qu'à l'étape de l'action")
    if len(re.findall(r"\bsecrets\.", "\n".join(lines))) != len(key_lines):
        bad.append("un autre secret est lu par le workflow")
    # 2. the validator: copied out of the checkout before the agent, run from there after it
    copied = [
        k for k, s in enumerate(steps) if 'cp scripts/revue_issues.py "$RUNNER_TEMP/revue_issues.py"' in "\n".join(s)
    ]
    if not copied or copied[0] > a:
        bad.append("le validateur n'est pas copié hors de la copie de travail avant l'agent")
    after = "\n".join("\n".join(s) for s in steps[a + 1 :])
    if 'python3 -I "$RUNNER_TEMP/revue_issues.py"' not in after or re.search(r"\bscripts/|\bnpm |\bnode ", after):
        bad.append("après l'agent, du code de la copie de travail est exécuté")
    # 2 bis. #841: no package is installed, and none of its scripts runs, on the machine that gets the key
    if re.search(r"\b(npm|npx|pip|uv)\b|actions/setup-", "\n".join("\n".join(s) for s in steps)):
        bad.append("un paquet est installé dans le job qui reçoit la clé")
    # 3. a read-only token
    perms = []
    for k, line in enumerate(head):
        if line.strip() == "permissions:":
            perms += [p.strip() for p in _block(head, k)]
    if "permissions: {}" not in lines or perms != ["contents: read"]:
        bad.append("le jeton de l'agent n'est pas en lecture seule")
    if "github_token: ${{ github.token }}" not in action:
        bad.append("l'action reçoit un autre jeton que celui du job")
    checkouts = ["\n".join(s) for s in steps if any("uses: actions/checkout@" in line for line in s)]
    if not checkouts or any("persist-credentials: false" not in c for c in checkouts):
        bad.append("la copie de travail garde les identifiants")
    # 4. a bounded agent
    turns = re.search(r"--max-turns (\d+)", action)
    if not turns or not 1 <= int(turns.group(1)) <= MAX_TURNS:
        bad.append(f"--max-turns absent ou au-delà de {MAX_TURNS}")
    tools = re.search(r'--allowedTools "([^"]*)"', action)
    allowed_tools = [t.strip() for t in tools.group(1).split(",")] if tools else []
    # #841: no shell at all: `git log --output=<file>` writes any file, a hook included
    if not tools or any(t.startswith("Bash") for t in allowed_tools):
        bad.append("l'agent a un terminal")
    # #841: one file to write, named: an Edit rule bounds every tool that writes
    writers = [t for t in allowed_tools if re.match(r"(Write|Edit|MultiEdit|NotebookEdit)\b", t)]
    if writers != ["Edit(revue-constats.json)"]:
        bad.append(f"l'agent peut écrire autre chose que ses constats : {writers}")
    # without a shell, the diff to review must be on disk before the agent starts
    before = "\n".join("\n".join(s) for s in steps[:a])
    if 'git diff "$BASE..HEAD" > revue-diff.patch' not in before:
        bad.append("le diff à relire n'est pas écrit avant l'agent")
    return bad


def test_the_review_workflow_keeps_its_rules():
    assert review_rules((WF / "revue-agents.yml").read_text(encoding="utf-8")) == []


def _broken(old: str, new: str) -> str:
    text = (WF / "revue-agents.yml").read_text(encoding="utf-8")
    assert old in text, "le motif à casser n'existe plus : mettre à jour ce test"
    return text.replace(old, new, 1)


@pytest.mark.parametrize(
    "old,new",
    [
        # the key given to the whole job
        (
            "      HAS_KEY: ${{ secrets.ANTHROPIC_API_KEY != '' }}",
            "      ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}",
        ),
        # another secret read
        ("          github_token: ${{ github.token }}", "          github_token: ${{ secrets.PAT }}"),
        # the validator run from the checkout the agent could write in
        ('python3 -I "$RUNNER_TEMP/revue_issues.py"', "python3 scripts/revue_issues.py"),
        # the copy removed
        ('run: cp scripts/revue_issues.py "$RUNNER_TEMP/revue_issues.py"', "run: true"),
        # a write token
        ("    permissions:\n      contents: read\n    env:", "    permissions:\n      contents: write\n    env:"),
        ("permissions: {}", "permissions: write-all"),
        (
            "persist-credentials: false\n      - name: Captures",
            "persist-credentials: true\n      - name: Captures",
        ),
        # a package installed beside the key
        ("      - name: Consigne\n", "      - run: npm ci\n      - name: Consigne\n"),
        # an unbounded agent
        ("--max-turns 80", "--max-turns 500"),
        ("            --max-turns 80\n", ""),
        ('--allowedTools "Read,', '--allowedTools "Bash,Read,'),
        ("Edit(revue-constats.json)", "Edit(revue-constats.json),Bash(git log:*)"),
        ("Edit(revue-constats.json)", "Write"),
        ("Edit(revue-constats.json)", "Edit(revue-constats.json),Write"),
        ('git diff "$BASE..HEAD" > revue-diff.patch', "true"),
    ],
)
def test_each_rule_of_the_review_workflow_is_seen_red(old, new):
    assert review_rules(_broken(old, new)) != []


def test_the_key_reaches_claude_through_two_workflows_only():
    """The collection (collect.yml, the step that runs the collector) and the review agent: no other
    workflow reads ANTHROPIC_API_KEY."""
    readers = {p.name for p in WF.glob("*.yml") if "secrets.ANTHROPIC_API_KEY" in p.read_text(encoding="utf-8")}
    assert readers == {"collect.yml", "revue-agents.yml"}
    lines = _code((WF / "collect.yml").read_text(encoding="utf-8"))
    _head, steps = _steps(_job(lines, "collect"))
    holders = ["\n".join(s) for s in steps if any("secrets.ANTHROPIC_API_KEY" in line for line in s)]
    assert len(holders) == 1 and "python -m collector" in holders[0]
    assert sum("secrets.ANTHROPIC_API_KEY" in line for line in lines) == 1  # not in the job's env
