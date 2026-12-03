"""#728: the real call to Claude, by hand only — `pytest -m claude` (PAID: one analysis of the demo, a
few cents, plus the free key check). Excluded by default (pyproject.toml) and never run by the CI.

The fake client (tests/claude_factice.py) proves what the harness SENDS and what it does with each
answer; only this test proves that Anthropic still ACCEPTS the request as the harness builds it (model,
`betas`, `fallbacks`, `output_config`) and answers in the form the harness reads.

- No key (ANTHROPIC_API_KEY absent): SKIPPED, with the reason.
- Anthropic unreachable or busy (network, timeout, 429, 5xx): SKIPPED, « injoignable ».
- A refused key, a request refused (400) or an answer in another form: FAILS.
- Demo data only (`python -m collector demo`, fictive), through the harness: names are checked before
  leaving like at night. Nothing is printed but counts.
"""

from __future__ import annotations

import os
from datetime import date

import pytest

from collector import claude
from collector.budget import DEFAULT_CAPS, METER
from collector.storage import Store

pytestmark = pytest.mark.claude

TODAY = date(2026, 11, 9)


@pytest.fixture
def real_client():
    if not os.environ.get("ANTHROPIC_API_KEY", "").strip():
        pytest.skip("ANTHROPIC_API_KEY absente : appel réel non lancé")
    METER.reset({claude.SOURCE: DEFAULT_CAPS[claude.SOURCE]})
    yield claude.client()
    METER.reset()


def _call(fn):
    """Runs `fn`; SKIP when Anthropic cannot be reached or is busy, never a failure for an outage."""
    try:
        return fn()
    except Exception as err:  # the type only: an SDK message may quote the request
        status = getattr(err, "status_code", None)
        name = type(err).__name__
        if name in ("APIConnectionError", "APITimeoutError") or status == 429 or (status or 0) >= 500:
            pytest.skip(f"injoignable ({name}{f', HTTP {status}' if status else ''})")
        if claude.key_refused(err):
            pytest.fail(f"clé refusée par Anthropic ({name}) : voir « Jeton à renouveler »", pytrace=False)
        raise


def test_the_key_and_the_model_are_accepted(real_client):
    _call(lambda: claude.check_key(real_client))
    assert METER.calls[claude.SOURCE] == 1


def test_one_real_analysis_of_the_demo_has_the_form_the_harness_reads(real_client, tmp_path):
    from collector.demo import generate as demo
    from collector.insights import ANALYSE, compute_facts

    demo(tmp_path, "demo", today=TODAY)
    store = Store(tmp_path, "demo")
    facts = compute_facts(store, "2026-10")
    answer = _call(lambda: claude.ask(ANALYSE, store, facts, real_client))
    assert not answer.refused, "le modèle a refusé l'analyse de la démo"
    assert answer.text.startswith("###"), "réponse sans le titre Markdown demandé"
    u = answer.usage
    assert u["requests"] in (1, 2) and u["input_tokens"] > 0 and u["output_tokens"] > 0
    assert u["served_by"] and all(m.startswith("claude-") for m in u["served_by"])
    assert 0 < u["cost_usd"] < 1  # a few cents; more would say the price table or the request is wrong
    print(
        f"IA réelle : {u['requests']} requête(s), {u['input_tokens'] + u['output_tokens']} jetons, "
        f"vérifiée={answer.verified}, coupée={answer.truncated}"
    )
