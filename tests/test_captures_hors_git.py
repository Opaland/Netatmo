"""D149: the reference captures (web/e2e/screenshots/) are no longer versioned.

They made two thirds of the growth of the repository (170 MB of the last 246, 26/12/2026,
docs/etudes/virage-conseiller.md § 3) and no check ever compared them: the CI publishes them as the
artifact « captures-demo ». A capture committed again would bring the growth back, and binary
conflicts between two pull requests that touch the same screen.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


def test_no_capture_is_versioned():
    out = subprocess.run(
        ["git", "ls-files", "--", "web/e2e/screenshots", "web/e2e/screenshots-poste"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    assert out.stdout.split() == []


def test_git_ignores_both_capture_folders():
    ignored = (ROOT / ".gitignore").read_text(encoding="utf-8").split()
    assert "web/e2e/screenshots/" in ignored and "web/e2e/screenshots-poste/" in ignored


def test_the_ci_still_publishes_the_captures():
    ci = yaml.safe_load((ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8"))
    uploads = [
        s["with"]
        for job in ci["jobs"].values()
        for s in job["steps"]
        if "upload-artifact" in s.get("uses", "") and s["with"]["path"] == "web/e2e/screenshots"
    ]
    assert {u["name"] for u in uploads} >= {"captures-demo"}
    # a review reads them days after the run: a month, not a week
    assert all(u["retention-days"] >= 30 for u in uploads), uploads
