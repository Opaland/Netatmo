"""#700: the Meross diagnostic prints counts and codes only, logs nothing of the library, masks a
Meross uuid, and always logs out.

No network: the account is a FAKE given as the INPUT of the code under test (like FakeConnector),
built on the answers of the form read in meross_iot 0.4.10.4 (file and line cited at each fixture).
It proves what is counted and printed, never that Meross answers this way: the real API is proved
only by the owner's run of « Diagnostic », box « Prises Meross » (gesture G1).
"""

from __future__ import annotations

import logging
import re
import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from collector import meross_diag as md
from collector import redact

ROOT = Path(__file__).resolve().parents[1]

NOW = datetime(2026, 11, 30, 10, 0, tzinfo=UTC)  # J = 2026-11-30
EMAIL = "zorglub@example.org"
PASSWORD = "MEROSS-PASS-951"
TOKEN = "TOKEN-ZORGLUB-357"
# Fictitious devices: a Meross uuid is 32 hex characters (model/http/device.py:16-24).
UUIDS = ["0123456789abcdef0123456789abcd01", "0123456789abcdef0123456789abcd02", "0123456789abcdef0123456789abcd03"]
NAMES = ["Frigo Zorglub", "Lave-linge Zorglub", "Sèche-linge Zorglub"]
MODEL = "mss999z"
VALUES = [4321, 1234, 5678]  # Wh, fictitious

# meross_iot/manager.py:437-449: `GET Appliance.System.Ability` → payload {"ability": {name: {}}}
ABILITY_X = {
    "ability": {
        "Appliance.System.All": {},
        "Appliance.Control.ToggleX": {},
        "Appliance.Control.ConsumptionX": {},
        "Appliance.Control.Electricity": {},
    }
}
ABILITY_NONE = {"ability": {"Appliance.System.All": {}, "Appliance.Control.ToggleX": {}}}


def consumptionx(days: int, last: date, value: int, skip: tuple[int, ...] = ()) -> dict:
    """controller/mixins/consumption.py:21-45: {"consumptionx": [{"date": "AAAA-MM-JJ", "value": Wh}]}"""
    rows = []
    for i in range(days):
        if i in skip:
            continue
        rows.append({"date": (last - timedelta(days=days - 1 - i)).isoformat(), "time": 1700000000, "value": value})
    rows[0]["value"] = 0
    return {"consumptionx": rows}


class FakeAccount:
    """A fake Meross account: the INPUT of `diagnose`, never a substitute proving the API."""

    def __init__(self, devices=None, answers=None, login_error=None, list_error=None, ask_error=None):
        self.region = None
        self.devices_ = devices if devices is not None else []
        self.answers = answers or {}
        self.login_error, self.list_error, self.ask_error = login_error, list_error, ask_error
        self.calls: list[str] = []
        self.seen_registered: list[bool] = []

    async def login(self):
        self.calls.append("login")
        if self.login_error:
            raise self.login_error

    async def devices(self):
        self.calls.append("devices")
        if self.list_error:
            raise self.list_error
        return [md.Device(uuid=u, name=n, online=o) for u, n, o in self.devices_]

    async def ask(self, device, namespace, payload):
        self.calls.append(f"ask {namespace}")
        # The name is masked by the time the first command is sent (registered as soon as read).
        self.seen_registered.append(redact.redact(device.name) == redact.MASK)
        if self.ask_error:
            raise self.ask_error
        return self.answers[(device.uuid, namespace)]

    async def logout(self):
        self.calls.append("logout")

    def close(self):
        self.calls.append("close")


def account() -> FakeAccount:
    last = NOW.date() - timedelta(days=1)
    return FakeAccount(
        devices=[(UUIDS[0], NAMES[0], True), (UUIDS[1], NAMES[1], True), (UUIDS[2], NAMES[2], False)],
        answers={
            (UUIDS[0], md.ABILITY): ABILITY_X,
            (UUIDS[0], md.CONSUMPTIONX): consumptionx(30, last, VALUES[0], skip=(10,)),
            (UUIDS[1], md.ABILITY): ABILITY_NONE,
        },
    )


FORBIDDEN = [*UUIDS, *NAMES, MODEL, EMAIL, PASSWORD, TOKEN, *map(str, VALUES), "2026-11-29", "2026-10-31"]


def assert_clean(text: str) -> None:
    for word in FORBIDDEN:
        assert word not in text, word
    assert not re.search(r"\b[0-9a-f]{32}\b", text)


@pytest.fixture(autouse=True)
def _restore_library_loggers():
    saved = {n: (logging.getLogger(n).handlers[:], logging.getLogger(n).propagate, logging.getLogger(n).level)
             for n in (*md.LIBRARY_LOGGERS, "meross_iot.manager")}  # fmt: skip
    yield
    for n, (handlers, propagate, level) in saved.items():
        lg = logging.getLogger(n)
        lg.handlers[:], lg.propagate = handlers, propagate
        lg.setLevel(level)


# ---------------------------------------------------------------- the report (pure)
def test_the_report_holds_counts_codes_and_pseudonyms_only():
    result = md.asyncio.run(md.diagnose(account()))
    text = "\n".join(md.report_lines(result, NOW))
    assert_clean(text)
    assert "Connexion : réussie" in text
    assert "Appareils du compte : 3, dont en ligne : 2" in text
    assert "m0 : en ligne ; ConsumptionX oui, Consumption non, Electricity oui" in text
    assert "historique : 29 jours, de J-30 à J-1 (manquants : 1, à zéro : 1)" in text
    assert "m1 : en ligne ; ConsumptionX non, Consumption non, Electricity non" in text
    assert "m2 : hors ligne (pas interrogé)" in text
    assert "Déconnexion : faite" in text
    answers = dict(md.answers(result, NOW.date()))
    assert answers["H1"].startswith("oui (3 appareils")
    assert answers["H2"].startswith("oui (2 sur 2")
    assert answers["H3"].startswith("oui (1 sur 2")
    assert answers["H4"] == "jours rendus par appareil : 29"
    assert answers["H5"] == "dernier jour : J-1 ; le jour en cours (UTC) figure : non"
    assert answers["H7"].startswith("oui")
    assert answers["H8"].startswith("oui pour ce lancement")


def test_the_place_of_the_last_day_and_the_current_day():
    assert md.place(date(2026, 11, 30), date(2026, 11, 30)) == "J"
    assert md.place(date(2026, 11, 28), date(2026, 11, 30)) == "J-2"
    assert md.place(date(2026, 12, 1), date(2026, 11, 30)) == "J+1"
    acc = account()
    acc.answers[(UUIDS[0], md.CONSUMPTIONX)] = consumptionx(3, NOW.date(), 7)
    result = md.asyncio.run(md.diagnose(acc))
    assert dict(md.answers(result, NOW.date()))["H5"] == "dernier jour : J ; le jour en cours (UTC) figure : oui"
    # Late in the evening (UTC), Paris is already the next day: said, as a shift, with no date.
    assert "jour de Paris = J+1" in "\n".join(md.report_lines(result, datetime(2026, 11, 30, 23, 30, tzinfo=UTC)))


def test_an_answer_of_another_form_is_said_not_read():
    acc = account()
    acc.answers[(UUIDS[0], md.CONSUMPTIONX)] = {"consumptionx": {"oops": NAMES[0]}}
    acc.answers[(UUIDS[1], md.ABILITY)] = ["not", "a", "dict"]
    result = md.asyncio.run(md.diagnose(acc))
    text = "\n".join(md.report_lines(result, NOW))
    assert "historique : échec (forme inconnue)" in text
    assert "m1 : en ligne, capacités sans réponse (forme inconnue)" in text
    assert_clean(text)
    assert md.summarize_history(["2026-11-01", "pas une date", ""]) == md.History(
        days=1, unreadable=2, first=date(2026, 11, 1), last=date(2026, 11, 1)
    )


# ---------------------------------------------------------------- login codes (H7, H8)
# meross_iot/model/http/exception.py: MissingMFA and WrongMFA are BadLoginException; HttpApiError
# carries an ErrorCodes enum (model/http/error_codes.py:81 1028, :84 1030, :93 1033, :174 1301).
class BadLoginException(Exception):
    pass


class MissingMFA(BadLoginException):
    pass


class WrongMFA(BadLoginException):
    pass


class BadDomainException(Exception):
    pass


class TooManyTokensException(Exception):
    pass


class _Code:
    def __init__(self, value):
        self.value = value


class HttpApiError(Exception):
    def __init__(self, value):
        super().__init__(f"Response was: {{'email': '{EMAIL}'}}")  # the message is never printed
        self.error_code = _Code(value)


class CommandTimeoutError(Exception):  # meross_iot/model/exception.py:5
    pass


@pytest.mark.parametrize(
    ("err", "code"),
    [
        (MissingMFA(), "mfa"),
        (WrongMFA(), "mfa-faux"),
        (BadLoginException(EMAIL), "refus"),
        (BadDomainException(), "region"),
        (TooManyTokensException(), "1301"),
        (HttpApiError(1028), "1028"),
        (HttpApiError(1033), "mfa"),
        (HttpApiError(1043), "1043"),
        (CommandTimeoutError(), "delai"),
        (TimeoutError(), "delai"),
        (RuntimeError(UUIDS[0]), "RuntimeError"),
    ],
)
def test_an_error_becomes_a_code_never_its_message(err, code):
    assert md.classify(err) == code


def test_double_authentication_stops_cleanly_without_waiting_for_a_code():
    acc = FakeAccount(login_error=MissingMFA())
    result = md.asyncio.run(md.diagnose(acc))
    assert acc.calls == ["login", "close", "logout"]  # nothing asked, no device listed
    text = "\n".join(md.report_lines(result, NOW))
    assert "Connexion : double authentification demandée (code 1033) : arrêt" in text
    assert "Déconnexion" not in text  # no session was opened
    answers = dict(md.answers(result, NOW.date()))
    assert answers["H7"].startswith("non : le compte demande la double authentification")
    assert answers["H1"].startswith("pas de réponse")


def test_a_refused_login_and_the_rate_codes():
    result = md.asyncio.run(md.diagnose(FakeAccount(login_error=HttpApiError(1028))))
    assert "requêtes trop fréquentes (1028)" in "\n".join(md.report_lines(result, NOW))
    assert dict(md.answers(result, NOW.date()))["H8"] == "non pour ce lancement (code 1028)"
    result = md.asyncio.run(md.diagnose(FakeAccount(login_error=BadLoginException(EMAIL))))
    text = "\n".join(md.report_lines(result, NOW))
    assert "identifiants refusés" in text
    assert_clean(text)


def test_the_region_of_a_redirection():
    assert md.region_of("https://iotx-us.meross.com") == "us"
    assert md.region_of("iotx-ap.meross.com") == "ap"
    assert md.region_of("https://evil.example.org/iotx-eu.meross.com") is None
    acc = account()
    acc.region = "us"
    text = "\n".join(md.report_lines(md.asyncio.run(md.diagnose(acc)), NOW))
    assert "réussie (après redirection vers la région us, code 1030)" in text


# ---------------------------------------------------------------- one login, logout in finally
@pytest.mark.parametrize(
    "acc",
    [
        FakeAccount(devices=[(UUIDS[0], NAMES[0], True)], ask_error=RuntimeError("boom")),
        FakeAccount(list_error=CommandTimeoutError()),
        FakeAccount(devices=[(UUIDS[0], NAMES[0], True)], answers={}),  # KeyError inside the run
    ],
    ids=["commande en échec", "liste en échec", "erreur inattendue"],
)
def test_one_login_and_the_logout_in_a_finally_even_on_error(acc):
    result = md.asyncio.run(md.diagnose(acc))
    assert acc.calls.count("login") == 1
    assert acc.calls.count("logout") == 1 and acc.calls[-1] == "logout"
    assert acc.calls.count("close") == 1
    assert result.logout == "ok"


def test_the_logout_runs_even_when_the_run_is_cut_by_an_exception_it_does_not_catch():
    class Cut(BaseException):  # not an Exception: nothing on the way catches it
        pass

    acc = FakeAccount(devices=[(UUIDS[0], NAMES[0], True)], ask_error=Cut())
    with pytest.raises(Cut):
        md.asyncio.run(md.diagnose(acc))
    assert acc.calls[-2:] == ["close", "logout"]


# ---------------------------------------------------------------- the three guards of the log
def test_the_library_loggers_are_cut(caplog, capsys):
    """meross_iot/manager.py:475-490 logs the name and uuid of each device at WARNING."""
    redact.install(streams=False)
    md.silence_library_logs()
    with caplog.at_level(logging.DEBUG):
        logging.getLogger("meross_iot.manager").warning("ENROLLEMENT: Device %s (%s)", NAMES[0], UUIDS[0])
        logging.getLogger("meross_iot.http_api").debug("Authorization: %s", TOKEN)
        logging.getLogger("paho.mqtt.client").error("device %s", NAMES[1])
    assert caplog.records == []
    cap = capsys.readouterr()
    assert cap.out == "" and cap.err == ""


def test_every_uuid_and_name_read_is_registered_before_any_command():
    acc = account()
    md.asyncio.run(md.diagnose(acc))
    assert acc.seen_registered and all(acc.seen_registered)
    assert redact.redact(f"{NAMES[2]} {NAMES[1]}") == f"{redact.MASK} {redact.MASK}"


def test_redact_masks_a_32_hex_meross_uuid():
    assert redact.redact(f"device {UUIDS[0]} offline") == f"device {redact.MASK} offline"
    # Not inside a longer hex string (a git sha is 40), and ordinary numbers are left alone.
    sha = "0123456789abcdef0123456789abcdef01234567"
    assert redact.redact(sha) == sha
    assert redact.redact("30 jours, J-1, 2 appareils") == "30 jours, J-1, 2 appareils"


# ---------------------------------------------------------------- the command
def test_the_command_prints_the_report_in_actions_without_data_or_passphrase(monkeypatch, capsys, tmp_path):
    from collector import __main__ as cli

    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    monkeypatch.delenv("DATA_PASSPHRASE", raising=False)
    monkeypatch.setenv("MEROSS_EMAIL", EMAIL)
    monkeypatch.setenv("MEROSS_PASSWORD", PASSWORD)
    acc = account()
    real_run = md.run
    monkeypatch.setattr(md, "run", lambda e, p, b="": real_run(e, p, b, now=NOW, cloud=acc))
    cli.main(["meross-diagnostic"])
    redact.uninstall()
    out = capsys.readouterr().out
    assert_clean(out)
    assert "m0 : en ligne" in out
    assert list(tmp_path.iterdir()) == []  # nothing written, no data/


def test_the_command_without_the_secrets_or_the_library_says_so(monkeypatch):
    from collector import __main__ as cli

    monkeypatch.delenv("MEROSS_EMAIL", raising=False)
    monkeypatch.delenv("MEROSS_PASSWORD", raising=False)
    with pytest.raises(SystemExit, match="MEROSS_EMAIL et MEROSS_PASSWORD sont à créer"):
        cli.main(["meross-diagnostic"])
    monkeypatch.setenv("MEROSS_EMAIL", EMAIL)
    monkeypatch.setenv("MEROSS_PASSWORD", PASSWORD)
    monkeypatch.setitem(sys.modules, "meross_iot", None)  # never the real library: no request here
    with pytest.raises(SystemExit, match="requirements-meross.txt"):
        cli.main(["meross-diagnostic"])


def test_the_meross_secrets_are_registered_with_the_others():
    from collector.config import Settings

    s = Settings(meross_email=EMAIL, meross_password=PASSWORD)
    redact.register(*s.secret_values())
    assert redact.redact(f"{EMAIL} {PASSWORD}") == f"{redact.MASK} {redact.MASK}"


# ---------------------------------------------------------------- the dependency and the workflow
def test_meross_iot_is_a_lock_of_its_own_imported_by_one_adapter():
    """D107 a (02/12): the library, in its own hashed lock (not in the main one, so the CI tests and
    the hourly snapshot never install it), imported by one module only, installed by the two
    workflows that need it: the diagnostic and the nightly collection (#701)."""
    pyproject = (ROOT / "pyproject.toml").read_text()
    assert "meross" not in pyproject.lower()
    assert "meross" not in (ROOT / "requirements-lock.txt").read_text().lower()
    importers = [p.name for p in (ROOT / "collector").glob("*.py") if "import meross_iot" in p.read_text()
                 or "from meross_iot" in p.read_text()]  # fmt: skip
    assert importers == ["meross_cloud.py"]
    users = sorted(
        wf.name for wf in (ROOT / ".github" / "workflows").glob("*.yml") if "requirements-meross" in wf.read_text()
    )
    assert users == ["collect.yml", "diagnostic.yml"]


def _pins(path: Path) -> dict[str, str]:
    return dict(re.findall(r"^([a-z0-9][a-z0-9._-]*)==(\S+)", path.read_text(), re.M | re.I))


def test_the_meross_lock_is_hashed_and_agrees_with_the_main_lock():
    """Installed together with --require-hashes: every pin hashed, and a package of both files at the
    same version (AGENTS.md §5: the two locks say the same thing where they meet)."""
    text = (ROOT / "requirements-meross.txt").read_text()
    blocks = re.split(r"\n(?=[a-z0-9][a-z0-9._-]*==)", text, flags=re.I)
    pinned = [b for b in blocks if re.match(r"[a-z0-9][a-z0-9._-]*==", b, re.I)]
    assert pinned and all("--hash=sha256:" in b for b in pinned)
    meross, main = _pins(ROOT / "requirements-meross.txt"), _pins(ROOT / "requirements-lock.txt")
    assert meross["meross-iot"] == "0.4.10.4"
    shared = set(meross) & set(main)
    assert shared and all(meross[n] == main[n] for n in shared), {n: (meross[n], main[n]) for n in shared}


def test_the_workflow_gives_the_meross_secrets_to_one_step_of_a_job_of_its_own():
    yaml = pytest.importorskip("yaml")
    wf = yaml.safe_load((ROOT / ".github" / "workflows" / "diagnostic.yml").read_text())
    assert "meross" in wf[True]["workflow_dispatch"]["inputs"]
    jobs = wf["jobs"]
    assert jobs["meross"]["if"] == "${{ inputs.meross }}"
    # The Intuis job does not run when the Meross box is the only one checked.
    assert "!inputs.meross" in jobs["diagnose"]["if"]
    for name, job in jobs.items():
        for step in job["steps"]:
            env = step.get("env", {})
            holds = any("MEROSS" in str(v) for v in env.values())
            if name != "meross":
                assert not holds and "meross" not in str(step.get("run", "")), (name, step)
                continue
            run = str(step.get("run", ""))
            if "pip install" in run:
                assert "--require-hashes" in run and "requirements-meross.txt" in run and not env
            if holds:
                assert run == "python -m collector meross-diagnostic"
                assert "DATA_PASSPHRASE" not in str(env)
    steps = jobs["meross"]["steps"]
    installs = [i for i, s in enumerate(steps) if "pip install" in str(s.get("run", ""))]
    secret = [i for i, s in enumerate(steps) if s.get("env")]
    assert installs and secret and max(installs) < min(secret)


def test_no_workflow_says_the_collection_does_without_meross_iot():
    """#841: written before #701, the comments kept saying so while collect.yml installs it in the job
    that holds every secret."""
    workflows = Path(__file__).resolve().parents[1] / ".github" / "workflows"
    assert "requirements-meross.txt" in (workflows / "collect.yml").read_text(encoding="utf-8")
    stale = [p.name for p in workflows.glob("*.yml") if "collection never" in p.read_text(encoding="utf-8")]
    assert stale == []
