// #152: a goal for a room at equal climate. Fictitious days only.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, minusYears } from './aggregate';
import type { Weather } from './analysis';
import { GOAL_CHOICES, MAX_GOAL, goalOf, goalProgress as progress, goalSentence, stopsOf, validGoals, withGoal } from './goal';
import { lostRoomDays } from './room-offline';

const LAST = '2026-01-31';
/** As the card does (views/piece.ts): with the days each room lost. */
const goalProgress = (records: DayRecord[], room: string, weather: Weather, last: string, goal: number, stopped: { room: string; from: string }[] = []) => progress(records, room, weather, last, goal, lostRoomDays(records, last, stopped));
/** Two seasons, Sept to `LAST`: each day `t` °C (so 18 − t degree days), `perDju` kWh per degree day. */
function seasons(tNow: number, tRef: number, perNow: number, perRef: number): { records: DayRecord[]; weather: Weather } {
  const records: DayRecord[] = [];
  const weather: Weather = new Map();
  for (let d = '2025-09-01'; d <= LAST; d = addDays(d, 1)) {
    const r = minusYears(d);
    weather.set(d, [tNow, tNow, tNow]);
    weather.set(r, [tRef, tRef, tRef]);
    records.push({ day: d, room: 'r-ch', cat: 'heating', kwh: perNow * (18 - tNow) });
    records.push({ day: r, room: 'r-ch', cat: 'heating', kwh: perRef * (18 - tRef) });
    records.push({ day: d, room: 'r-autre', cat: 'heating', kwh: 99 });
  }
  return { records, weather };
}

describe('objectif de pièce à climat égal (#152)', () => {
  it('un mois perdu n’est pas un objectif atteint', () => {
    const { records, weather } = seasons(6, 6, 1, 1);
    const p = goalProgress(records.filter((r) => !r.day.startsWith('2025-11')), 'r-ch', weather, LAST, 10)!;
    expect(p.change).toBeCloseTo(0, 9);
    expect(p.days).toBe(153 - 30);
  });
  it('un radiateur arrêté volontairement garde ses jours, un vrai 0', () => {
    const { records, weather } = seasons(6, 6, 1, 1);
    const cut = records.filter((r) => r.room !== 'r-ch' || r.day < '2025-11-11');
    const p = goalProgress(cut, 'r-ch', weather, LAST, 10, [{ room: 'r-ch', from: '2025-11-11' }])!;
    expect(p.change).toBeCloseTo((71 / 153 - 1) * 100, 6);
    expect(goalSentence(p, '11 nov. 2025')).toMatch(/arrêté depuis le 11 nov\. 2025/);
    expect(goalSentence(p, '11 nov. 2025')).not.toMatch(/Bravo/);
  });
  it('trop peu de jours relevés des deux côtés : aucune progression annoncée', () => {
    const { records, weather } = seasons(-10, -10, 0.8, 1);
    expect(goalProgress(records.filter((r) => r.day < '2025-09-01' || r.day > '2026-01-26'), 'r-ch', weather, LAST, 10)).toBeNull();
  });
  it('un groupe de chambres : celle qui n’est plus relevée sort des deux côtés', () => {
    const { records, weather } = seasons(6, 6, 1, 1);
    const group = records.filter((r) => r.room === 'r-ch').map((r): DayRecord => {
      const parts = ['c1', 'c2'].filter((c) => c === 'c1' || r.day < '2025-10-15').map((room) => ({ ...r, room, kwh: r.kwh / 2 }));
      return { ...r, kwh: parts.reduce((s, p) => s + p.kwh, 0), parts };
    });
    const p = goalProgress(group, 'r-ch', weather, LAST, 10)!;
    expect(p.change).toBeCloseTo(0, 9);
    expect(p.out).toBe(1);
  });
  it('un hiver plus froid à kWh par degré-jour égal : aucune progression ni recul', () => {
    const { records, weather } = seasons(2, 8, 0.5, 0.5); // much colder this winter, more kWh
    const p = goalProgress(records, 'r-ch', weather, LAST, 10)!;
    expect(p.now.kwh).toBeGreaterThan(p.ref.kwh);
    expect(p.change).toBeCloseTo(0, 9);
    expect(p.share).toBe(0);
  });

  it('−6 % par degré-jour pour −10 % visés : 60 % du chemin, une phrase d’encouragement', () => {
    const { records, weather } = seasons(5, 8, 0.47, 0.5);
    const p = goalProgress(records, 'r-ch', weather, LAST, 10)!;
    expect(p.change).toBeCloseTo(-6, 9);
    expect(p.share).toBeCloseTo(0.6, 9);
    expect(p.from).toBe('2025-09-01');
    expect(p.refFrom).toBe('2024-09-01');
    expect(goalSentence(p)).toBe('−6 % à climat égal : déjà 60 % du chemin vers −10 %. Continuez, chaque degré compte.');
  });

  it('objectif atteint ; hausse dite sans reproche, avec une piste', () => {
    const ok = seasons(5, 8, 0.44, 0.5);
    const done = goalProgress(ok.records, 'r-ch', ok.weather, LAST, 10)!;
    expect(goalSentence(done)).toMatch(/^Objectif atteint : −12 % à climat égal, pour −10 % visés\./);
    const up = seasons(5, 8, 0.52, 0.5);
    const p = goalProgress(up.records, 'r-ch', up.weather, LAST, 10)!;
    expect(p.share).toBe(0);
    expect(goalSentence(p)).toMatch(/^\+4 % à climat égal : la baisse reste à venir\. Une piste : 1 °C de moins demandé, c’est environ 7 % de chauffage en moins\.$/);
    expect(goalSentence(p)).not.toMatch(/trop|mauvais|échec/);
  });

  it('radiateur arrêté, ou une chambre du groupe : pas de félicitations', () => {
    const { records, weather } = seasons(5, 8, 0.3, 0.5);
    const p = goalProgress(records, 'r-ch', weather, LAST, 10)!;
    expect(goalSentence(p, '1 oct.')).toMatch(/le radiateur est arrêté depuis le 1 oct\. : l’objectif ne dit plus rien/);
    expect(goalSentence(p, '1 oct.', true)).toMatch(/le radiateur d’une des chambres est arrêté depuis le 1 oct\./);
    for (const part of [false, true]) expect(goalSentence(p, '1 oct.', part)).not.toMatch(/atteint/);
  });

  it('seul un arrêt encore en cours, plus récent que l’hiver comparé, explique une baisse', () => {
    const p = { refFrom: '2024-10-15', change: -20 };
    const run = (from: string, ongoing = true) => [{ room: 'a', from, ongoing, stopped: { from } }];
    const rooms = new Set(['a']);
    expect(stopsOf(run('2025-10-01'), rooms, p)).toHaveLength(1);
    expect(stopsOf(run('2024-06-01'), rooms, p)).toHaveLength(0); // off both winters
    expect(stopsOf(run('2025-10-01', false), rooms, p)).toHaveLength(0); // heated again
    expect(stopsOf(run('2025-10-01'), rooms, { ...p, change: 5 })).toHaveLength(0);
    expect(stopsOf(run('2025-10-01'), new Set(['b']), p)).toHaveLength(0);
  });

  it('arrondi : −9,6 % s’affiche −10 %, et se lit comme l’objectif de −10 % atteint', () => {
    const { records, weather } = seasons(5, 8, 0.452, 0.5);
    const p = goalProgress(records, 'r-ch', weather, LAST, 10)!;
    expect(p.change).toBeCloseTo(-9.6, 9);
    expect(goalSentence(p)).toMatch(/^Objectif atteint : −10/);
  });

  it('jours sans température d’un côté : écartés des deux saisons', () => {
    const { records, weather } = seasons(5, 8, 0.5, 0.5);
    weather.delete('2024-12-25');
    records.push({ day: '2025-12-25', room: 'r-ch', cat: 'heating', kwh: 500 }); // a day not comparable
    const p = goalProgress(records, 'r-ch', weather, LAST, 10)!;
    expect(p.change).toBeCloseTo(0, 9);
  });

  it('pas assez de froid, ou pas de chauffage l’an dernier : rien', () => {
    const mild = seasons(17.9, 17.9, 0.5, 0.5);
    expect(goalProgress(mild.records, 'r-ch', mild.weather, LAST, 10)).toBeNull();
    const mildBefore = seasons(5, 17.9, 0.5, 0.5); // a cold winter after an (almost) heatless one
    expect(goalProgress(mildBefore.records, 'r-ch', mildBefore.weather, LAST, 10)).toBeNull();
    const none = seasons(5, 8, 0.5, 0);
    expect(goalProgress(none.records, 'r-ch', none.weather, LAST, 10)).toBeNull();
  });

  it('objectifs relus : pièces sûres, pourcentages entiers bornés, clés propres seulement', () => {
    expect(GOAL_CHOICES.every((g) => g >= 1 && g <= MAX_GOAL)).toBe(true);
    for (const v of [null, undefined, 3, 'x', [], [10]]) expect(validGoals(v)).toEqual({});
    const g = validGoals(JSON.parse('{"r-ch": 10, "r-x": 0, "r-y": 51, "r-z": 7.5, "r-w": "10", "": 10, "a b": 10, "__proto__": 10}'));
    expect(g).toEqual({ 'r-ch': 10 });
    expect(goalOf(g, 'constructor')).toBeNull();
    expect(goalOf(g, 'r-ch')).toBe(10);
    expect(withGoal(g, 'r-sejour', 15)).toEqual({ 'r-ch': 10, 'r-sejour': 15 });
    expect(withGoal(g, 'r-ch', null)).toEqual({});
  });
});

describe('année bissextile (#517)', () => {
  it('saison 2027-2028 : le 28/02/2027 n’est compté qu’une fois, des jours entiers', () => {
    const last = '2028-03-10';
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    const fill = (from: string, to: string) => {
      for (let d = from; d <= to; d = addDays(d, 1)) {
        weather.set(d, [8, 8, 8]); // 10 degree days
        records.push({ day: d, room: 'r-ch', cat: 'heating', kwh: 5 });
      }
    };
    fill('2027-09-01', last);
    fill('2026-09-01', minusYears(last));
    const p = goalProgress(records, 'r-ch', weather, last, 10)!;
    expect(p.days).toBe(191); // 1 Sept 2027 → 10 March 2028: 192 days, 29 Feb left out
    expect(p.ref.dju).toBeCloseTo(p.days * 10, 9); // one count per reference day
    expect(p.now.dju).toBeCloseTo(p.days * 10, 9);
    expect(p.change).toBeCloseTo(0, 9); // same kWh, same cold every day
  });
});
