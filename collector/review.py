"""#722: the heating season and the year, reviewed in one page written by Claude through the harness.

The CODE computes every number, once a period (`latest_periods`): the heating season (October to April)
from `SEASON_FIRST_DAY` on, the calendar year from January 1st, each caught up at the next collection
when missed, and a refusal of the model held for its period (#821, `claude.due`):

- the totals of the period and of the same period a year before, the heating per degree day and its
  change « à climat égal » by the app's own rule (`per_dju_change`, web/src/aggregate.ts perDjuChange,
  MIN_DJU_SPAN), the rooms not measured on both sides left out of the comparison and named
  (`unmeasured_reasons`, web/src/room-offline.ts unmeasuredReasons): both sides are held to
  web/src/__fixtures__/climat-egal.json (AGENTS.md §5);
- the detail per room under its pseudonym (kWh, mean setpoint), the water heater, the plugs and the
  Linky when present (`insights._plugs`, the rule of the monthly analysis), the estimated cost under the
  shared contract (`insights._energy_cost`);
- THREE ways to save, ranked by euros, each computed here with its hypothesis written in it: one degree
  less on the setpoint of each of the rooms that heat the most, at `SAVING_PCT_PER_C` % of its heating
  per degree (the simple rule, not a measure of this home: « proposée, à confirmer », #722).

Claude only writes the review around these numbers, ranks the three ways as given and invents none
(`unknown_numbers`, `verified`). Pseudonyms only, cost counted, text encrypted (bilan.enc.json, one entry
per period), real names put back locally. No request without heating measured in the period, at most one
review a night (`MAX_CALLS_IA`). Logs carry counts only, never a fact nor the text.
"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, timedelta

from . import claude
from .insights import (
    MONTHS,
    _energy_cost,
    _minus_year,
    _plugs,
    alias_names,
    pseudonyms,
    restore_names,
)
from .storage import Store
from .weather import degree_days, heat_on_weather

log = logging.getLogger(__name__)

# ------------------------------------------------------------------ proposed, to be confirmed (#722)
# When: the heating season runs from October 1st to April 30th (the issue's « octobre → avril »); its
# review is due from May 1st, the year's from January 1st, and a missed night is caught up at the next
# collection (the latest finished period only). Piste laissée au propriétaire: a button « rédiger
# maintenant » through `workflow_dispatch` (`python -m collector bilan --force`, not written here).
SEASON_FIRST_MONTH = 10  # October 1st
SEASON_LAST_MONTH = 4  # April 30th; the review is due from May 1st
# How the ways to save are costed: the simple rule of about 7 % of heating less per °C of setpoint less
# (ADEME), written as a hypothesis in each way. Piste laissée au propriétaire: a measure of this home by a
# regression on the degree days (its own signature), not written here (no threshold invented, AGENTS.md).
SAVING_PCT_PER_C = 7
LOWER_BY_C = 1  # « 1 °C de moins », the issue's example
MAX_TRACKS = 3  # « trois pistes »

# The app's rules (AGENTS.md §5), held to web/src/__fixtures__/climat-egal.json by both test suites.
MIN_DJU_SPAN = 50  # web/src/aggregate.ts MIN_DJU_SPAN: a span this mild is not divided by


def pct_change(now: float, before: float) -> float | None:
    """web/src/aggregate.ts pctChange: the change in %, None when `before` is not positive."""
    return (now - before) / before * 100 if before > 0 else None


def per_dju_change(now: float, now_dju: float, before: float, before_dju: float, min_dju: float = MIN_DJU_SPAN):
    """web/src/aggregate.ts perDjuChange: the change of heating kWh per degree day, in %; None when either
    span has `min_dju` degree days or fewer, or when the before has no heating."""
    if not (now_dju > min_dju and before_dju > min_dju):
        return None
    return pct_change(now / now_dju, before / before_dju)


def unmeasured_reasons(
    days: dict[str, list[str]], first: str, last: str, pfirst: str, plast: str, keep: set[str] = frozenset()
) -> dict[str, str | None]:
    """web/src/room-offline.ts unmeasuredReasons: the rooms measured on one side of the comparison and
    not on the other, each with its first reading when it was added since (else None). `days`: the days
    of each room that have a reading. The rooms of `keep` (switched off on purpose, #346) stay when they
    have an earlier year: one added since has nothing to fall from, stopped or not."""
    data_first = min((d for ds in days.values() for d in ds), default="")
    start = pfirst if pfirst > data_first else data_first
    out: dict[str, str | None] = {}
    for room, ds in days.items():
        if not ds:
            continue
        now = any(first <= d <= last for d in ds)
        prev = any(pfirst <= d <= plast for d in ds)
        if not now and not prev:
            continue
        first_read = min(ds)
        if first_read > start:
            out[room] = first_read
        elif (not now or not prev) and room not in keep:
            out[room] = None
    return out


LOST_SHARE = 0.1  # web/src/room-offline.ts LOST_SHARE: a room silent for more of a period is not compared
MIN_COMPARED_DAYS = 7  # web/src/room-offline.ts MIN_COMPARED_DAYS: fewer days in common, no comparison


def _stopped(store: Store) -> dict[str, str]:
    """The rooms switched off on purpose (#346) -> the day declared."""
    rows = store.meta.get("stopped_rooms") or []
    return {str(s.get("room")): str(s.get("from") or "") for s in rows if isinstance(s, dict)}


def not_compared(store: Store, first: str, last: str) -> tuple[set[str], frozenset[str]]:
    """What leaves the comparison of [first, last] with the same days a year before (#1024, the app's rule:
    a day without a reading is unknown, never 0). The rooms: those measured on one side only
    (`unmeasured_reasons`; a radiator switched off on purpose stays, #346) and those silent on their own for
    more than LOST_SHARE of either side. The days: those another room misses, taken out of BOTH years."""
    rooms = {r["id"] for r in store.meta.get("rooms", []) if r.get("category") != "ignore"}
    daily = {rid: set(days) for rid, days in store.daily().items() if rid in rooms and days}
    stops = _stopped(store)
    pfirst, plast = _minus_year(first), _minus_year(last)
    left = set(unmeasured_reasons({r: list(ds) for r, ds in daily.items()}, first, last, pfirst, plast, set(stops)))
    now = days_between(first, last)
    sides = (now, days_between(pfirst, plast))
    seen = {r: ds for r, ds in daily.items() if r not in left and any(d in ds for side in sides for d in side)}
    # no room to compare, or none read before the end of the earlier period (the first year of an archive):
    # no comparison, so no day is « missing »
    if not any(min(ds) <= plast for r, ds in daily.items() if r not in left) or not seen:
        return left, frozenset()
    gone: set[str] = set()
    lost: dict[str, set[str]] = {}
    for side in sides:
        nobody = {d for d in side if not any(d in ds for ds in seen.values())}
        if len(nobody) == len(side):  # nothing at all on this side: each room's own absence, not a day of outage
            nobody = set()
        for r, ds in seen.items():
            # nothing is lost from the day a room was switched off on purpose
            mine = {d for d in side if d not in ds and not ("" < stops.get(r, "") <= d)}
            if len(mine - nobody) > LOST_SHARE * len(side):
                left.add(r)
            lost.setdefault(r, set()).update(mine)
    for r, days in lost.items():
        if r not in left:
            gone |= days
    # February 29th has no pair: lost, it goes alone, and it never takes the 28th
    pairs = [(d, p) if (p := _minus_year(d))[5:] == d[5:] else (d,) for d in now]
    return left, frozenset({x for pair in pairs if gone & set(pair) for x in pair} | (gone & set(sides[1])))


STOPPED_FACT = "radiateurs_arretes_volontairement"


def stopped_facts(store: Store, first: str, last: str) -> dict:
    """#1030: the radiators switched off on purpose between the start of the period a year before and `last`:
    their fall is real (#346) and its cause is known, so the facts say it. The pseudonym and the day only:
    neither the reason (« pièce inoccupée ») nor the free text of the home leaves for the AI."""
    alias, _modules = pseudonyms(store)
    since = _minus_year(first)
    rows = sorted((d, alias[r]) for r, d in _stopped(store).items() if r in alias and since < d <= last)
    return {STOPPED_FACT: [{"piece": room, "depuis": f"le {_long(d)}"} for d, room in rows]} if rows else {}


def days_between(first: str, last: str) -> list[str]:
    a, b = date.fromisoformat(first), date.fromisoformat(last)
    return [(a + timedelta(days=i)).isoformat() for i in range((b - a).days + 1)]


# The three headings the review asks, in order: the prompt and the demo's example text (demo.review_notes)
# write them from here, one place (AGENTS.md §5, #834).
HEADINGS = ("En bref", "Pièce par pièce", "Les pistes pour la saison prochaine")

SYSTEM = (
    """Tu rédiges pour un foyer français, en français simple, le bilan d'un hiver (d'octobre à avril) ou \
d'une année de consommation d'électricité. Les données (en JSON) sont calculées par l'application ; tu \
ne fais que les commenter.

Règles impératives :
- Une page au plus : 250 mots, en Markdown, avec trois intertitres de niveau 3 : """
    + ", ".join(f"« {h} »" for h in HEADINGS)
    + """.
- N'utilise QUE les chiffres présents dans les données. N'invente, n'extrapole et ne recalcule aucun \
chiffre ; tu peux arrondir un chiffre fourni à l'entier.
- « evolution_a_climat_egal_pct » corrige la rigueur de l'hiver (degrés-jours) : c'est le chiffre qui \
dit si le logement a vraiment consommé plus ou moins. Les pièces de « pieces_hors_comparaison » \
n'ont pas été mesurées sur les deux périodes : ne les compare pas. « jours_hors_comparaison » : jours \
sans relevé, retirés des deux périodes ; dis-le en une phrase.
- « radiateurs_arretes_volontairement » : radiateurs que le foyer a arrêtés exprès, avec la date. Leur \
baisse vient de là, pas d'un effort ni d'une panne : dis-le.
- Les pistes sont celles de « pistes » (trois au plus), dans l'ordre de leur rang ; reprends \
pour chacune ses kWh, et ses euros quand ils sont donnés, et dis que c'est une estimation par la règle indiquée dans \
« hypothese », pas une mesure. N'en propose pas d'autre.
- Les coûts sont des estimations au contrat du foyer, abonnement exclu : dis « environ ».
- Les pièces et les prises sont désignées par des pseudonymes (« Pièce A », « prise 1 ») : reprends-les \
tels quels, sans deviner de quoi il s'agit."""
)

_REWRITE = (
    "Ces nombres ne figurent pas dans les données : {bad}. Réécris le bilan en n'utilisant que les chiffres fournis."
)
# Two functions, one document: each keeps its own refusal for its own period (#821, one per function).
SEASON_REVIEW = claude.declare(
    claude.IAFunction(
        name="bilan-saison",
        module=__name__,
        document="bilan",
        system=SYSTEM,
        intro="Données de l’hiver, d’octobre à avril (JSON) :\n",
        rewrite=_REWRITE,
        max_tokens=4000,
        effort="medium",
    )
)
YEAR_REVIEW = claude.declare(
    claude.IAFunction(
        name="bilan-annee",
        module=__name__,
        document="bilan",
        system=SYSTEM,
        intro="Données de l'année (JSON) :\n",
        rewrite=_REWRITE,
        max_tokens=4000,
        effort="medium",
    )
)


# ------------------------------------------------------------------ periods
def season_key(end_year: int) -> str:
    return f"saison-{end_year - 1}-{end_year}"


def year_key(year: int) -> str:
    return f"annee-{year}"


def bounds(key: str) -> tuple[str, str]:
    """(first, last) day of a period key."""
    if key.startswith("saison-"):
        end = int(key[-4:])
        last_day = 30 if SEASON_LAST_MONTH in (4, 6, 9, 11) else 31
        return f"{end - 1}-{SEASON_FIRST_MONTH:02d}-01", f"{end}-{SEASON_LAST_MONTH:02d}-{last_day:02d}"
    y = int(key[-4:])
    return f"{y}-01-01", f"{y}-12-31"


def label(key: str) -> str:
    if key.startswith("saison-"):
        return f"hiver {key[7:11]}-{key[12:16]}, d’octobre à avril"
    return f"année {key[-4:]}"


def latest_periods(today: date) -> list[tuple[claude.IAFunction, str]]:
    """The latest finished season and the latest finished year, the season first."""
    end = today.year if today.month > SEASON_LAST_MONTH else today.year - 1
    return [(SEASON_REVIEW, season_key(end)), (YEAR_REVIEW, year_key(today.year - 1))]


def _long(day: str) -> str:
    d = int(day[8:10])
    return f"{'1er' if d == 1 else d} {MONTHS[int(day[5:7]) - 1]} {day[:4]}"


# ------------------------------------------------------------------ one way to save (also #727)
def saving_hypothesis(priced: bool) -> str:
    """The hypothesis written in every way to save: the simple rule, never a measure of this home."""
    return (
        f"règle simple : environ {SAVING_PCT_PER_C} % de chauffage en moins par degré de consigne en moins, "
        "sur la consommation de la pièce pendant la période ; non mesurée sur ce logement"
        + (" ; euros au prix moyen du kWh de la période, abonnement exclu" if priced else "")
    )


def saving_track(alias: str, kwh: float, setpoint: float | None, price: float | None) -> dict:
    """`LOWER_BY_C` °C less on the setpoint of the room `alias` (pseudonym) that heated `kwh` in the period,
    at `SAVING_PCT_PER_C` % per degree; euros at `price` (€/kWh) when known. One rule for the review's
    three ways and the answer « Que changer en premier ? » (#727, AGENTS.md §5)."""
    saved = kwh * SAVING_PCT_PER_C / 100 * LOWER_BY_C
    track: dict = {"piste": f"{LOWER_BY_C} °C de moins sur la consigne de {alias}"}
    if setpoint is not None:
        track["consigne_moyenne_c"] = setpoint
        track["consigne_proposee_c"] = round(setpoint - LOWER_BY_C, 1)
    track["kwh_economises"] = round(saved)
    if price is not None:
        track["eur_economises"] = round(saved * price)
    return track


# ------------------------------------------------------------------ the facts
def review_facts(store: Store, key: str) -> dict | None:
    """Every number the review may use, pseudonyms only; None without heating measured in the period
    (no request). The window is cut at the first day of data, the same days a year before (yoyWindow)."""
    meta = store.meta
    rooms = {r["id"]: r for r in meta.get("rooms", []) if r.get("category") != "ignore"}
    room_alias, _modules = pseudonyms(store)
    first, last = bounds(key)
    data_first = store.first_day() or last
    if data_first > first:
        first = data_first
    if first > last:
        return None
    pfirst, plast = _minus_year(first), _minus_year(last)
    daily = {rid: days for rid, days in store.daily().items() if rid in rooms}

    def kwh(rid: str, a: str, b: str) -> float:
        return sum(wh for d, wh in daily.get(rid, {}).items() if a <= d <= b) / 1000

    now = {rid: kwh(rid, first, last) for rid in rooms}
    heat = {rid: v for rid, v in now.items() if rooms[rid]["category"] == "heating"}
    if not sum(heat.values()):
        return None
    r1 = lambda v: round(v, 1)  # noqa: E731
    cut = first != bounds(key)[0]
    facts: dict = {
        "bilan": label(key),
        "periode": f"du {_long(first)} au {_long(last)}" + (" (début des données)" if cut else ""),
        "periode_precedente": f"du {_long(pfirst)} au {_long(plast)}",
        "total_kwh": r1(sum(now.values())),
        "chauffage_kwh": r1(sum(heat.values())),
    }
    water = [rid for rid in rooms if rooms[rid]["category"] == "water_heater"]
    if water and any(now[r] for r in water):
        facts["chauffe_eau_kwh"] = r1(sum(now[r] for r in water))

    # « à climat égal »: the rooms measured on both sides only, by the app's rules
    left_out, skip = not_compared(store, first, last)
    keep = set(_stopped(store))
    both = [rid for rid in rooms if rid not in left_out]
    gone = sum(1 for d in skip if d >= first)
    # #1024: the days without a reading leave both sides, their degree days too
    daily = {rid: {d: wh for d, wh in days.items() if d not in skip} for rid, days in daily.items()}
    cmp_now = sum(kwh(r, first, last) for r in both)
    cmp_prev = sum(kwh(r, pfirst, plast) for r in both)
    if cmp_prev > 0 and len(days_between(first, last)) - gone >= MIN_COMPARED_DAYS:
        cmp: dict = {"total_kwh": r1(cmp_now), "total_kwh_periode_precedente": r1(cmp_prev)}
        cmp["evolution_pct"] = round(pct_change(cmp_now, cmp_prev))
        h_now = sum(kwh(r, first, last) for r in both if rooms[r]["category"] == "heating")
        h_prev = sum(kwh(r, pfirst, plast) for r in both if rooms[r]["category"] == "heating")
        cmp["chauffage_kwh"], cmp["chauffage_kwh_periode_precedente"] = r1(h_now), r1(h_prev)
        weather = {d: w for d, w in store.doc("weather").get("outdoor", {}).items() if d not in skip}

        def dju(a: str, b: str) -> float:
            return sum(degree_days(w[0], w[1]) for d, w in weather.items() if a <= d <= b and w)

        d_now, d_prev = dju(first, last), dju(pfirst, plast)
        heating = [r for r in both if rooms[r]["category"] == "heating"]
        w_now = heat_on_weather(daily, heating, weather, first, last)
        w_prev = heat_on_weather(daily, heating, weather, pfirst, plast)
        change = per_dju_change(w_now, d_now, w_prev, d_prev)
        if change is not None:
            cmp["dju"], cmp["dju_periode_precedente"] = round(d_now), round(d_prev)
            cmp["chauffage_kwh_par_dju"] = round(w_now / d_now, 2)
            cmp["chauffage_kwh_par_dju_periode_precedente"] = round(w_prev / d_prev, 2)
            cmp["evolution_a_climat_egal_pct"] = round(change)
        if left_out:
            cmp["pieces_hors_comparaison"] = sorted(room_alias[r] for r in left_out if r in room_alias)
        if gone:
            cmp["jours_hors_comparaison"] = gone
        cmp.update(stopped_facts(store, first, last))
        facts["comparaison"] = cmp

    # the rooms, the most consuming first, with their mean setpoint over the period
    temps = store.section("temps")

    def setpoint(rid: str) -> float | None:
        sp = [v[1] for d, v in temps.get(rid, {}).items() if first <= d <= last and v and v[1] is not None]
        return round(sum(sp) / len(sp), 1) if sp else None

    pieces = []
    for rid in sorted(rooms, key=lambda r: -now[r]):
        if not now[rid]:
            continue
        row: dict = {
            "piece": room_alias[rid],
            "usage": "chauffe-eau" if rooms[rid]["category"] == "water_heater" else "chauffage",
            "kwh": r1(now[rid]),
        }
        sp = setpoint(rid) if rooms[rid]["category"] == "heating" else None
        if sp is not None:
            row["consigne_moyenne_c"] = sp
        pieces.append(row)
    facts["pieces"] = pieces

    # cost under the shared contract (S-12.1): the energy only, as the monthly analysis
    contract = meta.get("contract")
    cost = _energy_cost(store, rooms, contract, first, last) if contract else None
    if cost is not None:
        facts["cout_energie_estime_eur"] = round(cost)
    # plugs and Linky, when present (the monthly analysis's rules)
    linky = {d: v for d, v in store.doc("linky").get("daily", {}).items() if first <= d <= last}
    if linky:
        facts["logement_total_kwh_linky"] = r1(sum(linky.values()) / 1000)
        facts["jours_mesures_linky"] = len(linky)
    plugs = _plugs(store, first, last, pfirst, plast, linky)
    if plugs:
        plugs["jours_de_la_periode"] = plugs.pop("jours_du_mois")
        facts["prises"] = plugs

    # three ways to save, computed here: one degree less in the rooms that heat the most
    price = cost / sum(now.values()) if cost is not None and sum(now.values()) else None
    tracks = []
    # one average price for every room: ranked by kWh saved is ranked by euros saved
    for rid in sorted(heat, key=lambda r: -heat[r]):
        # a radiator switched off on purpose (#346, A8) is no setpoint to lower
        if not heat[rid] or rid in keep or len(tracks) == MAX_TRACKS:
            continue
        tracks.append(saving_track(room_alias[rid], heat[rid], setpoint(rid), price))
    for i, t in enumerate(tracks):
        t["rang"] = i + 1
        t["hypothese"] = saving_hypothesis(price is not None)
    facts["pistes"] = tracks
    return facts


# ------------------------------------------------------------------ the night
def meta_flag(store: Store) -> dict:
    """{"has_bilan": True} once bilan.enc.json holds a text: the app reads the document only then."""
    entries = store.doc(SEASON_REVIEW.document).get(claude.ENTRIES, {})
    return {"has_bilan": True} if any(isinstance(e, dict) and e.get("markdown") for e in entries.values()) else {}


def generate(store: Store, today: date | None = None, client=None, force: bool = False) -> bool:
    """Write the review of the latest finished season, or else of the latest finished year: at most one a
    night (the cap), each once (a refusal holds for its period too, #821); no request without heating
    measured. `force` asks all the same. Raises what `claude.ask` raises. True when a text was stored."""
    today = today or datetime.now(UTC).date()
    for fn, key in latest_periods(today):
        if not claude.due(store, fn, key, entry=key, force=force):
            continue
        facts = review_facts(store, key)
        if facts is None:
            continue
        names = alias_names(store)
        # each declared function named at its call (the structural guard of tests/test_claude.py)
        if fn is SEASON_REVIEW:
            answer = claude.ask(SEASON_REVIEW, store, facts, client, period=key)
        else:
            answer = claude.ask(YEAR_REVIEW, store, facts, client, period=key)
        if answer.refused:
            return False
        claude.store_answer(
            store,
            fn,
            answer,
            entry=key,
            period=key,
            markdown=restore_names(answer.text, names),
            facts=facts,
            pseudonyms=names,
        )
        log.info(
            "Bilan rédigé (%d requête(s), %d jetons)",
            answer.usage["requests"],
            answer.usage["input_tokens"] + answer.usage["output_tokens"],
        )
        return True
    return False
