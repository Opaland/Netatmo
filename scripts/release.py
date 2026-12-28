"""What .github/workflows/release.yml publishes: the version of web/package.json, the commit that
set it, and its notes: the three points the application shows (web/src/version.ts), then the titles
of its CHANGELOG entries, the application apart from the collector, each sorted by type."""

import json
import os
import pathlib
import re
import subprocess
import sys


def version(root):
    value = json.loads((root / "web" / "package.json").read_text(encoding="utf-8"))["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", value):
        sys.exit("version de web/package.json illisible")
    return value


def commit_of(root, value):
    """The first commit whose package.json says this version: later commits are not part of it."""
    cmd = ["git", "-C", str(root), "log", "--reverse", "--format=%H", f'-S"version": "{value}"']
    found = subprocess.run([*cmd, "--", "web/package.json"], check=True, capture_output=True, text=True)
    return found.stdout.split()[0]


def points(root):
    source = (root / "web" / "src" / "version.ts").read_text(encoding="utf-8")
    block = source.split("WHATS_NEW = [", 1)[1].split("\n];", 1)[0]
    found = re.findall(r"^\s*'((?:\\.|[^'\\])*)',?$", block, re.MULTILINE)
    return [re.sub(r"\\(.)", r"\1", point) for point in found]


# The CHANGELOG headings (CONTRIBUTING.md § 3), in the order and words of the release page.
PARTS = [("Application", "Application"), ("Moteur (collecteur)", "Moteur (la collecte des données)")]
TYPES = [("Nouveautés : fonctionnalités", "Nouveautés"), ("Bugs corrigés", "Corrections")]
INNER = [("Nouveautés : enablers", "Préparation des nouveautés"), ("Enablers techniques", "Technique")]


def line(entry):
    """One entry on one line: its bold title (else its first sentence) and its tickets."""
    text = " ".join(entry[2:].split())
    bold = re.match(r"\*\*(.+?)\*\*(.*)", text)
    title, rest = bold.groups() if bold else (re.split(r"(?<=\.) ", text)[0], "")
    aside = re.match(r"[^(.:]{0,40}\(([^)]*)\)", rest)
    tickets = re.findall(r"#\d+", aside.group(1) if aside else "")
    return "- " + title.rstrip(" .") + (f" ({', '.join(tickets)})" if tickets else "")


def entries(root, value):
    """{(part, heading): [lines]} for the CHANGELOG section of this version."""
    text = (root / "CHANGELOG.md").read_text(encoding="utf-8")
    section = re.search(rf"^## v{re.escape(value)} .*?(?=^## |\Z)", text, re.MULTILINE | re.DOTALL)
    if not section:
        sys.exit("version absente du CHANGELOG")
    out = {}
    part = heading = None
    for block in re.split(r"(?m)^(?=- |#)", section.group(0)):
        if block.startswith("### "):
            part = block[4:].split("\n")[0]
        elif block.startswith("#### "):
            heading = block[5:].split("\n")[0]
        elif block.startswith("- "):
            out.setdefault((part, heading), []).append(line(block))
    return out


def notes(root, value):
    found = entries(root, value)
    out = ["## En bref", "", *(f"- {point}" for point in points(root))]
    for part, shown in PARTS:
        if not any(p == part for p, _ in found):
            continue
        out += ["", f"## {shown}"]
        for heading, label in TYPES:
            if (part, heading) in found:
                out += ["", f"### {label}", "", *found[(part, heading)]]
        for heading, label in INNER:
            if (part, heading) in found:
                lines = found[(part, heading)]
                out += ["", "<details>", f"<summary>{label} ({len(lines)})</summary>", "", *lines, "", "</details>"]
    return "\n".join(out)


if __name__ == "__main__":
    here = pathlib.Path(__file__).resolve().parents[1]
    current = version(here)
    pathlib.Path(sys.argv[1]).write_text(notes(here, current) + "\n", encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"version={current}\ncommit={commit_of(here, current)}\n")
