"""Monthly analysis written by Claude, stored encrypted like the rest (data/insights.enc.json).

Principle: the CODE computes every number (facts below); the model only writes the
text around them. Every number in the text is then checked against the facts.

What is sent to the Anthropic API: aggregated monthly figures (kWh, estimated €, °C,
degree days, percentages, a few unusual days, station comfort counts, data coverage, and the
monthly hours of open window and boost per room with the bedrooms merged, S-5.10 / S-13.5, and,
#717, the monthly total and measured days of each Shelly or Meross plug). Rooms, station modules and
plugs are sent as pseudonyms ("Pièce A", "Capteur B", "prise 1"), never their names or ids (S-5.7);
the real names are put back in the text locally, before storing.
No home name, address, coordinates or identifiers, no daily series. Runs only when
ANTHROPIC_API_KEY is set (GitHub Actions secret). Logs carry counts only, never the
facts nor the text. Each analysis stores its token usage and estimated cost (S-5.8). The other
nights, the key is checked for free (`models.retrieve`, #716).

#728: the request, the checks of what is sent and of the numbers, the cost and the storage are the
harness's (`collector/claude.py`, function « analyse »); this module computes the facts only.
"""

from __future__ import annotations

import csv
import json
import logging
import re
import unicodedata
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from . import claude, standby, unusual
from .budget import METER
from .claude import MODEL, unknown_numbers  # noqa: F401 - the harness's rules, read here by the tests
from .model import WATER_HEATER, classify_room
from .storage import Store
from .weather import degree_days, heat_on_weather

log = logging.getLogger(__name__)

TARIFFS_DIR = Path(__file__).resolve().parent.parent / "web" / "public" / "tarifs"
OFFER_FILES = {"edf-trv-hphc": "Option_HPHC.csv", "edf-trv-base": "Option_Base.csv"}
# D102: the threshold of a month « à climat égal », the same as the app (web/src/questions.ts)
MONTH_MIN_DJU: float = json.loads(Path(__file__).with_name("climat.json").read_text())["month_min_dju"]

MONTHS = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
]

SYSTEM = """Tu es l'analyste énergie d'un foyer français équipé de radiateurs électriques connectés \
(Intuis / Muller Intuitiv) et d'un chauffe-eau piloté. Tu rédiges chaque mois un court bilan \
pour toute la famille, en français simple et chaleureux, sans jargon.

Règles impératives :
- N'utilise QUE les chiffres présents dans les données fournies (en JSON). N'invente, n'extrapole \
et ne recalcule aucun chiffre. Tu peux arrondir un chiffre fourni à l'entier, rien d'autre.
- Distingue toujours l'effet de la météo (degrés-jours, DJU) de l'effet des usages (kWh par DJU).
- Si des jours sont « estimés » ou « manquants », dis-le en une phrase.
- Pas de conseil générique : chaque conseil s'appuie sur un chiffre fourni (une pièce, une heure, \
une consigne, une part heures pleines, un coût, un jour inhabituel, une mesure de confort).
- Les pièces, capteurs et prises sont désignés par des pseudonymes (« Pièce A », « Capteur B », \
« prise 1 ») : reprends-les tels quels, sans chercher à deviner de quoi il s'agit.
- Les coûts en euros sont des estimations (tarif réglementé, abonnement exclu) : dis « environ ».
- « fenetres_et_boost » : heures du mois où le radiateur a détecté une fenêtre ouverte (chute \
rapide de température, pas un capteur) et heures de boost, par pièce ; les chambres sont regroupées. \
Une fenêtre ouverte est une explication possible d'une pièce froide ou d'un jour inhabituel, jamais \
une certitude ; ne parle pas des chambres une par une.
- « prises » : l'électroménager mesuré par des prises connectées. « jours_mesures » sur \
« jours_du_mois » : un jour sans mesure est inconnu, pas nul ; dis-le quand des jours manquent. \
« part_des_prises_dans_le_logement_pct » rapporte chaque prise au compteur Linky des mêmes jours.
- « comparaison_annee_precedente », quand il est fourni, porte seul la comparaison avec l'an dernier : \
les pièces de « pieces_hors_comparaison » n'ont pas été mesurées sur les deux mois, ne les compare pas. \
« jours_hors_comparaison » : jours sans relevé, retirés des deux mois ; dis-le en une phrase.
- « radiateurs_arretes_volontairement » : radiateurs que le foyer a arrêtés exprès, avec la date. Leur \
baisse vient de là, pas d'un effort ni d'une panne : dis-le.
- « logement_total_kwh_linky » couvre « jours_mesures_linky » jours quand des jours manquent ; \
« part_chauffage_et_chauffe_eau_pct » rapporte radiateurs et chauffe-eau au compteur des mêmes jours \
(« jours_de_la_part_chauffage » quand il en manque).

Format Markdown, 120 à 250 mots :
### <titre en une phrase qui donne le verdict>
Un paragraphe de bilan (mois vs même mois l'an dernier, à climat comparable si les DJU sont fournis).
### Ce qui a compté
2 à 4 puces sur les pièces ou usages qui expliquent l'évolution.
### À essayer
2 ou 3 puces de conseils concrets et chiffrés."""


def _month_bounds(month: str) -> tuple[str, str]:
    y, m = int(month[:4]), int(month[5:7])
    first = date(y, m, 1)
    nxt = date(y + (m == 12), m % 12 + 1, 1)
    return first.isoformat(), (nxt - timedelta(days=1)).isoformat()


def _minus_year(day: str) -> str:
    return f"{int(day[:4]) - 1}{day[4:]}" if day[5:] != "02-29" else f"{int(day[:4]) - 1}-02-28"


def _long_day(day: str) -> str:
    return f"{int(day[8:10])} {MONTHS[int(day[5:7]) - 1]}"


# ------------------------------------------------------------------ pseudonyms (S-5.7)
def _letters(i: int) -> str:
    """0 → A, 25 → Z, 26 → AA."""
    out = ""
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        out = chr(65 + r) + out
    return out


def pseudonyms(store: Store) -> tuple[dict[str, str], dict[str, str]]:
    """Room id → "Pièce A…", indoor station module key → "Capteur A…" (stable order)."""
    rooms = [r for r in store.meta.get("rooms", []) if r.get("category") != "ignore"]
    room_alias = {r["id"]: f"Pièce {_letters(i)}" for i, r in enumerate(rooms)}
    modules = store.doc("station").get("modules", {})
    indoor = [k for k in sorted(modules) if modules[k].get("indoor")]
    module_alias = {k: f"Capteur {_letters(i)}" for i, k in enumerate(indoor)}
    return room_alias, module_alias


# #717: the plugs, Shelly then Meross, in the order of the app's `plugsFrom` (web/src/breakdown.ts): a
# key found in both documents is Shelly's. Both sides are held to web/src/__fixtures__/plug-series.json.
PLUG_DOCS = ("shelly", "meross")
PLUG_ALIAS = "prise {n}"


def _key_order(key: str) -> tuple:
    """p2 before p10: the digits of the key read as numbers."""
    return tuple(int(t) if t.isdigit() else t for t in re.split(r"(\d+)", key))


def plugs_measured(store: Store, doc: str) -> bool:
    """Whether the plug document `doc` (shelly, meross) has days: the flag `has_<doc>` the collection
    puts in the meta (collector/__main__.py), and what `plug_series` reads, one rule (#821)."""
    return bool(store.doc(doc).get("daily"))


def plug_series(store: Store) -> list[tuple[str, str, dict]]:
    """(document, key, plug) of the plugs the analysis reads, with the app's rule (`plugsFrom`): a plug
    marked unusable is left out. Unlike the app, every channel of a clamp meter is left out too (#717):
    its role (main supply, water heater, already counted by Intuis) is chosen in the browser and never
    reaches the collector, so its energy could be counted twice. Only the documents that have days are
    read (`plugs_measured`, the rule of the meta's `has_shelly` and `has_meross`), from the document
    itself: the meta is saved after the AI step, so the night the plugs appear it does not announce
    them yet (#821)."""
    out: list[tuple[str, str, dict]] = []
    seen: set[str] = set()
    for doc in PLUG_DOCS:
        if not plugs_measured(store, doc):
            continue
        plugs = store.doc(doc).get("plugs", {})
        for key in sorted(plugs, key=_key_order):
            if key in seen:
                continue
            seen.add(key)
            p = plugs[key]
            if not isinstance(p, dict) or p.get("usable") is False or p.get("channels") or p.get("parent"):
                continue
            out.append((doc, key, p))
    return out


def plug_pseudonyms(store: Store) -> dict[tuple[str, str], str]:
    """(document, key) → "prise 1…", stable: the order of the keys, not of the month's values."""
    return {(doc, key): PLUG_ALIAS.format(n=i + 1) for i, (doc, key, _p) in enumerate(plug_series(store))}


WATER_HEATER_NAME = "Chauffe-eau"


def room_name(room: dict) -> str:
    """The name a text gives a room. A water heater sits in Intuis in a room often named after its place
    (« Garage »): read back as is, an AI text would say the garage consumed, as if it were heated. Such a
    room is named « Chauffe-eau », unless its own name already says so (« Ballon d'eau chaude »)."""
    name = room.get("name", "")
    if room.get("category") == WATER_HEATER and classify_room(name, []) != WATER_HEATER:
        return WATER_HEATER_NAME
    return name


def alias_names(store: Store) -> dict[str, str]:
    """Pseudonym → real name of the rooms, indoor modules and plugs: put back in a text locally, and
    kept in the encrypted document (« Voir exactement ce qui a été envoyé à l'IA »). Also #720's."""
    room_alias, module_alias = pseudonyms(store)
    rooms = {r["id"]: room_name(r) for r in store.meta.get("rooms", [])}
    modules = store.doc("station").get("modules", {})
    plugs = {(doc, key): p for doc, key, p in plug_series(store)}
    return (
        {a: rooms[rid] for rid, a in room_alias.items()}
        | {a: modules[k].get("name", "") for k, a in module_alias.items()}
        | {a: str(plugs[k]["name"]) for k, a in plug_pseudonyms(store).items() if plugs[k].get("name")}
    )


def restore_names(text: str, names: dict[str, str]) -> str:
    """Put the real names back in place of the pseudonyms ("pièce A" too)."""
    for alias in sorted(names, key=len, reverse=True):
        head, rest = alias[0], alias[1:]
        pattern = re.compile(rf"(?<!\w)[{head.upper()}{head.lower()}]{re.escape(rest)}(?!\w)")
        text = pattern.sub(lambda _m, n=names[alias]: n, text)
    return text


# ------------------------------------------------------------------ estimated cost (S-5.6)
_offer_cache: dict[str, list[tuple[str, str | None, int, float, float, float]]] = {}


def _fr_date(s: str) -> str | None:
    return f"{s[6:10]}-{s[3:5]}-{s[:2]}" if s else None


def _offer_rows(offer: str) -> list[tuple[str, str | None, int, float, float, float]]:
    """[(from, to, kVA, € per year, €/kWh off-peak, €/kWh peak)] from the bundled CRE file."""
    if offer not in _offer_cache:
        rows = []
        path = TARIFFS_DIR / OFFER_FILES.get(offer, "-")
        if path.is_file():
            with path.open(encoding="utf-8") as fh:
                for c in csv.DictReader(fh, delimiter=";"):
                    single = c.get("PART_VARIABLE_TTC")
                    hc = single or c.get("PART_VARIABLE_HC_TTC")
                    hp = single or c.get("PART_VARIABLE_HP_TTC")
                    if not (c.get("DATE_DEBUT") and hc and hp and c.get("PART_FIXE_TTC")):
                        continue
                    num = lambda v: float(v.replace(",", "."))  # noqa: E731
                    rows.append(
                        (
                            _fr_date(c["DATE_DEBUT"]) or "",
                            _fr_date(c.get("DATE_FIN") or ""),
                            int(c["P_SOUSCRITE"]),
                            num(c["PART_FIXE_TTC"]),
                            num(hc),
                            num(hp),
                        )
                    )
        _offer_cache[offer] = rows
    return _offer_cache[offer]


def _price_at(contract: list[dict], day: str) -> tuple[float, float, float] | None:
    """(€/year, €/kWh off-peak, €/kWh peak) in force that day under the shared contract."""
    period = contract[0]
    for p in contract:
        if p["from"] <= day:
            period = p
    found = None
    for frm, to, kva, fixed, hc, hp in _offer_rows(period["offer"]):
        if kva == period["kva"] and frm <= day and (to is None or day <= to):
            found = (fixed, hc, hp)
    return found


def _per_dju_change(
    now_kwh: float, now_dju: float, prev_kwh: float, prev_dju: float
) -> tuple[float, float, float] | None:
    """D102: heating per degree day of a month and of the same month a year before, and the change
    in %; None when either month is too mild (climat.json, as the app) or the before has no heating."""
    if not (now_dju > MONTH_MIN_DJU and prev_dju > MONTH_MIN_DJU and prev_kwh):
        return None
    a, b = now_kwh / now_dju, prev_kwh / prev_dju
    return a, b, (a / b - 1) * 100


def off_peak_column(store: Store) -> int | None:
    """The off-peak column (1 or 2) of the tariff detail, as the app reads it (web/src/analysis.ts
    offPeakColumn): the one where the water heaters of the home draw the most. None when no water heater
    has a reading by tariff: nothing tells the two columns apart."""
    merged = store.section("tariffs")
    c1 = c2 = 0.0
    for r in store.meta.get("rooms", []):
        if r.get("category") == WATER_HEATER:
            for v in merged.get(r["id"], {}).values():
                c1, c2 = c1 + v[1], c2 + v[2]
    if not c1 + c2:
        return None
    return 1 if c1 > c2 else 2


def _energy_cost(
    store: Store, rooms: dict, contract: list[dict], first: str, last: str, skip: frozenset[str] = frozenset()
) -> float | None:
    """Energy cost (€, subscription excluded) of the rooms over [first, last], as the app
    computes it (web/src/analysis.ts offPeakColumn, offPeakShares, energyCostTrve): tariff detail
    when known, else the room's off-peak share over every year (D101). The off-peak column comes
    from every water heater of the home, priced here or not. Both sides are tested against
    web/src/__fixtures__/cout-heures-creuses.json."""
    # #550: the year files read as the app reads them (a day in two files once, its own year's value)
    merged = store.section("tariffs")
    off = off_peak_column(store) or 2  # unknown: the app's guess for a cost (web/src/ui.ts offCol)
    on = 3 - off
    shares: dict[str, float] = {}
    all_off = all_tot = 0.0
    for rid, days in merged.items():
        o = sum(v[off] for v in days.values())
        tot = sum(v[0] + v[1] + v[2] for v in days.values())
        if tot:
            shares[rid] = o / tot
        all_off, all_tot = all_off + o, all_tot + tot
    overall = all_off / all_tot if all_tot else 0.3
    cost, priced = 0.0, False
    for rid, days in store.daily().items():
        if rid not in rooms:
            continue
        for d, wh in days.items():
            if not first <= d <= last or d in skip:
                continue
            p = _price_at(contract, d)
            if not p:
                continue
            priced = True
            v = merged.get(rid, {}).get(d)
            if v and v[1] + v[2] > 0:
                cost += (v[off] * p[1] + (v[on] + v[0]) * p[2]) / 1000
            else:
                s = shares.get(rid, overall)
                cost += wh / 1000 * (s * p[1] + (1 - s) * p[2])
    return cost if priced else None


# ------------------------------------------------------------------ unusual days (S-5.6)
# #365: the only daily values sent to the AI; the screens and the docs say « au plus cinq jours
# inhabituels » (tests/test_promesses.py holds them to this number).
MAX_UNUSUAL_DAYS = 5


def _unusual_days(store: Store, weather: dict, first: str, last: str) -> list[dict]:
    """Heating days of the month far from the season's energy signature: the rule of the app's
    « Jours inhabituels », one rule (collector/unusual.py, #725), the five furthest."""
    out = [a for a in unusual.store_anomalies(store) if first <= a["day"] <= last]
    out = sorted(out, key=lambda a: -abs(unusual.shown_gap(a)))[:MAX_UNUSUAL_DAYS]
    return [
        {
            "jour": _long_day(a["day"]),
            "chauffage_kwh": round(a["kwh"], 1),
            "attendu_kwh": round(unusual.shown_expected(a), 1),
            "temperature_exterieure": round(weather[a["day"]][2], 1),
        }
        for a in sorted(out, key=lambda a: a["day"])
    ]


# ------------------------------------------------------------------ windows and boost (S-5.10)
# #234: the bedroom rule of the app (web/src/household.ts BEDROOM_WORDS / isBedroom), word for word;
# both sides are tested against web/src/__fixtures__/bedroom-names.json.
BEDROOM_WORDS = ("chambre", "bedroom", "dortoir", "suite parentale")
_BEDROOM = re.compile(r"\b(" + "|".join(BEDROOM_WORDS) + ")", re.ASCII)  # JS \b is ASCII-only
BEDROOMS_ALIAS = "Chambres (regroupées)"


def _fold(name: str) -> str:
    """Lower case without accents, as foldName() in the app (NFD, combining marks U+0300–U+036F dropped)."""
    return "".join(c for c in unicodedata.normalize("NFD", name) if not 0x300 <= ord(c) <= 0x36F).lower()


def is_bedroom(name: str) -> bool:
    """Same rule as the app (web/src/household.ts isBedroom)."""
    return bool(_BEDROOM.search(_fold(name or "")))


def _windows_boost(store: Store, rooms: dict, room_alias: dict[str, str], first: str, last: str) -> dict:
    """Monthly open-window and boost hours per pseudonym, from roomstate.enc.json (S-13.2).
    S-13.5: the bedrooms are merged into one line, whatever their number; nothing daily is sent."""
    doc = store.doc("roomstate")
    seen = [bin(m & 0xFFFFFF).count("1") for d, m in doc.get("seen", {}).items() if first <= d <= last]
    if not seen:
        return {}
    days = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
    out: dict[str, dict] = {}
    for rid, cells in doc.get("rooms", {}).items():
        room = rooms.get(rid)
        if not room or room.get("category") != "heating":
            continue
        alias = BEDROOMS_ALIAS if is_bedroom(room.get("name", "")) else room_alias.get(rid)
        if not alias:
            continue
        month = [c for d, c in cells.items() if first <= d <= last]
        if not month:
            continue
        e = out.setdefault(alias, {"fenetre_ouverte_h": 0.0, "boost_h": 0.0, "jours_fenetre_ouverte_1h_ou_plus": 0})
        e["fenetre_ouverte_h"] += sum(c.get("open_window_h", 0) for c in month)
        e["boost_h"] += sum(c.get("boost_h", 0) for c in month)
        e["jours_fenetre_ouverte_1h_ou_plus"] += sum(1 for c in month if c.get("open_window_h", 0) >= 1)
    pieces = [
        {"piece": alias, **{k: round(v, 1) if isinstance(v, float) else v for k, v in e.items()}}
        for alias, e in sorted(out.items(), key=lambda kv: -kv[1]["fenetre_ouverte_h"])
        if e["fenetre_ouverte_h"] or e["boost_h"]
    ]
    if not pieces:
        return {}
    return {"couverture_releve_pct": round(sum(seen) / (24 * days) * 100), "pieces": pieces}


# ------------------------------------------------------------------ station comfort (S-5.6)
def _station_comfort(store: Store, module_alias: dict[str, str], first: str, last: str) -> dict:
    st = store.doc("station")
    out: dict[str, dict] = {}
    for key, alias in module_alias.items():
        days = [v for d, v in st.get("daily", {}).get(key, {}).items() if first <= d <= last]
        if len(days) <= 20:
            continue
        mean = lambda vals: sum(vals) / len(vals)  # noqa: E731
        temps = [v[2] for v in days if v[2] is not None]
        hums = [v[3] for v in days if len(v) > 3 and v[3] is not None]
        co2 = [v[4] for v in days if len(v) > 4 and v[4] is not None]
        entry: dict = {}
        if temps:
            entry["temperature_moyenne"] = round(mean(temps), 1)
        if hums:
            entry["humidite_moyenne_pct"] = round(mean(hums))
        if co2:
            entry["co2_moyen_ppm"] = round(mean(co2))
            entry["jours_co2_moyen_sup_1000_ppm"] = sum(1 for c in co2 if c > 1000)
        hours = [h for d, h in st.get("hours", {}).get(key, {}).items() if first <= d <= last]
        if hours:
            entry["heures_humidite_sup_65_pct"] = sum(h.get("humid", 0) for h in hours)
            if any("cold" in h for h in hours):
                entry["heures_sous_19_degres"] = sum(h.get("cold", 0) for h in hours)
        nights = [h for d, h in st.get("nightly", {}).get(key, {}).items() if first <= d <= last]
        if nights:
            entry["heures_nuit_co2_sup_1000_ppm"] = sum(h.get("h_co2_1000", 0) for h in nights)
            entry["co2_max_nuit_ppm"] = max(h.get("co2_max", 0) for h in nights)
        if entry:
            out[alias] = entry
    return out


# ------------------------------------------------------------------ plugs (#717)
def _plug_days(store: Store, doc: str, key: str, a: str, b: str) -> dict[str, float]:
    """Wh of the plug's complete days in [a, b]: a day without reading is absent, never 0 (D105–D109),
    and a Shelly day from `until` on is not complete yet (as the app reads it)."""
    d = store.doc(doc)
    until = d.get("until", {}).get(key) or "9999-12-31"
    return {
        day: float(wh)
        for day, wh in d.get("daily", {}).get(key, {}).items()
        if a <= day <= b and day < until and isinstance(wh, int | float) and not isinstance(wh, bool)
    }


def _plugs(store: Store, first: str, last: str, pfirst: str, plast: str, linky: dict[str, float]) -> dict:
    """Per plug under its pseudonym: the kWh of the measured days of the month and of the same month a
    year ago, and how many days were measured. With the Linky, the share of the plugs in the home's
    total, each plug against the Linky of ITS measured days (a missing day is neither 0 nor the
    average: it is left out of both sides), the shares added up."""
    alias = plug_pseudonyms(store)
    rows: list[dict] = []
    total, share, shared = 0.0, 0.0, False
    for doc, key, _p in plug_series(store):
        now = _plug_days(store, doc, key, first, last)
        prev = _plug_days(store, doc, key, pfirst, plast)
        if not now and not prev:
            continue
        row: dict = {"appareil": alias[(doc, key)], "jours_mesures": len(now)}
        if now:
            row["kwh"] = round(sum(now.values()) / 1000, 1)
            total += sum(now.values())
            estimated = sum(1 for d in store.doc(doc).get("estimated", {}).get(key, {}) if d in now)
            if estimated:
                row["jours_estimes"] = estimated
        if prev:
            row["kwh_annee_precedente"] = round(sum(prev.values()) / 1000, 1)
            row["jours_mesures_annee_precedente"] = len(prev)
        common = [d for d in now if linky.get(d)]
        home = sum(linky[d] for d in common)
        if home > 0:
            share += sum(now[d] for d in common) / home
            shared = True
        rows.append(row)
    if not rows:
        return {}
    days = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
    out: dict = {"jours_du_mois": days, "total_kwh_mesures": round(total / 1000, 1), "prises": rows}
    if shared:
        out["part_des_prises_dans_le_logement_pct"] = round(share * 100)
    return out


# ------------------------------------------------------------------ the radiators in the Linky (#839)
def rooms_due(store: Store) -> Callable[[str], list[str]]:
    """day → the rooms « in service » that day, whose reading is therefore expected (`linky_split` says the
    rule). Shared with the year of a new tariff (tariff.year_of, #794)."""
    from .devices import stopped_on

    daily = store.daily()
    start = {r["id"]: min(daily[r["id"]]) for r in store.meta.get("rooms", []) if daily.get(r["id"])}
    ignored = {r["id"] for r in store.meta.get("rooms", []) if r.get("category") == "ignore"}
    stopped = [s for s in store.meta.get("stopped_rooms") or [] if isinstance(s, dict) and "from" in s]
    return lambda day: [
        rid for rid, first in start.items() if rid not in ignored and first <= day and not stopped_on(stopped, rid, day)
    ]


def linky_split(store: Store, first: str, last: str) -> tuple[float, float, int] | None:
    """(Linky kWh, radiators and water heater kWh, days) over the days of [first, last] where the meter
    AND every room in service have a reading: a day missing on either side is unknown, never 0 (D105–D109,
    A22), so it leaves both sums. One rule for the analysis's share of the heating in the home and for
    « Où sont passés les autres usages ? » (AGENTS.md §5). None without such a day.

    « In service » (proposée, à confirmer, #839): a room counts from its first reading ever on — before
    it, it was not there, and its 0 is true (a radiator added in the middle of the month); from the day
    it was declared switched off on purpose (⚙ Mon logement, `devices.stopped_on`, #346: a stove, the
    radiators taken down) it does not either, whatever it still sends. Any other day without its
    reading (a day lost at Intuis, the water heater without reading, A22) leaves the day out. Piste
    écartée: up to its last reading too — a loss that lasts until today would then read as a 0."""
    rooms = [r["id"] for r in store.meta.get("rooms", []) if r.get("category") != "ignore"]
    daily, due = store.daily(), rooms_due(store)
    linky = {d: v for d, v in store.doc("linky").get("daily", {}).items() if first <= d <= last and v}
    home = devices = 0.0
    days = 0
    for d, v in linky.items():
        if any(d not in daily[rid] for rid in due(d)):
            continue
        home += v
        devices += sum(daily[rid][d] for rid in rooms if d in daily.get(rid, {}))
        days += 1
    return (home / 1000, devices / 1000, days) if days else None


def compute_facts(
    store: Store, month: str, exclude: frozenset[str] = frozenset(), skip: frozenset[str] = frozenset()
) -> dict:
    """All the numbers the model may use, computed here, with pseudonyms only. `exclude`: room ids left
    out of every sum (#727: the rooms not measured on both sides of the year's comparison); `skip`: days
    left out of the kWh, the euros and the degree days of both years (#1024: those without a reading)."""
    meta = store.meta
    rooms = {r["id"]: r for r in meta.get("rooms", []) if r.get("category") != "ignore" and r["id"] not in exclude}
    room_alias, module_alias = pseudonyms(store)
    first, last = _month_bounds(month)
    pfirst, plast = _minus_year(first), _minus_year(last)

    # #550: a day in two year files once, as the app reads it
    daily = {rid: {d: wh for d, wh in days.items() if d not in skip} for rid, days in store.daily().items()}

    def sums(a: str, b: str) -> tuple[dict[str, float], dict[str, float]]:
        per_room: dict[str, float] = {}
        per_cat: dict[str, float] = {}
        for rid, days in daily.items():
            if rid not in rooms:
                continue
            v = sum(wh for d, wh in days.items() if a <= d <= b) / 1000
            if v:
                per_room[rid] = per_room.get(rid, 0) + v
                cat = rooms[rid]["category"]
                per_cat[cat] = per_cat.get(cat, 0) + v
        return per_room, per_cat

    now_r, now_c = sums(first, last)
    prev_r, prev_c = sums(pfirst, plast)
    weather = {d: w for d, w in store.doc("weather").get("outdoor", {}).items() if d not in skip}

    def enough(n: int, b: str) -> bool:  # #1024: of the days compared when some are out, as the app's 80 %
        kept = int(b[8:]) - sum(1 for d in skip if d[:7] == b[:7])
        return n > 20 or bool(skip) and n >= 0.8 * kept > 0

    def dju(a: str, b: str) -> float | None:
        vals = [degree_days(w[0], w[1]) for d, w in weather.items() if a <= d <= b]
        return sum(vals) if enough(len(vals), b) else None

    def tmean(a: str, b: str) -> float | None:
        vals = [w[2] for d, w in weather.items() if a <= d <= b]
        return round(sum(vals) / len(vals), 1) if enough(len(vals), b) else None

    r1 = lambda v: round(v, 1)  # noqa: E731
    facts: dict = {
        "mois": f"{MONTHS[int(month[5:7]) - 1]} {month[:4]}",
        "comparaison": f"{MONTHS[int(month[5:7]) - 1]} {int(month[:4]) - 1}",
        "total_kwh": r1(sum(now_c.values())),
        "total_kwh_annee_precedente": r1(sum(prev_c.values())),
        "chauffage_kwh": r1(now_c.get("heating", 0)),
        "chauffage_kwh_annee_precedente": r1(prev_c.get("heating", 0)),
        "chauffe_eau_kwh": r1(now_c.get("water_heater", 0)),
        "chauffe_eau_kwh_annee_precedente": r1(prev_c.get("water_heater", 0)),
        "pieces": [
            {
                "piece": room_alias[rid],
                "usage": "chauffe-eau" if rooms[rid]["category"] == "water_heater" else "chauffage",
                "kwh": r1(now_r.get(rid, 0)),
                "kwh_annee_precedente": r1(prev_r.get(rid, 0)),
                "evolution_kwh": r1(now_r.get(rid, 0) - prev_r.get(rid, 0)),
            }
            for rid in sorted(rooms, key=lambda r: -now_r.get(r, 0))
            if now_r.get(rid) or prev_r.get(rid)
        ],
    }
    d_now, d_prev = dju(first, last), dju(pfirst, plast)
    if d_now is not None and d_prev is not None:
        facts["dju"] = round(d_now)
        facts["dju_annee_precedente"] = round(d_prev)
        facts["temperature_exterieure_moyenne"] = tmean(first, last)
        facts["temperature_exterieure_moyenne_annee_precedente"] = tmean(pfirst, plast)
        heating = [rid for rid in rooms if rooms[rid]["category"] == "heating"]
        change = _per_dju_change(
            heat_on_weather(daily, heating, weather, first, last),
            d_now,
            heat_on_weather(daily, heating, weather, pfirst, plast),
            d_prev,
        )
        if change is not None:
            facts["chauffage_kwh_par_dju"] = round(change[0], 2)
            facts["chauffage_kwh_par_dju_annee_precedente"] = round(change[1], 2)
            facts["evolution_a_climat_egal_pct"] = round(change[2])
    # Estimated cost under the shared contract (S-12.1), when there is one
    contract = meta.get("contract")
    price = _price_at(contract, last) if contract else None
    if contract:
        cost = _energy_cost(store, rooms, contract, first, last, skip)
        if cost is not None:
            facts["cout_energie_estime_eur"] = round(cost)
            prev = (
                _energy_cost(store, rooms, contract, pfirst, plast, skip)
                if facts["total_kwh_annee_precedente"]
                else None
            )
            if prev:
                facts["cout_energie_estime_eur_annee_precedente"] = round(prev)
            if price:
                facts["abonnement_eur_par_mois"] = round(price[0] / 12, 2)
                if price[1] != price[2]:
                    facts["prix_kwh_heures_creuses_eur"] = round(price[1], 4)
                    facts["prix_kwh_heures_pleines_eur"] = round(price[2], 4)
                else:
                    facts["prix_kwh_eur"] = round(price[1], 4)
    # Tariff split and room temperatures over the month
    t1 = t2 = 0.0
    temps: dict[str, list[float | None]] = {}
    estimated = 0
    doc = store.doc(month[:4])
    for rid, days in doc.get("tariffs", {}).items():
        for d, v in days.items():
            if rid in rooms and first <= d <= last:
                t1 += v[1] / 1000
                t2 += v[2] / 1000
    for rid, days in doc.get("temps", {}).items():
        if rid in rooms:
            vals = [v for d, v in days.items() if first <= d <= last]
            if vals:
                sp = [v[1] for v in vals if v[1] is not None]
                temps[room_alias[rid]] = [
                    r1(sum(v[0] for v in vals) / len(vals)),
                    r1(sum(sp) / len(sp)) if sp else None,
                ]
    for days in doc.get("estimated", {}).values():
        estimated += sum(1 for d in days if first <= d <= last)
    column = off_peak_column(store)
    if t1 and t2 and column and not (price and price[1] == price[2]):  # one price: the two columns say nothing
        # named: Intuis only numbers them, and « tarif 1 » is peak in one home, off-peak in another
        off, on = (t1, t2) if column == 1 else (t2, t1)
        facts["radiateurs_et_chauffe_eau_heures_creuses_kwh"] = r1(off)
        facts["radiateurs_et_chauffe_eau_heures_pleines_kwh"] = r1(on)
    if temps:
        facts["temperatures_pieces_moyenne_et_consigne"] = temps
    if estimated:
        facts["jours_pieces_estimes"] = estimated
    # Data quality (S-1.10 coverage): real / estimated / missing room-days
    cov = [months[month] for rid, months in doc.get("coverage", {}).items() if rid in rooms and month in months]
    if cov:
        facts["qualite_donnees"] = {
            "jours_pieces_reels": sum(c[0] for c in cov),
            "jours_pieces_estimes": sum(c[1] for c in cov),
            "jours_pieces_manquants": sum(c[2] for c in cov),
        }
    # Unusual heating days
    if weather:
        days = _unusual_days(store, weather, first, last)
        if days:
            facts["jours_inhabituels"] = days
    # Whole home (Linky): total, baseload from the 30-min curve, max power drawn
    linky_doc = store.doc("linky")
    linky = {d: v for d, v in linky_doc.get("daily", {}).items() if first <= d <= last}
    if len(linky) > 20 and facts["total_kwh"]:
        facts["logement_total_kwh_linky"] = r1(sum(linky.values()) / 1000)
        days = int(last[8:10])
        if len(linky) < days:  # the total of the days read, said as such (as `review_facts`)
            facts["jours_mesures_linky"], facts["jours_du_mois"] = len(linky), days
        # #839: the radiators against the meter of the same days only, never the whole month's heating
        # against the days the meter was read
        split = linky_split(store, first, last)
        if split and split[0]:
            facts["part_chauffage_et_chauffe_eau_pct"] = round(split[1] / split[0] * 100)
            if split[2] < len(linky):  # a day of meter without a radiator's reading: said too
                facts["jours_de_la_part_chauffage"] = split[2]
    # #724: the talon of the app's « Veille » page, one rule (collector/standby.py)
    nights = {k[:10] for k in store.doc(f"{month[:4]}.linky30").get("curve", {}) if first <= k[:10] <= last}
    if len(nights) > 20:
        tz = (store.meta.get("home") or {}).get("timezone") or "Europe/Paris"
        w = standby.store_standby(store, tz, first, last)
        if w is not None:
            facts["talon_logement_w"] = round(w)
    pmax = [v for d, v in linky_doc.get("pmax", {}).items() if first <= d <= last]
    if pmax:
        facts["puissance_max_appelee_kva"] = r1(max(pmax))
    # Open windows and boost (S-5.10), bedrooms merged (S-13.5)
    wb = _windows_boost(store, rooms, room_alias, first, last)
    if wb:
        facts["fenetres_et_boost"] = wb
    # Netatmo station comfort, indoor modules
    comfort = _station_comfort(store, module_alias, first, last)
    if comfort:
        facts["station_confort"] = comfort
    # Smart plugs, Shelly and Meross (#717): the appliances the Linky total holds
    plugs = _plugs(store, first, last, pfirst, plast, linky)
    if plugs:
        facts["prises"] = plugs
    return facts


# ------------------------------------------------------------------ the year's comparison (#839, #834)
_COMPARED_PAIRS = ("total_kwh", "chauffage_kwh", "chauffe_eau_kwh", "cout_energie_estime_eur")
_COMPARED_CLIMATE = (
    "chauffage_kwh_par_dju",
    "chauffage_kwh_par_dju_annee_precedente",
    "evolution_a_climat_egal_pct",
)


def analysis_facts(store: Store, month: str) -> dict:
    """The facts of the analysis: the month on every room, and its comparison with the same month a year
    before on the rooms measured on both sides only (`review.not_compared`, the rule of the review and
    of the questions, AGENTS.md §5). A room read on one side only would count 0 on the other (A22: the
    water heater without reading for months), so when there is one the compared numbers move into
    « comparaison_annee_precedente », computed without it, and it is named there
    (« pieces_hors_comparaison »), its row of « pieces » without a year before."""
    from .review import MIN_COMPARED_DAYS, not_compared, stopped_facts

    facts = compute_facts(store, month)
    first, last = _month_bounds(month)
    facts.update(stopped_facts(store, first, last))
    left, skip = not_compared(store, first, last)
    if not left and not skip:
        return facts
    both = compute_facts(store, month, exclude=frozenset(left), skip=skip)
    gone = sum(1 for d in skip if d >= first)
    if int(last[8:]) - gone < MIN_COMPARED_DAYS:
        both = {"pieces": []}  # nothing to compare: only what is missing is said
    room_alias, _modules = pseudonyms(store)
    named = sorted(room_alias[r] for r in left if r in room_alias)
    block: dict = {}
    for key in _COMPARED_PAIRS:
        prev = f"{key}_annee_precedente"
        facts.pop(prev, None)
        if both.get(key) or both.get(prev):
            block.update({k: both[k] for k in (key, prev) if k in both})
    for key in _COMPARED_CLIMATE:
        facts.pop(key, None)
        if key in both:
            block[key] = both[key]
    if named and (both["pieces"] or gone):  # else no room had a year before: a home just starting, not badly read
        block["pieces_hors_comparaison"] = named
    if gone:
        # #1024: the days without a reading left both months; the rooms compared on the others only
        block["jours_hors_comparaison"] = gone
        block["pieces"] = both["pieces"]
        block.update({k: both[k] for k in ("dju", "dju_annee_precedente") if k in both})  # the cold of those days
    if block:
        facts["comparaison_annee_precedente"] = block
    for row in facts["pieces"]:
        if gone or row["piece"] in named:
            row.pop("kwh_annee_precedente")
            row.pop("evolution_kwh")
    return facts


# ------------------------------------------------------------------ the call, through the harness (#728)
ANALYSE = claude.declare(
    claude.IAFunction(
        name="analyse",
        module=__name__,
        document="insights",
        system=SYSTEM,
        intro="Données du mois (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans les données : {bad}. Réécris le bilan en "
        "n'utilisant que les chiffres fournis.",
        max_tokens=16000,
        effort="medium",
        labels=(BEDROOMS_ALIAS,),
    )
)


def nightly(
    store: Store, client=None, today: date | None = None, day: str | None = None, done: list[str] | None = None
) -> str:
    """#716: the AI step of a collection. The analysis of the last month when it is due, #720 the
    explanation of `day` (the home's day before) when it is unusual, #721 the appliances of the last
    month when due, #722 the review of the latest season or year when due, and #727 the answers to the
    questions of the month the night after its analysis, #792 the changes of the schedule the same night,
    #794 a new tariff, and #793 the week note; else a free check of the key, so that a refused key is known
    the next night, not at the next month. Returns the line of the
    summary (no value); raises what the SDK raises (see `claude.key_refused`). A step whose facts cannot be
    computed or sent (`ContractError`) fails the same way every night of its period: the others still run, and
    its error is raised at the end. `done` receives each step
    as it ends (a text written, or refused by the model, #821): when a later step raises, the caller
    still says what the night did."""
    from .appliances import generate as comment_appliances
    from .daynote import generate as explain_day
    from .programmation import generate as propose_settings
    from .questions import generate as answer_questions
    from .review import generate as review
    from .tariff import generate as explain_tariff
    from .weekly import generate as week_note

    done = [] if done is None else done
    client = client or claude.client()
    before = METER.calls.get(claude.SOURCE, 0)
    steps = (
        ("analyse du mois", "rédigée", lambda: generate(store, today=today, client=client)),
        ("jour inhabituel", "expliqué", lambda: bool(day) and explain_day(store, day, client)),
        ("électroménager", "commenté", lambda: comment_appliances(store, today=today, client=client)),
        ("bilan", "rédigé", lambda: review(store, today=today, client=client)),
        ("questions du mois", "répondues", lambda: answer_questions(store, today=today, client=client)),
        # #792: the same night as the questions, only with the room for its rewrite
        ("réglages", "proposés", lambda: propose_settings(store, today=today, client=client)),
        # #794: only when the tariff changed, and only with the room under the caps, like the week note
        ("nouveau tarif", "expliqué", lambda: explain_tariff(store, client=client)),
        # #793, an agent: last, so that its several requests never take the place of the other texts
        ("mot de la semaine", "rédigé", lambda: week_note(store, client=client)),
    )
    broken: Exception | None = None
    for what, verb, run in steps:
        refused = claude.refusals()
        try:
            written = run()
        except Exception as err:  # noqa: BLE001 - raised here or below; the type only in the log
            if claude.holds_every_text(err):
                raise
            log.warning("IA, %s : %s", what, type(err).__name__)
            broken = broken or err
            continue
        if written:
            done.append(f"{what} {verb}")
        elif claude.refusals() != refused:
            done.append(f"{what} : refus du modèle")  # said, never hidden; not asked again (#821)
    if METER.calls.get(claude.SOURCE, 0) == before:  # no request tonight: nothing said whether the key works
        claude.check_key(client)
    if broken is not None:
        if not done:
            done.append("aucun autre texte à écrire")  # the key answered: the caller does not say « non vérifiée »
        raise broken
    return ", ".join(["clé valide", *done])


def generate(store: Store, today: date | None = None, force: bool = False, client=None) -> bool:
    """Write the analysis of the last complete month, once per month: a refusal of the model holds for
    the month too (#821, `claude.due`), `force` asks all the same."""
    today = today or datetime.now(UTC).date()
    last_month = (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    if not claude.due(store, ANALYSE, last_month, force=force):  # written, or refused (#821)
        return False
    facts = analysis_facts(store, last_month)
    if not facts["total_kwh"]:
        log.info("Pas de consommation en %s : pas d'analyse", last_month)
        return False
    names = alias_names(store)
    answer = claude.ask(ANALYSE, store, facts, client, period=last_month)
    if answer.refused:
        return False
    claude.store_answer(
        store,
        ANALYSE,
        answer,
        period=last_month,
        markdown=restore_names(answer.text, names),
        facts=facts,
        pseudonyms=names,
    )
    log.info(
        "Analyse IA rédigée pour %s (%d requête(s), %d jetons)",
        last_month,
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return True
