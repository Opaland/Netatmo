"""#353: named demo fixtures for the end-to-end tests (edge cases of a real account).

Each fixture is the demo dataset (collector/demo.py, fixed random seeds) transformed in a
deterministic way, then encrypted with the demo passphrase « demo ». They are made fake data
only, generated next to the build (`web/dist/demo-fixtures/<name>/`), never committed nor
deployed. The app opens one only in demo mode, with `?fixture=<name>` in the address
(web/src/data.ts `dataDir`).

    python -m collector fixtures -o web/dist/demo-fixtures [noms…]
"""

from __future__ import annotations

import copy
import re
import shutil
import tempfile
from collections.abc import Callable
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from .demo import generate
from .reglages import Sources
from .storage import Store, meta_extras

PASSPHRASE = "demo"
_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}")


class Fixture:
    """An open copy of the demo: every document decrypted, changed in place, then saved."""

    def __init__(self, out: Path, today: date) -> None:
        self.store = Store(out, PASSPHRASE, monthly=False)  # #988: a copy of the demo, yearly files
        self.today = today
        self.dir = out
        self.names = sorted(
            p.name.removesuffix(".enc.json") for p in out.glob("*.enc.json") if p.name != "meta.enc.json"
        )
        self.meta = dict(self.store.meta)
        self.rooms: list[dict] = list(self.meta["rooms"])

    def doc(self, name: str) -> dict:
        return self.store.doc(name)

    def docs(self, *, kinds: tuple[str, ...] | None = None) -> list[str]:
        """Names of the documents, optionally only the yearly ones of these kinds ("" = daily)."""
        if kinds is None:
            return list(self.names)
        out = []
        for n in self.names:
            if n[:4].isdigit() and n[4:].lstrip(".") in kinds:
                out.append(n)
        return out

    def ago(self, days: int) -> str:
        return (self.today - timedelta(days=days)).isoformat()

    def drop_days(self, names: list[str], keep: Callable[[str], bool], room: str | None = None) -> None:
        """Remove every entry keyed by a day (or an hour of a day) that `keep` rejects, in the
        given documents; only under `room` when one is given."""
        for name in names:
            doc = self.doc(name)
            if room is None:
                _prune(doc, keep)
            else:
                for section in doc.values():
                    if isinstance(section, dict) and isinstance(section.get(room), dict):
                        _prune(section[room], keep)

    def module_of(self, room: str) -> list[str]:
        mods = self.doc("devices").get("modules", {})
        return [k for k, m in mods.items() if isinstance(m, dict) and m.get("room") == room]

    def save(self) -> None:
        store = self.store
        for name in self.names:
            doc = store.doc(name)
            if _empty(doc):  # a year left without any value: the file goes, like a fresh account
                (self.dir / f"{name}.enc.json").unlink(missing_ok=True)
                store._docs.pop(name, None)
                store._dirty.discard(name)
            else:
                store._dirty.add(name)
        store.update_coverage()
        store.save(self.meta["home"], self.rooms, meta_extras(self.meta))


def _prune(obj: Any, keep: Callable[[str], bool]) -> None:
    if not isinstance(obj, dict):
        return
    for k in list(obj):
        if _DAY.match(k) and not keep(k[:10]):
            del obj[k]
        else:
            _prune(obj[k], keep)
            if isinstance(obj[k], dict) and not obj[k] and _DAY.match(k):
                del obj[k]


def _empty(obj: Any) -> bool:
    """No value at all (only empty dicts, or a lone « source »-like string at the top)."""
    if isinstance(obj, dict):
        return all(_empty(v) for k, v in obj.items() if k not in ("coverage",))
    return False


# --------------------------------------------------------------------------- the fixtures
ENERGY = ("", "hourly", "room30")  # what the radiators report (Intuis)


def _clip(f: Fixture, start: str) -> None:
    """The archive starts on `start`: everything before is removed, in every document."""
    f.drop_days(f.docs(), lambda d: d >= start)
    contract = f.meta.get("contract", [])
    # the period in force on `start` begins on `start`; the later ones are kept
    current = [c for c in contract if c["from"] <= start][-1:]
    f.meta["contract"] = [{**c, "from": start} for c in current] + [c for c in contract if c["from"] > start]


def annee_incomplete(f: Fixture) -> None:
    """The first year starts in July: the yearly comparisons have an incomplete year."""
    _clip(f, date(f.today.year - 1, 7, 1).isoformat())


def une_annee(f: Fixture) -> None:
    """Exactly one year of history: no « vs l'an dernier » to the day for most periods."""
    _clip(f, f.ago(365))


def quelques_jours(f: Fixture) -> None:
    """Twelve days of history (no full month, no full year)."""
    _clip(f, f.ago(12))


def trou_41_jours(f: Fixture) -> None:
    """Intuis lost 41 days, two weeks ago (every room); Linky and the station kept them."""
    a, b = f.ago(55), f.ago(14)  # [a, b[ : 41 days
    f.drop_days(f.docs(kinds=ENERGY) + ["roomstate"], lambda d: not (a <= d < b))


def piece_hors_ligne(f: Fixture) -> None:
    """The kids' bedroom radiator stopped answering ten days ago (no value since)."""
    since = f.ago(10)
    for name in f.docs(kinds=ENERGY) + ["roomstate"]:
        f.drop_days([name], lambda d: d < since, room="r-ch2")
    reach = f.doc("devices").setdefault("reach", {})
    for key in f.module_of("r-ch2"):
        days = reach.setdefault(key, {})
        for back in range(10, 0, -1):
            days[f.ago(back)] = 0


def piece_coupee(f: Fixture) -> None:
    """The office is switched off at the fuse board for two months: 0 Wh, no temperature."""
    since = f.ago(60)
    for name in f.docs(kinds=("",)):
        doc = f.doc(name)
        for d in list(doc.get("daily", {}).get("r-bureau", {})):
            if d >= since:
                doc["daily"]["r-bureau"][d] = 0.0
        for section in ("tariffs", "temps"):
            _prune(doc.get(section, {}).get("r-bureau", {}), lambda d: d < since)
    for name in f.docs(kinds=("hourly", "room30")):
        f.drop_days([name], lambda d: d < since, room="r-bureau")


def sans_chauffe_eau(f: Fixture) -> None:
    """No water heater on the account."""
    f.rooms = [r for r in f.rooms if r["id"] != "r-ce"]
    f.store.delete_room("r-ce")
    f.doc("roomstate").get("rooms", {}).pop("r-ce", None)
    mods = f.doc("devices").get("modules", {})
    for key in f.module_of("r-ce"):
        mods.pop(key, None)
        f.doc("devices").get("reach", {}).pop(key, None)


def _station_keep(f: Fixture, keep: set[str], names: dict[str, str]) -> None:
    station = f.doc("station")
    station["modules"] = {
        k: {**m, "name": names.get(k, m["name"])} for k, m in station.get("modules", {}).items() if k in keep
    }
    for section in station.values():
        if isinstance(section, dict) and section is not station["modules"]:
            for k in [k for k in section if re.fullmatch(r"m\d+", k) and k not in keep]:
                del section[k]
    for name in f.docs(kinds=("station_h",)):
        hourly = f.doc(name).get("hourly", {})
        for k in [k for k in hourly if k not in keep]:
            del hourly[k]
    mods = f.doc("devices").get("modules", {})
    for k in [k for k in mods if re.fullmatch(r"m\d+", k) and k not in keep]:
        del mods[k]


def station_sans_module(f: Fixture) -> None:
    """A weather station alone (no outdoor nor indoor module), named after no room."""
    _station_keep(f, {"m0"}, {"m0": "Séjour"})


def module_nom_different(f: Fixture) -> None:
    """Station modules named differently from the rooms (« Chambre de Léa » vs « Chambre enfant »)."""
    _station_keep(f, {"m0", "m1", "m2", "m3"}, {"m0": "Pièce à vivre", "m2": "Chambre de Léa", "m3": "Garage"})


def sans_station(f: Fixture) -> None:
    """No Netatmo weather station."""
    for name in ["station", *f.docs(kinds=("station_h",))]:
        f.store.replace(name, {})
    f.meta["has_station"] = False
    mods = f.doc("devices").get("modules", {})
    for k in [k for k in mods if re.fullmatch(r"m\d+", k)]:
        del mods[k]
    f.doc("devices").pop("firmware", None)


def valeurs_nulles(f: Fixture) -> None:
    """Missing measures inside the documents: no setpoint, no humidity / CO₂, empty hours,
    days at 0 Wh for every room and a Linky day at 0."""
    since = f.ago(30)
    for name in f.docs(kinds=("",)):
        for days in f.doc(name).get("temps", {}).values():
            for d, v in days.items():
                if d >= since:
                    days[d] = [v[0], None]
        for days in f.doc(name).get("daily", {}).values():
            for back in (3, 4, 5):
                if f.ago(back) in days:
                    days[f.ago(back)] = 0.0
    for days in f.doc("station").get("daily", {}).values():
        for d, v in days.items():
            if d >= since:
                days[d] = [*v[:3], None, None]
    for name in f.docs(kinds=("station_h",)):
        for hours in f.doc(name).get("hourly", {}).values():
            for h in hours:
                if h >= f.ago(7):
                    hours[h] = [None, None, None]
    linky = f.doc("linky").get("daily", {})
    if f.ago(2) in linky:
        linky[f.ago(2)] = 0.0


def sans_prix(f: Fixture) -> None:
    """No contract nor price known: costs cannot be computed."""
    for key in ("contract", "intuis_contract"):
        f.meta.pop(key, None)
    f.meta["has_tariffs"] = False
    for name in f.docs(kinds=("",)):
        f.doc(name).pop("tariffs", None)


def _copy_room(f: Fixture, src: str, new: str, name: str) -> None:
    """A new heating room with the measures of `src` (every document that keys a section by room)."""
    f.rooms.append({**next(r for r in f.rooms if r["id"] == src), "id": new, "name": name})
    for doc_name in f.docs():
        for section in f.doc(doc_name).values():
            if isinstance(section, dict) and isinstance(section.get(src), dict):
                section[new] = copy.deepcopy(section[src])


def compte_charge(f: Fixture) -> None:
    """A fuller account than the demo, as a real one may be: more rooms (ids made of digits, as
    Intuis gives them), long room and module names (some without a space), every optional source
    on, sources that failed with the longest messages the collector writes (an exception class
    name, a schema path: words without a space), long notes, a radiator switched off on purpose
    with a long label, one that stopped answering and long Shelly clamp names. The end-to-end
    sweep opens it as real data (lock screen), so the cards only a real account shows are seen."""
    names = {
        "r-salon": "Salon salle à manger",
        "r-ch1": "Chambre parentale (étage)",
        "r-ch2": "Chambre des enfants côté jardin",
        "r-sdb": "Salle de bain de l'étage",
    }
    for r in f.rooms:
        r["name"] = names.get(r["id"], r["name"])
    for i, (src, name) in enumerate(
        [
            ("r-ch1", "Chambre d'amis"),
            ("r-ch2", "Bibliothèque-mezzanine"),
            ("r-salon", "Véranda"),
            ("r-sdb", "Salle_d_eau_du_rez-de-chaussée_nord"),
        ]
    ):
        _copy_room(f, src, f"318004{i:04d}", name)
    station = f.doc("station").get("modules", {})
    for key, name in {
        "m0": "Séjour (station principale)",
        "m2": "Chambre des enfants côté jardin",
        "m3": "Thermomètre_cave_à_vin_sous-sol",
    }.items():
        if key in station:
            station[key]["name"] = name
    now = f.meta.get("updated") or f"{f.today.isoformat()}T04:12:00+00:00"
    ok = f"{f.ago(1)}T04:12:00+00:00"
    src = f.meta.setdefault("sources", {})
    src["intuis"] = {
        "ok": ok,
        "error": now,
        "message": (
            "Intuis : format de réponse inattendu (homestatus), "
            "champ « body.home.rooms[].therm_setpoint_end_time » absent"
        ),
    }
    src["appareils"] = {
        "ok": now,
        "note": (
            "12 modules, 1 module injoignable, 3 mises à jour de firmware détectées, passerelle redémarrée 2 fois (7 j)"
        ),
    }
    # #750: two tokens to renew, one refused (the AI key, #716) and one expiring in 12 days (the
    # Linky consent, estimated): the pill, the Accueil, État and ⚙ Sources say it, with its field
    src["linky"] = {
        **src.get("linky", {}),
        "error": now,
        "message": "erreur RemoteProtocolError",
        "expires": (f.today + timedelta(days=12)).isoformat(),
        "expires_estimated": True,
    }
    src["ia"] = {"ok": ok, "error": now, "message": "erreur AuthenticationError", "auth_expired": True}
    src["releve-horaire"] = {"ok": ok, "error": now, "message": "agrégation impossible (UnicodeDecodeError)"}
    src["linky-30min"] = {
        "ok": ok,
        "note": "aucune mesure : activez la collecte de la courbe de charge dans votre espace Enedis",
    }
    src["shelly"] = {
        "ok": now,
        "note": (
            "2 prises sans compteur d'énergie : non exploitables sans hub ; "
            "1 prise hors ligne, rattrapée à la prochaine collecte"
        ),
    }
    src["netatmo"] = {
        **src.get("netatmo", {}),
        "note": "pile faible : 2 modules ; 1 module muet depuis plus de 6 h",
    }
    src["home-assistant"] = {"ok": now}
    # ⚙ Sources, « État des appareils »: what the collection names (radiator switched off on
    # purpose with its label, a radiator that stopped answering, clamp channels of a Shelly meter)
    f.meta["stopped_rooms"] = [
        {**s, "label": "chauffée_par_le_poêle_à_granulés_du_séjour (arrêt volontaire pour tout l'hiver)"}
        for s in f.meta.get("stopped_rooms", [])
    ]
    reach = f.doc("devices").setdefault("reach", {})
    for key in f.module_of("r-ch2"):
        days = reach.setdefault(key, {})
        for back in range(3, 0, -1):
            days[f.ago(back)] = 0
    for i, key in enumerate(("p4c0", "p4c1")):
        plug = f.doc("shelly").get("plugs", {}).get(key)
        if plug:
            plug["name"] = f"Compteur_à_pinces_tableau_principal_sous-sol · canal {i + 1}"


def _between(a: str, b: str) -> Callable[[str], bool]:
    """`keep` for drop_days: every day except those of [a, b] (inclusive)."""
    return lambda d: not (a <= d <= b)


# #570: the SHAPE of the gaps of a real account (first real data report, numbers per month only):
# lengths and order kept, every day moved by days or weeks, so that no day of the real account is
# written here; no value either.
SHAPE_GAPS = {
    "intuis": [("2023-08-24", "2023-10-03"), ("2024-03-11", "2024-03-15")],  # every room, Linky kept them
    "water": [("2023-08-24", "2025-01-11"), ("2025-07-08", "2025-08-03")],  # the water heater alone
    "linky_from": "2023-11-20",  # Linky daily history starts later than the radiators'
    "station_from": {"m1": "2023-12-11", "m2": "2024-09-02", "m3": "2025-01-09"},  # modules added later
    "stopped": ("r-cuisine", "2025-06-16"),  # radiators taken down (« retirés »)
    "added": ("r-bureau", "2025-10-20"),  # a radiator added: the room has no day before
}


def trous_reels(f: Fixture) -> None:
    """#570: the gaps of a real account, in shape: the water heater missing for 16 months (all of
    one calendar year), every room lost 41 days then 5 days while Linky counted them, Linky from
    November of the second year, station modules added one by one, a room stopped on purpose since
    June and a room added in October. Every remaining day is the demo's (fictitious)."""
    energy = f.docs(kinds=ENERGY) + ["roomstate"]
    for a, b in SHAPE_GAPS["intuis"]:
        f.drop_days(energy, _between(a, b))
    for a, b in SHAPE_GAPS["water"]:
        f.drop_days(energy, _between(a, b), room="r-ce")
    f.drop_days(["linky", *f.docs(kinds=("linky30",))], lambda d: d >= SHAPE_GAPS["linky_from"])
    station = ["station", *f.docs(kinds=("station_h",))]
    for module, since in SHAPE_GAPS["station_from"].items():
        f.drop_days(station, lambda d, s=since: d >= s, room=module)
    room, since = SHAPE_GAPS["stopped"]
    f.drop_days(energy, lambda d: d < since, room=room)
    f.meta["stopped_rooms"] = [{"room": room, "from": since, "reason": "retires", "label": ""}]
    room, since = SHAPE_GAPS["added"]
    f.drop_days(energy, lambda d: d >= since, room=room)


def prises_meross(f: Fixture) -> None:
    """#702: three made-up Meross plugs (the « Électroménager » usage), written by the collector's own
    path (collector/meross.py: plug keys hashed, `finished`, `keep`): « Appareil 1 » every day of the
    last 60, « Appareil 2 » the same days but three days offline ten days ago (absent, never 0),
    « Appareil 3 » named but without any day. Names, uuids and values are fictitious. The demo's own
    Meross plugs (#703, demo.py `_meross`) are taken out first: these three are the only ones."""
    from . import meross

    _without_meross(f)
    today = f.today
    keys = meross.plug_keys(f.store)
    counts = meross.Counts()
    plugs = [
        ("fixture-a", "Appareil 1", lambda i: 900 + 40 * (i % 5)),
        ("fixture-b", "Appareil 2", lambda i: 400 + 150 * (i % 3)),
        ("fixture-c", "Appareil 3", None),
    ]
    gap = {f.ago(n) for n in (10, 11, 12)}
    for uuid, name, wh in plugs:
        key = keys.key(uuid)
        f.store.put(meross.DOC, "plugs", key, None, {"name": name})
        if wh is None:
            continue
        days = {f.ago(n): float(wh(n)) for n in range(0, 61) if not (key == "m1" and f.ago(n) in gap)}
        meross.keep(f.store, key, meross.finished(days, today), counts)  # today is not finished: left out
    keys.save()
    f.names.append(meross.DOC)
    f.meta["has_meross"] = True
    # #770: the state of the source as the collection writes it (collector/__main__.py `_meross`):
    # a made-up credential hash, its success and its note (counts only)
    sources = Sources(f.meta.get("sources"))
    sources.now = f"{today.isoformat()}T04:12:00+00:00"  # the hour of the demo's sources (demo.py `_sources`)
    sources.credential("meross", "fixture@exemple.fr\nmot-de-passe-fictif")
    counts.plugs, counts.online, counts.with_history = len(plugs), len(plugs) - 1, len(plugs) - 1
    sources.ok("meross", meross.note(counts))
    f.meta["sources"] = sources.state


def _without_shelly(f: Fixture) -> None:
    """No Shelly plug on the account: no document, no flag, no state of the source."""
    f.names.remove("shelly")
    (f.dir / "shelly.enc.json").unlink()
    f.store._docs.pop("shelly", None)
    f.store._dirty.discard("shelly")
    f.meta.pop("has_shelly", None)
    f.meta.get("sources", {}).pop("shelly", None)


def _without_meross(f: Fixture) -> None:
    """No Meross plug on the account (#703: the demo has some): no document, no flag, no state."""
    if "meross" in f.names:
        f.names.remove("meross")
    (f.dir / "meross.enc.json").unlink(missing_ok=True)
    f.store._docs.pop("meross", None)
    f.store._dirty.discard("meross")
    f.meta.pop("has_meross", None)
    f.meta.get("sources", {}).pop("meross", None)


def shelly_seul(f: Fixture) -> None:
    """#703: Shelly plugs and no Meross plug (the demo before #703): nothing of Meross must show."""
    _without_meross(f)


def meross_seul(f: Fixture) -> None:
    """#770: the household's case, Meross plugs and no Shelly plug (« Prises Shelly » must not show)."""
    _without_shelly(f)
    prises_meross(f)


def sans_prise(f: Fixture) -> None:
    """#770: no smart plug at all: one generic line « Prises connectées », which leads to the setup."""
    _without_shelly(f)
    _without_meross(f)


def ia_bloquee(f: Fixture) -> None:
    """#729: the AI held by the circuit breaker, written by the harness's own path (A20): a made-up
    burst of key checks through `claude_budget.Ledger` (fixed clock, no client, no network) trips it,
    after a made-up analysis of 0,42 $ this month. The meta then holds what a collection keeps."""
    from datetime import UTC

    from .claude_budget import BURST_CALLS_HOUR, IABlocked, Ledger

    now = datetime.now(UTC)  # the ledger counts in UTC days, as the app reads it (not f.today, in Paris)
    ledger = Ledger()
    ledger.open(None, now=lambda: now)
    ledger.before_call("analyse")
    ledger.record("analyse")
    ledger.after_call("analyse", {"cost_usd": 0.42, "input_tokens": 9000, "output_tokens": 2000})
    for _ in range(BURST_CALLS_HOUR + 1):
        try:
            ledger.before_call("verification-cle")
        except IABlocked:
            break
        ledger.record("verification-cle")
        ledger.after_call("verification-cle", None)
    f.meta["ia_budget"] = ledger.snapshot()


def jour_explique_hier(f: Fixture) -> None:
    """#720: the last day of data (yesterday) far above its signature, the living room 15 kWh over, and
    « Pourquoi ce jour-là ? » written on it by the collector's own path (facts of collector/daynote.py,
    text made of their numbers, demo.day_note): Accueil shows it the day after."""
    from .demo import day_note

    last = f.ago(1)
    daily = f.doc(last[:4])["daily"]["r-salon"]
    daily[last] += 15000
    assert day_note(f.store, last) == last, "le dernier jour de la démo n'est pas jugé inhabituel"
    f.meta["has_day_notes"] = True


APPLIANCE_DAYS = 130  # enough for the fridge's 30 days and the 90 before, whatever the day of the month


def electromenager_commente(f: Fixture) -> None:
    """#721: the household's case (Meross plugs, no Shelly) with a washing machine (1 to 1,4 kWh on
    Mondays, Wednesdays and Saturdays, 2 Wh on standby the other days, offline 4 days), a dryer (2,6 kWh
    on Saturdays) and a fridge (0,8 kWh a day, 1,1 kWh the last 61 days: a rise over the threshold of
    the drift, whatever the day the fixture is built; whether it counts as a drift depends on the demo's
    outdoor temperatures of the season), written by the collector's own path (collector/meross.py: plug keys hashed,
    `finished`, `keep`), and « Électroménager commenté » of the last month written by the collector's
    path too (facts of collector/appliances.py, text made of their numbers, demo.appliance_note).
    Names, uuids and values are fictitious. The demo's own Meross plugs (#703, demo.py `_meross`) are
    taken out first: these three are the only ones."""
    from . import meross
    from .appliances import meta_flag
    from .demo import appliance_note

    _without_shelly(f)
    _without_meross(f)
    today = f.today
    keys = meross.plug_keys(f.store)
    counts = meross.Counts()

    def washer(n: int, d: date) -> float | None:
        if n in (15, 16, 17, 18):
            return None  # offline: absent, never 0
        return 1000.0 + 100 * (n % 5) if d.weekday() in (0, 2, 5) else 2.0

    plugs = [
        ("fixture-lave", "Lave-linge", washer),
        ("fixture-seche", "Sèche-linge", lambda n, d: 2600.0 if d.weekday() == 5 else None),
        # +37 % from 61 days back: the last month's 30 days are all up, its 90 before up to a third
        ("fixture-frigo", "Réfrigérateur", lambda n, d: 1100.0 + 5 * (n % 3) if n <= 61 else 800.0 + 5 * (n % 3)),
    ]
    for uuid, name, wh in plugs:
        key = keys.key(uuid)
        f.store.put(meross.DOC, "plugs", key, None, {"name": name})
        days = {}
        for n in range(0, APPLIANCE_DAYS + 1):
            d = today - timedelta(days=n)
            v = wh(n, d)
            if v is not None:
                days[d.isoformat()] = v
        meross.keep(f.store, key, meross.finished(days, today), counts)  # today is not finished: left out
    keys.save()
    f.names.append(meross.DOC)
    f.meta["has_meross"] = True
    sources = Sources(f.meta.get("sources"))
    sources.now = f"{today.isoformat()}T04:12:00+00:00"  # the hour of the demo's sources (demo.py `_sources`)
    sources.credential("meross", "fixture@exemple.fr\nmot-de-passe-fictif")
    counts.plugs = counts.online = counts.with_history = len(plugs)
    sources.ok("meross", meross.note(counts))
    f.meta["sources"] = sources.state
    # the store reads its meta for the plugs (insights.plug_series): this night's flags
    f.store.meta = {**{k: v for k, v in f.store.meta.items() if k != "has_shelly"}, "has_meross": True}
    assert appliance_note(f.store, today), "aucun appareil reconnu dans la fixture"
    f.names.append("electromenager")
    f.meta.update(meta_flag(f.store))


def bilan_redige(f: Fixture) -> None:
    """#722: the reviews of the latest finished heating season and year, written by the collector's own
    path (facts of collector/review.py, text made of their numbers, demo.review_notes). Only this
    fixture has them: the demo and the other fixtures show nothing of it."""
    from .demo import review_notes
    from .review import meta_flag

    assert len(review_notes(f.store, f.today)) == 2, "la démo n'a pas de saison et d'année à résumer"
    f.names.append("bilan")
    f.meta.update(meta_flag(f.store))


def questions_repondues(f: Fixture) -> None:
    """#727: the answers to the fixed questions of the last month, written by the collector's own path
    (facts of collector/questions.py, each answer made of its numbers, demo.question_answers). Only this
    fixture has them: the demo and the other fixtures show nothing of it."""
    from .demo import question_answers
    from .questions import DOCUMENT, meta_flag

    assert question_answers(f.store, f.today), "la démo n'a pas de mois à questionner"
    f.names.append(DOCUMENT)
    f.meta.update(meta_flag(f.store))


# #792: room -> (setpoint asked around the clock, lowered by 2 °C at night or not, Wh per half hour)
REGLAGES_PIECES = {"r-salon": (20.0, False, 260.0), "r-ch1": (18.5, True, 150.0)}


def reglages_proposes(f: Fixture) -> None:
    """#792: the proposed changes of the schedule of the last month, written by the collector's own path
    (collector/programmation.py, demo.setting_proposals). The demo's half hours cover six weeks, too few
    days of the last month at the end of a month: this fixture draws the whole month of two rooms, a living
    room never lowered and a bedroom lowered at night only. Only this fixture has them."""
    from .appliances import last_month
    from .demo import setting_proposals
    from .insights import _month_bounds
    from .programmation import DOCUMENT, meta_flag
    from .review import days_between
    from .room30 import doc_name, pack

    month = last_month(f.today)
    if doc_name(month[:4]) not in f.names:  # in January, the demo's half hours may start after December
        f.names.append(doc_name(month[:4]))
    for d in days_between(*_month_bounds(month)):
        rooms = f.doc(doc_name(d[:4])).setdefault("rooms", {})
        for rid, (comfort, lowered, wh) in REGLAGES_PIECES.items():
            night = [i < 14 or i >= 44 for i in range(48)]
            asked = [comfort - 2 if lowered and n else comfort for n in night]
            hc = [wh if i < 12 or i >= 44 else 0.0 for i in range(48)]
            hp = [wh - v for v in hc]
            rooms.setdefault(rid, {})[d] = [pack(hp), pack(hc), pack(list(asked)), pack(asked)]
    for cells in f.doc("roomstate").get("rooms", {}).values():  # the demo's absence aside, whatever the month
        for d in [d for d in cells if d[:7] == month]:
            del cells[d]
    assert setting_proposals(f.store, f.today), "le mois dessiné n'a pas de réglage à proposer"
    f.names.append(DOCUMENT)
    f.meta.update(meta_flag(f.store))


VEILLE_HAUSSE_W = 80  # made-up extra standby of « veille-en-hausse », twice D111's threshold
VEILLE_HAUSSE_NUITS = 7


def veille_en_hausse(f: Fixture) -> None:
    """#724: the home's standby up by 80 W for the last 7 days of the Linky curve (every half hour, and
    the day's Linky total with it, so that the curve still adds up to the day). Checked by the
    collector's own rule (collector/standby.py `store_drift`): the nightly alert would open."""
    from . import standby

    curve_days = sorted({k[:10] for n in f.docs(kinds=("linky30",)) for k in f.doc(n).get("curve", {})})
    hot = set(curve_days[-VEILLE_HAUSSE_NUITS:])
    for name in f.docs(kinds=("linky30",)):
        curve = f.doc(name).get("curve", {})
        for k in curve:
            if k[:10] in hot:
                curve[k] = round(curve[k] + VEILLE_HAUSSE_W / 2, 1)  # W over a half hour → Wh
    daily = f.doc("linky").get("daily", {})
    for d in hot:
        if d in daily:
            daily[d] += VEILLE_HAUSSE_W * 24
    # The demo's room out of reach (demo.OFFLINE_ROOM) falls silent at a fixed date: while that date is in
    # the window, the rule does not judge (a silent radiator still heats). Its hourly data are dropped
    # from the window, so that the window sees it the same way from end to end.
    start = (
        date.fromisoformat(curve_days[-1]) - timedelta(days=standby.TALON_DERIVE_NUITS + standby.TALON_REF_JOURS)
    ).isoformat()
    m = standby.store_measured(f.store, "Europe/Paris", start, curve_days[-1])
    first_hot = min(hot)
    for rid, last in m.last_by_room.items():
        if last < first_hot:
            f.drop_days(f.docs(kinds=("hourly",)), lambda d, s=start: d[:10] < s, room=rid)
    found = standby.store_drift(f.store, "Europe/Paris", f.today)
    assert found and found["drifting"], "la veille en hausse de la démo n'est pas vue par la règle de la nuit"


FIXTURES: dict[str, Callable[[Fixture], None]] = {
    "annee-incomplete": annee_incomplete,
    "une-annee": une_annee,
    "quelques-jours": quelques_jours,
    "trou-41-jours": trou_41_jours,
    "piece-hors-ligne": piece_hors_ligne,
    "piece-coupee": piece_coupee,
    "sans-chauffe-eau": sans_chauffe_eau,
    "station-sans-module": station_sans_module,
    "module-nom-different": module_nom_different,
    "sans-station": sans_station,
    "valeurs-nulles": valeurs_nulles,
    "sans-prix": sans_prix,
    "compte-charge": compte_charge,
    "trous-reels": trous_reels,
    "prises-meross": prises_meross,
    "meross-seul": meross_seul,
    "shelly-seul": shelly_seul,
    "sans-prise": sans_prise,
    "ia-bloquee": ia_bloquee,
    "jour-explique-hier": jour_explique_hier,
    "veille-en-hausse": veille_en_hausse,
    "electromenager-commente": electromenager_commente,
    "bilan-redige": bilan_redige,
    "questions-repondues": questions_repondues,
    "reglages-proposes": reglages_proposes,
}


# #1249: some made-up cases only exist in the heating season (a heating day yesterday, a standby drift,
# enough questions to answer; the review: a pair of years with unread days). They keep one date, written
# beside them in today.txt: `openDemo` (web/e2e/lib.mjs) sets the browser clock to it.
PINNED = {name: date(2027, 1, 15) for name in ("jour-explique-hier", "veille-en-hausse", "questions-repondues")}
PINNED["bilan-redige"] = date(2026, 11, 9)  # from 2027 on, both years of the review are read in full
# on 2 January « this year » is one day long: nothing of the year before is said, nothing of the gap is shown
PINNED["trous-reels"] = date(2027, 1, 1)
PINNED["trou-41-jours"] = date(2026, 11, 28)  # the 41 days lost end in the month shown


def build(out_dir: Path, names: list[str] | None = None, today: date | None = None) -> list[str]:
    """Generate the demo once, then one folder per fixture under `out_dir`. Returns the names."""
    names = names or list(FIXTURES)
    unknown = [n for n in names if n not in FIXTURES]
    if unknown:
        raise SystemExit(f"Fixtures inconnues : {', '.join(unknown)} (connues : {', '.join(FIXTURES)})")
    today = today or datetime.now(ZoneInfo("Europe/Paris")).date()
    with tempfile.TemporaryDirectory() as tmp:
        bases: dict[date, Path] = {}
        for name in names:
            day = PINNED.get(name, today)
            base = bases.get(day)
            if base is None:
                base = bases[day] = Path(tmp) / day.isoformat()
                generate(base, PASSPHRASE, today=day)
            out = out_dir / name
            shutil.rmtree(out, ignore_errors=True)
            shutil.copytree(base, out)
            f = Fixture(out, day)
            FIXTURES[name](f)
            f.save()
            if name in PINNED:
                (out / "today.txt").write_text(day.isoformat(), encoding="utf-8")
    return names
