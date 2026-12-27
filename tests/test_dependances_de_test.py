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


def _catches_a_missing_module(node: ast.ExceptHandler) -> bool:
    types = ast.walk(node.type) if node.type else []
    return any(_name(n) in ("ImportError", "ModuleNotFoundError") for n in types)


def _asks_find_spec(node: ast.AST) -> bool:
    return any(_name(n) == "find_spec" for n in ast.walk(node))


def _bound(node: ast.AST) -> list[tuple[str, ast.AST | None]]:
    """(name, value) of each name or attribute (« mod.HAS ») an assignment binds, annotated or not. A tuple
    facing a tuple of the same length is read pair by pair; otherwise every name gets the whole value."""
    if isinstance(node, ast.AnnAssign):
        targets = [node.target]
    elif isinstance(node, ast.Assign):
        targets = node.targets
    else:
        return []
    out = []
    for target in targets:
        value = node.value
        if isinstance(target, ast.Tuple) and isinstance(value, ast.Tuple) and len(target.elts) == len(value.elts):
            pairs = zip(target.elts, value.elts, strict=True)
        else:
            pairs = [(x, value) for x in (target.elts if isinstance(target, ast.Tuple) else [target])]
        out += [(ast.unparse(x), v) for x, v in pairs if isinstance(x, ast.Name | ast.Attribute)]
    return out


def _skips_for_a_module(source: str) -> list[int]:
    """Lines that skip a test when a module is missing: `importorskip`, a skip inside `except ImportError`,
    a skip (in a `skipif` or under an `if`) decided by `find_spec`, directly or through a name it (or the
    `except`) assigned."""
    tree = ast.parse(source)
    flags = set()  # names that say whether a module is there
    for node in ast.walk(tree):
        flags |= {name for name, value in _bound(node) if value and _asks_find_spec(value)}
        if isinstance(node, ast.ExceptHandler) and _catches_a_missing_module(node):
            flags |= {name for n in ast.walk(node) for name, _ in _bound(n)}

    def depends(node: ast.AST) -> bool:
        return _asks_find_spec(node) or any(
            isinstance(n, ast.Name | ast.Attribute) and ast.unparse(n) in flags for n in ast.walk(node)
        )

    def skips(nodes: list) -> list[int]:
        calls = (n for node in nodes for n in ast.walk(node) if isinstance(n, ast.Call))
        return [n.lineno for n in calls if _name(n.func) == "skip"]

    found = []
    for node in ast.walk(tree):
        # a guard clause (`if HAS: return`): what follows it in the function depends on it too
        body = node.body if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) else []
        for i, step in enumerate(body):
            if isinstance(step, ast.If) and depends(step.test) and isinstance(step.body[-1], ast.Return):
                found += skips(body[i + 1 :])
        if _name(node) == "importorskip":
            found.append(node.lineno)
        elif isinstance(node, ast.ExceptHandler) and _catches_a_missing_module(node):
            found += skips([node])
        elif isinstance(node, ast.If) and depends(node.test):
            found += skips(node.body + node.orelse)
        elif isinstance(node, ast.Call) and _name(node.func) in ("skip", "skipif") and depends(node):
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
        "try:\n    import yaml\nexcept ImportError:\n    yaml = None\n"
        "@pytest.mark.skipif(yaml is None, reason='absent')\ndef test_a(): pass",
        "HAS = find_spec('yaml') is not None\n@pytest.mark.skipif(not HAS, reason='absent')\ndef test_a(): pass",
        "def test_a():\n    if importlib.util.find_spec('yaml') is None:\n        pytest.skip('absent')",
        "if find_spec('yaml'):\n    import yaml\nelse:\n    pytest.skip('absent', allow_module_level=True)",
        "try:\n    import yaml\nexcept ImportError:\n    yaml = None\nif yaml is None:\n    pytest.skip('absent')",
        "HAS: bool = find_spec('yaml') is not None\n@pytest.mark.skipif(not HAS, reason='absent')\ndef test_a(): pass",
        "try:\n    import yaml\nexcept ImportError:\n    yaml: object = None\n"
        "@pytest.mark.skipif(yaml is None, reason='absent')\ndef test_a(): pass",
        "HAS, GIT = find_spec('yaml'), which('git')\n@pytest.mark.skipif(not HAS, reason='absent')\ndef test_a(): pass",
        # #871 L12: kept in an attribute; L11: a guard clause, the skip after the `return`
        "mod.HAS = find_spec('yaml')\n@pytest.mark.skipif(not mod.HAS, reason='absent')\ndef test_a(): pass",
        "def test_a():\n    if find_spec('yaml'):\n        return\n    pytest.skip('absent')",
        "HAS, GIT = probe(find_spec('yaml'))\n@pytest.mark.skipif(not HAS, reason='absent')\ndef test_a(): pass",
    ):
        assert _skips_for_a_module(source), source
    for source in (
        "if not shutil.which('git'):\n    pytest.skip('git absent')",
        "def test_a():\n    if find_spec('yaml'):\n        x = 1\n    pytest.skip('git absent')",
        "mod.HAS = find_spec('yaml')\n@pytest.mark.skipif(mod.GIT is None, reason='git')\ndef test_a(): pass",
        "HAS = find_spec('yaml')\nif not shutil.which('git'):\n    pytest.skip('git absent')",
        # a multiple assignment marks only what comes from find_spec
        "HAS, GIT = find_spec('yaml'), which('git')\n"
        "@pytest.mark.skipif(GIT is None, reason='git')\ndef test_a(): pass",
        "d['k'] = find_spec('yaml')\n@pytest.mark.skipif(sys.platform == 'win32', reason='os')\ndef test_a(): pass",
    ):
        assert not _skips_for_a_module(source), source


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
    runs = re.findall(r"^\s*- run: (.+)$", ci, re.M)  # active steps only: a commented one is not installed
    locked = runs.index("pip install --require-hashes -r requirements-test.txt")
    # #841: the tools too (pytest, ruff) come from the lock, the collector itself adds nothing
    assert locked < runs.index("pip install --no-deps -e .") < runs.index("pytest -q")
    asked = (ROOT / "requirements-test.in").read_text(encoding="utf-8").splitlines()
    project = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    dev = project["optional-dependencies"]["dev"]
    wanted = [line for line in asked if line and not line.startswith(("#", "-"))]
    # `anthropic` is the collector's own (requirements-lock.txt)
    assert set(wanted) == {d for d in dev if not d.startswith("anthropic")}
    # asked but not locked = installed by the "dev" extra without a hash: the lock was not regenerated
    locked_names = {n.lower() for n in _pins("requirements-test.txt")}
    assert {re.match(r"[A-Za-z0-9._-]+", w)[0].lower() for w in wanted} <= locked_names


def test_no_workflow_installs_a_package_without_its_hash():
    """#841: `pip install pytest` in a workflow ran whatever version was published that day."""
    loose = [
        f"{p.name}: {line.strip()}"
        for p in sorted((ROOT / ".github" / "workflows").glob("*.yml"))
        for line in p.read_text(encoding="utf-8").splitlines()
        if "pip install" in line and not line.lstrip().startswith("#")
        if "--require-hashes" not in line and "--no-deps -e ." not in line
    ]
    assert loose == []


def test_the_comments_of_the_meross_lock_say_who_installs_it():
    """#841: they said the collection never installs it, long after collect.yml did (#701)."""
    head = (ROOT / "requirements-meross.in").read_text(encoding="utf-8")
    for name in ("collect.yml", "diagnostic.yml"):
        workflow = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
        assert ("requirements-meross.txt" in workflow) == (name in head), name
