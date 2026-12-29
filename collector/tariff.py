"""#794: what a new tariff changes for this home, written once per change by Claude through the harness.

A change is a new period of the shared contract (another offer, another power, `meta.contract`) or new
off-peak ranges « à compter du » a day (`meta.offpeak`, collector/offpeak.py). The latest one is explained
when its day is still to come or at most `RECENT_DAYS` old: before it costs anything, when it was typed in
time. One text per change, none on an ordinary night.

The CODE computes every number: the last twelve months before the change (up to its eve once it is in force:
the days after it already hold the new habits, #1214) are priced twice, with the tariff before the change and
with the one after it, on the same kWh and AT THE SAME PRICE LIST (the one in force on the last day of
data), so that the difference is the change alone and never a rise of the prices.

- The radiators and the water heater: their hourly readings, each hour under the ranges of its season, split
  between its two half hours as those were read (evenly without them, #1217).
- The rest of the home (Linky minus them): spread evenly over the day, the app's own assumption
  (web/src/analysis.ts `daySplits`): its off-peak share only moves with the number of off-peak hours.
- The ranges before: those typed for a season, else those read in the half hours of the radiators (where
  the meter put the energy), else those typed for the whole year. Unknown: nothing is written.
- The habits are supposed unchanged. The water heater is the exception worth saying: what it would cost in
  peak hours if it kept its old hours is a fact of its own.

Claude writes around the numbers, with the guarantees of the harness: pseudonyms, every number checked,
refusal kept out, cost counted, encrypted text (tarif.enc.json). No date in digits nor hour is sent: the
ranges are told as a number of hours at night and in the day. `EXPLICATION_TARIF=0` stops it. Logs carry
counts only.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from . import claude
from .appliances import CYCLE_KINDS, appliance_kind
from .insights import _long_day, _offer_rows, alias_names, plug_pseudonyms, plug_series, restore_names, rooms_due
from .model import WATER_HEATER
from .offpeak import SEASONS, group_on, season_of, slot_shares
from .room30 import SLOTS, doc_name, unpack
from .storage import Store

log = logging.getLogger(__name__)

ENV_OFF = "EXPLICATION_TARIF"  # "0" stops the text
MONTH_USD = 0.30  # its own monthly budget, as the week note's: a dozen texts, far more than the changes
HPHC = "edf-trv-hphc"
OFFER_NAMES = {HPHC: "heures pleines / heures creuses", "edf-trv-base": "prix unique (Base)"}
SEASON_NAMES = {"summer": "été", "winter": "hiver"}

# Proposed: a change older than two months has shown on a bill already.
RECENT_DAYS = 60  # web/src/tariff-note.ts EXPLAINED_DAYS, held by tariff-note.test.ts
YEAR = 365
# Proposed: under 300 priced days a season weighs too little to call the total « a year ».
MIN_DAYS = 300  # web/src/tariff-note.ts PRICED_MIN_DAYS, held by tariff-note.test.ts
# The hourly readings of a day must hold at least this share of its daily total, room by room.
HOURLY_MIN_SHARE = 0.9
# Days of half hours read before the change to know the old ranges, then the whole year if they leave a
# half hour without any energy.
READ_DAYS = 45
# A half hour is off-peak (or peak) when at least this share of its energy says so (web/src/offpeak.ts
# CLEAR); in between, a bound falls inside it and the share itself is kept.
CLEAR = 0.8
# Bounds that fall inside a half hour: at most two per range, three ranges. More undecided half hours than
# that are two placements mixed, not a range.
MAX_UNDECIDED = 6
NIGHT = [i >= 44 or i < 16 for i in range(SLOTS)]  # 22:00 → 08:00, the rest is « en journée »

SYSTEM = """Tu expliques à un foyer français, en français simple, ce que change pour lui un nouveau tarif \
d'électricité. Les données (en JSON) sont calculées par l'application sur les 12 derniers mois d'avant le \
changement : le même usage, compté avec l'ancien tarif puis avec le nouveau, aux mêmes prix officiels.

Règles impératives :
- 90 mots au plus, en deux courts paragraphes, sans titre, sans liste, sans formule de politesse.
- Premier paragraphe : ce que le changement coûte ou fait économiser sur un an, et pourquoi (kWh qui \
passent d'heures creuses en heures pleines ou l'inverse, abonnement, prix du kWh).
- Second paragraphe : ce qu'il faut recaler, seulement si les données le montrent : le chauffe-eau, et \
les appareils de « appareils_a_lancer_en_heures_creuses ». Sinon, dis qu'il n'y a rien à faire.
- N'utilise QUE les chiffres présents dans les données. N'en calcule et n'en invente aucun ; tu peux \
arrondir à l'entier.
- Les euros sont des estimations : dis « environ ». Un « ecart_eur » positif est une dépense en plus, \
négatif une économie. Un écart de quelques euros par an est négligeable : dis-le.
- « chauffe_eau » : le calcul suppose qu'il garde ses heures d'avant. S'il est commandé par le compteur \
(contacteur heures creuses), il suit seul ; s'il a sa propre programmation, il faut la changer. Tu ne sais \
pas lequel des deux s'applique : dis les deux.
- « jours_comptes » : quand il en manque, dis que le total ne porte pas sur une année entière.
- « deja_en_vigueur » : faux, le changement est à venir, parle au futur ; vrai, l'année comptée s'arrête à la \
veille du changement, ne l'appelle pas « vos 12 derniers mois ».
- « perimetre » dit ce qui est compté ; si ce n'est pas tout le logement, dis-le.
- Ne conseille pas de changer d'offre. Les heures exactes sont affichées par l'application, pas dans les données.
- Les prises ont des pseudonymes (« prise 1 ») : reprends-les tels quels."""

TARIFF_NOTE = claude.declare(
    claude.IAFunction(
        name="tarif",
        module=__name__,
        document="tarif",
        system=SYSTEM,
        intro="Le changement de tarif et ses effets (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans les données : {bad}. Réécris le texte en "
        "n'utilisant que les chiffres fournis.",
        max_tokens=4000,
        effort="low",
        month_usd=MONTH_USD,
        # words of the facts a plug may be named after (« lave-linge »): never a name here
        labels=(*CYCLE_KINDS, *SEASON_NAMES.values()),
    )
)


# ------------------------------------------------------------------ the change
@dataclass(frozen=True)
class Change:
    """The tariff before and from `day` on: the period of the contract, and what was typed."""

    day: str
    before: dict  # {offer, kva}
    after: dict
    typed: tuple[dict, ...]
    ranges_moved: bool

    @property
    def period(self) -> str:
        """The key of its text: the same change typed again is not paid twice, a corrected one is."""
        return self._key(self.typed)

    @property
    def subject(self) -> str:
        """What its text is about: the ranges count only when they moved that day, never the older ones."""
        return self._key([r for r in self.typed if self.ranges_moved and r.get("since") == self.day])

    def _key(self, ranges: Sequence[dict]) -> str:
        said = json.dumps([self.before, self.after, ranges], sort_keys=True)
        return f"{self.day}-{hashlib.sha256(said.encode()).hexdigest()[:10]}"


def _day_before(day: str) -> str:
    return (date.fromisoformat(day) - timedelta(days=1)).isoformat()


def _last_before(store: Store, day: str) -> str:
    """The last day of data under the tariff before `day`: its eve, or the last reading for a change to come."""
    return min(_day_before(day), store.last_day())


def _contract_on(contract: list[dict], day: str) -> dict:
    found = contract[0]
    for p in contract:
        if p["from"] <= day:
            found = p
    return {"offer": found["offer"], "kva": found["kva"]}


def _range_order(r: dict) -> tuple:
    return r.get("since") or "", r["from"], r["to"], r.get("season") or ""


def change_on(store: Store, day: str) -> Change | None:
    """The change of tariff that starts on `day`, as the contract and the typed ranges tell it now; None when
    nothing changes that day. Ranges that start later are not part of it."""
    contract, typed = store.meta.get("contract"), store.meta.get("offpeak") or []
    if not contract:
        return None
    before, after = _contract_on(contract, _day_before(day)), _contract_on(contract, day)
    moved = any(r.get("since") == day for r in typed) and after["offer"] == HPHC
    if before == after and not moved:
        return None
    # in one order: the same ranges typed in another one are the same change, not paid twice (#1218)
    known = sorted((r for r in typed if (r.get("since") or "") <= day), key=_range_order)
    return Change(day, before, after, tuple(known), moved)


def latest_change(store: Store) -> Change | None:
    """The last change of tariff, None without one that is recent or to come. A later date that changes
    nothing (ranges typed under a single-price offer) does not hide the change before it."""
    contract, typed = store.meta.get("contract"), store.meta.get("offpeak") or []
    last = store.last_day()
    if not contract or not last:
        return None
    starts = {r["since"] for r in typed if r.get("since")}
    oldest = (date.fromisoformat(last) - timedelta(days=RECENT_DAYS)).isoformat()
    for day in sorted({p["from"] for p in contract[1:]} | starts, reverse=True):
        if day < oldest:
            return None
        if change := change_on(store, day):
            return change
    return None


# ------------------------------------------------------------------ the ranges
def _read_share(store: Store, first: str, last: str) -> list[float | None]:
    """The off-peak share of each half hour, read where the meter put the energy of the rooms over
    [first, last]; None for a half hour without any energy (nothing says what it is)."""
    peak, off = [0.0] * SLOTS, [0.0] * SLOTS
    for year in range(int(first[:4]), int(last[:4]) + 1):
        for days in store.doc(doc_name(year)).get("rooms", {}).values():
            for day, cols in days.items():
                if first <= day <= last:
                    for total, col in ((peak, cols[0]), (off, cols[1])):
                        for i, v in enumerate(unpack(col)):
                            total[i] += v or 0

    def said(p: float, o: float) -> float | None:
        if not p + o:
            return None
        return 1.0 if o / (p + o) >= CLEAR else 0.0 if p / (p + o) >= CLEAR else o / (p + o)

    return [said(p, o) for p, o in zip(peak, off, strict=True)]


def _mixed(read: list[float | None]) -> bool:
    """Two placements of the ranges in the same days."""
    return sum(s is not None and 0 < s < 1 for s in read) > MAX_UNDECIDED


def _whole(read: list[float | None]) -> list[float] | None:
    """`read` when it is one placement of the ranges, every half hour known; None otherwise."""
    known = [s for s in read if s is not None]
    return known if len(known) == SLOTS and any(known) and not _mixed(read) else None


def read_before(store: Store, day: str) -> list[float] | None:
    """The ranges read just before `day` (or on the last days of data, for a change to come). The year only
    fills the half hours the last weeks leave unknown: contradicted by one of them, or when they hold a
    move themselves, it tells an older placement, and nothing is known."""
    end = _last_before(store, day)
    recent, year = (
        _read_share(store, (date.fromisoformat(end) - timedelta(days=back - 1)).isoformat(), end)
        for back in (READ_DAYS, YEAR)
    )
    if found := _whole(recent):
        return found
    if _mixed(recent) or any(r in (0.0, 1.0) and r != y for r, y in zip(recent, year, strict=True)):
        return None
    return _whole(year)


def _share(typed: tuple[dict, ...], day: str, season: str, read: list[float] | None) -> list[float] | None:
    """The shares in force on `day` for `season`, in the app's order (web/src/offpeak.ts periodOfDay):
    the ranges typed with a season, else those read, else those typed for the whole year. A group « à
    compter du » a day counts as typed with a season as soon as one of its ranges has one (seasonalOf)."""
    group = group_on(list(typed), day, season)
    declared = any(r.get("season") for r in typed if group and r.get("since") == group[0].get("since"))
    if group and (declared or read is None):
        return slot_shares(group)
    return read


def shares(store: Store, change: Change) -> dict[str, dict[str, list[float]]] | None:
    """{"avant" | "apres": {season: 48 shares}}; None when ranges the price depends on are unknown."""
    read = read_before(store, change.day)
    out: dict[str, dict[str, list[float]]] = {}
    for side, contract, day in (("avant", change.before, _day_before(change.day)), ("apres", change.after, change.day)):
        out[side] = {}
        for season in SEASONS:
            if contract["offer"] != HPHC:
                found: list[float] | None = [0.0] * SLOTS
            elif side == "apres" and change.ranges_moved:
                # typed from the very day of the change: what was read before it no longer counts
                group = group_on(list(change.typed), day, season)
                fresh = any(r.get("since") == change.day for r in group)
                found = slot_shares(group) if fresh else _share(change.typed, day, season, read)
            else:
                found = _share(change.typed, day, season, read)
            if found is None:
                return None
            out[side][season] = found
    return out


# ------------------------------------------------------------------ the year, half hour by half hour
@dataclass
class Year:
    """Wh of each half hour of the day, per season, over the days counted."""

    days: int
    whole_home: bool
    home: dict[str, list[float]]
    water: dict[str, list[float]]


def _hours(store: Store, first: str, last: str) -> dict[str, dict[str, list[float]]]:
    """{room: {day: 24 Wh}} of the hourly readings over [first, last]."""
    out: dict[str, dict[str, list[float]]] = {}
    for year in range(int(first[:4]), int(last[:4]) + 1):
        for room, hours in store.doc(f"{year}.hourly").get("hourly", {}).items():
            for key, wh in hours.items():
                if first <= key[:10] <= last:
                    out.setdefault(room, {}).setdefault(key[:10], [0.0] * 24)[int(key[11:13])] += wh
    return out


def _first_halves(store: Store, room: str, day: str) -> list[float]:
    """The share of each hour's energy in its first half hour: as the half hours read it (#1217), an even split
    without them. The hourly reading stays the total."""
    cols = store.doc(doc_name(day[:4])).get("rooms", {}).get(room, {}).get(day)
    if not cols:
        return [0.5] * 24
    peak, off = unpack(cols[0]), unpack(cols[1])
    half = [None if p is None and o is None else (p or 0) + (o or 0) for p, o in zip(peak, off, strict=True)]
    pairs = zip(half[::2], half[1::2], strict=True)
    return [0.5 if a is None or b is None or not a + b else a / (a + b) for a, b in pairs]


def year_of(store: Store, last: str) -> Year | None:
    """The twelve months up to `last`; with the Linky when it covers enough of them. A day a room in
    service (`rooms_due`) is missing or not wholly read by the hour, or without the meter when it is counted,
    is left out: never a 0."""
    first = (date.fromisoformat(last) - timedelta(days=YEAR - 1)).isoformat()
    rooms = {r["id"]: r.get("category") for r in store.meta.get("rooms", []) if r.get("category") != "ignore"}
    daily, hourly, due = store.daily(), _hours(store, first, last), rooms_due(store)
    meter = store.doc("linky").get("daily", {})
    good: dict[str, dict[str, list[float]]] = {}
    for i in range(YEAR):
        day = (date.fromisoformat(first) + timedelta(days=i)).isoformat()
        read = {room: daily[room][day] for room in rooms if day in daily.get(room, {})}
        if not read or any(room not in read for room in due(day)):
            continue
        by_hour = {room: hourly.get(room, {}).get(day, [0.0] * 24) for room in read}
        if all(sum(by_hour[room]) >= HOURLY_MIN_SHARE * wh for room, wh in read.items()):
            good[day] = by_hour
    with_meter = [d for d in good if meter.get(d)]
    whole = len(with_meter) >= MIN_DAYS
    days = with_meter if whole else list(good)
    if len(days) < MIN_DAYS:
        return None
    out = Year(len(days), whole, {s: [0.0] * SLOTS for s in SEASONS}, {s: [0.0] * SLOTS for s in SEASONS})
    for day in days:
        season = season_of(day)
        measured = sum(sum(hours) for hours in good[day].values())
        total = meter[day] if whole else measured
        # the meter is what is billed: rooms read above it are brought down to it (the app's daySplits)
        scale = min(1.0, total / measured) if measured else 1.0
        rest = max(0.0, total - measured) / SLOTS
        for i in range(SLOTS):
            out.home[season][i] += rest
        for room, hours in good[day].items():
            for h, (wh, share) in enumerate(zip(hours, _first_halves(store, room, day), strict=True)):
                for i, part in ((2 * h, share), (2 * h + 1, 1 - share)):
                    out.home[season][i] += wh * scale * part
                    if rooms[room] == WATER_HEATER:
                        out.water[season][i] += wh * scale * part
    return out


# ------------------------------------------------------------------ the facts
def _prices(period: dict, day: str) -> tuple[float, float, float] | None:
    """(€ per year, € per kWh off-peak, € per kWh peak) of an offer and a power on the price list of `day`."""
    found = None
    for frm, to, kva, fixed, hc, hp in _offer_rows(period["offer"]):
        if kva == period["kva"] and frm <= day and (to is None or day <= to):
            found = (fixed, hc, hp)
    return found


def _kwh_where(energy: dict[str, list[float]], weight) -> float:
    """kWh of `energy` weighted by `weight(season, half hour)`."""
    return sum(wh * weight(s, i) for s, slots in energy.items() for i, wh in enumerate(slots)) / 1000


def _ranges_said(by_season: dict[str, list[float]]) -> dict:
    """The off-peak hours as counts, at night and in the day: never an hour of the clock."""

    def said(share: list[float]) -> dict:
        night = sum(s for s, n in zip(share, NIGHT, strict=True) if n) / 2
        return {"heures_la_nuit": round(night, 1), "heures_en_journee": round(sum(share) / 2 - night, 1)}

    summer, winter = (said(by_season[s]) for s in SEASONS)
    if by_season["summer"] == by_season["winter"]:
        return {"toute_l_annee": summer}
    return {SEASON_NAMES["summer"]: summer, SEASON_NAMES["winter"]: winter}


def tariff_facts(store: Store, change: Change) -> dict | None:
    """Every number of the text, None when the ranges, the prices or a year of readings are missing."""
    last = _last_before(store, change.day)
    by_side, year = shares(store, change), year_of(store, last)
    if by_side is None or year is None:
        return None
    r1 = lambda v: round(v, 1)  # noqa: E731
    total = _kwh_where(year.home, lambda s, i: 1)
    sides, prices = {}, {}
    for side, contract in (("avant", change.before), ("apres", change.after)):
        price = _prices(contract, store.last_day())
        if price is None or not total:
            return None
        prices[side] = price
        fixed, off_price, peak_price = price
        off = _kwh_where(year.home, lambda s, i, side=side: by_side[side][s][i])
        energy, subscription = off * off_price + (total - off) * peak_price, fixed * year.days / YEAR
        row: dict = {
            "offre": OFFER_NAMES[contract["offer"]],
            "puissance_kva": contract["kva"],
            "cout_total_eur": round(energy + subscription),
            "dont_abonnement_eur": round(subscription),
        }
        if contract["offer"] == HPHC:
            row["part_heures_creuses_pct"] = round(off / total * 100)
            row["heures_creuses_par_jour"] = _ranges_said(by_side[side])
        sides[side] = row
    before, after = by_side["avant"], by_side["apres"]
    facts: dict = {
        "a_compter_du": _long_day(change.day),
        "deja_en_vigueur": change.day <= store.last_day(),
        "ce_qui_change": [
            what
            for what, yes in (
                ("l'offre", change.before["offer"] != change.after["offer"]),
                ("la puissance souscrite", change.before["kva"] != change.after["kva"]),
                ("les heures creuses", change.ranges_moved),
            )
            if yes
        ],
        "perimetre": "tout le logement" if year.whole_home else "le chauffage et l'eau chaude seulement",
        "jours_comptes": year.days,
        "consommation_kwh": round(total),
        "avant": sides["avant"],
        "apres": sides["apres"],
        # the difference of the rounded totals, so that the three numbers shown agree
        "ecart_eur": sides["apres"]["cout_total_eur"] - sides["avant"]["cout_total_eur"],
    }
    if change.before["kva"] != change.after["kva"]:
        pmax = [v for d, v in store.doc("linky").get("pmax", {}).items() if _year_before(last) < d <= last]
        if pmax:
            facts["puissance_maximale_relevee_kva"] = r1(max(pmax))
    if change.before["offer"] == change.after["offer"] == HPHC and change.ranges_moved:
        facts["kwh_passes_d_heures_creuses_en_heures_pleines"] = round(
            _kwh_where(year.home, lambda s, i: max(0.0, before[s][i] - after[s][i]))
        )
        facts["kwh_passes_d_heures_pleines_en_heures_creuses"] = round(
            _kwh_where(year.home, lambda s, i: max(0.0, after[s][i] - before[s][i]))
        )
    if change.after["offer"] == HPHC:
        water = _kwh_where(year.water, lambda s, i: 1)
        if water:
            peak = _kwh_where(year.water, lambda s, i: 1 - after[s][i])
            row = {"kwh": round(water), "kwh_en_heures_pleines_apres_sans_recalage": round(peak)}
            if change.before["offer"] == HPHC:
                was = _kwh_where(year.water, lambda s, i: 1 - before[s][i])
                row["kwh_en_heures_pleines_avant"] = round(was)
            _fixed, off_price, peak_price = prices["apres"]
            row["economie_possible_eur_si_tout_en_heures_creuses"] = round(peak * (peak_price - off_price))
            facts["chauffe_eau"] = row
        machines = _machines(store)
        if machines:
            facts["appareils_a_lancer_en_heures_creuses"] = machines
    return facts


def _year_before(day: str) -> str:
    return (date.fromisoformat(day) - timedelta(days=YEAR)).isoformat()


def _machines(store: Store) -> list[dict]:
    """The washing machines and dryers on a plug: the appliances started at a chosen hour."""
    alias = plug_pseudonyms(store)
    rows = ((alias[(doc, key)], appliance_kind(str(p.get("name") or ""))) for doc, key, p in plug_series(store))
    return [{"appareil": name, "type": kind} for name, kind in rows if kind in CYCLE_KINDS]


# ------------------------------------------------------------------ the night
def meta_flag(store: Store) -> dict:
    """{"has_tariff_note": True} once tarif.enc.json holds a text (the night and the demo, one rule) and as long
    as its change is still the one of the contract (#1216). Not `latest_change`: the app shows the card for
    longer than `RECENT_DAYS`. Ranges older than the change may go or come (`Change.subject`); a text stored
    without its subject is held to its whole period."""
    note = claude.stored(store, TARIFF_NOTE)
    if not note.get("markdown"):
        return {}
    change = change_on(store, note["day"])
    if change is None:
        return {}
    same = change.subject == note["subject"] if "subject" in note else change.period == note["period"]
    return {"has_tariff_note": True} if same else {}


def generate(store: Store, client=None) -> bool:
    """Write the text of the latest change of tariff, once. True when a text was stored."""
    if os.environ.get(ENV_OFF, "").strip() == "0":
        return False
    change = latest_change(store)
    if change is None or not claude.due(store, TARIFF_NOTE, change.period):
        return False
    facts = tariff_facts(store, change)
    if facts is None:
        log.info("Nouveau tarif : pas assez de relevés ou plages d'avant inconnues, pas d'explication")
        return False
    if not claude.affordable(TARIFF_NOTE):
        log.info("Explication du tarif reportée : pas assez de place sous les plafonds")
        return False
    names = alias_names(store)
    answer = claude.ask(TARIFF_NOTE, store, facts, client, period=change.period)
    if not answer.text:
        return False  # refused, or cut before any word: noted by `claude.ask`, paid once (#1178)
    claude.store_answer(
        store,
        TARIFF_NOTE,
        answer,
        period=change.period,
        day=change.day,
        subject=change.subject,
        markdown=restore_names(answer.text, names),
        facts=facts,
        pseudonyms=names,
    )
    log.info(
        "Nouveau tarif expliqué (%d requête(s), %d jetons)",
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return True
