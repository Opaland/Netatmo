"""Restore the encrypted backup downloaded from the app (S-1.15).

The bundle is {"format": "intuis-history-backup/1", "created": iso, "keyinfo": {...},
"files": {"<name>.enc.json": <envelope>, ...}}: every document is still encrypted. Before
writing anything, each file is decrypted in memory with DATA_PASSPHRASE (a wrong phrase or a
damaged file stops the restore) and its salt and derivation are compared to the backup's keyinfo
(the app derives its key from keyinfo.json alone), then the envelopes are written back unchanged.
A document of data/ the backup does not have and that keyinfo no longer opens (a `rekey` since)
is moved to data-avant-restauration/, as `rekey` keeps a copy (#841). So is a monthly file (#988)
the backup does not have while it has its document (the yearly file or another month): left there, it
would be read over what is restored. A month the backup's meta lists without holding it is said.
"""

from __future__ import annotations

import base64
import json
import re
import shutil
from pathlib import Path

from .crypto import DecryptError, Kdf, decrypt_json, envelope_kdf, keyinfo_doc, parse_keyinfo
from .storage import MONTH_NAME

FORMAT = "intuis-history-backup/1"
# Plain file names only (no path), and never the Netatmo refresh token: it rotates at every
# collection, an old copy would be refused and would overwrite the current one.
_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*\.enc\.json$")
EXCLUDED = {"netatmo-token.enc.json"}


class BackupError(ValueError):
    pass


def read_bundle(path: Path) -> dict:
    try:
        bundle = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        raise BackupError(f"Sauvegarde illisible : {exc}") from exc
    if not isinstance(bundle, dict) or bundle.get("format") != FORMAT:
        raise BackupError(f"Format inconnu (attendu {FORMAT})")
    info = bundle.get("keyinfo")
    if not isinstance(info, dict) or "salt" not in info:
        raise BackupError("keyinfo absent de la sauvegarde")
    try:
        parse_keyinfo(info)  # version 1 (PBKDF2) or 2 (Argon2id, #139)
    except DecryptError as exc:
        raise BackupError(f"keyinfo de la sauvegarde refusé : {exc}") from exc
    if not isinstance(bundle.get("files"), dict) or "meta.enc.json" not in bundle["files"]:
        raise BackupError("meta.enc.json absent de la sauvegarde")
    return bundle


def _opened_by(env: object, salt: bytes, kdf: Kdf) -> bool:
    """Whether this envelope was written with this salt and derivation (those of a keyinfo.json)."""
    try:
        return envelope_kdf(env) == kdf and base64.b64decode(env["salt"]) == salt  # type: ignore[index]
    except (DecryptError, KeyError, TypeError, ValueError):
        return False


def set_aside_dir(data_dir: Path) -> Path:
    return data_dir.with_name(f"{data_dir.name}-avant-restauration")


def _document(name: str) -> str:
    """The document a file belongs to: « 2026-12.hourly.enc.json » is part of « 2026.hourly.enc.json »."""
    m = MONTH_NAME.match(name.removesuffix(".enc.json"))
    return f"{m.group(1)}.{m.group(3)}.enc.json" if m else name


def missing_months(path: Path, passphrase: str) -> list[str]:
    """#988: the monthly files the meta of the backup lists and the backup does not hold."""
    files = read_bundle(path)["files"]
    try:
        meta = decrypt_json(files["meta.enc.json"], passphrase)
        listed = meta.get("month_files") or {}  # type: ignore[union-attr]
        names = [f"{month}.{kind}.enc.json" for kind, months in listed.items() for month in months]
    except (DecryptError, AttributeError, KeyError, TypeError, ValueError) as exc:
        raise BackupError("meta.enc.json illisible") from exc
    return sorted(n for n in names if n not in files)


def leftovers(path: Path, data_dir: Path) -> tuple[list[str], list[str], list[str]]:
    """The documents of data_dir the backup does not have: (those left where they are, those keyinfo
    of the backup does not open, the months that would be read over the restored document). The last
    two are moved aside. The Netatmo token is never in a backup and is read by its own salt: left out."""
    bundle = read_bundle(path)
    salt, kdf = parse_keyinfo(bundle["keyinfo"])
    documents = {_document(n) for n in bundle["files"]}
    kept: list[str] = []
    stale: list[str] = []
    newer: list[str] = []
    for p in sorted(data_dir.glob("*.enc.json")):
        if p.name in bundle["files"] or p.name in EXCLUDED:
            continue
        try:
            env = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            env = None
        if not _opened_by(env, salt, kdf):
            stale.append(p.name)
        elif _document(p.name) != p.name and _document(p.name) in documents:
            newer.append(p.name)
        else:
            kept.append(p.name)
    return kept, stale, newer


def restore(path: Path, data_dir: Path, passphrase: str, dry_run: bool = False) -> list[str]:
    """Check every file decrypts, then write keyinfo.json and the envelopes into data_dir.

    Returns the names written (or that would be written with dry_run)."""
    bundle = read_bundle(path)
    salt, kdf = parse_keyinfo(bundle["keyinfo"])
    files: dict[str, dict] = {}
    for name, env in bundle["files"].items():
        if name in EXCLUDED:
            continue
        if not _NAME.match(name):
            raise BackupError(f"Nom de fichier refusé : {name!r}")
        try:
            decrypt_json(env, passphrase)
        except DecryptError as exc:
            raise BackupError(f"{name} : phrase de passe incorrecte ou fichier abîmé") from exc
        except (KeyError, TypeError, ValueError) as exc:
            raise BackupError(f"{name} : enveloppe invalide") from exc
        if not _opened_by(env, salt, kdf):
            raise BackupError(f"{name} : sel ou dérivation différents du keyinfo de la sauvegarde")
        files[name] = env
    names = ["keyinfo.json", *sorted(files)]
    _kept, stale, newer = leftovers(path, data_dir)
    moved = stale + newer
    aside = set_aside_dir(data_dir)
    if moved and aside.exists() and any(aside.iterdir()):
        raise BackupError(f"Le dossier {aside} existe déjà : déplacez-le avant de restaurer")
    if dry_run:
        return names
    data_dir.mkdir(parents=True, exist_ok=True)
    if moved:  # moved before anything is written: a stop half-way leaves them in one of the two places
        aside.mkdir(parents=True, exist_ok=True)
        for name in moved:
            shutil.move(data_dir / name, aside / name)
    (data_dir / "keyinfo.json").write_text(json.dumps(keyinfo_doc(*parse_keyinfo(bundle["keyinfo"]))) + "\n")
    for name, env in files.items():
        (data_dir / name).write_text(json.dumps(env) + "\n")
    return names
