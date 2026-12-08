"""#721: the appliances commented once a month, written by Claude through the harness (collector/claude.py).

The CODE computes every number, from the Meross plugs the monthly analysis reads (`insights.plug_series`,
the rule of #717: a day without reading absent, never 0, D105–D109). Only the Meross plugs (#817 M1,
`APPLIANCE_DOCS`): the app's « Électroménager » is theirs (D105 b, web/src/views/meter.ts shows it only
with `has_meross`), so a home with Shelly plugs alone would pay for a comment it cannot see:

- the washing machine and the dryer: days of operation (a Meross plug gives ONE reading a
  day, so a « cycle » here is a day of operation, `RUN_DAY_MIN_WH` at least, and the screen says so),
  kWh per day of operation, their estimated cost under the household's contract (S-12.1, each kWh at
  the « flat » price of its day, 16 h peak and 8 h off-peak, the rule of D124 and of the app's
  `flatPrice`), and, when the contract has off-peak hours, what moving every one of those kWh to
  off-peak would have saved (the hypothesis is written in the facts);
- the fridge or freezer: kWh per day over the last `COLD_RECENT_DAYS` days of the month against the
  `COLD_REFERENCE_DAYS` before, the outdoor temperature of both windows, and whether the rise passes
  `COLD_DRIFT_PCT` while the recent window was not warmer by more than `COLD_WARMER_MAX_C`.

Claude only writes three to five sentences and at most two pieces of advice around them, with the
guarantees of the harness: pseudonyms (« prise 1 »), every number of the text checked against the facts,
refusal kept out, cost counted, encrypted text (electromenager.enc.json), real names put back locally.

The type of an appliance (« lave-linge ») is read from the plug's name with fixed words; only that
generic word is sent, never the name, while `SEND_KIND` is True. Every threshold below is « proposée, à
confirmer » by the owner (#721); none changes a stored number, only what is computed for this comment.
No request without a recognised appliance measured in the month, none twice for the same month (nor
after a refusal of the model, #821). Logs
carry counts only, never a fact nor the text.
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, date, datetime, timedelta

from . import claude
from .insights import (
    MONTHS,
    _fold,
    _month_bounds,
    _plug_days,
    _price_at,
    alias_names,
    plug_pseudonyms,
    plug_series,
    restore_names,
)
from .storage import Store

log = logging.getLogger(__name__)

# ------------------------------------------------------------------ proposed, to be confirmed (#721)
# A day of operation of a washing machine or a dryer: at least 100 Wh on the plug that day. A machine
# left on standby draws a few Wh a day (1 to 3 Wh in the demo); one cycle, from about 300 Wh (a cold
# wash) to several kWh (a dryer). Pistes écartées: any measured day (counts the standby days), 500 Wh
# (misses the cold washes).
RUN_DAY_MIN_WH = 100.0
# The fridge drift, the issue's own proposal: +15 % over the last 30 days against the 90 days before…
COLD_RECENT_DAYS = 30
COLD_REFERENCE_DAYS = 90
COLD_DRIFT_PCT = 15
# … « à climat comparable »: a fridge works harder in a warmer room, so a rise is only called a drift
# when the recent days were not warmer outside by more than 2 °C (a colder month that consumes more is
# a drift all the more). Pistes écartées: the indoor temperature (no plug is tied to a room), a
# correction per degree (no measured coefficient to base it on, AGENTS.md: no invented threshold).
COLD_WARMER_MAX_C = 2.0
# Enough measured days on each side to say anything: two thirds of the recent window, a whole month of
# reference (the plug may be younger than 120 days).
COLD_MIN_RECENT_DAYS = 20
COLD_MIN_REFERENCE_DAYS = 30
# Send the generic type of the appliance (« lave-linge ») with its pseudonym: it makes the advice
# relevant and is not personal (the issue's question; « prise 1 » alone otherwise).
SEND_KIND = True
# The plugs commented (#817 M1): the Meross ones only, the plugs of the app's « Électroménager » (D105 b,
# shown only with `has_meross`). Piste laissée au propriétaire: show the card without `has_meross` and
# comment the Shelly plugs too (add "shelly" here).
APPLIANCE_DOCS = ("meross",)

# The fixed words of the types (also `labels` of the function: a plug named « lave-linge » is not
# found in them by the name check). Read on the plug's name, lower case without accents, on whole words
# (#817 B1: « Dishwasher » is not a washing machine, « Hair dryer » not a clothes dryer).
WASHER = "lave-linge"
DRYER = "sèche-linge"
COLD = "réfrigérateur ou congélateur"
KINDS = (
    (WASHER, re.compile(r"\b(?:lave[- ]?linge|machine a laver|washing machine|washer)\b")),
    (DRYER, re.compile(r"\b(?:seche[- ]?linge|sechoir|(?<!hair )(?<!hair-)(?<!blow )dryer)\b")),
    (COLD, re.compile(r"frigo|refrigerateur|congelateur|fridge|freezer")),
)
CYCLE_KINDS = (WASHER, DRYER)


def appliance_kind(name: str) -> str | None:
    """The type read on a plug's name, the first that matches (« Lave-linge séchant » is a washing
    machine), None when no fixed word is in it."""
    folded = _fold(name or "")
    return next((kind for kind, pattern in KINDS if pattern.search(folded)), None)


SYSTEM = """Tu commentes chaque mois, pour un foyer français et en français simple, l'électroménager \
mesuré par des prises connectées. Les données (en JSON) sont calculées par l'application ; tu ne fais \
que les commenter.

Règles impératives :
- 3 à 5 phrases, puis au plus 2 conseils, chacun relié à un chiffre fourni ; 120 mots au plus, sans \
titre, sans formule de politesse.
- N'utilise QUE les chiffres présents dans les données. N'invente, n'extrapole et ne recalcule aucun \
chiffre ; tu peux arrondir un chiffre fourni à l'entier.
- Une prise ne donne qu'un relevé par jour : un « jour de fonctionnement » n'est pas un cycle compté, \
dis « jour de fonctionnement ». Un jour sans relevé est inconnu, pas nul.
- Les coûts sont des estimations au contrat du foyer (prix « à plat » de la journée, abonnement exclu) : \
dis « environ ». L'économie en heures creuses est une hypothèse (tout le cycle en heures creuses), pas \
une promesse.
- Pour le froid, « derive_au_dela_du_seuil » dit si la hausse dépasse le seuil à climat comparable ; \
une hausse par temps plus chaud n'est pas une dérive. Ne parle de panne qu'au conditionnel.
- Les appareils sont désignés par des pseudonymes (« prise 1 ») et parfois par leur type : \
reprends-les tels quels, sans deviner de quoi il s'agit."""

APPLIANCE_NOTE = claude.declare(
    claude.IAFunction(
        name="electromenager",
        module=__name__,
        document="electromenager",
        system=SYSTEM,
        intro="Données du mois (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans les données : {bad}. Réécris le commentaire en "
        "n'utilisant que les chiffres fournis.",
        max_tokens=2000,
        effort="low",
        labels=(COLD, WASHER, DRYER),
    )
)


def _flat(price: tuple[float, float, float]) -> float:
    """€/kWh of a day spread evenly over 16 h peak and 8 h off-peak (D124, web/src/pricing.ts flatPrice)."""
    _fixed, hc, hp = price
    return (16 * hp + 8 * hc) / 24


def _day(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def _mean_outdoor(weather: dict, a: str, b: str) -> float | None:
    vals = [w[2] for d, w in weather.items() if a <= d <= b and w and w[2] is not None]
    return round(sum(vals) / len(vals), 1) if vals else None


def _cycles(store: Store, doc: str, key: str, first: str, last: str, contract: list | None) -> dict | None:
    days = _plug_days(store, doc, key, first, last)
    if not days:
        return None
    run = {d: wh for d, wh in days.items() if wh >= RUN_DAY_MIN_WH}
    row: dict = {
        "jours_mesures": len(days),
        "kwh_mois": round(sum(days.values()) / 1000, 1),
        "jours_de_fonctionnement": len(run),
    }
    if not run:
        return row
    kwh = sum(run.values()) / 1000
    row["kwh_jours_de_fonctionnement"] = round(kwh, 1)
    row["kwh_par_jour_de_fonctionnement"] = round(kwh / len(run), 2)
    found = {d: _price_at(contract, d) for d in run} if contract else {}
    prices = {d: p for d, p in found.items() if p}
    if prices and len(prices) == len(run):  # a day without a known price: no cost rather than a part of it
        cost = sum(wh / 1000 * _flat(prices[d]) for d, wh in run.items())
        row["cout_estime_eur"] = round(cost, 2)
        row["cout_par_jour_de_fonctionnement_eur"] = round(cost / len(run), 2)
        if any(p[1] != p[2] for p in prices.values()):
            saved = sum(wh / 1000 * (_flat(prices[d]) - prices[d][1]) for d, wh in run.items())
            row["economie_si_tout_en_heures_creuses_eur"] = round(saved, 2)
    return row


def _cold(store: Store, doc: str, key: str, last: str, weather: dict) -> dict | None:
    a = _day(last, 1 - COLD_RECENT_DAYS)
    ra, rb = _day(a, -COLD_REFERENCE_DAYS), _day(a, -1)
    recent = _plug_days(store, doc, key, a, last)
    ref = _plug_days(store, doc, key, ra, rb)
    if not recent:
        return None
    m = sum(recent.values()) / len(recent) / 1000
    row: dict = {
        "kwh_par_jour_30_derniers_jours": round(m, 2),
        "jours_mesures_30_derniers_jours": len(recent),
        "jours_mesures_90_jours_precedents": len(ref),
    }
    if len(recent) < COLD_MIN_RECENT_DAYS or len(ref) < COLD_MIN_REFERENCE_DAYS:
        row["tendance"] = "non jugée : trop peu de jours mesurés"
        return row
    mref = sum(ref.values()) / len(ref) / 1000
    row["kwh_par_jour_90_jours_precedents"] = round(mref, 2)
    if mref <= 0:  # #817 B2: no percentage of nothing, and the temperature is not what is missing
        row["tendance"] = "non jugée : aucune consommation de référence"
        return row
    pct = round((m / mref - 1) * 100)
    row["evolution_pct"] = pct
    t_recent, t_ref = _mean_outdoor(weather, a, last), _mean_outdoor(weather, ra, rb)
    if t_recent is None or t_ref is None:
        row["tendance"] = "non jugée : température extérieure inconnue"
        return row
    row["temperature_exterieure_30_derniers_jours"] = t_recent
    row["temperature_exterieure_90_jours_precedents"] = t_ref
    row["derive_au_dela_du_seuil"] = pct >= COLD_DRIFT_PCT and t_recent - t_ref <= COLD_WARMER_MAX_C
    return row


def appliance_facts(store: Store, month: str) -> dict | None:
    """Every number the text may use, pseudonyms (and generic types) only; None when no recognised
    appliance was measured in `month` (no request)."""
    first, last = _month_bounds(month)
    alias = plug_pseudonyms(store)
    contract = store.meta.get("contract") or None
    weather = store.doc("weather").get("outdoor", {})
    cycles: list[dict] = []
    cold: list[dict] = []
    for doc, key, plug in plug_series(store):
        if doc not in APPLIANCE_DOCS:
            continue
        kind = appliance_kind(str(plug.get("name") or ""))
        if kind is None:
            continue
        row = (
            _cycles(store, doc, key, first, last, contract)
            if kind in CYCLE_KINDS
            else _cold(store, doc, key, last, weather)
        )
        if row is None:
            continue
        head = {"appareil": alias[(doc, key)], **({"type": kind} if SEND_KIND else {})}
        (cycles if kind in CYCLE_KINDS else cold).append({**head, **row})
    if not cycles and not cold:
        return None
    days = (date.fromisoformat(last) - date.fromisoformat(first)).days + 1
    facts: dict = {"mois": f"{MONTHS[int(month[5:7]) - 1]} {month[:4]}", "jours_du_mois": days}
    if cycles:
        # the definition said by the card too (web/src/appliance-note.ts runDayText): one place
        kwh = f"{RUN_DAY_MIN_WH / 1000:g}".replace(".", ",")
        facts["jour_de_fonctionnement"] = (
            f"un jour où la prise a mesuré au moins {kwh} kWh ; il peut compter plusieurs cycles"
        )
        # the same threshold in Wh (#817 M2): a text saying « 100 Wh » quotes a number of the facts
        facts["seuil_jour_de_fonctionnement_wh"] = round(RUN_DAY_MIN_WH)
        facts["appareils_a_cycles"] = cycles
        p = _price_at(contract, last) if contract else None
        if p:
            facts["hypothese_cout"] = (
                "chaque kWh au prix à plat de sa journée (16 h pleines, 8 h creuses), abonnement exclu"
            )
            if p[1] != p[2]:
                facts["prix_kwh_heures_creuses_eur"] = round(p[1], 4)
                facts["prix_kwh_heures_pleines_eur"] = round(p[2], 4)
                facts["hypothese_heures_creuses"] = "tous les kWh des jours de fonctionnement en heures creuses"
            else:
                facts["prix_kwh_eur"] = round(p[1], 4)
    if cold:
        facts["seuil_derive_pct"] = COLD_DRIFT_PCT
        # the two windows (#817 M2): « les 90 jours d'avant » quotes a number of the facts even when
        # fewer days were measured (the 30 and 90 of the keys are not numbers for `unknown_numbers`)
        facts["jours_recents"] = COLD_RECENT_DAYS
        facts["jours_de_reference"] = COLD_REFERENCE_DAYS
        facts["ecart_de_temperature_admis"] = COLD_WARMER_MAX_C
        facts["froid"] = cold
    return facts


def last_month(today: date) -> str:
    return (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")


def meta_flag(store: Store) -> dict:
    """{"has_appliance_note": True} once electromenager.enc.json holds a text: the app reads the
    document only then (the night's collection and the fixtures, one rule)."""
    return {"has_appliance_note": True} if claude.stored(store, APPLIANCE_NOTE).get("markdown") else {}


def generate(store: Store, today: date | None = None, client=None, force: bool = False) -> bool:
    """Comment the appliances of the last complete month, once per month (a refusal of the model holds
    for the month too, #821); no request without a recognised appliance measured. Raises what
    `claude.ask` raises. True when a text was stored."""
    month = last_month(today or datetime.now(UTC).date())
    if not claude.due(store, APPLIANCE_NOTE, month, force=force):  # written, or refused (#821)
        return False
    facts = appliance_facts(store, month)
    if facts is None:
        return False
    names = alias_names(store)
    answer = claude.ask(APPLIANCE_NOTE, store, facts, client, period=month)
    if answer.refused:
        return False
    claude.store_answer(
        store,
        APPLIANCE_NOTE,
        answer,
        period=month,
        markdown=restore_names(answer.text, names),
        facts=facts,
        pseudonyms=names,
    )
    log.info(
        "Électroménager commenté (%d requête(s), %d jetons)",
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return True
