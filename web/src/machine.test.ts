// #1200: « Quand lancer une machine »: the range in force or the next one on the home's clock
// (seasons, over midnight, both daylight saving days), and what moving a day of use is worth.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import type { Plug } from './breakdown';
import { RUN_DAY_MIN_KWH, gainText, hasOffPeak, momentText, offPeakMoment, shiftGains } from './machine';
import { type TypedRange, parseHcRanges, rangesOfDay, resolveOffPeak } from './offpeak';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };
const PARIS = 'Europe/Paris';
const at = (typed: unknown[], iso: string, tz = PARIS) => {
  const hc = resolveOffPeak(null, parseHcRanges(typed) as TypedRange[]);
  return offPeakMoment((d) => rangesOfDay(hc, d), Date.parse(iso), tz);
};
/** Ordinary spaces: the non-breaking ones are the business of glossary.ts. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const say = (typed: unknown[], iso: string) => {
  const t = momentText(at(typed, iso));
  return plain(t.title.startsWith('Heures creuses') ? t.title : `${t.title}. ${t.sub}`);
};
const NIGHT = [{ from: '22:00', to: '06:00' }];
const TWO = [{ from: '02:15', to: '07:45' }, { from: '13:15', to: '15:45' }];

describe('la plage en cours ou la prochaine (#1200)', () => {
  it('se lit à l’heure de Paris, pas à celle de l’appareil ni en UTC', () => {
    expect(say(TWO, '2026-12-29T12:14:59Z')).toBe('Heures pleines maintenant. Prochaines heures creuses à 13 h 15.');
    expect(say(TWO, '2026-12-29T12:15:00Z')).toBe('Heures creuses maintenant, jusqu’à 15 h 45');
    expect(say(TWO, '2026-07-01T11:15:00Z')).toBe('Heures creuses maintenant, jusqu’à 15 h 45');
    expect(at(TWO, '2026-12-29T12:15:00Z', 'Europe/Lisbon').on).toBe(false);
  });
  it('dit « demain » quand la prochaine plage est le lendemain', () => {
    expect(say(TWO, '2026-12-29T17:00:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses demain à 2 h 15.');
  });
  it('suit une plage qui passe minuit, des deux côtés, comme une seule', () => {
    expect(say(NIGHT, '2026-12-29T20:59:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses à 22 h.');
    expect(say(NIGHT, '2026-12-29T22:30:00Z')).toBe('Heures creuses maintenant, jusqu’à 6 h');
    expect(say(NIGHT, '2026-12-29T23:30:00Z')).toBe('Heures creuses maintenant, jusqu’à 6 h');
    expect(say(NIGHT, '2026-12-30T05:00:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses à 22 h.');
  });
  it('donne l’instant exact du changement, à la minute', () => {
    const now = Date.parse('2026-12-29T12:03:20Z');
    expect(at(TWO, '2026-12-29T12:03:20Z').next!.at - now).toBe((11 * 60 + 40) * 1000);
  });
  it('prend les plages de la saison du jour, le changement de saison compris', () => {
    const seasons = [{ from: '02:00', to: '06:00', season: 'winter' }, { from: '11:00', to: '17:00', season: 'summer' }];
    expect(at(seasons, '2026-07-01T10:00:00Z').on).toBe(true); // 12 h
    expect(at(seasons, '2026-12-01T11:00:00Z').on).toBe(false); // 12 h
    // 31 October, 18 h: the next range is the winter one of 1 November
    expect(say(seasons, '2026-10-31T17:00:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses demain à 2 h.');
    expect(say(seasons, '2027-03-31T10:00:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses demain à 11 h.');
  });
  it('compte les vraies heures la nuit du passage à l’heure d’été (29 mars 2026, 2 h → 3 h)', () => {
    const now = '2026-03-28T22:00:00Z'; // 23 h
    const m = at(NIGHT, now);
    expect([m.on, m.next!.minute, m.next!.at - Date.parse(now)]).toEqual([true, 360, 6 * 3600_000]);
    // a range that starts inside the hour skipped starts when the clock lands on 3 h
    expect(say(TWO, '2026-03-29T00:30:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses à 3 h.');
    // a range wholly inside it does not exist that day
    expect(say([{ from: '02:10', to: '02:50' }], '2026-03-28T12:00:00Z')).toBe('Heures pleines maintenant. Prochaines heures creuses le 30 mars à 2 h 10.');
  });
  it('compte les vraies heures la nuit du passage à l’heure d’hiver (25 octobre 2026, 3 h → 2 h)', () => {
    const now = '2026-10-24T21:00:00Z'; // 23 h
    const m = at(NIGHT, now);
    expect([m.on, m.next!.minute, m.next!.at - Date.parse(now)]).toEqual([true, 360, 8 * 3600_000]);
    // the hour played twice: 2 h 30 in summer time, then in winter time, are both off-peak
    expect(at(TWO, '2026-10-25T00:30:00Z').on).toBe(true);
    expect(at(TWO, '2026-10-25T01:30:00Z').on).toBe(true);
  });
  it('sans fin quand les plages couvrent toute la journée', () => {
    expect(say([{ from: '00:00', to: '12:00' }, { from: '12:00', to: '00:00' }], '2026-12-29T12:00:00Z')).toBe('Heures creuses maintenant');
  });
});

describe('un contrat avec heures creuses (#1200)', () => {
  it('a deux prix ; sans prix, seules des plages lues ou saisies le disent', () => {
    expect(hasOffPeak({ hp: 0.21, hc: 0.15 }, false, null)).toBe(true);
    expect(hasOffPeak({ hp: 0.2, hc: 0.2 }, true, null)).toBe(false);
    expect(hasOffPeak(null, true, null)).toBe(true);
    expect(hasOffPeak(null, true, 'edf-trv-hphc')).toBe(true);
    expect(hasOffPeak(null, false, null)).toBe(false);
  });
  it('jamais avec une offre Base, même sans prix connu et avec d’anciennes plages', () => {
    expect(hasOffPeak(null, true, 'edf-trv-base')).toBe(false);
    expect(hasOffPeak({ hp: 0.21, hc: 0.15 }, true, 'edf-trv-base')).toBe(false);
  });
});

describe('le gain d’un jour d’utilisation décalé (#1200)', () => {
  const FROM = '2026-10-01';
  const TO = '2026-11-08';
  const PRICE = { hp: 0.2142, hc: 0.1479 };
  const plug = (name: string, wh: (i: number) => number | null): Plug => ({
    key: name,
    name,
    brand: 'meross',
    daily: new Map(Array.from({ length: 39 }, (_, i) => [addDays(FROM, i), wh(i)] as const).flatMap(([d, v]) => (v === null ? [] : [[d, v / 1000] as [string, number]]))),
  });
  const row = (g: ReturnType<typeof one>) => {
    const t = gainText(g);
    return { sub: plain(t.sub), value: plain(t.value) };
  };
  const one = (p: Plug, price = PRICE) => shiftGains([p], FROM, TO, price)[0];

  it('est la moyenne des jours d’utilisation, sans la veille, à l’écart des deux prix', () => {
    const g = one(plug('Sèche-linge', (i) => (i % 3 === 0 ? 2500 : 8)));
    expect(g).toMatchObject({ kind: 'gain', days: 13, cents: 17 });
    expect(g.kwh).toBeCloseTo(2.5);
    expect(row(g)).toEqual({ value: '≈ 0,17 €', sub: '2,5 kWh par jour d’utilisation (13 jours)' });
  });
  it('sous 5 centimes, dit que cela ne change presque rien', () => {
    const small = row(one(plug('Lave-linge', (i) => (i % 3 === 0 ? 600 : 5))));
    expect(small.value).toBe('≈ 0,04 €');
    expect(small.sub).toMatch(/^cela ne change presque rien · 0,6 kWh/);
    expect(row(one(plug('Chargeur', (i) => (i % 3 === 0 ? 120 : 5)), { hp: 0.2, hc: 0.17 })).value).toBe('moins de 0,01 €');
    // exactly 5 cents is said as a gain
    expect(row(one(plug('Lave-linge', (i) => (i % 3 === 0 ? 1000 : 5)), { hp: 0.2, hc: 0.15 })).sub).not.toMatch(/presque rien/);
  });
  it('ne propose rien à décaler pour un appareil toujours allumé, ni sur trop peu de jours', () => {
    const fridge = one(plug('Réfrigérateur', (i) => 800 + 5 * (i % 3)));
    expect([fridge.kind, row(fridge).value]).toEqual(['always', '—']);
    expect(one(plug('Lave-linge', (i) => (i < 4 ? 1200 : null))).kind).toBe('few');
    expect(one(plug('Lave-linge', () => 5)).kind).toBe('few');
  });
  it('ne lit que la période donnée, et range le plus grand gain d’abord', () => {
    const late = { ...plug('Ancien', () => null), daily: new Map([['2025-01-01', 3]]) };
    const all = shiftGains([late, plug('Petit', (i) => (i % 2 ? 900 : 5)), plug('Grand', (i) => (i % 2 ? 2900 : 5))], FROM, TO, PRICE);
    expect(all.map((g) => [g.name, g.kind])).toEqual([['Grand', 'gain'], ['Petit', 'gain'], ['Ancien', 'few']]);
  });
  it('compte un jour d’utilisation au même seuil que le collecteur', () => {
    const py = readFileSync(new URL('../../collector/appliances.py', import.meta.url), 'utf8');
    expect(Number(/^RUN_DAY_MIN_WH = ([\d.]+)/m.exec(py)?.[1])).toBe(RUN_DAY_MIN_KWH * 1000);
  });
});
