"""Watchdog of « Collecte quotidienne »: what to do, given the runs of collect.yml.

GitHub's scheduler starts the nightly collection hours late, and sometimes skips it; the alert of
collect.yml is opened by the run itself, so a run that never starts warns nobody
(docs/etudes/virage-2026-12.md § 2.4). .github/workflows/veille-collecte.yml asks the API for the
last runs and gives the answer to this script, which prints one word:

  attendre   a run is queued or in progress
  ok         a run started recently (a failed one has its own alert in collect.yml)
  relancer   no run started for RELANCE_H hours: start the collection
  alerter    none for ALERTE_H hours: start it and open the issue

Reads run states and dates only; no secret, no data.
"""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

# The 04:17 UTC schedule started as late as 11:54 (17 to 25/12/2026): a day and a morning.
RELANCE_H = 32
# Two missed nights: starting it again did not work either, the owner must look.
ALERTE_H = 56

_ON_ITS_WAY = {"queued", "in_progress", "waiting", "requested", "pending"}
# A run that ended without trying to collect.
_DID_NOT_RUN = {"cancelled", "skipped", "stale", "startup_failure"}


def _started(run: object) -> datetime | None:
    if not isinstance(run, dict) or not isinstance(run.get("run_started_at"), str):
        return None
    try:
        when = datetime.fromisoformat(run["run_started_at"].replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=UTC)


def decide(runs: list, now: datetime) -> str:
    """One word for the workflow (module docstring). `runs`: the `workflow_runs` of the API."""
    if any(isinstance(r, dict) and r.get("status") in _ON_ITS_WAY for r in runs):
        return "attendre"
    starts = [s for r in runs if isinstance(r, dict) and r.get("conclusion") not in _DID_NOT_RUN and (s := _started(r))]
    if not starts:
        return "ok"  # never collected (a fork, the template): nothing to watch
    hours = (now - max(starts)).total_seconds() / 3600
    if hours >= ALERTE_H:
        return "alerter"
    return "relancer" if hours >= RELANCE_H else "ok"


def main(argv: list[str]) -> int:
    payload = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    runs = payload.get("workflow_runs") if isinstance(payload, dict) else None
    if not isinstance(runs, list):
        print("veille_collecte: réponse de l'API illisible (workflow_runs absent)", file=sys.stderr)
        return 1
    print(decide(runs, datetime.now(UTC)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
