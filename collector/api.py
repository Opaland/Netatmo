"""Client for the Intuis / Muller Intuitiv cloud (a Netatmo-operated backend).

This is the backend used by the official "Intuitiv with Netatmo" / "Intuis Connect"
mobile app. It is not a documented public API: endpoints may change without notice.
The client stays gentle with it: one call per second at most, honours Retry-After
(capped at MAX_RETRY_AFTER seconds) and backs off on 429, 5xx and network errors.
"""

from __future__ import annotations

import logging
import time
from typing import Any

import httpx

from . import schema
from .config import DEFAULT_API_BASE, Settings
from .errors import SourceError, error_code
from .http import Paced

log = logging.getLogger(__name__)

# The backend caps a measure request at 1024 points.
MAX_POINTS = 1024
SCALE_SECONDS = {"30min": 1800, "1hour": 3600, "3hours": 10800, "1day": 86400, "1week": 604800, "1month": 2678400}
FALLBACK_API_BASE = "https://app-prod.intuis-sas.com"
ATTEMPTS = 5  # per call; every attempt counts in the call budget (MAX_CALLS_INTUIS)
MAX_RETRY_AFTER = 120  # seconds: a larger Retry-After would hold the nightly runner for hours (#270)


class ApiError(SourceError):
    """S-1.16 #263: never the response body (it may echo the home, room and module ids)."""

    source = "Intuis"


class IntuisClient:
    def __init__(self, settings: Settings, http: httpx.Client | None = None, min_interval: float = 1.0) -> None:
        self.s = settings
        self.http = http or httpx.Client(timeout=30.0)
        self.base = settings.api_base
        self.api = Paced(self.http, "intuis", min_interval)
        self._access_token: str | None = None
        self._refresh_token: str | None = None
        self._expires_at = 0.0

    # ---------------------------------------------------------------- auth
    def _token_request(self, data: dict[str, str]) -> None:
        payload = {
            "client_id": self.s.client_id,
            "client_secret": self.s.client_secret,
            "user_prefix": self.s.user_prefix,
            **data,
        }
        try:
            resp = self.api.post(f"{self.base}/oauth2/token", data=payload)
        except httpx.TransportError as exc:
            # D93: a host chosen with INTUIS_API_BASE never sends the credentials anywhere else.
            if self.base == DEFAULT_API_BASE:
                log.warning("%s injoignable (%s), essai de %s", self.base, type(exc).__name__, FALLBACK_API_BASE)
                self.base = FALLBACK_API_BASE
                return self._token_request(data)
            category = "timeout" if isinstance(exc, httpx.TimeoutException) else "network"
            raise ApiError(endpoint="/oauth2/token", category=category, code=type(exc).__name__) from None
        if resp.status_code != 200:
            # Never echo the request (it holds the password) nor the body: a validated error code only.
            raise ApiError(endpoint="/oauth2/token", status=resp.status_code, code=error_code(resp))
        body = schema.check("Intuis", "/oauth2/token", schema.INTUIS_TOKEN, resp.json())
        self._access_token = body["access_token"]
        self._refresh_token = body.get("refresh_token", self._refresh_token)
        self._expires_at = time.time() + int(body.get("expires_in", 3600)) - 60

    def login(self) -> None:
        self._token_request(
            {
                "grant_type": "password",
                "username": self.s.username,
                "password": self.s.password,
                "scope": "read_muller write_muller",
            }
        )

    def _ensure_token(self) -> str:
        if self._access_token and time.time() < self._expires_at:
            return self._access_token
        if self._refresh_token:
            try:
                self._token_request({"grant_type": "refresh_token", "refresh_token": self._refresh_token})
                return self._access_token  # type: ignore[return-value]
            except ApiError:
                log.info("Refresh token refusé, nouvelle connexion")
        self.login()
        return self._access_token  # type: ignore[return-value]

    # ---------------------------------------------------------------- calls
    @staticmethod
    def _delay(resp: httpx.Response | None, attempt: int) -> int:
        """Wait before the next attempt: Retry-After when given (capped), else a growing backoff."""
        retry_after = resp.headers.get("Retry-After", "").strip() if resp is not None else ""
        if retry_after.isdigit():
            return min(int(retry_after), MAX_RETRY_AFTER)
        return min(15 * (attempt + 1), MAX_RETRY_AFTER)

    def _call(self, method: str, path: str, *, json: Any = None, data: Any = None) -> Any:
        relogged = False
        for attempt in range(ATTEMPTS):
            last = attempt == ATTEMPTS - 1
            headers = {"Authorization": f"Bearer {self._ensure_token()}"}
            try:
                resp = self.api.request(method, f"{self.base}{path}", headers=headers, json=json, data=data)
            except httpx.TransportError as exc:
                # Timeout, reset connection…: transient, retried like a 5xx (#270).
                if last:
                    category = "timeout" if isinstance(exc, httpx.TimeoutException) else "network"
                    raise ApiError(endpoint=path, category=category, code=type(exc).__name__) from None
                delay = self._delay(None, attempt)
                log.warning("%s → erreur réseau (%s), nouvelle tentative dans %ss", path, type(exc).__name__, delay)
                time.sleep(delay)
                continue
            if resp.status_code in (401, 403) and not relogged:
                # Token invalidated server-side: force a fresh login, once per call.
                relogged = True
                self._access_token = None
                self._refresh_token = None
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                if last:
                    break
                delay = self._delay(resp, attempt)
                log.warning("%s → HTTP %s, nouvelle tentative dans %ss", path, resp.status_code, delay)
                time.sleep(delay)
                continue
            if resp.status_code != 200:
                raise ApiError(endpoint=path, status=resp.status_code, code=error_code(resp))
            body = resp.json()
            if isinstance(body, dict) and "error" in body:
                raise ApiError(endpoint=path, category="api", code=error_code(resp))
            return body
        raise ApiError(endpoint=path, hint=f"échec après {ATTEMPTS} tentatives")

    def _checked(self, spec: Any, method: str, path: str, **kw: Any) -> Any:
        """S-1.13: a response whose shape changed raises schema.FormatError (never ApiError,
        so that it is not mistaken for "this measure type does not answer")."""
        return schema.check("Intuis", path, spec, self._call(method, path, **kw))

    def homesdata(self) -> dict:
        return self._checked(schema.INTUIS_HOMESDATA, "GET", "/api/homesdata")

    def homestatus(self, home_id: str) -> dict:
        return self._checked(schema.INTUIS_HOMESTATUS, "POST", "/syncapi/v1/homestatus", data={"home_id": home_id})

    def home_measure(
        self,
        home_id: str,
        bridge_id: str,
        room_ids: list[str],
        *,
        measure_type: str,
        scale: str,
        date_begin: int,
        date_end: int,
        module_ids: list[str] | None = None,
    ) -> dict:
        """All rooms (and optionally modules) in one call (what the mobile app does)."""
        home: dict = {
            "id": home_id,
            "rooms": [{"id": rid, "bridge": bridge_id, "type": measure_type} for rid in room_ids],
        }
        if module_ids:
            home["modules"] = [{"id": mid, "bridge": bridge_id, "type": measure_type} for mid in module_ids]
        body = {
            "app_identifier": self.s.app_identifier,
            "scale": scale,
            "date_begin": date_begin,
            "date_end": date_end,
            "home": home,
        }
        return self._checked(schema.INTUIS_HOMEMEASURE, "POST", "/api/gethomemeasure", json=body)

    def room_measure(
        self, home_id: str, room_id: str, *, measure_type: str, scale: str, date_begin: int, date_end: int
    ) -> dict:
        """One room per call; fallback when gethomemeasure returns empty measures."""
        return self._checked(
            schema.INTUIS_ROOMMEASURE,
            "POST",
            "/api/getroommeasure",
            data={
                "home_id": home_id,
                "room_id": room_id,
                "scale": scale,
                "type": measure_type,
                "date_begin": date_begin,
                "date_end": date_end,
                "optimize": "true",
                "app_identifier": self.s.app_identifier,
            },
        )


def chunk_ranges(date_begin: int, date_end: int, scale: str) -> list[tuple[int, int]]:
    """Split [begin, end] into windows that each stay under MAX_POINTS points."""
    step = SCALE_SECONDS[scale] * (MAX_POINTS - 4)
    out = []
    start = date_begin
    while start < date_end:
        stop = min(start + step, date_end)
        out.append((start, stop))
        start = stop
    return out
