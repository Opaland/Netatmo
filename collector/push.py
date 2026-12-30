"""#800: Web Push notifications, sent at the end of the collection next to the alert issues.

Nothing here decides that an alert exists: each « Alerte … » step of the workflow writes one word
in PUSH_FILE when it opens or updates its issue (collect.yml), and this module turns those words
into notifications for the devices that asked for them (`plan`, pure). One rule, one place.

- A device is a browser's push subscription (its address at the push service of Apple, Google,
  Mozilla or Microsoft, and two keys), sealed by the app into one of SLOTS repository secrets,
  with the alerts chosen on that device, and its quiet range (#1199): that range goes back to the
  device inside the encrypted message, and its service worker, which knows the local time, decides.
- A message is encrypted for the device (RFC 8291, aes128gcm): the push service relays bytes it
  cannot read. Every message is padded to the same size, so that its size does not tell one alert
  from another. The text carries no value and no name, like the issues: a title, a sentence and
  the page of the app that shows the rest.
- Each request is signed with the VAPID private key of that device's subscription (RFC 8292). The
  pair is made in the device's browser when it subscribes; the private key is sealed in the same
  secret as the subscription and kept nowhere else: nobody but the collection can send to it.
- Not configured (no device): no call, nothing printed.

The public log gets counts and slot numbers only: never an address, a key or a message.
"""

from __future__ import annotations

import base64
import json
import os
import re
import time
from dataclasses import dataclass, field
from datetime import date
from typing import Any
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

# One secret per device, PUSH_SUBSCRIPTION_1 … PUSH_SUBSCRIPTION_<SLOTS>: a secret cannot be read
# back, so a device could not add itself to a shared list. Same number as the app
# (web/src/push.ts), held in agreement by web/src/__fixtures__/push-cases.json.
SLOTS = 6

# The push services of the browsers, the only hosts a notification is ever posted to (the address
# comes from a secret written by the app: never trusted to name another server).
HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")
HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com")
MAX_ENDPOINT = 2000

# Alert → (title, sentence, page of the app). In the order of the « Alerte … » steps of
# collect.yml; the same codes as the app's choices. No value, no name: the page shows them.
MESSAGES: dict[str, tuple[str, str, str]] = {
    "collecte": (
        "La collecte de cette nuit a échoué",
        "Les données d'hier ne sont pas arrivées. L'état des données dit quelle source a échoué.",
        "#etat",
    ),
    "documents": (
        "Une partie des données est mise de côté",
        "Un document avec une valeur illisible garde sa version précédente. Le reste de la collecte est enregistré.",
        "#etat",
    ),
    "jeton": (
        "Un jeton est à renouveler",
        "Un jeton ou un consentement doit être renouvelé pour que la collecte continue.",
        "#parametres-sources",
    ),
    "ia": (
        "IA bloquée",
        "Les appels à l'IA sont arrêtés par une protection de budget. Le reste de la collecte continue.",
        "#etat",
    ),
    "froid": (
        "Froid prolongé",
        "Une pièce suivie est restée sous le seuil choisi.",
        "#parametres-objectifs",
    ),
    "jour": (
        "Jour inhabituel",
        "Hier, le chauffage s'est nettement écarté de ce qu'annonçait la météo.",
        "#historique-jours-{day}",
    ),
    "veille": (
        "Veille en hausse",
        "La consommation de veille du logement monte depuis plusieurs nuits.",
        "#usages-veille",
    ),
    "appareil": (
        "Appareil injoignable ou pile faible",
        "Un appareil ne répond plus ou une pile faiblit.",
        "#etat",
    ),
    "essai": (
        "Notification d'essai",
        "Les notifications de la collecte arrivent sur cet appareil.",
        "#parametres-objectifs",
    ),
}
# Another text of an alert the app offers: sent to the devices that chose that one.
VARIANTS = {"documents": "collecte"}
KINDS = tuple(k for k in MESSAGES if k != "essai" and k not in VARIANTS)
DATED = ("jour",)

RECORD_SIZE = 4096
# Plaintext and padding of every message: 86 + PADDED + 16 bytes on the wire, far below the 4 096
# bytes every push service accepts.
PADDED = 1024
TTL = 24 * 3600  # kept a day for a phone that is off, then dropped by the push service
VAPID_LIFE = 12 * 3600  # RFC 8292: a day at most


class PushError(ValueError):
    """A key or a subscription that cannot be used. Its message never quotes the value."""


def _unb64(text: Any, what: str) -> bytes:
    if not isinstance(text, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", text):
        raise PushError(f"{what} : base64url attendu")
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except ValueError:
        raise PushError(f"{what} : base64url attendu") from None


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


# ------------------------------------------------------------------ what to send
@dataclass(frozen=True)
class Event:
    """An alert told tonight: its code, and for a dated one the day of its link."""

    kind: str
    day: str | None = None


TRIAL = Event("essai")


def parse_events(text: str) -> tuple[list[Event], int]:
    """The lines the alert steps wrote (« jeton », « jour 2026-12-25 »), each once, and how many
    lines were not understood (never quoted)."""
    events: list[Event] = []
    ignored = 0
    for line in text.splitlines():
        words = line.split()
        if not words:
            continue
        kind, rest = words[0], words[1:]
        event = None
        if (kind in KINDS or kind in VARIANTS) and kind not in DATED and not rest:
            event = Event(kind)
        elif kind in DATED and len(rest) == 1 and re.fullmatch(r"\d{4}-\d{2}-\d{2}", rest[0]):
            try:
                date.fromisoformat(rest[0])
                event = Event(kind, rest[0])
            except ValueError:
                event = None
        if event is None:
            ignored += 1
        elif event not in events:
            events.append(event)
    return events, ignored


def payload(event: Event, quiet: tuple[int, int] | None = None) -> bytes:
    """What the service worker of the app shows: a title, a sentence, the page to open; and the
    quiet range of the device, when it has one."""
    title, body, url = MESSAGES[event.kind]
    message: dict[str, Any] = {
        "title": title,
        "body": body,
        "url": url.format(day=event.day or ""),
        "tag": VARIANTS.get(event.kind, event.kind),
    }
    if quiet:
        message["calme"] = {"from": quiet[0], "to": quiet[1]}
    return json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode()


# ------------------------------------------------------------------ subscriptions
@dataclass(frozen=True)
class Subscription:
    endpoint: str
    p256dh: bytes  # the device's public key, uncompressed P-256 point (65 bytes)
    auth: bytes  # its authentication secret (16 bytes)
    vapid: ec.EllipticCurvePrivateKey  # signs the requests to this subscription, and to no other
    alertes: tuple[str, ...] = KINDS
    quiet: tuple[int, int] | None = None  # #1199: minutes of the device's day


# The whole address: https, a lower-case host, no port, no user, a path of printable ASCII.
_ENDPOINT = re.compile(r"https://([a-z0-9.-]+)/[\x21-\x7e]*")


def allowed_endpoint(url: Any) -> bool:
    """An https address at one of the browsers' push services, on the default port, without user."""
    if not isinstance(url, str) or len(url) > MAX_ENDPOINT:
        return False
    m = _ENDPOINT.fullmatch(url)
    if not m:
        return False
    host = m.group(1)
    return host in HOSTS or any(host.endswith(suffix) and len(host) > len(suffix) for suffix in HOST_SUFFIXES)


def parse_quiet(raw: Any) -> tuple[int, int] | None:
    """The quiet range of a device; None when there is none or it cannot be read: the alert then
    arrives with its sound, never lost."""
    if not isinstance(raw, dict):
        return None
    bounds = (raw.get("from"), raw.get("to"))
    if any(isinstance(m, bool) or not isinstance(m, int) or not 0 <= m < 24 * 60 for m in bounds):
        return None
    return bounds if bounds[0] != bounds[1] else None


def parse_subscription(raw: str) -> Subscription:
    """A slot's secret: {"endpoint", "keys": {"p256dh", "auth"}, "vapid", "alertes"?,
    "calme"?}; raises PushError."""
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        raise PushError("JSON illisible") from None
    if not isinstance(data, dict):
        raise PushError("objet attendu")
    if not allowed_endpoint(data.get("endpoint")):
        raise PushError("service de push inconnu")
    keys = data.get("keys")
    if not isinstance(keys, dict):
        raise PushError("clés absentes")
    p256dh, auth = _unb64(keys.get("p256dh"), "clé publique"), _unb64(keys.get("auth"), "secret d'authentification")
    if len(p256dh) != 65 or p256dh[0] != 4:
        raise PushError("clé publique : point P-256 non compressé attendu")
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), p256dh)
    except ValueError:
        raise PushError("clé publique : point hors de la courbe") from None
    if len(auth) != 16:
        raise PushError("secret d'authentification : 16 octets attendus")
    vapid = load_private_key(data.get("vapid"))
    chosen = data.get("alertes")
    if chosen is None:
        alertes = KINDS
    elif isinstance(chosen, list):
        alertes = tuple(k for k in KINDS if k in [c for c in chosen if isinstance(c, str)])
    else:
        raise PushError("liste d'alertes attendue")
    return Subscription(data["endpoint"], p256dh, auth, vapid, alertes, parse_quiet(data.get("calme")))


def plan(events: list[Event], subs: dict[int, Subscription], only: int | None = None) -> list[tuple[int, Event]]:
    """Who receives what: each device, in the order of its slot, the alerts it chose. The trial
    goes to every device whatever its choice, or to the slot `only`."""
    out = []
    for slot in sorted(subs):
        if only is not None and slot != only:
            continue
        for event in events:
            if event.kind == TRIAL.kind or VARIANTS.get(event.kind, event.kind) in subs[slot].alertes:
                out.append((slot, event))
    return out


# ------------------------------------------------------------------ encryption (RFC 8291)
def _raw_public(key: ec.EllipticCurvePrivateKey) -> bytes:
    n = key.public_key().public_numbers()
    return b"\x04" + n.x.to_bytes(32, "big") + n.y.to_bytes(32, "big")


def encrypt(
    plaintext: bytes,
    ua_public: bytes,
    auth: bytes,
    *,
    as_private: ec.EllipticCurvePrivateKey | None = None,
    salt: bytes | None = None,
    pad_to: int = PADDED,
) -> bytes:
    """The body of a push message for a device (aes128gcm, one record). A new key pair and a new
    salt for each message; `as_private` and `salt` are given by the tests of the RFC example only.
    `pad_to`: length of the record before encryption (0: the text and its delimiter alone)."""
    if pad_to and len(plaintext) + 1 > pad_to:
        raise ValueError("message trop long pour sa taille fixe")
    sender = as_private or ec.generate_private_key(ec.SECP256R1())
    salt = salt if salt is not None else os.urandom(16)
    as_public = _raw_public(sender)
    shared = sender.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    ikm = HKDF(hashes.SHA256(), 32, auth, b"WebPush: info\x00" + ua_public + as_public).derive(shared)
    cek = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\x00").derive(ikm)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\x00").derive(ikm)
    record = plaintext + b"\x02"  # the delimiter of the last record, then zeros
    record += b"\x00" * max(0, pad_to - len(record))
    header = salt + RECORD_SIZE.to_bytes(4, "big") + bytes([len(as_public)]) + as_public
    return header + AESGCM(cek).encrypt(nonce, record, None)


# ------------------------------------------------------------------ VAPID (RFC 8292)
def load_private_key(text: Any) -> ec.EllipticCurvePrivateKey:
    """The VAPID private key of a subscription: the P-256 scalar in base64url (the « d » of the
    pair made by the app)."""
    raw = _unb64(text, "clé VAPID")
    if len(raw) != 32:
        raise PushError("clé VAPID : 32 octets attendus")
    try:
        return ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
    except ValueError:
        raise PushError("clé VAPID : hors de la courbe") from None


def public_key(key: ec.EllipticCurvePrivateKey) -> str:
    return _b64(_raw_public(key))


def vapid_header(key: ec.EllipticCurvePrivateKey, endpoint: str, subject: str, now: float | None = None) -> str:
    """« Authorization » of a push request: a token signed for that push service and for 12 hours."""
    parts = urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(now if now is not None else time.time()) + VAPID_LIFE,
        "sub": subject,
    }
    head = _b64(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = _b64(json.dumps(claims, separators=(",", ":")).encode())
    r, s = decode_dss_signature(key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    signature = _b64(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={head}.{body}.{signature}, k={public_key(key)}"


# ------------------------------------------------------------------ sending
@dataclass
class Report:
    """Counts and slot numbers, for the public log."""

    sent: int = 0
    expired: list[int] = field(default_factory=list)  # 404 / 410: the device unsubscribed
    refused: list[int] = field(default_factory=list)  # 4xx: key or address not accepted
    failed: list[int] = field(default_factory=list)  # network, 429, 5xx: tried again next time

    def lines(self) -> list[str]:
        def slots(xs: list[int]) -> str:
            return ", ".join(f"emplacement {n}" for n in sorted(set(xs)))

        out = []
        if self.sent:
            s = "s" if self.sent > 1 else ""
            out.append(f"{self.sent} notification{s} envoyée{s}")
        if self.expired:
            out.append(f"Abonnement expiré ({slots(self.expired)}) : à réactiver ou à retirer dans l'appli")
        if self.refused:
            out.append(
                f"Notification refusée par le service de push ({slots(self.refused)}) : à réactiver dans l'appli"
            )
        if self.failed:
            out.append(f"Notification non remise, service de push injoignable ou saturé ({slots(self.failed)})")
        return out


def http_client() -> httpx.Client:
    return httpx.Client(timeout=10, follow_redirects=False)


def send(
    messages: list[tuple[int, Event]],
    subs: dict[int, Subscription],
    subject: str,
    http: httpx.Client,
) -> Report:
    """Post each message to its device's push service. An error is counted, never raised."""
    report = Report()
    gone: set[int] = set()  # expired or refused: the night's other alerts are not tried there
    for slot, event in messages:
        if slot in gone:
            continue
        sub = subs[slot]
        headers = {
            "Authorization": vapid_header(sub.vapid, sub.endpoint, subject),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(TTL),
            "Urgency": "normal",
        }
        try:
            status = http.post(
                sub.endpoint, content=encrypt(payload(event, sub.quiet), sub.p256dh, sub.auth), headers=headers
            ).status_code
        except httpx.HTTPError:  # its message holds the address: only counted
            report.failed.append(slot)
            continue
        if 200 <= status < 300:
            report.sent += 1
        elif status in (404, 410):
            report.expired.append(slot)
            gone.add(slot)
        elif status == 429 or status >= 500:
            report.failed.append(slot)
        else:
            report.refused.append(slot)
            gone.add(slot)
    return report


# ------------------------------------------------------------------ the command
def _say(text: str, warning: bool = False) -> None:
    print(f"::warning::{text}" if warning and os.environ.get("GITHUB_ACTIONS") else text)


def subject() -> str:
    """The contact of the VAPID token: the address of the app (APP_URL, else its GitHub Pages)."""
    site = os.environ.get("APP_URL", "").strip()
    if not site:
        owner, _, repo = os.environ.get("GITHUB_REPOSITORY", "").partition("/")
        site = f"https://{owner.lower()}.github.io/{repo}" if owner and repo else "https://github.com"
    return site.rstrip("/")


def notify(trial: bool = False, only: int | None = None) -> None:
    """`python -m collector notifier`: send tonight's alerts (or a trial) to the subscribed devices.
    Never raises for a subscription or a push service: the collection is not red for a
    notification, the log says what was not delivered."""
    raw_subs = {n: os.environ.get(f"PUSH_SUBSCRIPTION_{n}", "").strip() for n in range(1, SLOTS + 1)}
    raw_subs = {n: raw for n, raw in raw_subs.items() if raw}
    if not raw_subs:
        if trial:
            _say("Notifications non configurées : rien à envoyer (⚙ Objectifs et alertes dans l'appli).")
        return
    if trial:
        events, ignored = [TRIAL], 0
    else:
        path = os.environ.get("PUSH_FILE", "")
        try:
            text = open(path, encoding="utf-8").read() if path else ""  # noqa: SIM115
        except OSError:
            text = ""
        events, ignored = parse_events(text)
        if ignored:
            _say(f"{ignored} ligne(s) d'alerte illisible(s), ignorée(s)", warning=True)
        if not events:
            return
    subs: dict[int, Subscription] = {}
    for n, raw in raw_subs.items():
        try:
            subs[n] = parse_subscription(raw)
        except PushError as err:
            _say(f"Abonnement illisible, emplacement {n} ({err}) : à réactiver dans l'appli", warning=True)
    with http_client() as http:
        report = send(plan(events, subs, only), subs, subject(), http)
    for i, line in enumerate(report.lines()):
        _say(line, warning=not (i == 0 and report.sent))
