"""#1054: the electrical panel entered in the app (⚙ Mon logement → « Tableau électrique »).

Configuration: the repository secret ELECTRIC_PANEL_JSON, sealed in the browser like the other
household settings. The collection copies it into the encrypted meta (`meta.electric_panel`) so
that every device of the household reads the same panel.

The app is the one reader of a panel (web/src/panel.ts parsePanel): here only the shape is checked,
plus the one rule the nightly alerts need, the rooms cut at the panel (the same as cutRooms there,
held by web/src/__fixtures__/panel-cut.json). Nothing of the panel is ever printed (public log).
"""

from __future__ import annotations

import json

# The largest panel the app writes (3 boards, 96 breakers, labels of 40 emojis) stays well under it
# (web/src/panel.test.ts); this only stops a secret written by hand.
MAX_BYTES = 48 * 1024
# What supplies a room of each category: its radiator circuits, or the water heater's.
SUPPLY = {"heating": "radiateur", "water_heater": "chauffe-eau"}


class PanelError(ValueError):
    """Invalid ELECTRIC_PANEL_JSON. Messages never quote the values (public log)."""


def parse_panel(raw: str) -> dict:
    """The panel as the app wrote it: {"boards": [{"name", "rows": [{"rcd", "breakers"}]}]}."""
    if len(raw.encode("utf-8")) > MAX_BYTES:
        raise PanelError(f"plus de {MAX_BYTES // 1024} ko")
    try:
        data = json.loads(raw)
    except ValueError as err:
        raise PanelError("JSON illisible") from err
    if not isinstance(data, dict) or not isinstance(data.get("boards"), list):
        raise PanelError("objet avec une liste de tableaux attendu")
    if not data["boards"]:
        raise PanelError("aucun tableau")
    return {"boards": data["boards"]}


def _items(value, key: str) -> list[dict]:
    found = value.get(key) if isinstance(value, dict) else None
    return [x for x in found if isinstance(x, dict)] if isinstance(found, list) else []


def cut_rooms(panel: dict | None, rooms: list[dict]) -> set[str]:
    """The rooms with at least one circuit supplying them, all of those noted off."""
    breakers = [c for b in _items(panel, "boards") for r in _items(b, "rows") for c in _items(r, "breakers")]
    out = set()
    for room in rooms:
        if not isinstance(room, dict) or room.get("category") not in SUPPLY:
            continue
        use = SUPPLY[room["category"]]
        mine = [c for c in breakers if c.get("room") == room.get("id") and c.get("use") == use]
        if mine and all(c.get("off") is True for c in mine):
            out.add(str(room["id"]))
    return out


def cut_stops(panel: dict | None, rooms: list[dict]) -> list[dict]:
    """The cut rooms in the form of the declared stops (devices.stopped_on): no date is entered at
    the panel, so their silence is expected on any day while they are noted off."""
    return [{"room": rid, "from": "2000-01-01"} for rid in sorted(cut_rooms(panel, rooms))]
