"""The fake Claude of the tests (#728): the only test module allowed to import the SDK, for its error
classes. No network, ever: a real client is refused by the autouse guard of conftest.py
(`interdire_vrai_client`), outside the tests marked `claude` (tests/test_claude_reel.py).

    client = FauxClaude([reponse("### Bien\\nPièce A : 310 kWh."), erreur("429")])

Each request (`beta.messages.create`, `models.retrieve`) takes the next item of the script: a response
(`reponse`, `refus`, `tronquee`) or an error (`erreur`); the last item is repeated. The requests are
kept in `created` and `retrieved`. The errors are the SDK's own classes (anthropic 2.6.0,
requirements-lock.txt), built on a response of the status the API gives: it proves what the collector
does with each one, never that Anthropic answers this way.
"""

from __future__ import annotations

from types import SimpleNamespace

import anthropic
import httpx2
import pytest

from collector.claude import MODEL

KEY = "sk-ant-FICTIVE-KEY-4242"
SECRET_WORDS = "texte-de-l-erreur-zorglub"  # an SDK message may quote the request: never kept
REQUEST = httpx2.Request("GET", "https://api.anthropic.com/v1/models/" + MODEL)


def reponse(
    text: str = "### Bien\nPièce A : 310 kWh.",
    *,
    stop_reason: str = "end_turn",
    model: str = MODEL,
    input_tokens: int | None = 10,
    output_tokens: int = 5,
) -> SimpleNamespace:
    """A response of `beta.messages.create`. `input_tokens=None`: a response without `usage`."""
    usage = (
        None
        if input_tokens is None
        else SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens, cache_read_input_tokens=None)
    )
    return SimpleNamespace(
        stop_reason=stop_reason, model=model, usage=usage, content=[SimpleNamespace(type="text", text=text)]
    )


def refus(category: str = "cyber") -> SimpleNamespace:
    r = reponse("", stop_reason="refusal")
    r.stop_details = SimpleNamespace(category=category)
    return r


def tronquee(text: str = "### Bien\nPièce A : 310") -> SimpleNamespace:
    return reponse(text, stop_reason="max_tokens")


def _status(cls: type, status: int, kind: str) -> Exception:
    body = {"type": "error", "error": {"type": kind, "message": SECRET_WORDS}}
    return cls(SECRET_WORDS, response=httpx2.Response(status, request=REQUEST), body=body)


ERREURS = {
    # refused key: the owner has to act (#716)
    "401": lambda: _status(anthropic.AuthenticationError, 401, "authentication_error"),
    "403": lambda: _status(anthropic.PermissionDeniedError, 403, "permission_error"),
    "402": lambda: _status(anthropic.APIStatusError, 402, "error"),  # the status alone
    "400 billing_error": lambda: _status(anthropic.BadRequestError, 400, "billing_error"),
    # transient: no renewal alert
    "429": lambda: _status(anthropic.RateLimitError, 429, "rate_limit_error"),
    "500": lambda: _status(anthropic.InternalServerError, 500, "api_error"),
    "529": lambda: _status(anthropic.OverloadedError, 529, "overloaded_error"),
    "400": lambda: _status(anthropic.BadRequestError, 400, "invalid_request_error"),
    "réseau": lambda: anthropic.APIConnectionError(message=SECRET_WORDS, request=REQUEST),
    "délai": lambda: anthropic.APITimeoutError(request=REQUEST),
    "autre": lambda: ValueError(SECRET_WORDS),
}
REFUSEES = ("401", "403", "402", "400 billing_error")
PASSAGERES = tuple(k for k in ERREURS if k not in REFUSEES)


def erreur(name: str) -> Exception:
    return ERREURS[name]()


class FauxClaude:
    """The two calls the collector makes: `models.retrieve` (free) and `beta.messages.create`."""

    def __init__(self, script: list | Exception | None = None) -> None:
        if script is None:
            script = [reponse()]
        elif isinstance(script, BaseException):
            script = [script]
        self.script, self.retrieved, self.created = list(script), [], []
        self.models = SimpleNamespace(retrieve=self._retrieve)
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _next(self):
        item = self.script.pop(0) if len(self.script) > 1 else self.script[0]
        if isinstance(item, BaseException):
            raise item
        return item

    def _retrieve(self, model_id, **kw):
        self.retrieved.append(model_id)
        self._next()  # raises the scripted error, if any
        return SimpleNamespace(id=model_id, type="model")

    def _create(self, **kw):
        self.created.append(kw)
        return self._next()


def sdk_requetes() -> tuple[object, set[str]]:
    """What the installed SDK offers for the two requests of the harness, read on its classes (building
    a client is refused): `models.retrieve`, and the parameter names of `beta.messages.create`."""
    import inspect

    from anthropic.resources import Models
    from anthropic.resources.beta.messages import Messages

    return Models.retrieve, set(inspect.signature(Messages.create).parameters)


def _refuse_real_client(self, *args, **kwargs):
    pytest.fail(
        "Un test a construit un vrai client Anthropic : utilisez tests/claude_factice.py (FauxClaude). "
        "Le seul test réel est marqué `claude` (pytest -m claude, hors CI, payant).",
        pytrace=False,
    )


def interdire_vrai_client(monkeypatch) -> None:
    """Every client class of the SDK (Anthropic, AsyncAnthropic, Bedrock, Vertex…) refuses to be built."""
    from anthropic._base_client import BaseClient

    classes = {BaseClient} | {c for c in vars(anthropic).values() if isinstance(c, type) and issubclass(c, BaseClient)}
    for cls in classes:
        monkeypatch.setattr(cls, "__init__", _refuse_real_client)
