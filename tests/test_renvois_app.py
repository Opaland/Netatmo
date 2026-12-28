"""#871 L18: a comment of the collector that sends the reader to a function of the app names one that exists
(`web/src/incidents.ts hourAdd` outlived the function by a release)."""

import re
from pathlib import Path

ROOT = Path(__file__).parent.parent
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
