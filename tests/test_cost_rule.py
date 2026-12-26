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
