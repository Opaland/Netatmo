"""#720: an unusual day explained in two or three sentences, written by Claude through the harness.

The night after an unusual day (`collector/unusual.py` `unusual_day`: the rule of the app's « Jours
inhabituels » and of the alert « ⚠️ Jour inhabituel », #725, one rule), the CODE computes the facts of
that day: the gap of the heating to the season's signature, the degree days, the rooms furthest from
their own habit, the open-window and boost hours, the home's absence hours, the plugs and the Linky
against their median of the days before. Claude only writes two or three sentences around them, with
the guarantees of the harness (`collector/claude.py`): pseudonyms only, every number of the text
checked against the facts, refusal kept out, cost counted. The text goes into daynotes.enc.json
(encrypted, one entry per day), the real names put back locally.

No request an ordinary day, none twice for the same day, and at most `MAX_DAY_NOTES` per month
(D121, proposée, à confirmer). Logs carry counts only, never a fact nor the text.
"""

from __future__ import annotations

import logging
import os
from datetime import date, timedelta
from statistics import median

from . import claude, unusual
from .devices import stopped_on
from .insights import (
    BEDROOMS_ALIAS,
    _long_day,
    _plug_days,
    alias_names,
    is_bedroom,
    plug_pseudonyms,
    plug_series,
    pseudonyms,
    restore_names,
)
from .storage import Store
from .weather import degree_days

log = logging.getLogger(__name__)

# D121, proposée, à confirmer (docs/bmad/decisions.md): at most 8 explanations per calendar month, so a
# few cents a month (issue #720); the repository variable MAX_DAY_NOTES changes it, 0 stops them.
MAX_DAY_NOTES = 8
ENV_MAX = "MAX_DAY_NOTES"
# The « usual day » of a plug and of the Linky: the median of their measured days among the 28 before
# (four whole weeks, so each weekday counts as much). Only what is sent changes, never a stored number.
REFERENCE_DAYS = 28
DJU_DAYS = 7  # the degree days of the day against the mean of the 7 days before: a cold snap shows
WEEKDAYS = ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")
MAX_ROOMS = 3  # the rooms furthest from their habit, as « Le jour signalé » names the first one
MIN_ROOM_GAP_KWH = 0.1  # a room closer to its habit is not named (web/src/views/analyse.ts focusDay)

SYSTEM = """Tu expliques à un foyer français, en français simple, pourquoi le chauffage d'un jour \
précis s'est écarté de ce qu'annonçait la température dehors. Les données (en JSON) sont calculées par \
l'application ; tu ne fais que les commenter.

Règles impératives :
- 2 ou 3 phrases, 70 mots au plus, sans titre, sans liste, sans formule de politesse.
- N'utilise QUE les chiffres présents dans les données. N'invente, n'extrapole et ne recalcule aucun \
chiffre ; tu peux arrondir un chiffre fourni à l'entier.
- Commence par l'écart du jour (« chauffage », en kWh, au-dessus ou en dessous de l'attendu).
- Propose ensuite la ou les pistes que les données appuient : une pièce loin de son habitude, des \
heures de fenêtre ouverte ou de boost, une absence, un froid plus vif que les jours d'avant, un \
appareil ou le compteur Linky loin de leur jour habituel. Ce sont des pistes, jamais des certitudes : \
« peut-être », « sans doute ». Si aucune donnée n'explique l'écart, dis-le simplement.
- Les pièces et les prises sont désignées par des pseudonymes (« Pièce A », « prise 1 », « Chambres \
(regroupées) ») : reprends-les tels quels, sans deviner de quoi il s'agit.
- Une fenêtre ouverte est détectée par le radiateur (chute rapide de température), pas par un capteur.
- Une pièce « radiateur_arrete_volontairement » (chauffée autrement, par exemple) n'est \
pas une panne : ne la présente pas comme la cause d'un écart."""

DAY_NOTE = claude.declare(
    claude.IAFunction(
        name="jour-inhabituel",
        module=__name__,
        document="daynotes",
        system=SYSTEM,
        intro="Données du jour (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans les données : {bad}. Réécris les deux ou trois phrases "
        "en n'utilisant que les chiffres fournis.",
        max_tokens=1500,
        effort="low",
        labels=(BEDROOMS_ALIAS,),
    )
)


def max_day_notes() -> int:
    """MAX_DAY_NOTES of the environment (a whole number, 0 stops them), else the default."""
    raw = os.environ.get(ENV_MAX, "").strip()
    return int(raw) if raw.isdigit() else MAX_DAY_NOTES


def _r1(v: float) -> float:
    return round(v, 1)


def _before(day: str, n: int) -> tuple[str, str]:
    d = date.fromisoformat(day)
    return (d - timedelta(days=n)).isoformat(), (d - timedelta(days=1)).isoformat()


def _against_usual(values: dict[str, float], day: str) -> dict | None:
    """The kWh of `day` and the median of the measured days among the REFERENCE_DAYS before (Wh in)."""
    if day not in values:
        return None  # a day without reading is unknown, never 0 (D105–D109)
    a, b = _before(day, REFERENCE_DAYS)
    ref = [v for d, v in values.items() if a <= d <= b]
    out: dict = {"kwh": _r1(values[day] / 1000)}
    if ref:
        out["mediane_jours_precedents_kwh"] = _r1(median(ref) / 1000)
        out["jours_precedents_mesures"] = len(ref)
    return out


def _rooms(store: Store, day: str) -> list[dict]:
    """The MAX_ROOMS heating rooms furthest from their own signature that day, under their pseudonym."""
    alias, _ = pseudonyms(store)
    stopped = store.meta.get("stopped_rooms")
    out = []
    for g in unusual.store_room_gaps(store, day):
        if g["room"] not in alias or abs(g["kwh"] - g["expected"]) < MIN_ROOM_GAP_KWH:
            continue
        row = {
            "piece": alias[g["room"]],
            "kwh": _r1(g["kwh"]),
            "attendu_kwh": _r1(g["expected"]),
            "ecart_kwh": _r1(g["kwh"] - g["expected"]),
        }
        if stopped_on(stopped, g["room"], day):
            # #346, A8: a radiator switched off on purpose (a stove…) is no failure; its reason, written
            # by the household, stays home
            row["radiateur_arrete_volontairement"] = True
        out.append(row)
        if len(out) == MAX_ROOMS:
            break
    return out


def _windows_boost(store: Store, day: str) -> list[dict]:
    """Open-window and boost hours of the day per heating room (roomstate.enc.json), the bedrooms merged
    into one line whatever their number (S-13.5, as the monthly analysis)."""
    alias, _ = pseudonyms(store)
    rooms = {r["id"]: r for r in store.meta.get("rooms", [])}
    acc: dict[str, list[float]] = {}
    for rid, cells in store.doc("roomstate").get("rooms", {}).items():
        room, cell = rooms.get(rid), cells.get(day)
        if not room or room.get("category") != "heating" or not cell:
            continue
        name = BEDROOMS_ALIAS if is_bedroom(room.get("name", "")) else alias.get(rid)
        if not name:
            continue
        e = acc.setdefault(name, [0.0, 0.0])
        e[0] += cell.get("open_window_h", 0) or 0
        e[1] += cell.get("boost_h", 0) or 0
    return [
        {"piece": name, "fenetre_ouverte_h": _r1(w), "boost_h": _r1(b)}
        for name, (w, b) in sorted(acc.items(), key=lambda kv: -(kv[1][0] + kv[1][1]))
        if w or b
    ]


def _plugs(store: Store, day: str) -> list[dict]:
    alias = plug_pseudonyms(store)
    a, _b = _before(day, REFERENCE_DAYS)
    out = []
    for doc, key, _p in plug_series(store):
        row = _against_usual(_plug_days(store, doc, key, a, day), day)
        if row:
            out.append({"appareil": alias[(doc, key)], **row})
    return out


def surroundings(store: Store, day: str) -> dict:
    """What else is known of `day`, unusual or not: windows and boost, absence, plugs, Linky."""
    out: dict = {}
    windows = _windows_boost(store, day)
    if windows:
        out["fenetres_et_boost"] = windows
    away = unusual.home_away_hours(store.doc("roomstate").get("rooms", {})).get(day, 0)
    if away:
        out["absence_logement_h"] = _r1(away)
    plugs = _plugs(store, day)
    if plugs:
        out["prises"] = plugs
    linky = _against_usual(store.doc("linky").get("daily", {}), day)
    if linky:
        out["compteur_linky"] = linky
    return out


def weather_facts(store: Store, day: str) -> dict | None:
    """The outdoor weather of `day`, with the degree days of the DJU_DAYS before; None without it."""
    weather = store.doc("weather").get("outdoor", {})
    if day not in weather:
        return None
    tmin, tmax, tmean = weather[day]
    out = {
        "temperature_moyenne": _r1(tmean),
        "temperature_min": _r1(tmin),
        "temperature_max": _r1(tmax),
        "degres_jours": _r1(degree_days(tmin, tmax)),
    }
    a, b = _before(day, DJU_DAYS)
    before = [degree_days(w[0], w[1]) for d, w in weather.items() if a <= d <= b]
    if before:
        out["degres_jours_moyenne_7_jours_precedents"] = _r1(sum(before) / len(before))
    return out


def day_facts(store: Store, day: str, found: dict | None = None) -> dict | None:
    """Every number the text may use, pseudonyms only; None when `day` is not unusual (no request).
    `found`: an anomaly of the day already chosen by the caller, whose rule may differ (#1129)."""
    found = found or unusual.unusual_day(store, day)
    if not found:
        return None
    kwh = found["kwh"]
    gap = unusual.shown_gap(found)  # #782: against the bounded expected, the one the text says
    facts: dict = {
        "jour": f"{WEEKDAYS[date.fromisoformat(day).weekday()]} {_long_day(day)} {day[:4]}",
        "chauffage": {
            "kwh": _r1(kwh),
            "attendu_kwh": _r1(unusual.shown_expected(found)),
            "ecart_kwh": _r1(gap),
            "sens": "au-dessus de l'attendu" if gap > 0 else "en dessous de l'attendu",
        },
        "meteo": weather_facts(store, day),
    }
    if found["expected"] >= 0:
        # bounded at 0, the gap shown can be under what made the day unusual (« 0,2 fois »): not said
        facts["chauffage"]["ecart_en_fois_l_ecart_habituel"] = _r1(abs(found["z"]))
    rooms = _rooms(store, day)
    if rooms:
        facts["pieces_les_plus_ecartees"] = rooms
    return facts | surroundings(store, day)


def meta_flag(store: Store) -> dict:
    """{"has_day_notes": True} once daynotes.enc.json holds a text: the app reads the document only then
    (the night's collection and the demo, one rule)."""
    return {"has_day_notes": True} if store.doc(DAY_NOTE.document).get(claude.ENTRIES) else {}


def written_in_month(store: Store, month: str) -> int:
    return sum(1 for d in store.doc(DAY_NOTE.document).get(claude.ENTRIES, {}) if d[:7] == month)


def generate(store: Store, day: str, client=None) -> bool:
    """Explain `day` when it is unusual: at most one text per day and MAX_DAY_NOTES per month, no
    request otherwise. Raises what `claude.ask` raises. True when a text was stored."""
    if not claude.due(store, DAY_NOTE, day, entry=day):  # written, or refused for that day (#821)
        return False
    cap = max_day_notes()
    if written_in_month(store, day[:7]) >= cap:
        log.info("Jour inhabituel non expliqué : plafond du mois atteint (%d, %s)", cap, ENV_MAX)
        return False
    facts = day_facts(store, day)
    if facts is None:
        return False
    names = alias_names(store)
    answer = claude.ask(DAY_NOTE, store, facts, client, period=day)
    if answer.refused:
        return False
    claude.store_answer(
        store,
        DAY_NOTE,
        answer,
        entry=day,
        day=day,
        markdown=restore_names(answer.text, names),
        facts=facts,
        pseudonyms=names,
    )
    log.info(
        "Jour inhabituel expliqué (%d requête(s), %d jetons)",
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return True
