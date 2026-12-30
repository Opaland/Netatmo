import importlib.util

import pytest

from collector import redact
from collector.budget import METER
from collector.claude_budget import ENV_DAY, ENV_FILE, ENV_MONTH, ENV_REARM, LEDGER
from collector.daynote import ENV_MAX as ENV_DAY_NOTES

# #729, #782: the caps of the calls to Claude that a variable of the environment changes; a local value
# (an export left in the shell) must not change what the tests see.
IA_ENV = (ENV_DAY, ENV_MONTH, ENV_REARM, ENV_FILE, ENV_DAY_NOTES)


def drop_ia_env(monkeypatch) -> None:
    """Remove every variable of IA_ENV for the test (restored after it)."""
    for name in IA_ENV:
        monkeypatch.delenv(name, raising=False)


@pytest.fixture(autouse=True)
def _isolated_redaction(monkeypatch):
    """Each test starts without registered values, record factory, excepthook or wrapped
    streams, and outside GitHub Actions (the same behaviour locally and in CI)."""
    monkeypatch.delenv("GITHUB_ACTIONS", raising=False)
    redact.reset()
    yield
    redact.uninstall()
    redact.reset()


@pytest.fixture(autouse=True)
def _no_real_claude(request, monkeypatch):
    """#728: a test that builds a real Anthropic client fails, whatever path builds it (a forgotten
    `client=`, the harness's factory, the SDK itself). Only the tests marked `claude` may
    (tests/test_claude_reel.py, `pytest -m claude`, by hand)."""
    if request.node.get_closest_marker("claude") is None and importlib.util.find_spec("anthropic"):
        from claude_factice import interdire_vrai_client

        interdire_vrai_client(monkeypatch)
    yield


@pytest.fixture(autouse=True)
def _fresh_ia_budget(monkeypatch):
    """#729: each test starts with an empty ledger of calls to Claude and the default caps (the ledger
    is shared by the process, like METER), MAX_DAY_NOTES included (#782)."""
    drop_ia_env(monkeypatch)
    # #793: the week note is off unless a test is about it (tests/test_agent.py): the other tests of the
    # night count their own requests
    monkeypatch.setenv("MOT_DE_LA_SEMAINE", "0")
    monkeypatch.setenv("EXPLICATION_TARIF", "0")  # #794: same (tests/test_tarif.py)
    LEDGER.open(None)
    yield
    LEDGER.open(None)


@pytest.fixture(autouse=True)
def _fresh_meter():
    """#1190: the meter of the API calls is shared by the process: the calls and the caps of a collection
    run by one test never count against the next one, whatever the order of the files."""
    METER.reset()
    yield
    METER.reset()
