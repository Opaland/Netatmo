"""#750: « jeton à renouveler », one rule for the collector's issue and for the app.

The cases are shared with web/src/freshness.test.ts (web/src/__fixtures__/renew-cases.json),
and the issue « 🔑 Jeton à renouveler » links to the page where the secret is typed."""

import json
import os
import shutil
import stat
import subprocess
from datetime import date
from pathlib import Path

import pytest
import yaml

from collector.reglages import EXPIRY_WARNING_DAYS, Sources, expiry_alerts, to_renew

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/renew-cases.json").read_text(encoding="utf-8"))
SITE = "https://opaland.github.io/Netatmo/#parametres-sources"


def test_same_threshold_as_the_app():
    assert VECTOR["days"] == EXPIRY_WARNING_DAYS
    src = (ROOT / "web/src/freshness.ts").read_text(encoding="utf-8")
    assert f"export const RENEW_WARNING_DAYS = {VECTOR['days']};" in src


@pytest.mark.parametrize("case", VECTOR["cases"], ids=[c["what"] for c in VECTOR["cases"]])
def test_shared_cases(case):
    today = date.fromisoformat(case["today"])
    assert to_renew(case["sources"], today) == case["renew"]
    # the issue's lines name exactly these sources, in this order
    lines = expiry_alerts(case["sources"], today)
    assert [line.split(" : ")[0].removeprefix("Renouveler le jeton ") for line in lines] == case["renew"]


def test_sources_alerts_use_the_rule():
    s = Sources({"ia": {"auth_expired": True, "error": "2026-11-01T04:12:00+00:00"}})
    assert s.alerts(date(2026, 11, 9)) == expiry_alerts(s.state, date(2026, 11, 9))
    assert len(s.alerts(date(2026, 11, 9))) == 1


def test_an_unreadable_date_is_not_a_crash():
    assert to_renew({"linky": {"expires": "bientôt"}}, date(2026, 11, 9)) == []


def _step(name: str) -> str:
    workflow = yaml.safe_load((ROOT / ".github/workflows/collect.yml").read_text(encoding="utf-8"))
    steps = workflow["jobs"]["collect"]["steps"]
    return next(s for s in steps if s.get("name") == name)["run"]


def test_the_issue_links_to_the_sources_page(tmp_path):
    """The step runs with a fake `gh` that records the issue it is asked to open."""
    bash = shutil.which("bash")
    if not bash:
        pytest.skip("bash absent")
    fake = tmp_path / "bin" / "gh"
    fake.parent.mkdir()
    fake.write_text(
        '#!/bin/sh\nif [ "$1 $2" = "issue create" ]; then printf "%s\\n" "$@" > "$GH_OUT"; fi\n', encoding="utf-8"
    )
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    renew = tmp_path / "renew.txt"
    renew.write_text("- Renouveler le jeton linky : refusé depuis le 2026-11-08 — …\n", encoding="utf-8")
    out = tmp_path / "issue.txt"
    env = {
        **os.environ,
        "PATH": f"{fake.parent}{os.pathsep}{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "Opaland/Netatmo",
        "MENTION": "personne-fictive",  # #229: ALERT_LOGIN, not the account of the repository
        "RENEW_FILE": str(renew),
        "GH_OUT": str(out),
        "PUSH_FILE": str(tmp_path / "push.txt"),  # #800: the word for the phones
    }
    subprocess.run([bash, "-e", "-c", _step("Alerte jetons à renouveler")], env=env, check=True)
    body = out.read_text(encoding="utf-8")
    assert "🔑 Jeton à renouveler" in body
    assert SITE in body
    assert "@personne-fictive un jeton" in body
    assert "Renouveler le jeton linky" in body
