"""#837 (revue de code complète du 12/12): no workflow step installs dependencies with a token that can push.

The checkouts keep no credential (`persist-credentials: false`); the steps that push get the token in their
own environment (GIT_PUSH_TOKEN) and give it to the one git command through `avec_jeton`
(scripts/git-jeton.sh). An action that receives a secret is pinned by a full SHA, not a moving tag.

Read as text, without PyYAML (absent from the CI's lock, #759), so that these tests always run.
"""

from __future__ import annotations

import base64
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = sorted((ROOT / ".github/workflows").glob("*.yml"))
SCRIPTS = sorted((ROOT / "scripts").glob("*.sh"))


def steps(path: Path) -> list[str]:
    """Each step of a workflow, as the text of its block (from its `- ` line to the next one at the same indent)."""
    lines = path.read_text(encoding="utf-8").splitlines()
    out: list[str] = []
    start = indent = None
    for i, line in enumerate(lines):
        m = re.match(r"^(\s*)- (uses|name|run|id|if|with|env):", line)
        if m and (indent is None or len(m.group(1)) <= indent):
            if start is not None:
                out.append("\n".join(lines[start:i]))
            start, indent = i, len(m.group(1))
        elif (
            start is not None
            and line.strip()
            and not line.startswith(" " * (indent + 1))
            and not line.startswith(" " * indent + "-")
        ):
            out.append("\n".join(lines[start:i]))
            start = indent = None
    if start is not None:
        out.append("\n".join(lines[start:]))
    return out


def test_every_checkout_keeps_no_credential():
    missing = [
        f"{p.name}: {s.splitlines()[0].strip()}"
        for p in WORKFLOWS
        for s in steps(p)
        if "actions/checkout@" in s.splitlines()[0] and not re.search(r"^\s*persist-credentials:\s*false\s*$", s, re.M)
    ]
    assert not missing, f"checkout sans persist-credentials: false : {missing}"


def test_every_push_goes_through_the_token_of_its_own_step():
    """A git push (or a fetch that may need it) without `avec_jeton` would have no credential now; a step that
    pushes without GIT_PUSH_TOKEN would push nothing; and no other step receives the token."""
    for path in [*WORKFLOWS, *SCRIPTS]:
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if re.search(r"\bgit push\b", line) and not line.lstrip().startswith("#"):
                assert "avec_jeton git push" in line, f"{path.name}:{n} pousse sans avec_jeton"
    pushers = ("commit-data.sh", "donnees.sh pousser", "avec_jeton")
    for path in WORKFLOWS:
        for s in steps(path):
            pushes = any(p in s for p in pushers)
            has_token = "GIT_PUSH_TOKEN: ${{ github.token }}" in s
            assert pushes == has_token, (
                f"{path.name}: « {s.splitlines()[0].strip()} » "
                f"{'pousse sans' if pushes else 'reçoit sans pousser'} GIT_PUSH_TOKEN"
            )


def _stale_writers(name: str, text: str) -> list[str]:
    """The checkouts, without the up-to-date branch, of a workflow that pushes data/."""
    if "GIT_PUSH_TOKEN" not in text:
        return []
    checkouts = re.findall(r"^( *)- uses: actions/checkout@.*\n((?:\1 .*\n)*)", text, re.M)
    assert checkouts, f"{name} : aucun checkout lu"
    up_to_date = r"^\s*ref: \$\{\{ github\.ref \}\}(\s+#.*)?$"
    return [name for _, block in checkouts if not re.search(up_to_date, block, re.M)]


def test_a_workflow_that_writes_the_data_starts_from_the_branch_as_it_is_now():
    """#1177: the default checkout is the commit of the trigger. A run that waited for its turn (concurrency)
    then rewrote older encrypted files and ended in a conflict. `github.ref` is the full name of the branch the
    run was started on (schedule: the default one), where commit-data.sh pushes too (GITHUB_REF_NAME)."""
    texts = {p.name: p.read_text(encoding="utf-8") for p in WORKFLOWS}
    writers = {name for name, text in texts.items() if "GIT_PUSH_TOKEN" in text}
    assert writers == {"collect.yml", "volets.yml", "rekey.yml", "branche-donnees.yml"}
    for name, text in texts.items():
        assert _stale_writers(name, text) == [], f"{name} part du commit du déclenchement"
    for name in writers:  # seen red: without its line, each of them is named
        assert _stale_writers(name, re.sub(r"\n +ref: .*", "", texts[name])) == [name]


def test_an_action_given_a_secret_is_pinned_by_sha():
    for path in WORKFLOWS:
        for s in steps(path):
            m = re.search(r"uses:\s*([\w.-]+/[\w./-]+)@(\S+)", s)
            if m and "secrets." in s and not m.group(1).startswith("actions/"):
                assert re.fullmatch(r"[0-9a-f]{40}", m.group(2)), (
                    f"{path.name}: {m.group(1)}@{m.group(2)} reçoit un secret"
                )


def _env_of(command: str, token: str | None) -> str:
    env = {"PATH": "/usr/bin:/bin"} | ({"GIT_PUSH_TOKEN": token} if token is not None else {})
    script = f'. "{ROOT}/scripts/git-jeton.sh"; avec_jeton {command}'
    return subprocess.run(["bash", "-c", script], env=env, capture_output=True, text=True, check=True).stdout


def test_avec_jeton_hands_the_token_to_one_command_only():
    out = _env_of("env", "jeton-fictif")
    auth = base64.b64encode(b"x-access-token:jeton-fictif").decode()
    assert "GIT_CONFIG_KEY_0=http.https://github.com/.extraheader" in out
    assert f"GIT_CONFIG_VALUE_0=AUTHORIZATION: basic {auth}" in out
    after = subprocess.run(
        ["bash", "-c", f'. "{ROOT}/scripts/git-jeton.sh"; avec_jeton true; env'],
        env={"PATH": "/usr/bin:/bin", "GIT_PUSH_TOKEN": "jeton-fictif"},
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    assert "GIT_CONFIG_VALUE_0" not in after  # the shell itself keeps nothing
    # and git itself reads it, as it reads the header actions/checkout would have stored
    header = _env_of("git config --get http.https://github.com/.extraheader", "jeton-fictif").strip()
    assert header == f"AUTHORIZATION: basic {auth}"


def test_avec_jeton_without_a_token_runs_the_command_as_is():
    assert "GIT_CONFIG" not in _env_of("env", None)


SOURCED = re.compile(r'^\s*\.\s+"\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)/([\w.-]+)"', re.M)


def _sourced(script: str) -> set[str]:
    """The scripts a script of scripts/ loads next to itself (`. "$(dirname …)/x.sh"`), transitively."""
    seen: set[str] = set()
    todo = [script]
    while todo:
        path = ROOT / todo.pop()
        if not path.is_file():
            continue
        for name in SOURCED.findall(path.read_text(encoding="utf-8")):
            dep = f"{Path(script).parent.as_posix()}/{name}"
            if dep not in seen:
                seen.add(dep)
                todo.append(dep)
    return seen


def _covered(path: str, listed: set[str]) -> bool:
    """A path a sparse checkout brings: listed itself, or under a listed folder."""
    return any(path == x or path.startswith(x.rstrip("/") + "/") for x in listed)


def test_a_sparse_checkout_holds_the_scripts_its_scripts_load():
    """13–14/12: the hourly reading checked out scripts/donnees.sh alone; since #842 it loads
    scripts/git-jeton.sh, absent there, and the step stopped at « No such file or directory »."""
    missing = []
    for p in WORKFLOWS:
        for s in steps(p):
            m = re.search(r"^(\s*)sparse-checkout:\s*\|\s*\n((?:\1\s+\S.*\n?)+)", s, re.M)
            if not m:
                continue
            listed = {line.strip() for line in m.group(2).splitlines() if line.strip()}
            for f in sorted(listed):
                if f.endswith(".sh"):
                    missing += [f"{p.name}: {f} charge {d}" for d in sorted(_sourced(f)) if not _covered(d, listed)]
    assert not missing, f"checkout partiel incomplet : {missing}"


def test_the_sourced_scripts_are_found():
    """The pattern above reads the way the scripts load their neighbours (otherwise the test checks nothing)."""
    assert "scripts/git-jeton.sh" in _sourced("scripts/donnees.sh")
    assert "scripts/git-jeton.sh" in _sourced("scripts/commit-data.sh")
