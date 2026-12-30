"""#729: the budget guards of the calls to Claude, in the harness (`collector/claude_budget.py`, called by
`collector/claude.py` alone): caps per day and per month, circuit breaker, ledger, public alert, and the
rules of the two workflows that reach Claude (concurrency, monthly quota of the review agent).

No network: the client is the harness's FAKE (tests/claude_factice.py); the clock is fixed by the test.
"""

from __future__ import annotations

import contextlib
import json
import os
import re
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml
from claude_factice import KEY, FauxClaude, erreur, reponse
from test_claude import _block, _code, _job, _steps

from collector import __main__ as main
from collector import claude
from collector import claude_budget as cb
from collector.budget import METER
from collector.claude_budget import LEDGER, IABlocked
from collector.insights import ANALYSE, compute_facts, nightly
from collector.model import HEATING
from collector.reglages import Sources
from collector.storage import Store

ROOT = Path(__file__).resolve().parents[1]
WF = ROOT / ".github" / "workflows"
T0 = datetime(2026, 12, 3, 4, 17, tzinfo=UTC)


class Clock:
    def __init__(self, at: datetime = T0) -> None:
        self.at = at

    def __call__(self) -> datetime:
        return self.at

    def add(self, **kw) -> None:
        self.at += timedelta(**kw)


@pytest.fixture(autouse=True)
def meter():
    METER.reset({})  # the per-run cap is #728's: out of the way here
    yield
    METER.reset()


def january(tmp_path) -> Store:
    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("100", f"2024-01-{d:02d}", 10000.0)
    store.save({"id": "h"}, [{"id": "100", "name": "Salon", "category": HEATING}])
    return store


def new_run(clock: Clock, state: dict | None = None) -> None:
    """A new collection: the ledger reopened from what the previous one saved in the meta."""
    METER.reset({})
    LEDGER.open(state, now=clock)


def check(client: FauxClaude) -> None:
    claude.check_key(client)


def ask(store: Store, client: FauxClaude) -> claude.Answer:
    return claude.ask(ANALYSE, store, compute_facts(store, "2024-01"), client)


# ------------------------------------------------------------------ the ledger
def test_the_ledger_counts_calls_tokens_and_cost_per_day_month_and_function(tmp_path):
    clock = Clock()
    new_run(clock)
    store = january(tmp_path)
    client = FauxClaude([reponse("### Bien\n310 kWh.", input_tokens=1000, output_tokens=500)])
    answer = ask(store, client)
    check(client)
    day, month = LEDGER.state["days"]["2026-12-03"], LEDGER.state["months"]["2026-12"]
    for entry in (day, month):
        assert entry["calls"] == 2
        assert entry["input_tokens"] == 1000 and entry["output_tokens"] == 500
        assert entry["cost_usd"] == pytest.approx(answer.usage["cost_usd"]) and entry["cost_usd"] > 0
        assert entry["functions"]["analyse"]["calls"] == 1
        assert entry["functions"]["analyse"]["tokens"] == 1500
        assert entry["functions"]["verification-cle"] == {"calls": 1, "cost_usd": 0.0, "tokens": 0}
    assert day["runs"] == 1


def test_a_failed_request_is_still_counted(tmp_path):
    new_run(Clock())
    with pytest.raises(Exception):  # noqa: B017 - the SDK's own error class
        check(FauxClaude([erreur("500")]))
    assert LEDGER.state["days"]["2026-12-03"]["calls"] == 1


def test_the_ledger_is_kept_in_the_encrypted_meta_and_reopened(tmp_path):
    """The collection saves `ia_budget` in the meta; the next one reopens it (a fresh ledger would
    forget the spending of the month)."""
    clock = Clock()
    new_run(clock)
    check(FauxClaude())
    saved = LEDGER.state
    clock.add(days=1)
    new_run(clock, saved)
    check(FauxClaude())
    assert LEDGER.state["months"]["2026-12"]["calls"] == 2
    assert set(LEDGER.state["days"]) == {"2026-12-03", "2026-12-04"}


# ------------------------------------------------------------------ caps
def test_the_cap_of_the_day_prevents_the_request(monkeypatch):
    monkeypatch.setenv(cb.ENV_DAY, "3")
    clock = Clock()
    client = FauxClaude()
    for _ in range(3):
        new_run(clock, LEDGER.state)
        check(client)
        clock.add(hours=2)
    new_run(clock, LEDGER.state)
    with pytest.raises(IABlocked, match="plafond d'appels du jour") as err:
        check(client)
    assert not err.value.breaker
    assert len(client.retrieved) == 3  # nothing sent
    clock.add(days=1)  # a new day (UTC): the cap of the day resumes by itself
    new_run(clock, LEDGER.state)
    check(client)
    assert len(client.retrieved) == 4


def test_the_budget_of_the_month_prevents_the_request(tmp_path, monkeypatch):
    monkeypatch.setenv(cb.ENV_MONTH, "0.01")
    clock = Clock()
    new_run(clock)
    store = january(tmp_path)
    # 1 000 000 output tokens: 20 USD with the prices of MODEL, far above 0.01
    client = FauxClaude([reponse("### Bien\n310 kWh.", output_tokens=1_000_000)])
    ask(store, client)
    clock.add(hours=3)
    new_run(clock, LEDGER.state)
    with pytest.raises(IABlocked, match="budget du mois") as err:
        ask(store, client)
    assert err.value.guard == "budget-mois"
    with pytest.raises(IABlocked):
        check(client)  # even the free check: the AI is held
    assert len(client.created) == 1 and client.retrieved == []
    clock.at = datetime(2027, 1, 1, 4, 17, tzinfo=UTC)  # the next month: resumes by itself
    new_run(clock, LEDGER.state)
    check(client)
    assert client.retrieved == [claude.MODEL]


def test_a_cap_reached_does_not_fail_the_collection(tmp_path, monkeypatch):
    """The source `ia` says « budget atteint », the night goes on, the issue gets a line without amount."""
    monkeypatch.setenv(cb.ENV_DAY, "0")
    new_run(Clock())
    sources = Sources(None)
    client = FauxClaude()
    row = main._ia(Store(tmp_path, "pw"), KEY, sources, client=client)
    assert client.retrieved == [] and client.created == []
    assert sources.state["ia"]["message"].startswith("budget atteint")
    assert not sources.state["ia"].get("auth_expired")  # not a key to renew
    assert "budget atteint" in row
    assert any("plafond d'appels du jour" in line for line in LEDGER.alert_lines())


# ------------------------------------------------------------------ circuit breaker
def test_a_burst_trips_the_breaker_and_it_stays_open_the_next_day():
    clock = Clock()
    client = FauxClaude()
    new_run(clock)
    for _ in range(cb.BURST_CALLS_HOUR):
        check(client)
        clock.add(minutes=4)
    with pytest.raises(IABlocked, match="disjoncteur") as err:
        check(client)
    assert err.value.breaker and err.value.guard == "rafale-heure"
    assert len(client.retrieved) == cb.BURST_CALLS_HOUR
    for days in (1, 2, 30):  # never resumes by itself
        clock.at = T0 + timedelta(days=days)
        new_run(clock, LEDGER.state)
        with pytest.raises(IABlocked, match="disjoncteur"):
            check(client)
    assert len(client.retrieved) == cb.BURST_CALLS_HOUR


def test_ten_calls_spread_over_more_than_an_hour_do_not_trip():
    clock = Clock()
    client = FauxClaude()
    new_run(clock)
    for _ in range(cb.BURST_CALLS_HOUR + 5):
        check(client)
        clock.add(minutes=7)  # 8 or 9 in any hour
    assert "breaker" not in LEDGER.state


def test_too_many_runs_in_a_day_trip_the_breaker():
    clock = Clock()
    client = FauxClaude()
    for _ in range(cb.BURST_RUNS_DAY):
        new_run(clock, LEDGER.state)
        check(client)
        clock.add(hours=2)
    new_run(clock, LEDGER.state)
    with pytest.raises(IABlocked) as err:
        check(client)
    assert err.value.guard == "runs-jour"
    assert len(client.retrieved) == cb.BURST_RUNS_DAY


def test_an_abnormal_cost_trips_the_breaker(tmp_path):
    clock = Clock()
    store = january(tmp_path)
    for _ in range(3):  # three ordinary requests: the median is known
        new_run(clock, LEDGER.state)
        ask(store, FauxClaude([reponse("### Bien\n310 kWh.", input_tokens=1000, output_tokens=500)]))
        clock.add(hours=3)
    assert "breaker" not in LEDGER.state
    new_run(clock, LEDGER.state)
    big = FauxClaude([reponse("### Bien\n999 kWh.", input_tokens=1000, output_tokens=50_000)])
    ask(store, big)  # the first request is made and its text kept (#841); its rewrite is not
    assert len(big.created) == 1 and "cout-anormal" in LEDGER.blocks()
    clock.add(days=1)
    new_run(clock, LEDGER.state)
    with pytest.raises(IABlocked, match="disjoncteur"):
        check(FauxClaude())


def test_a_cost_just_under_the_factor_does_not_trip():
    new_run(Clock())
    for _ in range(3):
        LEDGER.after_call("analyse", {"cost_usd": 0.01})
    LEDGER.after_call("analyse", {"cost_usd": 0.0499})
    assert "breaker" not in LEDGER.state
    LEDGER.after_call("analyse", {"cost_usd": 0.0501})
    assert LEDGER.state["breaker"]["reason"] == "cout-anormal"


def test_each_ai_function_has_its_own_median():
    """Code review of 03/12, H2: the monthly analysis (max_tokens 16000) is not compared with the short
    notes of the day (max_tokens 1500); and the guard stays armed for each function."""
    new_run(Clock())
    for _ in range(3):
        LEDGER.after_call("jour-inhabituel", {"cost_usd": 0.01})
    LEDGER.after_call("analyse", {"cost_usd": 0.08})
    assert "breaker" not in LEDGER.state
    for _ in range(2):  # three analyses at 0.08 are known
        LEDGER.after_call("analyse", {"cost_usd": 0.08})
    assert "breaker" not in LEDGER.state
    LEDGER.after_call("analyse", {"cost_usd": 0.8})
    assert LEDGER.state["breaker"]["reason"] == "cout-anormal"


def test_a_ledger_with_the_old_single_list_of_costs_is_opened():
    """H2: a ledger saved before the per-function medians (one list for all) is read without failing;
    its mixed costs are dropped, each function rebuilds its own median."""
    new_run(Clock(), {"costs": [0.01, 0.01, 0.01]})
    LEDGER.after_call("analyse", {"cost_usd": 0.08})
    assert "breaker" not in LEDGER.state
    assert LEDGER.state["costs"] == {"analyse": [0.08]}
    new_run(Clock(), {"costs": {"analyse": [0.08, 0.08, 0.08, "x", -1], 3: [0.1], "note": "x"}})
    assert LEDGER.state["costs"] == {"analyse": [0.08, 0.08, 0.08]}
    LEDGER.after_call("analyse", {"cost_usd": 0.8})
    assert LEDGER.state["breaker"]["reason"] == "cout-anormal"


# ------------------------------------------------------------------ rearming
def tripped(clock: Clock) -> dict:
    new_run(clock)
    LEDGER.state["breaker"] = {"since": clock().isoformat(timespec="seconds"), "reason": "rafale-heure"}
    return LEDGER.state


def test_rearming_with_a_date_lets_the_ai_go_again(monkeypatch):
    clock = Clock()
    state = tripped(clock)
    clock.add(days=2)
    monkeypatch.setenv(cb.ENV_REARM, "2026-12-05")
    new_run(clock, state)
    assert LEDGER.rearmed_now and LEDGER.alert_lines() == []
    client = FauxClaude()
    check(client)
    assert client.retrieved == [claude.MODEL]


def test_an_old_or_already_used_date_does_not_rearm(monkeypatch):
    clock = Clock()
    monkeypatch.setenv(cb.ENV_REARM, "2026-12-02")  # left from before the trip
    new_run(clock, tripped(clock))
    assert not LEDGER.rearmed_now and "breaker" in LEDGER.state
    monkeypatch.setenv(cb.ENV_REARM, "2026-12-03")
    new_run(clock, LEDGER.state)
    assert LEDGER.rearmed_now
    # tripped again the same day: the same date, still in place, does not rearm twice
    LEDGER.state["breaker"] = {"since": clock().isoformat(timespec="seconds"), "reason": "runs-jour"}
    new_run(clock, LEDGER.state)
    assert not LEDGER.rearmed_now and "breaker" in LEDGER.state
    monkeypatch.setenv(cb.ENV_REARM, "pas une date")
    new_run(clock, LEDGER.state)
    assert "breaker" in LEDGER.state


def test_rearming_also_clears_the_burst_counters(monkeypatch):
    """Otherwise the run that follows a rearming « runs-jour » would trip again at once."""
    clock = Clock()
    client = FauxClaude()
    for _ in range(cb.BURST_RUNS_DAY + 1):
        new_run(clock, LEDGER.state)
        with contextlib.suppress(IABlocked):
            check(client)
        clock.add(minutes=30)
    assert LEDGER.state["breaker"]["reason"] == "runs-jour"
    monkeypatch.setenv(cb.ENV_REARM, "2026-12-03")
    new_run(clock, LEDGER.state)
    check(client)


# ------------------------------------------------------------------ public alert: never an amount
AMOUNT = re.compile(r"\$|\bUSD\b|€|\bEUR\b|\bdollars?\b|\d+[.,]\d+")


def test_the_public_issue_carries_no_amount(tmp_path, monkeypatch):
    monkeypatch.setenv(cb.ENV_MONTH, "1.5")
    clock = Clock()
    new_run(clock)
    LEDGER.after_call("analyse", {"cost_usd": 1.2345, "input_tokens": 98765, "output_tokens": 4321})
    LEDGER.state["breaker"] = {"since": clock().isoformat(timespec="seconds"), "reason": "cout-anormal"}
    LEDGER.state["months"]["2026-12"]["cost_usd"] = 7.89
    path = tmp_path / "ia.txt"
    monkeypatch.setenv("IA_ALERT_FILE", str(path))
    cb.write_alert_file(LEDGER.alert_lines())
    text = path.read_text(encoding="utf-8")
    assert "disjoncteur" in text and "IA_REARMER" in text and "budget du mois" in text
    assert not AMOUNT.search(text), text
    for value in ("1.2345", "1,2345", "98765", "4321", "7.89", "1.5"):
        assert value not in text
    # the step of collect.yml that turns it into the issue adds no amount either
    step = _step(_lines("collect.yml"), "collect", "Alerte IA bloquée")
    assert "🛑 IA bloquée : budget ou rafale" in step and "IA_ALERT_FILE" in step
    assert not AMOUNT.search(re.sub(r"\$\{\{[^}]*\}\}|\$\(?[A-Za-z_]\w*\)?|\$\(date[^)]*\)", "", step))


def test_the_alert_file_is_empty_when_the_ai_runs(tmp_path, monkeypatch):
    new_run(Clock())
    path = tmp_path / "ia.txt"
    monkeypatch.setenv("IA_ALERT_FILE", str(path))
    cb.write_alert_file(LEDGER.alert_lines())
    assert path.read_text(encoding="utf-8") == ""  # the step then closes the issue


def test_the_alert_step_closes_the_issue_when_the_file_is_empty():
    step = _step(_lines("collect.yml"), "collect", "Alerte IA bloquée")
    assert 'if [ -s "$IA_ALERT_FILE" ]' in step and "gh issue close" in step
    assert "success()" in step


def test_the_collection_passes_the_variables_to_the_collector():
    collect = _step(_lines("collect.yml"), "collect", "Collecte")
    for name in (cb.ENV_DAY, cb.ENV_MONTH, cb.ENV_REARM):
        assert f"{name}: ${{{{ vars.{name} }}}}" in collect
    assert "IA_ALERT_FILE: ${{ runner.temp }}/ia.txt" in collect


def test_a_night_with_the_breaker_open_sends_nothing_and_keeps_the_ledger(tmp_path, monkeypatch):
    """End to end through `nightly`: the breaker open, nothing leaves, the night goes on."""
    clock = Clock()
    new_run(clock, tripped(clock))
    sources = Sources(None)
    client = FauxClaude()
    row = main._ia(january(tmp_path), KEY, sources, client=client)
    assert client.created == [] and client.retrieved == []
    assert sources.state["ia"]["message"].startswith("IA coupée par le disjoncteur")
    assert "disjoncteur" in row
    with pytest.raises(IABlocked):
        nightly(january(tmp_path / "b"), client=client)


# ------------------------------------------------------------------ the workflows
def _lines(name: str) -> list[str]:
    return _code((WF / name).read_text(encoding="utf-8"))


def _step(lines: list[str], job: str, name: str) -> str:
    _head, steps = _steps(_job(lines, job))
    found = [s for s in steps if any(line.strip() in (f"- name: {name}", f"name: {name}") for line in s)]
    assert len(found) == 1, name
    return "\n".join(found[0])


def concurrency_rule(text: str, group: str) -> list[str]:
    """Two runs never at the same time: a top-level `concurrency` with its group, never cancelling the
    run under way (a cancelled collection would lose its night)."""
    lines = _code(text)
    if "concurrency:" not in lines:
        return ["pas de concurrency au niveau du workflow"]
    block = [line.strip() for line in _block(lines, lines.index("concurrency:"))]
    bad = []
    if f"group: {group}" not in block:
        bad.append("groupe de concurrence absent")
    if "cancel-in-progress: false" not in block:
        bad.append("un run en cours peut être annulé")
    return bad


@pytest.mark.parametrize("name,group", [("collect.yml", "collect"), ("revue-agents.yml", "revue-agents")])
def test_two_runs_can_never_run_at_once(name, group):
    assert concurrency_rule((WF / name).read_text(encoding="utf-8"), group) == []


@pytest.mark.parametrize("name,group", [("collect.yml", "collect"), ("revue-agents.yml", "revue-agents")])
@pytest.mark.parametrize(
    "old,new",
    [
        ("concurrency:\n", "# concurrency:\n"),
        ("cancel-in-progress: false", "cancel-in-progress: true"),
        ("  group: ", "  groupe: "),
    ],
)
def test_the_concurrency_rule_is_seen_red(name, group, old, new):
    text = (WF / name).read_text(encoding="utf-8")
    assert old in text
    assert concurrency_rule(text.replace(old, new, 1), group) != []


def _quota_script() -> str:
    step = _step(_lines("revue-agents.yml"), "quota", "Revues du mois")
    lines = step.splitlines()
    i = next(k for k, line in enumerate(lines) if line.strip() == "run: |")
    body = [line for line in lines[i + 1 :]]
    pad = min(len(line) - len(line.lstrip()) for line in body)
    return "\n".join(line[pad:] for line in body)


def _run_quota(tmp_path, runs: dict, max_var: str = "", fail: str = "") -> subprocess.CompletedProcess:
    """`runs`: run id -> what the jobs query of that run answers (the agent starts it counted). The fake
    gh fails on the calls whose arguments hold `fail`. The run under way is run 1."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    gh = bin_dir / "gh"
    cases = "".join(f"  *actions/runs/{i}/jobs*) echo '{k}' ;;\n" for i, k in runs.items())
    listed = "\\n".join(str(i) for i in runs)
    gh.write_text(
        '#!/bin/bash\necho "$*" >> "$GH_LOG"\n'
        + (f'[[ "$*" == *"{fail}"* ]] && exit 1\n' if fail else "")
        + f'case "$*" in\n  *workflows/revue-agents.yml/runs*) printf "{listed}\\n" ;;\n{cases}esac\n',
        encoding="utf-8",
    )
    gh.chmod(0o755)
    env = {
        "PATH": f"{bin_dir}:{os.environ['PATH']}",
        "GITHUB_REPOSITORY": "fictif/depot",
        "GITHUB_RUN_ID": "1",
        "MAX_REVUES": max_var,
        "GH_LOG": str(tmp_path / "gh.log"),
    }
    return subprocess.run(["bash", "-e", "-c", _quota_script()], env=env, capture_output=True, text=True)


def _month(started: int) -> dict:
    """The run under way (no agent start yet) and `started` earlier runs where the agent started."""
    return {1: 0, **{n: 1 for n in range(2, 2 + started)}}


@pytest.mark.parametrize(
    "started,max_var,ok",
    [(0, "", True), (5, "", True), (6, "", False), (2, "2", False), (2, "abc", True), (11, "20", True)],
)
def test_the_review_agent_refuses_beyond_its_monthly_quota(tmp_path, started, max_var, ok):
    result = _run_quota(tmp_path, _month(started), max_var)
    assert (result.returncode == 0) is ok, result.stdout + result.stderr
    asked = (tmp_path / "gh.log").read_text(encoding="utf-8")
    month = datetime.now(UTC).date().replace(day=1).isoformat()  # `date -u` in the step
    assert "actions/workflows/revue-agents.yml/runs?created=%3E%3D" + month in asked


def test_runs_stopped_before_the_agent_do_not_count(tmp_path):
    """#782 L3: three typing mistakes used three of the month's reviews. A run with two attempts that
    both reached the agent counts two."""
    stopped = {1: 0, **{n: 0 for n in range(2, 12)}}
    result = _run_quota(tmp_path, stopped | {12: 2}, "3")
    assert result.returncode == 0 and "3 revue(s)" in result.stdout, result.stdout + result.stderr
    assert _run_quota(tmp_path, stopped | {12: 3}, "3").returncode != 0


@pytest.mark.parametrize(
    "runs,fail",
    [
        ({1: 0}, "workflows/revue-agents.yml/runs"),  # the list unreadable
        ({1: 0, 2: 1}, "runs/2/jobs"),  # one run unreadable
        ({1: 0, 2: ""}, ""),
        ({1: 0, 2: "null"}, ""),
        ({2: 1}, ""),  # a list without the run under way
        ({}, ""),
    ],
)
def test_an_unreadable_count_refuses_the_review(tmp_path, runs, fail):
    assert _run_quota(tmp_path, runs, fail=fail).returncode != 0


def test_the_quota_counts_the_step_that_holds_the_key(tmp_path):
    """The name the quota looks for is the name of the agent's step: renamed alone, nothing would count."""
    assert 'select(.name == "Agent de revue"' in _quota_script()
    assert "uses: anthropics/claude-code-action@" in _step(_lines("revue-agents.yml"), "revue", "Agent de revue")


def test_the_review_job_waits_for_the_quota_and_the_quota_has_no_secret():
    lines = _lines("revue-agents.yml")
    revue = [line.strip() for line in _job(lines, "revue")]
    assert "needs: [quota, captures]" in revue
    # the captures may be skipped, but a refused quota or « Cancel » must stop it
    condition = next(line for line in revue if line.startswith("if: "))
    assert condition.startswith("if: ${{ !cancelled() && needs.quota.result == 'success' && ")
    assert not any("always()" in line for line in lines if line.strip().startswith("if:"))
    quota = _job(lines, "quota")
    head, _steps_ = _steps(quota)
    perms = [p.strip() for k, line in enumerate(head) if line.strip() == "permissions:" for p in _block(head, k)]
    assert perms == ["actions: read"]
    assert not any("secrets." in line for line in quota)


# ------------------------------------------------------------------ through the whole collection
def test_the_collection_keeps_the_ledger_and_writes_the_alert(tmp_path, monkeypatch):
    """`sync` opens the ledger from the meta, keeps it encrypted (`ia_budget`) and writes the alert file;
    a cap reached is said by the source `ia` and the night is not lost."""
    import argparse

    from test_robustesse import intuis, intuis_handler

    from collector.config import Settings

    for name in ("CONTRACT_JSON", "CONTRACT_JSON_VARIABLE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(main, "_client", lambda s: intuis(intuis_handler()))
    client = FauxClaude()
    monkeypatch.setattr(claude, "client", lambda: client)
    monkeypatch.setenv("ANTHROPIC_API_KEY", KEY)
    alert = tmp_path / "ia.txt"
    monkeypatch.setenv("IA_ALERT_FILE", str(alert))
    settings = Settings(passphrase="pw", data_dir=tmp_path / "data")

    main.cmd_sync(settings, argparse.Namespace(days=10))
    budget = Store(tmp_path / "data", "pw").meta["ia_budget"]
    assert sum(m["calls"] for m in budget["months"].values()) == 1 and client.retrieved == [claude.MODEL]
    assert budget["alerts"] == [] and alert.read_text(encoding="utf-8") == ""
    assert budget["limits"] == {"day_calls": cb.DEFAULT_MAX_CALLS_DAY, "month_usd": cb.DEFAULT_BUDGET_MONTH_USD}

    monkeypatch.setenv(cb.ENV_DAY, "0")
    main.cmd_sync(settings, argparse.Namespace(days=10))  # no exception: the night goes on
    meta = Store(tmp_path / "data", "pw").meta
    assert client.retrieved == [claude.MODEL]  # nothing more sent
    assert sum(m["calls"] for m in meta["ia_budget"]["months"].values()) == 1  # the ledger kept
    assert meta["sources"]["ia"]["message"].startswith("budget atteint")
    assert "plafond d'appels du jour" in alert.read_text(encoding="utf-8")
    assert meta["ia_budget"]["alerts"] == [line[2:] for line in alert.read_text(encoding="utf-8").splitlines()]

    monkeypatch.delenv("ANTHROPIC_API_KEY")  # #1190: nothing to hold any more; the spending is kept
    main.cmd_sync(settings, argparse.Namespace(days=10))
    budget = Store(tmp_path / "data", "pw").meta["ia_budget"]
    assert budget["alerts"] == [] and budget["months"] == meta["ia_budget"]["months"]
    assert alert.read_text(encoding="utf-8") == f"{cb.NO_KEY}\n"
    assert f"grep -qx {cb.NO_KEY} " in _step(_lines("collect.yml"), "collect", "Alerte IA bloquée")


# ------------------------------------------------------------------ a night that is not saved (#1185)
def test_the_spending_survives_nights_that_are_not_saved(tmp_path, monkeypatch):
    """The meta is written at the end: with the save failing every night, each one started from zero and
    the caps never held. The ledger kept aside is what the next night starts from."""
    import argparse

    from test_robustesse import intuis, intuis_handler

    from collector.config import Settings

    monkeypatch.setattr(main, "_client", lambda s: intuis(intuis_handler()))
    client = FauxClaude()
    monkeypatch.setattr(claude, "client", lambda: client)
    monkeypatch.setenv("ANTHROPIC_API_KEY", KEY)
    monkeypatch.setenv(cb.ENV_DAY, "2")
    kept = tmp_path / "ia-depense.enc.json"
    monkeypatch.setenv(cb.ENV_FILE, str(kept))
    settings = Settings(passphrase="pw", data_dir=tmp_path / "data")

    def refused_write(*a, **k):
        raise OSError("disque plein")

    with monkeypatch.context() as m:
        m.setattr(Store, "save", refused_write)
        for _ in range(3):
            with pytest.raises(OSError):
                main.cmd_sync(settings, argparse.Namespace(days=10))
    assert client.retrieved == [claude.MODEL] * 2  # the third night is held by the cap of the day
    assert set(json.loads(kept.read_text(encoding="utf-8"))) == {"v", "kdf", "iter", "salt", "iv", "ct"}
    # the first night that is saved takes the spending into the meta
    main.cmd_sync(settings, argparse.Namespace(days=10))
    meta = Store(tmp_path / "data", "pw").meta
    assert sum(m["calls"] for m in meta["ia_budget"]["months"].values()) == 2
    assert "budget atteint" in meta["sources"]["ia"]["message"]


def test_the_ledger_furthest_ahead_is_the_one_opened(tmp_path, monkeypatch):
    path = tmp_path / "ia-depense.enc.json"
    monkeypatch.setenv(cb.ENV_FILE, str(path))
    store = january(tmp_path / "data")
    cb.open_ledger(store)  # no file yet
    LEDGER.record("analyse")
    LEDGER.after_call("analyse", {"cost_usd": 0.5})
    LEDGER.note_refusal("analyse", "2024-01")
    written = LEDGER.snapshot()

    cb.open_ledger(store)  # the meta knows nothing: the file
    assert LEDGER.month_cost("analyse") == 0.5 and LEDGER.refused("analyse") == "2024-01"

    store.meta["ia_budget"] = {**written, "at": "2999-01-01T00:00:00+00:00", "refusals": {}}
    cb.open_ledger(store)  # an old file (a later night was saved): the meta
    assert LEDGER.refused("analyse") is None

    del store.meta["ia_budget"]
    other = january(tmp_path / "autre")
    other.passphrase = "autre phrase"
    cb.open_ledger(other)  # sealed with another passphrase: ignored, the night goes on
    assert LEDGER.state["days"] == {}
    path.write_text("pas du json")
    cb.open_ledger(store)
    assert LEDGER.state["days"] == {}


def test_a_ledger_that_cannot_be_kept_aside_does_not_stop_the_night(tmp_path, monkeypatch, caplog):
    monkeypatch.setenv(cb.ENV_FILE, str(tmp_path / "absent" / "ia.enc.json"))
    cb.open_ledger(january(tmp_path / "data"))
    client = FauxClaude()
    check(client)
    assert client.retrieved == [claude.MODEL] and "Dépense IA non gardée à part" in caplog.text


def test_the_workflow_keeps_the_spending_when_the_night_is_not_committed():
    steps = yaml.safe_load((WF / "collect.yml").read_text(encoding="utf-8"))["jobs"]["collect"]["steps"]
    names = [s.get("name") for s in steps]
    collect = steps[names.index("Collecte")]
    before = steps[names.index("Dépense IA d'une nuit non enregistrée")]
    after = steps[names.index("Dépense IA gardée malgré l'échec")]
    commit = names.index("Commit des données chiffrées")
    assert steps.index(before) < steps.index(collect) < commit < steps.index(after)
    assert before["uses"].startswith("actions/cache/restore@") and after["uses"].startswith("actions/cache/save@")
    assert collect["env"][cb.ENV_FILE] == before["with"]["path"] == after["with"]["path"]
    assert after["with"]["key"] == before["with"]["key"] and "github.run_attempt" in after["with"]["key"]
    assert after["with"]["key"].startswith(before["with"]["restore-keys"])
    assert after["if"].startswith("always()") and "steps.commit.outcome != 'success'" in after["if"]
    assert before["continue-on-error"] is after["continue-on-error"] is True  # never the reason of a lost night


# ------------------------------------------------------------------ a change of passphrase (#1190)
def _spent(store: Store, cost: float) -> None:
    cb.open_ledger(store)
    LEDGER.record("analyse")
    LEDGER.after_call("analyse", {"cost_usd": cost})


def test_a_rekey_takes_the_spending_of_a_night_not_saved(tmp_path, monkeypatch, capsys):
    data, path = tmp_path / "data", tmp_path / "ia-depense.enc.json"
    monkeypatch.setenv(cb.ENV_FILE, str(path))
    store = january(data)
    _spent(store, 0.5)  # the night is not saved: only the file knows
    monkeypatch.setenv("NEW_DATA_PASSPHRASE", "une phrase neuve de sept mots au moins")
    old = store.passphrase
    main.cmd_rekey(
        SimpleNamespace(data_dir=data, passphrase=old, require=lambda *a: None),
        SimpleNamespace(kdf=None, force=False, sauvegarde=str(tmp_path / "avant")),
    )
    assert "reprise dans les données" in capsys.readouterr().out
    after = Store(data, "une phrase neuve de sept mots au moins")
    cb.open_ledger(after)
    assert LEDGER.month_cost("analyse") == 0.5
    assert capsys.readouterr().out == ""  # the old file is still in the cache: known, nothing to say
    # going back (git revert): the old passphrase opens the file again, and it is still ahead
    cb.open_ledger(Store(tmp_path / "avant", old))
    assert LEDGER.month_cost("analyse") == 0.5


def test_an_unreadable_kept_ledger_is_said_once_and_the_saved_spending_holds(tmp_path, monkeypatch, capsys):
    path = tmp_path / "ia-depense.enc.json"
    monkeypatch.setenv(cb.ENV_FILE, str(path))
    store = january(tmp_path / "data")
    _spent(store, 0.5)
    store.meta["ia_budget"] = LEDGER.snapshot()
    other = january(tmp_path / "autre")
    other.passphrase = "autre phrase"
    _spent(other, 0.7)  # the same file, sealed with a passphrase nobody has any more
    sealed = path.read_text(encoding="utf-8")
    capsys.readouterr()
    cb.open_ledger(store)
    assert LEDGER.month_cost("analyse") == 0.5  # not zero: the last night saved
    assert "illisible" in capsys.readouterr().out
    store.meta["ia_budget"] = LEDGER.snapshot()
    path.write_text(sealed, encoding="utf-8")  # the next night restores the same cache
    cb.open_ledger(store)
    assert LEDGER.month_cost("analyse") == 0.5 and capsys.readouterr().out == ""


def test_the_rekey_workflow_reads_the_cache_of_the_collection():
    def steps(name: str, job: str) -> dict:
        jobs = yaml.safe_load((WF / name).read_text(encoding="utf-8"))["jobs"]
        return {s.get("name"): s for s in jobs[job]["steps"]}

    restore = "Dépense IA d'une nuit non enregistrée"
    rekey, collect = steps("rekey.yml", "rekey"), steps("collect.yml", "collect")
    assert {k: v for k, v in rekey[restore].items() if k != "if"} == {
        k: v for k, v in collect[restore].items() if k != "if"
    }
    assert list(rekey).index(restore) < list(rekey).index("Rechiffrement")
    assert rekey["Rechiffrement"]["env"][cb.ENV_FILE] == rekey[restore]["with"]["path"]
