// #840: the encrypted backup (backupNames) and the documents of the archive (the list at the top of
// collector/storage.py) are two lists of the same thing, written in two languages: volets.enc.json
// and solar.enc.json were on one and not the other, and the backup lost the NAS readings without a
// word (AGENTS.md §5). This test reads the Python file and compares the two, both ways, with every
// flag of the meta on and one year of every yearly series: a document added to one list only fails.
import { describe, expect, it } from 'vitest';
import type { Meta } from './aggregate';
import { backupNames } from './backup';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const storage = readFileSync(new URL('../../collector/storage.py', import.meta.url), 'utf8');

/** A yearly document is named after its year: « 2025.hourly » becomes « <année>.hourly ». */
const shape = (name: string) => name.replace(/^\d{4}-\d{2}(?=\.)/, '<mois>').replace(/^\d{4}(?=\.|$)/, '<année>');

/** The documents listed in the docstring of storage.py (two spaces, then « name.enc.json »). */
function described(): string[] {
  const doc = storage.slice(0, storage.indexOf('"""', 3));
  return [...doc.matchAll(/^ {2}([\w.-]+)\.enc\.json\b/gm)].map((m) => shape(m[1]));
}

/**
 * A meta with every flag on (any `has_…` read is true) and one year in every list of years (any
 * `…years` read is [2025]): no third list of the flags to keep in step.
 */
const everything = new Proxy({} as Meta, {
  get: (_, k) =>
    typeof k !== 'string'
      ? undefined
      : k.startsWith('has_')
        ? true
        : k === 'month_files' // #988: one month of every monthly kind asked
          ? new Proxy({}, { get: () => ['2025-01'] })
          : k === 'month_only_years'
            ? undefined
            : k === 'years' || k.endsWith('_years')
              ? [2025]
              : undefined,
});

describe('#840 sauvegarde chiffrée : les documents du collecteur, ni plus ni moins', () => {
  const docs = described();
  const saved = backupNames(everything).map((n) => shape(n.replace(/\.enc\.json$/, '')));

  it('lit la liste de storage.py (sinon le test ne compare rien)', () => {
    expect(docs).toEqual(expect.arrayContaining(['meta', 'weather', '<année>', '<année>.hourly', '<mois>.hourly', '<mois>.room30', '<mois>.linky30', '<mois>.station_h', 'volets', 'netatmo-token']));
    expect(docs.length).toBeGreaterThan(15);
  });

  it('chaque document décrit par storage.py est sauvegardé, sauf le jeton Netatmo', () => {
    expect(docs.filter((d) => d !== 'netatmo-token' && !saved.includes(d))).toEqual([]);
  });

  it('la sauvegarde ne demande que des documents que storage.py décrit', () => {
    expect(saved.filter((n) => !docs.includes(n))).toEqual([]);
    expect(saved).not.toContain('netatmo-token');
  });

  it('volets.enc.json, sans drapeau dans la méta, est toujours demandé (absent : 404, laissé de côté)', () => {
    expect(backupNames({ years: [] } as unknown as Meta)).toContain('volets.enc.json');
  });

  it('solar.enc.json seulement quand la collecte en a écrit un (has_solar)', () => {
    expect(backupNames({ years: [] } as unknown as Meta)).not.toContain('solar.enc.json');
    expect(backupNames({ years: [], has_solar: true } as unknown as Meta)).toContain('solar.enc.json');
  });
});
