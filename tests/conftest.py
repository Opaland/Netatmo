import importlib.util

import pytest

from collector import redact
from collector.claude_budget import ENV_DAY, ENV_MONTH, ENV_REARM, LEDGER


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
    is shared by the process, like METER)."""
    for name in (ENV_DAY, ENV_MONTH, ENV_REARM):
        monkeypatch.delenv(name, raising=False)
    LEDGER.open(None)
    yield
    LEDGER.open(None)
