"""The watchdog of the nightly collection (.github/workflows/veille-collecte.yml).

GitHub's scheduler starts « Collecte quotidienne » hours late, sometimes not at all, and the alert
of collect.yml is opened by the run itself: a run that never starts warns nobody
(docs/etudes/virage-2026-12.md § 2.4). The watchdog reads the runs of collect.yml and decides, with
one pure rule (scripts/veille_collecte.py): wait, nothing, start the collection again, or open an issue.

No network: the runs are made up.
"""

from __future__ import annotations

import json
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import veille_collecte as veille  # noqa: E402

WF = ROOT / ".github" / "workflows" / "veille-collecte.yml"
COLLECT = ROOT / ".github" / "workflows" / "collect.yml"
SCRIPT = ROOT / "scripts" / "veille_collecte.py"
NOW = datetime(2026, 12, 27, 9, 0, tzinfo=UTC)


def run(hours_ago: float, status: str = "completed", conclusion: str | None = "success") -> dict:
    started = NOW - timedelta(hours=hours_ago)
    return {"status": status, "conclusion": conclusion, "run_started_at": started.strftime("%Y-%m-%dT%H:%M:%SZ")}


def test_a_collection_of_this_night_needs_nothing():
    assert veille.decide([run(4.5)], NOW) == "ok"
    # the latest run counts, wherever it is in the list
    assert veille.decide([run(200), run(4.5), run(100)], NOW) == "ok"


def test_a_failed_collection_is_not_started_again():
    # collect.yml opens its own issue on a failure: starting it three more times a day would only add comments
    assert veille.decide([run(4.5, conclusion="failure"), run(28)], NOW) == "ok"


def test_no_run_since_yesterday_starts_the_collection():
    assert veille.decide([run(veille.RELANCE_H + 0.1)], NOW) == "relancer"
    assert veille.decide([run(veille.RELANCE_H - 0.1)], NOW) == "ok"


def test_a_cancelled_or_skipped_run_did_not_collect():
    late = run(veille.RELANCE_H + 3)
    assert veille.decide([run(2, conclusion="cancelled"), run(3, conclusion="skipped"), late], NOW) == "relancer"


def test_a_run_on_its_way_is_waited_for():
    for status in ("queued", "in_progress", "waiting", "requested", "pending"):
        assert veille.decide([run(0.1, status=status, conclusion=None), run(40)], NOW) == "attendre"


def test_two_days_without_a_run_open_the_issue():
    assert veille.decide([run(veille.ALERTE_H + 0.1)], NOW) == "alerter"
    assert veille.decide([run(veille.ALERTE_H - 0.1)], NOW) == "relancer"


def test_a_repository_that_never_collected_is_left_alone():
    # a fork, the template: nothing to watch until a first collection has run
    assert veille.decide([], NOW) == "ok"


def test_an_unreadable_run_is_skipped_not_trusted():
    unreadable = {"status": "completed", "conclusion": "success", "run_started_at": "hier"}
    bad = [unreadable, {"status": "completed"}, "x", None]
    assert veille.decide([*bad, run(veille.ALERTE_H + 1)], NOW) == "alerter"
    assert veille.decide(bad, NOW) == "ok"


def test_the_thresholds_leave_room_for_a_late_schedule():
    # the 04:17 run started as late as 11:54 UTC (17 to 25/12/2026): a day and a morning before a relaunch
    assert 30 <= veille.RELANCE_H < veille.ALERTE_H <= 72


def test_the_command_reads_the_api_answer(tmp_path):
    now = datetime.now(UTC)
    old = (now - timedelta(hours=veille.RELANCE_H + 2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    f = tmp_path / "runs.json"
    one = {"status": "completed", "conclusion": "success", "run_started_at": old}
    f.write_text(json.dumps({"total_count": 1, "workflow_runs": [one]}))
    out = subprocess.run([sys.executable, str(SCRIPT), str(f)], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "relancer"


@pytest.mark.parametrize("content", ["", "{", "[]", '{"workflow_runs": 3}'])
def test_the_command_fails_on_an_answer_it_cannot_read(tmp_path, content):
    f = tmp_path / "runs.json"
    f.write_text(content)
    out = subprocess.run([sys.executable, str(SCRIPT), str(f)], capture_output=True, text=True)
    assert out.returncode != 0 and out.stdout.strip() == ""


# ------------------------------------------------------------------ the workflow
def _wf() -> dict:
    return yaml.safe_load(WF.read_text(encoding="utf-8"))


def test_the_watchdog_runs_at_other_hours_than_the_collection():
    crons = [s["cron"] for s in _wf()[True]["schedule"]]  # « on: » is read as True by YAML 1.1
    collect = [s["cron"] for s in yaml.safe_load(COLLECT.read_text(encoding="utf-8"))[True]["schedule"]]
    hours = {h for c in crons for h in c.split()[1].split(",")}
    assert len(hours) >= 2, "one late schedule must not silence the watchdog too"
    assert not hours & {c.split()[1] for c in collect}
    # the top of the hour is the busiest minute of the scheduler
    assert all(c.split()[0] not in ("0", "30") for c in crons)


def test_the_watchdog_holds_no_secret_and_the_least_rights():
    text = WF.read_text(encoding="utf-8")
    assert "secrets." not in text
    job = _wf()["jobs"]["veille"]
    assert job["permissions"] == {"actions": "write", "issues": "write", "contents": "read"}
    assert job["timeout-minutes"] <= 10


def test_the_watchdog_decides_with_the_script_and_starts_collect_yml():
    steps = _wf()["jobs"]["veille"]["steps"]
    runs = "\n".join(s.get("run", "") for s in steps)
    assert "actions/workflows/collect.yml/runs" in runs and "scripts/veille_collecte.py" in runs
    assert "gh workflow run collect.yml" in runs
    relance = next(s for s in steps if "gh workflow run collect.yml" in s.get("run", ""))
    assert "relancer" in relance["if"] and "alerter" in relance["if"]


def test_the_issue_opens_once_and_closes_by_itself():
    steps = {s.get("name"): s for s in _wf()["jobs"]["veille"]["steps"]}
    alert, close = steps["Alerte"], steps["Fermeture de l'alerte"]
    assert "alerter" in alert["if"] and "gh issue create" in alert["run"] and "gh issue list" in alert["run"]
    assert "ok" in close["if"] and "gh issue close" in close["run"]
    # the same title on both sides
    title = 'title="⏰ La collecte quotidienne ne démarre plus"'
    assert title in alert["run"] and title in close["run"]


def test_the_checkout_is_pinned_like_collect_yml():
    uses = [s["uses"] for s in _wf()["jobs"]["veille"]["steps"] if "uses" in s]
    collect = yaml.safe_load(COLLECT.read_text(encoding="utf-8"))["jobs"]["collect"]["steps"]
    pinned = [s["uses"] for s in collect if "checkout" in s.get("uses", "")]
    assert uses == pinned[:1]
