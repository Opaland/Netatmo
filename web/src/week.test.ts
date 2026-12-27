// #726: « Cette semaine » — the seven days, the « à climat égal » of perDjuChange and the unusual days
// of `anomalies`, the rule of the alert of the day after (unusual-days.json, shared with the collector).
import { describe, expect, it } from 'vitest';
import raw from './__fixtures__/unusual-days.json';
import { type DayRecord, type Meta, addDays, toRecords } from './aggregate';
import { type Weather, anomalies } from './analysis';
import { NO_CLIMATE_TEXT, WEEK_MIN_DJU, spanText, weekSpan, weekSummary } from './week';


const noCost = () => null;

/** Seven days from `from`: `heat` kWh of heating and 1 kWh of hot water a day, outdoor mean `t` °C. */
function week(from: string, heat: number, t: number, records: DayRecord[], weather: Weather) {
  for (let i = 0; i < 7; i++) {
    const day = addDays(from, i);
    records.push({ day, room: 'salon', cat: 'heating', kwh: heat }, { day, room: 'ce', cat: 'water_heater', kwh: 1 });
    weather.set(day, [t, t, t]);
  }
}

describe('weekSpan : quelle semaine (#726, D126)', () => {
  it('glissante : les 7 jours qui finissent au dernier jour des données, et les mêmes dates un an avant', () => {
    expect(weekSpan('2026-11-08', 'glissante')).toEqual({ from: '2026-11-02', to: '2026-11-08', beforeFrom: '2025-11-02', beforeTo: '2025-11-08' });
    expect(weekSpan('2026-03-03', 'glissante')).toMatchObject({ from: '2026-02-25', to: '2026-03-03' });
  });
  it('calendaire : le dernier lundi-dimanche entier', () => {
    expect(weekSpan('2026-11-08', 'calendaire')).toMatchObject({ from: '2026-11-02', to: '2026-11-08' }); // a Sunday: its week is over
    expect(weekSpan('2026-11-07', 'calendaire')).toMatchObject({ from: '2026-10-26', to: '2026-11-01' }); // a Saturday: the week before
    expect(weekSpan('2026-11-02', 'calendaire')).toMatchObject({ from: '2026-10-26', to: '2026-11-01' }); // a Monday
  });
  // #881: minusYears takes 28 and 29 February to one day: the reference lost a day (or gained one)
  it.each([
    ['2028-02-29', '2027-02-22', '2027-02-28'], // the week ends on the 29th
    ['2028-03-03', '2027-02-25', '2027-03-03'], // the 29th inside the week
    ['2029-03-04', '2028-02-27', '2028-03-04'], // the 29th inside the reference
    ['2029-02-28', '2028-02-22', '2028-02-28'],
  ])('autour d’un 29 février (%s) : 7 jours contre 7, finissant à la même date un an avant', (last, beforeFrom, beforeTo) => {
    expect(weekSpan(last, 'glissante')).toMatchObject({ beforeFrom, beforeTo });
  });
  it('par défaut : glissante (proposée, à confirmer)', () => {
    expect(weekSpan('2026-11-07')).toEqual(weekSpan('2026-11-07', 'glissante'));
  });
});

describe('weekSummary : kWh, coût, à climat égal (#726)', () => {
  it('compte les kWh des 7 jours seulement, et demande le coût sur ces bornes', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    week('2025-11-02', 20, 8, records, weather);
    week('2026-11-01', 10, 8, records, weather); // 2026-11-01 is outside the week ending 2026-11-08
    const asked: string[] = [];
    const s = weekSummary(records, weather, new Set(), '2026-11-08', (f, t) => (asked.push(`${f}|${t}`), 12.5));
    expect(s.kwh).toBe(6 * 11 + 0); // 2026-11-02 … 2026-11-07 written, 11 kWh a day; 2026-11-08 not
    expect(s.eur).toBe(12.5);
    expect(asked).toEqual(['2026-11-02|2026-11-08']);
  });

  it('à climat égal : le chauffage par degré-jour contre les mêmes dates un an avant (perDjuChange), sans l’eau chaude', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    week('2025-11-02', 100 / 7, 8, records, weather); // 70 DJU, 100 kWh: 1,43 kWh/DJU
    week('2026-11-02', 5, 13, records, weather); // 35 DJU, 35 kWh: 1 kWh/DJU
    const s = weekSummary(records, weather, new Set(), '2026-11-08', noCost);
    expect(s.climate).toBeCloseTo(-30, 6); // raw kWh would say −65 %
    expect(s.noClimate).toBeNull();
    expect(s.kwh).toBeCloseTo(42, 6); // the hot water is in the total, not in the ratio
  });

  it('trop doux : sous WEEK_MIN_DJU d’un côté, pas de pourcentage, et la raison', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    week('2025-11-02', 10, 8, records, weather);
    const mild = 18 - (WEEK_MIN_DJU - 0.1) / 7; // just under WEEK_MIN_DJU degree days
    week('2026-11-02', 1, mild, records, weather);
    const s = weekSummary(records, weather, new Set(), '2026-11-08', noCost);
    expect(s.climate).toBeNull();
    expect(s.noClimate).toBe('trop-doux');
    week('2026-11-02', 1, 18 - (WEEK_MIN_DJU + 0.1) / 7, records, weather); // just over: compared
    expect(weekSummary(records, weather, new Set(), '2026-11-08', noCost).climate).not.toBeNull();
  });

  it('un jour sans température d’un côté : pas de comparaison (il compterait zéro degré-jour)', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    week('2025-11-02', 10, 8, records, weather);
    week('2026-11-02', 10, 8, records, weather);
    expect(weekSummary(records, weather, new Set(), '2026-11-08', noCost).climate).toBeCloseTo(0, 6);
    weather.delete('2025-11-05');
    const s = weekSummary(records, weather, new Set(), '2026-11-08', noCost);
    expect(s.climate).toBeNull();
    expect(s.noClimate).toBe('meteo-incomplete');
  });

  it('pas de chauffage l’an dernier, ou pas de météo : la raison, jamais 0 %', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    week('2025-11-02', 0, 8, records, weather);
    week('2026-11-02', 10, 8, records, weather);
    expect(weekSummary(records, weather, new Set(), '2026-11-08', noCost)).toMatchObject({ climate: null, noClimate: 'sans-reference' });
    expect(weekSummary(records, null, new Set(), '2026-11-08', noCost)).toMatchObject({ climate: null, noClimate: 'sans-meteo', unusual: [] });
    for (const k of Object.keys(NO_CLIMATE_TEXT)) expect(NO_CLIMATE_TEXT[k as keyof typeof NO_CLIMATE_TEXT]).toMatch(/^pas de comparaison/);
  });
});

describe('weekSummary : la semaine de l’an dernier couverte en entier (revue du 03/12, M1 ; #240, #570)', () => {
  /** Every day of [from, to]: `heat` kWh of heating, 10 degree days (outdoor 8 °C). */
  function days(from: string, to: string, heat: number, records: DayRecord[], weather: Weather) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      records.push({ day: d, room: 'salon', cat: 'heating', kwh: heat });
      weather.set(d, [8, 8, 8]);
    }
  }

  it('collecte commencée le 29/11/2025 (#240) : au 02/12/2026, la semaine d’il y a un an n’a que 4 jours — pas de comparaison, la raison', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    days('2025-11-29', '2026-12-05', 10, records, weather);
    for (let d = '2025-11-01'; d < '2025-11-29'; d = addDays(d, 1)) weather.set(d, [8, 8, 8]); // the weather archive starts earlier
    const s = weekSummary(records, weather, new Set(), '2026-12-02', noCost);
    expect(s).toMatchObject({ beforeFrom: '2025-11-26', beforeTo: '2025-12-02' });
    expect(s.climate).toBeNull(); // 70 kWh for 70 DJU against 40 kWh for 70 DJU: « +75 % » before the fix
    expect(s.noClimate).toBe('reference-incomplete');
    expect(NO_CLIMATE_TEXT[s.noClimate!]).not.toMatch(/\d/);
    // the week after the anniversary of the first day: covered, compared (same weather, same heating)
    expect(weekSummary(records, weather, new Set(), '2026-12-05', noCost)).toMatchObject({ climate: 0, noClimate: null });
  });

  it('un jour de la semaine de l’an dernier sans relevé de chauffage, ou écarté (perdu, estimé, coupure) : pas de comparaison', () => {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    days('2025-10-01', '2026-11-08', 10, records, weather);
    expect(weekSummary(records, weather, new Set(), '2026-11-08', noCost)).toMatchObject({ climate: 0, noClimate: null });
    const holed = records.filter((r) => r.day !== '2025-11-05');
    expect(weekSummary(holed, weather, new Set(), '2026-11-08', noCost)).toMatchObject({ climate: null, noClimate: 'reference-incomplete' });
    expect(weekSummary(records, weather, new Set(['2025-11-05']), '2026-11-08', noCost)).toMatchObject({ climate: null, noClimate: 'reference-incomplete' });
  });
});

describe('#782 : une pièce non mesurée des deux côtés, ou une semaine trouée', () => {
  function years(rooms: Record<string, { from: string; to: string; kwh: number }>): [DayRecord[], Weather] {
    const records: DayRecord[] = [];
    const weather: Weather = new Map();
    for (let d = '2025-10-01'; d <= '2026-11-08'; d = addDays(d, 1)) {
      weather.set(d, [8, 8, 8]);
      for (const [room, r] of Object.entries(rooms)) if (d >= r.from && d <= r.to) records.push({ day: d, room, cat: 'heating', kwh: r.kwh });
    }
    return [records, weather];
  }
  const all = { from: '2025-10-01', to: '2026-11-08' };

  it('un radiateur ajouté depuis : hors des deux côtés, nommé avec sa date ; la semaine reste comptée', () => {
    const [records, weather] = years({ salon: { ...all, kwh: 10 }, bureau: { from: '2026-02-01', to: '2026-11-08', kwh: 5 } });
    const s = weekSummary(records, weather, new Set(), '2026-11-08', noCost);
    expect(s.climate).toBeCloseTo(0, 6); // « +50 % » before
    expect([...s.leftOut]).toEqual([['bureau', '2026-02-01']]);
    expect(s.kwh).toBe(7 * 15);
  });

  it('un radiateur hors ligne toute la semaine : pas une économie ; coupé exprès, c’en est une', () => {
    const [records, weather] = years({ salon: { ...all, kwh: 10 }, chambre: { from: '2025-10-01', to: '2026-10-20', kwh: 10 } });
    const s = weekSummary(records, weather, new Set(), '2026-11-08', noCost);
    expect(s.climate).toBeCloseTo(0, 6); // « −50 % » before
    expect([...s.leftOut]).toEqual([['chambre', null]]);
    const kept = weekSummary(records, weather, new Set(), '2026-11-08', noCost, undefined, { keep: new Set(['chambre']) });
    expect(kept.climate).toBeCloseTo(-50, 6);
    expect(kept.leftOut.size).toBe(0);
  });

  it('un jour de cette semaine perdu, estimé ou touché par une coupure : pas de comparaison, et la raison', () => {
    const [records, weather] = years({ salon: { ...all, kwh: 10 } });
    expect(weekSummary(records, weather, new Set(['2026-11-04']), '2026-11-08', noCost)).toMatchObject({ climate: null, noClimate: 'semaine-incomplete' });
  });

  it('un trou d’une pièce écartée ne compte plus', () => {
    const [records, weather] = years({ salon: { ...all, kwh: 10 }, bureau: { from: '2026-02-01', to: '2026-11-08', kwh: 5 } });
    const hole = new Set(['2026-11-04']);
    const excludeWithout = (out: Set<string>) => (out.has('bureau') ? new Set<string>() : hole);
    expect(weekSummary(records, weather, hole, '2026-11-08', noCost, undefined, { excludeWithout })).toMatchObject({ noClimate: null });
  });
});

describe('weekSummary : les jours inhabituels, la règle de l’alerte (unusual-days.json)', () => {
  const c = (raw as unknown as { cases: { rooms: unknown; daily: Record<string, Record<string, number>>; weather: Record<string, [number, number, number]>; unusual: { day: string }[]; not_judged: string[] }[] }).cases[0];
  const records = toRecords({ rooms: c.rooms } as unknown as Meta, { '2025': c.daily });
  const weather: Weather = new Map(Object.entries(c.weather));
  const exclude = new Set(c.not_judged);

  it('les jours du collecteur qui tombent dans la semaine, et eux seuls', () => {
    const days = c.unusual.map((u) => u.day);
    expect(days).toContain('2025-12-22');
    const s = weekSummary(records, weather, exclude, '2025-12-23', noCost);
    expect(s.unusual.map((a) => a.day)).toEqual(days.filter((d) => d >= s.from && d <= s.to));
    expect(s.unusual.map((a) => a.day)).toEqual(['2025-12-22']);
    // the fit of the whole season, as `anomalies` gives it to Historique: same gap
    expect(s.unusual[0]).toEqual(anomalies(records, weather, exclude).find((a) => a.day === '2025-12-22'));
  });

  it('les jours écartés (perdus, estimés, coupure) ne sont pas jugés', () => {
    const s = weekSummary(records, weather, new Set([...exclude, '2025-12-22']), '2025-12-23', noCost);
    expect(s.unusual.map((a) => a.day)).not.toContain('2025-12-22');
  });
});

describe('spanText : les dates de la carte', () => {
  it('le mois une fois quand les deux bouts en partagent un, l’année quand elle change', () => {
    expect(spanText('2026-11-02', '2026-11-08')).toBe('du 2 au 8 nov.');
    expect(spanText('2026-10-28', '2026-11-03')).toBe('du 28 oct. au 3 nov.');
    expect(spanText('2025-12-29', '2026-01-04')).toBe('du 29 déc. 2025 au 4 janv.');
    expect(spanText('2026-11-01', '2026-11-07')).toBe('du 1er au 7 nov.');
  });
});

describe('jours jugés de la semaine : ceux que la règle des jours inhabituels regarde', () => {
  /** A season of heating days (3 kWh per degree under 16 °C), then the week to judge. */
  const season = (from: string, n: number, records: DayRecord[], weather: Weather) => {
    for (let i = 0; i < n; i++) {
      const day = addDays(from, i);
      const t = i % 12;
      records.push({ day, room: 'salon', cat: 'heating', kwh: 3 * (16 - t) });
      weather.set(day, [t, t, t]);
    }
  };
  const judged = (records: DayRecord[], weather: Weather, last: string, exclude = new Set<string>()) => {
    const { judged, enough, heating } = weekSummary(records, weather, exclude, last, noCost);
    return { judged, enough, heating };
  };
  it('compte les jours froids chauffés, sans ceux qui manquent', () => {
    const records: DayRecord[] = [], weather: Weather = new Map();
    season('2025-11-01', 60, records, weather);
    expect(judged(records, weather, '2025-12-30')).toEqual({ judged: 7, enough: true, heating: true });
    expect(judged(records, weather, '2025-12-30', new Set(['2025-12-28', '2025-12-29'])).judged).toBe(5);
  });
  it('un jour doux ou chauffé à l’eau seulement n’est pas jugé', () => {
    const records: DayRecord[] = [], weather: Weather = new Map();
    season('2025-11-01', 60, records, weather);
    week('2026-07-01', 0, 24, records, weather);
    expect(judged(records, weather, '2026-07-07')).toEqual({ judged: 0, enough: true, heating: true });
  });
  it('douze jours, ou les premiers froids d’une saison : pas encore assez', () => {
    const records: DayRecord[] = [], weather: Weather = new Map();
    season('2026-12-15', 12, records, weather);
    expect(judged(records, weather, '2026-12-26').enough).toBe(false);
    const old: DayRecord[] = [], w2: Weather = new Map();
    season('2025-11-01', 60, old, w2);
    season('2026-09-24', 7, old, w2);
    expect(judged(old, w2, '2026-09-30')).toEqual({ judged: 0, enough: false, heating: true });
  });
  it('sans chauffage dans la sélection, le dit', () => {
    const records: DayRecord[] = [], weather: Weather = new Map();
    season('2025-11-01', 60, records, weather);
    expect(judged(records.map((r) => ({ ...r, cat: 'water_heater' as const })), weather, '2025-12-30').heating).toBe(false);
  });
});
