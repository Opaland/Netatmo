"""#1126: a push made with GITHUB_TOKEN starts no other workflow, so rekey.yml publishes itself."""

from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parent.parent / ".github" / "workflows"


def _jobs(name: str) -> dict:
    return yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))["jobs"]


def test_the_site_is_deployed_after_a_rekey_like_after_a_collection():
    collect, deploy = _jobs("collect.yml")["deploy"], _jobs("rekey.yml").get("deploy", {})
    assert deploy.get("uses") == collect["uses"] == "./.github/workflows/deploy.yml"
    assert deploy.get("permissions") == collect["permissions"]
    assert deploy["needs"] == "rekey"


def test_only_when_the_new_data_were_pushed():
    jobs = _jobs("rekey.yml")
    assert jobs.get("deploy", {}).get("if") == "needs.rekey.outputs.pushed == 'true'"
    assert jobs["rekey"]["outputs"] == {"pushed": "${{ steps.commit.outputs.pushed }}"}
    script = next(s for s in jobs["rekey"]["steps"] if s.get("id") == "commit")["run"]
    # after the push: the step stops at a refused push (bash -e), before saying anything
    assert 0 <= script.find("avec_jeton git push") < script.find('echo "pushed=true" >> "$GITHUB_OUTPUT"')
