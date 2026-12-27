"""D102: the facts sent to the AI compare a month « à climat égal » as the app does."""

import json
from pathlib import Path

import pytest

from collector import insights

CASES = json.loads(
    (Path(__file__).parent.parent / "web/src/__fixtures__/climat-mois.json").read_text(encoding="utf-8")
)["cas"]


@pytest.mark.parametrize("case", CASES, ids=[c["nom"] for c in CASES])
def test_month_change_at_equal_climate(case):
    change = insights._per_dju_change(case["kwh"], case["dju"], case["kwh_avant"], case["dju_avant"])
    assert (None if change is None else round(change[2])) == case["evolution"]
