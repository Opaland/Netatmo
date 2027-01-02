"""#353: the named demo fixtures of the end-to-end tests (collector/fixtures.py)."""

import re
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from collector.__main__ import main
from collector.fixtures import FIXTURES, PASSPHRASE, PINNED, build
from collector.reglages import to_renew
from collector.storage import Store

ROOT = Path(__file__).resolve().parents[1]


def test_chaque_fixture_se_construit_et_garde_ses_cas_limites(tmp_path):
    names = build(tmp_path)
    assert names == list(FIXTURES)

    def store(name):
        return Store(tmp_path / name, PASSPHRASE)

    meta = {n: store(n).meta for n in names}
    today = datetime.now(ZoneInfo("Europe/Paris")).date()
    # trimmed histories: the first day moves, empty years disappear
    assert meta["quelques-jours"]["first_day"] >= (today - timedelta(days=13)).isoformat()
    assert meta["quelques-jours"]["years"][0] >= today.year - 1
    assert meta["une-annee"]["first_day"] >= (today - timedelta(days=366)).isoformat()
    assert meta["annee-incomplete"]["first_day"].endswith("-07-01")
    assert meta["annee-incomplete"]["contract"][0]["from"] == meta["annee-incomplete"]["first_day"]
    # devices and documents removed
    assert all(r["id"] != "r-ce" for r in meta["sans-chauffe-eau"]["rooms"])
    assert meta["sans-station"]["has_station"] is False
    assert not (tmp_path / "sans-station" / "station.enc.json").exists()
    assert "contract" not in meta["sans-prix"] and meta["sans-prix"]["has_tariffs"] is False
    assert list(store("station-sans-module").doc("station")["modules"]) == ["m0"]
    assert store("module-nom-different").doc("station")["modules"]["m2"]["name"] == "Chambre de Léa"
    # 41 days lost at Intuis, every room; Linky kept them
    s = store("trou-41-jours")
    gap = [(PINNED["trou-41-jours"] - timedelta(days=d)).isoformat() for d in range(14, 56)]
    lost = gap[1:]  # [today-55, today-14[
    for d in lost:
        assert all(d not in days for days in s.doc(d[:4]).get("daily", {}).values())
    assert any(d in s.doc("linky").get("daily", {}) for d in lost)
    # the office switched off: 0 Wh, no temperature
    s = store("piece-coupee")
    recent = (today - timedelta(days=3)).isoformat()
    assert s.doc(recent[:4])["daily"]["r-bureau"].get(recent) == 0.0
    assert recent not in s.doc(recent[:4]).get("temps", {}).get("r-bureau", {})
    # null values where the documents allow them
    s = store("valeurs-nulles")
    temps = s.doc(recent[:4])["temps"]["r-salon"]
    assert temps[recent][1] is None
    # a fuller account than the demo (smoke test on real data): ten heated rooms, ids made of
    # digits with their measures, a failed source whose message holds a word without a space
    s = store("compte-charge")
    heated = [r for r in meta["compte-charge"]["rooms"] if r["category"] == "heating"]
    assert len(heated) == 10 and "3180040000" in {r["id"] for r in heated}
    assert s.doc(recent[:4])["temps"]["3180040000"] == s.doc(recent[:4])["temps"]["r-ch1"]
    assert "therm_setpoint_end_time" in meta["compte-charge"]["sources"]["intuis"]["message"]
    assert "home-assistant" in meta["compte-charge"]["sources"]
    # #750: a refused key and a consent expiring within 30 days, the rule of the issue and of the app
    assert to_renew(meta["compte-charge"]["sources"], today) == ["ia", "linky"]
    assert to_renew(meta["prises-meross"]["sources"], today) == []
    # what ⚙ Sources names: a long label without a space, a radiator silent, long clamp names
    assert all(" " not in st["label"].split(" (")[0] for st in meta["compte-charge"]["stopped_rooms"])
    assert meta["compte-charge"]["stopped_rooms"]
    reach = s.doc("devices")["reach"]
    assert any(days.get((today - timedelta(days=1)).isoformat()) == 0 for days in reach.values())
    assert s.doc("shelly")["plugs"]["p4c0"]["name"].startswith("Compteur_à_pinces")
    # #570: the shape of the real gaps (dates only): the water heater missing all of 2024, every
    # room 41 days in 2023 while Linky started later, a room stopped since July 2025, one added
    s = store("trous-reels")
    assert not s.doc("2024")["daily"].get("r-ce")
    assert s.doc("2025")["daily"]["r-ce"].get("2025-01-11") is None
    assert s.doc("2025")["daily"]["r-ce"].get("2025-01-12") is not None
    assert not any("2023-10-01" in days for days in s.doc("2023")["daily"].values())
    assert min(s.doc("linky")["daily"]) == "2023-11-20"
    assert "2024-03-13" in s.doc("linky")["daily"]
    assert not any("2024-03-13" in days for days in s.doc("2024")["daily"].values())
    assert max(s.doc("2025")["daily"]["r-cuisine"]) == "2025-06-15"
    assert min(s.doc("2025")["daily"]["r-bureau"]) == "2025-10-20"
    assert meta["trous-reels"]["stopped_rooms"] == [
        {"room": "r-cuisine", "from": "2025-06-16", "reason": "retires", "label": ""}
    ]
    # #702: made-up Meross plugs, flag set, the current day left out, a gap never written as 0
    s = store("prises-meross")
    assert meta["prises-meross"]["has_meross"] is True
    # #703: the demo has Meross plugs, so every fixture made from it too, but the two without any
    without_meross = {"shelly-seul", "sans-prise"}
    assert all(m.get("has_meross") is True for n, m in meta.items() if n not in without_meross)
    for name in without_meross:
        assert "has_meross" not in meta[name] and "meross" not in meta[name]["sources"]
        assert not (tmp_path / name / "meross.enc.json").exists()
    assert meta["shelly-seul"]["has_shelly"] is True
    # #770: the state of the Meross source as the collection writes it (a success, counts only)
    st = meta["prises-meross"]["sources"]["meross"]
    assert st["ok"] and st["note"].startswith("3 prises, 2 en ligne") and "error" not in st
    assert len(st["credential"]) == 12 and "fixture" not in str(st)
    # the household's case (Meross alone) and a home without any plug: no Shelly anywhere
    for name in ("meross-seul", "sans-prise"):
        assert "has_shelly" not in meta[name] and "shelly" not in meta[name]["sources"]
        assert not (tmp_path / name / "shelly.enc.json").exists()
    assert meta["meross-seul"]["has_meross"] is True and "meross" in meta["meross-seul"]["sources"]
    assert "meross" not in meta["sans-prise"]["sources"] and meta["prises-meross"]["has_shelly"] is True
    daily = s.doc("meross")["daily"]
    assert sorted(s.doc("meross")["plugs"]) == ["m0", "m1", "m2"] and "m2" not in daily
    assert today.isoformat() not in daily["m0"] and len(daily["m0"]) == 60
    assert (today - timedelta(days=11)).isoformat() not in daily["m1"] and all(v > 0 for v in daily["m1"].values())
    # #729: the AI held by the breaker (a burst of checks), the ledger kept; only this fixture has one
    budget = meta["ia-bloquee"]["ia_budget"]
    assert budget["breaker"]["reason"] == "rafale-heure" and budget["alerts"]
    assert sum(m["cost_usd"] for m in budget["months"].values()) == 0.42
    assert not any("ia_budget" in m for n, m in meta.items() if n != "ia-bloquee")
    # #720: yesterday unusual and explained (the living room's 15 kWh over), the demo's own day kept
    notes = store("jour-explique-hier").doc("daynotes")["entries"]
    yesterday = (PINNED["jour-explique-hier"] - timedelta(days=1)).isoformat()  # #1249
    assert meta["jour-explique-hier"]["has_day_notes"] is True and len(notes) == 2
    assert notes[yesterday]["markdown"].startswith("Le chauffage a pris") and "Salon" in notes[yesterday]["markdown"]
    assert notes[yesterday]["facts"]["chauffage"]["ecart_kwh"] > 10 and "Pièce A" not in notes[yesterday]["markdown"]
    # #721: the household's case (Meross alone) with typed appliances, commented for the last month by
    # the collector's own path; only this fixture has the note
    note = store("electromenager-commente").doc("electromenager")
    assert (
        meta["electromenager-commente"]["has_appliance_note"] is True
        and "has_shelly" not in meta["electromenager-commente"]
    )
    assert not any(m.get("has_appliance_note") for n, m in meta.items() if n != "electromenager-commente")
    last = (today.replace(day=1) - timedelta(days=1)).isoformat()
    assert note["period"] == last[:7] and note["verified"] is True and "Lave-linge a tourné" in note["markdown"]
    washer, dryer = note["facts"]["appareils_a_cycles"]
    assert washer["type"] == "lave-linge" and washer["jours_de_fonctionnement"] >= 8 and washer["jours_mesures"] > 20
    assert dryer["type"] == "sèche-linge" and dryer["kwh_par_jour_de_fonctionnement"] == 2.6
    (fridge,) = note["facts"]["froid"]
    assert fridge["evolution_pct"] >= 15 and "prise 3" not in note["markdown"]
    # #722: the reviews of the latest season and year, written by the collector's own path; only this
    # fixture has them, and every number of each text is a number of its facts (pseudonyms put back)
    from collector import claude, review
    from collector.review import HEADINGS, latest_periods

    reviews = store("bilan-redige").doc("bilan")["entries"]
    assert meta["bilan-redige"]["has_bilan"] is True
    assert not any(m.get("has_bilan") for n, m in meta.items() if n != "bilan-redige")
    assert sorted(reviews) == sorted(key for _fn, key in latest_periods(PINNED["bilan-redige"]))
    for entry in reviews.values():
        text = entry["markdown"]
        for alias, name in entry["pseudonyms"].items():
            text = text.replace(name, alias)
        assert entry["verified"] is True and claude.unknown_numbers(text, entry["facts"]) == []
        assert len(entry["facts"]["pistes"]) == 3 and "Pièce A" not in entry["markdown"]
        # #834: the example text has the headings the prompt asks, in order (« Trois pistes » was neither)
        headings = [line[4:] for line in entry["markdown"].splitlines() if line.startswith("### ")]
        assert headings == list(HEADINGS) and all(f"« {h} »" in review.SYSTEM for h in HEADINGS)
    # #727: the answers to the fixed questions of the last month, written by the collector's own path; only
    # this fixture has them, every question with enough facts is answered, and every number of each answer
    # is a number of its question's facts (pseudonyms put back)
    from collector.questions import QUESTIONS

    doc = store("questions-repondues").doc("questions-ia")
    assert meta["questions-repondues"]["has_ia_questions"] is True
    assert not any(m.get("has_ia_questions") for n, m in meta.items() if n != "questions-repondues")
    assert [a["id"] for a in doc["answers"]] == [q["id"] for q in doc["facts"]["questions"]]
    assert len(doc["answers"]) >= 5 and {a["id"] for a in doc["answers"]} <= {qid for qid, _label in QUESTIONS}
    for answer, question in zip(doc["answers"], doc["facts"]["questions"], strict=True):
        text = answer["markdown"]
        for alias, name in doc["pseudonyms"].items():
            text = text.replace(name, alias)
        assert claude.unknown_numbers(text, question["faits"]) == [], answer["id"]
        assert not re.search(r"Pièce [A-Z]\b|prise \d", answer["markdown"]), "un pseudonyme reste dans la réponse"
    # #792: the proposed changes of the last month, found by the collector's own rule on two drawn rooms;
    # only this fixture has them, every number of each text is a number of its own track
    doc = store("reglages-proposes").doc("reglages-ia")
    assert meta["reglages-proposes"]["has_ia_reglages"] is True
    assert not any(m.get("has_ia_reglages") for n, m in meta.items() if n != "reglages-proposes")
    assert {(p["room"], p["moment"]) for p in doc["proposals"]} >= {("r-salon", "nuit"), ("r-ch1", "journee-semaine")}
    assert len(doc["proposals"]) == 3
    for p, track in zip(doc["proposals"], doc["facts"]["pistes"], strict=False):
        text = p["markdown"]
        for alias, name in doc["pseudonyms"].items():
            text = text.replace(name, alias)
        assert claude.unknown_numbers(text, track) == [] and "Pièce" not in p["markdown"]


def test_les_fixtures_peuvent_etre_datees_d_un_jour_choisi(tmp_path):
    """#1064 L2: the e2e play the first days of a month, whatever the day they run."""
    main(["fixtures", "--today", "2026-12-02", "-o", str(tmp_path), "quelques-jours"])
    meta = Store(tmp_path / "quelques-jours", PASSPHRASE).meta
    assert (meta["first_day"], meta["last_day"]) == ("2026-11-20", "2026-12-01")


@pytest.mark.parametrize("day", [date(2027, 4, 2), date(2027, 7, 1), date(2027, 11, 2)])
def test_the_seasonal_fixtures_build_on_any_day(tmp_path, day):
    """#1249: in summer no heating day nor question, in April no drift: they keep their own date, and say it."""
    build(tmp_path, list(PINNED), today=day)
    assert {n: date.fromisoformat((tmp_path / n / "today.txt").read_text()) for n in PINNED} == PINNED
    opened = (ROOT / "web" / "e2e" / "lib.mjs").read_text(encoding="utf-8").split("export async function openDemo")[1]
    assert opened.index("page.clock.setFixedTime(new Date(`${readFileSync(pinned") < opened.index("page.goto(")


def test_the_gaps_journey_does_not_depend_on_the_day():
    """On 2 January « this year » is one day long and the room screen says nothing of the year before."""
    assert PINNED["trous-reels"].month == 1 and PINNED["trous-reels"].day == 1
