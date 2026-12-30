"""#750: « jeton à renouveler », one rule for the collector's issue and for the app.

The cases are shared with web/src/freshness.test.ts (web/src/__fixtures__/renew-cases.json),
and the issue « 🔑 Jeton à renouveler » links to the page where the secret is typed."""

import json
import os
import shutil
import stat
import subprocess
from datetime import date, timedelta
from pathlib import Path

import pytest
import yaml

from collector.reglages import EXPIRY_WARNING_DAYS, LINKY_CONSENT_DAYS, Sources, expiry_alerts, to_renew
from collector.resume import _expiry_label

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


def _nights(state: dict, night, first: date, n: int) -> tuple[list[list[str]], dict]:
    """The alert lines of `n` nights in a row, each starting from the state the one before left."""
    lines = []
    for i in range(n):
        s = Sources(state)
        s.now = f"{first + timedelta(days=i)}T04:17:00+00:00"
        s.credential("linky", "tok")
        night(s, i)
        state = s.state
        lines.append(s.alerts(first + timedelta(days=i)))
    return lines, state


def test_a_refused_token_keeps_the_day_of_its_first_refusal():
    """#1175: the same line every night (the issue is only commented when it changes)."""

    def night(s, i):
        # the third night fails for another reason: the token is still refused since the first
        s.failed("linky", "HTTP 503" if i == 2 else "HTTP 401", auth=i != 2)

    lines, state = _nights({}, night, date(2026, 12, 1), 5)
    assert len(lines[0]) == 1 and "refusé depuis le 2026-12-01 —" in lines[0][0]
    assert lines == [lines[0]] * 5
    assert state["linky"]["error"].startswith("2026-12-05")  # the last failure keeps its own date
    # accepted, or replaced: a later refusal starts again
    for change in (lambda s: s.ok("linky"), lambda s: s.credential("linky", "autre")):
        s = Sources(state)
        change(s)
        assert "refused_since" not in s.state["linky"]


def test_a_refusal_known_before_keeps_the_date_it_had():
    old = {"linky": {"auth_expired": True, "error": "2026-11-20T04:12:00+00:00"}}
    old["linky"]["credential"] = _nights({}, lambda s, i: None, date(2026, 12, 1), 1)[1]["linky"]["credential"]
    lines, _ = _nights(old, lambda s, i: s.failed("linky", "HTTP 401", auth=True), date(2026, 12, 1), 2)
    assert all("refusé depuis le 2026-11-20 —" in x[0] for x in lines)


def test_an_expiry_line_changes_only_when_its_date_is_past():
    def night(s, i):
        s.ok("linky")
        s.expiry("linky", "2026-12-20")

    lines, _ = _nights({}, night, date(2026, 12, 18), 5)
    assert lines[0] == lines[1] == lines[2] and "le 2026-12-20 —" in lines[0][0]
    assert lines[3] == lines[4] and "le 2026-12-20 (dépassée) —" in lines[3][0]


def test_a_removed_source_keeps_its_last_success_only():
    """#1186: the Linky secret deleted, with an expiry date and a failing curve."""
    ok = "2026-11-01T04:12:00+00:00"
    failed = {"error": "2026-12-01T04:12:00+00:00", "message": "HTTP 401"}
    s = Sources(
        {
            "linky": {"credential": "abc", "since": "2026-01-01", "expires": "2026-12-20", "ok": ok, **failed},
            "linky-30min": dict(failed),
            "open-meteo": dict(failed),  # no secret: not concerned
            "ia": {"auth_expired": True, **failed},
        }
    )
    s.credential("ia", "clé")
    s.failed("ia", "HTTP 401", auth=True)
    s.forget_removed()
    # #1190: what brings the same secret back is set aside, under a key nothing reads
    aside = {"credential": "abc", "since": "2026-01-01", "on": s.now[:10]}
    assert s.state["linky"] == {"ok": ok, "removed": aside} and "linky-30min" not in s.state
    assert s.state["open-meteo"] == failed
    assert to_renew(s.state, date(2026, 12, 29)) == ["ia"]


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


def _linky_night(state: dict, day: str, secret: str | None) -> dict:
    """One collection: the Linky source read with `secret`, or left out without it."""
    s = Sources(state)
    s.now = f"{day}T04:17:00+00:00"
    if secret:
        s.credential("linky", secret)
        s.ok("linky")
        s.expiry("linky", None, None, LINKY_CONSENT_DAYS)
    s.forget_removed()
    return s.state


def test_a_secret_missing_one_night_keeps_its_estimated_expiry():
    """#1190: the estimated expiry started again from the night the secret came back, three years late."""
    before = _linky_night({}, "2024-02-01", "tok")
    expires = before["linky"]["expires"]
    away = before
    for day in ("2026-12-28", "2026-12-29"):
        away = _linky_night(away, day, None)
        st = away["linky"]
        # really removed, nothing asks for it nor shows a token (#1186; the app: expiryInfo)
        assert not {"credential", "expires", "auth_expired", "since"} & set(st)
        assert to_renew(away, date(2030, 1, 1)) == [] and _expiry_label(st) == "—"
    back = _linky_night(away, "2026-12-30", "tok")["linky"]
    assert back["expires"] == expires and back["since"] == "2024-02-01" and not {"removed", "on"} & set(back)
    # another secret is a new token: a new lifetime
    new = _linky_night(away, "2026-12-30", "autre")["linky"]
    assert new["since"] == "2026-12-30" and new["expires"] > expires and "removed" not in new


def test_a_secret_removed_for_good_is_forgotten_after_a_month():
    """The hash of a deleted secret stayed in the archive for ever."""
    state = _linky_night({}, "2026-01-01", "tok")
    seen = []
    for n in range(1, 40):
        state = _linky_night(state, (date(2026, 1, 1) + timedelta(days=n)).isoformat(), None)
        seen.append("removed" in state["linky"])
    assert seen == [True] * 31 + [False] * 8  # the first night without it, then 30 days
    assert set(state["linky"]) == {"ok"}
