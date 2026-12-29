"""#725: the unusual day, one rule with the app, and its alert the day after.

- The rule (collector/unusual.py) and the app's (web/src/analysis.ts anomalies, web/src/checks.ts
  notJudged, web/src/away.ts homeAwayHours) are held to the same cases:
  web/src/__fixtures__/unusual-days.json, read here and by web/src/unusual-days.test.ts (AGENTS.md §5).
- The night after an unusual day, outside a home absence, the collector writes its date alone to
  UNUSUAL_FILE; the step « Alerte jour inhabituel » of collect.yml, run here with a fake `gh`, opens or
  comments the issue, at most once per day, and closes it after seven quiet days.

No network, fictitious data only.
"""

from __future__ import annotations

import json
import os
import subprocess
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from collector import __main__ as main
from collector import unusual
from collector.model import HEATING, WATER_HEATER
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/unusual-days.json").read_text(encoding="utf-8"))
WF = ROOT / ".github" / "workflows" / "collect.yml"


# ------------------------------------------------------------------ one rule with the app
def _judge(case: dict) -> tuple[set[str], list[dict]]:
    cats = {r["id"]: r["category"] for r in case["rooms"]}
    last = max(d for days in case["daily"].values() for d in days)
    out = unusual.not_judged(case["daily"], cats, case["estimated"], case["gateway"], last)
    return out, unusual.anomalies(unusual.heating_by_day(case["daily"], cats), case["weather"], out)


@pytest.mark.parametrize("case", VECTOR["cases"], ids=lambda c: c["name"])
def test_same_days_left_out_as_the_app(case):
    assert sorted(_judge(case)[0]) == case["not_judged"]


@pytest.mark.parametrize("case", VECTOR["cases"], ids=lambda c: c["name"])
def test_same_unusual_days_as_the_app(case):
    found = _judge(case)[1]
    assert [a["day"] for a in found] == [a["day"] for a in case["unusual"]]
    for a, e in zip(found, case["unusual"], strict=True):
        for k in ("kwh", "expected", "z"):
            assert a[k] == pytest.approx(e[k], abs=1e-5), (a["day"], k)


@pytest.mark.parametrize("case", VECTOR["cases"], ids=lambda c: c["name"])
def test_same_room_gaps_as_the_app(case):
    """#720: the rooms of a day against their own signature, the app's `roomGaps`."""
    cats = {r["id"]: r["category"] for r in case["rooms"]}
    out = _judge(case)[0]
    assert case["room_gaps"]
    for day, want in case["room_gaps"].items():
        got = unusual.room_gaps(case["daily"], cats, case["weather"], day, out)
        assert [g["room"] for g in got] == [g["room"] for g in want], day
        for g, e in zip(got, want, strict=True):
            for k in ("kwh", "expected"):
                assert g[k] == pytest.approx(e[k], abs=1e-5), (day, g["room"], k)


@pytest.mark.parametrize("case", VECTOR["shown_gaps"], ids=lambda c: f"{c['kwh']} pour {c['expected']}")
def test_same_shown_gap_as_the_app(case):
    """#782 (L1): the gap is said against the bounded expected, the app's shownGap."""
    assert unusual.shown_expected(case) == pytest.approx(case["shown_expected"])
    assert unusual.shown_gap(case) == pytest.approx(case["shown_gap"])


def test_the_shown_gaps_hold_an_expected_below_zero():
    assert any(c["expected"] < 0 for c in VECTOR["shown_gaps"])  # without it, the vector holds nothing


def test_the_vector_has_both_directions_and_every_kind_of_day_left_out():
    found = [a for c in VECTOR["cases"] for a in c["unusual"]]
    assert any(a["z"] > 0 for a in found) and any(a["z"] < 0 for a in found)
    left = set(VECTOR["cases"][0]["not_judged"])
    # estimated, lost, lost water-heater day, power cut, Internet cut across midnight, lone restart
    assert {"2025-12-05", "2025-11-25", "2025-11-02", "2025-12-15", "2025-12-27", "2025-12-28", "2025-11-05"} <= left


def test_same_home_absence_hours_as_the_app():
    assert unusual.home_away_hours(VECTOR["away"]["rooms"]) == VECTOR["away"]["hours"]


def test_the_monthly_analysis_uses_the_same_rule():
    """S-5.6: the AI facts of the month say the unusual days the app shows (no second rule)."""
    src = (ROOT / "collector/insights.py").read_text(encoding="utf-8")
    body = src[
        src.index("def _unusual_days(") : src.index(
            "# ------------------------------------------------------------------ windows"
        )
    ]
    assert "unusual.store_anomalies(store)" in body and "sigma" not in body


# ------------------------------------------------------------------ the day before, from the archive
TODAY = date(2025, 1, 16)  # the night after the 15th


def _store(tmp_path: Path, spike: float = 25, room_cells: dict | None = None) -> Store:
    store = Store(tmp_path, "pw")
    for d in range(1, 16):
        day = f"2025-01-{d:02d}"
        tmean = -2 + d % 10
        store.put("weather", "outdoor", day, None, [tmean - 3, tmean + 3, tmean])
        store.merge("h", day, (40 - 2 * tmean + (spike if d == 15 else 0)) * 1000)
        store.merge("w", day, 4000.0)
    for day, cell in (room_cells or {}).items():
        store.put("roomstate", "rooms", "h", day, cell)
    store.save(
        {"id": "x"},
        [
            {"id": "h", "name": "Salon des fictifs", "category": HEATING},
            {"id": "w", "name": "Cumulus", "category": WATER_HEATER},
        ],
        {},
    )
    return store


def test_an_unusual_day_before_is_found(tmp_path):
    found = unusual.unusual_day(_store(tmp_path), "2025-01-15")
    assert found and found["z"] > 2 and found["kwh"] - found["expected"] > 3


def test_an_ordinary_day_before_gives_nothing(tmp_path):
    assert unusual.unusual_day(_store(tmp_path, spike=0), "2025-01-15") is None
    assert unusual.unusual_day(_store(tmp_path / "b"), "2025-01-14") is None


def test_no_alert_on_a_day_of_home_absence(tmp_path):
    away = {"2025-01-15": {"mode_h": {"away": unusual.ALERT_AWAY_MIN_H}}}
    assert unusual.unusual_day(_store(tmp_path, room_cells=away), "2025-01-15") is None
    short = {"2025-01-15": {"mode_h": {"away": unusual.ALERT_AWAY_MIN_H - 1, "schedule": 18}}}
    assert unusual.unusual_day(_store(tmp_path / "b", room_cells=short), "2025-01-15")


def test_no_alert_on_a_day_not_measured(tmp_path):
    store = _store(tmp_path)
    store.put("2025", "estimated", "h", "2025-01-15", 1)
    assert unusual.unusual_day(store, "2025-01-15") is None
    store = _store(tmp_path / "b")
    store.put("devices", "gateway", "boots", None, ["2024-12-01T10:00", "2025-01-15T06:12"])
    assert unusual.unusual_day(store, "2025-01-15") is None


def test_no_alert_on_a_day_a_heating_room_has_not_filled_yet(tmp_path):
    """M2: room B is late (values up to J-2), room A has J-1: J-1 is not judged, though B's own last
    day is J-2 — its heating is not counted yet, the day would pass for unusual « en dessous »."""

    def store_with_b(path: Path, b_last: int) -> Store:
        store = _store(path, spike=0)
        for d in range(1, b_last + 1):
            store.merge("b", f"2025-01-{d:02d}", (30 - 2 * (-2 + d % 10)) * 1000)
        store.save(
            {"id": "x"}, [*store.meta["rooms"], {"id": "b", "name": "Chambre des fictifs", "category": HEATING}], {}
        )
        return store

    assert unusual.unusual_day(store_with_b(tmp_path / "a", 14), "2025-01-15") is None
    assert "2025-01-15" in unusual._judged(store_with_b(tmp_path / "b", 14))[3]
    # the same household with B on time: the rule still judges the day (nothing unusual)
    assert "2025-01-15" not in unusual._judged(store_with_b(tmp_path / "c", 15))[3]
    # B gone for good (no value in the last ACTIVE_ROOM_DAYS days): the day is judged again
    gone = 15 - unusual.ACTIVE_ROOM_DAYS - 1
    assert "2025-01-15" not in unusual._judged(store_with_b(tmp_path / "d", gone))[3]


def test_the_late_room_window_is_the_app_s():
    assert VECTOR["active_room_days"] == unusual.ACTIVE_ROOM_DAYS


def test_the_night_writes_the_date_alone(tmp_path, monkeypatch):
    path = tmp_path / "unusual.txt"
    monkeypatch.setenv("UNUSUAL_FILE", str(path))
    store = _store(tmp_path / "a")
    unusual.write_unusual_file(main._unusual_yesterday(store, "Europe/Paris", TODAY))
    assert path.read_text(encoding="utf-8") == "2025-01-15\n"  # no value, no room
    unusual.write_unusual_file(main._unusual_yesterday(_store(tmp_path / "b", spike=0), "Europe/Paris", TODAY))
    assert path.read_text(encoding="utf-8") == ""


def test_a_failure_of_the_rule_never_loses_the_night(tmp_path, monkeypatch, capsys):
    def boom(*_a):
        raise ValueError("Salon des fictifs 42 kWh")

    monkeypatch.setattr(unusual, "unusual_day", boom)
    assert main._unusual_yesterday(_store(tmp_path), "Europe/Paris", TODAY) is None
    out = capsys.readouterr()
    assert "ValueError" in out.out + out.err and "Salon" not in out.out + out.err


def test_the_collection_writes_the_file_after_the_save():
    src = (ROOT / "collector/__main__.py").read_text(encoding="utf-8")
    sync = src[src.index("def cmd_sync(") : src.index("def _unusual_yesterday(")]
    assert sync.index("changed = syncer.save(home, extra)") < sync.index(
        "write_unusual_file(_unusual_yesterday(store, home.timezone))"
    )


# ------------------------------------------------------------------ the workflow step
STEP = "Alerte jour inhabituel"


def _step_lines() -> list[str]:
    lines = WF.read_text(encoding="utf-8").splitlines()
    i = lines.index(f"      - name: {STEP}")
    out = [lines[i]]
    for line in lines[i + 1 :]:
        if line.strip() and len(line) - len(line.lstrip()) <= 6:
            break
        out.append(line)
    return out


def _script() -> str:
    step = _step_lines()
    i = next(k for k, line in enumerate(step) if line.strip() == "run: |")
    body = step[i + 1 :]
    pad = min(len(line) - len(line.lstrip()) for line in body if line.strip())
    return "\n".join(line[pad:] for line in body) + "\n"


FAKE_GH = """#!/bin/bash
all="$*"
echo "${all//$'\\n'/ }" >> "$GH_LOG"  # one line per call, the body's lines joined
case "$*" in
  "issue list"*) echo "$FAKE_NUM" ;;
  *"/comments --jq"*"created_at"*) [ -n "$FAKE_COMMENT_AT" ] && echo "$FAKE_COMMENT_AT" ;;
  *"/comments --jq"*".body"*) [ -n "$FAKE_COMMENTS" ] && echo "$FAKE_COMMENTS" ;;
  *"--jq .body") echo "$FAKE_BODY" ;;
  *"--jq .created_at") echo "$FAKE_CREATED" ;;
esac
exit 0
"""


def _ago(days: float) -> str:
    return (datetime.now(UTC) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _run(tmp_path: Path, day: str = "", **fake: str) -> str:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    gh = bin_dir / "gh"
    gh.write_text(FAKE_GH, encoding="utf-8")
    gh.chmod(0o755)
    file = tmp_path / "unusual.txt"
    file.write_text(f"{day}\n" if day else "", encoding="utf-8")
    log = tmp_path / "gh.log"
    log.write_text("", encoding="utf-8")
    env = {
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "fictif/depot",
        "OWNER": "fictif",
        "MENTION": "fictif",
        "APP_URL": fake.pop("APP_URL", ""),
        "UNUSUAL_FILE": str(file),
        "GH_LOG": str(log),
        "PUSH_FILE": str(tmp_path / "push.txt"),  # #800: the word for the phones
        **{f"FAKE_{k.upper()}": v for k, v in fake.items()},
    }
    result = subprocess.run(["bash", "-e", "-c", _script()], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
    return log.read_text(encoding="utf-8")


def _writes(log: str) -> list[str]:
    return [line for line in log.splitlines() if line.startswith(("issue create", "issue comment", "issue close"))]


def test_the_step_runs_on_success_only_and_reads_the_file():
    step = "\n".join(_step_lines())
    assert "success() && steps.check.outputs.configured == 'true'" in step
    assert "UNUSUAL_FILE: ${{ runner.temp }}/unusual.txt" in step
    collect = WF.read_text(encoding="utf-8")
    sync = collect[
        collect.index("      - name: Collecte") : collect.index("      - name: Commit des données chiffrées")
    ]
    assert "UNUSUAL_FILE: ${{ runner.temp }}/unusual.txt" in sync


def test_a_first_unusual_day_opens_the_issue_with_the_date_and_the_link(tmp_path):
    log = _run(tmp_path, "2026-12-02", num="")
    [create] = _writes(log)
    assert create.startswith("issue create") and "⚠️ Jour inhabituel" in create
    assert "https://fictif.github.io/depot/#historique-jours-2026-12-02" in create
    assert "Le 2026-12-02," in create


def test_the_link_follows_the_address_of_the_app(tmp_path):
    log = _run(tmp_path, "2026-12-02", num="", APP_URL="https://energie.example/")
    assert "https://energie.example/#historique-jours-2026-12-02" in _writes(log)[0]


def test_a_new_unusual_day_comments_the_open_issue(tmp_path):
    log = _run(tmp_path, "2026-12-03", num="7", body="Le 2026-12-02, …", comments="")
    [comment] = _writes(log)
    assert comment.startswith("issue comment 7") and "Le 2026-12-03," in comment


@pytest.mark.parametrize("where", ["body", "comments"])
def test_a_day_already_told_is_not_told_again(tmp_path, where):
    told = {"body": "Le 2026-12-01, …", "comments": "Le 2026-12-01, …"}
    told[where] = "@fictif\n\nLe 2026-12-03, le chauffage…"
    assert _writes(_run(tmp_path, "2026-12-03", num="7", **told)) == []


@pytest.mark.parametrize(
    "fake,closed",
    [
        ({"comment_at": _ago(8)}, True),
        ({"comment_at": _ago(3)}, False),
        ({"comment_at": "", "created": _ago(10)}, True),
        ({"comment_at": "", "created": _ago(6.5)}, False),
    ],
)
def test_the_issue_closes_after_seven_quiet_days(tmp_path, fake, closed):
    writes = _writes(_run(tmp_path, "", num="7", **fake))
    if closed:
        assert len(writes) == 1 and writes[0].startswith("issue close 7")
    else:
        assert writes == []


def test_nothing_without_an_issue_nor_a_day(tmp_path):
    assert _writes(_run(tmp_path, "", num="")) == []


@pytest.mark.parametrize("bad", ["Salon", "42", "2026-12-02 Salon 30 kWh"])
def test_anything_but_a_date_is_never_published(tmp_path, bad):
    assert _writes(_run(tmp_path, bad, num="")) == []
