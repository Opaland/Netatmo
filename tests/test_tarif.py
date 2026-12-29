"""#794: what a new tariff changes for the home (collector/tariff.py, collector/offpeak.py). A made-up home
whose costs are worked out by hand, then the demo for what leaves. No network: tests/claude_factice.py."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from pathlib import Path

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import __main__ as cli
from collector import claude, tariff
from collector.budget import DEFAULT_CAPS, METER
from collector.claude_budget import LEDGER
from collector.offpeak import OffPeakError, parse_ranges, share_on
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
CASES = json.loads((ROOT / "web/src/__fixtures__/offpeak-typed.json").read_text(encoding="utf-8"))["cases"]
LAST = date(2026, 12, 20)
DAY = "2027-01-15"
HPHC = [{"from": "2023-01-01", "offer": "edf-trv-hphc", "kva": 9}]
PRICES = (360.0, 0.10, 0.20)  # € a year, off-peak, peak
SECRET_NAME = "Salon-Zorglub"


@pytest.fixture(autouse=True)
def on(monkeypatch):
    monkeypatch.delenv(tariff.ENV_OFF, raising=False)
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    monkeypatch.setattr(
        tariff, "_offer_rows", lambda offer: [("2020-01-01", None, k, f, *p) for k, f, p in PRICE_ROWS[offer]]
    )
    yield
    METER.reset()


PRICE_ROWS = {
    "edf-trv-hphc": [(9, PRICES[0], PRICES[1:]), (6, 300.0, PRICES[1:])],
    "edf-trv-base": [(9, 330.0, (0.15, 0.15))],
}


def typed(frm: int, to: int, since: str | None = DAY, season: str | None = None) -> dict:
    return {"from": frm, "to": to} | ({"since": since} if since else {}) | ({"season": season} if season else {})


def home(tmp_path, *, days=365, linky=True, contract=HPHC, offpeak=(), half_hours=True) -> Store:
    """Each day: a radiator, 24 kWh spread evenly; a water heater, 4 kWh from 0:00 to 4:00; the meter reads
    8 kWh more. Off-peak hours read in the half hours: 22:00 → 6:00."""
    s = Store(tmp_path / "d", "pw")
    s.meta.update(
        home={"id": "h", "name": "Maison-Zorglub"},
        rooms=[
            {"id": "r1", "name": SECRET_NAME, "category": "heating"},
            {"id": "r2", "name": "Ballon-Zorglub", "category": "water_heater"},
        ],
        contract=list(contract),
        offpeak=list(offpeak),
    )
    for i in range(days):
        d = (LAST - timedelta(days=i)).isoformat()
        s.put(d[:4], "daily", "r1", d, 24000)
        s.put(d[:4], "daily", "r2", d, 4000)
        for h in range(24):
            s.put(f"{d[:4]}.hourly", "hourly", "r1", f"{d}T{h:02d}", 1000)
        for h in range(4):
            s.put(f"{d[:4]}.hourly", "hourly", "r2", f"{d}T{h:02d}", 1000)
        if linky:
            s.put("linky", "daily", d, None, 36000)
        if half_hours and i < 50:
            off = [500 if j >= 44 or j < 12 else 0 for j in range(48)]
            s.put(f"{d[:4]}.room30", "rooms", "r1", d, [[500 - v for v in off], off, None, None])
    return s


def facts_of(store: Store) -> dict | None:
    change = tariff.latest_change(store)
    assert change
    return tariff.tariff_facts(store, change)


# ------------------------------------------------------------------ the ranges
@pytest.mark.parametrize("case", CASES, ids=lambda c: c["name"])
def test_the_same_share_as_the_app(case):
    assert share_on(case["typed"], case["day"]) == pytest.approx(case["share"], abs=1e-5)


def test_no_range_in_force_before_the_first_day():
    assert share_on([typed(0, 60)], "2027-01-14") is None


@pytest.mark.parametrize(
    "raw",
    [
        "{",
        "[]",
        "{}",
        '["x"]',
        '[{"from": 1, "to": 1}]',
        '[{"from": true, "to": 60}]',
        '[{"from": 0, "to": 1440}]',
        '[{"from": 0, "to": 60, "since": "2027-02-30"}]',
        '[{"from": 0, "to": 60, "season": "spring"}]',
        json.dumps([{"from": 0, "to": 60}] * 9),
    ],
)
def test_bad_ranges_are_refused_and_the_previous_ones_kept(raw, monkeypatch, capsys):
    with pytest.raises(OffPeakError):
        parse_ranges(raw)
    monkeypatch.setenv("OFFPEAK_JSON", raw)
    assert cli.shared_offpeak([typed(0, 60)]) == [typed(0, 60)]
    out = capsys.readouterr().out
    assert "OFFPEAK_JSON ignoré" in out and "2027" not in out


def test_the_ranges_are_kept_without_an_unknown_field(monkeypatch):
    monkeypatch.setenv("OFFPEAK_JSON", json.dumps([typed(0, 60, season="summer") | {"note": "secret"}]))
    assert cli.shared_offpeak(None) == [typed(0, 60, season="summer")]
    monkeypatch.delenv("OFFPEAK_JSON")
    assert cli.shared_offpeak([typed(0, 60)]) is None


# ------------------------------------------------------------------ the change
def test_nothing_without_a_change(tmp_path):
    assert tariff.latest_change(home(tmp_path, days=3)) is None


@pytest.mark.parametrize(("ago", "seen"), [(-400, True), (0, True), (60, True), (61, False)])
def test_a_change_to_come_or_at_most_two_months_old(tmp_path, ago, seen):
    day = (LAST - timedelta(days=ago)).isoformat()
    store = home(tmp_path, days=3, contract=[*HPHC, {"from": day, "offer": "edf-trv-base", "kva": 9}])
    assert (tariff.latest_change(store) is not None) is seen


def test_a_period_that_changes_nothing_is_not_a_change(tmp_path):
    assert tariff.latest_change(home(tmp_path, days=3, contract=[*HPHC, {**HPHC[0], "from": DAY}])) is None


# ------------------------------------------------------------------ the figures, worked out by hand
def test_new_off_peak_hours(tmp_path):
    """Before, 22:00 → 6:00: radiator 8 of 24 kWh, water heater 4 of 4, the rest 8/3 of 8. After, 10:00 →
    18:00: radiator 8, water heater 0, the rest 8/3. So 4 kWh a day move at 0,10 €: 146 € a year."""
    f = facts_of(home(tmp_path, offpeak=[typed(600, 1080)]))
    assert f["perimetre"] == "tout le logement" and f["jours_comptes"] == 365
    assert f["consommation_kwh"] == 36 * 365
    off = (8 + 4 + 8 / 3) * 365
    assert f["avant"]["cout_total_eur"] == round(off * 0.10 + (36 * 365 - off) * 0.20 + 360)
    assert f["ecart_eur"] == 146
    assert f["avant"]["heures_creuses_par_jour"] == {"toute_l_annee": {"heures_la_nuit": 8.0, "heures_en_journee": 0.0}}
    assert f["apres"]["heures_creuses_par_jour"] == {"toute_l_annee": {"heures_la_nuit": 0.0, "heures_en_journee": 8.0}}
    moved = (8 + 4 + 8 / 3) * 365
    assert f["kwh_passes_d_heures_creuses_en_heures_pleines"] == round(moved)
    assert f["kwh_passes_d_heures_pleines_en_heures_creuses"] == round(moved - 4 * 365)
    assert f["chauffe_eau"] == {
        "kwh": 1460,
        "kwh_en_heures_pleines_avant": 0,
        "kwh_en_heures_pleines_apres_sans_recalage": 1460,
        "economie_possible_eur_si_tout_en_heures_creuses": 146,
    }
    assert f["ce_qui_change"] == ["les heures creuses"] and f["deja_en_vigueur"] is False


def test_each_season_has_its_ranges(tmp_path):
    """The water heater loses its hours in summer only (1 April → 31 October, 214 days)."""
    f = facts_of(home(tmp_path, offpeak=[typed(600, 1080, season="summer"), typed(1320, 360, season="winter")]))
    assert f["chauffe_eau"]["kwh_en_heures_pleines_apres_sans_recalage"] == 4 * 214
    assert set(f["apres"]["heures_creuses_par_jour"]) == {"été", "hiver"}


def test_an_hour_cut_by_a_range_is_split_as_its_half_hours_were_read(tmp_path):
    """#1217: off-peak from 22:30, the water heater (1 kWh) from 22:30 to 23:00: nothing in peak hours."""
    store = home(tmp_path, offpeak=[typed(1350, 390)])
    days = [(LAST - timedelta(days=i)).isoformat() for i in range(365)]
    for d in days:
        for h in range(4):
            store.doc(f"{d[:4]}.hourly")["hourly"]["r2"].pop(f"{d}T{h:02d}")
        store.put(f"{d[:4]}.hourly", "hourly", "r2", f"{d}T22", 4000)

    def in_peak() -> int:
        return facts_of(store)["chauffe_eau"]["kwh_en_heures_pleines_apres_sans_recalage"]

    assert in_peak() == 2 * 365  # no half hour read: an even split
    for i, d in enumerate(days):  # its energy is off-peak, or peak months ago: both columns count
        cols = [[0] * 48, [0] * 48, None, None]
        cols[1 if i < 100 else 0][45] = 4000
        store.put(f"{d[:4]}.room30", "rooms", "r2", d, cols)
    assert in_peak() == 0 and facts_of(store)["chauffe_eau"]["kwh"] == 4 * 365
    for d in days:  # one half hour of the two unknown: an even split again
        for col in store.doc(f"{d[:4]}.room30")["rooms"]["r2"][d][:2]:
            col[44] = None
    assert in_peak() == 2 * 365


def test_another_offer_and_another_power(tmp_path):
    f = facts_of(home(tmp_path, contract=[*HPHC, {"from": DAY, "offer": "edf-trv-base", "kva": 9}]))
    assert f["ce_qui_change"] == ["l'offre"] and "part_heures_creuses_pct" not in f["apres"]
    assert f["apres"]["cout_total_eur"] == round(36 * 365 * 0.15 + 330) and "chauffe_eau" not in f
    store = home(tmp_path / "2", contract=[*HPHC, {**HPHC[0], "from": DAY, "kva": 6}])
    store.put("linky", "pmax", LAST.isoformat(), None, 7.4)
    f = facts_of(store)
    assert f["ecart_eur"] == -60 and f["puissance_maximale_relevee_kva"] == 7.4


def test_without_the_meter_the_scope_is_said(tmp_path):
    f = facts_of(home(tmp_path, linky=False, offpeak=[typed(600, 1080)]))
    assert f["consommation_kwh"] == 28 * 365 and f["perimetre"] == "le chauffage et l'eau chaude seulement"


def test_the_rooms_never_exceed_the_meter(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    for d in list(store.doc("linky")["daily"]):
        store.put("linky", "daily", d, None, 14000)
    assert facts_of(store)["consommation_kwh"] == 14 * 365


def test_a_day_not_wholly_read_is_left_out_never_zero(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    lost = [(LAST - timedelta(days=i)).isoformat() for i in range(65)]
    for d in lost:
        for h in range(4):
            store.doc(f"{d[:4]}.hourly")["hourly"]["r2"].pop(f"{d}T{h:02d}")
    assert facts_of(store)["jours_comptes"] == 300
    d = (LAST - timedelta(days=70)).isoformat()
    store.doc(f"{d[:4]}.hourly")["hourly"]["r2"].pop(f"{d}T00")
    assert facts_of(store) is None  # 299 days: not a year


def test_unknown_ranges_before_write_nothing_typed_ones_do(tmp_path):
    assert facts_of(home(tmp_path, half_hours=False, offpeak=[typed(600, 1080)])) is None
    f = facts_of(home(tmp_path / "2", half_hours=False, offpeak=[typed(1320, 360, None), typed(600, 1080)]))
    assert f["ecart_eur"] == 146


def test_ranges_typed_for_a_season_win_over_those_read_as_in_the_app(tmp_path):
    """Typed for both seasons before the change, 10:00 → 18:00: the half hours (22:00 → 6:00) do not count."""
    old = [typed(600, 1080, None, "summer"), typed(600, 1080, None, "winter")]
    f = facts_of(home(tmp_path, offpeak=[*old, typed(1320, 360)]))
    assert f["chauffe_eau"]["kwh_en_heures_pleines_avant"] == 1460 and f["ecart_eur"] == -146


def test_after_the_change_the_ranges_before_are_read_before_it(tmp_path):
    """The change is 19 days old: the half hours since then already show the new ranges."""
    day = (LAST - timedelta(days=19)).isoformat()
    store = home(tmp_path, days=385, offpeak=[typed(600, 1080, day)])
    for i in range(20):
        d = (LAST - timedelta(days=i)).isoformat()
        off = [500 if 20 <= j < 36 else 0 for j in range(48)]
        store.put(f"{d[:4]}.room30", "rooms", "r1", d, [[500 - v for v in off], off, None, None])
    f = facts_of(store)
    assert f["deja_en_vigueur"] is True and f["ecart_eur"] == 146
    assert f["avant"]["heures_creuses_par_jour"] == {"toute_l_annee": {"heures_la_nuit": 8.0, "heures_en_journee": 0.0}}


def test_the_year_priced_stops_on_the_eve_of_a_past_change(tmp_path):
    """#1214: moved 59 days ago, the water heater reset to the new hours since: those days are not « before »."""
    day = (LAST - timedelta(days=59)).isoformat()
    store = home(tmp_path, days=430, half_hours=False, offpeak=[typed(600, 1080, day)])
    half_hours(store, range(60, 430), NIGHT_OFF)
    for i in range(60):
        d = (LAST - timedelta(days=i)).isoformat()
        for h in range(4):
            store.doc(f"{d[:4]}.hourly")["hourly"]["r2"].pop(f"{d}T{h:02d}")
            store.put(f"{d[:4]}.hourly", "hourly", "r2", f"{d}T{h + 10:02d}", 1000)
    f = facts_of(store)
    assert f["ecart_eur"] == 146 and f["jours_comptes"] == 365
    assert f["chauffe_eau"]["kwh_en_heures_pleines_avant"] == 0


def test_the_highest_power_is_the_one_of_the_year_priced(tmp_path):
    day = (LAST - timedelta(days=9)).isoformat()
    store = home(tmp_path, days=380, contract=[*HPHC, {**HPHC[0], "from": day, "kva": 6}])
    store.put("linky", "pmax", LAST.isoformat(), None, 7.9)
    store.put("linky", "pmax", (LAST - timedelta(days=10)).isoformat(), None, 7.4)
    store.put("linky", "pmax", (LAST - timedelta(days=375)).isoformat(), None, 8.8)
    assert facts_of(store)["puissance_maximale_relevee_kva"] == 7.4


# ------------------------------------------------------------------ the text
def test_one_text_per_change_and_one_more_when_corrected(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    client = FauxClaude([reponse("Environ 146 € de plus.")])
    assert tariff.generate(store, client=client) and not tariff.generate(store, client=client)
    note = claude.stored(store, tariff.TARIFF_NOTE)
    assert note["day"] == DAY and note["verified"] is True and tariff.meta_flag(store) == {"has_tariff_note": True}
    assert len(client.created) == 1
    store.meta["offpeak"] = [typed(660, 1140)]
    assert tariff.generate(store, client=client) and len(client.created) == 2


def test_the_same_ranges_in_another_order_are_one_change(tmp_path):
    ranges = [typed(600, 780), typed(60, 360, season="summer"), typed(60, 360, season="winter"), typed(1320, 360, None)]
    store, client = home(tmp_path, offpeak=ranges), FauxClaude([reponse("Rien.")])
    assert tariff.generate(store, client=client)
    store.meta["offpeak"] = ranges[::-1]
    assert not tariff.generate(store, client=client) and len(client.created) == 1 and tariff.meta_flag(store)


def test_the_note_of_the_published_demo_is_the_one_of_its_change():
    assert tariff.meta_flag(Store(ROOT / "web/public/demo", "demo"))


def test_the_card_goes_with_its_change(tmp_path):
    """#1216: the change explained is cancelled, or corrected without a new text yet."""
    base = {"from": DAY, "offer": "edf-trv-base", "kva": 9}
    store = home(tmp_path, contract=[*HPHC, base])
    assert tariff.generate(store, client=FauxClaude([reponse("Rien.")])) and tariff.meta_flag(store)
    store.meta["contract"] = [*HPHC, {**base, "kva": 6}]
    assert tariff.meta_flag(store) == {}
    store.meta["contract"] = HPHC
    assert tariff.meta_flag(store) == {}
    del store.meta["contract"]
    assert tariff.meta_flag(store) == {}


def test_the_card_stays_when_only_older_ranges_change(tmp_path):
    """#1216: 9 → 6 kVA is still the change, whatever becomes of the ranges typed; the text is due again."""
    store = home(tmp_path, contract=[*HPHC, {**HPHC[0], "from": DAY, "kva": 6}], offpeak=[typed(1320, 360, None)])
    assert tariff.generate(store, client=FauxClaude([reponse("Rien.")])) and tariff.meta_flag(store)
    for others in ([], [typed(60, 540, "2025-01-01")]):
        store.meta["offpeak"] = others
        assert tariff.meta_flag(store)
        assert claude.due(store, tariff.TARIFF_NOTE, tariff.latest_change(store).period)
    store.meta["offpeak"] = [typed(600, 1080)]  # the ranges move that day too: no longer the change explained
    assert tariff.meta_flag(store) == {}


def test_the_card_of_moved_ranges_follows_those_of_its_day(tmp_path):
    store = home(tmp_path, offpeak=[typed(1320, 360, None), typed(600, 1080)])
    assert tariff.generate(store, client=FauxClaude([reponse("Rien.")]))
    store.meta["offpeak"] = [typed(600, 1080)]
    assert tariff.meta_flag(store)
    store.meta["offpeak"] = [typed(660, 1140)]
    assert tariff.meta_flag(store) == {}


def test_a_text_stored_without_its_subject_is_held_to_its_period(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    assert tariff.generate(store, client=FauxClaude([reponse("Rien.")]))
    del store.doc(tariff.TARIFF_NOTE.document)["subject"]
    assert tariff.meta_flag(store)
    store.meta["offpeak"].append(typed(1320, 360, None))
    assert tariff.meta_flag(store) == {}


def test_the_card_stays_past_two_months_and_after_a_later_change(tmp_path):
    """The app shows it six months: `latest_change` no longer sees it, or sees another one."""
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    assert tariff.generate(store, client=FauxClaude([reponse("Rien.")]))
    store.put("2027", "daily", "r1", "2027-06-01", 24000)
    assert tariff.latest_change(store) is None and tariff.meta_flag(store)
    store.meta["offpeak"].append(typed(660, 1140, "2027-07-01"))
    assert tariff.latest_change(store).day == "2027-07-01" and tariff.meta_flag(store)


def test_an_invented_number_is_rewritten_once(tmp_path):
    client = FauxClaude([reponse("Environ 777 € de plus."), reponse("Environ 146 € de plus.")])
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    assert tariff.generate(store, client=client) and len(client.created) == 2
    assert "777" not in claude.stored(store, tariff.TARIFF_NOTE)["markdown"]


def test_a_refusal_is_paid_once(tmp_path):
    store, client = home(tmp_path, offpeak=[typed(600, 1080)]), FauxClaude([refus()])
    assert not tariff.generate(store, client=client) and not tariff.generate(store, client=client)
    assert len(client.created) == 1 and tariff.meta_flag(store) == {}


def test_stopped_or_without_room_under_the_caps(tmp_path, monkeypatch):
    store, client = home(tmp_path, offpeak=[typed(600, 1080)]), FauxClaude([reponse("Rien.")])
    monkeypatch.setenv(tariff.ENV_OFF, "0")
    assert not tariff.generate(store, client=client)
    monkeypatch.delenv(tariff.ENV_OFF)
    METER.reset({claude.SOURCE: 1})  # a rewrite would not fit
    assert not tariff.generate(store, client=client)
    METER.reset({claude.SOURCE: 8})
    monkeypatch.setattr(LEDGER, "month_cost", lambda name: tariff.MONTH_USD)
    assert not tariff.generate(store, client=client)
    assert client.created == []


def test_what_leaves_has_no_name_no_date_no_hour(tmp_path):
    store, client = home(tmp_path, offpeak=[typed(607, 1087)]), FauxClaude([reponse("Rien.")])
    assert tariff.generate(store, client=client)
    [call] = client.created
    sent = json.dumps(call["messages"], ensure_ascii=False)
    assert "Zorglub" not in sent and "15 janvier" in sent
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:|\b10 h|607|1087", sent)


def test_the_workflow_hands_the_secret_and_the_stop():
    text = (ROOT / ".github/workflows/collect.yml").read_text()
    assert "OFFPEAK_JSON: ${{ secrets.OFFPEAK_JSON }}" in text and "vars.OFFPEAK_JSON" not in text
    assert "EXPLICATION_TARIF: ${{ vars.EXPLICATION_TARIF }}" in text


# ------------------------------------------------------------------ found by the adverse review
def lose(store: Store, room: str, days: range) -> None:
    """The readings of a room over some days (counted back from LAST) never arrived."""
    for i in days:
        d = (LAST - timedelta(days=i)).isoformat()
        store.doc(d[:4])["daily"][room].pop(d, None)
        for h in range(24):
            store.doc(f"{d[:4]}.hourly")["hourly"][room].pop(f"{d}T{h:02d}", None)


def half_hours(store: Store, days: range, off_slots, silent=()) -> None:
    """Half hours of the radiator: off-peak energy in `off_slots`, peak elsewhere, none in `silent`."""
    for i in days:
        d = (LAST - timedelta(days=i)).isoformat()
        off = [500 if j in off_slots else 0 for j in range(48)]
        peak = [0 if j in off_slots or j in silent else 500 for j in range(48)]
        store.put(
            f"{d[:4]}.room30",
            "rooms",
            "r1",
            d,
            [peak, [0 if j in silent else v for j, v in enumerate(off)]] + [None] * 2,
        )


NIGHT_OFF = {*range(44, 48), *range(12)}


def test_a_day_a_room_in_service_is_missing_is_left_out(tmp_path):
    """A water heater silent for weeks is unknown, not absent: the year would be told too cheap."""
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    lose(store, "r2", range(100, 165))
    assert facts_of(store)["jours_comptes"] == 300
    lose(store, "r2", range(165, 166))
    assert facts_of(store) is None


def test_a_room_not_there_yet_or_switched_off_on_purpose_is_not_waited_for(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    lose(store, "r2", range(200, 365))  # fitted 200 days ago
    assert facts_of(store)["jours_comptes"] == 365
    store = home(tmp_path / "2", offpeak=[typed(600, 1080)])
    lose(store, "r2", range(100))
    store.meta["stopped_rooms"] = [{"room": "r2", "from": (LAST - timedelta(days=99)).isoformat()}]
    assert facts_of(store)["jours_comptes"] == 365


def test_a_plug_named_as_its_kind_does_not_block_the_night(tmp_path):
    store, client = home(tmp_path, offpeak=[typed(600, 1080)]), FauxClaude([reponse("Rien.")])
    for name in ("lave-linge", "sèche-linge", "hiver"):
        store.doc("shelly").setdefault("daily", {})[name] = {LAST.isoformat(): 500}
        store.doc("shelly").setdefault("plugs", {})[name] = {"name": name}
    assert tariff.generate(store, client=client)
    sent = json.dumps(client.created[0]["messages"], ensure_ascii=False)
    assert "prise 2" in sent and "prise 3" in sent


def test_two_placements_read_over_the_year_are_never_mixed(tmp_path):
    """Moved 150 days ago (10:00 → 18:00), and nothing heats at 2:30 since: the year holds both."""
    store = home(tmp_path, half_hours=False)
    half_hours(store, range(150, 365), NIGHT_OFF)
    half_hours(store, range(150), set(range(20, 36)), silent={5})
    assert tariff.read_before(store, DAY) is None


def test_the_year_fills_a_half_hour_the_last_weeks_leave_unknown(tmp_path):
    store = home(tmp_path, half_hours=False)
    half_hours(store, range(365), NIGHT_OFF)
    half_hours(store, range(60), NIGHT_OFF, silent={5})
    assert tariff.read_before(store, DAY) == [1.0 if i in NIGHT_OFF else 0.0 for i in range(48)]


def test_a_move_inside_the_last_weeks_is_unknown(tmp_path):
    store = home(tmp_path, half_hours=False)
    half_hours(store, range(365), NIGHT_OFF)
    half_hours(store, range(22), set(range(20, 36)))
    assert tariff.read_before(store, DAY) is None


def test_four_fifths_exactly_is_clear_on_both_sides(tmp_path):
    store = home(tmp_path, half_hours=False)
    for i in range(3):
        d = (LAST - timedelta(days=i)).isoformat()
        store.put(f"{d[:4]}.room30", "rooms", "r1", d, [[400] * 24 + [100] * 24, [100] * 24 + [400] * 24, None, None])
    assert set(tariff.read_before(store, DAY)) == {0.0, 1.0}


def test_a_group_with_one_season_wins_in_the_other_season_too(tmp_path):
    """As in the app (seasonalOf): typed all year 10:00 → 18:00 plus a summer range, winter takes the first."""
    old = [typed(600, 1080, None), typed(60, 180, None, "summer")]
    store = home(tmp_path, offpeak=[*old, typed(720, 1200)])
    before = tariff.shares(store, tariff.latest_change(store))["avant"]
    assert [i for i, v in enumerate(before["winter"]) if v] == list(range(20, 36))


def test_an_answer_without_text_is_paid_once(tmp_path):
    store = home(tmp_path, offpeak=[typed(600, 1080)])
    client = FauxClaude([reponse("", stop_reason="max_tokens") for _ in range(2)])
    assert not tariff.generate(store, client=client) and not tariff.generate(store, client=client)
    assert len(client.created) == 1


def test_a_later_date_that_changes_nothing_does_not_hide_a_change(tmp_path):
    day = (LAST - timedelta(days=5)).isoformat()
    base = {"from": day, "offer": "edf-trv-base", "kva": 9}
    # ranges typed for later, but the offer is no longer peak / off-peak: nothing moves that day
    change = tariff.latest_change(home(tmp_path, days=3, offpeak=[typed(600, 1080)], contract=[*HPHC, base]))
    assert change and change.day == day and change.after["offer"] == "edf-trv-base"
