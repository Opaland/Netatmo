// The same question asked on two screens gives one answer when days are lost: the Accueil (homeScope, yoy), the
// questions, the report (comparedYears), « Pièce par pièce » and the projections, on the same fictitious homes.
import { describe, expect, it, vi } from 'vitest';
import { NO_PRICES } from './analysis';

const h = vi.hoisted(() => ({ ds: null as unknown, state: null as unknown }));
vi.mock('./app', () => ({
  get ds() {
    return h.ds;
  },
  get state() {
    return h.state;
  },
  rawDataset: () => h.ds,
  activeRooms: () => (h.ds as { meta: { rooms: unknown[] } }).meta.rooms,
  datasetDoc: () => ({}),
  onDatasetLoaded: () => {},
  onLock: () => {},
  onDatasetChange: () => {},
  rerender: () => {},
  setState: () => {},
}));

import { type DayRecord, addDays, minusYears, total } from './aggregate';
import { climateMonthly, dju, projectYear } from './analysis';
import { explainMonth } from './explain';
import { goalProgress } from './goal';
import { restOfPeriod } from './home';
import { type QuestionId, answer } from './questions';
import { withLostDays } from './room-offline';
import { comparedYears, offlineInfo, stoppedShown } from './views/offline-rooms';
import { homeScope, roomChange, yoy } from './views/verdict-scope';

type Hole = [string, string];
const days = (room: string, from: string, to: string, kwh: number | ((d: string) => number), ...holes: Hole[]) => {
  const out: DayRecord[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (!holes.some(([a, b]) => day >= a && day <= b)) out.push({ day, room, cat: 'heating', kwh: typeof kwh === 'number' ? kwh : kwh(day) });
  return out;
};
function home(last: string, records: DayRecord[], stopped: { room: string; from: string }[] = [], weather: Map<string, [number, number, number]> | null = null) {
  const rooms = [...new Set(records.map((r) => r.room))].map((id) => ({ id, name: id, category: 'heating' }));
  h.state = { priceMode: 'manual', prices: NO_PRICES, contracts: [], contractLocalEdit: false, kva: 9, cat: 'all' };
  h.ds = { records, weather, temps: new Map(), linky: new Map(), offers: new Map(), tariffs: new Map(), estimated: new Set(), meta: { last_day: last, stopped_rooms: stopped.map((s) => ({ ...s, reason: 'poele', label: '' })), years: [], rooms } };
  const ask = (q: QuestionId, month: string) => answer(q, month, { records, weather, lastDay: last, cost: null, roomName: (x) => x, stopped: stoppedShown(), lost: offlineInfo().lost });
  return { records, ask, say: (q: QuestionId, month: string) => ask(q, month).lines.join(' ') };
}
const explained = (records: DayRecord[], month: string, last: string) => {
  const { runs, estimate, lost } = offlineInfo();
  const rooms = [...new Set(records.map((r) => r.room))].map((id) => ({ id, name: id, category: 'heating' }));
  return explainMonth({ records, month, last, weather: null, linky: new Map(), temps: new Map(), runs, estimate, lost, rooms })!;
};
const from2026 = (now: number, before: number) => (d: string) => (d >= '2026-01-01' ? now : before);

describe('jours perdus : une question, une réponse', () => {
  it('une pièce ajoutée depuis un an puis arrêtée exprès n’a pas d’année précédente', () => {
    const YEAR = ['2026-01-01', '2026-12-31'] as const;
    const { records } = home('2026-12-31', [...days('salon', '2025-01-01', '2026-12-31', 10), ...days('bureau', '2025-06-01', '2026-10-31', 10)], [{ room: 'bureau', from: '2026-11-01' }]);
    const s = homeScope(records, ...YEAR);
    expect(s.v).toMatchObject({ level: 'normal', pct: 0, actual: 3650 });
    expect(s.unmeasured.phrase).toBe('hors bureau (ajouté le 1er juin 2025)');
    expect(comparedYears(records, ...YEAR).phrase).toBe(s.unmeasured.phrase);
    // a stopped room that had its year stays: its fall is real
    const old = home('2026-12-31', [...days('salon', '2025-01-01', '2026-12-31', 10), ...days('bureau', '2025-01-01', '2026-10-31', 10)], [{ room: 'bureau', from: '2026-11-01' }]);
    expect(homeScope(old.records, ...YEAR).v!.pct).toBeCloseTo((6690 / 7300 - 1) * 100, 6);
  });

  it('une panne générale n’écarte aucune pièce, quatre jours isolés si : Accueil et question d’accord', () => {
    const JAN = ['2026-01-01', '2026-01-31'] as const;
    const out: Hole = ['2026-01-10', '2026-01-19'];
    const general = home('2026-01-31', [...days('salon', '2024-01-01', '2026-01-31', 10, out), ...days('bureau', '2024-01-01', '2026-01-31', from2026(20, 10), ['2026-01-09', '2026-01-20'])]);
    const g = homeScope(general.records, ...JAN);
    expect(g.left).toEqual([]);
    expect(g.v!.level).toBe('high');
    expect(general.say('normal', '2026-01')).toContain('C’est plus que d’habitude');
    const singles = ['05', '10', '15', '20'].map((d): Hole => [`2026-01-${d}`, `2026-01-${d}`]);
    const alone = home('2026-01-31', [...days('salon', '2024-01-01', '2026-01-31', 10), ...days('bureau', '2024-01-01', '2026-01-31', from2026(20, 10), ...singles)]);
    const a = homeScope(alone.records, ...JAN);
    expect(a.left).toEqual(['bureau']);
    expect(a.v!.pct).toBe(0);
    expect(yoy(alone.records, ...JAN)).toBe(0);
    expect(alone.say('normal', '2026-01')).toMatch(/Hors bureau.*C’est normal/);
  });

  it('« Quelle pièce » écarte et nomme une pièce muette, et dit les jours comparés', () => {
    const silent = home('2026-01-31', [...days('salon', '2024-01-01', '2026-01-31', from2026(11, 10)), ...days('bureau', '2024-01-01', '2026-01-31', from2026(12, 10), ['2026-01-04', '2026-01-31'])]);
    const s = silent.say('room', '2026-01');
    expect(s).toContain('La pièce qui a le plus augmenté : salon');
    expect(s).toMatch(/Hors bureau\s: trop de jours sans relevé\./);
    const short = home('2026-01-31', [...days('salon', '2024-01-01', '2026-01-31', 10), ...days('bureau', '2024-01-01', '2026-01-31', from2026(12, 10), ['2026-01-04', '2026-01-05'])]);
    expect(short.say('room', '2026-01')).toMatch(/bureau, \+58 kWh .*348 kWh contre 290 kWh.*Comparaison sur les 29 jours relevés les deux années\./);
  });

  it('le bois du poêle ne fait pas à lui seul un verdict', () => {
    const { records } = home('2026-01-31', days('salon', '2024-12-01', '2026-01-31', from2026(30, 10), ['2025-01-04', '2025-01-31']));
    const wood = new Map(days('x', '2024-12-01', '2026-01-31', 5).map((r) => [r.day, [5, 1] as [number, number]]));
    expect(homeScope(records, '2026-01-01', '2026-01-31', wood).v).toBeNull();
  });

  it('un mois à trous n’est pas « le moins consommateur » : il est nommé, hors classement', () => {
    const season = (d: string) => (d.slice(5, 7) >= '05' && d.slice(5, 7) <= '09' ? 5 : 20);
    const s = home('2026-06-30', days('salon', '2024-01-01', '2026-06-30', season, ['2026-01-04', '2026-01-31'])).say('priciest', '2026-06');
    expect(s).toContain('Sur les 11 mois classés jusqu’à juin 2026');
    expect(s).not.toMatch(/Le moins consommateur : janvier/);
    expect(s).toContain('Hors classement, faute d’assez de relevés : janvier 2026.');
    // two days lost out of thirty-one: still ranked
    const two = home('2026-06-30', days('salon', '2024-01-01', '2026-06-30', season, ['2026-01-04', '2026-01-05'])).say('priciest', '2026-06');
    expect(two).toContain('Sur les 12 mois jusqu’à juin 2026');
  });

  it('un 29 février perdu part seul : ni verdict, ni évolution, ni explication faussés', () => {
    const { records } = home('2024-02-29', days('salon', '2023-01-01', '2024-02-29', 10, ['2024-02-29', '2024-02-29']));
    expect(homeScope(records, '2024-02-01', '2024-02-29').v!.pct).toBe(0);
    expect(yoy(records, '2024-02-01', '2024-02-29')).toBe(0);
    const e = explained(records, '2024-02', '2024-02-29');
    expect(e.now).toBe(280);
    expect(e.ref).toBe(280);
  });
});

describe('fiche d’une pièce et « Pourquoi ? »', () => {
  it('un jour isolé perdu par une pièce ne compte pas 0 dans l’explication', () => {
    const { records } = home('2026-01-31', [...days('salon', '2024-01-01', '2026-01-31', 10), ...days('bureau', '2024-01-01', '2026-01-31', 10, ['2026-01-12', '2026-01-12'])]);
    const e = explained(records, '2026-01', '2026-01-31');
    expect([e.now, e.ref, e.cuts.map((c) => c.day)]).toEqual([600, 600, ['2026-01-12']]);
  });
  it('dix jours de panne générale ne font pas baisser la pièce de 33 %', () => {
    const { records } = home('2026-01-31', days('salon', '2024-01-01', '2026-01-31', 10, ['2026-01-05', '2026-01-14']));
    expect(offlineInfo().runs).toEqual([]);
    expect(roomChange(records, '2026-01-01', '2026-01-31')).toBe(0);
  });
});

it('un mois sans aucun relevé : la question le dit, pas « −100 % »', () => {
  const { say } = home('2026-03-04', days('salon', '2024-01-01', '2026-03-04', 10, ['2026-03-01', '2026-03-04']));
  for (const q of ['room', 'why'] as const) expect(say(q, '2026-03')).toBe('Je ne peux pas répondre : aucun jour relevé en mars 2026.');
});

describe('objectif d’une pièce', () => {
  it('trois semaines hors ligne, cette année ou l’an dernier : ni objectif atteint, ni reproche', () => {
    const cold = new Map(days('x', '2025-09-01', '2027-01-31', 0).map((r) => [r.day, [5, 11, 8] as [number, number, number]]));
    const change = (...hole: Hole[]) => {
      const { records } = home('2027-01-31', days('salon', '2025-09-01', '2027-01-31', 10, ...hole));
      return goalProgress(records, 'salon', cold, '2027-01-31', 10, offlineInfo().lost)!;
    };
    expect(change().change).toBeCloseTo(0, 9);
    expect(change(['2026-11-01', '2026-11-21']).change).toBeCloseTo(0, 9);
    expect(change(['2025-11-01', '2025-11-21']).change).toBeCloseTo(0, 9);
    expect(change(['2026-11-01', '2026-11-21']).days).toBe(153 - 21);
  });
});

describe('projection : un trou de l’an dernier n’est pas une économie à venir', () => {
  const filled = (records: DayRecord[], to: string) => withLostDays(records, offlineInfo().lost, '2025-01-01', to);
  it.each([
    ['tout février', '2026-03-31', ['2025-02-01', '2025-02-28']],
    ['décembre', '2026-11-30', ['2025-12-05', '2025-12-24']],
  ] as [string, string, Hole][])('l’année, trou en %s', (_n, last, hole) => {
    const { records } = home(last, days('salon', '2025-01-01', last, 10, hole));
    expect(projectYear(filled(records, '2025-12-31'), last)!.projected).toBeCloseTo(3650, 6);
  });
  it('le mois, trou dans les jours à venir', () => {
    const { records } = home('2026-01-10', days('salon', '2025-01-01', '2026-01-10', 10, ['2025-01-11', '2025-01-24']));
    expect(restOfPeriod(filled(records, '2025-01-31'), '2026-01-10', '2026-01-31', '2025-01-01')).toBeCloseTo(210, 6);
  });
  it('le trou prend le niveau des jours voisins, jamais avant le premier relevé ni hors des bornes', () => {
    const { records } = home('2025-03-31', days('salon', '2025-01-10', '2025-03-31', (d) => (d < '2025-02-01' ? 20 : 10), ['2025-02-01', '2025-02-03'], ['2025-03-05', '2025-03-05']));
    const out = filled(records, '2025-02-28').slice(records.length);
    expect(out.map((r) => [r.day, r.kwh])).toEqual([['2025-02-01', 15], ['2025-02-02', 15], ['2025-02-03', 15]]);
    expect(total(records, '2025-02-01', '2025-02-03')).toBe(0); // the readings themselves are untouched
  });
});

// A year of 366 days against one of 365, or 60 days of early March against 59: a day more, at most.

// The property behind every case above: a home that uses the same each day has neither a rise nor a fall,
// whatever the days lost, the room added since and the period asked (seeded, so a failure can be replayed).
describe.each([0, 20, -20])('un logement à %i pour cent d’un an à l’autre, des trous au hasard : chaque écran le dit', (gap) => {
  const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('tirage %i', (seed) => {
    const r = rng(seed * 7919);
    const pick = (n: number) => Math.floor(r() * n);
    const START = '2025-01-01';
    const last = addDays('2027-01-15', pick(350));
    const jan1 = `${last.slice(0, 4)}-01-01`;
    const kwh = (k: number) => (d: string) => (d >= jan1 ? k * (1 + gap / 100) : k);
    const holes = (max: number, len: number): Hole[] => Array.from({ length: pick(max) }, () => addDays(START, pick(1080))).map((d) => [d, addDays(d, pick(len))]);
    const all = holes(3, 25);
    const records = ['a', 'b', 'c'].flatMap((room, i) => days(room, i === 2 && r() < 0.5 ? addDays(START, pick(900)) : START, last, kwh([10, 5, 2][i]), ...holes(4, 40), ...all));
    const { ask } = home(last, records);
    const near = (p: number | null | undefined, what: string) => p === null || p === undefined || expect(Math.abs(p - gap), `${what} : ${p}`).toBeLessThan(1e-6);
    for (const from of [`${last.slice(0, 8)}01`, jan1]) {
      near(homeScope(records, from, last).v?.pct, `verdict ${from} ${last}`);
      near(yoy(records, from, last), `yoy ${from} ${last}`);
      const c = comparedYears(records, from, last);
      const before = total(c.records, minusYears(from), minusYears(last));
      if (before && total(c.records, from, last)) near((total(c.records, from, last) / before - 1) * 100, `rapport ${from} ${last}`);
      for (const id of ['a', 'b', 'c']) near(roomChange(records.filter((x) => x.room === id), from, last), `fiche ${id} ${from} ${last}`);
    }
    const month = last.slice(0, 7);
    const e = explained(records, month, last);
    if (e && !e.rooms.some((x) => x.offline)) near(e.pct, `pourquoi ${month}`);
    const said = ask('room', month);
    if (said.ok) expect(/^Aucune pièce/.test(said.lines[0]), said.lines.join(' ')).toBe(gap <= 0);
    const n = ask('normal', month);
    if (n.ok) expect(n.lines.join(' ')).toContain(gap ? (gap > 0 ? 'C’est plus que d’habitude' : 'C’est moins que d’habitude') : 'C’est normal');
  });
});

describe('un logement qui suit le froid, des trous au hasard : rien ne bouge « à climat égal »', () => {
  const rng = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('tirage %i', (seed) => {
    const r = rng(seed * 104729);
    const pick = (n: number) => Math.floor(r() * n);
    const START = '2025-01-01';
    const last = addDays('2027-01-15', pick(350));
    const weather = new Map<string, [number, number, number]>();
    for (let d = START, i = 0; d <= last; d = addDays(d, 1), i++) {
      const t = 11 - 9 * Math.cos((2 * Math.PI * i) / 365) + (r() - 0.5) * 10;
      weather.set(d, [t - 4, t + 4, t]);
    }
    // from the second day on: a room missing on the first one is a room not there yet
    const holes = (max: number, len: number): Hole[] => Array.from({ length: pick(max) }, () => addDays(START, 1 + pick(1080))).map((d) => [d, addDays(d, pick(len))]);
    const all = holes(3, 25);
    const ids = ['a', 'b', 'c'];
    const records = ids.flatMap((room, i) => days(room, START, last, (d) => [0.6, 0.3, 0.1][i] * dju(weather.get(d)!), ...holes(4, 40), ...all));
    const { ask } = home(last, records, [], weather);
    const { lost } = offlineInfo();
    const near0 = (p: number | null | undefined, what: string) => expect(Math.abs(p ?? 0), `${what} ${last} : ${p}`).toBeLessThan(1e-6);
    for (const from of [`${last.slice(0, 8)}01`, `${last.slice(0, 4)}-01-01`, addDays(last, -364)]) {
      const { v } = homeScope(records, from, last);
      if (v?.climate) near0(v.pct, `verdict ${from}`);
    }
    for (const id of ids) near0(goalProgress(records.filter((x) => x.room === id), id, weather, last, 10, lost)?.change, `objectif ${id}`);
    const line = ask('why', last.slice(0, 7)).lines.find((l) => l.startsWith('À climat égal'));
    if (line) expect(line).toMatch(/de [−+]?0\s%/);
    // month by month: the ones every room was read a week or more (under it, the bar is marked)
    const months = climateMonthly(records, weather, last, lost);
    for (let m = 0; m < 12; m++) {
      const mm = `-${String(m + 1).padStart(2, '0')}`;
      const whole = [2025, 2026, 2027].filter((y) => `${y}${mm}` < last.slice(0, 7) && ids.every((id) => records.filter((x) => x.room === id && x.kwh > 0 && x.day.startsWith(`${y}${mm}`)).length >= 7));
      const v = whole.map((y) => months.get(y)![m]!);
      if (v.length > 1 && Math.max(...v) > 60) near0((Math.max(...v) / Math.min(...v) - 1) * 100, `mois ${m + 1}`);
    }
  });
});
