// M2 (code review of 03/12): the Accueil shows the AI's text of the last day only while the rule of
// « Jours inhabituels » still finds that day unusual. Cases of src/__fixtures__/unusual-days.json, the
// app stubbed.
import { describe, expect, it, vi } from 'vitest';
import raw from './__fixtures__/unusual-days.json';
import { type Meta, toRecords } from './aggregate';

const h = vi.hoisted(() => ({ ds: null as unknown }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  rawDataset: () => h.ds,
  datasetDoc: () => ({ get: () => null }),
  onDatasetLoaded: () => {},
  rerender: () => {},
  state: {},
  onLock: () => {},
}));

const { stillUnusual } = await import('./views/daynote');

interface Case {
  name: string;
  rooms: { id: string; category: string }[];
  daily: Record<string, Record<string, number>>;
  weather: Record<string, [number, number, number]>;
  gateway: unknown;
}
const cases = (raw as unknown as { cases: Case[] }).cases;

function load(c: Case) {
  const records = toRecords({ rooms: c.rooms } as unknown as Meta, { '2025': c.daily });
  h.ds = { records, weather: new Map(Object.entries(c.weather)), estimated: new Set(), devices: { gateway: c.gateway ?? undefined }, meta: { rooms: c.rooms } };
  return records.reduce((a, r) => (r.day > a ? r.day : a), '');
}

describe('Accueil : le texte de l’IA seulement pour un jour encore inhabituel (M2)', () => {
  it('un jour inhabituel le reste : le texte se montre', () => {
    load(cases[0]);
    expect(stillUnusual('2025-12-22')).toBe(true);
    expect(stillUnusual('2025-12-21')).toBe(false); // an ordinary day
  });
  it('le dernier jour, une pièce de chauffage pas encore remplie : pas de texte', () => {
    const last = load(cases.find((c) => c.name.includes('(M2)'))!);
    expect(stillUnusual(last)).toBe(false);
  });
  it('sans météo, rien n’est jugé : pas de texte', () => {
    load(cases[0]);
    (h.ds as { weather: unknown }).weather = null;
    expect(stillUnusual('2025-12-22')).toBe(false);
  });
});
