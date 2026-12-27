"""The rule of the days lost, twice in the project (AGENTS.md §5): `review.not_compared` here, `readOnBoth` in the
app (web/src/room-offline.ts). The same cases for both (web/src/jours-perdus-accord.test.ts)."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from collector.review import days_between, not_compared

CASES = json.loads((Path(__file__).parents[1] / "web/src/__fixtures__/jours-perdus.json").read_text("utf-8"))["cas"]


def _spans(spans: list[list[str]]) -> set[str]:
    return {d for a, b in spans for d in days_between(a, b)}


@pytest.mark.parametrize("case", CASES, ids=[c["nom"] for c in CASES])
def test_the_collector_leaves_out_what_the_app_does(case):
    daily = {
        room: {d: 1.0 for d in days_between(p["from"], p["to"]) if d not in _spans(p.get("trous", []))}
        for room, p in case["pieces"].items()
    }
    meta = {"rooms": [{"id": r, "category": "heating"} for r in daily], "stopped_rooms": case.get("arrets", [])}
    store = SimpleNamespace(meta=meta, daily=lambda: daily)
    left, skip = not_compared(store, case["debut"], case["fin"])
    assert (sorted(left), sorted(skip)) == (case["sorties"], sorted(_spans(case["jours"])))
