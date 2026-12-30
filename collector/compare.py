"""Compare two copies of the encrypted data (S-8.3, #23: the move to a `data` branch and back).

Every document of both folders is decrypted with DATA_PASSPHRASE; the copy is accepted only when
both hold the same file names, the same keyinfo.json, the same decrypted documents and the same
totals (`verify`). Public logs: the result says how many files and years, never a value, a name
of a room or a total.
"""

from __future__ import annotations

import json
from pathlib import Path

from .crypto import DecryptError, decrypt_json
from .storage import _DATED, MONTH_NAME, MONTHLY_KINDS, Store


class CompareError(SystemExit):
    pass


# #1188: the likely cause of a lost month (its file, or days of it), and where the ways out are written.
AFTER_RESTORE = (
    " Un mois manque, en entier ou en partie : c'est ce que laisse une restauration (restore-backup), qui met de côté, "
    "dans data-avant-restauration/, les mois absents de la sauvegarde. Rien n'est envoyé. Suivez README, "
    "« Branche des données », « Après une restauration »."
)


def compare_dirs(source: Path, copy: Path, passphrase: str) -> tuple[int, int]:
    """(files, years) when `copy` holds exactly the data of `source`; CompareError otherwise."""
    if not (source / "keyinfo.json").is_file():
        raise CompareError("keyinfo.json absent de la source")
    names = {p.name for p in source.glob("*.json")}
    other = {p.name for p in copy.glob("*.json")}
    if names != other:
        missing, extra = sorted(names - other), sorted(other - names)
        raise CompareError(f"Fichiers différents : manquants {missing}, en trop {extra}")
    if json.loads((source / "keyinfo.json").read_text()) != json.loads((copy / "keyinfo.json").read_text()):
        raise CompareError("keyinfo.json différent")
    for name in sorted(n for n in names if n.endswith(".enc.json")):
        expected = decrypt_json(json.loads((source / name).read_text()), passphrase)  # a wrong phrase stops here
        if decrypt_json(json.loads((copy / name).read_text()), passphrase) != expected:
            raise CompareError(f"{name} : contenu déchiffré différent")
    before, after = Store(source, passphrase).all_totals(), Store(copy, passphrase).all_totals()
    if before != after:
        raise CompareError("Totaux différents")
    return len(names), len(before[1])


def _days(doc: dict) -> set[str]:
    """The days a fine document holds, whatever the series: a room gone from the copy loses no day of the home."""
    out: set[str] = set()
    for k, v in doc.items():
        if _DATED.match(k):
            out.add(k[:10])
        elif isinstance(v, dict):
            out |= _days(v)
    return out


def _shortened_months(before: Store, copy: Store) -> list[str]:
    """The files (the month's, else the year's) of which the copy no longer has every day. A
    collection only adds days, so an ordinary copy has none; the names alone do not tell it: after a
    restore set a month aside, the next collection makes its file again with the recent days only (#1188)."""
    names = {MONTH_NAME.sub(r"\1.\3", n) for n in before._names()}
    out: set[str] = set()
    for name in names:
        year, _, kind = name.partition(".")
        if kind in MONTHLY_KINDS:
            for day in _days(before.doc(name)) - _days(copy.doc(name)):
                month = f"{day[:7]}.{kind}"
                out.add(f"{month if before._path(month).exists() else name}.enc.json")
    return sorted(out)


def compare_before(before: Path, copy: Path, passphrase: str) -> int:
    """The destination before the copy (#523 review): every file it had is still in the copy, with
    every day of its fine documents, and both open with the passphrase. Returns how many years have
    other totals (a forward copy adds nights); CompareError when a file or a day would be
    lost. No destination before: 0."""
    if not (before / "keyinfo.json").is_file():
        return 0
    lost = sorted({p.name for p in before.glob("*.json")} - {p.name for p in copy.glob("*.json")})
    if lost:
        month = any(MONTH_NAME.match(n.removesuffix(".enc.json")) for n in lost)
        why = AFTER_RESTORE if month else ""
        raise CompareError(f"La copie perdrait des fichiers de la destination : {lost}.{why}")
    new_store = Store(copy, passphrase)
    try:
        old_store = Store(before, passphrase)
        old, shortened = old_store.file_totals(), _shortened_months(old_store, new_store)
    except DecryptError as exc:
        # #529: the destination was rekeyed (or the source) between two copies. Prudent refusal,
        # said in words: nothing is sent, the owner decides (README, « Branche des données »).
        raise CompareError(
            "La destination d'avant ne s'ouvre pas avec la phrase de passe actuelle (phrase changée "
            "depuis la dernière copie ?) : rien n'est envoyé."
        ) from exc
    if shortened:
        raise CompareError(f"La copie perdrait des jours de la destination, dans : {shortened}.{AFTER_RESTORE}")
    new = new_store.file_totals()
    return sum(1 for y in set(old) | set(new) if old.get(y) != new.get(y))
