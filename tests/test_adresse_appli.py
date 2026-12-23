"""#782 L2: one rule for the address of the app in the public issues — the optional variable APP_URL,
else the Pages address of the repository. Read as text: these tests run without PyYAML."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

COLLECT = (Path(__file__).resolve().parents[1] / ".github/workflows/collect.yml").read_text(encoding="utf-8")


def _steps() -> list[str]:
    return re.split(r"(?m)^      - ", COLLECT)


def test_every_step_that_links_to_the_app_reads_app_url():
    linking = [step for step in _steps() if re.search(r"/#[a-z]", step) and "github.io" in step]
    assert len(linking) == 3  # jeton à renouveler, jour inhabituel, veille en hausse
    for step in linking:
        assert "APP_URL: ${{ vars.APP_URL }}" in step
        assert re.search(r'site="\$\{APP_URL:-https://[^\n]*\.github\.io/[^\n]*"', step)
        assert "${site%/}/#" in step
        assert step.count(".github.io") == 1  # no second way to build the address


@pytest.mark.parametrize(
    "app_url,expected",
    [
        ("", "https://fictif.github.io/depot/#parametres-sources"),
        ("https://energie.example/", "https://energie.example/#parametres-sources"),
    ],
)
def test_the_renewal_page_follows_app_url(app_url, expected):
    bash = shutil.which("bash")
    if not bash:
        pytest.skip("bash absent")
    step = next(s for s in _steps() if s.startswith("name: Alerte jetons à renouveler"))
    lines = [line.strip() for line in step.splitlines()]
    script = "\n".join(line for line in lines if re.match(r"(owner|site|page)=", line)) + '\nprintf %s "$page"'
    env = {**os.environ, "GITHUB_REPOSITORY": "Fictif/depot", "APP_URL": app_url}
    assert subprocess.run([bash, "-e", "-c", script], env=env, capture_output=True, text=True).stdout == expected
