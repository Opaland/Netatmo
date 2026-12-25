"""#841: the runtime dependencies of the collector are written twice — pyproject.toml (what CI and a
contributor install) and requirements-lock.in (what the workflows holding the secrets install). The
two lists agree, and each of them is pinned in requirements-lock.txt (AGENTS.md §5)."""

from __future__ import annotations

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _name(requirement: str) -> str:
    return re.split(r"[\s<>=!~;\[]", requirement, maxsplit=1)[0].lower().replace("_", "-")


def _lock_in() -> list[str]:
    lines = (ROOT / "requirements-lock.in").read_text(encoding="utf-8").splitlines()
    return sorted(line.strip() for line in lines if line.strip() and not line.startswith(("#", "-")))


def test_pyproject_and_the_lock_list_the_same_dependencies():
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    declared = project["dependencies"] + project["optional-dependencies"]["ai"]
    assert sorted(declared) == _lock_in()  # names and bounds


def test_each_dependency_is_pinned_in_the_lock():
    lock = (ROOT / "requirements-lock.txt").read_text(encoding="utf-8")
    pinned = {name.lower().replace("_", "-") for name in re.findall(r"^([A-Za-z0-9_.-]+)==", lock, re.M)}
    assert {_name(r) for r in _lock_in()} <= pinned
