"""Meross diagnostic (#700): what the Meross cloud sees of the account, in counts and codes only.

Run once, by hand, by the owner (workflow « Diagnostic », box « Prises Meross »). It answers the
hypotheses H1 to H8 of docs/etudes/meross-cloud.md § 3 in the PUBLIC log of GitHub Actions, so the
log holds no name, no uuid, no e-mail, no model, no date and no value: a pseudonym per device
(m0, m1…), yes / no per ability, counts, and the place of the last day of history (J, J-1…).

The library `meross_iot` (requirements-meross.txt, optional: decision D107 is open) is imported
only by `MerossCloud`, the thin adapter that talks to Meross. Everything else is plain code fed by
any object with the same five methods: the tests give it a fake account as an INPUT, which proves
what is counted and printed, never that Meross answers this way (the real API is proved only by the
owner's run, gesture G1 of docs/bmad/revues/v3.1-cadrage.md).

Guards, each seen red in tests/test_meross_diag.py:
- the loggers of the library are cut (no handler reached, no propagation): at INFO / WARNING it
  prints the name and uuid of each device, at DEBUG the token (étude § 2.5);
- every uuid and name read is registered in `redact` as soon as it is read, and `redact` masks any
  32-hex identifier (a Meross uuid);
- one login per run, and the logout in a `finally`, even on error (code 1301: too many tokens
  without logout may disable the account for a while).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from . import redact

# Loggers silenced for the whole run: the library, and the two it drives (MQTT, HTTP).
LIBRARY_LOGGERS = ("meross_iot", "paho", "aiohttp")

# meross_iot/http_api.py:106 (the three regional hosts); the European one by default.
API_HOSTS = {
    "eu": "https://iotx-eu.meross.com",
    "us": "https://iotx-us.meross.com",
    "ap": "https://iotx-ap.meross.com",
}
DEFAULT_API_BASE = API_HOSTS["eu"]

# meross_iot/model/enums.py:83, :106-108 (namespaces), the only abilities whose presence is printed.
ABILITY = "Appliance.System.Ability"
CONSUMPTIONX = "Appliance.Control.ConsumptionX"
CONSUMPTION = "Appliance.Control.Consumption"
ELECTRICITY = "Appliance.Control.Electricity"
SHOWN_ABILITIES = (CONSUMPTIONX, CONSUMPTION, ELECTRICITY)

# meross_iot/model/constants.py:3: 10 s per command; a margin on top for the MQTT connection, whose
# wait has no timeout of its own in the library (manager.py:182-210).
COMMAND_TIMEOUT = 10.0
CALL_TIMEOUT = 40.0

HOME_TZ = ZoneInfo("Europe/Paris")

# Login outcome codes, as printed (critère 2 of #700).
LOGIN_TEXT = {
    "ok": "réussie",
    "mfa": "double authentification demandée (code 1033) : arrêt, aucun code n'est attendu",
    "mfa-faux": "double authentification : code refusé (1032)",
    "refus": "identifiants refusés (1004 ou compte inconnu 1002)",
    "region": "autre région (1030), hôte indiqué par Meross inconnu",
    "1028": "requêtes trop fréquentes (1028)",
    "1301": "trop de jetons émis sans déconnexion (1301) : compte peut-être suspendu un temps",
    "delai": "délai dépassé",
}


# ---------------------------------------------------------------- logs
def silence_library_logs(names: Iterable[str] = LIBRARY_LOGGERS) -> None:
    """No record of these loggers ever reaches a handler: level above CRITICAL (the record is not
    even created), a null handler (no `logging.lastResort`) and no propagation to the root.

    meross_iot/manager.py:51 calls `logging.basicConfig(level=INFO, stream=sys.stdout)` when it is
    imported: a no-op after the collector's own basicConfig, and these loggers are cut anyway."""
    for name in names:
        logger = logging.getLogger(name)
        logger.handlers[:] = [logging.NullHandler()]
        logger.propagate = False
        logger.setLevel(logging.CRITICAL + 1)


# ---------------------------------------------------------------- pure functions
def classify(err: BaseException) -> str:
    """The code of an error of the library, from its type and its `error_code` only (never its
    message, which may hold the whole API response: http_api.py:361).

    Types and codes: meross_iot/model/http/exception.py (BadLoginException, MissingMFA, WrongMFA,
    BadDomainException, TooManyTokensException, HttpApiError.error_code) and
    model/http/error_codes.py:81, :84, :90-94, :174."""
    if isinstance(err, TimeoutError | asyncio.TimeoutError):
        return "delai"
    names = [k.__name__ for k in type(err).__mro__]
    if "MissingMFA" in names:
        return "mfa"
    if "WrongMFA" in names:
        return "mfa-faux"
    if "BadLoginException" in names:
        return "refus"
    if "BadDomainException" in names:
        return "region"
    if "TooManyTokensException" in names:
        return "1301"
    if "CommandTimeoutError" in names:
        return "delai"
    code = getattr(err, "error_code", None)
    code = getattr(code, "value", code)
    if isinstance(code, int) and not isinstance(code, bool):
        return {1033: "mfa", 1032: "mfa-faux", 1028: "1028", 1301: "1301", 1030: "region"}.get(code, str(code))
    return type(err).__name__


def region_of(host: object) -> str | None:
    """eu / us / ap for one of the three known hosts (http_api.py:106), else None."""
    m = re.fullmatch(r"(?:https?://)?iotx-(eu|us|ap)\.meross\.com/?", str(host or "").strip(), re.I)
    return m.group(1).lower() if m else None


def abilities_of(payload: object) -> frozenset[str] | None:
    """The ability names of an `Appliance.System.Ability` answer: `{"ability": {name: {...}}}`
    (manager.py:437-449). None when the answer has not this form."""
    if not isinstance(payload, dict) or not isinstance(payload.get("ability"), dict):
        return None
    return frozenset(str(k) for k in payload["ability"])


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
class Device:
    """One device of the account as read from `devList` (model/http/device.py:16-24); `uuid` and
    `name` are registered in `redact` as soon as they are read and never printed."""

    uuid: str
    name: str
    online: bool
    host: str = ""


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
class Cloud(Protocol):
    region: str | None

    async def login(self) -> None: ...
    async def devices(self) -> list[Device]: ...
    async def ask(self, device: Device, namespace: str, payload: dict) -> Any: ...
    async def logout(self) -> None: ...
    def close(self) -> None: ...


async def _timed(coro: Any, seconds: float) -> Any:
    return await asyncio.wait_for(coro, seconds)


async def diagnose(cloud: Cloud, timeout: float = CALL_TIMEOUT) -> Result:
    """One login, the device list, per online device its abilities and, when announced, its daily
    history; the MQTT clients closed and the logout made in a `finally`, whatever happens."""
    r = Result()
    logged_in = False
    try:
        try:
            await _timed(cloud.login(), timeout)
        except Exception as err:  # noqa: BLE001 - every failure is a code in the report
            r.login = classify(err)
            return r
        logged_in = True
        r.login, r.region = "ok", cloud.region
        try:
            devices = await _timed(cloud.devices(), timeout)
        except Exception as err:  # noqa: BLE001
            r.list_error = classify(err)
            return r
        for d in devices:  # registered before anything else can print them
            redact.register(d.uuid, d.name)
        r.devices, r.online = len(devices), sum(1 for d in devices if d.online)
        for d in devices:
            r.plugs.append(await _plug(cloud, d, timeout))
        return r
    finally:
        with contextlib.suppress(Exception):  # closing MQTT must not skip the logout
            cloud.close()
        # Always asked (a login cut by the timeout may still have issued a token); the adapter does
        # nothing without a session. Reported only after a login that succeeded.
        try:
            await _timed(cloud.logout(), timeout)
            outcome = "ok"
        except Exception as err:  # noqa: BLE001
            outcome = classify(err)
        if logged_in:
            r.logout = outcome


async def _plug(cloud: Cloud, d: Device, timeout: float) -> Plug:
    p = Plug(online=d.online)
    if not d.online:  # manager.py:437-449: an offline device is not asked
        return p
    try:
        p.abilities = abilities_of(await _timed(cloud.ask(d, ABILITY, {}), timeout))
    except Exception as err:  # noqa: BLE001
        p.ability_error = classify(err)
        return p
    if p.abilities is None:
        return p
    namespace = CONSUMPTIONX if CONSUMPTIONX in p.abilities else (CONSUMPTION if CONSUMPTION in p.abilities else None)
    if namespace is None:
        return p
    p.history_key = "consumptionx" if namespace == CONSUMPTIONX else "consumption"
    try:
        answer = await _timed(cloud.ask(d, namespace, {"channel": 0}), timeout)
    except Exception as err:  # noqa: BLE001
        p.history_error = classify(err)
        return p
    dates = history_dates(answer, p.history_key)
    if dates is None:
        p.history_error = "forme inconnue"
    else:
        p.history = summarize_history(dates, zero_days(answer, p.history_key))
    return p


class MerossCloud:
    """The only code that imports `meross_iot` (installed from requirements-meross.txt by the
    workflow step « Dépendances Meross », without any secret). Not run by the tests: its calls are
    proved only by the owner's run (G1)."""

    def __init__(self, email: str, password: str, api_base: str = DEFAULT_API_BASE) -> None:
        self.email, self.password, self.api_base = email, password, api_base
        self.region: str | None = None
        self._http: Any = None
        self._manager: Any = None

    async def _login_at(self, base: str) -> Any:
        from meross_iot.http_api import MerossHttpClient

        # creds_env_var_name=None: the library would otherwise copy the token into an environment
        # variable of the process (http_api.py:188, :282-283). No retry of its own on another region
        # (we do it below, once, and say it). No MFA code: a night collection could not give one.
        return await MerossHttpClient.async_login(
            api_base_url=base,
            email=self.email,
            password=self.password,
            creds_env_var_name=None,
            auto_retry_on_bad_domain=False,
        )

    async def login(self) -> None:
        from meross_iot.http_api import MerossHttpClient
        from meross_iot.model.http.exception import BadDomainException

        try:
            creds = await self._login_at(self.api_base)
        except BadDomainException as err:
            region = region_of(err.api_domain)
            if region is None:
                raise
            self.region = region
            creds = await self._login_at(API_HOSTS[region])
        redact.register(creds.token, creds.key, creds.user_id, creds.user_email)
        # The constructor makes no request (http_api.py:47-75); the statistics call of
        # async_from_user_password (`_async_log`, platform details) is left out.
        self._http = MerossHttpClient(cloud_credentials=creds)

    async def devices(self) -> list[Device]:
        from meross_iot.model.constants import DEFAULT_MQTT_HOST
        from meross_iot.model.enums import OnlineStatus
        from meross_iot.utilities.network import extract_domain

        out = []
        for info in await self._http.async_list_devices():
            redact.register(info.uuid, info.dev_name)
            domain = info.domain or info.reserved_domain
            out.append(
                Device(
                    uuid=info.uuid,
                    name=info.dev_name,
                    online=info.online_status == OnlineStatus.ONLINE,
                    host=extract_domain(domain) if domain else DEFAULT_MQTT_HOST,
                )
            )
        return out

    async def ask(self, device: Device, namespace: str, payload: dict) -> Any:
        from meross_iot.manager import MerossManager
        from meross_iot.model.constants import DEFAULT_MQTT_PORT

        if self._manager is None:
            # No discovery on connection: it would query and log every device (manager.py:563-564).
            self._manager = MerossManager(http_client=self._http, auto_discovery_on_connection=False)
        return await self._manager.async_execute_cmd(
            mqtt_hostname=device.host,
            mqtt_port=DEFAULT_MQTT_PORT,
            destination_device_uuid=device.uuid,
            method="GET",
            namespace=namespace,
            payload=payload,
            timeout=COMMAND_TIMEOUT,
        )

    async def logout(self) -> None:
        if self._http is not None:  # no session (login refused, MFA…): nothing to invalidate
            http, self._http = self._http, None
            await http.async_logout()

    def close(self) -> None:
        if self._manager is not None:
            self._manager.close()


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
        try:
            import meross_iot  # noqa: F401
        except ImportError:
            raise SystemExit(
                "Diagnostic Meross : la bibliothèque meross_iot n'est pas installée "
                "(pip install --require-hashes -r requirements-lock.txt -r requirements-meross.txt)."
            ) from None
        cloud = MerossCloud(email, password, (api_base or DEFAULT_API_BASE).rstrip("/"))
    result = asyncio.run(diagnose(cloud))
    return "\n".join(report_lines(result, now or datetime.now(UTC)))
