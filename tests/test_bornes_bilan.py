"""The bounds of a review's period, written on both sides (AGENTS.md §5): `review.bounds` here, `reviewBounds` in
web/src/review-note.ts (the same values in web/src/review-note.test.ts)."""

from collector.review import bounds


def test_the_bounds_the_app_reads():
    assert bounds("saison-2025-2026") == ("2025-10-01", "2026-04-30")
    assert bounds("annee-2025") == ("2025-01-01", "2025-12-31")
