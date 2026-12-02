"""Meross diagnostic (#700): what the Meross cloud sees of the account, in counts and codes only.

Run once, by hand, by the owner (workflow « Diagnostic », box « Prises Meross »). It answers the
hypotheses H1 to H8 of docs/etudes/meross-cloud.md § 3 in the PUBLIC log of GitHub Actions, so the
log holds no name, no uuid, no e-mail, no model, no date and no value: a pseudonym per device
(m0, m1…), yes / no per ability, counts, and the place of the last day of history (J, J-1…).

The library `meross_iot` (requirements-meross.txt, decision D107 a) is imported only by
`MerossCloud`, the thin adapter of collector/meross_cloud.py, shared with the Meross source of the
collection (#701) together with the guards of the log (AGENTS.md §5). Everything else is plain code
fed by any object with the same five methods: the tests give it a fake account as an INPUT, which
proves what is counted and printed, never that Meross answers this way (the real API is proved only
by the owner's run, gesture G1 of docs/bmad/revues/v3.1-cadrage.md).

Guards (collector/meross_cloud.py), each seen red in tests/test_meross_diag.py: the library's
loggers cut, every uuid and name registered in `redact` as soon as read, one login per run and the
logout in a `finally`.
"""

from __future__ import annotations

import asyncio
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from . import redact
from .meross_cloud import (
    ABILITY,
    CALL_TIMEOUT,
    CONSUMPTION,
    CONSUMPTIONX,
    DEFAULT_API_BASE,
    ELECTRICITY,
    LIBRARY_LOGGERS,
    LOGIN_TEXT,
    MISSING_LIBRARY,
    Cloud,
    Device,
    MerossCloud,
    abilities_of,
    classify,
    end_session,
    history_namespace,
    library_installed,
    list_devices,
    region_of,
    silence_library_logs,
    timed,
)

# Re-exported for the tests and the readers of this module (one definition, in meross_cloud).
__all__ = ["LIBRARY_LOGGERS", "Device", "classify", "region_of", "silence_library_logs"]

# The only abilities whose presence is printed.
SHOWN_ABILITIES = (CONSUMPTIONX, CONSUMPTION, ELECTRICITY)

HOME_TZ = ZoneInfo("Europe/Paris")


# ---------------------------------------------------------------- pure functions
def history_dates(payload: object, key: str) -> list[str] | None:
    """The dates of a `ConsumptionX` (`consumptionx`) or `Consumption` (`consumption`) answer:
    a list of `{"date": "AAAA-MM-JJ", "value": Wh}` (controller/mixins/consumption.py:21-45).
    None when the answer has not this form. The values are not kept."""
    if not isinstance(payload, dict) or not isinstance(payload.get(key), list):
        return None
    return [str(x.get("date", "")) if isinstance(x, dict) else "" for x in payload[key]]


def zero_days(payload: object, key: str) -> int:
    """How many days of the answer read 0 (a plug offline, or unplugged): a count, no value."""
    if not isinstance(payload, dict) or not isinstance(payload.get(key), list):
        return 0
    return sum(1 for x in payload[key] if isinstance(x, dict) and x.get("value") in (0, "0", 0.0))


def place(day: date, today: date) -> str:
    """J, J-1, J+1… : where `day` stands against `today`, with no date."""
    n = (today - day).days
    return "J" if n == 0 else (f"J-{n}" if n > 0 else f"J+{-n}")


@dataclass
class History:
    days: int = 0  # distinct readable days
    unreadable: int = 0
    first: date | None = None
    last: date | None = None
    gaps: int = 0  # days missing between the first and the last
    zeros: int = 0


def summarize_history(dates: Sequence[str], zeros: int = 0) -> History:
    days: set[date] = set()
    unreadable = 0
    for text in dates:
        try:
            days.add(date.fromisoformat(text))
        except ValueError:
            unreadable += 1
    if not days:
        return History(unreadable=unreadable, zeros=zeros)
    first, last = min(days), max(days)
    return History(len(days), unreadable, first, last, (last - first).days + 1 - len(days), zeros)


@dataclass
class Plug:
    online: bool
    abilities: frozenset[str] | None = None
    ability_error: str | None = None
    history_key: str | None = None  # "consumptionx" / "consumption" when asked
    history: History | None = None
    history_error: str | None = None


@dataclass
class Result:
    login: str = ""
    region: str | None = None  # the region Meross pointed to (code 1030), when it did
    devices: int | None = None
    online: int | None = None
    plugs: list[Plug] = field(default_factory=list)
    list_error: str | None = None
    logout: str | None = None  # "ok", an error code, or None when there was no session


def _yes(flag: bool) -> str:
    return "oui" if flag else "non"


def report_lines(r: Result, now: datetime) -> list[str]:
    """The whole public log of the diagnostic: codes, counts, pseudonyms, yes / no, J-n. Pure."""
    utc_day = now.astimezone(UTC).date()
    home_day = now.astimezone(HOME_TZ).date()
    login = LOGIN_TEXT.get(r.login, f"échec ({r.login})")
    if r.region and r.login == "ok":
        login += f" (après redirection vers la région {r.region}, code 1030)"
    lines = ["Prises Meross (#700) : ce que voit le cloud, sans nom, identifiant ni valeur.", f"Connexion : {login}"]
    if r.logout is not None:
        lines.append(f"Déconnexion : {'faite' if r.logout == 'ok' else 'échec (' + r.logout + ')'}")
    if r.list_error:
        lines.append(f"Liste des appareils : échec ({r.list_error})")
    if r.devices is not None:
        lines.append(f"Appareils du compte : {r.devices}, dont en ligne : {r.online}")
    hour = f"{now.astimezone(UTC):%H}"
    lines.append(f"Date du runner : J = jour UTC ({hour} h UTC) ; jour de Paris = J{_shift(home_day, utc_day)}")
    for i, p in enumerate(r.plugs):
        lines.append(_plug_line(f"m{i}", p, utc_day))
    lines += ["", "Réponses aux hypothèses (docs/etudes/meross-cloud.md § 3) :"]
    lines += [f"  {h} : {text}" for h, text in answers(r, utc_day)]
    return lines


def _shift(day: date, ref: date) -> str:
    n = (day - ref).days
    return "" if n == 0 else (f"+{n}" if n > 0 else str(n))


def _plug_line(alias: str, p: Plug, today: date) -> str:
    if not p.online:
        return f"  {alias} : hors ligne (pas interrogé)"
    if p.abilities is None:
        return f"  {alias} : en ligne, capacités sans réponse ({p.ability_error or 'forme inconnue'})"
    caps = ", ".join(f"{name.rsplit('.', 1)[1]} {_yes(name in p.abilities)}" for name in SHOWN_ABILITIES)
    text = f"  {alias} : en ligne ; {caps}"
    if p.history_error:
        text += f" ; historique : échec ({p.history_error})"
    elif p.history is not None:
        h = p.history
        if h.days == 0:
            text += " ; historique : 0 jour"
        else:
            text += (
                f" ; historique : {h.days} jours, de {place(h.first, today)} à {place(h.last, today)}"  # type: ignore[arg-type]
                f" (manquants : {h.gaps}, à zéro : {h.zeros})"
            )
        if h.unreadable:
            text += f", {h.unreadable} dates illisibles"
    return text


def answers(r: Result, today: date) -> list[tuple[str, str]]:
    """H1 to H8 in plain words, from the counts only."""
    if r.login != "ok":
        h7 = "non : le compte demande la double authentification (D106)" if r.login == "mfa" else "pas de réponse"
        if r.login == "mfa-faux":
            h7 = "non : double authentification active (D106)"
        rest = f"pas de réponse (connexion : {r.login})"
        return [*((h, rest) for h in ("H1", "H2", "H3", "H4", "H5")), ("H6", "geste du propriétaire (G4)"),
                ("H7", h7), ("H8", _h8(r))]  # fmt: skip
    asked = [p for p in r.plugs if p.online]
    answered = [p for p in asked if p.abilities is not None]
    with_x = [p for p in answered if CONSUMPTIONX in p.abilities]  # type: ignore[operator]
    with_hist = [p for p in r.plugs if p.history is not None and p.history.days]
    if r.devices is None:
        h1 = "pas de réponse (liste des appareils en échec)"
    else:
        h1 = f"{_yes(bool(r.devices))} ({r.devices} appareils dans le compte, {r.online} en ligne)"
    h2 = (
        f"{_yes(bool(answered))} ({len(answered)} sur {len(asked)} appareils en ligne répondent au courtier MQTT)"
        if asked
        else "pas de réponse (aucun appareil en ligne)"
    )
    h3 = (
        f"{_yes(bool(with_x))} ({len(with_x)} sur {len(answered)} annoncent ConsumptionX)"
        if answered
        else "pas de réponse"
    )
    if with_hist:
        h4 = "jours rendus par appareil : " + ", ".join(str(p.history.days) for p in with_hist)  # type: ignore[union-attr]
        lasts = sorted({place(p.history.last, today) for p in with_hist})  # type: ignore[arg-type,union-attr]
        current = any(p.history.last == today for p in with_hist)  # type: ignore[union-attr]
        h5 = f"dernier jour : {', '.join(lasts)} ; le jour en cours (UTC) figure : {_yes(current)}"
    else:
        h4 = h5 = "pas de réponse (aucun historique lu)"
    return [("H1", h1), ("H2", h2), ("H3", h3), ("H4", h4), ("H5", h5), ("H6", "geste du propriétaire (G4)"),
            ("H7", "oui : connexion sans double authentification"), ("H8", _h8(r))]  # fmt: skip


def _h8(r: Result) -> str:
    if r.login in ("1028", "1301"):
        return f"non pour ce lancement (code {r.login})"
    if r.login != "ok":
        return "pas de réponse"
    if r.logout != "ok":
        return f"à surveiller : déconnexion en échec ({r.logout})"
    return (
        "oui pour ce lancement (une connexion, une déconnexion, ni 1028 ni 1301) ; "
        "les nuits de collecte le confirmeront"
    )


# ---------------------------------------------------------------- the run
async def diagnose(cloud: Cloud, timeout: float = CALL_TIMEOUT) -> Result:
    """One login, the device list, per online device its abilities and, when announced, its daily
    history; the MQTT clients closed and the logout made in a `finally`, whatever happens."""
    r = Result()
    logged_in = False
    try:
        try:
            await timed(cloud.login(), timeout)
        except Exception as err:  # noqa: BLE001 - every failure is a code in the report
            r.login = classify(err)
            return r
        logged_in = True
        r.login, r.region = "ok", cloud.region
        try:
            devices = await list_devices(cloud, timeout)
        except Exception as err:  # noqa: BLE001
            r.list_error = classify(err)
            return r
        r.devices, r.online = len(devices), sum(1 for d in devices if d.online)
        for d in devices:
            r.plugs.append(await _plug(cloud, d, timeout))
        return r
    finally:
        outcome = await end_session(cloud, timeout)
        if logged_in:  # reported only after a login that succeeded
            r.logout = outcome


async def _plug(cloud: Cloud, d: Device, timeout: float) -> Plug:
    p = Plug(online=d.online)
    if not d.online:  # manager.py:437-449: an offline device is not asked
        return p
    try:
        p.abilities = abilities_of(await timed(cloud.ask(d, ABILITY, {}), timeout))
    except Exception as err:  # noqa: BLE001
        p.ability_error = classify(err)
        return p
    if p.abilities is None:
        return p
    wanted = history_namespace(p.abilities)
    if wanted is None:
        return p
    namespace, p.history_key = wanted
    try:
        answer = await timed(cloud.ask(d, namespace, {"channel": 0}), timeout)
    except Exception as err:  # noqa: BLE001
        p.history_error = classify(err)
        return p
    dates = history_dates(answer, p.history_key)
    if dates is None:
        p.history_error = "forme inconnue"
    else:
        p.history = summarize_history(dates, zero_days(answer, p.history_key))
    return p


def run(email: str, password: str, api_base: str = "", now: datetime | None = None, cloud: Cloud | None = None) -> str:
    """The command `python -m collector meross-diagnostic`: the report, as printed."""
    silence_library_logs()
    redact.register(email, password)
    if cloud is None:
        if not (email and password):
            raise SystemExit(
                "Diagnostic Meross : les secrets MEROSS_EMAIL et MEROSS_PASSWORD sont à créer "
                "(GitHub → Settings → Secrets and variables → Actions), rien n'a été envoyé à Meross."
            )
        if not library_installed():
            raise SystemExit(
                f"Diagnostic Meross : {MISSING_LIBRARY} "
                "(pip install --require-hashes -r requirements-lock.txt -r requirements-meross.txt)."
            )
        cloud = MerossCloud(email, password, (api_base or DEFAULT_API_BASE).rstrip("/"))
    result = asyncio.run(diagnose(cloud))
    return "\n".join(report_lines(result, now or datetime.now(UTC)))
