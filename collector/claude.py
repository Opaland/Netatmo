"""The single entry point to Claude (#728): every call to the Anthropic API goes through here.

Why one place: each AI function (the monthly analysis today; #717, #720, #721, #722, #727 tomorrow)
must keep the same guarantees, and the first one that forgot one would send a real name or store an
invented number (AGENTS.md §5). So the harness, not the function, holds them:

- the client factory (`client()`: `anthropic.Anthropic()` without argument, so that the SDK finds the
  key `ANTHROPIC_API_KEY` or, later, a federated identity, D110 #718), the model, `max_tokens`, the
  effort and the server-side fallback;
- the CONTRACT of each call, checked before and after it:
  1. the facts sent carry no real name (home, room, station module, Meross or Shelly plug) and no
     identifier (`forbidden_values`): a call that would send one is refused before leaving;
  2. every number of the text exists in the facts (`unknown_numbers`), or in the part of them a function
     narrows each part of its text to (`IAFunction.scope`, #834), with one rewrite asked;
  3. the text is stored in the store (encrypted), the log carries counts only (a whole document, or
     one entry of it per key, #720);
  4. the tokens and the estimated cost are stored with the text (`store_answer`);
- the per-run call cap (`METER.call("ia")`, MAX_CALLS_IA) and the classification of the errors
  (`key_refused`: a refused key opens « Jeton à renouveler », #716);
- the TOOL LOOP of an agent (#793): a function that declares `tools` lets Claude choose what it
  reads, turn after turn (at most `max_turns`, then `tool_choice` « none »). Every tool is read only,
  its result passes contract 1 before being sent, its numbers count as facts for contract 2, and
  every request of the loop goes through the guards below. `affordable` says whether the caps leave
  room to finish a loop before it starts;
- the REGISTRY of the AI functions (`declare`): `ask` refuses a function that is not declared, and
  `tests/test_claude.py` fails when a module calls Claude without going through here.

- the budget guards (#729, `collector/claude_budget.py`): caps per day and per month, circuit breaker
  and ledger of spending, in `_before_call` / `_after_call`, the only two places every request goes
  through.

No network in the tests: `tests/claude_factice.py` gives the fake client, and an autouse guard
(`tests/conftest.py`) fails any test that builds a real one. `pytest -m claude` (by hand, paid, skipped
without a key) makes the real call: `tests/test_claude_reel.py`.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from . import redact
from .budget import METER, CallCapReached
from .claude_budget import LEDGER, IABlocked  # noqa: F401 - IABlocked: what `ask` and `check_key` raise
from .storage import Store
from .weather import DJU_BASE

log = logging.getLogger(__name__)

SOURCE = "ia"  # the name of the source in the call meter and in the state of the sources (#716)
MODEL = "claude-opus-5-5"
# Server-side fallback: an overloaded or retired model is replaced by the server (the one that answered
# is kept in `served_by` and priced with its own row).
BETAS = ["server-side-fallback-2026-07-01"]
FALLBACKS = "default"
# Public list prices, USD per million tokens (input, output), checked 2026-10. Cache reads
# cost 0.1x the input price, cache writes 1.25x. A model the server fell back to is priced
# with its own row (longest matching prefix), an unknown one with MODEL's.
PRICES_USD = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-fable-5-1": (10.0, 50.0),
}
EUR_PER_USD = 0.87  # indicative rate for the cost shown in euros

# #821, proposed, to be confirmed by the owner: a refusal of the model holds for its period (the month
# analysed, the day explained). The request is not made again the next nights of the same period, only
# for the next one or when asked by hand (`force`), and the night's summary says the refusal. Pistes
# écartées: ask again every night (paid every night until the end of the month, the same facts getting
# the same answer), ask again after N nights (a threshold nothing measured). False: the behaviour before.
REFUSAL_HOLDS_PERIOD = True

# The pseudonyms the functions send in place of the names ("Pièce A", "Capteur B", #717 "prise 1"):
# never a name.
PSEUDONYM = re.compile(r"\b(?:(?:Pièce|Capteur) [A-Z]+|prise \d+)\b")
# Words the facts write themselves (« usage »: « chauffe-eau »): a room or a plug named so by the household says
# nothing more, and refusing it would refuse every text (the whole name only: « chauffage de Paul » is a name).
FACT_WORDS = frozenset({"chauffage", "chauffe-eau", "eau chaude", "compteur Linky"})
_MIN_ID = 4  # a shorter purely numeric id ("100") is also a number of the facts: not checkable
_MIN_NAME = 3


# ------------------------------------------------------------------ registry
@dataclass(frozen=True)
class Tool:
    """A tool of an agent (#793): `run(store, args)` reads the store, never writes it, and returns JSON
    with pseudonyms only. It raises ValueError on arguments it cannot use (the model is told so)."""

    name: str
    description: str
    input_schema: dict
    run: Callable[[Store, dict], dict]


@dataclass(frozen=True)
class IAFunction:
    """One AI function, declared once with `declare`. Everything the request needs except the facts."""

    name: str  # short key, also the key of the budget ledger (#729, claude_budget.py)
    module: str  # the module allowed to call `ask` with it (`__name__`)
    document: str  # the store document where `store_answer` writes the text (encrypted)
    system: str
    intro: str  # put before the facts in the user message
    rewrite: str  # asked once when the text has a number absent from the facts; `{bad}` = the numbers
    max_tokens: int = 16000
    effort: str = "medium"
    rewrites: int = 1
    # Fixed words of the function that may look like a name (« Chambres (regroupées) »): left out of the
    # name check, as the pseudonyms are.
    labels: tuple[str, ...] = field(default_factory=tuple)
    # Contract 2, narrowed by the function (#834): `scope(text, facts)` gives the numbers of `text` absent
    # from the part of the facts each part of the text may use (`unknown_numbers` on each), for both the
    # rewrite and `verified`. None: the whole text against all the facts.
    scope: Callable[[str, dict], list[float]] | None = None
    # #793: an agent. `max_turns`: the requests that may still ask for a tool.
    tools: tuple[Tool, ...] = field(default_factory=tuple)
    max_turns: int = 0
    month_usd: float = 0.0  # a monthly budget of its own (checked before starting), 0: none


REGISTRY: dict[str, IAFunction] = {}


class UndeclaredFunction(RuntimeError):
    pass


class ContractError(RuntimeError):
    """The request would break the contract: nothing is sent. The message is safe for a public log
    (a count, never the value)."""


def declare(fn: IAFunction) -> IAFunction:
    known = REGISTRY.get(fn.name)
    if known is not None and known != fn:
        raise ValueError(f"fonction IA « {fn.name} » déclarée deux fois")
    REGISTRY[fn.name] = fn
    return fn


def _declared(fn: IAFunction) -> IAFunction:
    if REGISTRY.get(fn.name) is not fn:
        raise UndeclaredFunction(f"fonction IA « {fn.name} » non déclarée (collector/claude.py, declare)")
    return fn


# ------------------------------------------------------------------ client and errors
def client():
    """The only place a real client is built. Without argument: the SDK reads ANTHROPIC_API_KEY, or a
    federated identity (D110, #718), and the key never passes through our code."""
    import anthropic

    return anthropic.Anthropic()


def key_refused(err: BaseException) -> bool:
    """True when Anthropic refuses the key itself, so that the owner has to act: 401 (key revoked or
    invalid), 403 (key without permission), 402 or an error typed `billing_error` (no credit left).
    A rate limit (429), a server error (5xx), a timeout or a network error is transient: False, and
    no renewal alert. Reads the status and the error type only, never the message (#716)."""
    import anthropic

    if isinstance(err, anthropic.AuthenticationError | anthropic.PermissionDeniedError):
        return True
    if not isinstance(err, anthropic.APIStatusError):
        return False
    if err.status_code == 402:
        return True
    error = err.body.get("error") if isinstance(err.body, dict) else None
    return isinstance(error, dict) and error.get("type") == "billing_error"


def holds_every_text(err: BaseException) -> bool:
    """What stops one text and would stop the next one too: the key, the network, Anthropic, a cap or the
    breaker. Anything else (facts that cannot be computed or sent) is that text's own."""
    import anthropic

    return isinstance(err, anthropic.APIError | IABlocked | CallCapReached)


# ------------------------------------------------------------------ every request goes through here
def _before_call(name: str) -> None:
    """Checked before every request, before the per-run cap: the caps of the day and of the month and
    the circuit breaker (#729, `claude_budget`). Raises `IABlocked`: the request is not made."""
    LEDGER.before_call(name)


def _after_call(name: str, usage: dict | None, kind: str | None = None) -> None:
    """Told after every request, with its tokens and cost (None for the free key check): the ledger of
    spending, and the breaker on an abnormal cost (#729), compared within `kind` (`name` by default)."""
    LEDGER.after_call(name, usage, kind)


@contextmanager
def _guarded(name: str) -> Iterator[None]:
    _before_call(name)
    with METER.call(SOURCE):  # counted and capped like every other source (MAX_CALLS_IA)
        LEDGER.record(name)  # #729: in the ledger once the per-run cap let it through
        yield


def check_key(cl=None) -> None:
    """#716: free check of the key, for the nights no analysis is written. `models.retrieve` generates
    nothing and is not billed; it also fails when MODEL no longer exists. Counted in the call meter.
    Raises what the SDK raises."""
    cl = cl or client()
    with _guarded("verification-cle"):
        cl.models.retrieve(MODEL)
    _after_call("verification-cle", None)


def requests_needed(fn: IAFunction) -> int:
    """The most requests one `ask` of `fn` can make: its tool turns, its text, its rewrites."""
    return fn.max_turns + 1 + fn.rewrites


def affordable(fn: IAFunction) -> bool:
    """#793: whether the caps (of the run, of the day, of the month, of the function) and the breaker
    leave room for a whole `ask` of `fn`. A loop cut in the middle is paid for nothing, and a burst of requests trips
    the breaker, which only the owner rearms: an agent does not start without the room."""
    cap = METER.caps.get(SOURCE)
    if cap is not None and cap - METER.calls.get(SOURCE, 0) < requests_needed(fn):
        return False
    if fn.month_usd and LEDGER.month_cost(fn.name) >= fn.month_usd:
        return False
    return LEDGER.headroom() >= requests_needed(fn)


# ------------------------------------------------------------------ contract 1: no name, no id
def forbidden_values(store: Store) -> tuple[set[str], set[str]]:
    """(names, ids) that must never reach Claude: the home, the rooms (ignored ones too), the station
    modules, the Meross and Shelly plugs, from `meta` and their documents, plus the values registered
    for the public log (`redact.register`: secrets, ids, names). A registered purely numeric value (a
    coordinate) is left out: the facts are numbers by nature and never read the coordinates."""
    names: set[str] = set()
    ids: set[str] = set()
    home = store.meta.get("home") or {}
    names.add(str(home.get("name") or ""))
    ids.update(str(home.get(k) or "") for k in ("id", "bridge_id"))
    for r in store.meta.get("rooms", []):
        names.add(str(r.get("name") or ""))
        ids.add(str(r.get("id") or ""))
    for doc in ("station", "meross", "shelly"):
        section = store.doc(doc).get("modules" if doc == "station" else "plugs", {})
        for key, item in section.items():
            ids.add(str(key))
            if isinstance(item, dict):
                names.add(str(item.get("name") or ""))
                ids.add(str(item.get("id") or ""))
    for value in redact.registered():
        if not re.fullmatch(r"[-+]?\d+(?:[.,]\d+)?", value):
            names.add(value)
    names = {n.strip() for n in names if len(n.strip()) >= _MIN_NAME}
    ids = {i.strip() for i in ids if i.strip() and (len(i.strip()) >= _MIN_ID or not i.strip().isdigit())}
    return names, ids


def leaks(sent: str, store: Store, labels: tuple[str, ...] = ()) -> int:
    """How many real names or ids `sent` contains (whole words, case as typed, like the app's names).
    The pseudonyms and the function's fixed labels are taken out first."""
    for label in labels:
        sent = sent.replace(label, " ")
    sent = PSEUDONYM.sub(" ", sent)
    names, ids = forbidden_values(store)
    found = 0
    for value in (names | ids) - FACT_WORDS:
        if re.search(rf"(?<![\w]){re.escape(value)}(?![\w])", sent):
            found += 1
    return found


def check_facts(fn: IAFunction, store: Store, facts: dict) -> str:
    """The user message of the request, once checked (contract 1). Raises ContractError otherwise."""
    content = fn.intro + json.dumps(facts, ensure_ascii=False, indent=1)
    n = leaks(content, store, fn.labels)
    if n:
        # Count only: the value itself must not reach the public log.
        raise ContractError(f"{fn.name} : {n} nom(s) ou identifiant(s) réel(s) dans les faits, rien n'est envoyé")
    return content


# ------------------------------------------------------------------ contract 2: numbers from the facts
# A thousands separator is ONE space (ASCII, no-break U+00A0 or narrow no-break U+202F, as French
# typography writes « 9 999 ») followed by exactly three digits, after a group of one to three digits:
# never a line break, and « 2026 18 jours » stays two numbers (code review of 03/12, H1).
_THOUSANDS_SPACE = " \u00a0\u202f"
_NUM = re.compile(rf"(?<![\w.])[-\u2212]?(?:\d{{1,3}}(?:[{_THOUSANDS_SPACE}]\d{{3}})+(?!\d)|\d+)(?:[.,]\d+)?")


# #839: a number followed by one of these is a measure (a share, an energy, a cost, a temperature, a
# power), never a day of the month nor a small count: it must be in the facts, however small.
_UNIT = re.compile(
    rf"[{_THOUSANDS_SPACE}]?"
    r"(?:%|pour ?cents?\b|kWh|Wh|kW|kVA|VA|W|watts?|€|euros?|centimes?|° ?[CF]?|degrés?|ppm)"
    r"(?![^\W\d_])",  # a unit, not the first letter of a word (« 17 wagons »)
    re.IGNORECASE,
)


def _read(m: re.Match[str]) -> float:
    raw = m.group(0).replace("\u2212", "-").replace(",", ".")
    for space in _THOUSANDS_SPACE:
        raw = raw.replace(space, "")
    return float(raw)  # the pattern only matches what float reads once the spaces are out


def _numbers(text: str) -> list[float]:
    return [_read(m) for m in _NUM.finditer(text)]


def _measures(text: str) -> list[tuple[float, bool]]:
    """Each number of the text, and whether a unit follows it (`_UNIT`)."""
    return [(_read(m), bool(_UNIT.match(text, m.end()))) for m in _NUM.finditer(text)]


def unknown_numbers(markdown: str, facts: dict) -> list[float]:
    """Numbers in the text that are not (a rounding of) a number in the facts."""
    allowed: set[float] = set()

    def walk(o: object) -> None:
        if isinstance(o, bool):
            return
        if isinstance(o, int | float):
            for v in (o, abs(o)):
                allowed.update({round(v, 2), round(v, 1), float(round(v))})
        elif isinstance(o, dict):
            for k, v in o.items():
                walk(v)
                walk(_numbers(str(k)))
        elif isinstance(o, list):
            for v in o:
                walk(v)
        elif isinstance(o, str):
            walk(_numbers(o))

    walk(facts)
    # Calendar words and small counts (« 2 conseils », « le 12 janvier ») are fine when bare; a small
    # number with a unit (« 17 % », « 25 kWh », « 3 € ») is a measure, and must be in the facts (#839).
    # The base of the degree days (« base 18 °C », weather.DJU_BASE) is the one measure always allowed.
    small = {float(n) for n in range(0, 32)}
    known = lambda n: round(n, 2) in allowed or round(abs(n), 2) in allowed  # noqa: E731
    return [
        n
        for n, unit in _measures(markdown)
        if not known(n) and not (round(abs(n), 2) in small and not unit) and not (unit and n == DJU_BASE)
    ]


# ------------------------------------------------------------------ usage and cost (S-5.8)
def _price_of(model: str) -> tuple[float, float]:
    keys = [k for k in PRICES_USD if model.startswith(k)]
    return PRICES_USD[max(keys, key=len)] if keys else PRICES_USD[MODEL]


def new_usage() -> dict:
    return {
        "requests": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "cache_read_input_tokens": 0,
        "cache_creation_input_tokens": 0,
        "cost_usd": 0.0,
        "served_by": [],
    }


def add_usage(acc: dict, response: object) -> dict:
    """Adds one response to `acc`; returns that response's own tokens and cost (for #729's ledger)."""
    usage = getattr(response, "usage", None)
    acc["requests"] += 1
    if usage is None:
        return {"requests": 1, "cost_usd": 0.0}
    model = getattr(response, "model", None) or MODEL
    if model not in acc["served_by"]:
        acc["served_by"].append(model)
    n = {
        k: int(getattr(usage, k, 0) or 0)
        for k in ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
    }
    for k, v in n.items():
        acc[k] += v
    pin, pout = _price_of(model)
    cost = (
        n["input_tokens"] * pin
        + n["cache_read_input_tokens"] * pin * 0.1
        + n["cache_creation_input_tokens"] * pin * 1.25
        + n["output_tokens"] * pout
    ) / 1e6
    acc["cost_usd"] += cost
    return {"requests": 1, **n, "cost_usd": cost}


def finish_usage(acc: dict) -> dict:
    acc["cost_usd"] = round(acc["cost_usd"], 4)
    acc["cost_eur"] = round(acc["cost_usd"] * EUR_PER_USD, 4)
    acc["eur_per_usd"] = EUR_PER_USD
    return acc


# ------------------------------------------------------------------ the call
@dataclass
class Answer:
    text: str  # as received: pseudonyms, never the real names
    verified: bool  # contract 2, on the text as received
    usage: dict
    refused: bool = False  # by the model, or no text at all (#1178)
    truncated: bool = False  # stop_reason "max_tokens": kept as before #728, said in the log (count only)
    # #1123: every tool result that was sent, as {"outil", "demande", "reponse"}: the app shows them
    tool_results: list[dict] = field(default_factory=list)


class ToolArgumentError(ValueError):
    """A call the model got wrong. Its message is written by the tool and quotes nothing: it is sent
    back. Any other error of a tool is a bug, and nothing of it leaves."""


def _run_tool(fn: IAFunction, store: Store, block: Any) -> tuple[dict, object]:
    """One tool call of the model: the `tool_result` to send back, and the data it holds (None on an
    error). A result with a real name or id is never sent (contract 1)."""
    tool = next((t for t in fn.tools if t.name == block.name), None)
    result: dict = {"type": "tool_result", "tool_use_id": block.id}
    try:
        if tool is None:
            raise ToolArgumentError("outil inconnu")
        data = tool.run(store, dict(block.input or {}))
    except ToolArgumentError as err:
        return result | {"content": str(err), "is_error": True}, None
    content = json.dumps(data, ensure_ascii=False)
    n = leaks(content, store, fn.labels)
    if n:
        raise ContractError(
            f"{fn.name} : {n} nom(s) ou identifiant(s) réel(s) dans un résultat d'outil, rien n'est envoyé"
        )
    return result | {"content": content}, data


def ask(fn: IAFunction, store: Store, facts: dict, cl=None, period: str | None = None) -> Answer:
    """Asks `fn` about `facts`, under the contract. Raises ContractError before any request when the
    facts carry a real name or id, CallCapReached at the per-run cap, IABlocked at a budget cap or
    with the breaker open (#729), and what the SDK raises
    (`key_refused` tells a refused key apart). A refusal of the model, or an answer without text
    (#1178, but for a rewrite, #1190), is kept in the ledger for `period` (#821, `due`). With `fn.tools`,
    the model may call them for `fn.max_turns` requests (#793). The log carries counts only."""
    _declared(fn)
    content = check_facts(fn, store, facts)
    cl = cl or client()
    messages: list[dict[str, Any]] = [{"role": "user", "content": content}]
    usage = new_usage()
    text, truncated = "", False
    check = fn.scope or unknown_numbers
    seen: list[object] = []  # the data of the tool results, facts too for contract 2
    known = facts
    sent: list[dict] = []
    turns = rewrites = 0
    extra: dict[str, Any] = {}
    if fn.tools:
        extra["tools"] = [
            {"name": t.name, "description": t.description, "input_schema": t.input_schema} for t in fn.tools
        ]
    while True:
        # The ledger counts the follow-up turns apart (`month_cost` adds them back).
        name = f"{fn.name}:suite" if turns else fn.name
        if fn.tools and turns >= fn.max_turns:
            extra["tool_choice"] = {"type": "none"}
        try:
            with _guarded(name):
                response = cl.beta.messages.create(
                    model=MODEL,
                    max_tokens=fn.max_tokens,
                    betas=BETAS,
                    fallbacks=FALLBACKS,
                    output_config={"effort": fn.effort},
                    system=fn.system,
                    # a copy: the history is only ever added to
                    messages=list(messages),
                    **extra,
                )
        except (CallCapReached, IABlocked) as err:
            if rewrites:
                # #841: a cap or the breaker holds the REWRITE: the first text is paid for and counted,
                # so it is kept, unverified (dropped, the function stayed due and paid again each night).
                log.warning("IA « %s » : réécriture non demandée (%s), 1er texte gardé", fn.name, type(err).__name__)
                break
            if turns and period is not None:
                LEDGER.note_refusal(fn.name, period)  # #793: paid once, not every night
            raise
        cost = add_usage(usage, response)
        # #1121: the turns of an agent are of two kinds, short tool calls and a long text, only known
        # from the answer: the breaker compares each with its own kind (a follow-up name mixed both).
        kind = f"{fn.name}:{'outil' if response.stop_reason == 'tool_use' else 'texte'}" if fn.tools else name
        _after_call(name, cost, kind)
        if response.stop_reason == "refusal":
            category = getattr(getattr(response, "stop_details", None), "category", None)
            log.warning("IA « %s » refusée par le modèle (catégorie %s)", fn.name, category)
            if rewrites and text:  # #1190: the rewrite is refused, not the first text: same rule as without text
                break
            if period is not None:
                LEDGER.note_refusal(fn.name, period)
            return Answer("", False, finish_usage(usage), refused=True)
        if response.stop_reason == "tool_use" and turns < fn.max_turns:
            results = []
            try:
                for block in response.content:
                    if block.type == "tool_use":
                        result, data = _run_tool(fn, store, block)
                        results.append(result)
                        reply = result["content"] if data is None else data
                        sent.append({"outil": block.name, "demande": dict(block.input or {}), "reponse": reply})
                        if data is not None:
                            seen.append(data)
            except Exception:
                if period is not None:  # the same data would fail the same way tomorrow, paid again
                    LEDGER.note_refusal(fn.name, period)
                raise
            messages += [{"role": "assistant", "content": response.content}, {"role": "user", "content": results}]
            known = {"faits": facts, "outils": seen}
            turns += 1
            continue
        cut = response.stop_reason == "max_tokens"
        if cut:
            log.warning("IA « %s » : réponse coupée à %d jetons", fn.name, fn.max_tokens)
        received = "".join(b.text for b in response.content if b.type == "text").strip()
        if rewrites and text and not received:
            # #1190: as when a cap holds the rewrite (#841): the first text is paid for, kept unverified.
            log.warning("IA « %s » : réécriture sans texte, 1er texte gardé", fn.name)
            break
        text, truncated = received, cut
        bad = check(text, known)
        if not bad:
            break
        # Count only: the numbers come from the generated text (public log).
        log.warning("%d nombre(s) du texte absent(s) des données", len(bad))
        # a tool call left unanswered (a cut turn) cannot be followed by a message: the API refuses it
        if rewrites >= fn.rewrites or any(b.type == "tool_use" for b in response.content):
            break
        rewrites += 1
        messages += [
            {"role": "assistant", "content": response.content},
            {"role": "user", "content": fn.rewrite.format(bad=bad)},
        ]
    if not text:
        # #1178: cut before any text, or mute (#793): nothing to store, so a refusal, paid once a period.
        log.warning("IA « %s » : réponse sans texte, comptée comme un refus", fn.name)
        if period is not None:
            LEDGER.note_refusal(fn.name, period)
        return Answer("", False, finish_usage(usage), refused=True, truncated=truncated, tool_results=sent)
    verified = not check(text, known)  # on the text as received, before names are restored
    return Answer(text, verified, finish_usage(usage), truncated=truncated, tool_results=sent)


ENTRIES = "entries"  # the section of a document holding one text per key (`store_answer(entry=…)`)


def store_answer(store: Store, fn: IAFunction, answer: Answer, entry: str | None = None, **fields: Any) -> dict:
    """Contracts 3 and 4: the result goes into the store (encrypted at `save`), with the model, the
    verification and the cost; nothing of it reaches the log. The whole document is the text (the
    analysis of the month), or, with `entry` (#720: one text per day), `document[ENTRIES][entry]`, the
    other entries kept. Returns what was stored."""
    _declared(fn)
    doc = {
        **fields,
        "generated": fields.get("generated") or datetime.now(UTC).isoformat(timespec="seconds"),
        "model": MODEL,
        "verified": answer.verified,
        "usage": answer.usage,
    }
    if entry is None:
        store.replace(fn.document, doc)
    else:
        store.put(fn.document, ENTRIES, entry, None, doc)
    return doc


def due(store: Store, fn: IAFunction, period: str, entry: str | None = None, force: bool = False) -> bool:
    """Whether `fn` is to be asked for `period` (a month; with `entry`, the key of one text, a day):
    not when its text is stored, nor (#821, REFUSAL_HOLDS_PERIOD) when the model refused it for that
    same period. `force` asks all the same. One rule for every AI function (AGENTS.md §5)."""
    if force:
        return True
    text = stored(store, fn, entry)
    written = bool(text) if entry is not None else text.get("period") == period
    if written:
        log.info("IA « %s » déjà rédigée pour cette période", fn.name)
        return False
    if REFUSAL_HOLDS_PERIOD and LEDGER.refused(fn.name) == period:
        log.info("IA « %s » refusée par le modèle pour cette période : pas de nouvel appel", fn.name)
        return False
    return True


def note_unreadable(fn: IAFunction, period: str) -> None:
    """#1178: `fn` got a text it can read nothing in: nothing is stored, and it counts as a refusal."""
    log.warning("IA « %s » : réponse illisible, comptée comme un refus", fn.name)
    LEDGER.note_refusal(_declared(fn).name, period)


def refusals() -> dict[str, str]:
    """The periods refused so far, per AI function (a copy): the night compares them to say a refusal."""
    return dict(LEDGER.state["refusals"])


def stored(store: Store, fn: IAFunction, entry: str | None = None) -> dict:
    """What `store_answer` wrote for `fn` (and `entry`), {} when nothing."""
    doc = store.doc(fn.document)
    return doc if entry is None else doc.get(ENTRIES, {}).get(entry, {})
