"""Dependabot pull requests are merged alone, only when green on a branch up to date with main (D191)."""

import importlib.util
import subprocess
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
# By path: the root of the repository is not on sys.path in the CI
_spec = importlib.util.spec_from_file_location("dependabot_fusion", ROOT / "scripts" / "dependabot_fusion.py")
_module = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_module)
required_jobs, run = _module.required_jobs, _module.run
BOT = "dependabot[bot]"
JOBS = ["collector", "web"]


def pull(number=1, **kw):
    pr = {
        "number": number,
        "author": BOT,
        "same_repo": True,
        "ref": f"dependabot/pip/x-{number}",
        "sha": f"s{number}",
        "behind": 0,
        "authors": [BOT],
        "files": ["requirements-lock.txt"],
        "checks": dict.fromkeys(JOBS, "success"),
    }
    return pr | kw


class Fake:
    def __init__(self, *pulls, main="success"):
        self.pulls, self.main, self.actions = list(pulls), main, []

    def open_pulls(self):
        return self.pulls

    def main_ci(self):
        return self.main

    def update(self, pr):
        self.actions.append(("update", pr["number"]))

    def merge(self, pr):
        self.actions.append(("merge", pr["number"]))

    def dispatch(self, workflow, ref):
        self.actions.append(("dispatch", workflow, ref))


def actions(*pulls, main="success", own_token=False):
    fake = Fake(*pulls, main=main)
    run(fake, JOBS, own_token=own_token)
    return fake.actions


def test_a_green_pull_request_is_merged_and_main_is_checked_and_published():
    assert actions(pull()) == [("merge", 1), ("dispatch", "ci.yml", "main"), ("dispatch", "deploy.yml", "main")]


def test_one_merge_at_a_time():
    assert [a for a in actions(pull(2), pull(1)) if a[0] == "merge"] == [("merge", 1)]


def test_a_branch_behind_main_is_updated_and_tested_again_not_merged():
    assert actions(pull(behind=2)) == [("update", 1), ("dispatch", "ci.yml", "dependabot/pip/x-1")]


@pytest.mark.parametrize(
    "refused",
    [
        {"author": "someone"},
        {"same_repo": False},
        {"authors": [BOT, "someone"]},
        {"files": ["collector/sync.py"]},
        {"files": []},  # main already has the change: nothing left to merge
        {"checks": {"collector": "success", "web": "failure"}},
        {"checks": {"collector": "success"}},
        {"checks": {"collector": "success", "web": "success", "other": "failure"}},
    ],
)
def test_what_is_never_merged(refused):
    assert actions(pull(**refused)) == []


def test_a_red_one_does_not_block_the_next():
    red = pull(1, checks={"collector": "failure"})
    assert ("merge", 2) in actions(red, pull(2))


def test_a_running_one_is_waited_for():
    assert actions(pull(1, checks={"collector": None, "web": "success"}), pull(2)) == []


def test_nothing_is_stacked_on_a_red_main():
    assert actions(pull(), main="failure") == []


def test_a_workflow_change_needs_the_dedicated_token():
    pr = pull(files=[".github/workflows/ci.yml"])
    assert actions(pr) == []
    # with that token the merge is a push like any other: nothing to dispatch by hand
    assert actions(pr, own_token=True) == [("merge", 1)]


def test_the_required_jobs_are_the_jobs_of_ci():
    text = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert required_jobs(text) == list(yaml.safe_load(text)["jobs"])


def test_the_workflow_never_runs_the_code_of_a_pull_request():
    text = (ROOT / ".github" / "workflows" / "dependabot-fusion.yml").read_text(encoding="utf-8")
    triggers = yaml.safe_load(text)[True]  # YAML reads « on » as a boolean
    assert set(triggers) == {"workflow_run", "schedule", "workflow_dispatch"}
    assert "ref: main" in text
    assert "workflow_dispatch" in yaml.safe_load((ROOT / ".github" / "workflows" / "ci.yml").read_text("utf-8"))[True]


def test_an_up_to_date_branch_without_any_run_gets_one():
    assert actions(pull(checks={})) == [("dispatch", "ci.yml", "dependabot/pip/x-1")]


def test_the_state_of_main_is_not_read_from_a_fork_or_a_pull_request():
    """#1127: `branch=main` also matches the branch `main` of a fork."""

    def ci_run(conclusion, event="push", repo="o/r"):
        return {"conclusion": conclusion, "event": event, "head_repository": repo and {"full_name": repo}}

    others = [ci_run("success", "pull_request", "x/r"), ci_run("success", "pull_request"), ci_run("success", repo=None)]

    class Api(_module.GitHub):
        def api(self, path, *args):
            return {"workflow_runs": [*others, ci_run("success", repo="x/r"), ci_run("failure")]}

    assert Api("o/r").main_ci() == "failure"


class Refusing(Fake):
    """`gh api` refuses the update of pull request 1 with this message."""

    def __init__(self, message, *pulls):
        super().__init__(*pulls)
        self.message = message

    def update(self, pr):
        if pr["number"] == 1:
            raise subprocess.CalledProcessError(1, ["gh"], stderr=self.message)
        super().update(pr)


def test_a_conflicting_pull_request_does_not_block_the_next():
    """#1129: GitHub answers 422 to the update of a branch in conflict with main."""
    fake = Refusing("gh: merge conflict between base and head (HTTP 422)", pull(1, behind=1), pull(2))
    run(fake, JOBS, own_token=True)
    assert fake.actions == [("merge", 2)]


def test_another_refusal_of_the_update_still_fails_the_run():
    fake = Refusing("gh: Resource not accessible by integration (HTTP 403)", pull(1, behind=1), pull(2))
    with pytest.raises(subprocess.CalledProcessError):
        run(fake, JOBS, own_token=True)


def test_a_red_pull_request_is_not_updated_nor_tested_again():
    """CONTRIBUTING.md §3: a red pull request is left alone, behind main or not."""
    red = pull(1, behind=2, checks={"collector": "failure", "web": "success"})
    assert actions(red, pull(2)) == actions(pull(2))
