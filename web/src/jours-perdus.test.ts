// #998, #1000, #1001: a day without a reading is missing, never 0: a comparison of two periods
// counts the days read, and says how many are not.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, minusYears } from './aggregate';
import { type Weather, comparedToExpected, daysRead, verdict } from './analysis';
import { answer } from './questions';
import { explainMonth } from './explain';
import { countedRows, missedKwh, restOfPeriod } from './home';
import { stripModel } from './month-strip';
import { type StoppedRoom, applyStopped, longLosses, lostDaysIn, lostRoomDays, lostText, offlineRuns, pairedRecords, unreadDays, withoutIdleStops } from './room-offline';

const LAST = '2026-02-28';
/** 10 kWh a day in each room (heating), 4 of hot water, from 2024-01-01; `gone` says the days a room misses. */
function records(gone: (room: string, day: string) => boolean = () => false, kwh = (_day: string) => 10): DayRecord[] {
  const out: DayRecord[] = [];
  for (let d = '2024-01-01'; d <= LAST; d = addDays(d, 1))
    for (const [room, cat] of [['salon', 'heating'], ['chambre', 'heating'], ['eau', 'water_heater']] as const)
      if (!gone(room, d)) out.push({ day: d, room, cat, kwh: cat === 'heating' ? kwh(d) : 4 });
  return out;
}
/** Colder in winter; the same every year, so that nothing but the readings can move a comparison. */
const weather: Weather = new Map();
for (let d = '2024-01-01'; d <= LAST; d = addDays(d, 1)) weather.set(d, d.slice(5, 7) < '04' ? [0, 8, 4] : [8, 16, 12]);
const between = (f: string, t: string) => (_: string, d: string) => d >= f && d <= t;
const YEAR = ['2025-03-01', LAST] as const;

describe('verdict sur les jours relevés', () => {
  it.each([
    ['cette année, toute la maison', between('2025-11-01', '2025-12-11')],
    ['l’an dernier, toute la maison', between('2024-11-04', '2024-11-17')],
    ['cette année, une pièce', (r: string, d: string) => r === 'salon' && between('2025-11-04', '2025-11-17')(r, d)],
    ['l’an dernier, le chauffe-eau', (r: string, d: string) => r === 'eau' && between('2024-11-04', '2024-11-17')(r, d)],
    ['les deux années, pas les mêmes jours', (r: string, d: string) => between('2025-11-04', '2025-11-17')(r, d) || (r === 'chambre' && between('2025-01-05', '2025-01-10')(r, d))],
  ])('des jours perdus ne font ni hausse ni économie : %s', (_, gone) => {
    for (const w of [weather, null]) {
      const rs = records(gone, w ? (d) => 18 - w.get(d)![2] : undefined); // heated by the cold, when it is known
      const v = verdict(rs, ...YEAR, w, '2024-01-01', lostRoomDays(rs, LAST))!;
      expect(v.level).toBe('normal');
      expect(Math.abs(v.pct), `météo ${!!w}`).toBeLessThan(1);
      // the amount spent stays the measured total
      expect(v.actual).toBeCloseTo(rs.filter((r) => r.day >= YEAR[0]).reduce((s, r) => s + r.kwh, 0), 6);
      // and without the lost days, the same archive reads as a change: what the issues saw
      expect(Math.abs(verdict(rs, ...YEAR, w, '2024-01-01')!.pct)).toBeGreaterThan(Math.abs(v.pct) + 0.5);
    }
  });

  it('sans jour perdu dans la période, rien ne change', () => {
    const rs = records((_, d) => d === '2024-01-20');
    expect(verdict(rs, ...YEAR, weather, '2024-01-01', lostRoomDays(rs, LAST))).toEqual(verdict(rs, ...YEAR, weather, '2024-01-01'));
  });

  it('une vraie baisse reste une baisse', () => {
    const rs = records(between('2025-11-01', '2025-12-11'), (d) => (d >= YEAR[0] ? 7 : 10));
    const v = verdict(rs, ...YEAR, weather, '2024-01-01', lostRoomDays(rs, LAST))!;
    expect(v.level).toBe('low');
    expect(v.pct).toBeCloseTo((100 * -6) / 24, 0); // 14 + 4 kWh a day for 20 + 4
  });
});

describe('jours perdus par pièce', () => {
  it('compte aussi les jours où aucune pièce n’a de relevé, et les derniers', () => {
    const lost = lostRoomDays(records((r, d) => d === '2025-05-01' || (r === 'salon' && d >= '2026-02-27')), LAST);
    expect([...lost.get('salon')!]).toEqual(['2025-05-01', '2026-02-27', '2026-02-28']);
    expect([...lost.get('eau')!]).toEqual(['2025-05-01']);
  });
  it('une pièce arrêtée exprès ne perd rien depuis ce jour', () => {
    const rs = records((r, d) => r === 'salon' && d >= '2025-10-14');
    expect(lostRoomDays(rs, LAST, [{ room: 'salon', from: '2025-10-14' }]).has('salon')).toBe(false);
    expect(lostRoomDays(rs, LAST).get('salon')!.size).toBeGreaterThan(100);
  });
  it('la phrase : combien, au singulier aussi, et rien sans jour perdu', () => {
    const rs = records(between('2025-05-01', '2025-05-02'));
    const n = (f: string, t: string) => lostDaysIn(rs, lostRoomDays(rs, LAST), f, t).size;
    expect(lostText(n(...YEAR))).toBe('2 jours sans relevé\u00a0: l’attendu ne compte que les jours relevés');
    expect(lostText(n('2025-05-02', LAST))).toMatch(/^1 jour sans/);
    expect(lostText(n('2025-06-01', LAST))).toBe('');
  });
});

describe('pièce écartée ou jours écartés', () => {
  const left = (f: string, t: string, ...runs: [string, string][]) => {
    const rs = records((r, d) => r === 'salon' && runs.some(([a, b]) => d >= a && d <= b));
    return [...longLosses(rs, lostRoomDays(rs, LAST), f, t)];
  };
  it('deux semaines hors ligne sur douze mois : la pièce reste ; sur un mois, elle sort', () => {
    expect(left(...YEAR, ['2024-11-04', '2024-11-17'])).toEqual([]);
    expect(left('2025-11-01', '2025-11-30', ['2024-11-04', '2024-11-17'])).toEqual(['salon']);
    expect(left(...YEAR, ['2025-10-14', LAST])).toEqual(['salon']);
    // several short runs add up
    expect(left(...YEAR, ['2025-05-01', '2025-05-20'], ['2025-08-01', '2025-08-20'])).toEqual(['salon']);
  });
  it('un jour perdu d’un côté sort de l’autre, dans un groupe de chambres aussi', () => {
    const lost = new Map([['c1', new Set(['2025-05-01', '2024-05-02'])]]);
    const day = (d: string): DayRecord => ({ day: d, room: 'g', cat: 'heating', kwh: lost.get('c1')!.has(d) ? 3 : 5, parts: [{ day: d, room: 'c1', cat: 'heating' as const, kwh: 2 }, { day: d, room: 'c2', cat: 'heating' as const, kwh: 3 }].filter((p) => !lost.get(p.room)?.has(d)) });
    const days = ['2024-05-01', '2024-05-02', '2024-05-03', '2025-05-01', '2025-05-02', '2025-05-03'];
    const kept = pairedRecords(days.map(day), '2025-05-01', '2025-05-31', lost);
    expect(kept.map((r) => [r.day, r.kwh])).toEqual([['2024-05-01', 3], ['2024-05-02', 3], ['2024-05-03', 5], ['2025-05-01', 3], ['2025-05-02', 3], ['2025-05-03', 5]]);
    expect(minusYears('2025-05-01')).toBe('2024-05-01');
  });
});

describe('questions types (#998)', () => {
  const ask = (rs: DayRecord[], q: 'why' | 'normal' | 'room') =>
    answer(q, '2026-02', { records: rs, weather, lastDay: LAST, cost: (f, t) => rs.filter((r) => r.day >= f && r.day <= t).reduce((s, r) => s + r.kwh * 0.2, 0), roomName: (id) => id, lost: lostRoomDays(rs, LAST) });
  it('un an plus tôt, 11 jours relevés seulement : les mêmes jours, et c’est dit', () => {
    const rs = records(between('2025-02-12', '2025-02-28'));
    const a = ask(rs, 'why');
    expect(a.lines[0]).toMatch(/264 kWh, contre 264 kWh .*11 jours relevés les deux années/);
    expect(a.lines.join(' ')).not.toMatch(/\+\d\d %/);
    expect(ask(rs, 'normal').lines.join(' ')).toMatch(/C’est normal/);
    expect(ask(rs, 'room').lines[0]).toMatch(/Aucune pièce n’a augmenté/);
  });
  it('moins d’une semaine en commun : pas de comparaison', () => {
    const a = ask(records(between('2025-02-04', '2025-02-28')), 'why');
    expect(a.ok).toBe(false);
    expect(a.lines[0]).toMatch(/seulement 3 jours relevés/);
  });
});

describe('relecture : une pièce muette ne vide pas la réponse de toute la maison', () => {
  const FEB = ['2026-02-01', LAST] as const;
  const ask = (q: 'why' | 'normal', rs: DayRecord[]) =>
    answer(q, '2026-02', { records: rs, weather, lastDay: LAST, cost: null, roomName: (id: string) => id, lost: lostRoomDays(rs, LAST) });

  it('une pièce disparue depuis plus d’un an n’est pas un trou', () => {
    const rs = records((r, d) => r === 'chambre' && d >= '2024-07-01');
    expect(longLosses(rs, lostRoomDays(rs, LAST), ...FEB)).toEqual(new Set());
    const why = ask('why', rs);
    expect(why.ok).toBe(true);
    expect(why.lines[0]).toMatch(/392.kWh, contre 392.kWh/);
    expect(ask('normal', rs).lines.join(' ')).not.toMatch(/jours sans relevé/);
  });
  it('une pièce hors ligne presque tout le mois sort, nommée, et les autres répondent', () => {
    const rs = records((r, d) => r === 'chambre' && d >= '2026-02-05');
    for (const q of ['why', 'normal'] as const) {
      const a = ask(q, rs);
      expect(a.ok, q).toBe(true);
      expect(a.lines[0]).toBe('Hors chambre\u00a0: trop de jours sans relevé.');
      expect(a.lines[1]).toMatch(/392.kWh/);
    }
  });
  it('une chambre muette d’un groupe : la même réponse groupée ou non', () => {
    const rs = records((r, d) => r === 'chambre' && d >= '2025-10-01');
    const days = [...new Set(rs.map((r) => r.day))];
    const grouped = days.flatMap((day) => {
      const parts = rs.filter((r) => r.day === day && r.cat === 'heating');
      return [{ day, room: 'groupe', cat: 'heating' as const, kwh: parts.reduce((n, p) => n + p.kwh, 0), parts }, ...rs.filter((r) => r.day === day && r.cat !== 'heating')];
    });
    const a = ask('why', grouped);
    expect(a.lines.slice(0, 2).join(' ')).toMatch(/Hors chambre.*392.kWh, contre 392.kWh/);
  });
  it('une panne de toute la maison ne fait sortir aucune pièce', () => {
    const rs = records(between('2026-02-03', '2026-02-12'));
    expect(unreadDays(rs, ...FEB).size).toBe(10);
    expect(longLosses(rs, lostRoomDays(rs, LAST), ...FEB)).toEqual(new Set());
    expect(ask('why', rs).lines[0]).toMatch(/18 jours relevés/);
  });
});

describe('relecture : les chiffres tirés du verdict', () => {
  const gone = between('2026-02-06', '2026-02-15');
  const to = '2026-02-20';
  const rs = records(gone).filter((r) => r.day <= to);
  const lost = lostRoomDays(rs, to);
  const v = verdict(rs, '2026-02-01', to, weather, '2024-01-01', lost)!;

  it('la ligne « attendu par jour » est celle des jours relevés', () => {
    const strip = Array.from({ length: 20 }, (_, i) => ({ day: i + 1, heating: i > 4 && i < 15 ? 0 : 20, water: i > 4 && i < 15 ? 0 : 4, missing: i > 4 && i < 15 }));
    expect(stripModel(strip, 28, v.expected, null).expectedPerDay).toBeCloseTo(24, 0);
  });
  it('la fin de mois compte ce que les jours sans relevé ont consommé', () => {
    expect(v.missing).toBeCloseTo(240, 0);
    expect(v.actual + missedKwh(v) + restOfPeriod(rs, to, LAST, '2024-01-01', v.actual / v.expected)!).toBeCloseTo(28 * 24, 0);
    expect(verdict(records(), '2026-02-01', to, weather, '2024-01-01')).not.toHaveProperty('missing');
    expect(missedKwh(null)).toBe(0);
  });
  it('quatre jours d’un mois de référence ne disent rien', () => {
    const few = records(between('2025-02-05', '2025-02-28')).filter((r) => r.day >= '2025-01-01');
    expect(verdict(few, '2026-02-01', LAST, null, '2025-01-01', lostRoomDays(few, LAST))).toBeNull();
  });
  it('une pièce sans jour commun compte comme attendue', () => {
    const odd = records((r, d) => r === 'salon' && (d === '2026-02-01' || d === '2025-02-02'));
    const two = verdict(odd, '2026-02-01', '2026-02-02', null, '2025-01-01', lostRoomDays(odd, LAST))!;
    expect(two.pct).toBeCloseTo(0, 6);
  });
  it('« Ce qui a compté » : le montant mesuré, l’évolution sur les valeurs comparées', () => {
    const [row] = countedRows(['salon'], (_, f) => (f > '2026' ? 100 : 200), '2026-02-01', to, undefined, (_, f) => (f > '2026' ? 100 : 100));
    expect(row).toMatchObject({ value: 100, change: 0 });
  });
  it('« Expliquer un mois » retire des deux mois les jours où rien n’a été relevé', () => {
    const e = explainMonth({
      month: '2026-02', last: to, records: rs, weather, linky: new Map(), temps: new Map(), runs: [], estimate: { days: new Map(), baseline: null },
      rooms: [{ id: 'salon', name: 'Salon', category: 'heating' }, { id: 'chambre', name: 'Chambre', category: 'heating' }, { id: 'eau', name: 'Eau', category: 'water_heater' }],
    })!;
    expect(e.cuts).toHaveLength(10);
    expect(e.cuts[0]).toMatchObject({ day: '2026-02-06', kind: 'lost', on: 'now' });
    expect([e.now, e.ref]).toEqual([240, 240]);
  });
});

describe('trop peu de jours relevés : rien n’est conclu', () => {
  const to = '2026-02-26';
  const all = records(between('2026-02-02', '2026-02-26')).filter((r) => r.day <= to); // one day read out of 26
  const lost = lostRoomDays(all, to);
  const input = { records: all, weather, lastDay: to, cost: null, roomName: (id: string) => id, lost };
  it('un jour sur 26 : pas de verdict, et la question le dit', () => {
    expect(lost.size).toBeGreaterThan(0);
    expect(verdict(all, '2026-02-01', to, weather, '2024-01-01', lost)).toBeNull();
    expect(answer('normal', '2026-02', input).lines[0]).toMatch(/trop peu de jours relevés en février 2026 \(1 sur 26\)/);
    expect(answer('room', '2026-02', input).lines[0]).toMatch(/seulement 1 jour relevé à la fois/);
  });
  it('« Expliquer un mois » non plus', () => {
    const base = { month: '2026-02', last: to, weather, linky: new Map(), temps: new Map(), runs: [], estimate: { days: new Map(), baseline: null }, rooms: [{ id: 'salon', name: 'Salon', category: 'heating' }] };
    expect(explainMonth({ ...base, records: all })).toBeNull();
    expect(explainMonth({ ...base, records: records().filter((r) => r.day <= to) })).not.toBeNull();
  });
  it('ce que les jours perdus ont consommé reste connu : une projection ne s’effondre pas', () => {
    const rs = records(between('2026-01-03', '2026-01-10')).filter((r) => r.day <= '2026-01-12');
    const gone = lostRoomDays(rs, '2026-01-12');
    expect(verdict(rs, '2026-01-01', '2026-01-12', weather, '2024-01-01', gone)).toBeNull();
    expect(comparedToExpected(rs, '2026-01-01', '2026-01-12', weather, '2024-01-01', gone)!.missing).toBeCloseTo(8 * 24, 0);
  });
  it('un arrêt déclaré, ou la perte d’une pièce non comptée, n’est pas un jour perdu', () => {
    const rs = records((r, d) => (r === 'chambre' && d >= '2026-02-04') || (r === 'salon' && d === '2024-05-05'));
    const alone = rs.filter((r) => r.room === 'chambre');
    const gone = lostRoomDays(rs, LAST, [{ room: 'chambre', from: '2026-02-04' }]);
    expect(daysRead(alone, '2026-02-01', LAST, gone)).toEqual({ read: 28, total: 28, few: false });
  });
  it('au tout début d’une période, un jour perdu n’efface pas le verdict', () => {
    const rs = records((_, d) => d === '2026-02-02').filter((r) => r.day <= '2026-02-03');
    expect(verdict(rs, '2026-02-01', '2026-02-03', weather, '2024-01-01', lostRoomDays(rs, '2026-02-03'))).not.toBeNull();
  });
});

describe('« Pourquoi ce mois » : la cause dite est la bonne', () => {
  const input = (rs: DayRecord[], more = {}) => ({ records: rs, weather, lastDay: LAST, cost: null, roomName: (id: string) => id, ...more });
  it('un radiateur arrêté volontairement n’est pas un usage', () => {
    const rs = records().map((r) => (r.room === 'chambre' && r.day >= '2025-10-01' ? { ...r, kwh: 0 } : r));
    const said = answer('why', '2026-02', input(rs, { stopped: new Set(['chambre']), stops: [{ room: 'chambre', from: '2025-10-01', to: LAST }] })).lines.join(' ');
    expect(said).toMatch(/surtout d’un radiateur arrêté volontairement : chambre \(−280.kWh\)/);
    expect(said).not.toMatch(/surtout des usages/);
    expect(answer('why', '2026-02', input(rs)).lines.join(' ')).toMatch(/surtout des usages/); // not declared
  });
  it('un arrêt n’explique jamais une hausse, et se dit même s’il ne reste aucun chauffage', () => {
    const more = records().map((r) => (r.room === 'chambre' && r.day >= '2026-02-01' ? { ...r, kwh: 20 } : r));
    const stops = [{ room: 'chambre', from: '2026-02-25', to: LAST }];
    expect(answer('why', '2026-02', input(more, { stops })).lines.join(' ')).toMatch(/surtout des usages/);
    const alone = records((r) => r === 'salon').map((r) => (r.room === 'chambre' && r.day >= '2025-10-01' ? { ...r, kwh: 0 } : r));
    expect(answer('why', '2026-02', input(alone, { stops: [{ room: 'chambre', from: '2025-10-01', to: LAST }] })).lines.join(' ')).toMatch(/radiateur arrêté volontairement : chambre/);
  });
  it('un radiateur arrêté qui envoie des 0 est arrêté partout ; rallumé, il ne l’est plus', () => {
    const stopped = [{ room: 'chambre', from: '2025-10-01' }] as StoppedRoom[];
    const rooms = [{ id: 'salon', category: 'heating' }, { id: 'chambre', category: 'heating' }];
    const runs = (rs: DayRecord[]) => applyStopped(offlineRuns(withoutIdleStops(rs, stopped), rooms, LAST), stopped);
    const off = records().map((r) => (r.room === 'chambre' && r.day >= '2025-10-01' ? { ...r, kwh: 0 } : r));
    expect(runs(off)).toEqual([expect.objectContaining({ room: 'chambre', from: '2025-10-01', to: LAST, ongoing: true, stopped: stopped[0] })]);
    expect(runs(off.map((r) => (r.room === 'chambre' && r.day >= '2026-02-20' ? { ...r, kwh: 5 } : r)))).toEqual([]);
  });
  it('rallumé depuis longtemps, deux jours doux n’en refont pas un radiateur arrêté', () => {
    const stopped = [{ room: 'chambre', from: '2025-02-01' }] as StoppedRoom[];
    const rs = records().map((r) => (r.room === 'chambre' && ((r.day >= '2025-02-01' && r.day < '2025-10-01') || r.day >= '2026-02-27') ? { ...r, kwh: 0 } : r));
    expect(withoutIdleStops(rs, stopped)).toHaveLength(rs.length);
    // heated again four days later, the whole winter: two mild days at its end are no stop
    const soon = records().map((r) => (r.room === 'chambre' && ((r.day >= '2025-10-01' && r.day < '2025-10-05') || r.day >= '2026-02-27') ? { ...r, kwh: 0 } : r));
    expect(withoutIdleStops(soon, [{ room: 'chambre', from: '2025-10-01' }] as StoppedRoom[])).toHaveLength(soon.length);
    // the day declared was only approximate: heated ten days more, then never
    const late = records().map((r) => (r.room === 'chambre' && r.day > '2025-10-11' ? { ...r, kwh: 0 } : r));
    expect(withoutIdleStops(late, [{ room: 'chambre', from: '2025-10-01' }] as StoppedRoom[]).filter((r) => r.room === 'chambre').at(-1)!.day).toBe('2025-10-11');
  });
  it('autant de kWh, un coût plus haut : ni la météo ni les usages', () => {
    const said = answer('why', '2026-02', input(records(), { cost: (f: string) => (f > '2026' ? 124 : 112), price: () => null })).lines.join(' ');
    expect(said).toMatch(/Autant de kWh que l’an dernier : l’écart vient du prix/);
    expect(said).not.toMatch(/surtout de la météo|surtout des usages/);
  });
  it('sans écart, aucune cause', () => {
    const said = answer('why', '2026-02', input(records())).lines.join(' ');
    expect(said).toMatch(/à peu près autant que l’an dernier/);
    expect(said).not.toMatch(/vient surtout/);
  });
});
