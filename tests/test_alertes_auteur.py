"""The alert steps only act on their own issue: the repository is public, anyone can open one with a title."""

import re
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


def test_every_mention_follows_alert_login():
    """#229: an organisation is not notified by its name. One rule per workflow (MENTION), and no alert
    that mentions the account of the repository directly."""
    direct, users = [], set()
    for path in sorted(WORKFLOWS.glob("*.yml")):
        text = path.read_text(encoding="utf-8")
        direct += [f"{path.name}: {m}" for m in re.findall(r"@\$\{\{[^}]*\}\}|@\$\{?OWNER\b", text)]
        if "@$MENTION" in text:
            users.add(path.name)
            assert "\nenv:\n  MENTION: ${{ vars.ALERT_LOGIN || github.repository_owner }}\n" in text, path.name
    assert direct == []
    assert users == {"collect.yml", "veille-collecte.yml"}
