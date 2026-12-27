"""#988 (D170): the JSON compressed before it is encrypted (version 2 of the envelope)."""

import base64
import gzip
import json
from pathlib import Path

import pytest
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from collector import storage
from collector.crypto import (
    MIN_ITERATIONS,
    DecryptError,
    decrypt_bytes,
    decrypt_json,
    derive_key,
    encrypt_json,
    pack_gzip,
    padded_length,
    unpack_gzip,
)
from collector.rekey import rekey
from collector.storage import Store

FIXTURES = Path(__file__).parents[1] / "web/src/__fixtures__"
SALT = b"0" * 16
DOC = {"daily": {"100": {f"2026-01-{d:02d}": 1000.5 + d for d in range(1, 29)}}, "txt": "Salle de bain é"}


def test_the_vector_the_app_reads_is_the_same_document():
    """web/src/aggregate.test.ts reads the same file."""
    plain = json.loads((FIXTURES / "python-vector.json").read_text())
    packed = json.loads((FIXTURES / "python-vector-gzip.json").read_text())
    assert packed["v"] == 2 and decrypt_json(packed, "test") == decrypt_json(plain, "test")


def test_compressed_and_plain_envelopes_read_the_same():
    v1, v2 = (encrypt_json(DOC, "pw", SALT, MIN_ITERATIONS, compress=c) for c in (False, True))
    assert (v1["v"], v2["v"]) == (1, 2)
    assert decrypt_json(v1, "pw") == decrypt_json(v2, "pw") == DOC
    assert json.loads(decrypt_bytes(v2, "pw")) == DOC  # the data audit parses the bytes itself


def test_the_size_published_follows_the_same_steps():
    """#138: compressed or not, the size of the file says a step, not the activity of the home."""
    import random

    noise = random.Random(988)
    for n in (10, 5000, 40_000, 300_000):
        size = len(pack_gzip(bytes(noise.randrange(256) for _ in range(n))))
        assert size == padded_length(size) and size > n


def test_a_damaged_compressed_content_is_a_file_that_does_not_open():
    good = pack_gzip(b'{"a":1}')
    assert unpack_gzip(good) == b'{"a":1}'
    for bad in (b"", b"\x00\x00", good[:10], b"\xff" + good[1:], good[:4] + b"x" + good[5:], b'{"a":1}'):
        with pytest.raises(DecryptError):
            unpack_gzip(bad)
    env = encrypt_json({"a": 1}, "pw", SALT, MIN_ITERATIONS)
    with pytest.raises(DecryptError):  # plain text said to be compressed
        decrypt_json({**env, "v": 2}, "pw")


def test_the_layout_is_a_length_a_gzip_stream_and_zeros():
    env = encrypt_json(DOC, "pw", SALT, MIN_ITERATIONS, compress=True)
    pt = AESGCM(derive_key("pw", SALT, MIN_ITERATIONS)).decrypt(
        base64.b64decode(env["iv"]), base64.b64decode(env["ct"]), None
    )
    n = int.from_bytes(pt[:4], "big")
    assert json.loads(gzip.decompress(pt[4 : 4 + n])) == DOC and not any(pt[4 + n :])


def test_the_store_reads_both_and_rewrites_only_what_changed(tmp_path):
    """Turning the compression on rewrites no unchanged file: each one follows at its next change."""
    old = Store(tmp_path, "pw", compress=False)
    old.put("linky", "daily", "2026-01-01", None, 1.0)
    old.put("shelly", "daily", "p0", "2026-01-01", 2.0)
    old.save({"name": "x"}, [])
    new = Store(tmp_path, "pw", compress=True)
    assert new.doc("linky")["daily"] == {"2026-01-01": 1.0}
    new.put("linky", "daily", "2026-01-02", None, 3.0)
    new.put("shelly", "daily", "p0", "2026-01-01", 2.0)
    new.save({"name": "x"}, [])
    versions = {p.name: json.loads(p.read_text())["v"] for p in tmp_path.glob("*.enc.json")}
    assert versions["linky.enc.json"] == 2 and versions["shelly.enc.json"] == 1
    assert Store(tmp_path, "pw").doc("linky")["daily"] == {"2026-01-01": 1.0, "2026-01-02": 3.0}


def test_a_new_passphrase_keeps_the_version_of_each_file(tmp_path):
    data = tmp_path / "data"
    for name, compress in (("linky", True), ("shelly", False)):
        store = Store(data, "pw", compress=compress)
        store.put(name, "daily", "2026-01-01", None, 1.0)
        store.save({"name": "x"}, [])
    rekey(data, "pw", "une autre phrase de passe bien longue 2026")
    versions = {p.stem.split(".")[0]: json.loads(p.read_text())["v"] for p in data.glob("*.enc.json")}
    assert versions["linky"] == 2 and versions["shelly"] == 1


def test_the_real_data_is_compressed(tmp_path):
    """Step 2 of D170: a collection writes version 2 without being asked, about five times smaller."""
    assert storage.COMPRESS is True
    for name, compress in (("defaut", None), ("clair", False)):
        store = Store(tmp_path / name, "pw") if compress is None else Store(tmp_path / name, "pw", compress=compress)
        for i in range(3000):
            store.put("hourly", "watts", f"p{i // 1000}", f"2026-{i % 1000:04d}", 1000.5 + i)
        store.save({"name": "x"}, [])
    v2, v1 = (tmp_path / n / "hourly.enc.json" for n in ("defaut", "clair"))
    assert (json.loads(v2.read_text())["v"], json.loads(v1.read_text())["v"]) == (2, 1)
    assert v2.stat().st_size < v1.stat().st_size / 2
