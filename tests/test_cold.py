"""S-12.5: prolonged cold alert, from the repository secret COLD_ALERT_JSON (#497)."""

import json
from datetime import date
from pathlib import Path

import pytest

from collector.cold import (
    ColdError,
    cold_alerts,
    cold_config,
    cold_status,
    cold_unreadable,
    daily_means,
    letters_moved,
    parse_cold_alert,
    write_cold_file,
)
from collector.storage import Store

STATUS = json.loads(
    (Path(__file__).resolve().parents[1] / "web/src/__fixtures__/cold-status.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", STATUS["cases"], ids=lambda c: c["name"])
def test_cold_status_is_the_app_s_rule(case):
    means = {d: float("nan") if v is None else v for d, v in case["means"].items()}
    got = cold_status(means, case["threshold"], case["days"], case["archive_last"], case.get("collected"))
    assert got == (case["status"], case["streak"])


def test_config_is_validated_without_quoting_values():
    assert parse_cold_alert('{"threshold": 14, "rooms": ["a", "b", "a"]}') == {
        "threshold": 14,
        "days": 1,
        "rooms": ["a", "b"],
    }
    assert parse_cold_alert('{"threshold": 14, "days": 2, "rooms": []}') is None  # disabled
    bad = {
        "{": "illisible",
        "[]": "objet",
        '{"threshold": 40, "rooms": ["salon-secret"]}': "seuil",
        '{"threshold": true, "rooms": ["salon-secret"]}': "seuil",
        '{"threshold": 14, "days": 0, "rooms": ["salon-secret"]}': "durée",
        '{"threshold": 14, "rooms": "salon-secret"}': "liste",
        '{"threshold": 14, "rooms": [' + ",".join(f'"r{i}"' for i in range(11)) + "]}": "plus de 10",
    }
    for raw, why in bad.items():
        with pytest.raises(ColdError, match=why) as err:
            parse_cold_alert(raw)
        assert "salon-secret" not in str(err.value)


def test_disabled_by_default_and_invalid_value_reported_not_quoted():
    warnings = []
    assert cold_config("", warnings.append) is None
    assert cold_config('{"threshold": 99, "rooms": ["chambre-de-mamie"]}', warnings.append) is None
    assert len(warnings) == 1 and "chambre-de-mamie" not in warnings[0] and "99" not in warnings[0]


def test_status_counts_consecutive_days_below_the_threshold():
    means = {"2025-01-01": 13.0, "2025-01-02": 15.0, "2025-01-03": 12.0, "2025-01-04": 11.0}
    assert cold_status(means, 14, 1, "2025-01-04") == ("cold", 2)
    assert cold_status(means, 14, 3, "2025-01-04") == ("ok", 2)
    assert cold_status(means, 10, 1, "2025-01-04") == ("ok", 0)
    assert cold_status(means, 14, 1, "2025-01-09") == ("stale", 0)
    assert cold_status({}, 14, 1, "2025-01-09") == ("stale", 0)


def test_the_day_of_the_collection_is_not_a_full_day(tmp_path):
    """#1150: the night run reads a few cold hours of the day under way."""
    store = Store(tmp_path, "pw")
    store.meta = {"home": {"timezone": "Europe/Paris"}}
    for day, mean in (("2025-01-02", 18.0), ("2025-01-03", 9.0)):
        store.merge("100", day, 1000.0)
        store.put("2025", "temps", "100", day, [mean, 19.0])
    cfg = {"threshold": 14, "days": 1, "rooms": ["100"]}
    assert cold_alerts(store, cfg, date(2025, 1, 3))[1] == {"suivies": 1, "froides": 0, "sans_mesure": 0}
    assert cold_alerts(store, cfg, date(2025, 1, 4))[1] == {"suivies": 1, "froides": 1, "sans_mesure": 0}


def test_a_mean_never_read_again_once_the_day_is_over_stays_partial(tmp_path):
    """#1157: the night of the 3rd read a few hours of the 3rd; the next one brought nothing for it."""
    store = Store(tmp_path, "pw")
    store.meta = {"home": {"timezone": "Europe/Paris"}}
    for day, mean in (("2025-01-02", 18.0), ("2025-01-03", 9.0)):
        store.merge("100", day, 1000.0)
        store.put("2025", "temps", "100", day, [mean, 19.0])
        store.note_mean("100", day, "2025-01-03")
    store.save({"id": "h", "timezone": "Europe/Paris"}, [])
    store = Store(tmp_path, "pw")
    assert store.meta["partial_means"] == {"100": ["2025-01-03"]}
    cfg = {"threshold": 14, "days": 1, "rooms": ["100"]}
    assert cold_alerts(store, cfg, date(2025, 1, 4))[1] == {"suivies": 1, "froides": 0, "sans_mesure": 0}
    store.note_mean("100", "2025-01-03", "2025-01-04")  # read again: 24 h
    assert cold_alerts(store, cfg, date(2025, 1, 4))[1] == {"suivies": 1, "froides": 1, "sans_mesure": 0}
    store.save({"id": "h", "timezone": "Europe/Paris"}, [])
    assert Store(tmp_path, "pw").meta["partial_means"] == {}


def test_a_command_that_collects_nothing_does_not_say_every_mean_is_whole(tmp_path):
    """#1157: an import run first after the update; the app still leaves the day of the collection out."""
    store = Store(tmp_path, "pw")
    store.merge("100", "2025-01-02", 1000.0)
    store.save({"id": "h"}, [])
    assert "partial_means" not in store.meta


def test_alert_file_has_pseudonyms_only(tmp_path, monkeypatch):
    store = Store(tmp_path, "pw")
    for day in ("2025-01-02", "2025-01-03"):
        store.merge("100", day, 1000.0)
        store.put("2025", "temps", "100", day, [12.4, 19.0])  # radiator probe: cold
        store.put("2025", "temps", "200", day, [19.5, 19.0])  # warm
    store.put("station", "daily", "70:ee:50:aa:bb:cc", "2025-01-03", [10.0, 12.0, 11.3, 60, 900])
    assert daily_means(store, "100") == {"2025-01-02": 12.4, "2025-01-03": 12.4}
    cfg = {"threshold": 14, "days": 2, "rooms": ["200", "100", "70:ee:50:aa:bb:cc", "300"]}
    lines, counts, silent = cold_alerts(store, cfg)
    assert lines == ["Pièce B : sous le seuil choisi tous les jours relevés depuis le 2025-01-02 (moyenne journalière)"]
    assert counts == {"suivies": 4, "froides": 1, "sans_mesure": 1}  # module: 1 day only (ok); 300: no reading
    path = tmp_path / "cold.txt"
    monkeypatch.setenv("COLD_FILE", str(path))
    write_cold_file(lines, counts, silent)
    text = path.read_text()
    assert (
        text == "- Pièce B : sous le seuil choisi tous les jours relevés depuis le 2025-01-02 (moyenne journalière)\n"
        "~ Pièce D\n"
    )
    for secret in ("100", "12,4", "12.4", "14", "70:ee"):
        assert secret not in text
    write_cold_file([], {"suivies": 0, "sans_mesure": 0}, [], unreadable=cold_unreadable("{oops"))
    assert path.read_text() == ""  # the rooms to follow are unknown: an open alert is not closed
    write_cold_file(
        [], {"suivies": 0, "sans_mesure": 0}, [], unreadable=cold_unreadable('{"threshold": 14, "rooms": []}')
    )
    assert path.read_text() == "normale\n"
    assert cold_alerts(store, None) == ([], {"suivies": 0, "froides": 0, "sans_mesure": 0}, [])


def test_the_same_cold_spell_is_told_once(tmp_path):
    """collect.yml comments the open issue, and notifies, when the text changes: a day count changed it every
    night of the spell. A silent day does not move its start (#1190); a new spell has its own."""
    store = Store(tmp_path, "pw")
    cfg = {"threshold": 14, "days": 2, "rooms": ["100"]}

    def night(n: int, mean: float | None) -> list[str]:
        store.merge("200", f"2025-01-{n:02d}", 1000.0)
        if mean is not None:
            store.put("2025", "temps", "100", f"2025-01-{n:02d}", [mean, 19.0])
        return cold_alerts(store, cfg, date(2025, 1, n + 1))[0]

    assert night(1, 18.0) == night(2, 12.0) == []
    spell = night(3, 12.0)
    assert spell and "2025-01-02" in spell[0]
    assert all(night(n, None if n == 5 else 12.0) == spell for n in range(4, 9))
    assert night(9, 18.0) == night(10, 12.0) == []
    assert night(11, 12.0) != spell


def test_a_followed_room_without_recent_reading_is_not_judged(tmp_path, monkeypatch):
    """#1174: the probe went silent after three cold days: neither cold nor back above the threshold."""
    path = tmp_path / "cold.txt"
    monkeypatch.setenv("COLD_FILE", str(path))
    store = Store(tmp_path / "d", "pw")
    for n in range(1, 9):
        store.merge("200", f"2025-01-{n:02d}", 1000.0)
        store.put("2025", "temps", "200", f"2025-01-{n:02d}", [19.0, 19.0])
        if n <= 3:
            store.put("2025", "temps", "100", f"2025-01-{n:02d}", [9.0, 19.0])

    def night(rooms, stopped=None):
        cfg = {"threshold": 14, "days": 1, "rooms": rooms}
        write_cold_file(*cold_alerts(store, cfg, date(2025, 1, 9), stopped))
        return path.read_text()

    assert night(["100"]) == "" and night(["100", "200"]) == "attente\n~ Pièce A\n"
    assert night(["200"]) == "normale\n"  # the silent room taken out of the list
    # another room is cold: it is told, the silent one is only named as not judged
    store.put("2025", "temps", "300", "2025-01-08", [9.0, 19.0])
    said = "- Pièce B : sous le seuil choisi tous les jours relevés depuis le 2025-01-08 (moyenne journalière)\n"
    assert night(["100", "300"]) == said + "~ Pièce A\n"
    # a radiator removed for good, declared stopped: it holds the alert no more
    stop = {"room": "100", "from": "2025-01-04", "reason": "retires", "label": ""}
    assert night(["100", "200"], [stop]) == "normale\n"
    assert night(["100", "200"], [{**stop, "from": "2025-02-01"}]) == "attente\n~ Pièce A\n"


def test_a_letter_given_to_another_cold_room_is_told(tmp_path, monkeypatch):
    """« Pièce A » since the same day: the text did not change, and the room now followed was never told."""
    path = tmp_path / "cold.txt"
    monkeypatch.setenv("COLD_FILE", str(path))
    before = {"rooms": ["100", "200"]}
    lines = ["Pièce A : sous le seuil"]
    assert letters_moved(before, {"rooms": ["300", "200"]}) == letters_moved(before, {"rooms": ["200"]}) == ["Pièce A"]
    assert letters_moved(before, {"rooms": ["100", "300"]}) == ["Pièce B"]
    for same in ({"rooms": ["100", "200", "300"]}, before, None):
        assert not letters_moved(before, same)
    assert not letters_moved(None, before)
    write_cold_file(lines, {"suivies": 2, "sans_mesure": 0}, [], moved=["Pièce A"])
    assert path.read_text() == "remplacee\n- Pièce A : sous le seuil\n"
    write_cold_file(lines, {"suivies": 2, "sans_mesure": 1}, ["Pièce B"], moved=["Pièce B"])
    assert path.read_text() == "- Pièce A : sous le seuil\n! Pièce B\n"


class _Issue:
    """The alert issue through the nights: the collector's file, then the real step of collect.yml."""

    def __init__(self, tmp_path, monkeypatch):
        self.dir, self.store, self.said, self.before = tmp_path, Store(tmp_path / "d", "pw"), "", None
        monkeypatch.setenv("COLD_FILE", str(tmp_path / "night.txt"))

    def night(self, n: int, means: dict[str, float], rooms: list[str]) -> tuple[list[str], str]:
        """(what the step did, what the phone is told) the night after the day `n`, with that day's `means`."""
        from test_push import run_step

        day = f"2025-01-{n:02d}"
        self.store.merge("autre", day, 1000.0)
        for room, mean in means.items():
            self.store.put("2025", "temps", room, day, [mean, 19.0])
        cfg = {"threshold": 14, "days": 1, "rooms": rooms}
        write_cold_file(*cold_alerts(self.store, cfg, date(2025, 1, n + 1)), moved=letters_moved(self.before, cfg))
        self.before = cfg
        files = {"COLD_FILE": (self.dir / "night.txt").read_text(encoding="utf-8")}
        work = self.dir / f"n{n}"
        work.mkdir()
        did, told, said = run_step(work, "Alerte froid prolongé", files, "3" if self.said else "", self.said)
        self.said = said or self.said
        assert not any(room in self.said for room in rooms)  # letters only
        return did, told


def test_a_cold_room_silent_then_back_is_told_once(tmp_path, monkeypatch):
    """#1190: the two days without a reading are within what a cold spell tolerates (D200): same spell, same
    first day, and yet the phone was told again, the comment written meanwhile having dropped the room."""
    issue, rooms = _Issue(tmp_path, monkeypatch), ["r100", "r200"]
    assert issue.night(1, {"r100": 9.0, "r200": 19.0}, rooms) == (["create"], "froid\n")
    assert issue.night(2, {"r200": 19.0}, rooms) == ([], "")
    assert issue.night(3, {"r200": 19.0}, rooms) == ([], "")
    assert issue.night(4, {"r200": 19.0}, rooms) == (["comment"], "")  # not judged any more: waiting
    assert "Plus aucune pièce relevée" in issue.said and "- Pièce A :" in issue.said
    issue.store.put("2025", "temps", "r100", "2025-01-03", [9.0, 19.0])  # its readings arrive late
    assert issue.night(5, {"r100": 9.0, "r200": 19.0}, rooms) == (["comment"], "")  # cold again, not a new spell
    assert "Plus aucune" not in issue.said
    assert issue.night(6, {"r100": 9.0, "r200": 19.0}, rooms) == ([], "")
    assert issue.night(7, {"r100": 18.0, "r200": 19.0}, rooms) == (["close"], "")


def test_another_room_told_meanwhile_does_not_make_the_silent_one_new(tmp_path, monkeypatch):
    issue, rooms = _Issue(tmp_path, monkeypatch), ["r100", "r200"]
    assert issue.night(1, {"r100": 9.0, "r200": 19.0}, rooms)[1] == "froid\n"
    for n in (2, 3):
        assert issue.night(n, {"r200": 19.0}, rooms) == ([], "")
    assert issue.night(4, {"r200": 9.0}, rooms) == (["comment"], "froid\n")
    assert "- Pièce A :" in issue.said and "- Pièce B :" in issue.said
    issue.store.put("2025", "temps", "r100", "2025-01-03", [9.0, 19.0])
    assert issue.night(5, {"r100": 9.0, "r200": 9.0}, rooms) == ([], "")
    assert issue.night(6, {"r100": 18.0, "r200": 9.0}, rooms) == (["comment"], "")
    assert "- Pièce A :" not in issue.said


@pytest.mark.parametrize("other", [9.0, 19.0, None])
def test_a_letter_given_to_a_room_without_reading_is_told(tmp_path, monkeypatch, other):
    """#1190: « Pièce A » was cold, then names a room never measured: the issue still said it was cold."""
    issue = _Issue(tmp_path, monkeypatch)
    second = {} if other is None else {"r200": other}
    issue.night(1, {"r100": 9.0, **second}, ["r100", "r200"])
    assert "- Pièce A :" in issue.said
    assert issue.night(2, {"r100": 9.0, **second}, ["r300", "r200"]) == (["comment"], "")  # nothing new for the phone
    assert "les pièces suivies ont changé" in issue.said and "- Pièce A :" not in issue.said
    assert ("- Pièce B :" in issue.said) == (other == 9.0)
    assert issue.night(3, {"r100": 9.0, **second}, ["r300", "r200"]) == ([], "")
    assert issue.night(4, {"r300": 9.0, **second}, ["r300", "r200"])[1] == "froid\n"


def test_an_empty_archive_is_not_judged(tmp_path):
    cfg = {"threshold": 14, "days": 1, "rooms": ["100"]}
    assert cold_alerts(Store(tmp_path, "pw"), cfg) == ([], {"suivies": 1, "froides": 0, "sans_mesure": 1}, ["Pièce A"])


def test_log_line_gives_counts_only():
    from collector.__main__ import _cold_label

    assert _cold_label(None, {}) == "Alerte froid : désactivée"
    line = _cold_label({"threshold": 14, "days": 1, "rooms": ["100"]}, {"suivies": 1, "froides": 1, "sans_mesure": 0})
    assert line == "Alerte froid : 1 pièce suivie, 1 sous le seuil, 0 sans mesure récente"


def test_nombre_agrees_the_noun():
    """#406: a count agreed with its noun, the French way (plural from 2), never « (s) »."""
    from collector.texte import nombre

    assert nombre(0, "module") == "0 module"
    assert nombre(1, "module") == "1 module"
    assert nombre(2, "module") == "2 modules"
    assert nombre(3, "mise à jour détectée", "mises à jour détectées") == "3 mises à jour détectées"


def test_the_texts_say_what_the_public_issue_holds():
    """The line carries the date of the first cold day: every text saying what is public says so."""
    root = Path(__file__).resolve().parents[1]
    for path in ("README.md", "web/src/views/coldalert.ts", "web/src/views/settings.ts"):
        assert "la date du premier jour froid" in (root / path).read_text(encoding="utf-8"), path
