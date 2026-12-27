"""D102: the facts sent to the AI compare a month « à climat égal » as the app does."""

import json
from pathlib import Path

import pytest

from collector import insights

ROOT = Path(__file__).parent.parent
CASES = json.loads((ROOT / "web/src/__fixtures__/climat-mois.json").read_text(encoding="utf-8"))["cas"]


@pytest.mark.parametrize("case", CASES, ids=[c["nom"] for c in CASES])
def test_month_change_at_equal_climate(case):
    change = insights._per_dju_change(case["kwh"], case["dju"], case["kwh_avant"], case["dju_avant"])
    assert (None if change is None else round(change[2])) == case["evolution"]


def test_the_texts_that_name_the_month_threshold_quote_it():
    """#871 L18: since D102 a month needs 20 degree days; the comment of the week's threshold (week.ts) and
    the rows D90 and D126 of the decisions still said 5."""
    month = json.loads((ROOT / "collector/climat.json").read_text(encoding="utf-8"))["month_min_dju"]
    week = (ROOT / "web/src/week.ts").read_text(encoding="utf-8")
    comment = week[: week.index("export const WEEK_MIN_DJU")].rsplit("/**", 1)[1]
    rows = (ROOT / "docs/bmad/decisions.md").read_text(encoding="utf-8").splitlines()
    d90, d126 = (next(r for r in rows if r.startswith(f"| {n} |")).split(" | ")[2] for n in ("D90", "D126"))
    for text in (comment, d90, d126):
        assert f"{month} DJU pour un mois" in text or f"month's threshold is {month} DJU" in text, text
