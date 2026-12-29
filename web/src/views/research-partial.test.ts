// #1165: the research export says when a series was read offline without some of its months.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dataset } from '../data';

vi.mock('../crypto', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../crypto')>()),
  decryptEnvelope: async (env: unknown) => env,
}));
const shown = vi.hoisted(() => ({ ds: null as unknown }));
vi.mock('../app', () => ({
  onLock: () => {}, // ui.ts registers one
  onDatasetLoaded: () => {},
  get ds() {
    return shown.ds;
  },
}));
vi.mock('./works', () => ({ loadWorks: async () => ({ surfaces: {}, markers: [] }) }));

const { clearDataCaches } = await import('../data');
const { build } = await import('./research');

const dataset = () =>
  ({
    source: 'demo',
    key: {} as CryptoKey,
    meta: { home: { id: 'maison-fictive', name: 'Maison fictive' }, rooms: [], years: [], updated: '2026-12-02', linky_curve_years: [2026], month_files: { linky30: ['2026-12'] } },
    records: [],
    temps: new Map(),
    weather: null,
    linky: new Map([['2026-11-01', 5]]),
    station: null,
  }) as unknown as Dataset;

function offline(files: Record<string, unknown>) {
  vi.stubGlobal('navigator', { onLine: false });
  vi.stubGlobal('fetch', async (url: string) => {
    const doc = files[url.replace(/^.*\//, '').replace(/\.enc\.json$/, '')];
    if (!doc) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(doc), { headers: { 'content-type': 'application/json' } });
  });
}
const note = async () => (await build('CC-BY-4.0', false, null, 'csv', () => {}))!.note;

afterEach(() => {
  clearDataCaches();
  vi.unstubAllGlobals();
});

describe('#1165 export recherche hors ligne', () => {
  const year = { '2026.linky30': { curve: { '2026-11-01T00:00': 5 } } };
  it('un mois jamais téléchargé manque : le dit', async () => {
    shown.ds = dataset();
    offline(year);
    expect(await note()).toBe(' Incomplet hors ligne (mois jamais téléchargés, ou copie ancienne) : courbe de charge Linky.');
  });
  it('tout est sur l’appareil : rien à dire', async () => {
    shown.ds = dataset();
    offline({ ...year, '2026-12.linky30': { curve: { '2026-12-01T00:00': 6 } } });
    expect(await note()).toBe('');
  });
});
