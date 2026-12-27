// #999: the part of a change the price of the kWh explains, alone.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays } from './aggregate';
import type { TariffMap, TrveRow } from './analysis';
import { priceChange, priceSentence } from './price-change';
import { answer } from './questions';

const day = (d: string, kwh: number): DayRecord => ({ day: d, room: 'salon', cat: 'heating', kwh });
const span = (from: string, n: number, kwh: number) => Array.from({ length: n }, (_, i) => day(addDays(from, i), kwh));
const row = (hc: number, hp: number): TrveRow => ({ from: '', to: null, kva: 9, fixedYear: 200, hc, hp });
const PRICE = (d: string) => (d < '2025-02-01' ? null : d < '2025-08-01' ? row(0.2, 0.25) : row(0.22, 0.3));
const NONE: TariffMap = new Map();

describe('part du prix du kWh', () => {
  it('les mêmes kWh aux deux prix, selon leurs heures', () => {
    const recs = span('2026-03-01', 10, 10);
    // every kWh off-peak: 0,20 → 0,22
    const off: TariffMap = new Map([['salon', new Map(recs.map((r) => [r.day, [0, 10, 0] as [number, number, number]]))]]);
    const c = priceChange(recs, '2026-03-01', '2026-03-31', off, PRICE, 1)!;
    expect(c.eur).toBeCloseTo(100 * 0.02, 6);
    expect(c.pct).toBeCloseTo(10, 6);
  });
  it('ne dépend pas de ce qui a été consommé un an plus tôt', () => {
    const now = span('2026-03-01', 10, 10);
    const a = priceChange(now, '2026-03-01', '2026-03-31', NONE, PRICE, 1);
    expect(priceChange([...span('2025-03-01', 10, 40), ...now], '2026-03-01', '2026-03-31', NONE, PRICE, 1)).toEqual(a);
    expect(a!.pct).toBeGreaterThan(10); // peak and off-peak mixed
  });
  it('rien quand un jour n’a pas de prix d’un côté, ni sans consommation', () => {
    expect(priceChange(span('2026-01-28', 10, 10), '2026-01-01', '2026-02-28', NONE, PRICE, 1)).toBeNull();
    expect(priceChange(span('2026-03-01', 3, 0), '2026-03-01', '2026-03-31', NONE, PRICE, 1)).toBeNull();
  });
  it('la phrase : hausse, baisse, et rien quand c’est négligeable', () => {
    expect(priceSentence({ eur: 6.2, pct: 4.1 })).toBe('Le prix du kWh a monté en un an (+4\u00a0%)\u00a0: ≈\u00a06\u00a0€ de plus pour les mêmes kWh.');
    expect(priceSentence({ eur: -6.2, pct: -4.1 })).toMatch(/a baissé en un an \(−4.%\).*6.€ de moins/);
    expect(priceSentence({ eur: 6, pct: 4 }, 2)).toMatch(/12.€/); // the meter counts twice the kWh of the rooms
    for (const c of [null, { eur: 0.4, pct: 4 }, { eur: 9, pct: 0.5 }]) expect(priceSentence(c)).toBe('');
  });
  it('« Pourquoi ce mois a-t-il coûté plus ? » la nomme, à consommation égale', () => {
    const records = [...span('2025-03-01', 31, 10), ...span('2026-03-01', 31, 10)];
    const cost = (f: string, t: string) => records.filter((r) => r.day >= f && r.day <= t).reduce((s, r) => s + r.kwh * PRICE(r.day)!.hp, 0);
    const input = { records, weather: null, lastDay: '2026-03-31', cost, roomName: (id: string) => id };
    const said = answer('why', '2026-03', { ...input, price: (f, t) => priceChange(records, f, t, NONE, PRICE, 1) }).lines;
    expect(said[1]).toMatch(/^Le prix du kWh a monté en un an/);
    expect(answer('why', '2026-03', input).lines.join(' ')).not.toMatch(/prix du kWh/);
  });
});
