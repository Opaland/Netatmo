"""#716: a key refused by Anthropic opens the « 🔑 Jeton à renouveler » alert the next night, and the key
is checked for free the nights no analysis is written.

No network: the client is a FAKE given by `client=` (as in test_collector.py), and the errors are the
SDK's own classes (anthropic 2.6.0, requirements-lock.txt), built on a response of the status the API
gives. It proves what the collector keeps and says for each status, never that Anthropic answers this
way: the real key is proved by the first nightly collection after the merge (owner's gesture).
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from collector import __main__ as main
from collector.budget import DEFAULT_CAPS, METER
from collector.insights import MODEL, check_key, key_refused, nightly
from collector.model import HEATING
from collector.reglages import RENEW, Sources, expiry_alerts
from collector.storage import Store

KEY = "sk-ant-FICTIVE-KEY-4242"
SECRET_WORDS = "texte-de-l-erreur-zorglub"  # an SDK message may quote the request: never kept
REQUEST = httpx2.Request("GET", "https://api.anthropic.com/v1/models/" + MODEL)


def status_error(cls: type, status: int, kind: str) -> Exception:
    body = {"type": "error", "error": {"type": kind, "message": SECRET_WORDS}}
    return cls(SECRET_WORDS, response=httpx2.Response(status, request=REQUEST), body=body)


REFUSED = {
    "401": lambda: status_error(anthropic.AuthenticationError, 401, "authentication_error"),
    "403": lambda: status_error(anthropic.PermissionDeniedError, 403, "permission_error"),
    "402": lambda: status_error(anthropic.APIStatusError, 402, "error"),  # the status alone
    "400 billing_error": lambda: status_error(anthropic.BadRequestError, 400, "billing_error"),
}
TRANSIENT = {
    "429": lambda: status_error(anthropic.RateLimitError, 429, "rate_limit_error"),
    "500": lambda: status_error(anthropic.InternalServerError, 500, "api_error"),
    "529": lambda: status_error(anthropic.OverloadedError, 529, "overloaded_error"),
    "400": lambda: status_error(anthropic.BadRequestError, 400, "invalid_request_error"),
    "réseau": lambda: anthropic.APIConnectionError(message=SECRET_WORDS, request=REQUEST),
    "délai": lambda: anthropic.APITimeoutError(request=REQUEST),
    "autre": lambda: ValueError(SECRET_WORDS),
}


class FakeClient:
    """The two calls the collector makes: `models.retrieve` (free) and `beta.messages.create`."""

    def __init__(self, error: Exception | None = None) -> None:
        self.error, self.retrieved, self.created = error, [], []
        self.models = SimpleNamespace(retrieve=self._retrieve)
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _retrieve(self, model_id, **kw):
        self.retrieved.append(model_id)
        if self.error:
            raise self.error
        return SimpleNamespace(id=model_id, type="model")

    def _create(self, **kw):
        self.created.append(kw)
        if self.error:
            raise self.error
        usage = SimpleNamespace(input_tokens=10, output_tokens=5, cache_read_input_tokens=None)
        text = SimpleNamespace(type="text", text="### Bien\nPièce A : 310 kWh.")
        return SimpleNamespace(stop_reason="end_turn", model=MODEL, usage=usage, content=[text])


@pytest.fixture(autouse=True)
def meter():
    METER.reset({"ia": DEFAULT_CAPS["ia"]})
    yield
    METER.reset()


def january(tmp_path) -> Store:
    """A store whose analysis of January 2024 is due (31 days of heating)."""
    store = Store(tmp_path, "pw")
    for d in range(1, 32):
        store.merge("100", f"2024-01-{d:02d}", 10000.0)
    store.save({"id": "h"}, [{"id": "100", "name": "Salon", "category": HEATING}])
    return store


@pytest.mark.parametrize("name", sorted(REFUSED))
def test_a_refused_key_is_told_apart(name):
    assert key_refused(REFUSED[name]())


@pytest.mark.parametrize("name", sorted(TRANSIENT))
def test_a_transient_failure_is_not_a_refused_key(name):
    assert not key_refused(TRANSIENT[name]())


def test_a_night_without_analysis_checks_the_key_for_free(tmp_path):
    store = Store(tmp_path, "pw")  # no consumption: no analysis to write
    client = FakeClient()
    assert nightly(store, client=client) == "clé valide"
    assert client.retrieved == [MODEL] and client.created == []  # nothing generated, nothing billed
    assert METER.calls["ia"] == 1  # counted like any other call


def test_a_night_with_the_analysis_does_not_check_twice(tmp_path):
    store = january(tmp_path)
    client = FakeClient()
    assert nightly(store, client=client, today=date(2024, 2, 10)) == "clé valide, analyse du mois rédigée"
    assert len(client.created) == 1 and client.retrieved == []
    assert METER.calls["ia"] == 1
    # the next night the analysis is already written: the key is checked
    assert nightly(store, client=client, today=date(2024, 2, 11)) == "clé valide"
    assert client.retrieved == [MODEL] and len(client.created) == 1


@pytest.mark.parametrize("name", sorted(REFUSED))
def test_a_refused_key_opens_the_renewal_alert(tmp_path, name):
    store = Store(tmp_path, "pw")
    sources = Sources(None)
    row = main._ia(store, KEY, sources, client=FakeClient(REFUSED[name]()))
    assert row == "| IA | clé refusée |"
    st = sources.state["ia"]
    assert st["auth_expired"] is True
    assert st["credential"] and KEY not in json.dumps(st)  # the hash only, never the key
    assert SECRET_WORDS not in json.dumps(st)  # the type of the error only (S-1.16 #263)
    alerts = expiry_alerts(sources.state, datetime.now(UTC).date())
    assert alerts == [f"Renouveler le jeton ia : refusé depuis le {st['error'][:10]} — {RENEW['ia']}"]
    assert "platform.claude.com" in alerts[0] and "ANTHROPIC_API_KEY" in alerts[0]


def test_a_refused_key_during_the_monthly_analysis_is_raised_as_is(tmp_path):
    """The analysis itself meets the refused key: the same error reaches `_ia`, no second call."""
    client = FakeClient(REFUSED["401"]())
    with pytest.raises(anthropic.AuthenticationError) as caught:
        nightly(january(tmp_path), client=client, today=date(2024, 2, 10))
    assert key_refused(caught.value)
    assert len(client.created) == 1 and client.retrieved == []


@pytest.mark.parametrize("name", sorted(TRANSIENT))
def test_a_transient_failure_opens_no_alert(tmp_path, name):
    sources = Sources(None)
    err = TRANSIENT[name]()
    row = main._ia(Store(tmp_path, "pw"), KEY, sources, client=FakeClient(err))
    assert row == f"| IA | clé non vérifiée (erreur {type(err).__name__}) |"
    st = sources.state["ia"]
    assert "auth_expired" not in st and st["message"] == f"erreur {type(err).__name__}"
    assert SECRET_WORDS not in json.dumps(st)
    assert expiry_alerts(sources.state, datetime.now(UTC).date()) == []


def test_a_valid_key_closes_the_alert_and_a_new_key_starts_a_new_lifetime(tmp_path):
    store = Store(tmp_path, "pw")
    sources = Sources(None)
    main._ia(store, KEY, sources, client=FakeClient(REFUSED["401"]()))
    first = sources.state["ia"]["credential"]
    sources = Sources(sources.state)  # the next night, the key was changed
    assert main._ia(store, KEY + "-new", sources, client=FakeClient()) == "| IA | clé valide |"
    st = sources.state["ia"]
    assert st["credential"] != first and "auth_expired" not in st and st["note"] == "clé valide"
    assert expiry_alerts(sources.state, datetime.now(UTC).date()) == []


def test_the_check_stops_at_the_cap(tmp_path):
    METER.reset({"ia": 0})
    client = FakeClient()
    sources = Sources(None)
    assert main._ia(Store(tmp_path, "pw"), KEY, sources, client=client) == (
        "| IA | clé non vérifiée (plafond d'appels atteint) |"
    )
    assert client.retrieved == [] and "auth_expired" not in sources.state["ia"]
    assert "ia" in METER.capped


def test_check_key_asks_the_model_of_the_analysis():
    client = FakeClient()
    check_key(client)
    assert client.retrieved == [MODEL]


def test_the_sdk_has_the_free_call_and_the_error_classes():
    """The names used here exist in the SDK installed (anthropic 2.6.0): a rename fails here, not at night."""
    client = anthropic.Anthropic(api_key=KEY)  # no request until a method is called
    assert callable(client.models.retrieve) and callable(client.beta.messages.create)
    for cls in (anthropic.AuthenticationError, anthropic.PermissionDeniedError, anthropic.RateLimitError):
        assert issubclass(cls, anthropic.APIStatusError)
