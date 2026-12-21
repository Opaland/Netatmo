import { describe, expect, it } from 'vitest';
import {
  NO_PLUG_FIELD,
  NO_PLUG_LABEL,
  PLUG_BRANDS,
  plugConfigured,
  plugLines,
} from './plug-sources';
import { GROUPS } from './settings';
import { SOURCE_NAME } from './source-names';

const keys = (lines: ReturnType<typeof plugLines>) => lines.map((l) => l.key);

describe('the plug lines of the state of the sources (#770, #752)', () => {
  it('a home with Meross plugs only sees « Prises Meross », never « Prises Shelly »', () => {
    expect(keys(plugLines({ has_meross: true }, {}))).toEqual(['meross']);
    expect(
      keys(plugLines({}, { meross: { ok: '2026-12-03T04:12:00+00:00' } })),
    ).toEqual(['meross']);
    // a first collection that failed: the brand is configured, its line says the failure
    expect(
      plugLines(
        {},
        { meross: { error: '2026-12-03T04:12:00+00:00', message: 'x' } },
      ),
    ).toEqual([{ key: 'meross', label: 'Prises Meross', on: true }]);
  });

  it('a home with Shelly plugs only sees « Prises Shelly » (flag, state or document)', () => {
    expect(keys(plugLines({ has_shelly: true }, {}))).toEqual(['shelly']);
    expect(keys(plugLines({}, { shelly: { ok: 'x' } }))).toEqual(['shelly']);
    expect(keys(plugLines({}, undefined, { shelly: { daily: {} } }))).toEqual([
      'shelly',
    ]);
  });

  it('both brands: both lines, Meross first', () => {
    expect(keys(plugLines({ has_meross: true, has_shelly: true }, {}))).toEqual(
      ['meross', 'shelly'],
    );
  });

  it('a home without any plug sees one generic line, not configured', () => {
    expect(plugLines({}, {})).toEqual([
      { key: null, label: NO_PLUG_LABEL, on: false },
    ]);
    expect(
      plugLines({ has_meross: false, has_shelly: false }, undefined, {
        shelly: null,
      }),
    ).toEqual([{ key: null, label: 'Prises connectées', on: false }]);
    // a key of the prototype chain is not a source (AGENTS.md: Object.hasOwn, never `in`)
    expect(
      keys(
        plugLines(
          {},
          Object.create({ meross: { ok: 'x' } }) as Record<string, unknown>,
        ),
      ),
    ).toEqual([null]);
    expect(keys(plugLines({}, { meross: null, shelly: undefined }))).toEqual([
      null,
    ]);
  });

  it('the generic line leads to a field of ⚙ Sources de données; each brand has its group and its source name', () => {
    expect(
      GROUPS.some((g) => g.fields.some((f) => f.name === NO_PLUG_FIELD)),
    ).toBe(true);
    for (const b of PLUG_BRANDS) {
      expect([b.key, GROUPS.some((g) => g.id === b.key)]).toEqual([
        b.key,
        true,
      ]);
      expect(b.label).toBe(
        SOURCE_NAME[b.key].charAt(0).toUpperCase() +
          SOURCE_NAME[b.key].slice(1),
      );
    }
  });
});

describe('#782 : shelly.enc.json demandé seulement quand Shelly est configuré', () => {
  it('le drapeau du collecteur ou un état de la source, rien d’autre', () => {
    expect(plugConfigured({}, 'shelly')).toBe(false); // a home without Shelly: no request, no 404
    expect(plugConfigured({ has_meross: true, sources: { meross: { ok: 'x' } } }, 'shelly')).toBe(false);
    expect(plugConfigured({ has_shelly: false }, 'shelly')).toBe(false);
    expect(plugConfigured({ has_shelly: true }, 'shelly')).toBe(true);
    expect(plugConfigured({ sources: { shelly: { error: 'x', message: 'y' } } }, 'shelly')).toBe(true); // configured, failing
    expect(plugConfigured({ sources: Object.create({ shelly: { ok: 'x' } }) as Record<string, unknown> }, 'shelly')).toBe(false); // own key only (A9)
  });
});
