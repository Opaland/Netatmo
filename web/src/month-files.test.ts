// #988: a fine document is one yearly file plus monthly files over it. The same vector holds
// collector/storage.py (tests/test_fichiers_mensuels.py) and the app: which files are read for a kind
// and a year, and the document they make. Then the loaders on a mixed archive (envelopes not
// encrypted here: decryptEnvelope returns the document it is given).
import { afterEach, describe, expect, it, vi } from 'vitest';
import vector from './__fixtures__/month-files.json';
import type { Meta } from './aggregate';

vi.mock('./crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./crypto')>()),
  decryptEnvelope: async (env: unknown) => env,
}));

const { mergeParts, partNames } = await import('./month-files');
const { clearDataCaches, loadCurve, loadHourly, loadRoom30, loadStationHourly } = await import('./data');
const { hourlyFiles } = await import('./offline');
const { backupNames } = await import('./backup');
type Dataset = import('./data').Dataset;
type Kind = import('./month-files').FineKind;

const parts = vector.parts as unknown as Record<string, object>;
const meta = { rooms: [], years: [], ...vector.meta } as unknown as Meta;
const names = vector.names as [Kind, number, string[]][];

let asked: string[] = [];
function serve(files: Record<string, object> = parts): void {
  asked = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.replace(/^.*\//, '').replace(/\.enc\.json$/, '');
    asked.push(name);
    const doc = files[name];
    return doc ? new Response(JSON.stringify(doc), { headers: { 'content-type': 'application/json' } }) : new Response('', { status: 404 });
  });
}
const ds = { source: 'demo', key: {} as CryptoKey, meta } as unknown as Dataset;

afterEach(() => {
  clearDataCaches();
  vi.unstubAllGlobals();
});

describe('#988 fichiers mensuels : la règle partagée avec le collecteur', () => {
  it.each(names)('%s %i : les fichiers lus, dans l’ordre', (kind, year, expected) => {
    expect(partNames(meta, kind, year)).toEqual(expected);
  });

  it('réunion : le mois l’emporte, rien de perdu, rien en double', () => {
    for (const [kind, year, files] of names)
      expect(mergeParts(files.map((f) => parts[f]))).toEqual((vector.merged as unknown as Record<string, object>)[`${year}.${kind}`]);
  });

  it('un fichier absent est laissé de côté, et les documents lus ne sont pas modifiés', () => {
    const a = { curve: { '2026-12-01T00:00': 1 } };
    const b = { curve: { '2026-12-01T00:00': 2 } };
    expect(mergeParts([null, a, b])).toEqual(b);
    expect(a.curve['2026-12-01T00:00']).toBe(1);
    expect(mergeParts([null, null])).toBeNull();
  });

  it('sans fichier mensuel, seul le fichier annuel', () => {
    expect(partNames({ rooms: [], years: [] } as unknown as Meta, 'hourly', 2026)).toEqual(['2026.hourly']);
  });
});

describe('#988 archive mixte : ce que l’appli charge', () => {
  it('heures : annuel et mois réunis, l’année sans fichier annuel n’est pas demandée', async () => {
    serve();
    const h = await loadHourly(ds);
    expect(h.get('r1')!.get('2026-11-30T23')).toBe(0.11);
    expect(h.get('r1')!.get('2026-12-02T00')).toBe(0.3);
    expect(h.get('r1')!.get('2027-01-01T00')).toBe(0.4);
    expect(h.get('r2')!.get('2026-01-01T00')).toBe(0.005);
    expect(asked.sort()).toEqual(['2026-11.hourly', '2026-12.hourly', '2026.hourly', '2027-01.hourly']);
  });

  it('demi-heures des pièces, courbe Linky, station', async () => {
    serve();
    expect((await loadRoom30(ds)).get('r2')!.get('2026-12-03')).toEqual([3, null, null, null]);
    const curve = await loadCurve(ds);
    expect(curve.get('2026-12-01T00:30')).toBe(42);
    expect(curve.size).toBe(3);
    expect((await loadStationHourly(ds)).get('m0')!.get('2025-12-31T23')).toEqual([20.5, 50, null]);
  });

  it('hors ligne : les mois des heures, et ceux de la dernière année des demi-heures', () => {
    expect(hourlyFiles(ds).map((u) => u.replace(/^.*\//, ''))).toEqual(
      ['2026.hourly', '2026-11.hourly', '2026-12.hourly', '2027-01.hourly', '2026.room30', '2026-12.room30'].map((n) => `${n}.enc.json`),
    );
  });

  it('sauvegarde : chaque fichier de l’archive, et aucun fichier absent', () => {
    const fine = backupNames(meta as never).map((n) => n.replace(/\.enc\.json$/, '')).filter((n) => /^\d{4}(-\d{2})?\./.test(n));
    expect(fine.sort()).toEqual(Object.keys(parts).sort());
  });
});
