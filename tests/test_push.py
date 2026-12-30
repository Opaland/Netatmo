"""#800: Web Push notifications sent by the collection, next to the alert issues.

No network: the push service is a `httpx.MockTransport`. The encryption is proved twice: on the
example of RFC 8291 (appendix A: same keys and salt, same bytes), and by decrypting what was
sent with the device's private key, as a browser does. Fictitious keys and endpoints only.
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import time
from pathlib import Path

import httpx
import pytest
import yaml
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from collector import __main__ as cli
from collector import push

ROOT = Path(__file__).resolve().parents[1]
CASES = json.loads((ROOT / "web" / "src" / "__fixtures__" / "push-cases.json").read_text(encoding="utf-8"))
WORKFLOWS = ROOT / ".github" / "workflows"


def b64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def unb64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


# RFC 8291, appendix A
RFC_PLAINTEXT = b64("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24")
RFC_AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
RFC_AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
RFC_UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
RFC_UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
RFC_SALT = "DGv6ra1nlYgDCS1FRnbzlw"
RFC_AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
# the 86-octet header, then the ciphertext (two base64url texts in the RFC: joined as bytes)
RFC_BODY = b64(
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
) + b64("8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ")
ENDPOINT = "https://fcm.googleapis.com/fcm/send/fictif-1"
VAPID = RFC_AS_PRIVATE  # any P-256 scalar does: the one of the RFC is public, hence fictitious
SITE = "https://exemple.github.io/energie"


def private_key(scalar: str) -> ec.EllipticCurvePrivateKey:
    return ec.derive_private_key(int.from_bytes(b64(scalar), "big"), ec.SECP256R1())


def decrypt(body: bytes, ua_private: str = RFC_UA_PRIVATE, auth: str = RFC_AUTH) -> bytes:
    """The receiving side of RFC 8291, written apart from the sender: the record, padding included."""
    salt, size, idlen = body[:16], int.from_bytes(body[16:20], "big"), body[20]
    assert size == 4096 and idlen == 65
    as_public = body[21 : 21 + idlen]
    ua = private_key(ua_private)
    ua_public = ua.public_key().public_numbers()
    ua_raw = b"\x04" + ua_public.x.to_bytes(32, "big") + ua_public.y.to_bytes(32, "big")
    shared = ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_public))
    ikm = HKDF(hashes.SHA256(), 32, b64(auth), b"WebPush: info\x00" + ua_raw + as_public).derive(shared)
    cek = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\x00").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\x00").derive(ikm)
    return AESGCM(cek).decrypt(nonce, body[21 + idlen :], None)


def message(record: bytes) -> dict:
    """The JSON of a decrypted record: the text, then the 0x02 delimiter and its zero padding."""
    text, sep, pad = record.partition(b"\x02")
    assert sep == b"\x02" and pad.strip(b"\x00") == b""
    return json.loads(text)


def sub(n: int = 1, alertes: list[str] | None = None, endpoint: str = ENDPOINT) -> str:
    raw: dict = {"endpoint": endpoint, "keys": {"p256dh": RFC_UA_PUBLIC, "auth": RFC_AUTH}, "vapid": VAPID}
    if alertes is not None:
        raw["alertes"] = alertes
    return json.dumps(raw)


class Service:
    """A push service: records what it receives, answers `status` (per endpoint when a dict)."""

    def __init__(self, status: int | dict[str, int] = 201) -> None:
        self.status = status
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        status = self.status if isinstance(self.status, int) else self.status.get(str(request.url), 201)
        return httpx.Response(status)

    def client(self) -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(self))


def refuse(_request: httpx.Request) -> httpx.Response:
    raise AssertionError("aucun appel attendu")


# ------------------------------------------------------------------ encryption (RFC 8291)
def test_the_example_of_rfc_8291_gives_the_same_bytes():
    body = push.encrypt(
        RFC_PLAINTEXT,
        b64(RFC_UA_PUBLIC),
        b64(RFC_AUTH),
        as_private=private_key(RFC_AS_PRIVATE),
        salt=b64(RFC_SALT),
        pad_to=0,
    )
    assert body == RFC_BODY
    assert decrypt(body) == RFC_PLAINTEXT + b"\x02"


def test_a_message_is_decrypted_by_the_device_key_and_by_no_other():
    body = push.encrypt(b'{"title":"Essai"}', b64(RFC_UA_PUBLIC), b64(RFC_AUTH))
    assert message(decrypt(body)) == {"title": "Essai"}
    assert b"Essai" not in body
    other = unb64(ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value.to_bytes(32, "big"))
    with pytest.raises(Exception):  # noqa: B017, PT011 - InvalidTag, whatever its module
        decrypt(body, ua_private=other)
    with pytest.raises(Exception):  # noqa: B017, PT011
        decrypt(body, auth=unb64(b"\x00" * 16))


def test_each_message_has_its_own_key_and_salt():
    one = push.encrypt(b"{}", b64(RFC_UA_PUBLIC), b64(RFC_AUTH))
    two = push.encrypt(b"{}", b64(RFC_UA_PUBLIC), b64(RFC_AUTH))
    assert one[:16] != two[:16] and one[21:86] != two[21:86] and one[86:] != two[86:]


def test_every_message_has_the_same_size_whatever_its_text():
    """The push service sees the size: padded, it does not tell one alert from another."""
    sizes = set()
    for event in [push.Event(kind) for kind in push.KINDS] + [push.Event("jour", "2026-12-25"), push.TRIAL]:
        body = push.encrypt(push.payload(event), b64(RFC_UA_PUBLIC), b64(RFC_AUTH))
        sizes.add(len(body))
        assert len(decrypt(body)) == push.PADDED
    assert sizes == {86 + push.PADDED + 16}
    assert max(sizes) <= 4096
    with pytest.raises(ValueError, match="trop long"):
        push.encrypt(b"x" * push.PADDED, b64(RFC_UA_PUBLIC), b64(RFC_AUTH))


# ------------------------------------------------------------------ VAPID (RFC 8292)
def test_the_vapid_header_is_signed_by_the_private_key_for_the_push_service_only():
    key = private_key(VAPID)
    header = push.vapid_header(key, ENDPOINT, SITE, now=1_800_000_000)
    m = re.fullmatch(r"vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)", header)
    assert m
    head, claims, signature, public = m.groups()
    assert public == RFC_AS_PUBLIC == push.public_key(key)
    assert json.loads(b64(head)) == {"typ": "JWT", "alg": "ES256"}
    assert json.loads(b64(claims)) == {
        "aud": "https://fcm.googleapis.com",
        "exp": 1_800_000_000 + 12 * 3600,
        "sub": SITE,
    }
    raw = b64(signature)
    assert len(raw) == 64
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    key.public_key().verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))


def test_a_private_key_that_is_not_one_is_refused_without_being_quoted():
    for bad in ("", "abc", "pas une clé", unb64(b"\x00" * 32), unb64(b"\xff" * 32), RFC_AS_PUBLIC, None, 12):
        with pytest.raises(push.PushError) as err:
            push.load_private_key(bad)
        assert not bad or str(bad) not in str(err.value)


def test_each_device_is_signed_for_with_its_own_key():
    """A pair per subscription: the key of one device sends to no other."""
    other = ec.generate_private_key(ec.SECP256R1())
    scalar = unb64(other.private_numbers().private_value.to_bytes(32, "big"))
    raw = json.loads(sub(endpoint="https://web.push.apple.com/fictif-2"))
    subs = {1: push.parse_subscription(sub()), 2: push.parse_subscription(json.dumps({**raw, "vapid": scalar}))}
    service = Service()
    push.send(push.plan([push.TRIAL], subs), subs, SITE, service.client())
    keys = [r.headers["authorization"].split("k=")[1] for r in service.requests]
    assert keys == [RFC_AS_PUBLIC, push.public_key(other)]


# ------------------------------------------------------------------ subscriptions
def test_the_alerts_and_the_slots_are_those_of_the_app():
    assert list(push.KINDS) == CASES["alertes"]
    assert CASES["slots"] == push.SLOTS


@pytest.mark.parametrize("url", CASES["endpoints"]["allowed"])
def test_a_known_push_service_is_accepted(url):
    assert push.allowed_endpoint(url)


@pytest.mark.parametrize("url", [*CASES["endpoints"]["refused"], "https://fcm.googleapis.com/" + "a" * 2000])
def test_any_other_address_is_refused(url):
    assert not push.allowed_endpoint(url)


@pytest.mark.parametrize("case", CASES["subscriptions"]["valid"], ids=lambda c: c["what"])
def test_a_valid_subscription_is_read(case):
    got = push.parse_subscription(json.dumps(case["raw"]))
    assert got.endpoint == case["raw"]["endpoint"]
    assert list(got.alertes) == case["alertes"]


@pytest.mark.parametrize("case", CASES["subscriptions"]["invalid"], ids=lambda c: c["what"])
def test_an_invalid_subscription_is_refused_without_being_quoted(case):
    with pytest.raises(push.PushError) as err:
        push.parse_subscription(json.dumps(case["raw"]))
    assert not any(part in str(err.value) for part in ("fictif", "BCVx", "BTBZ", "yfWP"))


@pytest.mark.parametrize("calme", CASES["quiet"]["valid"], ids=str)
def test_the_quiet_range_of_a_device_goes_back_to_it_inside_the_encrypted_message(calme):
    """#1199: its service worker, which knows the local time, decides (web/public/sw-push.js)."""
    got = push.parse_subscription(json.dumps({**json.loads(sub()), "calme": calme}))
    assert got.quiet == (calme["from"], calme["to"])
    service = Service()
    push.send([(1, push.Event("veille")), (1, push.TRIAL)], {1: got}, SITE, service.client())
    for request in service.requests:
        assert message(decrypt(request.content))["calme"] == calme
        assert len(request.content) == 86 + push.PADDED + 16  # the size does not tell that there is one


@pytest.mark.parametrize("calme", CASES["quiet"]["none"], ids=str)
def test_without_a_readable_quiet_range_the_message_is_the_one_of_before(calme):
    got = push.parse_subscription(json.dumps({**json.loads(sub()), "calme": calme}))
    assert got.quiet is None and push.parse_subscription(sub()).quiet is None
    assert push.payload(push.Event("veille"), got.quiet) == push.payload(push.Event("veille"))
    assert "calme" not in json.loads(push.payload(push.Event("veille")))


def test_a_point_that_is_not_on_the_curve_is_refused():
    off = unb64(b"\x04" + b"\x01" * 64)
    with pytest.raises(push.PushError):
        push.parse_subscription(
            json.dumps({"endpoint": ENDPOINT, "keys": {"p256dh": off, "auth": RFC_AUTH}, "vapid": VAPID})
        )
    with pytest.raises(push.PushError):
        push.parse_subscription("{pas du json")


# ------------------------------------------------------------------ what to send (pure)
def test_the_events_are_read_from_the_file_the_alert_steps_write():
    text = "jeton\njour 2026-12-25\n\nveille\njeton\ninconnue\njour demain\njour\nfroid 2026-12-25\n"
    assert push.parse_events(text) == (
        [push.Event("jeton"), push.Event("jour", "2026-12-25"), push.Event("veille")],
        4,  # an unknown alert, a day that is not a date, a day without its date, a date where none goes
    )
    assert push.parse_events("") == ([], 0)


def test_a_device_receives_the_alerts_it_chose_and_no_other():
    subs = {
        1: push.parse_subscription(sub()),
        3: push.parse_subscription(sub(alertes=["jour"])),
        4: push.parse_subscription(sub(alertes=[])),
    }
    events = [push.Event("jeton"), push.Event("jour", "2026-12-25")]
    assert push.plan(events, subs) == [(1, events[0]), (1, events[1]), (3, events[1])]
    assert push.plan([], subs) == []
    assert push.plan(events, {}) == []
    # the trial goes to every device, or to the one that asked for it, whatever its alerts
    assert push.plan([push.TRIAL], subs) == [(1, push.TRIAL), (3, push.TRIAL), (4, push.TRIAL)]
    assert push.plan([push.TRIAL], subs, only=4) == [(4, push.TRIAL)]
    assert push.plan([push.TRIAL], subs, only=2) == []


def test_a_message_names_the_screen_and_carries_no_value_and_no_name():
    for kind in push.KINDS:
        day = "2026-12-25" if kind == "jour" else None
        m = json.loads(push.payload(push.Event(kind, day)))
        assert set(m) == {"title", "body", "url", "tag"}
        assert m["tag"] == kind and m["title"] and m["body"]
        assert re.fullmatch(r"#[a-z0-9-]+", m["url"])
        # no figure but the date of the link: neither a value nor an identifier
        assert not re.search(r"\d", m["title"] + m["body"])
    assert json.loads(push.payload(push.Event("jour", "2026-12-25")))["url"] == "#historique-jours-2026-12-25"
    assert json.loads(push.payload(push.Event("veille")))["url"] == "#usages-veille"
    assert json.loads(push.payload(push.Event("jeton")))["url"] == "#parametres-sources"
    assert json.loads(push.payload(push.TRIAL))["url"] == "#parametres-objectifs"


def test_a_document_set_aside_is_not_told_as_a_lost_night():
    """#855: the night is saved and published, one document apart: « les données d'hier ne sont pas arrivées »
    would be false. Sent to the devices that chose « collecte »."""
    [event] = push.parse_events("documents\n")[0]
    m = json.loads(push.payload(event))
    assert m["tag"] == "collecte" and "enregistré" in m["body"] and "échoué" not in m["title"]
    assert not re.search(r"\d", m["title"] + m["body"])
    subs = {1: push.parse_subscription(sub(alertes=["collecte"])), 2: push.parse_subscription(sub(alertes=["jour"]))}
    assert push.plan([event], subs) == [(1, event)]


def test_each_link_is_a_page_of_the_app():
    router = (ROOT / "web" / "src" / "router.ts").read_text(encoding="utf-8")
    for kind in [*push.KINDS, *push.VARIANTS, "essai"]:
        page = push.MESSAGES[kind][2].removeprefix("#")
        if page.startswith(("parametres-", "usages-")):
            assert re.search(rf"^  {page.split('-', 1)[1]}: '", router, re.M), page
        elif page.startswith("historique-"):
            assert page == "historique-jours-{day}" and "historique-jours-" in router
        else:
            simple = re.search(r"^const SIMPLE_PAGES = new Set\(\[(.*)\]\);", router, re.M)
            assert simple and f"'{page}'" in simple.group(1), page


# ------------------------------------------------------------------ sending
def test_a_notification_is_posted_encrypted_to_the_push_service():
    service = Service()
    subs = {2: push.parse_subscription(sub())}
    report = push.send(push.plan([push.Event("veille")], subs), subs, SITE, service.client())
    assert (report.sent, report.expired, report.refused, report.failed) == (1, [], [], [])
    (request,) = service.requests
    assert request.method == "POST" and str(request.url) == ENDPOINT
    assert request.headers["content-encoding"] == "aes128gcm"
    assert request.headers["ttl"] == "86400"
    assert request.headers["authorization"].startswith("vapid t=")
    assert f"k={RFC_AS_PUBLIC}" in request.headers["authorization"]
    assert b"veille" not in request.content and b"Veille" not in request.content
    assert message(decrypt(request.content)) == json.loads(push.payload(push.Event("veille")))


@pytest.mark.parametrize(
    ("status", "field"),
    [(404, "expired"), (410, "expired"), (403, "refused"), (400, "refused"), (500, "failed"), (429, "failed")],
)
def test_an_answer_of_the_push_service_is_counted_by_slot(status, field):
    gone = "https://web.push.apple.com/fictif-2"
    service = Service({gone: status})
    subs = {1: push.parse_subscription(sub()), 5: push.parse_subscription(sub(endpoint=gone))}
    events = [push.Event("jeton"), push.Event("veille")]
    report = push.send(push.plan(events, subs), subs, SITE, service.client())
    assert report.sent == 2
    assert sorted(set(getattr(report, field))) == [5]
    # a subscription that is gone, or refused, is not tried again for the second alert
    assert len(service.requests) == (4 if field == "failed" else 3)


def test_a_network_error_is_counted_and_never_quoted():
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"injoignable : {request.url}")

    subs = {1: push.parse_subscription(sub())}
    client = httpx.Client(transport=httpx.MockTransport(down))
    report = push.send(push.plan([push.Event("jeton")], subs), subs, SITE, client)
    assert (report.sent, report.failed) == (0, [1])
    assert "fictif" not in " ".join(report.lines())


def test_the_report_gives_counts_and_slots_and_nothing_else():
    report = push.Report(sent=3, expired=[2], refused=[4], failed=[5, 5])
    text = " ".join(report.lines())
    assert "3 notifications envoyées" in text
    assert "emplacement 2" in text and "expiré" in text and "emplacement 4" in text and "emplacement 5" in text
    assert push.Report(sent=1).lines() == ["1 notification envoyée"]
    assert push.Report().lines() == []


# ------------------------------------------------------------------ the command
@pytest.fixture
def env(monkeypatch, tmp_path):
    for name in ("APP_URL", "GITHUB_ACTIONS", "GITHUB_REPOSITORY", "PUSH_FILE"):
        monkeypatch.delenv(name, raising=False)
    for n in range(1, push.SLOTS + 1):
        monkeypatch.delenv(f"PUSH_SUBSCRIPTION_{n}", raising=False)
    monkeypatch.chdir(tmp_path)  # no .env of the checkout
    file = tmp_path / "push.txt"
    file.write_text("jeton\njour 2026-12-25\n", encoding="utf-8")
    monkeypatch.setenv("PUSH_FILE", str(file))
    return monkeypatch


def use(monkeypatch, handler) -> None:
    monkeypatch.setattr(push, "http_client", lambda: httpx.Client(transport=httpx.MockTransport(handler)))


def test_without_the_secrets_nothing_is_sent_and_nothing_is_printed(env, capsys):
    """Not configured: no call, an empty output, the exit of a command that did nothing."""
    use(env, refuse)
    cli.main(["notifier"])
    env.setenv("PUSH_SUBSCRIPTION_1", "   ")  # an empty secret is no device
    cli.main(["notifier"])
    out = capsys.readouterr()
    assert out.out == "" and out.err == ""


def test_the_command_sends_what_the_alert_steps_wrote(env, capsys):
    service = Service()
    use(env, service)
    env.setenv("PUSH_SUBSCRIPTION_2", sub())
    env.setenv("PUSH_SUBSCRIPTION_6", sub(alertes=["jour"], endpoint="https://web.push.apple.com/fictif-2"))
    env.setenv("GITHUB_REPOSITORY", "Exemple/energie")
    cli.main(["notifier"])
    got = [(str(r.url), message(decrypt(r.content))["tag"]) for r in service.requests]
    assert got == [(ENDPOINT, "jeton"), (ENDPOINT, "jour"), ("https://web.push.apple.com/fictif-2", "jour")]
    claims = json.loads(b64(service.requests[0].headers["authorization"].split("t=")[1].split(".")[1]))
    assert claims["sub"] == "https://exemple.github.io/energie"
    assert claims["exp"] > time.time()
    out = capsys.readouterr().out
    assert "3 notifications envoyées" in out
    assert not any(part in out for part in ("fictif", RFC_AUTH, RFC_UA_PUBLIC, VAPID))


def test_the_quiet_range_is_never_in_the_log(env, capsys):
    """#1199: read or not, sent or refused, the log does not say that a device has a range."""
    logs = set()
    for calme in (None, {"from": 1317, "to": 433}, {"from": 1317, "to": "433"}):
        for status in (201, 410, 403, 500):
            use(env, Service(status))
            env.setenv("PUSH_SUBSCRIPTION_1", json.dumps({**json.loads(sub()), "calme": calme}))
            cli.main(["notifier"])
            out = capsys.readouterr()
            assert not any(part in out.out + out.err for part in ("1317", "433", "calme"))
            logs.add((status, out.out + out.err))
    assert len(logs) == 4  # the same words with and without a range


def test_no_alert_tonight_means_no_call(env, capsys):
    use(env, refuse)
    env.setenv("PUSH_SUBSCRIPTION_1", sub())
    file = Path(os.environ["PUSH_FILE"])
    file.write_text("", encoding="utf-8")
    cli.main(["notifier"])
    file.unlink()
    cli.main(["notifier"])
    assert capsys.readouterr().out == ""


def test_a_bad_subscription_or_an_expired_one_is_told_by_its_slot_only(env, capsys):
    gone = "https://web.push.apple.com/fictif-2"
    service = Service({gone: 410})
    use(env, service)
    env.setenv("PUSH_SUBSCRIPTION_1", sub())
    env.setenv("PUSH_SUBSCRIPTION_3", '{"endpoint": "https://example.org/fictif"}')
    env.setenv("PUSH_SUBSCRIPTION_4", sub(endpoint=gone))
    cli.main(["notifier"])
    out = capsys.readouterr().out
    assert "emplacement 3" in out and "illisible" in out
    assert "emplacement 4" in out and "expiré" in out
    assert "2 notifications envoyées" in out
    assert "fictif" not in out and "example.org" not in out and "apple" not in out


def test_a_device_whose_key_is_bad_is_skipped_and_never_fails_the_job(env, capsys):
    use(env, refuse)
    env.setenv("PUSH_SUBSCRIPTION_1", sub().replace(VAPID, "pas-une-cle"))
    cli.main(["notifier"])  # returns: the collection is not red for a notification
    out = capsys.readouterr().out
    assert "emplacement 1" in out and "clé VAPID" in out and "pas-une-cle" not in out


def test_the_trial_goes_to_the_slot_that_asked_for_it(env, capsys):
    service = Service()
    use(env, service)
    env.setenv("PUSH_SUBSCRIPTION_1", sub())
    env.setenv("PUSH_SUBSCRIPTION_2", sub(alertes=[], endpoint="https://web.push.apple.com/fictif-2"))
    cli.main(["notifier", "--essai", "--emplacement", "2"])
    (request,) = service.requests
    assert str(request.url) == "https://web.push.apple.com/fictif-2"
    assert message(decrypt(request.content))["tag"] == "essai"
    cli.main(["notifier", "--essai"])
    assert len(service.requests) == 3
    capsys.readouterr()
    env.delenv("PUSH_SUBSCRIPTION_1")
    env.delenv("PUSH_SUBSCRIPTION_2")
    cli.main(["notifier", "--essai"])
    assert "non configurées" in capsys.readouterr().out


# ------------------------------------------------------------------ the workflows
def steps(workflow: str, job: str) -> list[dict]:
    return yaml.safe_load((WORKFLOWS / workflow).read_text(encoding="utf-8"))["jobs"][job]["steps"]


def test_each_alert_step_tells_the_notifications_what_it_told_the_issue():
    """One rule, one place (AGENTS.md §5): a notification leaves when the step opens or updates its
    issue, written by that step itself; no second copy of the rule decides for the phone."""
    alerts = {s["name"]: s for s in steps("collect.yml", "collect") if s.get("name", "").startswith("Alerte")}
    codes = {
        "Alerte en cas d'échec": "collecte",
        "Alerte jetons à renouveler": "jeton",
        "Alerte IA bloquée": "ia",
        "Alerte froid prolongé": "froid",
        "Alerte jour inhabituel": "jour",
        "Alerte veille en hausse": "veille",
        "Alerte appareil injoignable": "appareil",
    }
    assert set(alerts) == set(codes)
    assert list(codes.values()) == list(push.KINDS)
    for name, code in codes.items():
        step = alerts[name]
        assert step["env"]["PUSH_FILE"] == "${{ runner.temp }}/push.txt", name
        run = step["run"]
        if name == "Alerte en cas d'échec":  # one of two words, chosen above in the step
            assert set(re.findall(r"^\s*word=(\w+)", run, re.M)) == {code, *push.VARIANTS}
            run = run.replace('echo "$word"', f"echo {code}")
        told = re.findall(r'echo "?(\w+)( \$day)?"? >> "\$PUSH_FILE"', run)
        assert told and {t[0] for t in told} == {code}, name
        assert all(bool(t[1]) == (code == "jour") for t in told), name
        # as many as the step has ways to tell the issue: a new issue, and a comment when it has one
        said = len(re.findall(r"gh issue (?:create|comment) ", run))
        assert len(told) == said, name
        # never when it closes the issue or finds it unchanged
        for line in run.splitlines():
            if (
                "gh issue close" in line
                or "inchangée" in line
                or "déjà signalé" in line
                or "toujours en hausse" in line
            ):
                assert "PUSH_FILE" not in line, name


def test_the_notification_step_alone_holds_the_subscriptions_and_comes_last():
    all_steps = steps("collect.yml", "collect")
    step = all_steps[-1]
    assert step["name"] == "Notifications sur les appareils"
    assert step["if"] == "always() && steps.check.outputs.configured == 'true'"
    assert step["run"] == "python -m collector notifier"
    expected = {
        "PUSH_FILE": "${{ runner.temp }}/push.txt",
        "APP_URL": "${{ vars.APP_URL }}",
        **{f"PUSH_SUBSCRIPTION_{n}": f"${{{{ secrets.PUSH_SUBSCRIPTION_{n} }}}}" for n in range(1, push.SLOTS + 1)},
    }
    assert step["env"] == expected
    # the keys and the subscriptions are given to that step and to the trial, and to nothing else
    holders = set()
    for wf in WORKFLOWS.glob("*.yml"):
        doc = yaml.safe_load(wf.read_text(encoding="utf-8"))
        assert "VAPID" not in json.dumps(doc.get("env", {})) and "PUSH_SUBSCRIPTION" not in json.dumps(
            doc.get("env", {})
        )
        for job_name, job in doc["jobs"].items():
            assert "VAPID" not in json.dumps(job.get("env", {})) and "PUSH_SUBSCRIPTION" not in json.dumps(
                job.get("env", {})
            )
            for s in job.get("steps", []):
                text = json.dumps(s)
                if "VAPID" in text or "PUSH_SUBSCRIPTION_" in text:
                    assert s.get("run", "").startswith("python -m collector notifier"), (wf.name, s.get("name"))
                    holders.add((wf.name, job_name))
    assert holders == {("collect.yml", "collect"), ("notification-essai.yml", "essai")}


def test_the_trial_workflow_sends_to_one_slot_given_as_a_number():
    doc = yaml.safe_load((WORKFLOWS / "notification-essai.yml").read_text(encoding="utf-8"))
    on = doc[True]  # « on: » read by YAML 1.1
    assert set(on) == {"workflow_dispatch"}
    assert on["workflow_dispatch"]["inputs"]["emplacement"]["type"] == "number"
    assert doc["permissions"] == {"contents": "read"}
    send = steps("notification-essai.yml", "essai")[-1]
    # the input goes through the environment, never into the command line (injection)
    assert send["run"] == 'python -m collector notifier --essai --emplacement "$EMPLACEMENT"'
    assert send["env"]["EMPLACEMENT"] == "${{ inputs.emplacement }}"


# The alert steps run for real, with a `gh` that records what it is asked and answers `num` (the
# open issue) and `said` (its last text): the word for the phone is written when, and only when,
# the issue is opened or commented.
FAKE_GH = """#!/bin/sh
echo "$1 $2" >> "$GH_LOG"
case "$2" in create|comment) for body; do :; done; printf '%s' "$body" > "$GH_SAID" ;; esac
case "$*" in
  "issue list"*) echo "$FAKE_NUM" ;;
  "api "*"/comments?"*"| .id"*) [ -z "$FAKE_SAID" ] || echo 41 ;;
  "api "*) echo "$FAKE_SAID" ;;
esac
"""
STEP_CASES = [
    # step, files, open issue, its last text, what gh did, what the phone is told
    ("Alerte en cas d'échec", {}, "", "", "create", "collecte\n"),
    ("Alerte en cas d'échec", {}, "9", "", "comment", "collecte\n"),
    ("Alerte en cas d'échec", {"REFUSED": "2025, linky"}, "", "", "create", "documents\n"),
    ("Alerte en cas d'échec", {"REFUSED": "2025, linky"}, "9", "", "comment", "documents\n"),
    ("Alerte jetons à renouveler", {"RENEW_FILE": "- un\n"}, "", "", "create", "jeton\n"),
    ("Alerte jetons à renouveler", {"RENEW_FILE": "- un\n"}, "3", "- un", "", ""),
    ("Alerte jetons à renouveler", {"RENEW_FILE": "- un\n"}, "3", "- autre", "comment", "jeton\n"),
    ("Alerte jetons à renouveler", {"RENEW_FILE": ""}, "3", "", "close", ""),
    ("Alerte jetons à renouveler", {"RENEW_FILE": ""}, "", "", "", ""),
    ("Alerte IA bloquée", {"IA_ALERT_FILE": "- un\n"}, "", "", "create", "ia\n"),
    ("Alerte IA bloquée", {"IA_ALERT_FILE": "- un\n"}, "3", "- un", "", ""),
    ("Alerte IA bloquée", {"IA_ALERT_FILE": "- un\n"}, "3", "- autre", "comment", "ia\n"),
    ("Alerte IA bloquée", {"IA_ALERT_FILE": ""}, "3", "", "close", ""),
    # #1190: the key was removed
    ("Alerte IA bloquée", {"IA_ALERT_FILE": "sans-cle\n"}, "3", "- un", "close", ""),
    ("Alerte IA bloquée", {"IA_ALERT_FILE": "sans-cle\n"}, "", "", "", ""),
    ("Alerte froid prolongé", {"COLD_FILE": "- un\n"}, "", "", "create", "froid\n"),
    ("Alerte froid prolongé", {"COLD_FILE": "- un\n"}, "3", "- un", "", ""),
    ("Alerte froid prolongé", {"COLD_FILE": "- un\n"}, "3", "- autre", "comment", "froid\n"),
    ("Alerte froid prolongé", {"COLD_FILE": "normale\n"}, "3", "", "close", ""),
    ("Alerte froid prolongé", {"COLD_FILE": "normale\n"}, "", "", "", ""),
    # a silent room keeps the issue open; the end of the cold spell is written, so the next one is told
    ("Alerte froid prolongé", {"COLD_FILE": "attente\n"}, "", "", "", ""),
    ("Alerte froid prolongé", {"COLD_FILE": "attente\n"}, "3", "- un", "comment", ""),
    (
        "Alerte froid prolongé",
        {"COLD_FILE": "attente\n"},
        "3",
        "Mise à jour :\n\nPlus aucune pièce relevée n'est sous le seuil. Une pièce suivie n'a pas de relevé récent : "
        "l'alerte reste ouverte en attendant.",
        "",
        "",
    ),
    ("Alerte froid prolongé", {"COLD_FILE": "- un\n"}, "3", "Plus aucune pièce relevée", "comment", "froid\n"),
    # one of two rooms is warm again: said, without waking the phone, then nothing more
    (
        "Alerte froid prolongé",
        {"COLD_FILE": "- Pièce B : x\n"},
        "3",
        "Bla :\n\n- Pièce A : x\n- Pièce B : x",
        "comment",
        "",
    ),
    ("Alerte froid prolongé", {"COLD_FILE": "- Pièce B : x\n"}, "3", "Bla :\n\n- Pièce B : x\n\nBla.", "", ""),
    # the other one is only silent: what the issue says of it stands; another silent room hides nothing
    ("Alerte froid prolongé", {"COLD_FILE": "- Pièce B : x\n~ Pièce A\n"}, "3", "- Pièce A : x\n- Pièce B : x", "", ""),
    (
        "Alerte froid prolongé",
        {"COLD_FILE": "- Pièce B : x\n~ Pièce C\n"},
        "3",
        "- Pièce A : x\n- Pièce B : x",
        "comment",
        "",
    ),
    ("Alerte froid prolongé", {"COLD_FILE": "- Pièce B : x\n~ Pièce A\n"}, "3", "- Pièce A : x", "comment", "froid\n"),
    ("Alerte froid prolongé", {"COLD_FILE": "- Pièce B : x\n~ Pièce A\n"}, "3", "- Pièce B : x", "", ""),
    # the followed rooms changed: the same letter, cold since the same day, is another room
    ("Alerte froid prolongé", {"COLD_FILE": "remplacee\n- Pièce A : x\n"}, "3", "- Pièce A : x", "comment", "froid\n"),
    ("Alerte froid prolongé", {"COLD_FILE": "remplacee\n- Pièce A : x\n"}, "", "", "create", "froid\n"),
    # #1174: not measured (empty) changes nothing
    ("Alerte froid prolongé", {"COLD_FILE": ""}, "3", "- un", "", ""),
    ("Alerte froid prolongé", {"COLD_FILE": "autre chose\n"}, "3", "- un", "", ""),
    ("Alerte jour inhabituel", {"UNUSUAL_FILE": "2026-12-25\n"}, "", "", "create", "jour 2026-12-25\n"),
    ("Alerte jour inhabituel", {"UNUSUAL_FILE": "2026-12-25\n"}, "7", "Le 2026-12-25, déjà dit", "", ""),
    (
        "Alerte jour inhabituel",
        {"UNUSUAL_FILE": "2026-12-25\n"},
        "7",
        "Le 2026-12-20, un autre",
        "comment",
        "jour 2026-12-25\n",
    ),
    ("Alerte jour inhabituel", {"UNUSUAL_FILE": "pas une date\n"}, "", "", "", ""),
    ("Alerte jour inhabituel", {"UNUSUAL_FILE": ""}, "", "", "", ""),
    ("Alerte veille en hausse", {"STANDBY_FILE": "hausse\n"}, "", "", "create", "veille\n"),
    ("Alerte veille en hausse", {"STANDBY_FILE": "hausse\n"}, "4", "", "", ""),
    ("Alerte veille en hausse", {"STANDBY_FILE": "normale\n"}, "4", "", "close", ""),
    ("Alerte veille en hausse", {"STANDBY_FILE": ""}, "4", "", "", ""),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "- un\n"}, "", "", "create", "appareil\n"),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "- un\n"}, "3", "- un", "", ""),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "- un\n"}, "3", "- autre", "comment", "appareil\n"),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "normale\n"}, "3", "", "close", ""),
    ("Alerte appareil injoignable", {"DEVICE_FILE": ""}, "3", "- un", "", ""),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "autre chose\n"}, "3", "- un", "", ""),
    # a part only was read: what the open issue already says stays, a new line is told
    ("Alerte appareil injoignable", {"DEVICE_FILE": "partiel\n- un\n"}, "", "", "create", "appareil\n"),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "partiel\n- un\n"}, "3", "Bla :\n\n- deux\n- un", "", ""),
    ("Alerte appareil injoignable", {"DEVICE_FILE": "partiel\n- un\n"}, "3", "- deux", "comment", "appareil\n"),
    # fewer of the same devices since the same day: some answer again, nothing new for the phone
    (
        "Alerte appareil injoignable",
        {"DEVICE_FILE": "- 1 radiateur injoignable depuis le 2026-12-20\n"},
        "3",
        "- 2 radiateurs injoignables depuis le 2026-12-20",
        "comment",
        "",
    ),
    (
        "Alerte appareil injoignable",
        {"DEVICE_FILE": "- 2 radiateurs injoignables depuis le 2026-12-20\n"},
        "3",
        "- 1 radiateur injoignable depuis le 2026-12-20",
        "comment",
        "appareil\n",
    ),
    (
        "Alerte appareil injoignable",
        {"DEVICE_FILE": "- 1 radiateur injoignable depuis le 2026-12-22\n"},
        "3",
        "- 2 radiateurs injoignables depuis le 2026-12-20",
        "comment",
        "appareil\n",
    ),
]


# #1190: whole lines, never a piece of text: « one of two » is told (without the phone), the same lines in
# another order are not, and a line that begins as another one is another line
for _name, _file, _word in (
    ("Alerte jetons à renouveler", "RENEW_FILE", "jeton"),
    ("Alerte IA bloquée", "IA_ALERT_FILE", "ia"),
    ("Alerte appareil injoignable", "DEVICE_FILE", "appareil"),
):
    STEP_CASES += [
        (_name, {_file: "- un\n"}, "3", "Bla :\n\n- un\n- deux\n\nBla.", "comment", ""),
        (_name, {_file: "- deux\n"}, "3", "Bla :\n\n- un\n- deux", "comment", ""),
        (_name, {_file: "- un\n- deux\n"}, "3", "Bla :\n\n- deux\n- un", "", ""),
        (_name, {_file: "- un\n- deux\n"}, "3", "- un", "comment", f"{_word}\n"),
        (_name, {_file: "- un\n"}, "3", "- un module", "comment", f"{_word}\n"),
    ]


def run_step(tmp_path, name: str, files: dict[str, str], num: str, said: str) -> tuple[list[str], str, str]:
    """(what gh did to the issue, what the phone is told, the text written) by the step `name`."""
    step = next(s for s in steps("collect.yml", "collect") if s.get("name") == name)
    gh = tmp_path / "bin" / "gh"
    gh.parent.mkdir()
    gh.write_text(FAKE_GH, encoding="utf-8")
    gh.chmod(0o755)
    env = {
        "PATH": f"{gh.parent}{os.pathsep}{os.environ['PATH']}",
        "GH_LOG": str(tmp_path / "gh.log"),
        "GH_SAID": str(tmp_path / "gh-said.txt"),
        "FAKE_NUM": num,
        "FAKE_SAID": said,
        "PUSH_FILE": str(tmp_path / "push.txt"),
        "GITHUB_REPOSITORY": "exemple/energie",
        "GITHUB_SERVER_URL": "https://github.com",
        "GITHUB_RUN_ID": "1",
        "OWNER": "exemple",
        "MENTION": "exemple",
        "APP_URL": "",
    }
    for var, text in files.items():
        (tmp_path / var).write_text(text, encoding="utf-8")
        env[var] = str(tmp_path / var)
    script = re.sub(r"\$\{\{[^}]*\}\}", "exemple", step["run"])
    done = subprocess.run(["bash", "-e", "-c", script], env=env, capture_output=True, text=True, check=False)  # noqa: S603, S607
    assert done.returncode == 0, done.stderr
    log, phone, text = (
        (tmp_path / f).read_text(encoding="utf-8") if (tmp_path / f).exists() else ""
        for f in ("gh.log", "push.txt", "gh-said.txt")
    )
    acts = [line.split()[1] for line in log.splitlines()]
    return [a for a in acts if a in ("create", "comment", "close")], phone, text


@pytest.mark.parametrize(("name", "files", "num", "said", "did", "told"), STEP_CASES)
def test_an_alert_step_tells_the_phone_when_and_only_when_it_tells_the_issue(
    tmp_path, name, files, num, said, did, told
):
    acts, phone, _text = run_step(tmp_path, name, files, num, said)
    assert acts == ([did] if did else [])
    assert phone == told
    # and what was written is what the notifications read
    assert push.parse_events(told) == ([push.Event(*told.split())] if told else [], 0)


def test_a_device_not_read_one_night_is_not_told_again(tmp_path):
    """#1190: the comment of a night half read had dropped what was not read: told as new the next night."""
    said, phone = "- 2 radiateurs injoignables depuis le 2026-12-20", []
    room = "- 1 chauffe-eau sans relevé de consommation depuis le 2026-12-21 (48 h ou plus)"
    for n, night in enumerate((f"partiel\n{room}\n", f"{said}\n{room}\n", f"{said}\n")):
        work = tmp_path / str(n)
        work.mkdir()
        did, told, text = run_step(work, "Alerte appareil injoignable", {"DEVICE_FILE": night}, "3", said)
        phone.append((did, told))
        said = text or said
        assert "- 2 radiateurs injoignables depuis le 2026-12-20" in said
    assert phone == [(["comment"], "appareil\n"), ([], ""), (["comment"], "")]
    assert room not in said


# A `gh api` that answers as the real one: pages of 30 or `per_page` comments, the first alone without
# --paginate, the --jq filter applied to each page apart.
PAGED_GH = r"""#!/bin/bash
[ "$1" = api ] || exit 1
shift
all='' filter=. url=''
while [ $# -gt 0 ]; do
  case "$1" in
    --paginate) all=1 ;;
    --jq) shift; filter=$1 ;;
    *) url=$1 ;;
  esac
  shift
done
case "$url" in
  */issues/comments/*) exec jq -r --argjson id "${url##*/}" ".[] | select(.id == \$id) | $filter" "$COMMENTS" ;;
  */issues/7/comments*) ;;
  */issues/7) echo '{"body": "texte de l’issue"}' | jq -r "$filter"; exit ;;
  *) exit 1 ;;
esac
size=30
case "$url" in *per_page=*) size=${url##*per_page=} ;; esac
total=$(jq length "$COMMENTS")
at=0
while :; do
  [ "$at" != "$FAIL_AT" ] || exit 1
  jq ".[$at:$((at + size))]" "$COMMENTS" | jq -r "$filter"
  at=$((at + size))
  [ -n "$all" ] && [ "$at" -lt "$total" ] || break
done
"""


def last_said(tmp_path, authors: list[str], fail_at: str = "") -> subprocess.CompletedProcess:
    """scripts/dernier-dit.sh on the issue 7, whose n-th comment is by the n-th author."""
    gh = tmp_path / "bin" / "gh"
    gh.parent.mkdir(exist_ok=True)
    gh.write_text(PAGED_GH, encoding="utf-8")
    gh.chmod(0o755)
    comments = [{"id": 1000 + n, "user": {"login": a}, "body": f"dit {n}\n\n- suite"} for n, a in enumerate(authors, 1)]
    (tmp_path / "comments.json").write_text(json.dumps(comments), encoding="utf-8")
    env = {
        "PATH": f"{gh.parent}{os.pathsep}{os.environ['PATH']}",
        "COMMENTS": str(tmp_path / "comments.json"),
        "FAIL_AT": fail_at,
        "GITHUB_REPOSITORY": "exemple/energie",
    }
    script = str(ROOT / "scripts" / "dernier-dit.sh")
    return subprocess.run([script, "7"], env=env, capture_output=True, text=True, check=False)  # noqa: S603


BOT = "github-actions[bot]"


@pytest.mark.parametrize(
    ("authors", "said"),
    [
        ([], "texte de l’issue\n"),
        (["passant"], "texte de l’issue\n"),
        ([BOT, BOT, "passant"], "dit 2\n\n- suite\n"),
        ([BOT] * 31, "dit 31\n\n- suite\n"),
        ([BOT] * 130, "dit 130\n\n- suite\n"),
        ([BOT] * 40 + ["passant"] * 200, "dit 40\n\n- suite\n"),  # nothing of the bot on the last pages
    ],
)
def test_the_last_words_of_an_alert_are_found_on_any_page(tmp_path, authors, said):
    """#1190: beyond 30 comments the 30th was taken for the last one, and the alert told every night."""
    done = last_said(tmp_path, authors)
    assert (done.returncode, done.stdout) == (0, said), done.stderr


def test_a_page_that_cannot_be_read_stops_the_step(tmp_path):
    assert last_said(tmp_path, [BOT] * 130, fail_at="100").returncode != 0


def test_every_alert_step_reads_the_last_words_in_one_place():
    runs = {s["name"]: s["run"] for s in steps("collect.yml", "collect") if s.get("name", "").startswith("Alerte")}
    readers = {name for name, run in runs.items() if 'last=$(scripts/dernier-dit.sh "$num")' in run}
    assert readers == {
        "Alerte jetons à renouveler",
        "Alerte IA bloquée",
        "Alerte froid prolongé",
        "Alerte appareil injoignable",
    }
    # any other reading of the comments goes through every page
    lines = [line for run in runs.values() for line in run.splitlines() if "/comments" in line]
    assert lines and all("gh api --paginate " in line and "| last" not in line for line in lines)
