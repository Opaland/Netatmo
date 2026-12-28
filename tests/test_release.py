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


def test_the_notes_open_with_the_three_points_of_the_application():
    text = release.notes(ROOT, release.version(ROOT))
    lines = text.split("\n## ")[0].splitlines()[2:]
    assert text.startswith("## En bref\n") and len(lines) == 3
    assert all(line.startswith("- ") and len(line) > 20 and "\\'" not in line for line in lines)


def test_the_notes_sort_every_entry_by_part_then_type(tmp_path):
    (tmp_path / "web" / "src").mkdir(parents=True)
    (tmp_path / "web" / "src" / "version.ts").write_text("export const WHATS_NEW = [\n  'un point',\n];\n")
    (tmp_path / "CHANGELOG.md").write_text(
        "## Après\n\n### Application\n\n#### Bugs corrigés\n\n- **Plus tard.**\n\n"
        "## v1.0.0 — x\n\n### Moteur (collecteur)\n\n#### Bugs corrigés\n\n- **Collecte réparée** (#7, D1)"
        " : détail (#99).\n\n"
        "### Application\n\n#### Nouveautés : fonctionnalités\n\n- **Un écran.**\n  Détail long.\n\n"
        "#### Enablers techniques\n\n- Sans titre gras. Suite.\n\n## v0.9.0 — y\n\n- **Ancien**\n",
        encoding="utf-8",
    )
    assert release.notes(tmp_path, "1.0.0") == (
        "## En bref\n\n- un point\n\n## Application\n\n### Nouveautés\n\n- Un écran\n\n"
        "<details>\n<summary>Technique (1)</summary>\n\n- Sans titre gras\n\n</details>\n\n"
        "## Moteur (la collecte des données)\n\n### Corrections\n\n- Collecte réparée (#7)"
    )


def test_the_workflow_publishes_from_main_only_and_creates_once():
    flow = yaml.safe_load((ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8"))
    assert flow[True] == {"push": {"branches": ["main"]}}  # YAML reads the key « on » as True
    job = flow["jobs"]["release"]
    assert job["permissions"] == {"contents": "write"}
    runs = "\n".join(step.get("run", "") for step in job["steps"])
    assert 'gh release view "v$VERSION"' in runs and 'gh release create "v$VERSION"' in runs
    assert 'gh release edit "v$VERSION"' in runs  # a rewritten CHANGELOG section reaches the page
