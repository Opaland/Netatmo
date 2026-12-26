"""D93 (#649 n° 1): only the default Intuis server may fall back to the second one.

A host chosen with INTUIS_API_BASE must never send the credentials, or a token, anywhere else.
No network: httpx.MockTransport.
"""

from __future__ import annotations

from urllib.parse import parse_qs

import httpx
import pytest

from collector.api import FALLBACK_API_BASE, ApiError, IntuisClient
from collector.config import DEFAULT_API_BASE, Settings

CHOSEN = "https://essai.example"


def _client(api_base: str, down: str) -> tuple[IntuisClient, list[tuple[str, str]]]:
    """A client whose host `down` does not answer; `seen` records (host, grant type or path)."""
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        form = parse_qs(request.content.decode())
        url = f"{request.url.scheme}://{request.url.host}"
        seen.append((url, form.get("grant_type", [request.url.path])[0]))
        if url == down:
            raise httpx.ConnectError("unreachable")
        return httpx.Response(200, json={"access_token": "t", "refresh_token": "r", "expires_in": 3600})

    settings = Settings(username="u", password="p", client_id="c", client_secret="s", api_base=api_base)
    http = httpx.Client(transport=httpx.MockTransport(handler))
    return IntuisClient(settings, http=http, min_interval=0), seen


def test_chosen_host_never_sends_credentials_to_the_second_server():
    client, seen = _client(CHOSEN, down=CHOSEN)
    with pytest.raises(ApiError):
        client.login()
    assert seen == [(CHOSEN, "password")]


def test_chosen_host_never_sends_a_refresh_token_to_the_second_server():
    client, seen = _client(CHOSEN, down=CHOSEN)
    client._refresh_token = "r"  # expired access token: refresh, then a new login
    with pytest.raises(ApiError):
        client.homesdata()
    assert seen == [(CHOSEN, "refresh_token"), (CHOSEN, "password")]


@pytest.mark.parametrize("refresh", [None, "r"])
def test_default_host_still_falls_back(refresh):
    client, seen = _client(DEFAULT_API_BASE, down=DEFAULT_API_BASE)
    client._refresh_token = refresh
    assert client._ensure_token() == "t"
    grant = "refresh_token" if refresh else "password"
    assert seen == [(DEFAULT_API_BASE, grant), (FALLBACK_API_BASE, grant)]
    assert client.base == FALLBACK_API_BASE


def test_second_server_down_too_stops_there():
    client, seen = _client(FALLBACK_API_BASE, down=FALLBACK_API_BASE)
    with pytest.raises(ApiError):
        client.login()
    assert seen == [(FALLBACK_API_BASE, "password")]


@pytest.mark.parametrize(
    ("value", "expected"),
    [(None, DEFAULT_API_BASE), ("", DEFAULT_API_BASE), (CHOSEN + "/", CHOSEN)],
)
def test_api_base_read_from_the_environment(monkeypatch, tmp_path, value, expected):
    monkeypatch.chdir(tmp_path)  # no local .env
    if value is None:
        monkeypatch.delenv("INTUIS_API_BASE", raising=False)
    else:
        monkeypatch.setenv("INTUIS_API_BASE", value)
    assert Settings.from_env().api_base == expected
