import importlib.util

import pytest

from collector import redact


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
