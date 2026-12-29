"""#988: the four fine documents (hourly, room30, linky30, station_h) are written in one file per month
over the yearly file, which stays frozen. Fictitious data only."""

from __future__ import annotations

import json
import math
import re
import subprocess
from pathlib import Path

import pytest

from collector import __main__ as cli
from collector.audit import audit, public_lines
from collector.backup import FORMAT, restore
from collector.compare import compare_dirs
from collector.crypto import Kdf, encrypt_json, envelope_kdf, parse_keyinfo
from collector.quality import report
from collector.rekey import rekey
from collector.storage import COMPUTED_META, Store, meta_extras

ROOT = Path(__file__).resolve().parent.parent
VECTOR = json.loads((ROOT / "web/src/__fixtures__/month-files.json").read_text(encoding="utf-8"))
PASS = "phrase-fichiers-mensuels-123"
HOME = {"id": "h", "name": "Maison fictive", "timezone": "Europe/Paris"}
ROOMS = [
    {"id": "r1", "name": "Pièce A", "category": "heating"},
    {"id": "r2", "name": "Pièce B", "category": "water_heater"},
]


def write(folder: Path, name: str, obj: dict) -> None:
    """One envelope as it lies in data/, whatever the Store would do."""
    Store(folder, PASS)  # makes keyinfo.json
    salt, kdf = parse_keyinfo(json.loads((folder / "keyinfo.json").read_text()))
    (folder / f"{name}.enc.json").write_text(json.dumps(encrypt_json(obj, PASS, salt, kdf)) + "\n")


def files(folder: Path) -> dict[str, bytes]:
    return {p.name.removesuffix(".enc.json"): p.read_bytes() for p in folder.glob("*.enc.json")}


def changed(before: dict[str, bytes], folder: Path) -> set[str]:
    after = files(folder)
    return {n for n in before.keys() | after.keys() if before.get(n) != after.get(n)}


def vector_folder(folder: Path) -> Store:
    for name, obj in VECTOR["parts"].items():
        write(folder, name, obj)
    return Store(folder, PASS)


def test_the_year_is_the_yearly_file_with_the_months_over_it(tmp_path):
    store = vector_folder(tmp_path)
    for name, expected in VECTOR["merged"].items():
        assert store.doc(name) == expected, name
    assert store.hourly_years() == [2026, 2027]
    assert store.room30_years() == [2026]
    assert store.linky_curve_years() == [2026]
    assert store.station_hourly_years() == [2025]


def test_the_meta_names_the_files_as_the_app_vector_expects(tmp_path):
    store = vector_folder(tmp_path)
    store.save(HOME, ROOMS)
    assert {k: store.meta[k] for k in VECTOR["meta"]} == VECTOR["meta"]


def test_an_archive_without_monthly_files_has_no_new_meta_key(tmp_path):
    write(tmp_path, "2026.hourly", VECTOR["parts"]["2026.hourly"])
    store = Store(tmp_path, PASS)
    store.save(HOME, ROOMS)
    assert "month_files" not in store.meta and "month_only_years" not in store.meta


def test_the_new_meta_keys_are_recomputed_never_handed_back():
    assert meta_extras({"month_files": {}, "month_only_years": {}, "contract": []}) == {"contract": []}
    assert {"month_files", "month_only_years"} <= COMPUTED_META


def frozen(folder: Path) -> Store:
    """Two yearly files as they are on the day of the change."""
    store = Store(folder, PASS, monthly=False)
    for name, section, sub, value in (
        ("2026.hourly", "hourly", "2026-11-30T23", 100.0),
        ("2026.hourly", "hourly", "2026-12-01T00", 200.0),
        ("2026.station_h", "hourly", "2026-12-01T00", [19.5, 50, None]),
    ):
        store.put(name, section, "r1", sub, value)
    store.put("2026.linky30", "curve", "2026-12-01T00:00", None, 40.0)
    store.put("2026.room30", "rooms", "r1", "2026-12-01", [1.0, 2.0, 19.0, 20.0])
    store.save(HOME, ROOMS)
    return Store(folder, PASS)


def test_only_the_month_that_changed_is_written_and_the_yearly_files_keep_their_bytes(tmp_path):
    store = frozen(tmp_path)
    before = files(tmp_path)
    store.put("2026.hourly", "hourly", "r1", "2026-12-02T00", 300.0)
    store.put("2026.linky30", "curve", "2026-12-02T00:00", None, 43.0)
    written = store.save(HOME, ROOMS)
    assert changed(before, tmp_path) == {"2026-12.hourly", "2026-12.linky30", "meta"}
    assert set(written) == {"2026-12.hourly.enc.json", "2026-12.linky30.enc.json", "meta.enc.json"}
    again = Store(tmp_path, PASS)
    assert again.doc("2026.hourly")["hourly"]["r1"] == {
        "2026-11-30T23": 100.0,
        "2026-12-01T00": 200.0,
        "2026-12-02T00": 300.0,
    }
    # a month file holds its month and nothing else
    assert again._file("2026-12.hourly") == {"hourly": {"r1": {"2026-12-01T00": 200.0, "2026-12-02T00": 300.0}}}

    before = files(tmp_path)
    again.put("2026.hourly", "hourly", "r1", "2027-01-01T00", 1.0)  # a stray key of another year
    again.put("2027.hourly", "hourly", "r1", "2027-01-01T00", 400.0)
    again.save(HOME, ROOMS)
    assert changed(before, tmp_path) == {"2026.hourly", "2027-01.hourly", "meta"}  # it stays in its document
    assert again.doc("2026.hourly")["hourly"]["r1"]["2027-01-01T00"] == 1.0


def test_a_value_of_the_yearly_file_corrected_goes_to_its_month_and_stays_corrected(tmp_path):
    store = frozen(tmp_path)
    before = files(tmp_path)
    store.put("2026.hourly", "hourly", "r1", "2026-11-30T23", 111.0)
    store.save(HOME, ROOMS)
    assert changed(before, tmp_path) == {"2026-11.hourly", "meta"}
    back = Store(tmp_path, PASS)
    back.put("2026.hourly", "hourly", "r1", "2026-11-30T23", 100.0)  # the yearly value again
    back.save(HOME, ROOMS)
    assert Store(tmp_path, PASS).doc("2026.hourly")["hourly"]["r1"]["2026-11-30T23"] == 100.0


def test_a_save_without_change_writes_nothing(tmp_path):
    store = frozen(tmp_path)
    store.put("2026.hourly", "hourly", "r1", "2026-12-02T00", 300.0)
    store.save(HOME, ROOMS)
    before = files(tmp_path)
    again = Store(tmp_path, PASS)
    again.replace("2026.hourly", json.loads(json.dumps(again.doc("2026.hourly"))))
    for name in ("2026.hourly", "2026.room30", "2026.linky30", "2026.station_h"):
        again.doc(name)
        again._dirty.add(name)
    assert again.save(HOME, ROOMS) == []
    assert changed(before, tmp_path) == set()


def test_a_key_that_is_not_dated_is_kept(tmp_path):
    store = frozen(tmp_path)
    store.set_top("2026.hourly", "note", {"seen": [1, 2]})
    store.set_top("2027.linky30", "source", "test")  # a year without a yearly file
    store.put("2027.linky30", "curve", "2027-01-01T00:00", None, 1.0)
    store.save(HOME, ROOMS)
    again = Store(tmp_path, PASS)
    assert again.doc("2026.hourly")["note"] == {"seen": [1, 2]}
    assert again.doc("2027.linky30") == {"source": "test", "curve": {"2027-01-01T00:00": 1.0}}


def test_delete_room_in_both_formats(tmp_path):
    store = frozen(tmp_path)
    for name, section, sub, value in (
        ("2026.hourly", "hourly", "2026-12-02T00", 3.0),
        ("2027.hourly", "hourly", "2027-01-01T00", 4.0),
        ("2027.room30", "rooms", "2027-01-01", [1.0, None, None, None]),
    ):
        store.put(name, section, "r1", sub, value)
        store.put(name, section, "r2", sub, value)
    store.save(HOME, ROOMS)
    before = files(tmp_path)
    doomed = Store(tmp_path, PASS)
    doomed.delete_room("r1")
    doomed.save(HOME, ROOMS)
    after = Store(tmp_path, PASS)
    for name in ("2026.hourly", "2027.hourly", "2026.room30", "2027.room30"):
        for section in after.doc(name).values():
            assert "r1" not in section, name
    assert after.doc("2027.hourly")["hourly"]["r2"] == {"2027-01-01T00": 4.0}
    assert after.doc("2026.hourly")["hourly"]["r2"] == {"2026-12-02T00": 3.0}
    # the yearly files that held the room are rewritten, the others are not touched
    assert changed(before, tmp_path) >= {"2026.hourly", "2026.room30", "2026-12.hourly", "2027-01.hourly"}
    assert "2026.linky30" not in changed(before, tmp_path)


def test_a_non_finite_value_writes_no_file_of_its_document(tmp_path):
    store = frozen(tmp_path)
    before = files(tmp_path)
    store.put("2026.hourly", "hourly", "r1", "2026-11-01T00", 1.0)
    store.put("2026.hourly", "hourly", "r1", "2026-12-02T00", math.nan)
    store.save(HOME, ROOMS)
    assert store.refused == ["2026.hourly"]
    assert changed(before, tmp_path) <= {"meta"}


def year_data(store: Store) -> None:
    store.put("2026", "daily", "r1", "2026-11-30", 1000.0)
    store.put("2026", "daily", "r1", "2026-12-01", 500.0)
    store.put("linky", "daily", "2026-12-01", None, 100.0)


def november(store: Store) -> None:
    for h in range(24):
        store.put("2026.hourly", "hourly", "r1", f"2026-11-30T{h:02d}", 10.0)
    store.put("2026.linky30", "curve", "2026-11-30T00:00", None, 5.0)
    store.put("2026.room30", "rooms", "r1", "2026-11-30", [[1.0] * 48, None, 19.0, 20.0])
    store.put("2026.station_h", "hourly", "m0", "2026-11-30T23", [19.0, 50, None])


def december(store: Store) -> None:
    for h in range(24):
        store.put("2026.hourly", "hourly", "r1", f"2026-12-01T{h:02d}", 100.0)
    store.put("2026.linky30", "curve", "2026-12-01T00:00", None, -9.0)  # impossible: the audit reports it
    store.put("2026.room30", "rooms", "r1", "2026-12-01", [[5.0] * 48, None, 19.0, 20.0])
    store.put("2026.station_h", "hourly", "m0", "2026-12-01T00", [19.0, 50, None])


def test_the_audit_and_verify_say_the_same_before_and_after_the_split(tmp_path):
    whole = Store(tmp_path / "annuel", PASS, monthly=False)
    for step in (year_data, november, december):
        step(whole)
    whole.save(HOME, ROOMS)
    split = Store(tmp_path / "decoupe", PASS, monthly=False)
    year_data(split)
    november(split)
    split.save(HOME, ROOMS)
    night = Store(tmp_path / "decoupe", PASS)
    december(night)
    night.save(HOME, ROOMS)
    assert "2026-12.hourly" in files(tmp_path / "decoupe")

    a, b = Store(tmp_path / "annuel", PASS), Store(tmp_path / "decoupe", PASS)
    found = audit(a)
    assert found.findings, "the archive must give the audit something to say"
    other = audit(b)
    assert other.errors == found.errors == []
    assert other.findings == found.findings
    assert public_lines(other) == public_lines(found)
    assert a.all_totals() == b.all_totals()
    assert report(a, []) == report(b, [])


def test_the_audit_reads_the_months_and_their_duplicate_keys(tmp_path):
    store = vector_folder(tmp_path)
    store.save(HOME, ROOMS)
    salt, kdf = parse_keyinfo(json.loads((tmp_path / "keyinfo.json").read_text()))
    from collector import audit as module

    twice = '{"hourly":{"r1":{"2026-12-05T00":1,"2026-12-05T00":2}}}'
    env = encrypt_json({}, PASS, salt, kdf)
    (tmp_path / "2026-12.hourly.enc.json").write_text(json.dumps(env) + "\n")
    real = module.decrypt_bytes
    with pytest.MonkeyPatch.context() as m:
        m.setattr(module, "decrypt_bytes", lambda e, p: twice.encode() if e == env else real(e, p))
        found = audit(Store(tmp_path, PASS))
    assert [f.at for f in found.findings if f.code == "doublon-horodatage"] == ["2026-12-05T00"]
    (tmp_path / "2026-11.hourly.enc.json").write_text("{}")
    assert audit(Store(tmp_path, PASS)).errors[0].startswith("AAAA-MM.hourly.enc.json illisible")


def test_rekey_compare_and_restore_take_the_months(tmp_path):
    data = tmp_path / "data"
    store = vector_folder(data)
    store.save(HOME, ROOMS)
    names = {f"{n}.enc.json" for n in files(data)}
    other = "autre-phrase-bien-longue-456"
    assert set(rekey(data, PASS, other, Kdf.pbkdf2())) == names
    assert Store(data, other).doc("2026.hourly") == VECTOR["merged"]["2026.hourly"]
    copy = tmp_path / "copie"
    copy.mkdir()
    for p in data.iterdir():
        (copy / p.name).write_bytes(p.read_bytes())
    assert compare_dirs(data, copy, other)[0] == len(names) + 1
    bundle = {
        "format": FORMAT,
        "keyinfo": json.loads((data / "keyinfo.json").read_text()),
        "files": {n: json.loads((data / n).read_text()) for n in names},
    }
    (tmp_path / "s.json").write_text(json.dumps(bundle))
    restore(tmp_path / "s.json", tmp_path / "neuf", other)
    assert Store(tmp_path / "neuf", other).doc("2026.linky30") == VECTOR["merged"]["2026.linky30"]


@pytest.mark.parametrize("new", [PASS, "autre-phrase-bien-longue-456"], ids=["same passphrase", "another"])
def test_the_way_back_of_the_readme_leaves_no_month_of_the_other_key(tmp_path, new):
    """#1180: the commands of the README, played: a month created after the rekey is not in the copy of
    before, and stayed in data/ with a key the app no longer derives."""
    data = tmp_path / "data"
    vector_folder(data).save(HOME, ROOMS)
    before = files(data)
    rekey(data, PASS, new, Kdf.argon2id())
    later = Store(data, new)
    later.put("2028.hourly", "hourly", "r1", "2028-01-01T00", 1.0)
    later.save(HOME, ROOMS)
    later_files = files(data)
    assert "2028-01.hourly" in later_files

    text = (ROOT / "README.md").read_text(encoding="utf-8")
    block = next(b for b in re.findall(r"```bash\n(.*?)```", text, re.S) if "data-avant-rekey" in b)
    subprocess.run(["bash", "-e", "-c", block], cwd=tmp_path, check=True)

    assert files(data) == before
    keyinfo = json.loads((data / "keyinfo.json").read_text())
    for content in files(data).values():
        env = json.loads(content)
        assert (env["salt"], envelope_kdf(env)) == (keyinfo["salt"], parse_keyinfo(keyinfo)[1])
    assert Store(data, PASS).doc("2026.hourly") == VECTOR["merged"]["2026.hourly"]
    aside = tmp_path / "data-depuis-rekey"
    assert files(aside) == later_files  # everything collected since is kept, not only the new files
    assert f"/{aside.name}/" in (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_a_year_without_a_yearly_file_rewrites_only_the_month_that_changed(tmp_path):
    store = Store(tmp_path, PASS)
    for key in ("2027-01-01T00", "2027-02-01T00", "2027-03-01T00"):
        store.put("2027.hourly", "hourly", "r1", key, 1.0)
    store.save(HOME, ROOMS)
    before = files(tmp_path)
    again = Store(tmp_path, PASS)
    again.put("2027.hourly", "hourly", "r1", "2027-03-02T00", 2.0)
    again.save(HOME, ROOMS)
    assert changed(before, tmp_path) - {"meta"} == {"2027-03.hourly"}


# ------------------------------------------------------------ restoring a backup (#988)
def bundle_of(folder: Path, out: Path, names: list[str]) -> Path:
    """What the app downloads: the envelopes `names` of the folder, as they are."""
    out.write_text(
        json.dumps(
            {
                "format": FORMAT,
                "keyinfo": json.loads((folder / "keyinfo.json").read_text()),
                "files": {f"{n}.enc.json": json.loads((folder / f"{n}.enc.json").read_text()) for n in names},
            }
        )
    )
    return out


def later_months(tmp_path: Path) -> tuple[Path, Store, Store]:
    """data/ with a yearly file and November, then two more months collected after the backup."""
    data = tmp_path / "data"
    frozen(data)
    night = Store(data, PASS)
    night.put("2026.hourly", "hourly", "r1", "2026-11-29T00", 1.0)
    night.put("2027.hourly", "hourly", "r1", "2027-01-01T00", 1.0)
    night.save(HOME, ROOMS)
    old = Store(data, PASS)
    later = Store(data, PASS)
    later.put("2026.hourly", "hourly", "r1", "2026-12-09T00", 9.0)
    later.put("2027.hourly", "hourly", "r1", "2027-02-01T00", 9.0)
    later.put("2027.linky30", "curve", "2027-02-01T00:00", None, 9.0)  # a document the backup has not at all
    return data, old, later


@pytest.mark.parametrize("names", ["all", "yearly only"])
def test_restoring_over_newer_months_sets_them_aside_and_deletes_nothing(tmp_path, names):
    data, old, later = later_months(tmp_path)
    saved = sorted(files(data))
    if names == "yearly only":  # a backup of an app of before the change
        saved = [n for n in saved if "-" not in n]
    path = bundle_of(data, tmp_path / "s.json", saved)
    later.save(HOME, ROOMS)
    before = files(data)
    restore(path, data, PASS, dry_run=True)
    assert files(data) == before
    restore(path, data, PASS)
    aside = tmp_path / "data-avant-restauration"
    moved = files(aside)
    assert {"2026-12.hourly", "2027-02.linky30"} & set(moved) == {"2026-12.hourly"}
    assert "2027-02.linky30" in files(data)  # its document is not in the backup: left where it is
    assert all(moved[n] == before[n] for n in moved)
    back = Store(data, PASS)
    assert "2026-12-09T00" not in back.doc("2026.hourly")["hourly"]["r1"]
    if names == "all":
        assert set(moved) == {"2026-12.hourly", "2027-02.hourly"}
        assert back.doc("2026.hourly") == old.doc("2026.hourly")
        assert back.doc("2027.hourly") == old.doc("2027.hourly")


def test_the_command_says_what_it_sets_aside_and_what_the_backup_lacks(tmp_path, monkeypatch, capsys):
    data, _old, later = later_months(tmp_path)
    saved = [n for n in files(data) if n != "2027-01.hourly"]  # listed by the meta, not in the bundle
    path = bundle_of(data, tmp_path / "s.json", saved)
    later.save(HOME, ROOMS)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DATA_PASSPHRASE", PASS)
    monkeypatch.setenv("DATA_DIR", str(data))
    cli.main(["restore-backup", str(path), "--dry-run"])
    out = capsys.readouterr().out
    lines = {line.split(" : ")[0]: line for line in out.splitlines() if " : " in line}
    moved = next(v for k, v in lines.items() if "plus récents que la sauvegarde" in k)
    assert "2026-12.hourly.enc.json" in moved and "data-avant-restauration" in moved
    missing = next(v for k, v in lines.items() if "incomplète" in k)
    assert "2027-01.hourly.enc.json" in missing and "2026-11.hourly.enc.json" not in missing
