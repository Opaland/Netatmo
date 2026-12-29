"""#871 L18: a comment of the collector that sends the reader to a function of the app names one that exists
(`web/src/incidents.ts hourAdd` outlived the function by a release)."""

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
WAITING = re.compile(r"\bD(\d+), (?:in place and to be confirmed|proposée)")
# A name with a capital or an underscore: « web/src/crypto.ts says » is prose, not a reference.
REF = re.compile(r"(web/src/[\w./-]+\.ts)\s+([A-Za-z]*(?:[a-z][A-Z]|_)\w*)")


def test_the_functions_of_the_app_named_by_the_collector_exist():
    seen, missing = 0, []
    for source in sorted((ROOT / "collector").glob("*.py")):
        for path, name in REF.findall(source.read_text(encoding="utf-8")):
            seen += 1
            target = ROOT / path
            if not target.is_file() or not re.search(rf"\b{name}\b", target.read_text(encoding="utf-8")):
                missing.append(f"{source.name}: {path} {name}")
    assert seen > 20  # the pattern still reads the references
    assert missing == []


def test_a_decision_the_owner_made_is_not_said_to_be_waiting():
    """« Cette semaine » and the unusual days: their comments follow the state in docs/bmad/decisions.md."""
    rows = (ROOT / "docs/bmad/decisions.md").read_text(encoding="utf-8").splitlines()
    decided = {r.split(" | ")[0].strip("| ") for r in rows if r.startswith("| D") and "| tranchée le " in r}
    assert {"D119", "D126", "D128"} <= decided
    stale = []
    for name in ("collector/unusual.py", "web/src/checks.ts", "web/src/week.ts", "web/src/views/home.ts"):
        for n in WAITING.findall((ROOT / name).read_text(encoding="utf-8")):
            if f"D{n}" in decided:
                stale.append(f"{name}: D{n}")
    assert stale == []
