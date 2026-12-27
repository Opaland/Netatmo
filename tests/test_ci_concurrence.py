"""CI runs of a superseded pull-request commit are cancelled; a run on main never is.

A stale run holds runners the last commit is waiting for (the queue of 2026-12-27: sixteen runs,
several on commits already replaced). Only the last commit of a pull request can be merged, so the
older runs prove nothing; on main every commit keeps its own run (the start-up hook reads it).
"""

from pathlib import Path

import pytest
import yaml

CI = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "ci.yml"


def concurrency_faults(text: str) -> list[str]:
    block = yaml.safe_load(text).get("concurrency")
    if not isinstance(block, dict):
        return ["pas de concurrency au niveau du workflow"]
    faults = []
    group = str(block.get("group", ""))
    if "github.event.pull_request.number" not in group:
        faults.append("le groupe ne dépend pas du numéro de la PR")
    if "github.sha" not in group:
        faults.append("le groupe d'un push sur main n'est pas son commit")
    if str(block.get("cancel-in-progress", "")).replace(" ", "") != "${{github.event_name=='pull_request'}}":
        faults.append("l'annulation n'est pas réservée aux pull requests")
    return faults


def test_a_new_push_to_a_pull_request_cancels_its_older_runs():
    assert concurrency_faults(CI.read_text(encoding="utf-8")) == []


@pytest.mark.parametrize(
    ("old", "new"),
    [
        ("concurrency:\n", "env:\n"),
        ("github.event.pull_request.number || ", ""),
        (" || github.sha", ""),
        ("cancel-in-progress: ${{ github.event_name == 'pull_request' }}", "cancel-in-progress: true"),
    ],
)
def test_the_rule_is_seen_red(old, new):
    text = CI.read_text(encoding="utf-8")
    assert old in text
    assert concurrency_faults(text.replace(old, new)) != []
