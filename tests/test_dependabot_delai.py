"""A version published today is not proposed today: pip and the actions wait, as npm does."""

from pathlib import Path

import pytest
import yaml

CONFIG = Path(__file__).resolve().parents[1] / ".github" / "dependabot.yml"


@pytest.mark.parametrize("ecosystem", ["pip", "npm", "github-actions"])
def test_a_new_version_waits_before_it_is_proposed(ecosystem):
    updates = yaml.safe_load(CONFIG.read_text(encoding="utf-8"))["updates"]
    found = [u for u in updates if u["package-ecosystem"] == ecosystem]
    assert found, ecosystem
    assert all(u.get("cooldown", {}).get("default-days", 0) >= 14 for u in found)
