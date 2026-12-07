"""#721: the appliances commented once a month (collector/appliances.py).

The code computes: days of operation of the washing machine and the dryer (a plug gives one reading a
day: a « cycle » is a day of operation), kWh per day of operation, cost at the flat price of the
contract, saving if everything ran off-peak; the fridge's trend over 30 days against the 90 before, at
comparable outdoor temperature. Claude only comments, through the harness (#728), with the fake client:
no network. Names and values are fictitious.
"""

from __future__ import annotations

import json
from datetime import date, timedelta

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import appliances, claude
from collector.appliances import (
    COLD,
    COLD_DRIFT_PCT,
    DRYER,
    RUN_DAY_MIN_WH,
    WASHER,
    appliance_facts,
    appliance_kind,
    generate,
    meta_flag,
)
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import _price_at, nightly
from collector.model import HEATING
from collector.storage import Store

TODAY = date(2026, 12, 6)
NOV = [f"2026-11-{d:02d}" for d in range(1, 31)]
# The contract of the demo (S-12.1): HP/HC from October 2023, prices from the bundled CRE file.
CONTRACT = [{"from": "2023-10-01", "offer": "edf-trv-hphc", "kva": 12}]


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def _days(last: str, n: int) -> list[str]:
    end = date.fromisoformat(last)
    return [(end - timedelta(days=i)).isoformat() for i in range(n)][::-1]


def home(tmp_path, *, fridge_recent=1200.0, fridge_ref=1000.0, t_recent=6.0, t_ref=10.0, contract=CONTRACT) -> Store:
    """A made-up home, November 2026, Meross only:
    - m0 « Lave-linge de Zoé »: 1 500 Wh on 10 days, 99 Wh (standby, under the threshold) on 15, offline
      the other 5 (absent, never 0);
    - m1 « Sèche-linge »: 2 400 Wh exactly on 4 days, nothing else;
    - m2 « Frigo du cellier »: `fridge_ref` Wh a day the 90 days before the last 30, `fridge_recent` the
      last 30, the outdoor mean `t_ref` then `t_recent` °C;
    - m3 « Box fictive »: not an appliance the comment knows (no request for it).
    """
    store = Store(tmp_path, "pw")
    for d in NOV:
        store.merge("100", d, 5000.0)
    plugs = {"m0": "Lave-linge de Zoé", "m1": "Sèche-linge", "m2": "Frigo du cellier", "m3": "Box fictive"}
    for key, name in plugs.items():
        store.put("meross", "plugs", key, None, {"name": name})
    for i, d in enumerate(NOV):
        if i < 10:
            store.put("meross", "daily", "m0", d, 1500.0)
        elif i < 25:
            store.put("meross", "daily", "m0", d, RUN_DAY_MIN_WH - 1)
        if i % 7 == 0:
            store.put("meross", "daily", "m1", d, 2400.0)
        store.put("meross", "daily", "m3", d, 300.0)
    for d in _days("2026-11-30", 120):
        recent = d >= "2026-11-01"
        store.put("meross", "daily", "m2", d, fridge_recent if recent else fridge_ref)
        t = t_recent if recent else t_ref
        store.put("weather", "outdoor", d, None, [t - 3, t + 3, t])
    extra = {"has_meross": True, **({"contract": contract} if contract else {})}
    store.save(
        {"id": "home-fictif", "name": "Villa Rose"}, [{"id": "100", "name": "Salon", "category": HEATING}], extra
    )
    return store


def flat(day: str) -> tuple[float, float]:
    _fixed, hc, hp = _price_at(CONTRACT, day)
    return (16 * hp + 8 * hc) / 24, hc


# ------------------------------------------------------------------ the type, read on the name
@pytest.mark.parametrize(
    "name,kind",
    [
        ("Lave-linge", WASHER),
        ("lave linge cave", WASHER),
        ("Machine à laver", WASHER),
        ("Lave-linge séchant", WASHER),  # the first that matches
        ("SÈCHE-LINGE", DRYER),
        ("Séchoir", DRYER),
        ("Réfrigérateur", COLD),
        ("Frigo du cellier", COLD),
        ("Congélateur coffre", COLD),
        ("Box TV", None),
        ("Appareil 1", None),
        ("", None),
    ],
)
def test_the_type_is_read_on_fixed_words_of_the_name(name, kind):
    assert appliance_kind(name) == kind


# ------------------------------------------------------------------ the washing machine and the dryer
def test_a_day_of_operation_is_a_day_at_or_over_the_threshold(tmp_path):
    facts = appliance_facts(home(tmp_path), "2026-11")
    washer, dryer = facts["appareils_a_cycles"]
    assert washer["appareil"] == "prise 1" and washer["type"] == WASHER
    assert washer["jours_mesures"] == 25  # the 5 offline days are absent, never 0
    assert washer["jours_de_fonctionnement"] == 10  # the 15 days at 99 Wh are standby
    assert washer["kwh_mois"] == round((10 * 1500 + 15 * 99) / 1000, 1)
    assert washer["kwh_jours_de_fonctionnement"] == 15.0
    assert washer["kwh_par_jour_de_fonctionnement"] == 1.5
    assert (
        dryer["type"] == DRYER
        and dryer["jours_de_fonctionnement"] == 5
        and dryer["kwh_par_jour_de_fonctionnement"] == 2.4
    )
    assert "plusieurs cycles" in facts["jour_de_fonctionnement"] and "0,1 kWh" in facts["jour_de_fonctionnement"]


def test_the_cost_is_the_flat_price_of_each_day_and_the_saving_the_off_peak_one(tmp_path):
    facts = appliance_facts(home(tmp_path), "2026-11")
    washer = facts["appareils_a_cycles"][0]
    run = NOV[:10]
    cost = sum(1.5 * flat(d)[0] for d in run)
    saved = sum(1.5 * (flat(d)[0] - flat(d)[1]) for d in run)
    assert saved > 0
    assert washer["cout_estime_eur"] == round(cost, 2)
    assert washer["cout_par_jour_de_fonctionnement_eur"] == round(cost / 10, 2)
    assert washer["economie_si_tout_en_heures_creuses_eur"] == round(saved, 2)
    _fixed, hc, hp = _price_at(CONTRACT, "2026-11-30")
    assert facts["prix_kwh_heures_creuses_eur"] == round(hc, 4) and facts["prix_kwh_heures_pleines_eur"] == round(hp, 4)
    assert "16 h pleines, 8 h creuses" in facts["hypothese_cout"]


def test_without_a_contract_no_cost_and_with_base_no_saving(tmp_path):
    facts = appliance_facts(home(tmp_path / "a", contract=None), "2026-11")
    assert not any(k.startswith(("cout", "economie")) for k in facts["appareils_a_cycles"][0])
    assert "hypothese_cout" not in facts
    base = [{"from": "2022-01-01", "offer": "edf-trv-base", "kva": 12}]
    facts = appliance_facts(home(tmp_path / "b", contract=base), "2026-11")
    washer = facts["appareils_a_cycles"][0]
    assert washer["cout_estime_eur"] > 0 and "economie_si_tout_en_heures_creuses_eur" not in washer
    assert "prix_kwh_eur" in facts and "hypothese_heures_creuses" not in facts


def test_a_day_without_a_known_price_leaves_the_cost_out_rather_than_part_of_it(tmp_path, monkeypatch):
    real = appliances._price_at
    monkeypatch.setattr(appliances, "_price_at", lambda c, d: None if d == NOV[3] else real(c, d))
    washer = appliance_facts(home(tmp_path), "2026-11")["appareils_a_cycles"][0]
    assert washer["jours_de_fonctionnement"] == 10 and "cout_estime_eur" not in washer


# ------------------------------------------------------------------ the fridge
def test_a_rise_over_the_threshold_in_a_colder_month_is_a_drift(tmp_path):
    cold = appliance_facts(home(tmp_path), "2026-11")["froid"][0]
    assert cold["appareil"] == "prise 3" and cold["type"] == COLD
    assert cold["kwh_par_jour_30_derniers_jours"] == 1.2 and cold["kwh_par_jour_90_jours_precedents"] == 1.0
    assert cold["jours_mesures_30_derniers_jours"] == 30 and cold["jours_mesures_90_jours_precedents"] == 90
    assert cold["evolution_pct"] == 20
    assert cold["temperature_exterieure_30_derniers_jours"] == 6.0
    assert cold["temperature_exterieure_90_jours_precedents"] == 10.0
    assert cold["derive_au_dela_du_seuil"] is True


@pytest.mark.parametrize(
    "recent,t_recent,drift",
    [
        (1000 * (1 + COLD_DRIFT_PCT / 100), 10.0, True),  # the threshold itself, same climate
        (1140.0, 6.0, False),  # +14 %: under the threshold
        (1200.0, 12.0, True),  # 2 °C warmer: still comparable
        (1200.0, 12.5, False),  # 2,5 °C warmer: the warmth may explain it
    ],
)
def test_the_drift_needs_the_threshold_at_comparable_climate(tmp_path, recent, t_recent, drift):
    cold = appliance_facts(home(tmp_path, fridge_recent=recent, t_recent=t_recent), "2026-11")["froid"][0]
    assert cold["derive_au_dela_du_seuil"] is drift


def test_too_few_days_or_no_temperature_is_not_judged(tmp_path):
    store = home(tmp_path)
    daily = store.doc("meross")["daily"]["m2"]
    for d in [d for d in daily if d < "2026-11-01"][:70]:  # 20 days of reference left, under 30
        del daily[d]
    cold = appliance_facts(store, "2026-11")["froid"][0]
    assert "derive_au_dela_du_seuil" not in cold and "trop peu" in cold["tendance"]
    store = home(tmp_path / "b")
    store.replace("weather", {})
    cold = appliance_facts(store, "2026-11")["froid"][0]
    assert "derive_au_dela_du_seuil" not in cold and "température" in cold["tendance"] and cold["evolution_pct"] == 20


# ------------------------------------------------------------------ what leaves, and when
def test_no_recognised_appliance_no_request(tmp_path):
    store = home(tmp_path)
    for key in ("m0", "m1", "m2"):
        store.doc("meross")["plugs"][key]["name"] = f"Appareil {key}"
    client = FauxClaude()
    assert appliance_facts(store, "2026-11") is None
    assert not generate(store, today=TODAY, client=client) and client.created == []


def test_the_type_is_sent_only_while_send_kind(tmp_path, monkeypatch):
    monkeypatch.setattr(appliances, "SEND_KIND", False)
    facts = appliance_facts(home(tmp_path), "2026-11")
    sent = json.dumps(facts, ensure_ascii=False)
    assert "lave-linge" not in sent and "réfrigérateur" not in sent and '"type"' not in sent
    assert [r["appareil"] for r in facts["appareils_a_cycles"]] == ["prise 1", "prise 2"]


def text_of(facts: dict) -> str:
    w, c = facts["appareils_a_cycles"][0], facts["froid"][0]
    return (
        f"{w['appareil']} ({w['type']}) a tourné {w['jours_de_fonctionnement']} jours, environ "
        f"{w['cout_estime_eur']} € ; en heures creuses, {w['economie_si_tout_en_heures_creuses_eur']} € de moins. "
        f"{c['appareil']} est passée à {c['kwh_par_jour_30_derniers_jours']} kWh par jour, "
        f"{c['evolution_pct']} % de plus."
    )


def test_once_a_month_names_restored_pseudonyms_sent(tmp_path):
    store = home(tmp_path)
    facts = appliance_facts(store, "2026-11")
    client = FauxClaude([reponse(text_of(facts))])
    assert generate(store, today=TODAY, client=client)
    (kw,) = client.created
    sent = json.dumps(kw["messages"], ensure_ascii=False)
    for real in ("Lave-linge de Zoé", "Sèche-linge", "Frigo du cellier", "Villa Rose", "Salon", "home-fictif"):
        assert real not in sent
    assert "prise 1" in sent and WASHER in sent  # the pseudonym and the generic type (SEND_KIND)
    doc = claude.stored(store, appliances.APPLIANCE_NOTE)
    assert doc["period"] == "2026-11" and doc["verified"] is True and doc["facts"] == facts
    assert doc["markdown"].startswith("Lave-linge de Zoé (lave-linge) a tourné 10 jours")
    assert "Frigo du cellier est passée à 1.2 kWh" in doc["markdown"]
    assert doc["pseudonyms"]["prise 3"] == "Frigo du cellier"
    assert meta_flag(store) == {"has_appliance_note": True}
    # the same month again: no request
    assert not generate(store, today=TODAY + timedelta(days=1), client=client) and len(client.created) == 1


def test_a_real_name_in_the_facts_is_refused_before_leaving(tmp_path):
    store = home(tmp_path)
    facts = appliance_facts(store, "2026-11")
    facts["froid"][0]["note"] = "Frigo du cellier"
    client = FauxClaude()
    with pytest.raises(claude.ContractError):
        claude.ask(appliances.APPLIANCE_NOTE, store, facts, client)
    assert client.created == []


def test_an_invented_number_is_rewritten_and_a_refusal_stores_nothing(tmp_path):
    store = home(tmp_path)
    assert not generate(store, today=TODAY, client=FauxClaude([refus()]))
    assert claude.stored(store, appliances.APPLIANCE_NOTE) == {} and meta_flag(store) == {}
    facts = appliance_facts(store, "2026-11")
    client = FauxClaude([reponse("prise 1 : 777 € par an."), reponse(text_of(facts))])
    assert generate(store, today=TODAY, client=client)
    assert len(client.created) == 2 and "[777.0]" in client.created[1]["messages"][-1]["content"]
    assert claude.stored(store, appliances.APPLIANCE_NOTE)["usage"]["requests"] == 2


def test_the_night_comments_the_month_with_the_analysis_within_the_cap(tmp_path):
    """The first night of a month, the analysis and the appliances may each ask for a rewrite: 4
    requests, under MAX_CALLS_IA (6), and an unusual day the same night still has its two."""
    store = home(tmp_path)
    facts = appliance_facts(store, "2026-11")
    client = FauxClaude([reponse("999 kWh."), reponse("Rien."), reponse("888 €."), reponse(text_of(facts))])
    assert nightly(store, client, today=TODAY) == "clé valide, analyse du mois rédigée, électroménager commenté"
    assert len(client.created) == 4 and METER.calls[claude.SOURCE] == 4 <= DEFAULT_CAPS[claude.SOURCE] - 2
    assert claude.stored(store, appliances.APPLIANCE_NOTE)["period"] == "2026-11"
