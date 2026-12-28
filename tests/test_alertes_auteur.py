"""The alert steps only act on their own issue: the repository is public, anyone can open one with a title."""

from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def _calls() -> list[tuple[str, int, str]]:
    return [
        (path.name, number, line)
        for path in sorted(WORKFLOWS.glob("*.yml"))
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if "gh issue list" in line
    ]


def test_every_issue_search_is_limited_to_the_issues_of_the_workflows():
    calls = _calls()
    assert calls, "no « gh issue list » found: the test reads nothing"
    loose = [f"{name}:{number}" for name, number, line in calls if "--author app/github-actions" not in line]
    assert loose == []
