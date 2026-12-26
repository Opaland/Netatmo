"""#865 L5: the shared autouse fixture of tests/conftest.py, seen from a file without any fixture of
its own that would remove the same variables."""

from __future__ import annotations

import os

import pytest
from conftest import IA_ENV


@pytest.fixture(scope="module")
def _a_shell_with_the_ia_variables():
    """A shell that exports them: set before the function fixtures run (module scope first)."""
    with pytest.MonkeyPatch.context() as patch:
        for name in IA_ENV:
            patch.setenv(name, "0")
        yield


def test_the_autouse_fixture_drops_the_ia_variables(_a_shell_with_the_ia_variables):
    """`drop_ia_env` removing the variables proves nothing unless `_fresh_ia_budget` calls it."""
    assert [name for name in IA_ENV if name in os.environ] == []
