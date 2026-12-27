// #998, #1000, #1001: a day without a reading is missing, never 0: a comparison of two periods
// counts the days read, and says how many are not.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, minusYears } from './aggregate';
import { type Weather, verdict } from './analysis';
import { answer } from './questions';
import { type OfflineRun, lostDaysIn, lostRoomDays, lostText, notComparable, pairedRecords } from './room-offline';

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
  const run = (from: string, to: string): OfflineRun => ({ room: 'salon', from, to, days: 0, ongoing: false });
  it('deux semaines hors ligne sur douze mois : la pièce reste ; sur un mois, elle sort', () => {
    const two = [run('2024-11-04', '2024-11-17')];
    expect([...notComparable(two, ...YEAR)]).toEqual([]);
    expect([...notComparable(two, '2025-11-01', '2025-11-30')]).toEqual(['salon']);
    expect([...notComparable([run('2025-10-14', LAST)], ...YEAR)]).toEqual(['salon']);
    // several short runs add up
    expect([...notComparable([run('2025-05-01', '2025-05-20'), run('2025-08-01', '2025-08-20')], ...YEAR)]).toEqual(['salon']);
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
