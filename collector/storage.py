"""Encrypted JSON documents committed to the repository.

data/
  keyinfo.json            public: salt + key derivation (PBKDF2 iterations, or Argon2id since #139; no secret)
  meta.enc.json           home, rooms (with category), coverage, available extras, last update
  insights.enc.json       the analysis of the month written by Claude (collector/insights.py)
  daynotes.enc.json       #720: {"entries": {"YYYY-MM-DD": {markdown, facts, pseudonyms, model, verified,
                           usage, generated}}}, an unusual day explained by Claude (collector/daynote.py)
  electromenager.enc.json #721: {period, markdown, facts, pseudonyms, model, verified, usage, generated}, the
                           appliances of the month commented by Claude (collector/appliances.py)
  bilan.enc.json          #722: {"entries": {"saison-YYYY-YYYY" | "annee-YYYY": {period, markdown, facts,
                           pseudonyms, model, verified, usage, generated}}}, the review of a heating
                           season or of a year written by Claude (collector/review.py)
  questions-ia.enc.json   #727: {period, answers: [{id, question, markdown}], facts, pseudonyms, model,
                           verified, usage, generated}, the answers of the month to fixed questions written
                           by Claude (collector/questions.py)
  reglages-ia.enc.json    #792: {period, month, proposals: [{room, name, moment, when, from_c, to_c, kwh, eur?,
                           markdown}], facts, pseudonyms, model, verified, usage, generated}, at most three
                           changes of the schedule chosen by Claude (collector/programmation.py)
  semaine.enc.json        #793: {period, from, to, markdown, facts, tool_results (#1123), pseudonyms,
                           model, verified, usage, generated}, the three lines of the week written by an
                           agent (collector/weekly.py)
  tarif.enc.json          #794: {period, day, subject, markdown, facts, pseudonyms, model, verified,
                           usage, generated}, what the last change of tariff changes for this home, written by
                           Claude (collector/tariff.py)
  2024.enc.json ...       {"daily":   {room: {"YYYY-MM-DD": Wh}},
                           "tariffs": {room: {"YYYY-MM-DD": [Wh $0, Wh $1, Wh $2]}},
                           "temps":   {room: {"YYYY-MM-DD": [measured °C, setpoint °C]}},
                           "estimated": {room: {"YYYY-MM-DD": 1}}  (day spread from a monthly total),
                           "coverage": {room: {"YYYY-MM": [real, estimated, missing]}}  (days)}
  2024.hourly.enc.json    {"hourly":  {room: {"YYYY-MM-DDTHH": Wh}}}   (loaded on demand by the app)
  weather.enc.json        {"source": "...", "outdoor": {"YYYY-MM-DD": [min, max, mean]},
                           "indoor": {"YYYY-MM-DD": mean},
                           "outdoor_filled": ["YYYY-MM-DD"] (days of `outdoor` the station's module
                           did not send, taken from Open-Meteo: weather.py),
                           "forecast": {"YYYY-MM-DD": [min, max, mean]} (#799: the seven days after
                           the collection, replaced each night, never a measure),
                           "forecast_made": "YYYY-MM-DD"}
  linky.enc.json          {"daily": {"YYYY-MM-DD": Wh}, "pmax": {"YYYY-MM-DD": kVA},
                           "pmax_at": {"YYYY-MM-DD": "HH:MM"}, "index": {series: {"YYYY-MM-DD": Wh}},
                           "index_year_asked": true (12 months asked once more, #1190: enedis.py),
                           "curve_scan": "YYYY-MM-DD" (last day asked for the load curve),
                           "curve_pending": [["YYYY-MM-DD", "YYYY-MM-DD", refusals]] (ranges of it
                           Enedis refused, end excluded, asked again: enedis.py),
                           "unit": "Wh" | "kWh", "pmax_unit": "VA" | "kVA" (unit of the RAW API
                           values, decided once and kept: enedis.py; daily and pmax are stored
                           converted, in Wh and kVA, whatever these say: #567)}
  2025.linky30.enc.json   {"curve":   {"YYYY-MM-DDTHH:MM": Wh}}  Linky load curve, local start of
                           each half hour (optional, loaded on demand); "read": {"YYYY-MM-DD": 2}
                           (#582) the days whose half hours were all read by the 2026 reading
  station.enc.json        Netatmo weather station: modules, daily [min, max, mean, hum, co2],
                          small daily aggregates "nightly" / "hours" and "module_keys" (salted
                          hash of each module id → stable key "m0"…; see docs/api-notes.md)
  2025.room30.enc.json    {"rooms": {room: {"YYYY-MM-DD": [hp, hc, °C, setpoint °C]}}} per-room half hours
                          of the local day, compacted (collector/room30.py; loaded on demand)
  room30.enc.json         progress of the 30-min history: {"newest": day, "progress": {room: {...}}}
  2025.station_h.enc.json {"hourly": {"m0": {"YYYY-MM-DDTHH": [°C, %, ppm]}}} (loaded on demand)
  netatmo-token.enc.json  rotating refresh token of the Netatmo weather station (optional)
  shelly.enc.json         Shelly plugs: daily Wh per plug from cumulative counters (collector/shelly.py)
  meross.enc.json         #701: Meross plugs, the finished days of the cloud's daily history, never
                          rewritten once kept (collector/meross.py)
  ha.enc.json             Home Assistant daily aggregates per sensor, imported by hand (homeassistant.py)
  volets.enc.json         #200: Wiser shutters read by the owner's NAS, one record per day and shutter
                          (closing / opening times, mean position, position at 22 h): collector/volets.py
  devices.enc.json        v1.5: health of the devices (modules answering, firmware changes, gateway
                          restarts and Wi-Fi, Tempo colour of the gateway): collector/devices.py
  roomstate.enc.json      E13: daily counts of the hourly room states (window open, boost, heating,
                          load shedding, setpoint modes): collector/roomstate.py
  solar.enc.json          #204, #356: the home's location and its PVGIS production profile, never in
                          meta: collector/solar.py

Every document above is in the backup downloaded from the app but netatmo-token (#840:
web/src/backup.ts backupNames, held in step with this list by web/src/backup-names.test.ts).

#988: one file per month for the four fine documents (hourly, room30, linky30, station_h), whose yearly
files were rewritten whole every night. "2026.hourly" stays the document every caller reads and writes
(`doc`, `put`, `replace`): it is read as the yearly file with the files of its months over it (the month
wins at each dated key). It is written month by month:

  2026-12.hourly.enc.json  the dated entries of December 2026 of 2026.hourly, in the shape of the yearly
                           file; written only when they differ from the yearly file, and not again while
                           they do not change
  2026-12.room30.enc.json     the same for 2026.room30
  2026-12.linky30.enc.json    the same for 2026.linky30
  2026-12.station_h.enc.json  the same for 2026.station_h

The yearly files written before stay as they are. One is written again only for what a month cannot say:
a key removed from it (`delete_room`), or a value under no date of its year. meta: "month_files"
{kind: ["YYYY-MM"]}, and "month_only_years" {kind: [year]} for the years without a yearly file (the app
never asks for a file that is not there: offline, such a request fails). Both absent without a monthly
file. The app applies the same rule (web/src/month-files.ts), held by the vector
web/src/__fixtures__/month-files.json. `Store(monthly=False)` writes the yearly files as before (the
demo, which is committed, and the test fixtures made from it).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
from collections.abc import Callable
from copy import deepcopy
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from .crypto import Kdf, NonFiniteError, decrypt_json, encrypt_json, keyinfo_doc, parse_keyinfo
from .reglages import _warn

Daily = dict[str, dict[str, float]]  # room_id -> day -> Wh


# #988 (D170), second step: the real data is written compressed too. The app that reads it is online since
# 27/12/2026 11:15 UTC; one kept open from before says « mettez l'application à jour ». An unchanged file is
# not rewritten: it follows at its next change. False goes back the same way (both versions are read).
COMPRESS = True
# The keys of the meta that `Store.save` computes (see `meta_extras`).
COMPUTED_META = frozenset(
    [
        "home",
        "rooms",
        "years",
        "hourly_years",
        "linky_curve_years",
        "station_hourly_years",
        "room30_years",
        "month_files",
        "month_only_years",
        "partial_means",
        "first_day",
        "last_day",
        "updated",
    ]
)

# #988: the documents written month by month (see the module docstring).
MONTHLY_KINDS = ("hourly", "room30", "linky30", "station_h")
_KINDS = "|".join(MONTHLY_KINDS)
_YEAR_NAME = re.compile(rf"^(\d{{4}})\.({_KINDS})$")
MONTH_NAME = re.compile(rf"^(\d{{4}})-(0[1-9]|1[0-2])\.({_KINDS})$")
_DATED = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])-\d{2}")


class Store:
    def __init__(self, data_dir: Path, passphrase: str, compress: bool = COMPRESS, monthly: bool = True) -> None:
        self.compress = compress
        self.monthly = monthly  # #988: False only for the demo and the fixtures
        self.dir = data_dir
        self.passphrase = passphrase
        self.dir.mkdir(parents=True, exist_ok=True)
        self.salt, self.kdf = self._keyinfo()
        self.meta: dict = self._read("meta") or {}
        self._docs: dict[str, dict] = {}
        self._dirty: set[str] = set()
        # #1157: {room or station module: [days whose stored daily mean was read before the day was over]}
        self.partial_means: dict[str, list[str]] = {
            k: list(v) for k, v in (self.meta.get("partial_means") or {}).items()
        }
        # An archive no collection has noted yet does not claim « none »: the app goes by `updated` (cold.ts).
        self._means_noted = "partial_means" in self.meta
        self.refused: list[str] = []  # #855: documents set aside by the last save

    # ----------------------------------------------------------- files
    def _keyinfo(self) -> tuple[bytes, Kdf]:
        path = self.dir / "keyinfo.json"
        if path.exists():
            return parse_keyinfo(json.loads(path.read_text()))
        # A new folder keeps PBKDF2 (#139): Argon2id only comes through `rekey`, a gesture of the owner.
        salt, kdf = os.urandom(16), Kdf.pbkdf2()
        path.write_text(json.dumps(keyinfo_doc(salt, kdf)) + "\n")
        return salt, kdf

    def _path(self, name: str) -> Path:
        return self.dir / f"{name}.enc.json"

    def _file(self, name: str) -> dict | None:
        """The content of one file, by its name."""
        path = self._path(name)
        if not path.exists():
            return None
        return decrypt_json(json.loads(path.read_text()), self.passphrase)  # type: ignore[return-value]

    def _names(self) -> list[str]:
        return [p.name.removesuffix(".enc.json") for p in self.dir.glob("*.enc.json")]

    def _month_parts(self, name: str) -> dict[str, dict]:
        """#988: {"YYYY-MM": content} of the monthly files of a yearly fine document."""
        m = _YEAR_NAME.match(name)
        if not m:
            return {}
        year, kind = m.groups()
        months = sorted(n[:7] for n in self._names() if (x := MONTH_NAME.match(n)) and x.group(1, 3) == (year, kind))
        return {month: self._file(f"{month}.{kind}") or {} for month in months}

    def _read(self, name: str) -> dict | None:
        """One document as its callers see it: its file, and over it those of its months (#988)."""
        doc = self._file(name)
        for part in self._month_parts(name).values():
            doc = part if doc is None else merge_over(doc, part)
        return doc

    def _write(self, name: str, obj: dict) -> list[str]:
        """Write what changed (encryption is randomised, so compare plaintext); the files written or
        removed. A document that cannot be encrypted whole writes none of its files."""
        m = _YEAR_NAME.match(name) if self.monthly else None
        if not m:
            return self._commit({} if self._read(name) == obj else {name: obj})
        year, kind = m.groups()
        annual, parts = self._file(name), self._month_parts(name)
        whole = annual
        for part in parts.values():  # on copies: merge_over writes into its first argument
            whole = deepcopy(part) if whole is None else merge_over(whole, deepcopy(part))
        if whole == obj:
            return []
        annual = self._file(name)  # read again: `whole` was built in it
        files: dict[str, dict | None] = {}
        # The yearly file is written only for what a month cannot say: a key gone, an undated value.
        kept = _prune(annual or {}, obj, year)
        rest = split_months(obj, year)[0]
        yearly = merge_over(kept, rest) if rest else kept
        if yearly != (annual or {}):
            files[name] = yearly
        months = split_months(obj, year)[1]
        frozen = split_months(files.get(name, annual or {}), year)[1]
        for month in sorted(set(months) | set(parts) | set(frozen)):
            want = months.get(month, {})
            if month in parts:
                if parts[month] != want:
                    files[f"{month}.{kind}"] = want or None  # emptied (delete_room): the file goes
            elif want != frozen.get(month, {}):
                files[f"{month}.{kind}"] = want
        return self._commit(files)

    def _commit(self, files: dict[str, dict | None]) -> list[str]:
        """Encrypt everything first, then write: a refused value leaves every file as it was."""
        sealed = {
            name: None
            if obj is None
            else json.dumps(encrypt_json(_sorted(obj), self.passphrase, self.salt, self.kdf, self.compress)) + "\n"
            for name, obj in files.items()
        }
        for name, text in sealed.items():
            if text is None:
                self._path(name).unlink()
            else:
                self._path(name).write_text(text)
        return [f"{name}.enc.json" for name in sealed]

    # ----------------------------------------------------------- generic documents
    def doc(self, name: str) -> dict:
        if name not in self._docs:
            self._docs[name] = self._read(name) or {}
        return self._docs[name]

    def put(self, name: str, section: str, key: str, sub: str | None, value: Any) -> None:
        """doc[section][key][sub] = value (or doc[section][key] = value when sub is None)."""
        target = self.doc(name).setdefault(section, {})
        if sub is not None:
            target = target.setdefault(key, {})
            key = sub
        if target.get(key) != value:
            target[key] = value
            self._dirty.add(name)

    def set_top(self, name: str, key: str, value: Any) -> None:
        doc = self.doc(name)
        if doc.get(key) != value:
            doc[key] = value
            self._dirty.add(name)

    def drop_top(self, name: str, key: str) -> None:
        doc = self.doc(name)
        if key in doc:
            del doc[key]
            self._dirty.add(name)

    def replace(self, name: str, obj: dict) -> None:
        if self.doc(name) != obj:
            self._docs[name] = obj
            self._dirty.add(name)

    def flush(self, name: str) -> bool:
        """Write one document now (encrypted) instead of waiting for `save`. Used for state that
        must survive a failure later in the run, such as a rotated refresh token (#262)."""
        if name not in self._docs:
            return False
        self._dirty.discard(name)
        return bool(self._write(name, _sorted(self._docs[name])))

    def unflag(self, name: str, section: str, key: str, sub: str) -> None:
        """Remove doc[section][key][sub] if present (and the emptied doc[section][key])."""
        target = self.doc(name).get(section, {})
        inner = target.get(key)
        if isinstance(inner, dict) and sub in inner:
            del inner[sub]
            if not inner:
                del target[key]
            self._dirty.add(name)

    # ----------------------------------------------------------- energy
    def year(self, year: int) -> Daily:
        return self.doc(str(year)).setdefault("daily", {})

    def years(self) -> list[int]:
        return self._years_of("")

    def hourly_years(self) -> list[int]:
        return self._years_of(".hourly")

    def linky_curve_years(self) -> list[int]:
        return self._years_of(".linky30")

    def _years_of(self, suffix: str) -> list[int]:
        """Years with a document named YYYY<suffix>: on disk, its months included (#988), or waiting for
        `save`. A document only read never counts: the app would stop on a file that is not there."""
        names = {MONTH_NAME.sub(r"\1.\3", n) for n in self._names()}
        names |= {n for n in self._dirty if self._docs.get(n)}
        return sorted(int(n[:4]) for n in names if n[:4].isdigit() and n[4:] == suffix)

    def room30_years(self) -> list[int]:
        """Years with per-room 30-min documents "YYYY.room30.enc.json" (S-1.26)."""
        return self._years_of(".room30")

    def station_hourly_years(self) -> list[int]:
        """Years with hourly weather-station readings "YYYY.station_h.enc.json"."""
        return self._years_of(".station_h")

    def month_files(self) -> dict[str, list[str]]:
        """#988: {kind: ["YYYY-MM"]} of the monthly files of data/."""
        out: dict[str, list[str]] = {}
        for n in sorted(self._names()):
            if m := MONTH_NAME.match(n):
                out.setdefault(m.group(3), []).append(n[:7])
        return out

    def month_only_years(self) -> dict[str, list[int]]:
        """#988: {kind: [year]} of the years that only have monthly files."""
        out: dict[str, list[int]] = {}
        for kind, months in self.month_files().items():
            if years := sorted({int(m[:4]) for m in months if not self._path(f"{m[:4]}.{kind}").exists()}):
                out[kind] = years
        return out

    def section(self, name: str) -> dict[str, dict[str, Any]]:
        """{room: {day: value}} of one section of the year files ("daily", "tariffs", "temps"…), read
        as the app reads it (#550): a day in two year files once, from the file of its own year
        (`own_year_first`)."""
        return own_year_first([(str(y), self.doc(str(y))) for y in self.years()], name)

    def daily(self) -> dict[str, dict[str, float]]:
        """{room: {day: Wh}} as the app reads it (#550): `verify`, the CSV export, the alerts."""
        return self.section("daily")

    def totals(self) -> dict[int, dict[str, float]]:
        """Wh per year and room category, as the app counts them (#550): a day in two year files
        once, from the file of its own year, and in the year of the day. What `verify` prints;
        `rekey` and `compare` check it with `file_totals`."""
        rooms = {r["id"]: r for r in self.meta.get("rooms", [])}
        out: dict[int, dict[str, float]] = {}
        for rid, days in self.daily().items():
            cat = rooms.get(rid, {}).get("category", "?")
            for d, wh in days.items():
                per_cat = out.setdefault(int(d[:4]), {})
                per_cat[cat] = per_cat.get(cat, 0) + wh
        return dict(sorted(out.items()))

    def file_totals(self) -> dict[int, dict[str, float]]:
        """Wh per year file and room category, file by file (what `verify` printed before #550): a
        day in two year files counted in each. `rekey` and `compare` check it too: a copy that
        lost the second value of such a day keeps the totals of `totals`, not these."""
        rooms = {r["id"]: r for r in self.meta.get("rooms", [])}
        out: dict[int, dict[str, float]] = {}
        for y in self.years():
            per_cat = out.setdefault(y, {})
            for rid, days in self.year(y).items():
                cat = rooms.get(rid, {}).get("category", "?")
                per_cat[cat] = per_cat.get(cat, 0) + sum(days.values())
        return out

    def all_totals(self) -> tuple[dict[int, dict[str, float]], dict[int, dict[str, float]]]:
        """(`totals`, `file_totals`): what `rekey` and `compare` compare between two copies."""
        return self.totals(), self.file_totals()

    def delete_room(self, room_id: str) -> None:
        """Remove a room from every yearly document (daily, tariffs, temps, hourly, 30 min)."""
        names = [str(y) for y in self.years()] + [f"{y}.hourly" for y in self.hourly_years()]
        names += [f"{y}.room30" for y in self.room30_years()]
        for name in names:
            doc = self.doc(name)
            for section in doc.values():
                if isinstance(section, dict) and room_id in section:
                    del section[room_id]
                    self._dirty.add(name)
        progress = self.doc("room30").get("progress", {})  # its 30-min history is fetched again
        if room_id in progress:
            del progress[room_id]
            self._dirty.add("room30")

    def update_coverage(self) -> None:
        """Per room and month, days with a real value, estimated, or missing (S-1.10).

        Computed from what is stored, so already-stored years get it too. A room is
        counted from its first stored day to the last day of the archive.
        """
        last = self.last_day()
        if not last:
            return
        years = self.years()
        daily = {y: self.year(y) for y in years}
        estimated = {y: self.doc(str(y)).get("estimated", {}) for y in years}
        firsts: dict[str, str] = {}
        for days in daily.values():
            for rid, d in days.items():
                if d:
                    firsts[rid] = min(firsts.get(rid, "9999"), min(d))
        for y in years:
            cov = month_coverage(daily[y], estimated[y], firsts, last, y)
            if cov or "coverage" in self.doc(str(y)):
                self.set_top(str(y), "coverage", cov)

    def merge(self, room_id: str, day: str, wh: float) -> None:
        self.put(day[:4], "daily", room_id, day, wh)

    def merge_real(self, room_id: str, day: str, wh: float) -> bool:
        """A value read from the source (not spread from a monthly total). A real non-zero value
        replaces an estimate and clears its "estimated" flag (#269); a zero does not erase an
        estimate (the backend fills values in late). Returns False when nothing was stored."""
        flagged = day in self.doc(day[:4]).get("estimated", {}).get(room_id, {})
        if flagged and not wh:
            return False
        self.put(day[:4], "daily", room_id, day, wh)
        if flagged:
            self.unflag(day[:4], "estimated", room_id, day)
        return True

    def note_mean(self, sensor: str, day: str, today: str) -> None:
        """#1157: a daily mean of `sensor` was just stored; it covers a few hours when the day is still
        under way at home (`today`), and stays so until the day is read again once over."""
        self._means_noted = True
        days = set(self.partial_means.get(sensor, []))
        if day >= today:
            days.add(day)
        else:
            days.discard(day)
        if days:
            self.partial_means[sensor] = sorted(days)
        else:
            self.partial_means.pop(sensor, None)

    def _days(self) -> list[str]:
        return [d for y in self.years() for r in self.year(y).values() for d in r]

    def last_day(self) -> str | None:
        days = self._days()
        return max(days) if days else None

    def first_day(self) -> str | None:
        days = self._days()
        return min(days) if days else None

    def save(self, home: dict, rooms: list[dict], extra: dict | None = None) -> list[str]:
        changed = []
        refused = []
        for name in sorted(self._dirty):
            try:
                changed += self._write(name, _sorted(self._docs[name]))
            except NonFiniteError:
                # #855: the others and meta are still written; this one goes back to its file (read again
                # below), so meta never names a year without its file.
                refused.append(name)
                del self._docs[name]
        self._dirty.clear()
        if refused:
            what = "document non enregistré" if len(refused) == 1 else "documents non enregistrés"
            _warn(f"{len(refused)} {what} (valeur non finie) : {', '.join(refused)}")
        self.refused = refused
        meta = {
            "home": home,
            "rooms": rooms,
            "years": self.years(),
            "hourly_years": self.hourly_years(),
            "linky_curve_years": self.linky_curve_years(),
            "station_hourly_years": self.station_hourly_years(),
            "room30_years": self.room30_years(),
            **({"month_files": f} if (f := self.month_files()) else {}),
            **({"month_only_years": y} if (y := self.month_only_years()) else {}),
            **({"partial_means": self.partial_means} if self._means_noted else {}),
            "first_day": self.first_day(),
            "last_day": self.last_day(),
            **(extra or {}),
        }
        for name in refused:
            if self._path(name).exists() or self._month_parts(name):
                continue
            meta.pop(f"has_{name}", None)  # the app would look for a file that was never written
            if name.isdigit():
                meta["backfill_pending"] = True  # a whole year is missing: the history is asked again
        # Keep `updated` out of the comparison so a no-op run produces no commit.
        if changed or {k: v for k, v in self.meta.items() if k != "updated"} != meta:
            meta["updated"] = datetime.now(UTC).isoformat(timespec="seconds")
            self._write("meta", meta)
            self.meta = meta
            changed.append("meta.enc.json")
        return changed


def merge_over(base: dict, over: dict, joined: Callable[[dict, dict], None] | None = None) -> dict:
    """#988: `over` (a month) merged into `base` (the yearly file), in place: a dated key is replaced
    whole, the objects above it are merged. `joined` is told of each two objects merged (the audit)."""
    if joined:
        joined(base, over)
    for k, v in over.items():
        if not _DATED.match(k) and isinstance(v, dict) and isinstance(base.get(k), dict):
            merge_over(base[k], v, joined)
        else:
            base[k] = v
    return base


def split_months(doc: dict, year: str) -> tuple[dict, dict[str, dict]]:
    """#988: (what no month of `year` can hold, {"YYYY-MM": the entries of that month}), each with the
    shape of `doc`; objects left empty are dropped. A date of another year stays in the first part."""
    rest: dict = {}
    months: dict[str, dict] = {}
    for k, v in doc.items():
        m = _DATED.match(k)
        if m and m.group(1) == year:
            months.setdefault(k[:7], {})[k] = v
        elif not m and isinstance(v, dict):
            inner_rest, inner = split_months(v, year)
            if inner_rest:
                rest[k] = inner_rest
            for month, part in inner.items():
                months.setdefault(month, {})[k] = part
        else:
            rest[k] = v
    return rest, months


def _prune(annual: dict, doc: dict, year: str) -> dict:
    """The yearly file without what `doc` no longer has; the values of the others are not touched."""
    out: dict = {}
    for k, v in annual.items():
        if k not in doc:
            continue
        dated = _DATED.match(k)
        if not dated and isinstance(v, dict) and isinstance(doc[k], dict):
            out[k] = _prune(v, doc[k], year)
        else:
            out[k] = v
    return out


def meta_extras(meta: dict) -> dict:
    """#1135: the keys of a meta that `save` does not compute, for a command other than sync to hand
    back to it: all of them, so that a new key is never lost."""
    return {k: v for k, v in meta.items() if k not in COMPUTED_META}


class KeyMap:
    """Stable opaque keys ("m0", "i3", "p1"…) for device ids that must not be stored in clear
    (MAC addresses, serial-like ids). The document keeps, under `field`,
    {"salt": random hex, "keys": {sha256("<salt>:<id>")[:16]: key}}: the id itself is never
    written, only its salted hash, and the key never changes once given. A new id gets the first
    free key `prefix`N (also free of `reserved`, keys already used elsewhere in the document); a
    known id finds its key again, even after being absent for a while. `legacy` is a map
    id → key written in clear by an earlier version: it is hashed once (the caller then removes
    it from the document). `save` writes the map back."""

    def __init__(
        self,
        store: Store,
        name: str,
        prefix: str,
        field: str = "module_keys",
        legacy: dict[str, str] | None = None,
        reserved: set[str] | None = None,
    ) -> None:
        self.store, self.name, self.prefix, self.field = store, name, prefix, field
        stored = store.doc(name).get(field) or {}
        self.salt: str = stored.get("salt") or secrets.token_hex(8)
        self.keys: dict[str, str] = dict(stored.get("keys") or {})
        for raw, key in (legacy or {}).items():
            self.keys.setdefault(self.hash(raw), key)
        self.used = set(self.keys.values()) | set(reserved or ())
        self._n = 0

    def hash(self, raw: str) -> str:
        return hashlib.sha256(f"{self.salt}:{raw}".encode()).hexdigest()[:16]

    def get(self, raw: str) -> str | None:
        return self.keys.get(self.hash(raw))

    def key(self, raw: str) -> str:
        """The key of this id, given now if it has none."""
        h = self.hash(raw)
        if h not in self.keys:
            while f"{self.prefix}{self._n}" in self.used:
                self._n += 1
            self.keys[h] = f"{self.prefix}{self._n}"
            self.used.add(self.keys[h])
        return self.keys[h]

    def save(self) -> None:
        if self.keys:
            self.store.set_top(self.name, self.field, {"salt": self.salt, "keys": dict(self.keys)})


def own_year_first(docs: list[tuple[str, dict]], section: str) -> dict[str, dict[str, Any]]:
    """{room: {day: value}} of one section of the year documents [(year, doc)]. A day found in two
    year files (#532, `deux-fichiers` of the audit) is read once, never added: the value of the file
    of its own year wins, else the first read. The app applies the same rule (aggregate.ts toRecords)."""
    out: dict[str, dict[str, Any]] = {}
    for year, doc in docs:
        for rid, days in (doc.get(section) or {}).items():
            if not isinstance(days, dict):
                continue
            cur = out.setdefault(rid, {})
            for d, v in days.items():
                if d not in cur or str(d)[:4] == str(year):
                    cur[d] = v
    return out


def month_coverage(
    daily: dict[str, dict[str, float]],
    estimated: dict[str, dict[str, Any]],
    firsts: dict[str, str],
    last_day: str,
    year: int,
) -> dict[str, dict[str, list[int]]]:
    """{room: {"YYYY-MM": [real, estimated, missing]}} for one year.

    A day present in `daily` is real unless flagged in `estimated`; a day absent
    between the room's first day and `last_day` is missing (lost on the server side).
    """
    out: dict[str, dict[str, list[int]]] = {}
    for rid, first in firsts.items():
        days = daily.get(rid, {})
        est = estimated.get(rid, {})
        d = max(date(year, 1, 1), date.fromisoformat(first))
        end = min(date(year, 12, 31), date.fromisoformat(last_day))
        months: dict[str, list[int]] = {}
        while d <= end:
            key = d.isoformat()
            cell = months.setdefault(key[:7], [0, 0, 0])
            cell[1 if key in est else 0 if key in days else 2] += 1
            d += timedelta(days=1)
        if months:
            out[rid] = months
    return out


def _sorted(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: _sorted(obj[k]) for k in sorted(obj)}
    return obj
