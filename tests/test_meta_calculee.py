"""#1150: `COMPUTED_META` and what `Store.save` computes say the same thing (AGENTS.md §5)."""

from collector.storage import COMPUTED_META, Store


def test_computed_meta_names_exactly_what_save_computes(tmp_path):
    store = Store(tmp_path, "pw")
    store.merge("100", "2025-01-02", 1000.0)
    store.put("2025.hourly", "hourly", "100", "2025-01-02T10", 50.0)  # a month file: the #988 keys
    store.note_mean("100", "2025-01-02", "2025-01-03")
    store.save({"name": "Maison"}, [])  # no extra: every key of the meta is computed
    assert set(store.meta) == COMPUTED_META
