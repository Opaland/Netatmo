"""#792: the proposed changes of the Intuis schedule (collector/programmation.py). The code finds the
changes and computes their gain; Claude picks three at most and words them, through the harness, with the
fake client: no network. Names and values are fictitious.
"""

from __future__ import annotations

import json
import re
from datetime import date, timedelta

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import claude
from collector.budget import DEFAULT_CAPS, METER
from collector.claude_budget import LEDGER
from collector.insights import nightly
from collector.model import HEATING, WATER_HEATER
from collector.programmation import (
    ENV_OFF,
    MAX_PROPOSALS,
    MOMENTS,
    PROGRAMMATION,
    find_tracks,
    generate,
    meta_flag,
)
from collector.storage import Store

MONTH = "2025-11"
DEC_2 = date(2025, 12, 2)  # the night after the analysis, written on December 1st
DAYS = [(date(2025, 11, 1) + timedelta(days=i)).isoformat() for i in range(30)]
WEEKDAYS = [d for d in DAYS if date.fromisoformat(d).weekday() < 5]  # 20
CONTRACT = [{"from": "2023-10-01", "offer": "edf-trv-hphc", "kva": 12}]
NIGHT = [i < 14 or i >= 44 for i in range(48)]
WORK = [18 <= i < 34 for i in range(48)]


@pytest.fixture(autouse=True)
def meter():
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield
    METER.reset()


def plan(comfort: float, night: float | None = None, work: float | None = None) -> list[float]:
    """48 requested temperatures: `night` from 22 h to 7 h, `work` from 9 h to 17 h, else `comfort`."""
    return [
        night if n and night is not None else work if w and work is not None else comfort
        for n, w in zip(NIGHT, WORK, strict=True)
    ]


def draw(store: Store, rid: str, asked: list[float], measured=None, wh: float = 200.0, days=DAYS) -> None:
    """`wh` per half hour (off-peak from 22 h to 6 h), the requested and measured temperatures."""
    off = [i < 12 or i >= 44 for i in range(48)]
    cols = [
        [0 if o else wh for o in off],
        [wh if o else 0 for o in off],
        list(measured or asked),
        list(asked),
    ]
    for d in days:
        store.put(d[:4] + ".room30", "rooms", rid, d, [list(c) for c in cols])


def home(tmp_path, **rooms: list[float]) -> Store:
    """A home of heating rooms (keyword = id, its setpoints), its November analysed on December 1st."""
    store = Store(tmp_path, "pw")
    listed = []
    for i, (rid, asked) in enumerate(rooms.items()):
        draw(store, rid, asked)
        listed.append({"id": rid, "name": f"Pièce de Zoé {i}", "category": HEATING})
    store.replace("insights", {"period": MONTH, "generated": "2025-12-01T04:30:00+00:00", "markdown": "### Bilan"})
    store.save({"id": "home-fictif", "name": "Villa Rose"}, listed, {"contract": CONTRACT})
    return store


def tracks(store: Store) -> list[dict]:
    facts, _rooms = find_tracks(store, MONTH)
    return facts["pistes"] if facts else []


def text_of(facts: dict, n: int = MAX_PROPOSALS) -> str:
    return "\n".join(
        f"### {t['id']}\n{t['piece']} : {t['consigne_proposee_c']} °C, environ {t['kwh_economises']} kWh."
        for t in facts["pistes"][:n]
    )


# ------------------------------------------------------------------ the changes found
def test_a_room_never_lowered_gets_both_moments_with_their_gain(tmp_path):
    night, work = tracks(home(tmp_path, salon=plan(20)))
    assert (night["moment"], work["moment"]) == (MOMENTS[0].label, MOMENTS[1].label)
    # 18 half hours × 200 Wh × 30 nights = 108 kWh, 7 % of it for one degree
    assert night["chauffage_du_moment_kwh"] == 108.0 and night["kwh_economises"] == 8
    assert (night["consigne_du_moment_c"], night["consigne_proposee_c"], night["baisse_c"]) == (20, 19, 1)
    # 16 half hours × 200 Wh × 20 weekdays
    assert work["jours_releves"] == len(WEEKDAYS) == 20 and work["chauffage_du_moment_kwh"] == 64.0
    assert night["eur_economises"] >= 1


def test_the_euros_take_the_price_of_each_half_hour(tmp_path, monkeypatch):
    """The night is mostly off-peak: 16 of its 18 half hours, the last hour in peak hours."""
    from collector import programmation

    monkeypatch.setattr(programmation, "_price_at", lambda contract, day: (0.0, 1.0, 10.0))
    night = tracks(home(tmp_path, salon=plan(20, work=16)))[0]
    assert night["eur_economises"] == round((96 * 1 + 12 * 10) * 0.07)


def test_a_moment_already_lowered_is_left_alone(tmp_path):
    assert tracks(home(tmp_path, r1=plan(20, night=18, work=18))) == []
    assert [t["moment"] for t in tracks(home(tmp_path / "2", r1=plan(20, night=18)))] == [MOMENTS[1].label]


def test_a_short_or_late_comfort_is_not_read_as_never_lowered(tmp_path):
    """Comfort from 19 h 30 to 23 h only, then only at the weekend: lowered the rest of the time."""
    late = [20 if 39 <= i < 46 else 18 for i in range(48)]
    assert tracks(home(tmp_path, r1=late)) == []
    store = home(tmp_path / "2", r1=plan(18))
    draw(store, "r1", plan(20, night=18), days=[d for d in DAYS if d not in WEEKDAYS])
    assert tracks(store) == []


def test_only_the_half_hours_above_the_proposal_count(tmp_path):
    """Lowered from midnight to 4 h already: 10 half hours of the night left out of the 18."""
    asked = [16 if i < 8 else 20 for i in range(48)]
    night = tracks(home(tmp_path, r1=asked))[-1]
    assert night["moment"] == MOMENTS[0].label and night["chauffage_du_moment_kwh"] == 60.0


def test_a_radiator_stopped_since_the_month_is_left_out(tmp_path):
    store = home(tmp_path, r1=plan(20))
    store.meta["stopped_rooms"] = [{"room": "r1", "from": "2025-12-01", "reason": "poele", "label": ""}]
    client = FauxClaude()
    assert not generate(store, today=DEC_2, client=client) and client.created == []


def test_a_night_warmer_than_the_evening_is_found(tmp_path):
    (night,) = tracks(home(tmp_path, r1=plan(19, night=21, work=17)))
    assert (night["consigne_du_moment_c"], night["consigne_la_plus_haute_c"]) == (21, 21)


def test_a_night_lowered_during_the_month_is_not_proposed_again(tmp_path):
    """#1215: 20 °C at night, 17 °C from the 19th on: the usual of the month is still 20."""
    store = home(tmp_path, r1=plan(20, work=17))
    assert [t["moment"] for t in tracks(store)] == [MOMENTS[0].label]
    draw(store, "r1", plan(20, night=17, work=17), days=DAYS[18:])
    assert tracks(store) == []


def test_one_lowered_night_or_a_raised_month_end_is_still_proposed(tmp_path):
    store = home(tmp_path, r1=plan(20, work=17))
    draw(store, "r1", plan(20, night=17, work=17), days=DAYS[-1:])
    assert [t["consigne_du_moment_c"] for t in tracks(store)] == [20]
    draw(store, "r1", plan(21, work=17), days=DAYS[-7:])
    assert [t["consigne_du_moment_c"] for t in tracks(store)] == [20]


def test_never_under_17_degrees(tmp_path):
    assert tracks(home(tmp_path, r1=plan(17.5))) == []
    assert tracks(home(tmp_path / "2", r1=plan(18)))[0]["consigne_proposee_c"] == 17


def test_a_room_colder_than_the_proposal_would_save_nothing(tmp_path):
    store = home(tmp_path, r1=plan(20))
    draw(store, "r1", plan(20), measured=[18.5] * 48)
    assert tracks(store) == []


def test_a_warm_weekend_does_not_hide_the_weekdays(tmp_path):
    """Only Monday to Friday count for the daytime: lowered on weekdays, kept warm at the weekend."""
    store = home(tmp_path, r1=plan(20, night=17, work=17))
    draw(store, "r1", plan(20, night=17), days=[d for d in DAYS if d not in WEEKDAYS])
    assert tracks(store) == []


def test_the_days_of_absence_are_left_out(tmp_path):
    store = home(tmp_path, r1=plan(20))
    for d in DAYS[:10]:
        store.put("roomstate", "rooms", "r1", d, {"n": 24, "mode_h": {"away": 24}})
    facts, _ = find_tracks(store, MONTH)
    assert facts["jours_d_absence_ecartes"] == 10 and facts["pistes"][0]["jours_releves"] == 20


def test_stopped_radiators_water_heater_and_frost_guard_are_not_proposed(tmp_path):
    store = home(tmp_path, arret=plan(20), ballon=plan(20), gel=plan(7))
    rooms = store.meta["rooms"]
    rooms[1]["category"] = WATER_HEATER
    store.meta["stopped_rooms"] = [{"room": "arret", "from": "2025-01-01", "reason": "poele", "label": ""}]
    assert tracks(store) == []


def test_too_few_days_or_too_little_heating_propose_nothing(tmp_path):
    store = home(tmp_path, r1=plan(20))
    store.doc("2025.room30")["rooms"]["r1"] = dict(list(store.doc("2025.room30")["rooms"]["r1"].items())[:6])
    assert tracks(store) == []
    mild = home(tmp_path / "2", r1=plan(20))
    draw(mild, "r1", plan(20), wh=2.0)
    assert tracks(mild) == []


def test_no_contract_no_euros(tmp_path):
    store = home(tmp_path, r1=plan(20))
    del store.meta["contract"]
    assert all("eur_economises" not in t for t in tracks(store))


# ------------------------------------------------------------------ what leaves, what is stored
def test_the_request_holds_no_name_no_date_no_hour(tmp_path):
    store = home(tmp_path, salon=plan(20), chambre=plan(19, night=17))
    facts, _ = find_tracks(store, MONTH)
    client = FauxClaude([reponse(text_of(facts))])
    assert generate(store, today=DEC_2, client=client)
    (call,) = client.created
    sent = json.dumps(call["messages"], ensure_ascii=False) + call["system"]
    assert "Zoé" not in sent and "Villa Rose" not in sent and "Pièce A" in sent
    assert not re.search(r"\d{4}-\d{2}-\d{2}|\b\d{1,2} h\b", sent)
    assert "journee-semaine" not in sent and "salon" not in call["messages"][0]["content"]


def test_three_at_most_with_the_numbers_of_the_code(tmp_path):
    store = home(tmp_path, r1=plan(20), r2=plan(21))
    facts, _ = find_tracks(store, MONTH)
    assert len(facts["pistes"]) == 4
    assert generate(store, today=DEC_2, client=FauxClaude([reponse(text_of(facts, 4))]))
    doc = claude.stored(store, PROGRAMMATION)
    assert len(doc["proposals"]) == 3 and doc["verified"] is True and doc["period"] == MONTH
    first = doc["proposals"][0]
    assert first["name"].startswith("Pièce de Zoé") and first["name"] in first["markdown"]
    assert first["kwh"] == facts["pistes"][0]["kwh_economises"] and first["when"] == "la nuit, de 22 h à 7 h"
    assert meta_flag(store) == {"has_ia_reglages": True}


def test_a_number_of_another_change_is_not_verified(tmp_path):
    """#834: each text against its own change. 64 kWh is the daytime's, said of the night."""
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([reponse("### piste-a\nLa nuit prend 64 kWh."), reponse("### piste-a\nToujours 64 kWh.")])
    assert generate(store, today=DEC_2, client=client)
    assert len(client.created) == 2 and "[64.0]" in client.created[1]["messages"][-1]["content"]
    assert claude.stored(store, PROGRAMMATION)["verified"] is False


def test_none_kept_is_stored_and_not_paid_again(tmp_path):
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([reponse("aucune")])
    assert not generate(store, today=DEC_2, client=client)
    assert not generate(store, today=DEC_2 + timedelta(days=1), client=client)
    assert len(client.created) == 1 and meta_flag(store) == {}


def test_a_refusal_holds_for_the_month(tmp_path):
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([refus()])
    assert not generate(store, today=DEC_2, client=client)
    assert not generate(store, today=DEC_2 + timedelta(days=1), client=client)
    assert len(client.created) == 1 and claude.stored(store, PROGRAMMATION) == {}


# ------------------------------------------------------------------ when
def test_never_the_night_of_the_analysis_then_once(tmp_path):
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([reponse("### piste-a\nBaisser la nuit.")])
    assert not generate(store, today=date(2025, 12, 1), client=client)
    assert generate(store, today=DEC_2, client=client)
    assert not generate(store, today=DEC_2, client=client)
    assert len(client.created) == 1


def test_no_request_without_a_change_nor_when_stopped(tmp_path, monkeypatch):
    client = FauxClaude()
    assert not generate(home(tmp_path, r1=plan(20, night=17, work=17)), today=DEC_2, client=client)
    monkeypatch.setenv(ENV_OFF, "0")
    assert not generate(home(tmp_path / "2", r1=plan(20)), today=DEC_2, client=client)
    assert client.created == []


def test_it_waits_without_the_room_for_a_rewrite_or_its_budget(tmp_path, monkeypatch):
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([reponse("### piste-a\nBaisser la nuit.")])
    METER.reset({claude.SOURCE: 1})
    assert not generate(store, today=DEC_2, client=client)
    METER.reset({claude.SOURCE: 8})
    monkeypatch.setattr(LEDGER, "month_cost", lambda name: PROGRAMMATION.month_usd)
    assert not generate(store, today=DEC_2, client=client)
    assert client.created == []
    monkeypatch.undo()
    assert generate(store, today=DEC_2, client=client)


def test_the_night_says_it(tmp_path):
    store = home(tmp_path, r1=plan(20))
    client = FauxClaude([reponse("### piste-a\nBaisser la nuit.")])
    assert nightly(store, client, today=DEC_2) == "clé valide, réglages proposés"
