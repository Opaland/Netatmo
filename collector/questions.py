"""#727: ready answers to fixed questions about the last month, written by Claude through the harness.

The CODE computes the facts of each question (`question_facts`), from the facts of the monthly analysis
(`insights.compute_facts`: the same numbers, the same pseudonyms, the same cost under the shared
contract) and from the app's rules already written in the collector (`review.unmeasured_reasons`, the
rooms not measured on both sides; `review.saving_track`, one degree less). A question without enough facts
is left out of the request, never answered by guess. Claude writes two to four sentences per question,
in one request for all of them (one rewrite at most, the harness's `unknown_numbers`), with the
guarantees of the harness: pseudonyms only, every number of the text checked against the facts, refusal
kept out (#821), cost counted, encrypted text (questions-ia.enc.json), real names put back locally.

When (« proposée, à confirmer », D133): the night AFTER the analysis of the month is written, never the
same night. The worst night then stays within `MAX_CALLS_IA` (8): the analysis, the appliances, an unusual
day and the review of a season or a year ask 2 each on the 1st of the month, and the questions come the
next night, with at most an unusual day and a review caught up. Piste écartée: the same night, the cap
raised to 10 (and the circuit breaker of #729 trips at more than 10 requests in an hour).

The real chat stays #14 (conditional). Logs carry counts only, never a fact nor the text.
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, date, datetime

from . import claude
from .appliances import last_month
from .insights import (
    ANALYSE,
    _minus_year,
    _month_bounds,
    alias_names,
    compute_facts,
    linky_split,
    pseudonyms,
    restore_names,
)
from .review import MIN_COMPARED_DAYS, not_compared, pct_change, saving_hypothesis, saving_track, stopped_facts
from .storage import Store

log = logging.getLogger(__name__)

# ------------------------------------------------------------------ proposed, to be confirmed (D133)
# The fixed questions, in the order the app lists them (id, as the app shows it). The issue's list, less
# « Mon contrat est-il le bon ? »: the comparator Base / heures creuses / Tempo lives in the app only
# (web/src/views/offer-comparison.ts); written again here it would be a second rule (AGENTS.md §5). It
# comes back when the comparator is shared. « Le froid explique-t-il l'écart ? » takes its place (the
# degree days and « à climat égal » of the analysis).
QUESTIONS: tuple[tuple[str, str], ...] = (
    ("cout", "Pourquoi ce mois coûte plus (ou moins) que l'an dernier ?"),
    ("froid", "Le froid explique-t-il l'écart avec l'an dernier ?"),
    ("piece", "Quelle pièce a le plus dérivé ?"),
    ("chauffe-eau", "Le chauffe-eau est-il normal ?"),
    ("autres-usages", "Où sont passés les autres usages ?"),
    ("premier-geste", "Que changer en premier ?"),
)
LABELS = dict(QUESTIONS)
DOCUMENT = "questions-ia"

SYSTEM = """Tu réponds, pour un foyer français, à des questions toutes faites sur sa consommation \
d'électricité du mois. Les faits de chaque question (en JSON) sont calculés par l'application ; tu ne \
fais que les dire en français simple et chaleureux, sans jargon.

Règles impératives :
- Réponds à chaque question de « questions », dans leur ordre, et à elles seules. Pour chacune, une \
ligne « ### » suivie de son « id » exact (par exemple « ### cout »), puis la réponse : 2 à 4 phrases, \
sans liste ni intertitre.
- N'utilise QUE les chiffres présents dans les faits de la question ou dans « mois ». N'invente, \
n'extrapole et ne recalcule aucun chiffre ; tu peux arrondir un chiffre fourni à l'entier.
- Les coûts sont des estimations au contrat du foyer, abonnement exclu : dis « environ ».
- « evolution_a_climat_egal_pct » corrige la rigueur du mois (degrés-jours) : c'est le chiffre qui dit si \
le logement a vraiment consommé plus ou moins. Les pièces de « pieces_hors_comparaison » n'ont pas été \
mesurées sur les deux mois : ne les compare pas. « jours_hors_comparaison » : jours sans relevé, retirés \
des deux mois ; dis-le en une phrase.
- « radiateurs_arretes_volontairement » : radiateurs que le foyer a arrêtés exprès, avec la date. Leur \
baisse vient de là, pas d'un effort ni d'une panne : dis-le quand elle compte dans la réponse.
- Une estimation (« hypothese ») se dit comme telle, jamais comme une mesure. Un jour sans mesure est \
inconnu, pas nul.
- Les pièces et les prises sont désignées par des pseudonymes (« Pièce A », « prise 1 ») : reprends-les \
tels quels, sans deviner de quoi il s'agit."""


def answer_unknown_numbers(text: str, facts: dict) -> list[float]:
    """Contract 2 per answer (#834): each answer shown, read as `split_answers` reads it, against « mois »,
    « comparaison » and the facts of ITS question only; a number of another question's facts is unknown
    there. What is not shown (text outside a « ### id », an id not asked) is not checked."""
    common = {k: facts[k] for k in ("mois", "comparaison") if k in facts}
    own = {q["id"]: q["faits"] for q in facts.get("questions", [])}
    bad: list[float] = []
    for qid, body in split_answers(text, list(own)).items():
        bad += claude.unknown_numbers(body, {**common, "faits": own[qid]})
    return bad


QUESTIONS_IA = claude.declare(
    claude.IAFunction(
        name="questions",
        module=__name__,
        document=DOCUMENT,
        system=SYSTEM,
        intro="Questions du mois et leurs faits (JSON) :\n",
        rewrite="Ces nombres ne figurent pas dans les faits : {bad}. Réécris les réponses en n'utilisant que "
        "les chiffres fournis, avec les mêmes lignes « ### id ».",
        max_tokens=4000,
        effort="medium",
        labels=tuple(label for _id, label in QUESTIONS),
        scope=answer_unknown_numbers,
    )
)

_HEADING = re.compile(r"^#{1,4}\s*([\w-]+)\s*$")


# ------------------------------------------------------------------ the facts
def _named(store: Store, ids: set[str]) -> list[str]:
    alias, _modules = pseudonyms(store)
    return sorted(alias[r] for r in ids if r in alias)


def _cost(f: dict) -> dict | None:
    now, prev = f.get("cout_energie_estime_eur"), f.get("cout_energie_estime_eur_annee_precedente")
    if now is None or not prev:
        return None
    out: dict = {
        "cout_energie_estime_eur": now,
        "cout_energie_estime_eur_annee_precedente": prev,
        "ecart_eur": now - prev,
        "total_kwh": f["total_kwh"],
        "total_kwh_annee_precedente": f["total_kwh_annee_precedente"],
        "chauffage_kwh": f["chauffage_kwh"],
        "chauffage_kwh_annee_precedente": f["chauffage_kwh_annee_precedente"],
        "chauffe_eau_kwh": f["chauffe_eau_kwh"],
        "chauffe_eau_kwh_annee_precedente": f["chauffe_eau_kwh_annee_precedente"],
    }
    if "evolution_a_climat_egal_pct" in f:
        out["evolution_a_climat_egal_pct"] = f["evolution_a_climat_egal_pct"]
    return out


def _cold(f: dict) -> dict | None:
    if "evolution_a_climat_egal_pct" not in f:
        return None
    keys = (
        "dju",
        "dju_annee_precedente",
        "temperature_exterieure_moyenne",
        "temperature_exterieure_moyenne_annee_precedente",
        "chauffage_kwh",
        "chauffage_kwh_annee_precedente",
        "chauffage_kwh_par_dju",
        "chauffage_kwh_par_dju_annee_precedente",
        "evolution_a_climat_egal_pct",
    )
    return {k: f[k] for k in keys if f.get(k) is not None}


def _room(store: Store, f: dict, left: set[str]) -> dict | None:
    """The heating room whose kWh moved the most against the same month a year before, among the rooms
    measured on both sides (the app's rule, `unmeasured_reasons`); the others named, never compared."""
    rooms = {r["id"]: r for r in store.meta.get("rooms", []) if r.get("category") != "ignore"}
    alias, _modules = pseudonyms(store)
    left_out = set(_named(store, left))
    heating = {alias[r] for r, room in rooms.items() if room.get("category") == "heating"}
    rows = [
        p
        for p in f["pieces"]
        if p["piece"] in heating and p["piece"] not in left_out and p["kwh"] > 0 and p["kwh_annee_precedente"] > 0
    ]
    if not rows:
        return None
    top = max(rows, key=lambda p: abs(p["evolution_kwh"]))
    out: dict = {
        "piece": top["piece"],
        "kwh": top["kwh"],
        "kwh_annee_precedente": top["kwh_annee_precedente"],
        "evolution_kwh": top["evolution_kwh"],
        "evolution_pct": round(pct_change(top["kwh"], top["kwh_annee_precedente"])),
        "pieces_comparees": len(rows),
    }
    temps = f.get("temperatures_pieces_moyenne_et_consigne", {}).get(top["piece"])
    if temps and temps[1] is not None:
        out["consigne_moyenne_c"] = temps[1]
    if "evolution_a_climat_egal_pct" in f:
        out["evolution_a_climat_egal_pct_du_logement"] = f["evolution_a_climat_egal_pct"]
    hors = sorted(left_out & heating)
    if hors:
        out["pieces_hors_comparaison"] = hors
    return out


def _water(store: Store, month: str) -> dict | None:
    """The water heater against the same month a year before, per MEASURED day (a day without reading is
    unknown, not 0, A22): no answer without measured days on both sides."""
    water = [r["id"] for r in store.meta.get("rooms", []) if r.get("category") == "water_heater"]
    if not water:
        return None
    first, last = _month_bounds(month)
    pfirst, plast = _minus_year(first), _minus_year(last)
    daily = store.daily()

    def side(a: str, b: str) -> tuple[float, int]:
        days: dict[str, float] = {}
        for rid in water:
            for d, wh in daily.get(rid, {}).items():
                if a <= d <= b:
                    days[d] = days.get(d, 0.0) + wh
        return sum(days.values()) / 1000, len(days)

    (kwh, n), (pkwh, pn) = side(first, last), side(pfirst, plast)
    if not (kwh and n and pkwh and pn):
        return None
    days_in_month = int(last[8:10])
    out: dict = {
        "kwh": round(kwh, 1),
        "jours_mesures": n,
        "kwh_par_jour": round(kwh / n, 1),
        "kwh_annee_precedente": round(pkwh, 1),
        "jours_mesures_annee_precedente": pn,
        "kwh_par_jour_annee_precedente": round(pkwh / pn, 1),
        "evolution_par_jour_pct": round(pct_change(kwh / n, pkwh / pn)),
    }
    if n < days_in_month or pn < days_in_month:
        out["jours_du_mois"] = days_in_month
    return out


def _other_uses(store: Store, month: str, f: dict) -> dict | None:
    """The Linky total against the heating and the water heater: what the rest of the home drew, over
    the days the meter AND every room in service were read only (`linky_split`, the analysis's rule,
    #839): a day without reading on either side is unknown, never 0 counted to the other uses."""
    if not f.get("logement_total_kwh_linky"):
        return None  # the analysis's rule: more than 20 days of meter, else no total of the home
    first, last = _month_bounds(month)
    split = linky_split(store, first, last)
    if split is None:
        return None
    home, radiators, days = round(split[0], 1), round(split[1], 1), split[2]
    if not home or home < radiators:
        return None  # radiators above the meter: no rest to speak of
    other = round(home - radiators, 1)
    out: dict = {
        "logement_total_kwh_linky": home,
        "chauffage_et_chauffe_eau_kwh": radiators,
        "autres_usages_kwh": other,
        "part_autres_usages_pct": round(other / home * 100),
    }
    days_in_month = int(last[8:10])
    if days < days_in_month:  # the days counted on both sides
        out["jours_linky"], out["jours_du_mois"] = days, days_in_month
    if "talon_logement_w" in f:
        out["talon_logement_w"] = f["talon_logement_w"]
    plugs = f.get("prises")
    if plugs:
        out["prises"] = {
            "jours_du_mois": plugs["jours_du_mois"],
            "total_kwh_mesures": plugs["total_kwh_mesures"],
            "prises": [
                {k: p[k] for k in ("appareil", "kwh", "jours_mesures") if k in p} for p in plugs["prises"] if "kwh" in p
            ],
        }
        if "part_des_prises_dans_le_logement_pct" in plugs:
            out["prises"]["part_des_prises_dans_le_logement_pct"] = plugs["part_des_prises_dans_le_logement_pct"]
    return out


def _first_step(store: Store, f: dict) -> dict | None:
    """One degree less in the heating room that heated the most (the review's rule, `saving_track`); a
    radiator switched off on purpose is none (#346, A8)."""
    rooms = {r["id"]: r for r in store.meta.get("rooms", []) if r.get("category") != "ignore"}
    alias, _modules = pseudonyms(store)
    keep = {alias.get(str(s.get("room"))) for s in store.meta.get("stopped_rooms") or [] if isinstance(s, dict)}
    heating = {alias[r] for r, room in rooms.items() if room.get("category") == "heating"}
    rows = [p for p in f["pieces"] if p["piece"] in heating and p["piece"] not in keep and p["kwh"] > 0]
    if not rows:
        return None
    top = max(rows, key=lambda p: p["kwh"])
    temps = f.get("temperatures_pieces_moyenne_et_consigne", {}).get(top["piece"])
    cost = f.get("cout_energie_estime_eur")
    price = cost / f["total_kwh"] if cost is not None and f["total_kwh"] else None
    track = saving_track(top["piece"], top["kwh"], temps[1] if temps else None, price)
    if track["kwh_economises"] < 1:
        return None  # a mild month: nothing worth a sentence
    return {**track, "chauffage_de_la_piece_kwh": top["kwh"], "hypothese": saving_hypothesis(price is not None)}


def question_facts(store: Store, month: str) -> dict | None:
    """Every number the answers may use, per question, pseudonyms only; None without any consumption in
    the month or without any question answerable (no request)."""
    f = compute_facts(store, month)
    if not f["total_kwh"]:
        return None
    first, last = _month_bounds(month)
    left, skip = not_compared(store, first, last)
    # the year's comparison (cost, cold, room): the rooms measured on both sides only, the others named, on
    # the days read in both months (#1024)
    fc = compute_facts(store, month, exclude=frozenset(left), skip=skip) if left or skip else f
    gone = sum(1 for d in skip if d >= first)
    enough = int(last[8:]) - gone >= MIN_COMPARED_DAYS
    hors: dict = {"pieces_hors_comparaison": _named(store, left)} if left else {}
    days = {"jours_hors_comparaison": gone} if gone else {}
    days |= stopped_facts(store, first, last)

    def compared(facts: dict | None) -> dict | None:
        return {**facts, **hors, **days} if facts and enough else None

    builders = {
        "cout": lambda: compared(_cost(fc)),
        "froid": lambda: compared(_cold(fc)),
        "piece": lambda: (r := _room(store, fc, left)) and enough and {**r, **days},
        "chauffe-eau": lambda: _water(store, month),
        "autres-usages": lambda: _other_uses(store, month, f),
        "premier-geste": lambda: _first_step(store, f),
    }
    asked = []
    for qid, label in QUESTIONS:
        facts = builders[qid]()
        if facts:
            asked.append({"id": qid, "question": label, "faits": facts})
    if not asked:
        return None
    return {"mois": f["mois"], "comparaison": f["comparaison"], "questions": asked}


# ------------------------------------------------------------------ the answer
def split_answers(text: str, ids: list[str]) -> dict[str, str]:
    """The answer of each asked question, read under its line « ### id »; an unknown id, an empty answer
    or a question left unanswered is dropped (never shown under another question)."""
    out: dict[str, str] = {}
    current: str | None = None
    lines: list[str] = []

    def close() -> None:
        body = "\n".join(lines).strip()
        if current in ids and current not in out and body:
            out[current] = body

    for line in text.splitlines():
        m = _HEADING.match(line.strip())
        if m:
            close()
            current, lines = m.group(1), []
        elif current is not None:
            lines.append(line)
    close()
    return out


# ------------------------------------------------------------------ the night
def due_month(store: Store, today: date) -> str | None:
    """The month to answer: the last complete month, once its analysis is stored, and never the night it
    was written (D133: the cap of the night). None otherwise."""
    month = last_month(today)
    analysis = claude.stored(store, ANALYSE)
    if analysis.get("period") != month:
        return None
    if str(analysis.get("generated") or "")[:10] >= today.isoformat():
        return None
    return month


def meta_flag(store: Store) -> dict:
    """{"has_ia_questions": True} once questions-ia.enc.json holds an answer: the app reads the document
    only then (the night's collection and the fixtures, one rule)."""
    return {"has_ia_questions": True} if claude.stored(store, QUESTIONS_IA).get("answers") else {}


def generate(store: Store, today: date | None = None, client=None, force: bool = False) -> bool:
    """Answer the questions of the last complete month, once per month, the night after its analysis (a
    refusal of the model holds for the month too, #821, as does a text without any readable answer,
    #1178); no request without a question answerable. `force` asks all the same (still after the
    analysis). Raises what `claude.ask` raises. True when answers were stored."""
    today = today or datetime.now(UTC).date()
    month = due_month(store, today)
    if month is None or not claude.due(store, QUESTIONS_IA, month, force=force):
        return False
    facts = question_facts(store, month)
    if facts is None:
        log.info("Questions du mois : aucune question avec assez de faits")
        return False
    names = alias_names(store)
    answer = claude.ask(QUESTIONS_IA, store, facts, client, period=month)
    if answer.refused:
        return False
    texts = split_answers(answer.text, [q["id"] for q in facts["questions"]])
    answers = [
        {"id": q["id"], "question": q["question"], "markdown": restore_names(texts[q["id"]], names)}
        for q in facts["questions"]
        if q["id"] in texts
    ]
    if not answers:
        claude.note_unreadable(QUESTIONS_IA, month)
        return False
    claude.store_answer(store, QUESTIONS_IA, answer, period=month, answers=answers, facts=facts, pseudonyms=names)
    log.info(
        "Questions du mois : %d réponse(s) sur %d (%d requête(s), %d jetons)",
        len(answers),
        len(facts["questions"]),
        answer.usage["requests"],
        answer.usage["input_tokens"] + answer.usage["output_tokens"],
    )
    return True
