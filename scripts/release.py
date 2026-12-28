"""What .github/workflows/release.yml publishes: the version of web/package.json, the commit that
set it, and the three points the application shows (web/src/version.ts)."""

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


def notes(root):
    source = (root / "web" / "src" / "version.ts").read_text(encoding="utf-8")
    block = source.split("WHATS_NEW = [", 1)[1].split("\n];", 1)[0]
    points = re.findall(r"^\s*'((?:\\.|[^'\\])*)',?$", block, re.MULTILINE)
    return "\n".join("- " + re.sub(r"\\(.)", r"\1", point) for point in points)


if __name__ == "__main__":
    here = pathlib.Path(__file__).resolve().parents[1]
    current = version(here)
    pathlib.Path(sys.argv[1]).write_text(notes(here) + "\n", encoding="utf-8")
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
        out.write(f"version={current}\ncommit={commit_of(here, current)}\n")
