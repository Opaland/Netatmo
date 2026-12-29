"""#792: at most three changes of the Intuis schedule a month, chosen and worded by Claude through the harness.

The CODE finds the changes (`find_tracks`) in the half hours of the last month (room30: energy, measured and
requested temperature), and computes what each would save; Claude only picks the most useful ones and
writes two or three sentences on each. The app never changes a schedule: the owner does, in the Intuis app.

A change is « 1 °C less at a moment when the room is not lowered », for two moments (`MOMENTS`): the
night, and the daytime of the weekdays. « Not lowered »: the usual (median) requested temperature of the
moment is the room's comfort, the highest one asked on a usual day (`_comfort`). Nothing measures whether a
room is used: the facts say so, and the text of the daytime must keep it as a condition.

What bounds a change (« proposée, à confirmer », D196):
- the rule of the review (#722): `SAVING_PCT_PER_C` % per degree, `LOWER_BY_C` °C, here on the kWh of the
  moment only, and there of the half hours asked above the proposal; euros at the price in force each
  day, off-peak and peak apart. Under 1 kWh in the month, no change; under 1 €, the kWh alone are said;
- never under `FLOOR_C`: 17 °C, what the ADEME advises for a bedroom at night and an empty room;
- none when the last days of the month already ask less than its usual (#1215): the change is made;
- none for a room already colder than what would be asked (it would save nothing), nor for a radiator
  switched off on purpose (#346);
- the days of absence are left out (the rule of the alerts, D119): the schedule did not run.

When: once a month, the night after the analysis (`questions.due_month`), only with a change to propose:
nothing in summer. Its own monthly budget, and no start without the room for a rewrite
(`claude.affordable`). The variable `PROPOSITIONS_REGLAGE=0` stops it. Moments are named, never given in
hours, to Claude; the app says the hours. Encrypted text (reglages-ia.enc.json). Logs carry counts only.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass
from datetime import UTC, date, datetime
from statistics import median_low

from . import claude
from .devices import stopped_on
from .insights import MONTHS, _letters, _month_bounds, _price_at, alias_names, pseudonyms, restore_names, room_name
from .model import HEATING
from .questions import due_month, split_answers
from .review import LOWER_BY_C, MIN_COMPARED_DAYS, SAVING_PCT_PER_C, days_between
from .room30 import doc_name, unpack
from .storage import Store
from .unusual import ALERT_AWAY_MIN_H, home_away_hours

log = logging.getLogger(__name__)

ENV_OFF = "PROPOSITIONS_REGLAGE"  # "0" stops the proposals
DOCUMENT = "reglages-ia"
MAX_PROPOSALS = 3  # the issue's « au plus trois changements »
MONTH_USD = 0.30  # its own monthly budget, as the week note's
FLOOR_C = 17.0
LIVING_C = 10  # web/src/plannings.ts LIVING: below, frost guard or « off », not a schedule
LATEST_DAYS = 7  # the end of the month: its last week read (as many weekdays for the daytime)
MIN_KNOWN = 40  # web/src/plannings.ts ecoRate: a day with fewer half hours of setpoint is not read


@dataclass(frozen=True)
class Moment:
    key: str
    label: str  # said to Claude
    hours: str  # said by the app only
    slots: frozenset[int]  # half hours of the day
    weekdays_only: bool = False


def _slots(start: int, end: int) -> frozenset[int]:
    """The half hours from `start` h to `end` h, over midnight when `end` is smaller."""
    hours = range(start, end) if start < end else [*range(start, 24), *range(end)]
    return frozenset(2 * h + k for h in hours for k in (0, 1))


MOMENTS = (
    # the night of the station's figures (station.NIGHT_START, NIGHT_END)
    Moment("nuit", "la nuit", "de 22 h à 7 h", _slots(22, 7)),
    Moment("journee-semaine", "en journée, du lundi au vendredi", "de 9 h à 17 h", _slots(9, 17), weekdays_only=True),
)

HYPOTHESIS = (
    f"règle simple : environ {SAVING_PCT_PER_C} % de chauffage en moins par degré en moins, appliquée à la seule "
    "consommation de ce moment ; la remontée en température qui suit n'est pas déduite ; non mesurée sur ce logement"
)

SYSTEM = f"""Tu proposes à un foyer français des changements dans la programmation de ses radiateurs. \
L'application a déjà cherché les changements possibles (« pistes ») et calculé leur gain ; tu choisis les plus \
utiles et tu les expliques en français simple et chaleureux, sans jargon.

Règles impératives :
- Choisis au plus {MAX_PROPOSALS} pistes, la plus utile d'abord. Moins si les autres n'apportent presque rien. Si \
aucune ne vaut la peine, réponds seulement « aucune ».
- Pour chacune, une ligne « ### » suivie de son « id » exact (par exemple « ### piste-b »), puis 2 ou 3 phrases, \
sans liste ni intertitre : ce que la programmation fait aujourd'hui, ce qu'il faudrait changer, le gain.
- N'utilise QUE les nombres de la piste dont tu parles. N'en calcule, n'en additionne et n'en invente aucun ; \
tu peux arrondir à l'entier.
- Le gain est une estimation : dis « environ ». Sans « eur_economises », donne les kWh seulement.
- Personne n'a mesuré si une pièce est occupée. Une piste « en journée » ne vaut que si la pièce est vide \
à ce moment : écris-le comme une condition (« si la pièce est vide en semaine »), jamais comme un fait.
- Ne donne aucune heure et ne dis pas que l'application changera quelque chose : le foyer règle lui-même la \
programmation dans l'application Intuis.
- Les pièces ont des pseudonymes (« Pièce A ») : reprends-les tels quels, sans deviner de quoi il s'agit."""


# ------------------------------------------------------------------ the changes
def _room_days(store: Store, rid: str, days: list[str]) -> dict[str, list[list[float | None]]]:
    """The days of the room whose schedule can be read: [hp, hc, temp, setpoint], 48 half hours each."""
    out = {}
    for d in days:
        cols = store.doc(doc_name(d[:4])).get("rooms", {}).get(rid, {}).get(d)
        if not cols:
            continue
        read = [unpack(c) for c in cols]
        if sum(1 for v in read[3] if v is not None and v >= LIVING_C) >= MIN_KNOWN:
            out[d] = read
    return out


def _setpoint(days: dict[str, list[list[float | None]]], slots: frozenset[int]) -> float | None:
    values = [v for cols in days.values() for i in slots if (v := cols[3][i]) is not None and v >= LIVING_C]
    return median_low(values) if values else None


def _comfort(days: dict[str, list[list[float | None]]]) -> float | None:
    """The highest requested temperature of a usual day (the median of the days' highest: a boost now and
    then does not count), weekdays or weekend, whichever is warmer. Not a fixed evening: a comfort that
    starts at 20 h would read as « never lowered »."""
    kinds: dict[bool, list[float]] = {}
    for d, cols in days.items():
        kinds.setdefault(date.fromisoformat(d).weekday() < 5, []).append(max(v for v in cols[3] if v is not None))
    return max((median_low(v) for v in kinds.values()), default=None)


def _track(store: Store, days: dict[str, list[list[float | None]]], moment: Moment) -> dict | None:
    """The change of one room at one moment, None when there is nothing to lower or to save."""
    comfort = _comfort(days)
    if moment.weekdays_only:
        days = {d: c for d, c in days.items() if date.fromisoformat(d).weekday() < 5}
    if len(days) < MIN_COMPARED_DAYS:
        return None
    asked = _setpoint(days, moment.slots)
    if asked is None or comfort is None or asked < comfort:
        return None
    latest = _setpoint({d: days[d] for d in sorted(days)[-LATEST_DAYS:]}, moment.slots)
    if latest is not None and latest < asked:
        return None
    target = round(asked - LOWER_BY_C, 1)
    # only the half hours asked above the proposal: the others are lowered already
    counted = {d: [i for i in moment.slots if (cols[3][i] or 0) > target] for d, cols in days.items()}
    temps = [v for d, cols in days.items() for i in counted[d] if (v := cols[2][i]) is not None]
    if target < FLOOR_C or not temps or sum(temps) / len(temps) <= target:
        return None
    contract = store.meta.get("contract")
    kwh, euros, priced = 0.0, 0.0, bool(contract)
    for d, cols in days.items():
        hp, hc = (sum(cols[k][i] or 0 for i in counted[d]) / 1000 for k in (0, 1))
        kwh += hp + hc
        price = _price_at(contract, d) if contract else None
        if price is None:
            priced = False
        else:
            euros += hc * price[1] + hp * price[2]
    share = SAVING_PCT_PER_C / 100 * LOWER_BY_C
    if kwh * share < 1:
        return None
    out = {
        "moment": moment.label,
        "consigne_du_moment_c": asked,
        "consigne_la_plus_haute_c": comfort,
        "temperature_obtenue_c": round(sum(temps) / len(temps), 1),
        "consigne_proposee_c": target,
        "baisse_c": LOWER_BY_C,
        "jours_releves": len(days),
        "chauffage_du_moment_kwh": round(kwh, 1),
        "kwh_economises": round(kwh * share),
    }
    if priced and euros * share >= 1:
        out["eur_economises"] = round(euros * share)
    return out


def find_tracks(
    store: Store, month: str, today: date | None = None
) -> tuple[dict | None, dict[str, tuple[str, Moment]]]:
    """(the facts to send, id of a track -> (room id, moment)); (None, {}) without anything to propose. A
    radiator switched off on purpose by `today` (the end of the month by default) is none."""
    first, last = _month_bounds(month)
    now = today.isoformat() if today else last
    away = home_away_hours(store.doc("roomstate").get("rooms", {}))
    every = days_between(first, last)
    days = [d for d in every if away.get(d, 0) < ALERT_AWAY_MIN_H]
    alias, _modules = pseudonyms(store)
    found: list[tuple[str, Moment, dict]] = []
    for room in store.meta.get("rooms", []):
        rid = room["id"]
        if room.get("category") != HEATING or stopped_on(store.meta.get("stopped_rooms"), rid, now):
            continue
        read = _room_days(store, rid, days)
        for moment in MOMENTS:
            track = _track(store, read, moment)
            if track:
                found.append((rid, moment, track))
    if not found:
        return None, {}
    found.sort(key=lambda t: -t[2]["chauffage_du_moment_kwh"])  # one share for all: ranked by kWh saved
    facts: dict = {"mois": f"{MONTHS[int(month[5:7]) - 1]} {month[:4]}", "hypothese": HYPOTHESIS}
    if len(days) < len(every):
        facts["jours_d_absence_ecartes"] = len(every) - len(days)
    # letters: a digit would be one more number of the facts (contract 2), and « p1 » is the key of a plug
    ids = [f"piste-{_letters(i).lower()}" for i in range(len(found))]
    facts["pistes"] = [{"id": t, "piece": alias[rid], **track} for t, (rid, _m, track) in zip(ids, found, strict=True)]
    return facts, {t: (rid, moment) for t, (rid, moment, _track) in zip(ids, found, strict=True)}


# ------------------------------------------------------------------ the call
def proposal_unknown_numbers(text: str, facts: dict) -> list[float]:
    """Contract 2 per proposal (#834): each text against its own track, never the numbers of another."""
    common = {k: v for k, v in facts.items() if k != "pistes"}
    own = {t["id"]: t for t in facts.get("pistes", [])}
    bad: list[float] = []
    for tid, body in split_answers(text, list(own)).items():
        bad += claude.unknown_numbers(body, {**common, "piste": own[tid]})
    return bad


PROGRAMMATION = claude.declare(
    claude.IAFunction(
        name="programmation",
        module=__name__,
        document=DOCUMENT,
        system=SYSTEM,
        intro="Pistes du mois (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans la piste dont tu parles : {bad}. Réécris les propositions en "
        "n'utilisant que les nombres de chaque piste, avec les mêmes lignes « ### id ».",
        max_tokens=4000,
        effort="medium",
        scope=proposal_unknown_numbers,
        month_usd=MONTH_USD,
    )
)


def proposals_of(store: Store, text: str, facts: dict, rooms: dict[str, tuple[str, Moment]]) -> list[dict]:
    """What the app shows: the numbers are the code's, the text Claude's, the real names put back. Three at
    most, whatever the text holds."""
    names = alias_names(store)
    real = {r["id"]: room_name(r) for r in store.meta.get("rooms", [])}
    tracks = {t["id"]: t for t in facts["pistes"]}
    out = []
    for tid, body in list(split_answers(text, list(tracks)).items())[:MAX_PROPOSALS]:
        (rid, moment), track = rooms[tid], tracks[tid]
        row = {
            "room": rid,
            "name": real[rid],
            "moment": moment.key,
            "when": f"{moment.label}, {moment.hours}",
            "from_c": track["consigne_du_moment_c"],
            "to_c": track["consigne_proposee_c"],
            "kwh": track["kwh_economises"],
            "markdown": restore_names(body, names),
        }
        if "eur_economises" in track:
            row["eur"] = track["eur_economises"]
        out.append(row)
    return out


# ------------------------------------------------------------------ the night
def meta_flag(store: Store) -> dict:
    """{"has_ia_reglages": True} once reglages-ia.enc.json holds a proposal: the app reads it only then."""
    return {"has_ia_reglages": True} if claude.stored(store, PROGRAMMATION).get("proposals") else {}


def generate(store: Store, today: date | None = None, client=None, force: bool = False) -> bool:
    """Write the proposals of the last complete month, once a month, the night after its analysis. A month
    where Claude keeps none is stored too, empty: it is not asked again. Raises what `claude.ask` raises.
    True when a proposal was stored."""
    if os.environ.get(ENV_OFF, "").strip() == "0":
        return False
    today = today or datetime.now(UTC).date()
    month = due_month(store, today)
    if month is None or not claude.due(store, PROGRAMMATION, month, force=force):
        return False
    facts, rooms = find_tracks(store, month, today)
    if facts is None:
        log.info("Réglages proposés : aucune piste ce mois-ci")
        return False
    if not claude.affordable(PROGRAMMATION):
        log.info("Réglages proposés reportés : pas assez de place sous les plafonds")
        return False
    answer = claude.ask(PROGRAMMATION, store, facts, client, period=month)
    if answer.refused:
        return False
    proposals = proposals_of(store, answer.text, facts, rooms)
    claude.store_answer(
        store,
        PROGRAMMATION,
        answer,
        period=month,
        month=facts["mois"],
        proposals=proposals,
        facts=facts,
        pseudonyms=alias_names(store),
    )
    log.info(
        "Réglages proposés : %d sur %d piste(s) (%d requête(s), %d jetons)",
        len(proposals),
        len(facts["pistes"]),
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return bool(proposals)
