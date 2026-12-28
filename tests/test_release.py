"""The release workflow publishes the version written in web/package.json, once, with its three points."""

import json
import pathlib
import subprocess

import yaml

from scripts import release

ROOT = pathlib.Path(__file__).resolve().parents[1]


def git(repo, *args):
    cmd = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args]
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout.strip()


def commit(repo, version, message):
    (repo / "web").mkdir(exist_ok=True)
    (repo / "web" / "package.json").write_text(json.dumps({"version": version, "m": message}, indent=2))
    git(repo, "add", "-A")
    git(repo, "commit", "-qm", message)
    return git(repo, "rev-parse", "HEAD")


def test_the_release_points_at_the_commit_that_set_the_version(tmp_path):
    git(tmp_path, "init", "-q")
    commit(tmp_path, "3.1.0", "before")
    released = commit(tmp_path, "3.2.0", "release")
    commit(tmp_path, "3.2.0", "a later fix")
    assert release.version(tmp_path) == "3.2.0"
    assert release.commit_of(tmp_path, "3.2.0") == released


def test_the_notes_are_the_three_points_of_the_application():
    lines = release.notes(ROOT).splitlines()
    assert len(lines) == 3
    assert all(line.startswith("- ") and len(line) > 20 and "\\'" not in line for line in lines)


def test_the_workflow_publishes_from_main_only_and_never_twice():
    flow = yaml.safe_load((ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8"))
    assert flow[True] == {"push": {"branches": ["main"]}}  # YAML reads the key « on » as True
    job = flow["jobs"]["release"]
    assert job["permissions"] == {"contents": "write"}
    runs = "\n".join(step.get("run", "") for step in job["steps"])
    assert 'gh release view "v$VERSION"' in runs and 'gh release create "v$VERSION"' in runs
