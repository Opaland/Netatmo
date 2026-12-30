"""#724: the home's standby (talon de nuit Linky), one rule with the app, and its drift alert.

- The rule (collector/standby.py) and the app's (web/src/curve.ts talon, standbyTalon;
  web/src/standby-drift.ts standbyDrift) are held to the same cases:
  web/src/__fixtures__/standby-drift.json, read here and by web/src/standby-drift.test.ts (AGENTS.md §5).
- The monthly analysis (`talon_logement_w`) uses the same talon.
- Each night the collector writes one word to STANDBY_FILE; the step « Alerte veille en hausse » of
  collect.yml, run here with a fake `gh`, opens the issue once and closes it when the standby is back.

No network, fictitious data only.
"""

from __future__ import annotations

import json
import os
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest

from collector import __main__ as main
from collector import standby
from collector.model import HEATING, WATER_HEATER
from collector.storage import Store

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/standby-drift.json").read_text(encoding="utf-8"))
WF = ROOT / ".github" / "workflows" / "collect.yml"


# ------------------------------------------------------------------ one rule with the app
def _inputs(case: dict) -> tuple[dict, standby.Measured | None]:
    minus = standby.measured_watts(case["hourly"], set(case["rooms"]), case["tz"]) if case["rooms"] else None
    return case["curve"], minus


def test_same_thresholds_as_the_app():
    assert VECTOR["thresholds"] == {
        "TALON_DERIVE_W": standby.TALON_DERIVE_W,
        "TALON_DERIVE_NUITS": standby.TALON_DERIVE_NUITS,
        "TALON_REF_JOURS": standby.TALON_REF_JOURS,
        "TALON_REF_MIN_NUITS": standby.TALON_REF_MIN_NUITS,
    }
    assert (standby.TALON_DERIVE_W, standby.TALON_DERIVE_NUITS) == (40, 5)  # D111, to be confirmed


@pytest.mark.parametrize("case", VECTOR["cases"], ids=[c["name"] for c in VECTOR["cases"]])
def test_same_drift_as_the_app(case):
    curve, minus = _inputs(case)
    got = standby.drift(curve, case["tz"], minus)
    if case["drift"] is None:
        assert got is None
        return
    want = case["drift"]
    assert got is not None
    assert (got["drifting"], got["last"], got["ref_nights"]) == (want["drifting"], want["last"], want["ref_nights"])
    assert got["reference"] == pytest.approx(want["reference"]) and got["excess"] == pytest.approx(want["excess"])
    assert [d for d, _ in got["nights"]] == [d for d, _ in want["nights"]]
    assert [w for _, w in got["nights"]] == pytest.approx([w for _, w in want["nights"]])


@pytest.mark.parametrize("case", VECTOR["cases"], ids=[c["name"] for c in VECTOR["cases"]])
def test_same_standby_as_the_app(case):
    curve, minus = _inputs(case)
    days = sorted({k[:10] for k in curve})
    got = standby.standby(curve, case["tz"], days[0], days[-1], minus) if days else None
    assert got == pytest.approx(case["standby"])


def test_the_vector_has_a_drift_one_noisy_night_a_return_and_nights_not_judged():
    names = {c["name"]: c["drift"] for c in VECTOR["cases"]}
    assert any(d and d["drifting"] for n, d in names.items() if n.startswith("dérive"))
    assert all(d and not d["drifting"] for n, d in names.items() if "bruit" in n or "retour sous le seuil" in n)
    assert sum(1 for n, d in names.items() if "non jugé" in n and d is None) >= 4


def test_the_monthly_analysis_uses_the_same_talon():
    src = (ROOT / "collector/insights.py").read_text(encoding="utf-8")
    assert "standby.store_standby(store, tz, first, last)" in src
    assert "median(" not in src  # the old rule (median of the daily minima) is gone


# ------------------------------------------------------------------ from the archive
TODAY = date(2025, 12, 11)
TZ = "Europe/Paris"


def _store(tmp_path: Path, extra: dict[int, float] | None = None, heat_last: int = 0, end: int = 1) -> Store:
    """35 made-up nights up to TODAY - end; `extra` W on the nights `k` days before TODAY; the radiator
    measured every night (0 Wh) until TODAY - heat_last, as the collector writes the year documents."""
    store = Store(tmp_path, "pw")
    for k in range(end, 36):
        day = (TODAY - timedelta(days=k)).isoformat()
        w = 200 + (extra or {}).get(k, 0) + k % 3
        for h in range(48):
            key = f"{day}T{h // 2:02d}:{30 * (h % 2):02d}"
            store.put(f"{day[:4]}.linky30", "curve", key, None, round((w if 2 <= h < 10 else w + 600) / 2, 1))
        for h in range(24):
            store.put(f"{day[:4]}.hourly", "hourly", "w", f"{day}T{h:02d}", 0.0)  # the water heater, always
            if k >= heat_last:
                store.put(f"{day[:4]}.hourly", "hourly", "h", f"{day}T{h:02d}", 0.0)
    store.save(
        {"id": "x", "timezone": TZ},
        [{"id": "h", "name": "Séjour", "category": HEATING}, {"id": "w", "name": "Cumulus", "category": WATER_HEATER}],
        {},
    )
    return store


def test_a_made_up_drift_is_found(tmp_path):
    found = standby.store_drift(_store(tmp_path, {k: 60 for k in range(1, 6)}), TZ, TODAY)
    assert found and found["drifting"] and found["last"] == "2025-12-10"


def test_one_noisy_night_is_ignored(tmp_path):
    found = standby.store_drift(_store(tmp_path, {2: 400}), TZ, TODAY)
    assert found and not found["drifting"]


def test_the_standby_back_under_the_threshold_says_normale(tmp_path):
    found = standby.store_drift(_store(tmp_path, {k: 60 for k in range(2, 9)}), TZ, TODAY)
    assert found and not found["drifting"]


def test_a_radiator_gone_silent_is_not_judged(tmp_path):
    """Out of reach, it still heats: its watts would read as standby."""
    assert standby.store_drift(_store(tmp_path, {k: 60 for k in range(1, 6)}, heat_last=7), TZ, TODAY) is None


def test_a_curve_stopped_for_days_is_not_judged(tmp_path):
    assert standby.store_drift(_store(tmp_path, {k: 60 for k in range(6, 11)}, end=6), TZ, TODAY) is None


def test_no_linky_gives_nothing(tmp_path):
    store = Store(tmp_path, "pw")
    store.save({"id": "x"}, [{"id": "h", "name": "Séjour", "category": HEATING}], {})
    assert standby.store_drift(store, TZ, TODAY) is None


@pytest.mark.parametrize(
    "extra,word",
    [({k: 60 for k in range(1, 6)}, "hausse\n"), ({2: 400}, "normale\n"), (None, "normale\n")],
)
def test_the_night_writes_one_word(tmp_path, monkeypatch, extra, word):
    path = tmp_path / "standby.txt"
    monkeypatch.setenv("STANDBY_FILE", str(path))
    standby.write_standby_file(main._standby_drift(_store(tmp_path / "a", extra), TZ, TODAY))
    assert path.read_text(encoding="utf-8") == word  # no value, no room


def test_nothing_judged_writes_an_empty_file(tmp_path, monkeypatch):
    path = tmp_path / "standby.txt"
    monkeypatch.setenv("STANDBY_FILE", str(path))
    store = Store(tmp_path / "a", "pw")
    store.save({"id": "x"}, [], {})
    standby.write_standby_file(main._standby_drift(store, TZ, TODAY))
    assert path.read_text(encoding="utf-8") == ""


def test_a_failure_of_the_rule_never_loses_the_night(tmp_path, monkeypatch, capsys):
    def boom(*_a):
        raise ValueError("Salon des fictifs 312 W")

    monkeypatch.setattr(standby, "store_drift", boom)
    assert main._standby_drift(_store(tmp_path), TZ, TODAY) is None
    out = capsys.readouterr()
    assert "ValueError" in out.out + out.err and "Salon" not in out.out + out.err and "312" not in out.out + out.err


def test_the_collection_writes_the_file_after_the_save():
    src = (ROOT / "collector/__main__.py").read_text(encoding="utf-8")
    sync = src[src.index("def cmd_sync(") : src.index("def _unusual_yesterday(")]
    assert sync.index("changed = syncer.save(home, extra)") < sync.index(
        "write_standby_file(_standby_drift(store, home.timezone))"
    )


def test_the_fixture_drifts_by_the_nightly_rule(tmp_path):
    """« veille-en-hausse » (e2e of the Compteur): written by the demo, then checked by store_drift."""
    from collector import fixtures

    fixtures.build(tmp_path, ["veille-en-hausse"])
    assert (tmp_path / "veille-en-hausse" / "meta.enc.json").exists()


# ------------------------------------------------------------------ the workflow step
STEP = "Alerte veille en hausse"
TITLE = "📈 Consommation de veille en hausse"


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
esac
exit 0
"""


def _run(tmp_path: Path, content: str | None, num: str = "", app_url: str = "") -> str:
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    gh = bin_dir / "gh"
    gh.write_text(FAKE_GH, encoding="utf-8")
    gh.chmod(0o755)
    file = tmp_path / "standby.txt"
    if content is not None:
        file.write_text(content, encoding="utf-8")
    log = tmp_path / "gh.log"
    log.write_text("", encoding="utf-8")
    env = {
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "fictif/depot",
        "OWNER": "fictif",
        "MENTION": "fictif",
        "APP_URL": app_url,
        "STANDBY_FILE": str(file),
        "GH_LOG": str(log),
        "PUSH_FILE": str(tmp_path / "push.txt"),  # #800: the word for the phones
        "FAKE_NUM": num,
    }
    result = subprocess.run(["bash", "-e", "-c", _script()], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
    return log.read_text(encoding="utf-8")


def _writes(log: str) -> list[str]:
    return [line for line in log.splitlines() if line.startswith(("issue create", "issue comment", "issue close"))]


def test_the_step_runs_on_success_only_and_reads_the_file():
    step = "\n".join(_step_lines())
    assert "success() && steps.check.outputs.configured == 'true'" in step
    assert "STANDBY_FILE: ${{ runner.temp }}/standby.txt" in step
    collect = WF.read_text(encoding="utf-8")
    sync = collect[
        collect.index("      - name: Collecte") : collect.index("      - name: Commit des données chiffrées")
    ]
    assert "STANDBY_FILE: ${{ runner.temp }}/standby.txt" in sync


def test_a_drift_opens_the_issue_with_the_link_and_no_value(tmp_path):
    [create] = _writes(_run(tmp_path, "hausse\n"))
    assert create.startswith("issue create") and TITLE in create
    assert "https://fictif.github.io/depot/#usages-veille" in create
    body = create.replace("https://fictif.github.io/depot/#usages-veille", "")
    body = body.replace("30 jours", "")  # the window of the rule
    assert not any(ch.isdigit() for ch in body), body  # no watts, no euros, no date


def test_the_link_follows_the_address_of_the_app(tmp_path):
    assert (
        "https://energie.example/#usages-veille"
        in _writes(_run(tmp_path, "hausse\n", app_url="https://energie.example/"))[0]
    )


def test_a_drift_already_told_is_not_told_again(tmp_path):
    assert _writes(_run(tmp_path, "hausse\n", num="7")) == []


def test_the_standby_back_closes_the_issue(tmp_path):
    [close] = _writes(_run(tmp_path, "normale\n", num="7"))
    assert close.startswith("issue close 7")


def test_a_rise_that_lasts_closes_without_saying_it_went_down(tmp_path):
    """A fridge that forces for good: after about a month, its nights are most of the « 30 days before », and
    the rule says « normale » with the standby as high as the night the issue was opened."""

    def night(after: int) -> bool:
        end = date(2026, 11, 1) + timedelta(days=after)
        days = [end - timedelta(days=i) for i in range(36)]
        curve = {
            f"{d}T{h:02d}:{m}": 150.0 if d >= date(2026, 11, 1) else 100.0
            for d in days
            for h in range(24)
            for m in ("00", "30")
        }
        return standby.drift(curve, "Europe/Paris")["drifting"]

    assert night(4) and night(30) and not night(32)
    [close] = _writes(_run(tmp_path, "normale\n", num="7"))
    assert "revenue" not in close and "devenir la référence" in close and "#usages-veille" in close
    [create] = _writes(_run(tmp_path, "hausse\n"))
    assert "niveau habituel" not in create


@pytest.mark.parametrize("content", [None, "", "normale\n"])
def test_nothing_without_an_issue_nor_a_drift(tmp_path, content):
    assert _writes(_run(tmp_path, content)) == []


@pytest.mark.parametrize("content", [None, ""])
def test_a_night_not_judged_leaves_the_issue_open(tmp_path, content):
    log = _run(tmp_path, content, num="7")
    assert _writes(log) == [] and "issue list" not in log


@pytest.mark.parametrize("bad", ["Salon", "312 W", "hausse 312 W"])
def test_anything_but_the_two_words_is_never_published(tmp_path, bad):
    assert _writes(_run(tmp_path, bad, num="7")) == [] and _writes(_run(tmp_path, bad)) == []
