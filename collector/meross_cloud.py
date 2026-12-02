"""What the Meross diagnostic (#700) and the Meross source of the collection (#701) share: the guards
of the public log, the codes of the library's errors, and the only adapter that imports `meross_iot`.

AGENTS.md §5: one place for each rule. `meross_diag.py` prints counts and codes; `meross.py` keeps the
finished days in the encrypted archive; both go through the functions below, so a guard added here
holds for both.

The library `meross_iot` (decision D107 a, 02/12/2026) is locked with hashes in its own file,
`requirements-meross.txt`, constrained by `requirements-lock.txt` (the common packages at the same
version, tests/test_meross_diag.py). It is installed by the two workflow steps that need it, without
any secret (#265): « Dépendances » of the collection (collect.yml) and of the Meross diagnostic
(diagnostic.yml). Never by the hourly snapshot (D109 a: no Meross call there), nor by the CI tests,
which give the code a fake account as its INPUT.

Guards, each seen red in tests (test_meross_diag.py, test_meross.py):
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
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, Protocol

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

# meross_iot/model/enums.py:83, :106-108 (namespaces).
ABILITY = "Appliance.System.Ability"
CONSUMPTIONX = "Appliance.Control.ConsumptionX"
CONSUMPTION = "Appliance.Control.Consumption"
ELECTRICITY = "Appliance.Control.Electricity"

# meross_iot/model/constants.py:3: 10 s per command; a margin on top for the MQTT connection, whose
# wait has no timeout of its own in the library (manager.py:182-210).
COMMAND_TIMEOUT = 10.0
CALL_TIMEOUT = 40.0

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
# The codes that mean the secrets must change (the owner's renewal alert, reglages.RENEW).
AUTH_CODES = frozenset({"mfa", "mfa-faux", "refus"})

MISSING_LIBRARY = "la bibliothèque meross_iot n'est pas installée (requirements-meross.txt)"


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


def library_installed() -> bool:
    try:
        import meross_iot  # noqa: F401
    except ImportError:
        return False
    return True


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


def history_namespace(abilities: frozenset[str]) -> tuple[str, str] | None:
    """(namespace to ask, key of the answer) of the daily history a device announces: ConsumptionX
    first, else Consumption (controller/mixins/consumption.py:21-45); None without either."""
    if CONSUMPTIONX in abilities:
        return CONSUMPTIONX, "consumptionx"
    if CONSUMPTION in abilities:
        return CONSUMPTION, "consumption"
    return None


# ---------------------------------------------------------------- the account
@dataclass
class Device:
    """One device of the account as read from `devList` (model/http/device.py:16-24); `uuid` and
    `name` are registered in `redact` as soon as they are read and never printed."""

    uuid: str
    name: str
    online: bool
    host: str = ""


class Cloud(Protocol):
    region: str | None

    async def login(self) -> None: ...
    async def devices(self) -> list[Device]: ...
    async def ask(self, device: Device, namespace: str, payload: dict) -> Any: ...
    async def logout(self) -> None: ...
    def close(self) -> None: ...


async def timed(coro: Any, seconds: float) -> Any:
    return await asyncio.wait_for(coro, seconds)


async def list_devices(cloud: Cloud, timeout: float) -> list[Device]:
    """The devices of the account, every uuid and name registered in `redact` before anything else
    can print them."""
    devices = await timed(cloud.devices(), timeout)
    for d in devices:
        redact.register(d.uuid, d.name)
    return devices


async def end_session(cloud: Cloud, timeout: float) -> str:
    """Close the MQTT clients, then log out: "ok" or the code of the logout error. Called in a
    `finally`, always (a login cut by the timeout may still have issued a token); the adapter does
    nothing without a session."""
    with contextlib.suppress(Exception):  # closing MQTT must not skip the logout
        cloud.close()
    try:
        await timed(cloud.logout(), timeout)
    except Exception as err:  # noqa: BLE001 - a code, never a message
        return classify(err)
    return "ok"


class MerossCloud:
    """The only code that imports `meross_iot` (requirements-meross.txt, installed without any
    secret). Not run by the tests: its calls are proved only by the owner's runs (G1 for the
    diagnostic, G3 for the nightly collection)."""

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
