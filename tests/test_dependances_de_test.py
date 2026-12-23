"""#759: a test of the collector is never skipped for lack of a module. The tests that reread the workflows were
skipped on the runner for weeks (PyYAML in no lock, `pytest.importorskip`): green, and never run. A module a test
needs is imported at the top of its file, so its absence is a red run, and it is locked in requirements-test.txt."""

import ast
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _name(node: ast.AST) -> str:
    return node.attr if isinstance(node, ast.Attribute) else getattr(node, "id", "")


def _skips_for_a_module(source: str) -> list[int]:
    """Lines that skip a test when a module is missing: `importorskip`, a skip inside `except ImportError`,
    a skip decided by `find_spec`."""
    found = []
    for node in ast.walk(ast.parse(source)):
        if _name(node) == "importorskip":
            found.append(node.lineno)
        elif isinstance(node, ast.ExceptHandler) and node.type is not None:
            if any(_name(n) in ("ImportError", "ModuleNotFoundError") for n in ast.walk(node.type)):
                found += [n.lineno for n in ast.walk(node) if isinstance(n, ast.Call) and _name(n.func) == "skip"]
        elif isinstance(node, ast.Call) and _name(node.func) in ("skip", "skipif"):
            if any(_name(n) == "find_spec" for n in ast.walk(node)):
                found.append(node.lineno)
    return found


def test_no_test_of_the_collector_is_skipped_for_lack_of_a_module():
    skips = {
        p.name: lines
        for p in sorted((ROOT / "tests").rglob("*.py"))
        if (lines := _skips_for_a_module(p.read_text(encoding="utf-8")))
    }
    assert not skips, f"importer le module en tête de fichier et le verrouiller dans requirements-test.txt : {skips}"


def test_the_guard_sees_each_way_of_skipping_for_a_module():
    for source in (
        "yaml = pytest.importorskip('yaml')",
        "from pytest import importorskip\nimportorskip('yaml')",
        "try:\n    import yaml\nexcept ImportError:\n    pytest.skip('absent')",
        "try:\n    import yaml\nexcept (OSError, ModuleNotFoundError):\n    pytest.skip('absent')",
        "@pytest.mark.skipif(importlib.util.find_spec('yaml') is None, reason='absent')\ndef test_a(): pass",
    ):
        assert _skips_for_a_module(source), source
    assert not _skips_for_a_module("if not shutil.which('git'):\n    pytest.skip('git absent')")


def _pins(name: str) -> dict[str, str]:
    text = (ROOT / name).read_text(encoding="utf-8")
    return dict(re.findall(r"^([a-z0-9][a-z0-9._-]*)==([^\s;\\]+)", text, re.M | re.I))


def test_the_test_lock_is_hashed_and_agrees_with_the_main_lock():
    text = (ROOT / "requirements-test.txt").read_text(encoding="utf-8")
    blocks = [b for b in re.split(r"\n(?=[a-z0-9][a-z0-9._-]*==)", text, flags=re.I) if re.match(r"\S+==", b)]
    assert blocks and all("--hash=sha256:" in b for b in blocks)
    tests, main = _pins("requirements-test.txt"), _pins("requirements-lock.txt")
    assert all(tests[n] == main[n] for n in set(tests) & set(main))


def test_the_ci_installs_the_test_lock_with_its_hashes_and_dev_names_the_same_modules():
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    locked = ci.index("pip install --require-hashes -r requirements-test.txt")
    assert locked < ci.index('pip install -e ".[dev]"') < ci.index("run: pytest -q")
    asked = (ROOT / "requirements-test.in").read_text(encoding="utf-8").splitlines()
    dev = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["optional-dependencies"]["dev"]
    wanted = [line for line in asked if line and not line.startswith(("#", "-"))]
    assert wanted and set(wanted) <= set(dev)
