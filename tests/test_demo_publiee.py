"""The committed demo (web/public/demo) says what the generator says: its example of « Analyse IA »
used to contradict « Expliquer un mois » after the text was fixed in demo.py only."""

from pathlib import Path

from collector.demo import EXAMPLE_INSIGHT
from collector.storage import Store

PUBLISHED = Path(__file__).resolve().parents[1] / "web" / "public" / "demo"


def test_published_example_is_the_text_of_the_generator():
    assert Store(PUBLISHED, "demo").doc("insights")["markdown"] == EXAMPLE_INSIGHT
