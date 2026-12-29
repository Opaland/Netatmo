"""D191: merge Dependabot pull requests by themselves (workflow « Fusion Dependabot »).

`main` has no branch protection, so GitHub's own auto-merge would guard nothing. One merge at a time,
in the order of CONTRIBUTING.md §3: the branch is first brought up to date with `main`, the CI is run
on that commit, and only a fully green one is merged (squash). Nothing of a pull request is executed
here: the script reads the GitHub API only.

A token of a workflow (GITHUB_TOKEN) starts no `push` or `pull_request` run, hence the CI and the
deployment started by hand; it also may not merge a change of `.github/workflows/`, which waits for
the secret DEPENDABOT_FUSION_TOKEN or for the owner.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

BOT = "dependabot[bot]"
# What .github/dependabot.yml can change; anything else in the diff is left to a human.
ALLOWED = re.compile(
    r"requirements-[\w-]+\.(in|txt)|web/package(-lock)?\.json"
    r"|scripts/nas/copie-locale/Dockerfile|\.github/workflows/[\w.-]+\.yml"
)
CI = Path(__file__).resolve().parents[1] / ".github" / "workflows" / "ci.yml"


def required_jobs(ci: str) -> list[str]:
    """The job ids of ci.yml: each must be green on the commit that is merged."""
    return re.findall(r"^  ([\w-]+):\s*$", ci.split("\njobs:\n", 1)[1], re.M)


def run(gh, jobs: list[str], *, own_token: bool) -> None:
    if gh.main_ci() == "failure":
        print("main est rouge : rien n'est fusionné par-dessus.")
        return
    for pr in sorted(gh.open_pulls(), key=lambda p: p["number"]):
        number = pr["number"]
        if pr["author"] != BOT or not pr["same_repo"]:
            continue
        # A commit of someone else: a human took the branch over. An « update branch » merge is ours.
        if any(a != BOT for a in pr["authors"]):
            print(f"#{number} : un commit qui n'est pas de Dependabot, laissée.")
            continue
        if not pr["files"]:
            continue  # main already has it: Dependabot closes the pull request
        if not all(ALLOWED.fullmatch(f) for f in pr["files"]):
            print(f"#{number} : un fichier inattendu, laissée.")
            continue
        workflows = any(f.startswith(".github/workflows/") for f in pr["files"])
        if workflows and not own_token:
            print(f"#{number} : modifie un workflow, il faut le secret DEPENDABOT_FUSION_TOKEN.")
            continue
        results = pr["checks"]
        # Before the update: a red one is neither brought up to date nor tested again
        if any(r in ("failure", "cancelled", "timed_out", "action_required") for r in results.values()):
            print(f"#{number} : CI rouge, laissée.")
            continue
        if pr["behind"]:
            try:
                gh.update(pr)
            except subprocess.CalledProcessError as err:
                # #1129: a branch in conflict (422) waits for Dependabot; the next ones do not
                if "HTTP 422" not in (err.stderr or ""):
                    raise
                print(f"#{number} : mise à jour refusée (conflit avec main), laissée.")
                continue
            if not own_token:
                gh.dispatch("ci.yml", pr["ref"])
            return  # one at a time: its CI first
        if not results:
            gh.dispatch("ci.yml", pr["ref"])
            return
        if any(job not in results for job in jobs) or any(r is None for r in results.values()):
            print(f"#{number} : CI incomplète ou en cours, attendue.")
            if any(job not in results for job in jobs):
                continue
            return
        if any(r not in ("success", "skipped", "neutral") for r in results.values()):
            continue
        gh.merge(pr)
        if not own_token:
            for workflow in ("ci.yml", "deploy.yml"):
                gh.dispatch(workflow, "main")
        return


class GitHub:
    def __init__(self, repo: str):
        self.repo = repo

    def api(self, path: str, *args: str):
        command = ["gh", "api", f"repos/{self.repo}/{path}", *args]
        out = subprocess.run(command, check=True, capture_output=True, text=True).stdout
        return json.loads(out) if out.strip() else None

    def main_ci(self) -> str | None:
        runs = self.api("actions/workflows/ci.yml/runs?branch=main&status=completed&per_page=100")["workflow_runs"]
        # `branch=main` also matches the `main` of a fork, whose runs come from its pull request (#1127)
        ours = (
            r["conclusion"]
            for r in runs
            if r["event"] != "pull_request" and (r["head_repository"] or {}).get("full_name") == self.repo
        )
        return next((c for c in ours if c in ("success", "failure")), None)

    def open_pulls(self) -> list[dict]:
        pulls = []
        for pr in self.api("pulls?state=open&base=main&per_page=100"):
            if pr["user"]["login"] != BOT:
                continue
            sha = pr["head"]["sha"]
            diff = self.api(f"compare/main...{sha}")
            # Merges of main made by the « update branch » button or call (two parents) are not authorship.
            authors = [(c["author"] or {}).get("login") for c in diff["commits"] if len(c["parents"]) < 2]
            runs = self.api(f"commits/{sha}/check-runs?per_page=100&filter=latest")["check_runs"]
            runs.sort(key=lambda r: r["started_at"] or "")
            pulls.append(
                {
                    "number": pr["number"],
                    "author": pr["user"]["login"],
                    "same_repo": (pr["head"]["repo"] or {}).get("full_name") == self.repo,
                    "ref": pr["head"]["ref"],
                    "sha": sha,
                    "behind": diff["behind_by"],
                    "authors": authors,
                    "files": [f["filename"] for f in diff["files"]],
                    "checks": {r["name"]: r["conclusion"] for r in runs if r["app"]["slug"] == "github-actions"},
                }
            )
        return pulls

    def update(self, pr: dict) -> None:
        self.api(f"pulls/{pr['number']}/update-branch", "-X", "PUT", "-f", f"expected_head_sha={pr['sha']}")

    def merge(self, pr: dict) -> None:
        # `sha`: refused by GitHub if a commit arrived since the checks were read
        self.api(f"pulls/{pr['number']}/merge", "-X", "PUT", "-f", "merge_method=squash", "-f", f"sha={pr['sha']}")

    def dispatch(self, workflow: str, ref: str) -> None:
        self.api(f"actions/workflows/{workflow}/dispatches", "-X", "POST", "-f", f"ref={ref}")


if __name__ == "__main__":
    run(
        GitHub(os.environ["GITHUB_REPOSITORY"]),
        required_jobs(CI.read_text(encoding="utf-8")),
        own_token=os.environ.get("OWN_TOKEN") == "true",
    )
