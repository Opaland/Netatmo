// #871 L9: what the « Veille » row of « Autres usages en détail » says of the permanent parts.
import { describe, expect, it, vi } from 'vitest';
import { type Breakdown, type Plug, breakdown } from '../breakdown';
import { talonSub } from './breakdown';

// the app shell needs a document; the wording does not
vi.mock('../app', () => ({ datasetDoc: () => ({}), ds: null, onDatasetLoaded: () => {}, onLock: () => {} }));

const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
const flat = (kwh: number) => new Map(days.map((d) => [d, kwh]));

const run = (plugs: Plug[], talonWatts = 200): Breakdown =>
  breakdown({ days, linky: flat(10), heating: new Map(), water: new Map(), plugs, declared: [], talonWatts });
const sub = (b: Breakdown) => talonSub(b, b.parts.find((p) => p.kind === 'talon')!);
// a Meross plug steady at 0.1 kWh a day (≈ 4 W) over `n` days in a row
const meross = (n: number): Plug => ({ key: 'm0', name: 'Box', brand: 'meross', daily: new Map(days.slice(0, n).map((d) => [d, 0.1])) });

describe('the « Veille » row (#871 L9)', () => {
  it('never says there is no permanent appliance under a permanent one measured a few days', () => {
    const b = run([meross(5)]);
    expect(b.parts[0].permanent).toBe(true);
    expect(b.talonInParts).toBeLessThan(1);
    expect(sub(b)).toBe('veille 200 W la nuit, moins de 1 W à déduire pour les appareils permanents ci-dessus');
  });

  it('says so when there is none', () => {
    expect(sub(run([]))).toBe('veille 200 W la nuit, aucun appareil permanent à déduire');
  });

  it('keeps the two figures when the permanent parts weigh', () => {
    expect(sub(run([meross(365)]))).toContain('dont 4 W déjà dans les appareils permanents ci-dessus : reste ≈ 196 W');
  });
});
