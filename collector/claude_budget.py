"""The budget guards of the calls to Claude (#729): part of the harness, called by `collector/claude.py`
alone (`_before_call`, `_after_call`), around every request. One rule, one place (AGENTS.md §5).

On top of the per-run cap (`METER`, MAX_CALLS_IA) and of the spending limit the owner sets in the
Anthropic Console, three guards are checked BEFORE every request:

- the cap of the day: `IA_MAX_APPELS_JOUR` requests a day (UTC), whatever their cost;
- the budget of the month: `IA_BUDGET_MOIS_USD`, estimated from the tokens (`claude.add_usage`);
- the circuit breaker: more than BURST_CALLS_HOUR requests in one hour, more than BURST_RUNS_DAY runs
  calling Claude the same day, or one request costing more than ANOMALY_FACTOR times the median of the
  known ones OF THE SAME AI FUNCTION (the monthly analysis is not compared with a short note of the
  day) and, for an agent, of the same kind of turn (tool call or text, #1121). Once tripped, every
  request is refused until the owner sets the repository variable `IA_REARMER` to a date (the day of
  the rearming): it never resumes by itself.

A cap or the breaker raises `IABlocked` before the request leaves: the collection goes on, the source
`ia` says « budget atteint » or « IA coupée », and the workflow opens the issue « 🛑 IA bloquée :
budget ou rafale » from `alert_lines` (counts and dates, never an amount).

The ledger (`LEDGER.state`, kept in the encrypted meta as `ia_budget`) counts, per day, per month and
per AI function: requests, tokens and estimated cost. Nothing of it reaches the log but counts. It also
keeps, per AI function, the last period the model refused (`refusals`, #821): `claude.due` does not ask
it again for that period, so a refusal is paid once, not every night until the end of the month.

The meta is written at the end of the collection only. So that a night that is not saved does not forget
what it spent (#1185), the ledger is also written, encrypted like data/, at every change to IA_LEDGER_FILE:
collect.yml keeps that file in an Actions cache when the night's commit failed, and `open_ledger` starts
from it when it is ahead of the meta (`at`, the time of the last change). A change of passphrase would
leave that file unreadable: `rekey` takes it into the meta first (`take_kept`, #1190).

The values are proposals (D112, « proposée, à confirmer »): repository variables override them.
"""

from __future__ import annotations

import json
import logging
import os
import statistics
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from .crypto import decrypt_json, encrypt_json
from .reglages import _warn
from .storage import Store

log = logging.getLogger(__name__)

# D112, proposed, to be confirmed by the owner: the defaults when the repository variable is empty.
DEFAULT_MAX_CALLS_DAY = 20  # IA_MAX_APPELS_JOUR
DEFAULT_BUDGET_MONTH_USD = 2.0  # IA_BUDGET_MOIS_USD
BURST_CALLS_HOUR = 10  # the breaker trips beyond 10 requests in one hour
BURST_RUNS_DAY = 4  # ... beyond 4 runs calling Claude the same day
ANOMALY_FACTOR = 5.0  # ... on a request costing more than 5 times the median of the known ones, per function
ANOMALY_MIN_KNOWN = 3  # the median means something from 3 billed requests of that function on
KEEP_DAYS = 62
KEEP_MONTHS = 24
KEEP_COSTS = 50  # per function
TOKENS = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")

ENV_DAY = "IA_MAX_APPELS_JOUR"
ENV_MONTH = "IA_BUDGET_MOIS_USD"
ENV_REARM = "IA_REARMER"
ENV_FILE = "IA_LEDGER_FILE"  # #1185: where the ledger is kept during the run (collect.yml)
UNREADABLE = "unreadable"  # #1190: the nonce of a kept file already said unreadable, or taken in by `rekey`

# What each guard says in the public log, the issue and the app: counts and names, never an amount.
REASONS = {
    "plafond-jour": "plafond d'appels du jour atteint (" + ENV_DAY + ")",
    "budget-mois": "budget du mois atteint (" + ENV_MONTH + ")",
    "rafale-heure": f"plus de {BURST_CALLS_HOUR} appels en une heure",
    "runs-jour": f"plus de {BURST_RUNS_DAY} collectes appelant Claude le même jour",
    "cout-anormal": (
        f"un appel a coûté plus de {ANOMALY_FACTOR:g} fois la médiane des appels connus de la même fonction"
    ),
}
BREAKER_GUARDS = ("rafale-heure", "runs-jour", "cout-anormal")
REARM_HOW = (
    f"variable de dépôt {ENV_REARM} = la date du jour (AAAA-MM-JJ), dans Settings → Secrets and variables → "
    "Actions → Variables, puis relancer la collecte"
)


class IABlocked(RuntimeError):
    """The request is not made. The message is safe for the public log (no amount)."""

    def __init__(self, guard: str) -> None:
        self.guard = guard
        self.breaker = guard in BREAKER_GUARDS
        prefix = "IA coupée par le disjoncteur" if self.breaker else "budget atteint"
        super().__init__(f"{prefix} : {REASONS[guard]}")


def _int_env(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    return int(raw) if raw.isdigit() else default


def _float_env(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip().replace(",", ".")
    try:
        value = float(raw)
    except ValueError:
        return default
    return value if value >= 0 else default


def _period(section: dict, key: str) -> dict:
    entry = section.setdefault(key, {})
    entry.setdefault("calls", 0)
    entry.setdefault("cost_usd", 0.0)
    for k in TOKENS:
        entry.setdefault(k, 0)
    entry.setdefault("functions", {})
    return entry


def _add(entry: dict, name: str, calls: int, usage: dict | None) -> None:
    fn = entry["functions"].setdefault(name, {"calls": 0, "cost_usd": 0.0, "tokens": 0})
    entry["calls"] += calls
    fn["calls"] += calls
    if usage:
        cost = float(usage.get("cost_usd") or 0.0)
        entry["cost_usd"] = round(entry["cost_usd"] + cost, 6)
        fn["cost_usd"] = round(fn["cost_usd"] + cost, 6)
        for k in TOKENS:
            n = int(usage.get(k) or 0)
            entry[k] += n
            fn["tokens"] += n


def _costs_by_function(raw: object) -> dict[str, list[float]]:
    """The billed costs kept per AI function. A ledger saved before (one list for every function, code
    review of 03/12, H2) is dropped: its costs cannot be told apart, each function rebuilds its median."""
    if not isinstance(raw, dict):
        return {}
    return {
        name: [c for c in costs if isinstance(c, int | float) and not isinstance(c, bool) and c > 0][-KEEP_COSTS:]
        for name, costs in raw.items()
        if isinstance(name, str) and isinstance(costs, list)
    }


class Ledger:
    """The spending of the calls to Claude and the state of the breaker; one per process (`LEDGER`),
    opened by the collection from the previous meta (`open`), saved back by it (`state`)."""

    def __init__(self) -> None:
        self.open(None)

    def open(
        self,
        previous: dict | None,
        now: Callable[[], datetime] | None = None,
        keep: Callable[[dict], None] | None = None,
    ) -> None:
        """Starts a run: the previous ledger, the caps of the environment, and the rearming
        (`IA_REARMER`) applied when it is a new date not older than the trip. `keep` is given the
        state at every change (#1185)."""
        prev = previous if isinstance(previous, dict) else {}
        self.state: dict = {
            "days": {k: dict(v) for k, v in (prev.get("days") or {}).items() if isinstance(v, dict)},
            "months": {k: dict(v) for k, v in (prev.get("months") or {}).items() if isinstance(v, dict)},
            "recent": [t for t in prev.get("recent") or [] if isinstance(t, str)],
            "costs": _costs_by_function(prev.get("costs")),
            "window": dict(prev.get("window") or {}),
            "refusals": {
                k: v
                for k, v in (prev["refusals"] if isinstance(prev.get("refusals"), dict) else {}).items()
                if isinstance(k, str) and isinstance(v, str)
            },
        }
        for k in ("breaker", "rearmed", "at", UNREADABLE):
            if prev.get(k):
                self.state[k] = prev[k]
        self._now = now or (lambda: datetime.now(UTC))
        self._keep = keep
        self.max_day = _int_env(ENV_DAY, DEFAULT_MAX_CALLS_DAY)
        self.budget_month = _float_env(ENV_MONTH, DEFAULT_BUDGET_MONTH_USD)
        self.state["limits"] = {"day_calls": self.max_day, "month_usd": self.budget_month}
        self.run_counted = False
        self.blocked: IABlocked | None = None
        self.rearmed_now = self._rearm(os.environ.get(ENV_REARM, "").strip())

    def _changed(self) -> None:
        """#1185: dates the state, and keeps it at once."""
        self.state["at"] = self._now().isoformat(timespec="seconds")
        if self._keep:
            self._keep(self.state)

    # ------------------------------------------------------------------ rearming
    def _rearm(self, raw: str) -> bool:
        breaker = self.state.get("breaker")
        if not breaker or not raw:
            return False
        try:
            day = date.fromisoformat(raw).isoformat()
        except ValueError:
            log.warning("%s illisible : date AAAA-MM-JJ attendue, l'IA reste coupée", ENV_REARM)
            return False
        # An old value left in place never rearms a later trip, nor the same value twice.
        if day < str(breaker.get("since", ""))[:10] or day == self.state.get("rearmed"):
            return False
        del self.state["breaker"]
        self.state["rearmed"] = day
        self.state["recent"], self.state["window"] = [], {}
        self._changed()
        log.info("IA réarmée par %s", ENV_REARM)
        return True

    # ------------------------------------------------------------------ the guards
    def _block(self, guard: str) -> IABlocked:
        self.blocked = IABlocked(guard)
        return self.blocked

    def _trip(self, guard: str, now: datetime) -> IABlocked:
        self.state["breaker"] = {"since": now.isoformat(timespec="seconds"), "reason": guard}
        self._changed()
        log.warning("IA coupée par le disjoncteur : %s", REASONS[guard])
        return self._block(guard)

    def before_call(self, name: str) -> None:
        """Raises IABlocked when a cap is reached or the breaker is (or becomes) open. Checks only:
        `record` counts the request once the per-run cap has let it through."""
        now = self._now()
        if self.state.get("breaker"):
            raise self._block(self.state["breaker"].get("reason", "rafale-heure"))
        day = self.state["days"].get(now.date().isoformat(), {})
        if int(day.get("calls", 0)) >= self.max_day:
            raise self._block("plafond-jour")
        if float(self.state["months"].get(now.strftime("%Y-%m"), {}).get("cost_usd", 0.0)) >= self.budget_month:
            raise self._block("budget-mois")
        if len(self._last_hour(now)) >= BURST_CALLS_HOUR:
            raise self._trip("rafale-heure", now)
        window = self.state["window"]
        runs = int(window.get("runs", 0)) if window.get("day") == now.date().isoformat() else 0
        if not self.run_counted and runs >= BURST_RUNS_DAY:
            raise self._trip("runs-jour", now)

    def headroom(self) -> int:
        """#793: how many requests may still be made now, before a cap or the breaker's hourly burst:
        0 with the breaker open, the month's budget spent, or one run too many today."""
        now = self._now()
        today = now.date().isoformat()
        window = self.state["window"]
        runs = int(window.get("runs", 0)) if window.get("day") == today else 0
        if (
            self.state.get("breaker")
            or (not self.run_counted and runs >= BURST_RUNS_DAY)
            or float(self.state["months"].get(now.strftime("%Y-%m"), {}).get("cost_usd", 0.0)) >= self.budget_month
        ):
            return 0
        day = self.state["days"].get(today, {})
        return max(0, min(self.max_day - int(day.get("calls", 0)), BURST_CALLS_HOUR - len(self._last_hour(now))))

    def month_cost(self, name: str) -> float:
        """#793: the dollars spent by the function `name` this month, its follow-up turns included."""
        functions = self.state["months"].get(self._now().strftime("%Y-%m"), {}).get("functions", {})
        return sum(float(v.get("cost_usd", 0.0)) for k, v in functions.items() if k in (name, f"{name}:suite"))

    def record(self, name: str) -> None:
        """Counts one request as made, before it leaves (a request that fails is still a request)."""
        now = self._now()
        today = now.date().isoformat()
        day = _period(self.state["days"], today)
        if not self.run_counted:
            window = self.state["window"]
            if window.get("day") != today:
                window.clear()
                window.update({"day": today, "runs": 0})
            window["runs"] += 1
            day["runs"] = int(day.get("runs", 0)) + 1
            self.run_counted = True
        self.state["recent"] = [*self._last_hour(now), now.isoformat(timespec="seconds")]
        _add(day, name, 1, None)
        _add(_period(self.state["months"], now.strftime("%Y-%m")), name, 1, None)
        self._prune()
        self._changed()

    def _last_hour(self, now: datetime) -> list[str]:
        hour_ago = now - timedelta(hours=1)
        return [t for t in self.state["recent"] if datetime.fromisoformat(t) > hour_ago]

    def after_call(self, name: str, usage: dict | None, kind: str | None = None) -> None:
        """Tokens and cost of one request (None for the free key check). A cost far above the median of
        the known ones of the same `kind` (`name` by default; #1121: an agent's tool turns and its texts
        apart) trips the breaker: this request is made, the next ones are not."""
        if not usage:
            return
        now = self._now()
        _add(_period(self.state["days"], now.date().isoformat()), name, 0, usage)
        _add(_period(self.state["months"], now.strftime("%Y-%m")), name, 0, usage)
        cost = float(usage.get("cost_usd") or 0.0)
        kind = kind or name
        known = self.state["costs"].get(kind, [])
        if len(known) >= ANOMALY_MIN_KNOWN and cost > ANOMALY_FACTOR * statistics.median(known):
            self._trip("cout-anormal", now)
        if cost > 0:
            self.state["costs"][kind] = [*known, round(cost, 6)][-KEEP_COSTS:]
        self._changed()

    def note_refusal(self, name: str, period: str) -> None:
        """#821: the model refused `name` for `period` (a month, or a day), or gave no text (#1178):
        one entry per function, the last one. A period, never a text nor a value."""
        self.state["refusals"][name] = period
        self._changed()

    def refused(self, name: str) -> str | None:
        """The last period the model refused for `name`, None when none."""
        return self.state["refusals"].get(name)

    def _prune(self) -> None:
        days = sorted(self.state["days"])
        for k in days[:-KEEP_DAYS]:
            del self.state["days"][k]
        months = sorted(self.state["months"])
        for k in months[:-KEEP_MONTHS]:
            del self.state["months"][k]

    # ------------------------------------------------------------------ what is said
    def blocks(self) -> list[str]:
        """The guards that hold the AI now: the breaker, or a cap reached by this run or the ledger."""
        now = self._now()
        out = []
        if self.state.get("breaker"):
            out.append(self.state["breaker"].get("reason", "rafale-heure"))
        day = self.state["days"].get(now.date().isoformat(), {})
        if int(day.get("calls", 0)) >= self.max_day:
            out.append("plafond-jour")
        if float(self.state["months"].get(now.strftime("%Y-%m"), {}).get("cost_usd", 0.0)) >= self.budget_month:
            out.append("budget-mois")
        if self.blocked and self.blocked.guard not in out:
            out.append(self.blocked.guard)
        return out

    def alert_lines(self) -> list[str]:
        """The lines of the public issue « 🛑 IA bloquée » (empty: the issue is closed). A guard, a date,
        what to do: never an amount, a token count or a name."""
        lines = []
        for guard in self.blocks():
            if guard in BREAKER_GUARDS:
                since = str(self.state.get("breaker", {}).get("since", ""))[:10] or "?"
                lines.append(
                    f"IA coupée par le disjoncteur depuis le {since} : {REASONS[guard]}. Elle ne repart pas seule. "
                    f"Pour réarmer : {REARM_HOW}."
                )
            elif guard == "plafond-jour":
                lines.append(f"IA en pause : {REASONS[guard]}. Elle reprend le lendemain (UTC).")
            else:
                lines.append(
                    f"IA en pause : {REASONS[guard]}. Elle reprend le 1er du mois suivant, "
                    f"ou plus tôt si la variable {ENV_MONTH} est relevée."
                )
        return lines

    def snapshot(self, configured: bool = True) -> dict:
        """What the collection keeps in the encrypted meta (`ia_budget`): the ledger, the caps, and the
        lines of the alert, which the app shows as they are (one text: the issue and the app). None
        without a key (`configured`): nothing is held back any more (#1190)."""
        return {**self.state, "alerts": self.alert_lines() if configured else []}


# One collection per process: a single ledger (opened by the collection, like METER).
LEDGER = Ledger()


def _nonce(path: Path) -> str:
    """What tells one kept file from another without opening it: public, new at each encryption."""
    try:
        return str(json.loads(path.read_text(encoding="utf-8")).get("iv") or "?")
    except (OSError, ValueError, AttributeError):
        return "?"


def _read_kept(path: Path, passphrase: str) -> tuple[dict | None, str | None]:
    """(the ledger of a run that could not be saved, None), (None, None) when there is no file, or (None, the
    nonce of the file) when it cannot be opened (another passphrase)."""
    try:
        kept = decrypt_json(json.loads(path.read_text(encoding="utf-8")), passphrase)
    except FileNotFoundError:
        return None, None
    except Exception:  # noqa: BLE001 - never lose the night because of it
        return None, _nonce(path)
    return (kept, None) if isinstance(kept, dict) else (None, _nonce(path))


def _furthest(saved: dict | None, kept: dict | None) -> dict | None:
    """#1185: the ledger of the two that went further."""
    return kept if kept and str(kept.get("at") or "") > str((saved or {}).get("at") or "") else saved


LOST = (
    "Dépense IA d'une nuit non enregistrée illisible (autre phrase de passe ?), ignorée : "
    "les plafonds comptent à partir de la dernière nuit enregistrée"
)


def take_kept(meta: dict, path: Path, passphrase: str) -> str | None:
    """#1190, `rekey`: the kept ledger, sealed with the passphrase that goes away, taken into `meta` when it
    went further; its file is then known (`UNREADABLE`) and the next nights ignore it. Returns what to say."""
    saved = meta.get("ia_budget")
    kept, unreadable = _read_kept(path, passphrase)
    if kept is None:  # not marked: the collection says it too
        return LOST if unreadable and unreadable != (saved or {}).get(UNREADABLE) else None
    ahead = _furthest(saved, kept) is not saved
    meta["ia_budget"] = {**(kept if ahead else saved or {}), UNREADABLE: _nonce(path)}
    return "Dépense IA d'une nuit non enregistrée reprise dans les données." if ahead else None


def _write_kept(store: Store, path: Path, state: dict) -> None:
    try:
        sealed = json.dumps(encrypt_json(state, store.passphrase, store.salt, store.kdf))
        part = path.with_name(path.name + ".part")  # whole or absent: the step may be cut at any time
        part.write_text(sealed + "\n", encoding="utf-8")
        part.replace(path)
    except Exception as err:  # noqa: BLE001 - never lose the night because of it (the type only)
        log.warning("Dépense IA non gardée à part (%s)", type(err).__name__)


def open_ledger(store: Store) -> None:
    """Opens LEDGER for a run: from the meta, or from IA_LEDGER_FILE when a run that was not saved
    went further (#1185), and keeps it there at every change. Without the variable: the meta alone."""
    saved = store.meta.get("ia_budget")
    name = os.environ.get(ENV_FILE, "").strip()
    if not name:
        LEDGER.open(saved)
        return
    path = Path(name)
    kept, unreadable = _read_kept(path, store.passphrase)
    if unreadable and unreadable != (saved or {}).get(UNREADABLE):
        # once per file: the cache keeps an old one as long as each night reads it
        _warn(LOST)
        saved = {**(saved or {}), UNREADABLE: unreadable}
    furthest = _furthest(saved, kept)
    if furthest is not saved:
        log.info("Dépense IA reprise d'une collecte non enregistrée")
    LEDGER.open(furthest, keep=lambda state: _write_kept(store, path, state))


NO_KEY = "sans-cle"  # the whole IA_ALERT_FILE without a key: the issue is closed, and says why


def write_alert_file(lines: list[str], configured: bool = True) -> None:
    """IA_ALERT_FILE (collect.yml): the lines of the issue « 🛑 IA bloquée », empty when the AI runs,
    `NO_KEY` when the key was removed (#1190: a breaker left open held the issue open for ever)."""
    path = os.environ.get("IA_ALERT_FILE")
    if path:
        with open(path, "w", encoding="utf-8") as f:
            f.write("".join(f"- {line}\n" for line in lines) if configured else f"{NO_KEY}\n")
