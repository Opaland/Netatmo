"""#1128: a job stopped by its timeout is cancelled, so no `if: failure()` step runs and the watchdog
ignores it. The collection step has a bound of its own: stopped there, it fails and the alert opens.
"""

from pathlib import Path

import yaml

COLLECT = Path(__file__).resolve().parent.parent / ".github" / "workflows" / "collect.yml"


def test_a_collection_that_hangs_fails_before_the_job_is_cancelled():
    job = yaml.safe_load(COLLECT.read_text(encoding="utf-8"))["jobs"]["collect"]
    steps = job["steps"]
    collect = next(s for s in steps if s.get("id") == "collect")
    # 5 minutes left for the steps around it (installation, push of the token, issues)
    assert 0 < collect.get("timeout-minutes", 0) <= job["timeout-minutes"] - 5
    alert = next(s for s in steps if s.get("name") == "Alerte en cas d'échec")
    assert "failure()" in alert["if"] and steps.index(alert) > steps.index(collect)
