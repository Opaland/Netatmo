"""#701: the Meross source of the collection keeps the finished days of each plug, encrypted, never
rewrites a kept day, logs counts only, and never makes the collection fail.

No network: the account is a FAKE given as the INPUT of the code under test, built on the form of the
answers read in meross_iot 0.4.10.4 (controller/mixins/consumption.py:21-45) and seen by the owner's
diagnostic of 02/12 (run 46862479343: `ConsumptionX` on the three plugs, the current day in the answer;
field names and volumes only). It proves what is kept and printed, never that Meross answers this way:
the real API is proved by the first nightly collection (gesture G3 of the owner, #701).
"""

from __future__ import annotations

import json
import logging
import random
import re
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
import yaml

from collector import meross, redact
from collector.audit import SERIES_LABEL, SERIES_UNIT, Audit
from collector.budget import DEFAULT_CAPS, METER, CallCapReached
from collector.config import Settings
from collector.meross_cloud import ABILITY, CONSUMPTION, CONSUMPTIONX, LIBRARY_LOGGERS, Device
from collector.schema import FormatError
from collector.storage import Store

ROOT = Path(__file__).resolve().parents[1]
TZ = "Europe/Paris"
# 04:17 UTC on 2026-12-03: 05:17 in Paris, the current day of the home is 2026-12-03.
NOW = datetime(2026, 12, 3, 4, 17, tzinfo=UTC)
TODAY = date(2026, 12, 3)
EMAIL = "zorglub@example.org"
PASSWORD = "MEROSS-PASS-951"
UUIDS = ["0123456789abcdef0123456789abcd01", "0123456789abcdef0123456789abcd02", "0123456789abcdef0123456789abcd03"]
NAMES = ["Frigo Zorglub", "Lave-linge Zorglub", "Sèche-linge Zorglub"]
VALUES = [1237, 813, 2971]  # Wh, fictitious

ABILITY_X = {"ability": {"Appliance.System.All": {}, CONSUMPTIONX: {}, "Appliance.Control.Electricity": {}}}
ABILITY_OLD = {"ability": {"Appliance.System.All": {}, CONSUMPTION: {}}}
ABILITY_NONE = {"ability": {"Appliance.System.All": {}, "Appliance.Control.ToggleX": {}}}


def history(last: date, values: list[float], key: str = "consumptionx") -> dict:
    """{key: [{"date", "time", "value"}]} from the oldest day to `last` (the diagnostic: J-3 to J)."""
    n = len(values)
    rows = [
        {"date": (last - timedelta(days=n - 1 - i)).isoformat(), "time": 1700000000 + i, "value": v}
        for i, v in enumerate(values)
    ]
    return {key: rows}


class FakeAccount:
    """A fake Meross account: the INPUT of `collect_async`, never a substitute proving the API."""

    def __init__(self, devices, answers, login_error=None, list_error=None, ask_errors=None):
        self.region = None
        self.devices_ = devices
        self.answers = answers
        self.login_error, self.list_error = login_error, list_error
        self.ask_errors = ask_errors or {}
        self.calls: list[str] = []

    async def login(self):
        self.calls.append("login")
        if self.login_error:
            raise self.login_error

    async def devices(self):
        self.calls.append("devices")
        if self.list_error:
            raise self.list_error
        return [Device(uuid=u, name=n, online=o) for u, n, o in self.devices_]

    async def ask(self, device, namespace, payload):
        self.calls.append(f"ask {namespace}")
        err = self.ask_errors.get((device.uuid, namespace))
        if err:
            raise err
        return self.answers[(device.uuid, namespace)]

    async def logout(self):
        self.calls.append("logout")

    def close(self):
        self.calls.append("close")


def account(last: date = TODAY, offline: bool = True) -> FakeAccount:
    """Three plugs: m0 with ConsumptionX (J-3 to J), m1 with ConsumptionX, m2 offline (or Consumption)."""
    return FakeAccount(
        devices=[(UUIDS[0], NAMES[0], True), (UUIDS[1], NAMES[1], True), (UUIDS[2], NAMES[2], not offline)],
        answers={
            (UUIDS[0], ABILITY): ABILITY_X,
            (UUIDS[0], CONSUMPTIONX): history(last, [VALUES[0], VALUES[0] + 1, VALUES[0] + 2, 400]),
            (UUIDS[1], ABILITY): ABILITY_X,
            (UUIDS[1], CONSUMPTIONX): history(last, [VALUES[1], 0, VALUES[1] + 5, 100]),
            (UUIDS[2], ABILITY): ABILITY_OLD,
            (UUIDS[2], CONSUMPTION): history(last, [VALUES[2], VALUES[2] + 3], key="consumption"),
        },
    )


@pytest.fixture(autouse=True)
def _library_loggers_as_imported():
    """Each test starts with the library's loggers as Python leaves them (an earlier test may have
    cut them), so that a test of the cut sees this run's cut, and they are restored afterwards."""
    names = (*LIBRARY_LOGGERS, "meross_iot.manager")
    saved = {
        n: (logging.getLogger(n).handlers[:], logging.getLogger(n).propagate, logging.getLogger(n).level) for n in names
    }
    for n in names:
        lg = logging.getLogger(n)
        lg.handlers[:], lg.propagate = [], True
        lg.setLevel(logging.NOTSET)
    yield
    for n, (handlers, propagate, level) in saved.items():
        lg = logging.getLogger(n)
        lg.handlers[:], lg.propagate = handlers, propagate
        lg.setLevel(level)


@pytest.fixture(autouse=True)
def _fresh_meter():
    METER.reset({"meross": DEFAULT_CAPS["meross"]})
    yield
    METER.reset()


def run(store: Store, acc: FakeAccount, now: datetime = NOW) -> meross.Counts:
    return meross.collect(store, EMAIL, PASSWORD, TZ, now=now, cloud=acc)


def saved(tmp_path: Path) -> dict:
    """The document as written on disk, decrypted again (what the archive really holds)."""
    return Store(tmp_path, "pw").doc("meross")


def save(store: Store) -> None:
    store.save({}, [], {})


# ---------------------------------------------------------------- the answer (pure)
def test_the_history_is_read_as_days_and_wh():
    days, zeros = meross.read_history(history(TODAY, [10, 0, 30.5]), "consumptionx")
    assert days == {"2026-12-01": 10.0, "2026-12-03": 30.5}
    assert zeros == 1


@pytest.mark.parametrize(
    "payload",
    [
        None,
        [],
        {},
        {"consumptionx": {}},
        {"consumptionx": "x"},
        {"consumptionx": [1]},
        {"consumptionx": [{"date": "2026-12-01"}]},
        {"consumptionx": [{"date": "01/12/2026", "value": 1}]},
        {"consumptionx": [{"date": "2026-13-01", "value": 1}]},
        {"consumptionx": [{"date": 20261201, "value": 1}]},
        {"consumptionx": [{"date": "2026-12-01", "value": -1}]},
        {"consumptionx": [{"date": "2026-12-01", "value": "12"}]},
        {"consumptionx": [{"date": "2026-12-01", "value": True}]},
        {"consumptionx": [{"date": "2026-12-01", "value": float("nan")}]},
        {"consumptionx": [{"date": "2026-12-01", "value": float("inf")}]},
    ],
)
def test_an_answer_of_another_form_raises_format_error_without_a_value(payload):
    with pytest.raises(FormatError) as err:
        meross.read_history(payload, "consumptionx")
    assert "12" not in str(err.value).replace("2026-12", "")  # the value never quoted
    assert "Meross" in str(err.value)


def test_a_day_read_twice_with_two_values_is_not_kept():
    payload = {"consumptionx": [{"date": "2026-12-01", "value": 5}, {"date": "2026-12-01", "value": 7},
                                {"date": "2026-12-02", "value": 3}, {"date": "2026-12-02", "value": 3}]}  # fmt: skip
    assert meross.read_history(payload, "consumptionx")[0] == {"2026-12-02": 3.0}


def test_only_the_days_before_the_current_day_of_the_home_are_finished():
    days = {"2026-12-01": 1.0, "2026-12-02": 2.0, "2026-12-03": 3.0, "2026-12-04": 4.0}
    assert meross.finished(days, TODAY) == {"2026-12-01": 1.0, "2026-12-02": 2.0}


def test_the_reader_resists_a_fuzz_with_a_fixed_seed():
    """AGENTS.md § 4: an unsafe input goes through a fuzz with a fixed seed. Invariants: only
    FormatError is raised; every kept day is a valid date with a positive finite value."""
    rnd = random.Random(701)
    atoms = [None, True, 0, -1, 1, 2.5, float("nan"), "", "x", "2026-12-01", "2026-02-30", [], {}, 10**12]

    def value(depth: int = 0):
        if depth > 2 or rnd.random() < 0.5:
            return rnd.choice(atoms)
        if rnd.random() < 0.5:
            return [value(depth + 1) for _ in range(rnd.randint(0, 4))]
        keys = ["date", "value", "time", "consumptionx", rnd.choice(["a", "b"])]
        return {rnd.choice(keys): value(depth + 1) for _ in range(rnd.randint(0, 4))}

    for _ in range(3000):
        payload = rnd.choice([value(), {"consumptionx": value()}, {"consumptionx": [value() for _ in range(3)]}])
        try:
            days, zeros = meross.read_history(payload, "consumptionx")
        except FormatError:
            continue
        assert zeros >= 0
        for d, v in days.items():
            date.fromisoformat(d)
            assert isinstance(v, float) and v > 0 and v == v and v != float("inf")


# ---------------------------------------------------------------- the night
def test_the_finished_days_of_each_plug_are_kept_encrypted_without_the_uuid(tmp_path):
    store = Store(tmp_path, "pw")
    acc = account()
    c = run(store, acc)
    save(store)
    doc = saved(tmp_path)
    assert doc["daily"]["m0"] == {"2026-11-30": VALUES[0], "2026-12-01": VALUES[0] + 1, "2026-12-02": VALUES[0] + 2}
    # the 0 of m1 is not kept (A22), and its current day neither
    assert doc["daily"]["m1"] == {"2026-11-30": VALUES[1], "2026-12-02": VALUES[1] + 5}
    assert "m2" not in doc["daily"]  # offline: no day, never a 0
    assert {k: p["name"] for k, p in doc["plugs"].items()} == dict(zip(["m0", "m1", "m2"], NAMES, strict=True))
    text = json.dumps(doc)
    for uuid in UUIDS:
        assert uuid not in text
    assert set(doc["plug_keys"]["keys"].values()) == {"m0", "m1", "m2"}
    assert not any(k.startswith("p") for k in doc["daily"])
    assert (c.plugs, c.online, c.with_history, c.added, c.kept, c.current, c.zeros) == (3, 2, 2, 5, 0, 2, 1)
    # encrypted on disk: no name, no value, no date in clear
    raw = (tmp_path / "meross.enc.json").read_text()
    for word in [*NAMES, str(VALUES[0]), "2026-12-01"]:
        assert word not in raw


def test_a_kept_day_is_never_rewritten_and_a_new_finished_day_is_added(tmp_path):
    store = Store(tmp_path, "pw")
    run(store, account())
    save(store)
    store = Store(tmp_path, "pw")
    acc = account(last=TODAY + timedelta(days=1))  # next night: every value moved by one day
    c = run(store, acc, now=NOW + timedelta(days=1))
    save(store)
    doc = saved(tmp_path)
    # 2026-12-01 was kept at 1238 and is now reported 1237: left as it was
    assert doc["daily"]["m0"]["2026-12-01"] == VALUES[0] + 1
    assert doc["daily"]["m0"]["2026-12-02"] == VALUES[0] + 2
    assert doc["daily"]["m0"]["2026-12-03"] == VALUES[0] + 2  # the day that was running is now finished
    # m0 adds 12-03; m1 adds 12-01 (reported 0 the night before, not kept then) and 12-03
    assert (c.added, c.kept, c.differ) == (3, 2, 2)
    assert doc["daily"]["m1"]["2026-12-01"] == VALUES[1]


def test_a_plug_known_again_keeps_its_key_even_after_a_night_offline(tmp_path):
    store = Store(tmp_path, "pw")
    run(store, account(offline=False))
    save(store)
    store = Store(tmp_path, "pw")
    acc = account()
    acc.devices_ = [acc.devices_[2], acc.devices_[0]]  # order changed, m1 gone
    run(store, acc)
    save(store)
    doc = saved(tmp_path)
    assert doc["daily"]["m2"] == {"2026-12-02": VALUES[2]}  # Consumption: J-1 kept, J not
    assert set(doc["plug_keys"]["keys"].values()) == {"m0", "m1", "m2"}


def test_one_login_one_logout_and_the_logout_even_when_the_list_fails(tmp_path):
    store = Store(tmp_path, "pw")
    acc = account()
    run(store, acc)
    assert acc.calls.count("login") == 1 and acc.calls[-2:] == ["close", "logout"]
    acc = account()
    acc.list_error = RuntimeError(f"devList {UUIDS[0]} {NAMES[0]}")
    with pytest.raises(meross.MerossError) as err:
        run(store, acc)
    assert acc.calls[-2:] == ["close", "logout"]
    assert NAMES[0] not in str(err.value) and UUIDS[0] not in str(err.value)


class BadLoginException(Exception):
    """Named like the library's (model/http/exception.py): classify reads the type, never the text."""


def test_a_refused_login_is_a_safe_error_that_asks_for_new_secrets(tmp_path):
    acc = account()
    acc.login_error = BadLoginException(f"bad login for {EMAIL} / {PASSWORD}")
    with pytest.raises(meross.MerossError) as err:
        run(Store(tmp_path, "pw"), acc)
    assert err.value.auth is True
    assert "identifiants refusés" in str(err.value)
    assert EMAIL not in str(err.value) and PASSWORD not in str(err.value)
    assert acc.calls == ["login", "close", "logout"]


def test_an_answer_of_unknown_form_fails_the_source_after_the_other_plugs(tmp_path):
    store = Store(tmp_path, "pw")
    acc = account()
    acc.answers[(UUIDS[0], CONSUMPTIONX)] = {"consumptionx": {"oops": 1}}
    with pytest.raises(FormatError):
        run(store, acc)
    assert store.doc("meross")["daily"]["m1"]  # the other plug is kept
    assert "m0" not in store.doc("meross").get("daily", {})
    assert acc.calls[-1] == "logout"


def test_a_plug_that_does_not_answer_leaves_its_days_absent(tmp_path):
    store = Store(tmp_path, "pw")
    acc = account()
    acc.ask_errors[(UUIDS[1], CONSUMPTIONX)] = TimeoutError()
    acc.answers[(UUIDS[0], ABILITY)] = ABILITY_NONE
    c = run(store, acc)
    assert store.doc("meross").get("daily", {}) == {}
    assert c.failed == 1 and c.with_history == 0 and c.unmetered == 1


@pytest.mark.parametrize("cap", [0, 1, 3])  # before the login, before the list, at the second ask
def test_the_call_cap_stops_cleanly_and_still_logs_out(tmp_path, cap):
    METER.reset({"meross": cap})
    acc = account()
    with pytest.raises(CallCapReached):
        run(Store(tmp_path, "pw"), acc)
    assert acc.calls[-1] == "logout"


def test_the_calls_of_a_night_with_three_plugs_are_those_the_docs_write(tmp_path):
    """#704: « 8 pour trois prises » (README, docs/api-notes.md, docs/juridique.md) is the count of the
    meter for three online plugs that announce their history: login, list, two per plug, logout not
    counted. A night that asked one more thing, or a doc that wrote 9 (as it did), fails here."""
    METER.reset({"meross": DEFAULT_CAPS["meross"]})
    acc = account(offline=False)
    c = run(Store(tmp_path, "pw"), acc)
    assert (c.plugs, c.online, c.with_history) == (3, 3, 3)
    n = METER.calls["meross"]
    assert acc.calls.count("logout") == 1  # done, and not in the count
    written = {
        "README.md": r"une nuit à trois prises en fait (\d+)",
        "docs/api-notes.md": r"une nuit à trois prises : (\d+)\)|\((\d+) pour trois prises",
        "docs/juridique.md": r", (\d+) pour trois prises\)",
    }
    for path, pattern in written.items():
        text = (ROOT / path).read_text(encoding="utf-8")
        found = [next(g for g in m.groups() if g) for m in re.finditer(pattern, text)]
        assert found, f"{path} : motif introuvable ({pattern})"
        assert set(found) == {str(n)}, f"{path} dit {found}, le compteur {n}"


def test_without_the_library_the_source_says_so(monkeypatch, tmp_path):
    import sys

    monkeypatch.setitem(sys.modules, "meross_iot", None)  # never the real library: no request here
    with pytest.raises(meross.MerossError, match="meross_iot"):
        meross.collect(Store(tmp_path, "pw"), EMAIL, PASSWORD, TZ)


# ---------------------------------------------------------------- the public log
FORBIDDEN = [*UUIDS, *NAMES, EMAIL, PASSWORD, *map(str, VALUES), "2026-11-30", "2026-12-01", "2026-12-02"]


def test_the_log_and_the_note_hold_counts_only(tmp_path, caplog, capsys):
    redact.install(streams=False)
    try:
        with caplog.at_level(logging.DEBUG):
            c = run(Store(tmp_path, "pw"), account())
            logging.getLogger("meross_iot.manager").warning("Device %s (%s)", NAMES[0], UUIDS[0])
    finally:
        redact.uninstall()
    # the library's loggers are cut by the source itself (no record at all, masked or not)
    assert not [r for r in caplog.records if r.name.startswith(LIBRARY_LOGGERS)]
    note = meross.note(c)
    text = "\n".join(r.getMessage() for r in caplog.records) + capsys.readouterr().out + note
    for word in FORBIDDEN:
        assert word not in text, word
    assert not re.search(r"\b[0-9a-f]{32}\b", text)
    assert note.startswith("3 prises, 2 en ligne, 2 avec historique ; 5 jours terminés ajoutés, 0 déjà gardés")
    assert "1 à 0 Wh non gardés" in note


def test_sync_records_a_meross_failure_without_breaking(tmp_path, monkeypatch, capsys):
    import collector.__main__ as main

    sources = main.Sources(None)
    store = Store(tmp_path, "pw")
    monkeypatch.setattr(
        meross, "collect", lambda *a, **k: (_ for _ in ()).throw(meross.MerossError("Meross : x", auth=True))
    )
    row = main._meross(Settings(meross_email=EMAIL, meross_password=PASSWORD), store, TZ, sources)
    assert sources.state["meross"]["auth_expired"] is True
    assert sources.state["meross"]["credential"] not in (EMAIL, PASSWORD)
    assert any("MEROSS_PASSWORD" in a for a in sources.alerts())
    assert row == "| Prises Meross | échec : Meross : x |"
    out = capsys.readouterr().out
    assert EMAIL not in out and PASSWORD not in out
    # Whatever the library raises, the collection goes on: the type only, never the message.
    monkeypatch.setattr(meross, "collect", lambda *a, **k: (_ for _ in ()).throw(RuntimeError(f"{EMAIL} {UUIDS[0]}")))
    row = main._meross(Settings(meross_email=EMAIL, meross_password=PASSWORD), store, TZ, sources)
    assert row == "| Prises Meross | échec : erreur RuntimeError |"
    assert sources.state["meross"]["message"] == "erreur RuntimeError"
    # A success: the counts in the summary row and in the sources state.
    monkeypatch.setattr(meross, "collect", lambda *a, **k: meross.Counts(plugs=3, online=3, with_history=3, added=3))
    row = main._meross(Settings(meross_email=EMAIL, meross_password=PASSWORD), store, TZ, sources)
    assert row.startswith("| Prises Meross | 3 prises, 3 en ligne, 3 avec historique ; 3 jours terminés ajoutés")
    assert "error" not in sources.state["meross"] or sources.state["meross"]["ok"] >= sources.state["meross"]["error"]


def test_sync_calls_meross_only_with_both_secrets():
    src = (ROOT / "collector" / "__main__.py").read_text()
    assert "if s.meross_email and s.meross_password:" in src
    assert src.count("_meross(s, store") == 1  # one call, so one login per collection


# ---------------------------------------------------------------- the audit and the quality report
def test_the_audit_knows_the_meross_series_and_its_two_sources_check():
    assert SERIES_LABEL[("meross", "daily")] and SERIES_UNIT[("meross", "daily")] == "Wh"
    room = {f"2026-11-{d:02d}": 3000.0 + d for d in range(1, 29)}
    plug = dict(room)
    docs = {"2026": {"daily": {"r1": room}}, "meross": {"daily": {"m0": plug}, "plugs": {"m0": {"name": NAMES[0]}}}}
    a = Audit(docs, ZoneInfo(TZ), "2026-11-30", {}, None)
    a.two_sources()
    found = [f for f in a.findings if f.code == "deux-sources"]
    assert found and found[0].doc == "meross"


def test_the_audit_flags_an_impossible_meross_value():
    docs = {"meross": {"daily": {"m0": {"2026-11-01": -5.0, "2026-11-02": 300.0}}}}
    a = Audit(docs, ZoneInfo(TZ), "2026-11-30", {}, None)
    a.impossible()
    assert any(f.code == "valeur-impossible" and f.doc == "meross" for f in a.findings)


def test_the_quality_report_counts_the_meross_days(tmp_path):
    from collector.quality import report

    store = Store(tmp_path, "pw")
    for d in ("2026-11-01", "2026-11-02", "2026-11-04"):
        store.put("meross", "daily", "m0", d, 500.0)
    store.put("meross", "daily", "m1", "2026-11-03", 20.0)
    save(store)
    lines = report(Store(tmp_path, "pw"), stopped=[])
    line = next(x for x in lines if "prises Meross" in x)
    assert "m0 3/4" in line and "m1 1/1" in line
    assert "500" not in "\n".join(lines)


# ---------------------------------------------------------------- the dependency and the workflows
def test_the_collection_installs_the_meross_lock_without_secret_and_gives_the_secrets_to_one_step():
    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "collect.yml").read_text())
    steps = wf["jobs"]["collect"]["steps"]
    installs = [i for i, s in enumerate(steps) if "pip install" in str(s.get("run", ""))]
    assert len(installs) == 1
    install = steps[installs[0]]
    assert "--require-hashes" in install["run"] and "requirements-meross.txt" in install["run"]
    assert "requirements-lock.txt" in install["run"] and not install.get("env")
    holders = [s for s in steps if any("MEROSS" in str(v) for v in (s.get("env") or {}).values())]
    assert [s.get("name") for s in holders] == ["Collecte"]
    env = holders[0]["env"]
    assert env["MEROSS_EMAIL"] == "${{ secrets.MEROSS_EMAIL }}"
    assert env["MEROSS_PASSWORD"] == "${{ secrets.MEROSS_PASSWORD }}"
    assert env["MAX_CALLS_MEROSS"] == "${{ vars.MAX_CALLS_MEROSS }}"
    assert installs[0] < steps.index(holders[0])
    # the pip cache is keyed on both locks
    setup = next(s for s in steps if "setup-python" in str(s.get("uses", "")))
    assert "requirements-meross.txt" in setup["with"]["cache-dependency-path"]


def test_the_hourly_snapshot_never_reaches_meross():
    """D109 a: the daily history only; the hourly workflow has neither the library nor the secrets."""
    text = (ROOT / ".github" / "workflows" / "releve-horaire.yml").read_text()
    assert "meross" not in text.lower()


def test_the_meross_cap_is_a_default_of_the_budget():
    assert DEFAULT_CAPS["meross"] == 30


# ---------------------------------------------------------------- #703: the demo's made-up plugs
@pytest.mark.parametrize("where", ["generated", "published"])
def test_the_demo_plugs_are_written_by_the_collection_with_a_gap_never_0(tmp_path, where):
    """The demo's Meross plugs come from the collection itself (A20), on a made-up account: generic
    names, no uuid kept, 90 finished days, the week the cloud reported at 0 Wh absent (never 0), a
    plug without history named without any day; the meter and the log's registry left untouched."""
    from collector import demo

    today = date(2026, 11, 9)  # the day the published demo was generated (tests/test_audit.py)
    if where == "generated":
        before = (dict(METER.calls), redact.registered())
        demo.generate(tmp_path, today=today)
        assert (dict(METER.calls), redact.registered()) == before  # the demo is not a collection
        folder = tmp_path
    else:
        folder = ROOT / "web" / "public" / "demo"
    store = Store(folder, "demo")
    doc = store.doc("meross")
    assert store.meta["has_meross"] is True
    names = {k: p["name"] for k, p in doc["plugs"].items()}
    assert names == {"m0": "Sèche-linge", "m1": "Lave-vaisselle", "m2": "Cave à vin"}
    assert "demo-meross" not in json.dumps(doc)  # the uuid never kept, only its salted hash
    daily = doc["daily"]
    assert sorted(daily) == ["m0", "m1"]  # « Cave à vin » announces no history: no day at all
    days = [(today - timedelta(days=n)).isoformat() for n in range(demo.MEROSS_DAYS, 0, -1)]
    assert sorted(daily["m0"]) == days  # 90 finished days, today left out
    gap = {(today - timedelta(days=n)).isoformat() for n in range(demo.MEROSS_GAP[1], demo.MEROSS_GAP[0] + 1)}
    assert len(gap) == 7 and sorted(daily["m1"]) == [d for d in days if d not in gap]
    assert all(v > 0 for p in daily.values() for v in p.values())
    st = store.meta["sources"]["meross"]
    assert st["ok"].startswith(today.isoformat()) and st["since"] == days[0] and "error" not in st
    assert st["note"].startswith("3 prises, 3 en ligne, 2 avec historique") and "7 à 0 Wh non gardés" in st["note"]


def test_a_night_no_plug_answers_fails_the_source_from_the_third(tmp_path, monkeypatch):
    """V3 (owner, 26/12/2026): three nights in a row, not three runs; one answering plug starts over."""
    import collector.__main__ as main

    sources = main.Sources(None)
    store = Store(tmp_path, "pw")
    settings = Settings(meross_email=EMAIL, meross_password=PASSWORD)

    def night(day: str, **counts) -> str:
        sources.now = f"{day}T03:00:00+00:00"
        monkeypatch.setattr(meross, "collect", lambda *a, **k: meross.Counts(**counts))
        return main._meross(settings, store, TZ, sources)

    silent = {"plugs": 2, "online": 1, "failed": 1}
    night("2026-12-01", **silent)
    night("2026-12-01", **silent)  # a second run of the same night
    night("2026-12-02", **silent)
    assert "error" not in sources.state["meross"]
    row = night("2026-12-03", plugs=2)
    assert row == "| Prises Meross | échec : aucune prise ne répond depuis 3 nuits |"
    assert sources.state["meross"]["message"] == "Meross : aucune prise ne répond depuis 3 nuits"
    assert sources.state["meross"]["error"] > sources.state["meross"]["ok"]
    assert "4 nuits" in night("2026-12-04", plugs=2)
    night("2026-12-05", plugs=2, online=1, with_history=1)
    night("2026-12-06", **silent)
    assert sources.state["meross"]["ok"].startswith("2026-12-06")


def test_a_night_not_seen_starts_the_three_over(tmp_path, monkeypatch):
    """#871 L16: the three nights follow each other; a night without an answer from Meross (login in
    failure, no collection) between two silent ones starts the count over."""
    import collector.__main__ as main

    sources = main.Sources(None)
    store = Store(tmp_path, "pw")
    settings = Settings(meross_email=EMAIL, meross_password=PASSWORD)

    def night(day: str, fails: bool = False) -> str:
        sources.now = f"{day}T03:00:00+00:00"

        def collect(*a, **k):
            if fails:
                raise meross.MerossError("login refused")
            return meross.Counts(plugs=2)

        monkeypatch.setattr(meross, "collect", collect)
        return main._meross(settings, store, TZ, sources)

    night("2026-12-01")
    night("2026-12-02")
    night("2026-12-03", fails=True)
    assert "depuis" not in night("2026-12-04")  # the first night of a new count, not the third
    night("2026-12-05")
    assert "3 nuits" in night("2026-12-06")
    assert "depuis" not in night("2027-01-09")  # weeks without a collection
    night("2027-12-31")
    night("2028-01-01")
    assert "3 nuits" in night("2028-01-02")  # across a new year


def test_a_device_without_meter_does_not_hide_silent_plugs(tmp_path, monkeypatch):
    """Two metering plugs offline and an online switch: nothing is measured. A switch alone is fine."""
    import collector.__main__ as main

    def message(**counts):
        sources = main.Sources(None)
        monkeypatch.setattr(meross, "collect", lambda *a, **k: meross.Counts(**counts))
        for day in (1, 2, 3):
            sources.now = f"2026-12-0{day}T03:00:00+00:00"
            main._meross(Settings(meross_email=EMAIL, meross_password=PASSWORD), Store(tmp_path, "pw"), TZ, sources)
        return sources.state["meross"].get("message", "")

    assert "3 nuits" in message(plugs=3, online=1, unmetered=1)
    assert message(plugs=1, online=1, unmetered=1) == ""


def test_an_account_without_any_plug_is_not_a_silent_night(tmp_path, monkeypatch):
    import collector.__main__ as main

    sources = main.Sources(None)
    monkeypatch.setattr(meross, "collect", lambda *a, **k: meross.Counts())
    for day in (1, 2, 3, 4):
        sources.now = f"2026-12-0{day}T03:00:00+00:00"
        main._meross(Settings(meross_email=EMAIL, meross_password=PASSWORD), Store(tmp_path, "pw"), TZ, sources)
    assert "error" not in sources.state["meross"]


@pytest.mark.parametrize("at", [ABILITY, CONSUMPTIONX])
def test_the_note_names_the_kind_of_error_of_a_silent_plug_and_nothing_else(tmp_path, at):
    acc = account()
    acc.ask_errors[(UUIDS[1], at)] = TimeoutError(f"{NAMES[1]} {UUIDS[1]}")
    note = meross.note(run(Store(tmp_path, "pw"), acc))
    assert "1 prise sans réponse (TimeoutError), rattrapée demain" in note
    assert not [w for w in FORBIDDEN if w in note]


def test_an_unreadable_ability_answer_is_named_too(tmp_path):
    acc = account()
    acc.answers[(UUIDS[1], ABILITY)] = {}
    assert "sans réponse (réponse illisible)" in meross.note(run(Store(tmp_path, "pw"), acc))


# ---------------------------------------------------------------- mutation survivors (scripts/mutation_collecteur.py)
def test_a_plug_name_is_cut_at_sixty_characters(tmp_path):
    store = Store(tmp_path, "pw")
    run(store, FakeAccount(devices=[(UUIDS[0], "x" * 61, False)], answers={}))
    assert store.doc("meross")["plugs"]["m0"]["name"] == "x" * 60


def test_a_day_is_kept_and_compared_to_a_tenth_of_wh(tmp_path):
    store = Store(tmp_path, "pw")
    counts = meross.Counts()
    meross.keep(store, "m0", {"2026-12-01": 100.04}, counts)
    assert store.doc("meross")["daily"]["m0"]["2026-12-01"] == 100.0
    meross.keep(store, "m0", {"2026-12-01": 100.04}, counts)
    assert (counts.added, counts.kept, counts.differ) == (1, 1, 0)


@pytest.mark.parametrize("unread", [{"ask_errors": {(UUIDS[0], ABILITY): TimeoutError()}}, {}])
def test_abilities_that_cannot_be_read_count_the_plug_as_failed(tmp_path, unread):
    acc = FakeAccount(devices=[(UUIDS[0], NAMES[0], True)], answers={(UUIDS[0], ABILITY): {}}, **unread)
    c = run(Store(tmp_path, "pw"), acc)
    assert (c.failed, c.unmetered, c.with_history) == (1, 0, 0)


def test_the_history_is_asked_on_channel_zero_and_an_error_names_its_namespace(tmp_path):
    asked = []

    class Recording(FakeAccount):
        async def ask(self, device, namespace, payload):
            asked.append(payload)
            return await super().ask(device, namespace, payload)

    acc = Recording(
        devices=[(UUIDS[0], NAMES[0], True)],
        answers={(UUIDS[0], ABILITY): ABILITY_X, (UUIDS[0], CONSUMPTIONX): {}},
    )
    with pytest.raises(FormatError) as err:
        run(Store(tmp_path, "pw"), acc)
    assert asked == [{}, {"channel": 0}]
    assert err.value.endpoint == "ConsumptionX"


@pytest.mark.parametrize(
    ("given", "used"), [("", meross.DEFAULT_API_BASE), ("https://eu.example.org/", "https://eu.example.org")]
)
def test_the_api_base_is_the_one_given_else_the_default(tmp_path, monkeypatch, caplog, given, used):
    bases = []

    def cloud(email, password, api_base):
        bases.append(api_base)
        return account()

    monkeypatch.setattr(meross, "library_installed", lambda: True)
    monkeypatch.setattr(meross, "MerossCloud", cloud)
    with caplog.at_level(logging.INFO, logger="collector.meross"):
        c = meross.collect(Store(tmp_path, "pw"), EMAIL, PASSWORD, TZ, given, now=NOW)
    assert bases == [used]
    assert f"Meross : {meross.note(c)}" in [r.getMessage() for r in caplog.records]


def test_the_note_agrees_with_one_or_two_silent_plugs():
    assert "1 prise sans réponse, rattrapée demain" in meross.note(meross.Counts(plugs=2, failed=1))
    assert "2 prises sans réponse, rattrapées demain" in meross.note(meross.Counts(plugs=2, failed=2))


@pytest.mark.parametrize(("logout", "said"), [("", False), ("ok", False), ("timeout", True)])
def test_the_note_says_only_a_failed_logout(logout, said):
    assert ("déconnexion" in meross.note(meross.Counts(plugs=1, logout=logout))) is said
