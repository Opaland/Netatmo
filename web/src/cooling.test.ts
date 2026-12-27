// #804: how fast a room cools once its radiator stops. Every rule is checked on synthetic half
// hours built from a KNOWN time constant (the module must find it back), with the probe's noise and
// rounding, holes, a window opened, a stove, mild nights and the two clock changes.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import { MIN_NIGHTS, type RoomCooling, clockShift, coolingByRoom, coolingNights, lossAt10, nightOutdoor, roomCooling, timeConstant } from './cooling';
import type { Day30, Room30 } from './room30';

/** A seeded generator (the tests never depend on Math.random). */
function seeded(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
  return { u, gauss: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) };
}

interface Sim {
  tau: number; // hours: the truth the module must find back
  days: number;
  first?: string;
  setpoint?: number;
  outdoor?: (night: string) => number;
  noise?: number; // °C, standard deviation of the probe
  stop?: number; // half hour the radiator stops (default 44 = 22 h)
  restart?: number; // half hour it starts again the next morning (default 12 = 6 h)
  seed?: number;
  /** Real hours a half hour lasts after the change, on the clock-change day (default: none). */
  shift?: (day: string) => number;
  /** Change one night after it is simulated: (night, slot of the evening day or the morning, temperature) => temperature. */
  tweak?: (night: string, day: string, slot: number, t: number) => number | null;
  /** A half hour of the night where the radiator runs (the temperature is left as it is). */
  blip?: number;
  /** The radiator never runs (a room without heating). */
  unheated?: boolean;
}

const OUT = 5;

/**
 * A room that is held at its setpoint by day (300 Wh per half hour) and cools alone at night, from
 * `stop` to `restart`: dT/dt = -(T - outdoors) / tau, in REAL hours (the clock changes included).
 */
function simulate(o: Sim): Map<string, Day30> {
  const rnd = seeded(o.seed ?? 1);
  const sp = o.setpoint ?? 19;
  const stop = o.stop ?? 44;
  const restart = o.restart ?? 12;
  const out = new Map<string, Day30>();
  let cur = sp;
  let cooling = false;
  let day = o.first ?? '2026-01-05';
  for (let n = 0; n < o.days; n++, day = addDays(day, 1)) {
    const hp: (number | null)[] = [];
    const t: (number | null)[] = [];
    const shift = o.shift?.(day) ?? 0;
    for (let i = 0; i < 48; i++) {
      if (i === stop) cooling = true;
      if (i === restart) cooling = false;
      const night = i >= 24 ? day : addDays(day, -1);
      const outdoors = o.outdoor?.(night) ?? OUT;
      if (shift < 0 && (i === 4 || i === 5)) {
        hp.push(null); // spring: 02:00 and 02:30 do not exist
        t.push(null);
        continue;
      }
      // autumn: 02:00 and 02:30 happen twice; the collector merges them (temperatures averaged)
      const passes = shift > 0 && (i === 4 || i === 5) ? 2 : 1;
      let read = 0;
      for (let pass = 0; pass < passes; pass++) {
        if (o.unheated) cur += (16 - cur) * 0.2;
        else if (cooling) cur -= ((cur - outdoors) / o.tau) * 0.5;
        else cur = sp;
        read += cur / passes;
      }
      hp.push((cooling && i !== o.blip) || o.unheated ? 0 : 300);
      const noisy = read + (o.noise ? rnd.gauss() * o.noise : 0);
      const seen = o.tweak ? o.tweak(night, day, i, noisy) : noisy;
      t.push(seen === null ? null : Math.round(seen * 10) / 10);
    }
    out.set(day, [hp, 0, t, sp]);
  }
  return out;
}

const outdoors = () => OUT;
const one = (days: Map<string, Day30>, opts = {}) => roomCooling('r', days, outdoors, opts);
const near = (v: number | null, truth: number, pct: number) => v !== null && Math.abs(v / truth - 1) <= pct / 100;

describe('La vitesse de refroidissement retrouve une constante de temps connue (#804)', () => {
  it('sans bruit : la constante de temps simulée, à 3 % près', () => {
    for (const tau of [22, 40, 75]) {
      const r = one(simulate({ tau, days: 30 }));
      expect(r.verdict).toBe('ok');
      expect(near(timeConstant(r.k!), tau, 3), `τ = ${tau} h, trouvé ${timeConstant(r.k!)}`).toBe(true);
    }
  });

  it('dit la perte à 10 °C d’écart : 10 / τ °C par heure', () => {
    const r = one(simulate({ tau: 40, days: 30 }));
    expect(lossAt10(r.k!)).toBeCloseTo(0.25, 1);
    expect(lossAt10(0.05)).toBeCloseTo(0.5, 10);
    expect(timeConstant(0.05)).toBeCloseTo(20, 10);
  });

  it('avec le bruit de la sonde et l’arrondi au dixième : à 10 % près, la vérité dans la fourchette', () => {
    for (const [tau, seed] of [[25, 3], [40, 7], [60, 11]] as const) {
      const r = one(simulate({ tau, days: 60, noise: 0.05, seed }));
      expect(r.verdict).toBe('ok');
      expect(near(timeConstant(r.k!), tau, 10), `τ = ${tau} h, trouvé ${timeConstant(r.k!)}`).toBe(true);
      expect(r.low!).toBeLessThanOrEqual(1 / tau);
      expect(r.high!).toBeGreaterThanOrEqual(1 / tau);
    }
  });

  it('un dehors qui change d’une nuit à l’autre ne change pas le résultat', () => {
    const out = (night: string) => -2 + (Number(night.slice(8)) % 9);
    const r = roomCooling('r', simulate({ tau: 40, days: 40, outdoor: out }), out);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('classe les pièces de celle qui perd le plus vite à celle qui perd le moins vite', () => {
    const r30: Room30 = new Map([
      ['salon', simulate({ tau: 60, days: 30 })],
      ['nord', simulate({ tau: 22, days: 30 })],
      ['bureau', simulate({ tau: 40, days: 30 })],
    ]);
    expect(coolingByRoom(r30, outdoors).map((r) => r.room)).toEqual(['nord', 'bureau', 'salon']);
  });
});

describe('Pas de chiffre fragile (#804)', () => {
  it(`sous ${MIN_NIGHTS} nuits : « pas assez de nuits », aucun chiffre`, () => {
    const r = one(simulate({ tau: 40, days: MIN_NIGHTS })); // MIN_NIGHTS days hold MIN_NIGHTS - 1 whole nights
    expect(r.nights.length).toBe(MIN_NIGHTS - 1);
    expect(r).toMatchObject({ verdict: 'few', k: null, low: null, high: null });
    expect(one(simulate({ tau: 40, days: MIN_NIGHTS + 1 })).verdict).toBe('ok');
  });

  it('une pièce « pas assez de nuits » passe après les pièces mesurées', () => {
    const r30: Room30 = new Map([
      ['peu', simulate({ tau: 10, days: 4 })],
      ['mesuree', simulate({ tau: 60, days: 30 })],
    ]);
    expect(coolingByRoom(r30, outdoors).map((r) => [r.room, r.verdict])).toEqual([['mesuree', 'ok'], ['peu', 'few']]);
  });

  it('une pièce mesurée, même incertaine, passe avant une pièce sans chiffre', () => {
    const r30: Room30 = new Map([
      ['peu', simulate({ tau: 10, days: 4 })],
      ['monte', simulate({ tau: -400, days: 30 })], // gains a little every night: no loss to rank
    ]);
    expect(coolingByRoom(r30, outdoors).map((r) => [r.room, r.verdict])).toEqual([['monte', 'uncertain'], ['peu', 'few']]);
  });

  it('quelques nuits perturbées ne déplacent pas le résultat (médiane des nuits)', () => {
    // one night in five loses 0,3 °C per hour more (a door ajar): too little for the window rule
    const order = (slot: number) => (slot >= 46 ? slot - 46 : slot + 2);
    const ajar = (night: string, _d: string, slot: number, t: number) => (Number(night.slice(8)) % 5 === 0 && (slot >= 46 || slot < 12) ? t - 0.15 * order(slot) : t);
    const r = one(simulate({ tau: 40, days: 30, tweak: ajar }));
    expect(r.nights.length).toBe(29);
    expect(near(timeConstant(r.k!), 40, 3), `τ trouvé ${timeConstant(r.k!)}`).toBe(true);
  });

  it('des nuits qui ne se ressemblent pas : le résultat est dit incertain', () => {
    // one night in two is three times as fast (a door left open on a cold corridor)
    const a = simulate({ tau: 60, days: 40 });
    const b = simulate({ tau: 15, days: 40 });
    const mixed = new Map([...a].map(([d, cols], i) => [d, Math.floor(i / 2) % 2 ? b.get(d)! : cols] as [string, Day30]));
    expect(one(mixed).verdict).toBe('uncertain');
    expect(one(a).verdict).toBe('ok');
  });

  it('une pièce jamais chauffée n’est pas mesurée (aucun arrêt de radiateur)', () => {
    const r = one(simulate({ tau: 40, days: 30, unheated: true }));
    expect(r.nights).toEqual([]);
    expect(r.verdict).toBe('few');
  });

  it('une période demandée ne compte que ses nuits', () => {
    const days = simulate({ tau: 40, days: 40 }); // from 2026-01-05
    expect(one(days, { from: '2026-01-20', to: '2026-01-31' }).nights.map((n) => n.night)).toEqual(
      Array.from({ length: 12 }, (_, i) => addDays('2026-01-20', i)),
    );
  });
});

describe('Les nuits écartées (#804)', () => {
  const count = (r: RoomCooling) => r.nights.length;

  it('un trou dans les relevés coupe la nuit : le morceau trop court est écarté, sans chiffre faux', () => {
    // 01:00 missing on the night of the 10th: 23:00 → 00:30 is left (under three hours)
    const holed = simulate({ tau: 40, days: 30, tweak: (night, _d, slot, t) => (night === '2026-01-10' && slot === 2 ? null : t) });
    const r = one(holed);
    expect(count(r)).toBe(28);
    expect(r.skipped.short).toBe(one(simulate({ tau: 40, days: 30 })).skipped.short + 1);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('un jour entier absent n’invente pas de nuit', () => {
    const days = simulate({ tau: 40, days: 30 });
    days.delete('2026-01-12');
    const r = one(days);
    // the evening of the 11th is not glued to the morning of the 13th
    expect(r.nights.map((n) => n.night).filter((n) => n >= '2026-01-10' && n <= '2026-01-13')).toEqual(['2026-01-10', '2026-01-13']);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('une fenêtre ouverte (chute brutale) écarte la nuit', () => {
    const open = (night: string, _d: string, slot: number, t: number) => (night <= '2026-01-20' && slot >= 2 && slot < 12 ? t - 2 : t);
    const r = one(simulate({ tau: 40, days: 30, tweak: open }));
    expect(r.skipped.window).toBe(16);
    expect(count(r)).toBe(13);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('une pièce qui se réchauffe sans radiateur (poêle, pièce voisine) écarte la nuit', () => {
    const stove = (night: string, _d: string, slot: number, t: number) => (night <= '2026-01-20' && slot < 6 ? t + 1.0 : t);
    const r = one(simulate({ tau: 40, days: 30, tweak: stove }));
    expect(r.skipped.warming).toBe(16);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('la première heure après l’arrêt (radiateur encore chaud sous la sonde) n’est pas lue', () => {
    const hot = (_n: string, _d: string, slot: number, t: number) => (slot === 44 ? t + 1.0 : slot === 45 ? t + 0.4 : t);
    const r = one(simulate({ tau: 40, days: 30, tweak: hot }));
    expect(count(r)).toBe(29);
    expect(near(timeConstant(r.k!), 40, 3)).toBe(true);
  });

  it('une relance au milieu de la nuit arrête la mesure : le morceau avant suffit, ou la nuit est écartée', () => {
    const long = one(simulate({ tau: 40, days: 30, restart: 6 })); // 22 h → 3 h: read from 23 h
    expect(count(long)).toBe(29);
    expect(near(timeConstant(long.k!), 40, 3)).toBe(true);
    const edge = one(simulate({ tau: 40, days: 30, restart: 5 })); // 23 h → 2 h: three hours, just enough
    expect(count(edge)).toBe(29);
    expect(edge.nights[0].hours).toBe(3);
    const tooShort = one(simulate({ tau: 40, days: 30, restart: 4 })); // 23 h → 1 h 30
    expect(count(tooShort)).toBe(0);
    expect(tooShort.skipped.short).toBe(30); // the 29 nights and the last evening, cut by the end of the data
  });

  it('deux morceaux lisibles dans la même nuit : une seule nuit comptée, le plus long', () => {
    // stops at 19 h, half an hour of heating at 2 h: 21 h → 1 h 30 (4 h 30) and 3 h 30 → 6 h 30 (3 h)
    const r = one(simulate({ tau: 40, days: 30, stop: 38, restart: 14, blip: 4 }));
    expect(count(r)).toBe(29);
    expect(new Set(r.nights.map((n) => n.hours))).toEqual(new Set([4.5]));
  });

  it('après un jour absent, un radiateur déjà arrêté n’est pas pris pour un arrêt', () => {
    const heatedDay: Day30 = [300, 0, 19, 19];
    const coolingDay: Day30 = [0, 0, Array.from({ length: 48 }, (_, i) => 18 - i * 0.05), 19];
    const days = new Map<string, Day30>([
      ['2026-01-10', heatedDay],
      ['2026-01-12', coolingDay], // the 11th is missing: when it stopped is not known
      ['2026-01-13', coolingDay],
    ]);
    expect(coolingNights(days, outdoors).nights).toEqual([]);
    days.set('2026-01-11', heatedDay);
    expect(coolingNights(days, outdoors).nights.map((n) => n.night)).toEqual(['2026-01-11']);
  });

  it('seule la nuit est lue : un radiateur arrêté à midi ne mesure pas l’après-midi (soleil)', () => {
    const r = one(simulate({ tau: 40, days: 30, stop: 24, restart: 38 })); // 12 h → 19 h
    expect(count(r)).toBe(0);
  });

  it('une nuit douce (moins de 5 °C d’écart avec dehors) est écartée', () => {
    const out = (night: string) => (night <= '2026-01-20' ? 16 : 5);
    const r = roomCooling('r', simulate({ tau: 40, days: 30, outdoor: out }), out);
    expect(r.skipped.mild).toBe(16);
    expect(count(r)).toBe(13);
  });

  it('une nuit sans température de dehors est écartée', () => {
    const r = roomCooling('r', simulate({ tau: 40, days: 30 }), (night) => (night === '2026-01-15' ? null : OUT));
    expect(r.skipped.outdoor).toBe(1);
    expect(count(r)).toBe(28);
  });
});

describe('Le changement d’heure (#804)', () => {
  const tz = 'Europe/Paris';
  it('reconnaît les deux jours de l’année', () => {
    expect(clockShift('2026-10-25', tz)).toBe(1);
    expect(clockShift('2026-03-29', tz)).toBe(-1);
    expect(clockShift('2026-10-24', tz)).toBe(0);
    expect(clockShift('2026-10-26', tz)).toBe(0);
  });

  it('la nuit de l’heure d’hiver (25 heures) donne la même constante de temps que les autres', () => {
    const shift = (d: string) => clockShift(d, tz);
    const days = simulate({ tau: 30, days: 3, first: '2026-10-23', shift });
    const { nights } = coolingNights(days, outdoors, { shift });
    const change = nights.find((n) => n.night === '2026-10-24')!;
    const plain = nights.find((n) => n.night === '2026-10-23')!;
    expect(near(1 / change.k, 30, 3), `nuit du changement : τ = ${1 / change.k}`).toBe(true);
    expect(change.hours).toBeCloseTo(plain.hours + 1, 5);
  });

  it('une relance pendant l’heure doublée de l’automne arrête la mesure comme une autre', () => {
    const shift = (d: string) => clockShift(d, tz);
    const days = simulate({ tau: 30, days: 3, first: '2026-10-23', shift, stop: 40, blip: 4 });
    const { nights } = coolingNights(days, outdoors, { shift });
    // 21 h → 1 h 30 before the relaunch (4 h 30): the hours after it are another, shorter stretch
    expect(nights.find((n) => n.night === '2026-10-24')?.hours).toBe(4.5);
  });

  it('la nuit de l’heure d’été (23 heures, 2 h et 2 h 30 absentes) aussi', () => {
    const shift = (d: string) => clockShift(d, tz);
    const days = simulate({ tau: 30, days: 3, first: '2026-03-27', shift });
    const { nights } = coolingNights(days, outdoors, { shift });
    const change = nights.find((n) => n.night === '2026-03-28')!;
    expect(change, 'la nuit du changement est lue').toBeDefined();
    expect(near(1 / change.k, 30, 3), `nuit du changement : τ = ${1 / change.k}`).toBe(true);
    expect(change.hours).toBeCloseTo(nights.find((n) => n.night === '2026-03-27')!.hours - 1, 5);
  });
});

describe('La température de dehors d’une nuit (#804)', () => {
  it('moyenne du jour du soir et minimum du lendemain matin, par moitié', () => {
    const w = new Map<string, [number, number, number]>([
      ['2026-01-10', [2, 9, 6]],
      ['2026-01-11', [1, 8, 5]],
    ]);
    const out = nightOutdoor(w);
    expect(out('2026-01-10')).toBe(3.5); // (6 + 1) / 2
    expect(out('2026-01-11')).toBeNull(); // no next morning
    expect(out('2026-01-09')).toBeNull();
    expect(nightOutdoor(null)('2026-01-10')).toBeNull();
  });
});
