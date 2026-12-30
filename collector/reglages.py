"""The household settings the collector reads in its environment, and the state of its tokens (#641).

- the settings written by the app (⚙ Mon logement), sealed as repository secrets: radiators stopped on
  purpose, wood bought, shared contract, plan of the house (#459, #497, #202);
- per source, the last success or failure and the lifetime of its token (`Sources`, S-1.7, S-1.12),
  and what the owner must renew;
- the files the workflow turns into an alert issue (devices, tokens to renew).

Moved out of ``collector/__main__.py`` without a change (#641); ``__main__`` imports these names back,
so ``python -m collector`` and the tests that read them there see the same objects. Messages go to the
public log: names of settings and sources only, never a value.
"""

from __future__ import annotations

import hashlib
import json
import os
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from . import redact
from .schema import FormatError

# #459: the household settings written by the app (⚙ Mon logement; #497: the shared contract and
# the cold alert too), sealed in the browser and stored as repository secrets (env NAME). Until
# migrated, an older plaintext repository variable of the same name is still read (env
# NAME_VARIABLE, see collect.yml), after the secret.
HOUSEHOLD_SETTINGS = ("STOPPED_ROOMS_JSON", "WOOD_JSON", "CONTRACT_JSON", "COLD_ALERT_JSON")
PLAIN_SUFFIX = "_VARIABLE"


def household_setting(name: str, warn: bool = True) -> str:
    """#459: the secret `name` first, else the plaintext variable left from before; a plaintext
    variable still present is reported in the log by its name only, never its value."""
    secret = os.environ.get(name, "").strip()
    plain = os.environ.get(name + PLAIN_SUFFIX, "").strip()
    if plain and warn:
        _warn(f"Variable en clair {name} encore présente : à migrer en secret depuis ⚙ Paramètres")
    return secret or plain


def household_setting_set(name: str) -> bool:
    """The setting is configured (possibly empty): the collection then records it in the meta."""
    return name in os.environ or name + PLAIN_SUFFIX in os.environ


def _flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() in ("1", "true", "oui", "yes")


def stopped_config(warn: bool = True) -> list[dict]:
    """#346: STOPPED_ROOMS_JSON (radiators switched off on purpose); [] when unset or invalid."""
    from .devices import StoppedError, parse_stopped

    raw = household_setting("STOPPED_ROOMS_JSON", warn)
    if not raw:
        return []
    try:
        return parse_stopped(raw)
    except StoppedError as err:
        _warn(f"Réglage STOPPED_ROOMS_JSON ignoré ({err})")
        return []


def wood_config() -> dict | None:
    """#366: WOOD_JSON (the wood bought for a stove); None when unset or invalid."""
    from .devices import WoodError, parse_wood

    raw = household_setting("WOOD_JSON")
    if not raw:
        return None
    try:
        return parse_wood(raw)
    except WoodError as err:
        _warn(f"Réglage WOOD_JSON ignoré ({err})")
        return None


# #1174: first line of DEVICE_FILE when only a part was measured (collect.yml).
PARTIEL = "partiel"


def alert_text(lines: list[str], judged: bool) -> str:
    """#1174: what an alert file says, as STANDBY_FILE does: the lines of the open alert, « normale »
    (measured, nothing to tell: the issue is closed), or empty (not measured: nothing changes)."""
    from .standby import NORMALE

    if lines:
        return "".join(f"- {line}\n" for line in lines)
    return f"{NORMALE}\n" if judged else ""


def write_device_file(lines: list[str], judged: bool = True) -> None:
    """Optional alert issue (#214, #215): module types, counts and dates, never a name or an id.
    `judged`: the state of the modules was read; otherwise the lines are only what is known."""
    path = os.environ.get("DEVICE_FILE")
    if path:
        head = f"{PARTIEL}\n" if lines and not judged else ""
        Path(path).write_text(head + alert_text(lines, judged), encoding="utf-8")


def write_refused_file(names: list[str]) -> None:
    """#855: the documents set aside by `Store.save` (names only), for the issue « La collecte échoue »:
    the night is kept, but a document refused every night must not stay a line of the log."""
    path = os.environ.get("REFUSED_FILE")
    if path:
        Path(path).write_text(", ".join(names), encoding="utf-8")


def _warn(msg: str) -> None:
    # "::warning::" shows up as an annotation on the GitHub Actions run (public log: redacted).
    msg = redact.redact(msg)
    print(f"::warning::{msg}" if os.environ.get("GITHUB_ACTIONS") else f"Attention : {msg}")


# Conso API consent / token lifetime when the token carries no date: 3 years (à vérifier).
LINKY_CONSENT_DAYS = 3 * 365
EXPIRY_WARNING_DAYS = 30
REMOVED_DAYS = 30  # a secret gone for longer is forgotten: its hash and first day are dropped
RENEW = {
    "linky": "nouvel accord sur conso.boris.sh, puis secret ENEDIS_TOKEN",
    "netatmo": "nouveau refresh token (scope read_station) sur dev.netatmo.com, puis secret NETATMO_REFRESH_TOKEN",
    "shelly": "nouvelle clé dans l'application Shelly (Clé d'autorisation cloud), puis secret SHELLY_AUTH_KEY",
    "meross": "nouveau mot de passe du compte Meross (sans double authentification, D106), puis secrets "
    "MEROSS_EMAIL et MEROSS_PASSWORD",
    "ia": "nouvelle clé sur platform.claude.com → Settings → API keys (ou crédit à recharger dans Billing si "
    "le solde est épuisé), puis secret ANTHROPIC_API_KEY",
}


class Sources:
    """Last success / failure per data source (S-1.7), kept in the encrypted meta.

    S-1.12: per credential, a short hash (never the secret), the date of its first success
    (`since`), `auth_expired` when the source refused it, with the day of the first refusal
    (`refused_since`, #1175), and `expires` when known or estimated (`expires_estimated`)."""

    def __init__(self, previous: dict | None) -> None:
        self.state: dict[str, dict] = {k: dict(v) for k, v in (previous or {}).items()}
        self.now = datetime.now(UTC).isoformat(timespec="seconds")
        self.used: set[str] = set()  # the sources whose secret was given to this collection

    def credential(self, name: str, secret: str) -> None:
        """A new secret (hash changed) starts a new lifetime."""
        self.used.add(name)
        digest = hashlib.sha256(secret.encode()).hexdigest()[:12]
        st = self.state.setdefault(name, {})
        aside = st.pop("removed", None) or {}  # #1190: the same secret, back after a night without it
        if aside.get("credential") == digest:
            st.update({k: v for k, v in aside.items() if k != "on"})
        if st.get("credential") != digest:
            for key in ("since", "auth_expired", "refused_since", "expires", "expires_estimated"):
                st.pop(key, None)
            st["credential"] = digest

    def ok(self, name: str, note: str | None = None) -> None:
        st = self.state.setdefault(name, {})
        st["ok"] = self.now
        st.pop("message", None)
        st.pop("auth_expired", None)
        st.pop("refused_since", None)
        st.pop("note", None)
        st.pop("format", None)
        if "credential" in st:
            st.setdefault("since", self.now[:10])
        if note:
            st["note"] = note[:160]  # informative, not an error

    def failed(self, name: str, message: str, auth: bool = False, err: Exception | None = None) -> None:
        st = self.state.setdefault(name, {})
        if auth or st.get("auth_expired"):  # a state from before #1175 only has its last failure
            st.setdefault("refused_since", (st.get("auth_expired") and st.get("error") or self.now)[:10])
        st["error"] = self.now
        st["message"] = message[:160]
        if auth:
            st["auth_expired"] = True
        if isinstance(err, FormatError):
            # S-1.13: which field changed (a path in the reference schema, never a value).
            st["format"] = f"{err.endpoint} · {err.field}"[:120]

    def error(self, name: str, err: Exception) -> None:
        # S-1.16 #263: only the messages of the safe error types (never a URL, body or id).
        self.failed(name, redact.safe_message(err), auth=getattr(err, "auth", False), err=err)

    def expiry(self, name: str, expires: str | None, issued: str | None = None, days: int | None = None) -> None:
        """Expiry date from the token itself, else estimated from its issue date or first success."""
        st = self.state.setdefault(name, {})
        start = issued or st.get("since")
        if expires:
            st["expires"], st["expires_estimated"] = expires, False
        elif start and days:
            st["expires"] = (date.fromisoformat(start) + timedelta(days=days)).isoformat()
            st["expires_estimated"] = True

    def forget_removed(self) -> None:
        """#1186: a source whose secret is gone (not `used` by this collection) asks for nothing more:
        neither its token nor its last failure is kept, only its last success. The Linky curve goes with
        the Linky token. #1190: the hash and the first day of the secret are set aside under `removed`, which
        nothing displays: a secret missing one night does not start a new lifetime when it comes back.
        After REMOVED_DAYS days (`on`: the first night without it), they are forgotten too."""
        today = self.now[:10]
        for name in list(self.state):
            token = name.removesuffix("-30min")
            if token not in RENEW or token in self.used:
                continue
            st = self.state[name]
            kept = {k: v for k, v in st.items() if k in ("ok", "note", "removed")}
            if "since" in st:
                kept["removed"] = {k: st[k] for k in ("credential", "since") if k in st}
            if "removed" in kept:
                kept["removed"] = {"on": today, **kept["removed"]}
                if date.fromisoformat(today) - date.fromisoformat(kept["removed"]["on"]) > timedelta(days=REMOVED_DAYS):
                    del kept["removed"]
            if "ok" in kept:
                self.state[name] = kept
            else:
                del self.state[name]

    def alerts(self, today: date | None = None) -> list[str]:
        return expiry_alerts(self.state, today or datetime.now(UTC).date())


def _days_left(st: dict, today: date) -> int | None:
    try:
        return (date.fromisoformat(st["expires"]) - today).days if st.get("expires") else None
    except (TypeError, ValueError):
        return None


def to_renew(state: dict[str, dict], today: date) -> list[str]:
    """#750: the sources whose token was refused, or expires within 30 days (or is past its date).

    The same rule as the app's header pill and Accueil (web/src/freshness.ts `toRenew`): both are
    tested on the shared cases of web/src/__fixtures__/renew-cases.json."""
    out = []
    for name, st in sorted(state.items()):
        left = _days_left(st, today)
        if st.get("auth_expired") or (left is not None and left <= EXPIRY_WARNING_DAYS):
            out.append(name)
    return out


def expiry_alerts(state: dict[str, dict], today: date) -> list[str]:
    """What the owner must renew: refused tokens, and tokens expiring within 30 days (`to_renew`).
    #1175: no day count, a line that changes every night would comment and notify every night."""
    out = []
    for name in to_renew(state, today):
        st = state[name]
        how = RENEW.get(name, "mettre à jour le secret")
        if st.get("auth_expired"):
            since = st.get("refused_since") or st.get("error", "?")[:10]
            out.append(f"Renouveler le jeton {name} : refusé depuis le {since} — {how}")
        else:
            left = _days_left(st, today)
            kind = "estimée" if st.get("expires_estimated") else "indiquée par le jeton"
            past = " (dépassée)" if left < 0 else ""
            out.append(f"Renouveler le jeton {name} : expiration {kind} le {st['expires']}{past} — {how}")
    return out


# S-12.1: contract shared between devices, from the repository secret CONTRACT_JSON (#497).
# Same lists as the web app (web/src/offers.ts and the CRE tariff files).
CONTRACT_OFFERS = ("edf-trv-hphc", "edf-trv-base")
CONTRACT_KVAS = (3, 6, 9, 12, 15, 18, 24, 30, 36)
CONTRACT_MAX_PERIODS = 50


class ContractError(ValueError):
    """Invalid CONTRACT_JSON. Messages never quote the values (public log)."""


def parse_contract(raw: str) -> list[dict]:
    """[{from, offer, kva}, ...] validated and normalised; raises ContractError."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as err:
        raise ContractError("JSON illisible") from err
    if not isinstance(data, list) or not data:
        raise ContractError("liste de périodes attendue")
    if len(data) > CONTRACT_MAX_PERIODS:
        raise ContractError(f"plus de {CONTRACT_MAX_PERIODS} périodes")
    out: list[dict] = []
    for i, p in enumerate(data, 1):
        if not isinstance(p, dict):
            raise ContractError(f"période {i} : objet attendu")
        day, offer, kva = p.get("from"), p.get("offer"), p.get("kva")
        try:
            if not isinstance(day, str) or len(day) != 10:
                raise ValueError
            date.fromisoformat(day)
        except ValueError:
            raise ContractError(f"période {i} : date AAAA-MM-JJ attendue") from None
        if offer not in CONTRACT_OFFERS:
            raise ContractError(f"période {i} : offre inconnue")
        if isinstance(kva, bool) or not isinstance(kva, int | float) or kva not in CONTRACT_KVAS:
            raise ContractError(f"période {i} : puissance non standard")
        if out and day <= out[-1]["from"]:
            raise ContractError(f"période {i} : dates non triées ou en double")
        out.append({"from": day, "offer": offer, "kva": int(kva)})
    return out


def shared_contract(previous: list[dict] | None) -> list[dict] | None:
    """CONTRACT_JSON if valid; the previous contract if invalid; None when the setting is unset."""
    raw = household_setting("CONTRACT_JSON")
    if not raw:
        return None
    try:
        return parse_contract(raw)
    except ContractError as err:
        _warn(f"Réglage CONTRACT_JSON ignoré ({err}) : le contrat partagé précédent est conservé")
        return previous


def shared_offpeak(previous: list[dict] | None) -> list[dict] | None:
    """#794: OFFPEAK_JSON (the off-peak ranges typed in the app) if valid; the previous ones if invalid;
    None when the secret is unset."""
    from .offpeak import OffPeakError, parse_ranges

    raw = os.environ.get("OFFPEAK_JSON", "").strip()
    if not raw:
        return None
    try:
        return parse_ranges(raw)
    except OffPeakError as err:
        _warn(f"Secret OFFPEAK_JSON ignoré ({err}) : les plages précédentes sont conservées")
        return previous


def floor_plan(previous: dict | None) -> dict | None:
    """#202: FLOOR_PLAN_JSON (the plan of the house) if valid; the previous plan if invalid (a bad
    write never erases the drawing); None when the secret is unset."""
    from .floorplan import PlanError, parse_floor_plan

    raw = os.environ.get("FLOOR_PLAN_JSON", "").strip()
    if not raw:
        return None
    try:
        return parse_floor_plan(raw)
    except PlanError as err:
        _warn(f"Secret FLOOR_PLAN_JSON ignoré ({err}) : le plan précédent est conservé")
        return previous


def electric_panel(previous: dict | None, warn: bool = True) -> dict | None:
    """#1054: ELECTRIC_PANEL_JSON (the electrical panel) if valid; the previous panel if invalid;
    None when the secret is unset."""
    from .panel import PanelError, parse_panel

    raw = os.environ.get("ELECTRIC_PANEL_JSON", "").strip()
    if not raw:
        return None
    try:
        return parse_panel(raw)
    except PanelError as err:
        if warn:
            _warn(f"Secret ELECTRIC_PANEL_JSON ignoré ({err}) : le tableau précédent est conservé")
        return previous


def write_renew_file(alerts: list[str]) -> None:
    """S-1.12: credentials to renew, one per line, for the workflow's alert issue (never a value)."""
    path = os.environ.get("RENEW_FILE")
    if path:
        Path(path).write_text("".join(f"- {a}\n" for a in alerts), encoding="utf-8")
