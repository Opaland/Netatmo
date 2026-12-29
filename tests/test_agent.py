"""#793: the tool-use loop of the harness (collector/claude.py) and the first agent built on it,
« Le mot de la semaine » (collector/weekly.py). Claude picks what it looks at; the guarantees of the
harness hold on every turn. No network: the fake client of tests/claude_factice.py, the demo data only.
"""

from __future__ import annotations

import contextlib
import json
import re
import shutil
from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest
from claude_factice import FauxClaude, refus, reponse

from collector import claude, weekly
from collector.budget import DEFAULT_CAPS, METER, CallCapReached
from collector.claude_budget import BURST_CALLS_HOUR, LEDGER
from collector.storage import Store

TODAY = date(2026, 11, 9)


@pytest.fixture(autouse=True)
def meter(monkeypatch):
    monkeypatch.delenv(weekly.ENV_OFF, raising=False)  # on by default (tests/conftest.py turns it off)
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    LEDGER.open(None)
    yield
    METER.reset()
    LEDGER.open(None)


@pytest.fixture(scope="module")
def demo_dir(tmp_path_factory):
    from collector.demo import generate as demo

    path = tmp_path_factory.mktemp("demo")
    demo(path, "demo", today=TODAY)
    return path


@pytest.fixture
def store(demo_dir, tmp_path):
    shutil.copytree(demo_dir, tmp_path / "d")
    s = Store(tmp_path / "d", "demo")
    s.doc(weekly.WEEK_NOTE.document).clear()  # the demo ships an example note
    return s


def appel(name: str, args: dict | None = None, id_: str = "toolu_1") -> SimpleNamespace:
    """A response that asks for one tool."""
    r = reponse("", stop_reason="tool_use")
    r.content = [SimpleNamespace(type="tool_use", id=id_, name=name, input=args or {})]
    return r


def final(text: str = "Semaine calme.") -> SimpleNamespace:
    return reponse(text)


def results(client: FauxClaude, i: int) -> list[dict]:
    """The tool results sent in request `i`."""
    content = client.created[i]["messages"][-1]["content"]
    return [b for b in content if b["type"] == "tool_result"]


# ------------------------------------------------------------------ the loop
def test_the_agent_looks_at_what_it_asks_then_writes(store):
    client = FauxClaude([appel("pieces_de_la_semaine"), final()])
    assert weekly.generate(store, client=client) is True
    assert len(client.created) == 2
    assert {t["name"] for t in client.created[0]["tools"]} >= {"pieces_de_la_semaine", "detail_d_un_jour"}
    [res] = results(client, 1)
    assert res["tool_use_id"] == "toolu_1" and not res.get("is_error")
    assert "Pièce A" in res["content"]
    # the assistant turn goes back unchanged, before its result (preserved thinking)
    assert client.created[1]["messages"][1] == {"role": "assistant", "content": appel("pieces_de_la_semaine").content}
    doc = claude.stored(store, weekly.WEEK_NOTE)
    assert doc["markdown"] == "Semaine calme." and doc["verified"] is True
    assert doc["period"] == weekly.week_of(weekly.week_end(store))
    assert doc["usage"]["requests"] == 2 and LEDGER.state["days"]


def test_no_tool_result_carries_a_real_name_or_id(store):
    for tool in weekly.WEEK_NOTE.tools:
        args = {"jour": weekly._label(weekly.week_end(store))} if tool.name == "detail_d_un_jour" else {}
        sent = json.dumps(tool.run(store, args), ensure_ascii=False)
        assert claude.leaks(sent, store, weekly.WEEK_NOTE.labels) == 0, tool.name


def test_no_date_in_digits_ever_leaves(store, monkeypatch):
    """The rule of every AI function (tests/test_promesses.py): days are named, never dated in digits."""
    day = weekly.week_end(store)
    anomaly = {"day": day, "kwh": 40.0, "expected": 20.0, "gap": 20.0, "z": 3.0}
    monkeypatch.setattr(weekly.unusual, "store_anomalies", lambda s: [anomaly])
    monkeypatch.setattr(weekly.unusual, "shown_expected", lambda a: a["expected"])
    monkeypatch.setattr(weekly.unusual, "shown_gap", lambda a: a["gap"])
    every = appel("jours_inhabituels")
    for i, (name, args) in enumerate(
        [
            ("detail_d_un_jour", {"jour": weekly._label(day)}),
            ("meteo_de_la_semaine", {}),
            ("pieces_de_la_semaine", {}),
            ("appareils_de_la_semaine", {}),
        ]
    ):
        every.content += appel(name, args, f"toolu_{i + 2}").content
    client = FauxClaude([every, final()])
    assert weekly.generate(store, client=client)
    sent = json.dumps(
        [[m["content"] for m in c["messages"] if m["role"] == "user"] for c in client.created], ensure_ascii=False
    )
    assert weekly._label(day) in sent and "inhabituel" in sent
    assert not re.search(r"\d{4}-\d{2}-\d{2}|T\d{2}:", sent)


def test_a_tool_result_with_a_real_name_is_never_sent(store, monkeypatch):
    name = next(r["name"] for r in store.meta["rooms"] if r["name"])
    leaky = claude.Tool("fuite", "d", {"type": "object", "properties": {}}, lambda s, a: {"piece": name})
    fn = claude.IAFunction(
        name="essai-fuite",
        module=__name__,
        document="essai",
        system="s",
        intro="",
        rewrite="{bad}",
        tools=(leaky,),
        max_turns=2,
    )
    monkeypatch.setitem(claude.REGISTRY, fn.name, fn)
    client = FauxClaude([appel("fuite"), final()])
    with pytest.raises(claude.ContractError):
        claude.ask(fn, store, {"a": 1}, client)
    assert len(client.created) == 1


@pytest.mark.parametrize(
    "call",
    [appel("outil_invente"), appel("detail_d_un_jour", {"jour": "1999-01-01"}), appel("detail_d_un_jour", {})],
)
def test_a_wrong_call_is_answered_as_an_error_and_the_loop_goes_on(store, call):
    client = FauxClaude([call, final()])
    assert weekly.generate(store, client=client)
    [res] = results(client, 1)
    assert res["is_error"] is True and "1999" not in res["content"]


def test_the_turns_are_bounded(store):
    client = FauxClaude([appel("pieces_de_la_semaine")] * weekly.MAX_TURNS + [final()])
    assert weekly.generate(store, client=client)
    assert len(client.created) == weekly.MAX_TURNS + 1
    assert client.created[-1]["tool_choice"] == {"type": "none"}
    assert "tool_choice" not in client.created[0]


def test_a_number_is_checked_against_the_facts_and_the_tool_results(store):
    weather = weekly.WEEK_NOTE.tools[1].run(store, {})
    seen = weather["jours"][0]["temperature_moyenne"]
    client = FauxClaude([appel("meteo_de_la_semaine"), final(f"Il a fait {seen} °C dehors.")])
    assert weekly.generate(store, client=client)
    assert claude.stored(store, weekly.WEEK_NOTE)["verified"] is True

    store.doc(weekly.WEEK_NOTE.document).clear()
    client = FauxClaude([final("Vous avez pris 98765 kWh.")])
    assert weekly.generate(store, client=client)
    assert claude.stored(store, weekly.WEEK_NOTE)["verified"] is False
    assert len(client.created) == 2  # one rewrite asked


def test_the_follow_up_turns_have_their_own_ledger_name(store):
    """The ledger of spending counts the follow-up turns apart; the breaker compares by kind of turn
    (#1121, below)."""
    client = FauxClaude([appel("pieces_de_la_semaine"), final()])
    weekly.generate(store, client=client)
    day = LEDGER.state["days"][datetime.now(UTC).date().isoformat()]
    assert set(day["functions"]) == {"semaine", "semaine:suite"}


def test_a_refusal_in_the_middle_holds_the_week(store):
    client = FauxClaude([appel("pieces_de_la_semaine"), refus()])
    assert weekly.generate(store, client=client) is False
    assert not claude.stored(store, weekly.WEEK_NOTE)
    again = FauxClaude([final()])
    assert weekly.generate(store, client=again) is False and not again.created


def test_a_cap_in_the_middle_is_not_paid_again_the_next_night(store):
    METER.reset({claude.SOURCE: 1})
    client = FauxClaude([appel("pieces_de_la_semaine"), final()])
    with pytest.raises(CallCapReached):
        claude.ask(weekly.WEEK_NOTE, store, {"a": 1}, client, period="2026-W01")
    assert LEDGER.refused("semaine") == "2026-W01"


# ------------------------------------------------------------------ when it runs
def test_the_agent_waits_when_the_budget_could_not_finish_it(store):
    """An investigation cut in the middle is paid for nothing, and a burst of requests would trip the
    breaker, which only the owner rearms: it does not start without room for all its turns."""
    now = datetime.now(UTC)
    LEDGER.state["recent"] = [now.isoformat(timespec="seconds")] * (BURST_CALLS_HOUR - weekly.MAX_TURNS)
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client) is False and not client.created
    assert "breaker" not in LEDGER.state


def test_the_agent_counts_the_cap_of_the_run(store):
    METER.reset({claude.SOURCE: weekly.MAX_TURNS})
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client) is False and not client.created


def test_one_note_a_week(store):
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client) and not weekly.generate(store, client=client)
    assert len(client.created) == 1


def test_the_variable_stops_it(store, monkeypatch):
    monkeypatch.setenv(weekly.ENV_OFF, "0")
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client) is False and not client.created


def test_the_real_names_come_back_locally(store):
    name = claude_alias_name(store)
    client = FauxClaude([final("Pièce A tient la semaine.")])
    weekly.generate(store, client=client)
    assert claude.stored(store, weekly.WEEK_NOTE)["markdown"] == f"{name} tient la semaine."
    assert weekly.meta_flag(store) == {"has_week_note": True}


def claude_alias_name(store) -> str:
    from collector.insights import alias_names

    return alias_names(store)["Pièce A"]


# ------------------------------------------------------------------ the night
def test_the_night_writes_the_week_note_last(store, monkeypatch):
    """Last step: the other functions never wait for it under the caps."""
    from collector import appliances, insights, questions, review

    ran: list[str] = []
    for module, what in [(insights, "analyse"), (appliances, "electro"), (review, "bilan"), (questions, "questions")]:
        monkeypatch.setattr(module, "generate", lambda *a, what=what, **k: ran.append(what) or False)
    monkeypatch.setattr(weekly, "generate", lambda *a, **k: ran.append("semaine") or True)
    done: list[str] = []
    insights.nightly(store, client=FauxClaude(), today=TODAY, done=done)
    assert ran == ["analyse", "electro", "bilan", "questions", "semaine"]
    assert done == ["mot de la semaine rédigé"]


# ------------------------------------------------------------------ the demo
def test_the_demo_shows_an_example_made_of_its_own_numbers(demo_dir):
    demo = Store(demo_dir, "demo")
    note = claude.stored(demo, weekly.WEEK_NOTE)
    assert note["model"] == "exemple (démo)" and note["period"] == weekly.week_of(weekly.week_end(demo))
    assert note["to"] == weekly.week_end(demo) and demo.meta["has_week_note"] is True
    assert note["tool_results"][0]["outil"] == "pieces_de_la_semaine"  # #1123: the example shows the block too
    assert claude.unknown_numbers(note["markdown"], {"faits": note["facts"], "outils": note["tool_results"]}) == []
    assert len(note["markdown"].split()) <= 60


def test_a_week_runs_from_monday_to_sunday(store, monkeypatch):
    """#793: « chaque lundi ». The data of a Wednesday still tell the week closed the Sunday before."""
    monkeypatch.setattr(store, "last_day", lambda: "2026-11-04")
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client)
    note = claude.stored(store, weekly.WEEK_NOTE)
    assert (note["from"], note["to"], note["period"]) == ("2026-10-26", "2026-11-01", "2026-S44")


def test_the_note_has_its_own_monthly_budget(store):
    """#793: a cap of its own, its first and follow-up turns counted together."""
    month = datetime.now(UTC).strftime("%Y-%m")
    half = weekly.WEEK_NOTE.month_usd / 2
    spent = {"calls": 1, "cost_usd": half, "tokens": 1}
    LEDGER.state["months"][month] = {
        "calls": 2,
        "cost_usd": 2 * half,
        "functions": {"semaine": spent, "semaine:suite": spent},
    }
    client = FauxClaude([final()])
    assert weekly.generate(store, client=client) is False and not client.created


# ------------------------------------------------------------------ found by the adversarial review
def test_a_sunday_still_running_is_not_told(store, monkeypatch):
    """The night runs on Sunday morning too: its few hours are not a day."""
    monkeypatch.setattr(weekly, "_today", lambda s: date(2026, 11, 8))
    assert store.last_day() == "2026-11-08" and weekly.week_end(store) == "2026-11-01"


def test_an_agent_that_ends_without_text_is_not_paid_again(store):
    client = FauxClaude([appel("pieces_de_la_semaine"), final("")])
    assert weekly.generate(store, client=client) is False
    again = FauxClaude([final()])
    assert weekly.generate(store, client=again) is False and not again.created


def test_a_tool_that_breaks_is_not_paid_again(store, monkeypatch):
    def broken(*_a):
        raise KeyError("x")

    monkeypatch.setattr(weekly.unusual, "store_anomalies", broken)
    with pytest.raises(KeyError):
        weekly.generate(store, client=FauxClaude([appel("jours_inhabituels"), final()]))
    again = FauxClaude([final()])
    assert weekly.generate(store, client=again) is False and not again.created


@pytest.mark.parametrize("name", ["Linky", "compteur", "chauffage", "eau chaude"])
def test_a_device_named_like_a_fixed_word_does_not_block_the_note(store, name):
    plug = next(iter(store.doc("shelly")["plugs"].values()))
    plug["name"] = name
    client = FauxClaude([appel("appareils_de_la_semaine"), appel("pieces_de_la_semaine"), final()])
    assert weekly.generate(store, client=client)


def test_only_our_own_argument_errors_are_quoted(store, monkeypatch):
    def broken(*_a):
        raise ValueError("Invalid isoformat string: '2026-13-01'")

    monkeypatch.setattr(weekly.unusual, "store_anomalies", broken)
    client = FauxClaude([appel("jours_inhabituels"), final()])
    with pytest.raises(ValueError):
        weekly.generate(store, client=client)
    assert len(client.created) == 1


def test_no_rewrite_after_a_cut_turn_holding_a_tool_call(store):
    cut = final("Vous avez pris 98765 kWh.")
    cut.stop_reason = "max_tokens"
    cut.content += appel("pieces_de_la_semaine").content
    client = FauxClaude([cut, final()])
    assert weekly.generate(store, client=client)
    assert len(client.created) == 1 and claude.stored(store, weekly.WEEK_NOTE)["verified"] is False


# ------------------------------------------------------------------ #1121: the breaker and the kinds of turn
def cout(r: SimpleNamespace, input_tokens: int, output_tokens: int) -> SimpleNamespace:
    r.usage = SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens)
    return r


def semaine_normale() -> list[SimpleNamespace]:
    """Short tool turns, then a much longer text: an ordinary week."""
    calls = [("pieces_de_la_semaine", 1200), ("meteo_de_la_semaine", 1700), ("jours_inhabituels", 2100)]
    calls.append(("appareils_de_la_semaine", 2200))
    turns = [cout(appel(name, id_=f"t{i}"), tokens, 80) for i, (name, tokens) in enumerate(calls)]
    return [*turns, cout(final(), 2800, 2100)]


def test_an_ordinary_week_note_does_not_trip_the_breaker(store):
    assert weekly.generate(store, client=FauxClaude(semaine_normale()))
    assert "breaker" not in LEDGER.state


@pytest.mark.parametrize(
    "runaway",
    [
        lambda: cout(appel("pieces_de_la_semaine"), 1500, 3000),  # a tool turn against the tool turns
        lambda: cout(final(), 2800, 30000),  # a text against the texts
    ],
)
def test_a_runaway_turn_of_the_agent_still_trips_the_breaker(store, runaway):
    for _ in range(3):  # three of each kind known
        LEDGER.state["recent"] = []  # not the hourly burst
        client = FauxClaude([cout(appel("pieces_de_la_semaine"), 1500, 80), cout(final(), 2800, 2100)])
        claude.ask(weekly.WEEK_NOTE, store, {"a": 1}, client)
    assert "breaker" not in LEDGER.state
    LEDGER.state["recent"] = []
    bad = runaway()
    client = FauxClaude([bad, final()])
    with contextlib.suppress(claude.IABlocked):  # the turn after a runaway tool turn is not made
        claude.ask(weekly.WEEK_NOTE, store, {"a": 1}, client)
    assert LEDGER.state["breaker"]["reason"] == "cout-anormal"


# ------------------------------------------------------------------ #1122: a week away
def away(store, days: list[str]) -> None:
    """Every radiator of the home in absence mode those days."""
    rooms = store.doc("roomstate").setdefault("rooms", {})
    heated = [r["id"] for r in store.meta["rooms"] if r.get("category") not in ("ignore", weekly.WATER_HEATER)]
    for cells in rooms.values():
        for day in days:
            cells.pop(day, None)
    for rid in heated:
        for day in days:
            rooms.setdefault(rid, {})[day] = {"mode_h": {"away": 24}, "boost_h": 0, "open_window_h": 0}


def test_the_days_away_are_in_the_facts(store):
    now, before = weekly._days(store), weekly._days(store, 1)
    away(store, [*now[:2], before[-1]])
    facts = weekly.week_facts(store)
    assert facts["jours_d_absence"] == [weekly._label(d) for d in now[:2]]
    assert facts["jours_d_absence_semaine_precedente"] == 1
    assert "jours_d_absence" in weekly.WEEK_NOTE.system  # the prompt says how to read it
    assert weekly._tool_day(store, {"jour": weekly._label(now[0])})["absence_logement_h"] == 24


def test_a_week_at_home_says_no_absence(store):
    days = [*weekly._days(store, 1), *weekly._days(store)]
    for cells in store.doc("roomstate").get("rooms", {}).values():
        for day in days:
            cells.pop(day, None)
    facts = weekly.week_facts(store)
    assert not any("absence" in key for key in facts)


# ------------------------------------------------------------------ #1123: what was sent is kept
def test_the_note_keeps_what_the_tools_sent(store):
    wrong = appel("outil_invente", id_="t2")
    client = FauxClaude([appel("pieces_de_la_semaine"), wrong, final()])
    assert weekly.generate(store, client=client)
    kept = claude.stored(store, weekly.WEEK_NOTE)["tool_results"]
    [first], [second] = results(client, 1), results(client, 2)
    assert kept == [
        {"outil": "pieces_de_la_semaine", "demande": {}, "reponse": json.loads(first["content"])},
        {"outil": "outil_invente", "demande": {}, "reponse": second["content"]},
    ]


def test_the_detail_of_a_day_agrees_with_the_unusual_days_when_away(store, monkeypatch):
    """#1129: a day away is listed by jours_inhabituels, its detail cannot call it ordinary."""
    day = weekly.week_end(store)
    anomaly = {"day": day, "kwh": 2.0, "expected": 20.0, "z": -3.0}
    monkeypatch.setattr(weekly.unusual, "store_anomalies", lambda s: [anomaly])
    for cells in store.doc("roomstate")["rooms"].values():
        cells[day] = {"mode_h": {"away": 24}}
    [listed] = weekly._tool_unusual(store, {})["jours_inhabituels"]
    detail = weekly._tool_day(store, {"jour": listed["jour"]})
    assert detail["inhabituel"] is True and detail["absence_logement_h"] == 24
    for key in ("kwh", "attendu_kwh", "ecart_kwh"):
        assert detail["chauffage"][key] == listed["chauffage_kwh" if key == "kwh" else key]


def test_the_detail_of_an_ordinary_day_says_all_that_is_known(store, monkeypatch):
    """#1129: not the heating alone, what the tool's description promises."""
    monkeypatch.setattr(weekly.unusual, "store_anomalies", lambda s: [])
    day = weekly.week_end(store)
    detail = weekly._tool_day(store, {"jour": weekly._label(day)})
    assert detail["inhabituel"] is False and detail["chauffage_kwh"] > 0
    assert {r["usage"] for r in detail["pieces"]} == {"chauffage", "eau chaude"}
    assert sum(r["kwh"] for r in detail["pieces"] if r["usage"] == "chauffage") == pytest.approx(
        detail["chauffage_kwh"], abs=0.5
    )
    assert detail["meteo"]["temperature_moyenne"] is not None
    assert detail["prises"] and detail["compteur_linky"]["kwh"] > 0
    assert claude.leaks(json.dumps(detail, ensure_ascii=False), store, weekly.WEEK_NOTE.labels) == 0
