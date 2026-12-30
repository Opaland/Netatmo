"""D101 (#689): the cost sent to the AI is the app's: a day without tariff detail takes the off-peak
share of the room over every year, as web/src/analysis.ts does."""

import json
from pathlib import Path

import pytest

from collector import insights
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/cout-heures-creuses.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", VECTOR["cases"], ids=lambda c: c["name"])
def test_shared_cases(tmp_path, monkeypatch, case):
    price = VECTOR["prices"]
    monkeypatch.setattr(insights, "_price_at", lambda _contract, _day: (0.0, price["hc"], price["hp"]))
    store = Store(tmp_path, "pw")
    for year, doc in case["years"].items():
        for section, rooms in doc.items():
            for rid, days in rooms.items():
                for day, value in days.items():
                    store.put(year, section, rid, day, value)
    store.save({"id": "x"}, VECTOR["rooms"], {})
    priced = {r["id"]: r for r in VECTOR["rooms"] if r["id"] in case["priced"]}
    cost = insights._energy_cost(store, priced, [], case["from"], case["to"])
    assert cost == pytest.approx(case["eur"])


@pytest.mark.parametrize("off", [1, 2])
def test_the_analysis_names_the_off_peak_kwh_whatever_the_column(tmp_path, off):
    """Intuis numbers the two columns, never the same way in every home: sent as « tarif 1 » and « tarif 2 »
    beside the two prices, the AI could only guess which kWh were the cheap ones."""
    store = Store(tmp_path, "pw")
    for d in range(1, 31):
        day = f"2026-11-{d:02d}"
        store.merge("200", day, 4000.0)
        store.merge("100", day, 9000.0)
        store.put("2026", "tariffs", "200", day, [0.0, 4000.0, 0.0] if off == 1 else [0.0, 0.0, 4000.0])
        store.put("2026", "tariffs", "100", day, [0.0, 2000.0, 7000.0] if off == 1 else [0.0, 7000.0, 2000.0])
    rooms = [{"id": "100", "name": "A", "category": "heating"}, {"id": "200", "name": "B", "category": "water_heater"}]
    store.save({"id": "x"}, rooms, {})
    keys = [f"radiateurs_et_chauffe_eau_heures_{k}_kwh" for k in ("creuses", "pleines")]
    for contract in (None, [{"from": "2020-01-01", "offer": "edf-trv-hphc", "kva": 9}]):
        store.meta["contract"] = contract
        facts = insights.compute_facts(store, "2026-11")
        assert [facts[k] for k in keys] == [180.0, 210.0] and "tarif_1_kwh" not in facts
    store.meta["contract"] = [{"from": "2020-01-01", "offer": "edf-trv-base", "kva": 9}]
    facts = insights.compute_facts(store, "2026-11")  # one price: no off-peak hours to speak of
    assert "prix_kwh_eur" in facts and not any(k in facts for k in keys)


@pytest.mark.parametrize("heater", [None, [4000.0, 0.0, 0.0]])
def test_the_analysis_does_not_name_columns_nothing_tells_apart(tmp_path, heater):
    """Without a water heater read by tariff, column 2 was called off-peak at random; the app says « Tarif 1 »."""
    store = Store(tmp_path, "pw")
    for d in range(1, 31):
        store.merge("100", f"2026-11-{d:02d}", 9000.0)
        store.put("2026", "tariffs", "100", f"2026-11-{d:02d}", [0.0, 2000.0, 7000.0])
        if heater:
            store.put("2026", "tariffs", "200", f"2026-11-{d:02d}", heater)
    rooms = [{"id": "100", "name": "A", "category": "heating"}, {"id": "200", "name": "B", "category": "water_heater"}]
    store.save({"id": "x"}, rooms, {})
    facts = insights.compute_facts(store, "2026-11")
    assert facts["total_kwh"] == 270.0 and not [k for k in facts if k.startswith("radiateurs_et_chauffe_eau_heures")]
