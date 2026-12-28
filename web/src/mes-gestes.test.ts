// « Mes gestes » (#808, D145): the notes read back from storage, the window of the before / after,
// the change « à climat égal » (against the signature, D146), the days and rooms left out, and the noise under which no effect
// is called real. Each rule was seen red by removing its guard (AGENTS.md §4).
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays } from './aggregate';
import type { TariffMap, TrveRow, Weather } from './analysis';
import {
  ACT_KINDS,
  ACT_MAX_DAYS,
  ACT_MEASURE,
  ACT_MIN_DAYS,
  type Act,
  MAX_ACTS,
  MAX_ACT_NOTE,
  type Measured,
  NOISE_MIN_SAMPLES,
  type Outcome,
  actName,
  dailySeries,
  actFit,
  minSideDays,
  signatureChange,
  signatureWeight,
  heatingSeries,
  homeAct,
  measureAct,
  newActId,
  noiseOf,
  parseActs,
  perDayChange,
  upsertAct,
  waterPerDay,
} from './mes-gestes';

const FIRST = '2025-01-01';
const DAY = '2026-01-12'; // a Monday

const index = (d: string) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${DAY}T00:00:00Z`)) / 86_400_000);
/** 5 to 11 °C outdoors, the same seven temperatures every week. */
const cool = (d: string) => 5 + (((index(d) % 7) + 7) % 7);
/** The home stops heating at 16 °C outdoors. */
const BALANCE = 16;
/**
 * A home of two rooms from FIRST to `last`: outdoor `temp(day)` °C, and `rate(day)` kWh of heating
 * per degree under BALANCE, split evenly between the rooms.
 */
function home(last: string, rate: (day: string) => number, temp: (day: string) => number = cool, rooms = ['salon', 'chambre']) {
  const records: DayRecord[] = [];
  const weather: Weather = new Map();
  for (let d = FIRST; d <= last; d = addDays(d, 1)) {
    const t = temp(d);
    weather.set(d, [t, t, t]);
    for (const room of rooms) records.push({ day: d, room, cat: 'heating', kwh: (rate(d) * Math.max(0, BALANCE - t)) / rooms.length });
  }
  return { records, weather };
}
/** The signature of that home at a rate of 2: what a day is expected to count; none from 15 °C. */
const SIG = (w: [number, number, number]) => (w[2] < 15 ? 2 * (BALANCE - w[2]) : null);
const series = (h: { records: DayRecord[]; weather: Weather }, exclude = new Set<string>(), stopped = new Set<string>()) => heatingSeries(h.records, h.weather, exclude, stopped, SIG);
const measure = (h: { records: DayRecord[]; weather: Weather }, last: string, day = DAY, exclude = new Set<string>(), stopped = new Set<string>()) =>
  measureAct(day, FIRST, last, series(h, exclude, stopped), signatureChange);
const measured = (o: Outcome): Measured => {
  expect(o.state).toBe('mesure');
  return o as Measured;
};
/** A rate that wanders week after week by up to ±`amp` (a fixed pattern, no randomness). */
const wander = (amp: number) => (d: string) => {
  const week = Math.floor(Date.parse(`${d}T00:00:00Z`) / (7 * 86_400_000));
  return 2 * (1 + (amp * [0, 1, -1, 0.5, -0.5, 1, 0, -1][week % 8]) / 100);
};

describe('parseActs : ce qui revient de l’appareil', () => {
  it('n’importe quoi donne une liste vide', () => {
    for (const v of [null, undefined, 3, 'x', {}, { 0: { id: 'g1', day: DAY } }]) expect(parseActs(v)).toEqual([]);
  });
  it('garde un geste valide, le plus récent d’abord', () => {
    const got = parseActs([
      { id: 'g1', day: '2026-01-05', kind: 'consigne', note: ' 19 °C ', seen: true },
      { id: 'g2', day: '2026-02-01', kind: 'offre', note: '' },
    ]);
    expect(got).toEqual([
      { id: 'g2', day: '2026-02-01', kind: 'offre', note: '', seen: false },
      { id: 'g1', day: '2026-01-05', kind: 'consigne', note: '19 °C', seen: true },
    ]);
  });
  it('refuse un jour qui n’existe pas, un identifiant douteux ou en double', () => {
    const got = parseActs([
      { id: 'g1', day: '2026-02-30', kind: 'consigne' },
      { id: 'g2', day: '2026-1-5', kind: 'consigne' },
      { id: '__proto__', day: DAY, kind: 'consigne' },
      { id: 'G 3', day: DAY, kind: 'consigne' },
      { id: 'g4', day: DAY, kind: 'consigne' },
      { id: 'g4', day: '2026-01-13', kind: 'offre' },
    ]);
    expect(got.map((a) => a.id)).toEqual(['g4']);
    expect(got[0].day).toBe(DAY);
  });
  it('une nature inconnue (« constructor ») devient « autre », la précision est bornée, « vu » est un booléen', () => {
    const [a] = parseActs([{ id: 'g1', day: DAY, kind: 'constructor', note: 'x'.repeat(500), seen: 'oui' }]);
    expect(a.kind).toBe('autre');
    expect(a.note).toHaveLength(MAX_ACT_NOTE);
    expect(a.seen).toBe(false);
  });
  it(`au plus ${MAX_ACTS} gestes`, () => {
    const many = Array.from({ length: MAX_ACTS + 20 }, (_, i) => ({ id: `g${i}`, day: DAY, kind: 'autre' }));
    expect(parseActs(many)).toHaveLength(MAX_ACTS);
  });
  it('newActId, upsertAct : un identifiant libre ; ajout, remplacement, liste pleine', () => {
    const one: Act = { id: 'g1', day: DAY, kind: 'consigne', note: '', seen: false };
    expect(newActId([one, { ...one, id: 'g2' }])).toBe('g3');
    expect(newActId([{ ...one, id: 'g2' }])).toBe('g1');
    expect(upsertAct([one], { ...one, note: 'salon' })).toEqual([{ ...one, note: 'salon' }]);
    expect(upsertAct([one], { ...one, id: 'g2', day: '2026-02-01' })!.map((a) => a.id)).toEqual(['g2', 'g1']);
    const full = Array.from({ length: MAX_ACTS }, (_, i) => ({ ...one, id: `g${i}` }));
    expect(upsertAct(full, { ...one, id: 'zz' })).toBeNull();
    expect(upsertAct(full, { ...one, id: 'g5', note: 'x' })).toHaveLength(MAX_ACTS);
  });
  it('chaque nature a son libellé et dit ce qui se mesure', () => {
    expect(Object.keys(ACT_MEASURE).sort()).toEqual(Object.keys(ACT_KINDS).sort());
    expect(ACT_MEASURE.consigne).toBe('chauffage');
    expect(ACT_MEASURE['chauffe-eau']).toBe('eau');
    expect([ACT_MEASURE.offre, ACT_MEASURE.puissance, ACT_MEASURE.radiateur]).toEqual([null, null, null]);
    expect(actName({ kind: 'consigne', note: 'salon' })).toBe('Consigne baissée — salon');
    expect(actName({ kind: 'offre', note: '' })).toBe('Offre changée');
  });
});

describe('measureAct : quand vient le résultat', () => {
  const flat = (last: string) => home(last, () => 2);
  it('moins de 7 jours après : attente, résultat le lendemain du 7ᵉ jour', () => {
    expect(measure(flat(addDays(DAY, 5)), addDays(DAY, 5))).toEqual({ state: 'attente', on: addDays(DAY, 7) });
    // noted today, the data stop yesterday
    expect(measure(flat(addDays(DAY, -1)), addDays(DAY, -1))).toEqual({ state: 'attente', on: addDays(DAY, 7) });
    // noted weeks after the last collection (the data stopped): still seven days after the action
    expect(measure(flat(addDays(DAY, -40)), addDays(DAY, -40))).toEqual({ state: 'attente', on: addDays(DAY, 7) });
  });
  it(`${ACT_MIN_DAYS} jours relevés : un résultat sur 7 jours ; la fenêtre grandit par semaines entières jusqu’à ${ACT_MAX_DAYS}`, () => {
    expect(measured(measure(flat(addDays(DAY, 6)), addDays(DAY, 6))).n).toBe(7);
    expect(measured(measure(flat(addDays(DAY, 12)), addDays(DAY, 12))).n).toBe(7);
    expect(measured(measure(flat(addDays(DAY, 13)), addDays(DAY, 13))).n).toBe(14);
    const far = measured(measure(flat(addDays(DAY, 90)), addDays(DAY, 90)));
    expect(far.n).toBe(28);
    expect([far.before.from, far.before.to, far.after.from, far.after.to]).toEqual([addDays(DAY, -28), addDays(DAY, -1), DAY, addDays(DAY, 27)]);
  });
  it('un geste dans la première semaine des données : pas d’avant', () => {
    const day = addDays(FIRST, 3);
    expect(measure(flat(addDays(day, 40)), addDays(day, 40), day)).toEqual({ state: 'impossible', why: 'avant-trop-court' });
  });
  it('un avant plus court que l’après : la fenêtre se règle sur l’avant', () => {
    const day = addDays(FIRST, 16);
    const m = measured(measure(flat(addDays(day, 40)), addDays(day, 40), day));
    expect(m.n).toBe(14);
    expect(m.before.from).toBe(addDays(day, -14));
  });
});

describe('measureAct : l’effet, à climat égal', () => {
  it('20 % de chauffage en moins à température égale : −20 %, et les kWh que ces jours auraient coûtés', () => {
    const last = addDays(DAY, 27);
    const m = measured(measure(home(last, (d) => (d >= DAY ? 1.6 : 2)), last));
    expect(m.pct).toBeCloseTo(-20, 9);
    // 28 days, 8 °C under the balance on average: 358.4 kWh counted for 448 at the rate of before
    expect(m.after.value).toBeCloseTo(358.4, 9);
    expect(m.delta).toBeCloseTo(-89.6, 9);
  });
  it('plus rien après le geste : −100 %, et tout ce que ces jours auraient coûté, jamais « NaN » (#1119)', () => {
    const last = addDays(DAY, 27);
    const m = measured(measure(home(last, (d) => (d >= DAY ? 0 : 2)), last));
    expect(m.pct).toBe(-100);
    expect(m.delta).toBeCloseTo(-448, 9);
    // the water heater: the same, per day counted
    const water = new Map<string, number>();
    for (let d = FIRST; d <= last; d = addDays(d, 1)) water.set(d, d >= DAY ? 0 : 5);
    const w = measured(measureAct(DAY, FIRST, last, dailySeries(water), perDayChange));
    expect(w.pct).toBe(-100);
    expect(w.delta).toBeCloseTo(-140, 9);
  });
  it('un froid plus vif après, le même logement : 0 %, pas une hausse', () => {
    const last = addDays(DAY, 27);
    const m = measured(measure(home(last, () => 2, (d) => cool(d) - (d >= DAY ? 5 : 0)), last));
    expect(m.after.value).toBeGreaterThan(m.before.value * 1.5);
    expect(m.pct).toBeCloseTo(0, 9);
    expect(m.delta).toBeCloseTo(0, 9);
  });
  it('des jours trop doux pour le chauffage (15 °C et plus) ne comptent pas : on attend, puis on le dit', () => {
    const mild = (last: string) => home(last, () => 2, (d) => (d >= DAY ? 15.5 : cool(d)));
    expect(measure(mild(addDays(DAY, 13)), addDays(DAY, 13))).toEqual({ state: 'attente', on: addDays(DAY, 21) });
    expect(measure(mild(addDays(DAY, 40)), addDays(DAY, 40))).toEqual({ state: 'impossible', why: 'jours-manquants' });
  });
  it('aucun chauffage avant : rien à quoi comparer, jamais « +∞ % »', () => {
    const last = addDays(DAY, 40);
    expect(measure(home(last, (d) => (d >= DAY ? 2 : 0)), last)).toEqual({ state: 'impossible', why: 'incomparable' });
    expect(measure(home(addDays(DAY, 6), (d) => (d >= DAY ? 2 : 0)), addDays(DAY, 6))).toEqual({ state: 'attente', on: addDays(DAY, 14) });
  });
  it('la signature d’un geste ne lit que les jours d’avant, et ne pèse que les jours de chauffe', () => {
    const last = addDays(DAY, 27);
    const calm = home(last, () => 2);
    const halved = home(last, (d) => (d >= DAY ? 1 : 2));
    const fit = actFit(halved.records, halved.weather, new Set(), DAY)!;
    expect(fit).toEqual(actFit(calm.records, calm.weather, new Set(), DAY));
    expect(signatureWeight(fit)([6, 6, 6])).toBeCloseTo(2 * (BALANCE - 6), 6);
    expect(signatureWeight(fit)([15, 15, 15])).toBeNull();
    expect(signatureWeight(fit)([20, 20, 14.9])).not.toBeNull();
    // a home known for five days has no signature yet
    expect(actFit(calm.records, calm.weather, new Set(), addDays(FIRST, 5))).toBeNull();
  });
});

describe('measureAct : jours et pièces écartés, et dits', () => {
  it('un jour sans température ou non jugé ne compte ni d’un côté ni de l’autre', () => {
    const last = addDays(DAY, 27);
    const h = home(last, (d) => (d >= DAY ? 1.6 : 2));
    h.weather.delete(addDays(DAY, 3));
    const m = measured(measure(h, last, DAY, new Set([addDays(DAY, -5), addDays(DAY, -6)])));
    expect([m.after.days, m.after.missing, m.before.days, m.before.missing]).toEqual([27, 1, 26, 2]);
    expect(m.pct).toBeCloseTo(-20, 9);
  });
  it('une pièce sans relevé un jour : ce jour-là est écarté, il ne passe pas pour une économie', () => {
    const last = addDays(DAY, 27);
    const h = home(last, () => 2);
    const off = new Set([addDays(DAY, 2), addDays(DAY, 3), addDays(DAY, 4)]);
    h.records = h.records.filter((r) => !(r.room === 'chambre' && off.has(r.day)));
    const m = measured(measure(h, last));
    expect(m.after.missing).toBe(3);
    expect(m.pct).toBeCloseTo(0, 9);
  });
  it('la première semaine trouée : on attend la suivante ; 28 jours sans 7 jours relevés : on le dit', () => {
    const h = home(addDays(DAY, 40), () => 2);
    h.weather.delete(addDays(DAY, 1));
    expect(measure(h, addDays(DAY, 6))).toEqual({ state: 'attente', on: addDays(DAY, 14) });
    expect(measured(measure(h, addDays(DAY, 13))).after.days).toBe(13);
    for (let i = 0; i < 28; i++) if (i % 5) h.weather.delete(addDays(DAY, i));
    expect(measure(h, addDays(DAY, 40))).toEqual({ state: 'impossible', why: 'jours-manquants' });
  });
  it('il faut la moitié des jours de chaque côté : 13 jours sur 28 ne font pas une comparaison, 14 oui', () => {
    expect([minSideDays(7), minSideDays(14), minSideDays(21), minSideDays(28)]).toEqual([7, 7, 10.5, 14]);
    const last = addDays(DAY, 40);
    const h = home(last, () => 2);
    for (let i = 1; i <= 14; i++) h.weather.delete(addDays(DAY, -i));
    expect(measured(measure(h, last)).before.days).toBe(14);
    h.weather.delete(addDays(DAY, -15));
    expect(measure(h, last)).toEqual({ state: 'impossible', why: 'jours-manquants' });
  });
  it('une pièce hors ligne tout l’après : écartée des deux côtés et nommée, pas une baisse de moitié', () => {
    const last = addDays(DAY, 27);
    const h = home(last, () => 2);
    h.records = h.records.filter((r) => !(r.room === 'chambre' && r.day >= DAY));
    const m = measured(measure(h, last));
    expect([...m.leftOut.keys()]).toEqual(['chambre']);
    expect(m.pct).toBeCloseTo(0, 9);
    expect(m.before.value).toBeCloseTo(m.after.value, 9);
  });
  it('une pièce arrêtée exprès reste comptée : sa baisse est réelle', () => {
    const last = addDays(DAY, 27);
    const h = home(last, () => 2);
    h.records = h.records.filter((r) => !(r.room === 'chambre' && r.day >= DAY));
    const m = measured(measure(h, last, DAY, new Set(), new Set(['chambre'])));
    expect(m.leftOut.size).toBe(0);
    expect(m.pct).toBeCloseTo(-50, 9);
  });
});

describe('le bruit : ce que deux périodes voisines sans geste s’écartent', () => {
  it('un logement parfaitement régulier : bruit nul, tout écart est net', () => {
    const last = addDays(DAY, 27);
    const m = measured(measure(home(last, (d) => (d >= DAY ? 1.9 : 2)), last));
    expect(m.noise).toBeCloseTo(0, 9);
    expect(m.samples).toBeGreaterThanOrEqual(NOISE_MIN_SAMPLES);
    expect(m.clear).toBe(true);
  });
  it('un logement qui varie de lui-même : un écart sous le bruit n’est pas un effet', () => {
    const last = addDays(DAY, 6);
    const h = home(last, (d) => wander(10)(d) * (d >= DAY ? 0.97 : 1));
    const m = measured(measure(h, last));
    expect(m.noise).toBeGreaterThan(5);
    expect(Math.abs(m.pct)).toBeLessThan(m.noise!);
    expect(m.clear).toBe(false);
  });
  it('le même logement, un écart au-delà du bruit : un effet', () => {
    const last = addDays(DAY, 6);
    const h = home(last, (d) => wander(10)(d) * (d >= DAY ? 0.5 : 1));
    const m = measured(measure(h, last));
    expect(Math.abs(m.pct)).toBeGreaterThan(m.noise!);
    expect(m.clear).toBe(true);
  });
  it(`moins de ${NOISE_MIN_SAMPLES} comparaisons passées : pas de seuil, donc pas d’effet annoncé`, () => {
    const day = addDays(FIRST, 35);
    const last = addDays(day, 27);
    const m = measured(measure(home(last, (d) => (d >= day ? 1 : 2)), last, day));
    expect(m.pct).toBeCloseTo(-50, 9);
    expect(m.noise).toBeNull();
    expect(m.clear).toBe(false);
  });
  it('le bruit ne lit que le passé : rien du geste ni de ses suites', () => {
    const last = addDays(DAY, 27);
    const calm = home(last, () => 2);
    const after = home(last, (d) => (d >= DAY ? 0.2 : 2));
    expect(noiseOf(DAY, 28, FIRST, last, series(after), signatureChange)).toEqual(noiseOf(DAY, 28, FIRST, last, series(calm), signatureChange));
  });
  it('une comparaison par semaine sur l’année d’avant, la dernière finissant la veille du geste', () => {
    const last = addDays(DAY, 27);
    const h = home(last, () => 2);
    expect(noiseOf(DAY, 7, FIRST, last, series(h), signatureChange).samples).toBe(52);
    // from 4 to 49 weeks before: the three oldest have no 28 days of data before them
    expect(noiseOf(DAY, 28, FIRST, last, series(h), signatureChange).samples).toBe(46);
  });
  it('une comparaison passée à moins de 7 jours relevés d’un côté n’entre pas dans le bruit', () => {
    const last = addDays(DAY, 6);
    const h = home(last, () => 2);
    h.weather.delete(addDays(DAY, -70)); // in the « after » of one past comparison, the « before » of the next
    expect(noiseOf(DAY, 7, FIRST, last, series(h), signatureChange).samples).toBe(50);
  });
  it('le seuil est le plus grand écart de l’année d’avant, pas une moyenne', () => {
    // one value a day, doubled one week in thirteen: over 52 comparisons, four jumps and four falls back
    const perDay = new Map<string, number>();
    const start = addDays(DAY, -7 * 60); // whole weeks, in step with the comparisons
    for (let d = start, i = 0; d <= addDays(DAY, 6); d = addDays(d, 1), i++) perDay.set(d, Math.floor(i / 7) % 13 === 12 ? 2 : 1);
    const { noise, samples } = noiseOf(DAY, 7, start, addDays(DAY, 6), dailySeries(perDay), perDayChange);
    expect(samples).toBeGreaterThanOrEqual(40);
    expect(noise).toBeCloseTo(100, 9); // 44 comparisons at 0 %, four falls of 50 %: the jumps (+100 %) set it
  });
});

describe('eau chaude : la valeur par jour', () => {
  it('le coût par jour baisse de 30 % ; un jour sans relevé manque, il ne vaut pas 0', () => {
    const perDay = new Map<string, number>();
    const last = addDays(DAY, 13);
    for (let d = FIRST; d <= last; d = addDays(d, 1)) perDay.set(d, d >= DAY ? 0.7 : 1);
    perDay.delete(addDays(DAY, 2));
    const m = measured(measureAct(DAY, FIRST, last, dailySeries(perDay), perDayChange));
    expect(m.pct).toBeCloseTo(-30, 9);
    expect([m.after.days, m.after.missing]).toEqual([13, 1]);
    expect(m.delta).toBeCloseTo(-0.3 * 13, 9);
  });
});

describe('homeAct : la ligne de l’Accueil, une au plus', () => {
  const act = (id: string, day: string, seen = false): Act => ({ id, day, kind: 'consigne', note: '', seen });
  const done = { state: 'mesure' } as Outcome;
  const wait = (on: string): Outcome => ({ state: 'attente', on });
  it('rien quand tout est vu, non mesuré ou impossible', () => {
    expect(homeAct([{ act: act('g1', DAY, true), outcome: done }, { act: act('g2', DAY), outcome: null }, { act: act('g3', DAY), outcome: { state: 'impossible', why: 'incomparable' } }])).toBeNull();
  });
  it('un résultat pas encore vu passe avant un résultat attendu ; le geste le plus récent d’abord', () => {
    const all = [
      { act: act('g1', '2026-01-01'), outcome: done },
      { act: act('g2', '2026-01-20'), outcome: wait('2026-01-27') },
      { act: act('g3', '2026-01-10'), outcome: done },
    ];
    expect(homeAct(all)!.act.id).toBe('g3');
  });
  it('sinon le résultat qui arrive le plus tôt', () => {
    const all = [
      { act: act('g1', '2026-01-20'), outcome: wait('2026-01-27') },
      { act: act('g2', '2026-01-08'), outcome: wait('2026-01-22') },
      { act: act('g3', '2026-01-01', true), outcome: done },
    ];
    expect(homeAct(all)!.act.id).toBe('g2');
  });
});

describe('the water heater is priced at one price on both sides', () => {
  // 3 kWh a day, all off-peak then half of them; the tariff goes up by 25 % in the middle
  const days = ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02'];
  const water: DayRecord[] = days.map((day) => ({ day, room: 'eau', cat: 'water_heater', kwh: 3 }));
  const price = (day: string) => (day < '2026-02-01' ? { hp: 0.2, hc: 0.16 } : { hp: 0.25, hc: 0.2 }) as TrveRow;
  const tariffs = (split: (day: string) => [number, number, number]): TariffMap => new Map([['eau', new Map(days.map((d) => [d, split(d)]))]]);
  const shares = { perRoom: new Map<string, number>(), overall: 0.5 };
  it('a rise of the tariff alone changes nothing', () => {
    const v = waterPerDay(water, tariffs(() => [0, 0, 3]), price('2026-01-31'), 2, shares);
    expect(days.map((d) => v.get(d))).toEqual([0.48, 0.48, 0.48, 0.48].map((x) => expect.closeTo(x)));
  });
  it('kWh moved to the off-peak hours still count as a gain', () => {
    const v = waterPerDay(water, tariffs((d) => (d < '2026-02-01' ? [0, 3, 0] : [0, 0, 3])), price('2026-01-31'), 2, shares);
    expect(v.get('2026-01-31')).toBeCloseTo(0.6);
    expect(v.get('2026-02-01')).toBeCloseTo(0.48);
  });
  it('kWh when no price is known that day', () => {
    expect([...waterPerDay(water, tariffs(() => [0, 0, 3]), null, 2, shares).values()]).toEqual([3, 3, 3, 3]);
  });
});
