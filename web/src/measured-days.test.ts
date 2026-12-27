import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, total } from './aggregate';
import { type Weather, climateChange, verdict } from './analysis';
import { referenceUnmeasured } from './room-offline';
import { heatVerdict } from './home';
import { commonDays, pairedYears } from './measured-days';
import { lostText } from './periods';
import { type QuestionInput, answer } from './questions';

const run = (room: string, from: string, to: string, kwh: number, cat: DayRecord['cat'] = 'heating'): DayRecord[] => {
  const out: DayRecord[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ day: d, room, cat, kwh });
  return out;
};
const cold = (from: string, to: string, t = 6): Weather => {
  const w: Weather = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) w.set(d, [t - 2, t + 2, t]);
  return w;
};
const within = (d: string, a: string, b: string) => d >= a && d <= b;
const YEARS = [...run('a', '2024-01-01', '2026-12-31', 10), ...run('b', '2024-01-01', '2026-12-31', 5), ...run('w', '2024-01-01', '2026-12-31', 3, 'water_heater')];
const W = cold('2024-01-01', '2026-12-31');

describe('D172: a lost day is not a saving', () => {
  it('days lost this year: not expected either, and counted', () => {
    const holed = YEARS.filter((r) => !within(r.day, '2026-11-08', '2026-11-19'));
    for (const w of [W, null]) {
      const v = verdict(holed, '2026-11-01', '2026-11-30', w)!;
      expect(v.pct).toBeCloseTo(0, 6);
      expect(v.lost).toBe(12);
      expect(v.expected).toBeCloseTo(18 * 18, 6);
    }
  });
  it('days lost in a reference year: the reference is not lowered', () => {
    const holed = YEARS.filter((r) => !within(r.day, '2025-11-01', '2025-11-14'));
    for (const w of [W, null]) expect(verdict(holed, '2026-11-01', '2026-11-30', w)!.pct).toBeCloseTo(0, 6);
  });
  it('one room lost for two weeks of twelve months: kept, on its days', () => {
    const holed = YEARS.filter((r) => !(r.room === 'a' && within(r.day, '2025-01-05', '2025-01-18')));
    const v = verdict(holed, '2025-12-01', '2026-11-30', W)!;
    expect(v.pct).toBeCloseTo(0, 6);
    expect(v.lost).toBe(0);
  });
  it('a room switched off on purpose: its silence is a real fall, from that day only', () => {
    const off = YEARS.filter((r) => !(r.room === 'b' && r.day >= '2026-01-01'));
    expect(verdict(off, '2026-11-01', '2026-11-30', W, undefined, new Map([['b', '2026-01-01']]))!.pct).toBeCloseTo((13 / 18 - 1) * 100, 6);
    expect(verdict(off, '2026-11-01', '2026-11-30', W)!.pct).toBeCloseTo(0, 6);
  });
  it('days lost for the whole home: a room switched off expects nothing of them either', () => {
    const off = YEARS.filter((r) => !(r.room === 'b' && r.day >= '2026-01-01'));
    const since = new Map([['b', '2026-01-01']]);
    for (const last of ['2026-11-01', '2026-11-10', '2026-11-20']) {
      const holed = off.filter((r) => !within(r.day, '2026-11-02', last));
      expect(verdict(holed, '2026-11-01', '2026-11-30', W, undefined, since)!.pct).toBeCloseTo((13 / 18 - 1) * 100, 6);
    }
  });
  it('with nearly nothing read, no verdict; early in the month, one day lost does not take it away', () => {
    const one = YEARS.filter((r) => r.day < '2026-11-01' || r.day === '2026-11-30');
    expect(verdict(one, '2026-11-01', '2026-11-30', W)).toBeNull();
    expect(verdict(YEARS.filter((r) => r.day !== '2026-11-02'), '2026-11-01', '2026-11-04', W)!.lost).toBe(1);
  });
  it('a reference year nothing was read is no reference: no room is left out for it', () => {
    const holed = YEARS.filter((r) => !within(r.day, '2024-11-01', '2024-11-30'));
    expect(referenceUnmeasured(holed, '2026-11-01', '2026-11-30').size).toBe(0);
    expect(verdict(holed, '2026-11-01', '2026-11-30', W)!.pct).toBeCloseTo(0, 6);
  });
  it('« à climat égal »: the cold of the days lost is not counted either', () => {
    const holed = YEARS.filter((r) => !within(r.day, '2026-11-08', '2026-11-19'));
    const c = climateChange(holed, W, '2026-11-01', '2026-11-30')!;
    expect(c.change).toBeCloseTo(0, 6);
    expect([c.kept, c.total]).toEqual([18, 30]);
  });
  it('a reference read on less than half of its days does not stand for a room; with none left, no verdict', () => {
    const few = YEARS.filter((r) => r.day >= '2026-01-01' || within(r.day, '2025-11-01', '2025-11-14'));
    expect(verdict(few, '2026-11-01', '2026-11-30', null, '2025-01-01')).toBeNull();
    const half = YEARS.filter((r) => r.day >= '2026-01-01' || within(r.day, '2025-11-01', '2025-11-15'));
    expect(verdict(half, '2026-11-01', '2026-11-30', null, '2025-01-01')!.pct).toBeCloseTo(0, 6);
  });
  it('a bedroom lost inside the group of the household view counts as in the raw rooms', () => {
    const holed = YEARS.filter((r) => !(r.room === 'b' && within(r.day, '2026-11-01', '2026-11-05')));
    const byDay = new Map<string, DayRecord[]>();
    for (const r of holed.filter((x) => x.room !== 'w')) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
    const grouped: DayRecord[] = [...holed.filter((x) => x.room === 'w'), ...[...byDay].map(([day, parts]) => ({ day, room: 'g', cat: 'heating' as const, kwh: parts.reduce((s, p) => s + p.kwh, 0), parts }))];
    expect(verdict(grouped, '2026-11-01', '2026-11-30', W)!.pct).toBeCloseTo(verdict(holed, '2026-11-01', '2026-11-30', W)!.pct, 9);
  });
  it('the stove’s wood is known every day: it is no reading, and hides no lost day', () => {
    const holed = YEARS.filter((r) => !within(r.day, '2026-11-08', '2026-11-19'));
    const daily = new Map<string, [number, number]>();
    for (let d = '2024-01-01'; d <= '2026-12-31'; d = addDays(d, 1)) if (d.slice(8) !== '20') daily.set(d, [4, 1]);
    const h = heatVerdict(holed, '2026-11-01', '2026-11-30', W, null, daily);
    expect(h.v!.pct).toBeCloseTo(0, 6);
    expect(h.v!.lost).toBe(12);
  });
  it('says what the figures cover', () => {
    expect(lostText(12, 30)).toBe('sur 18 jours relevés (12 jours perdus)');
    expect(lostText(0, 30)).toBe('');
  });
});

describe('two years on the days read on both sides', () => {
  it('pairedYears: room by room, a leap day compared with 28 February', () => {
    const holed = YEARS.filter((r) => !(r.room === 'a' && within(r.day, '2025-11-01', '2025-11-10')));
    const p = pairedYears(holed, '2026-11-01', '2026-11-30');
    expect(total(p, '2026-11-01', '2026-11-30')).toBe(20 * 10 + 30 * 8);
    expect(total(p, '2025-11-01', '2025-11-30')).toBe(20 * 10 + 30 * 8);
    const leap = [...run('a', '2027-02-01', '2027-02-28', 1), ...run('a', '2028-02-01', '2028-02-29', 1)];
    expect(pairedYears(leap, '2028-02-01', '2028-02-29')).toHaveLength(57);
  });
  it('commonDays: whole days; a room read half the time or less goes, not the days', () => {
    const holed = YEARS.filter((r) => !(r.room === 'a' && within(r.day, '2025-11-01', '2025-11-15')) && !(r.room === 'b' && r.day === '2026-11-20') && r.day !== '2025-11-30');
    const c = commonDays(holed, '2026-11-01', '2026-11-30');
    expect([...c.out]).toEqual(['a']);
    expect([c.kept, c.total]).toEqual([28, 30]);
    expect([...c.skip].sort()).toEqual(['2025-11-20', '2025-11-30', '2026-11-20', '2026-11-30']);
  });
});

describe('« Pourquoi ce mois a-t-il coûté plus ? » with days lost a year earlier', () => {
  const since = YEARS.filter((r) => r.day >= '2025-02-18'); // eleven days of February 2025
  const input = (extra: Partial<QuestionInput> = {}): QuestionInput => ({ records: since, weather: W, lastDay: '2026-12-31', cost: null, roomName: (id) => id, ...extra });
  it('February against eleven days: on those eleven days, no cause made up', () => {
    const t = answer('why', '2026-02', input()).lines;
    expect(t[0]).toBe('Comparé sur les 11 jours relevés les deux années, sur 28.');
    expect(t[1]).toContain('198 kWh, contre 198 kWh');
    expect(t.join(' ')).not.toMatch(/vient surtout/);
    expect(t.join(' ')).toContain('Au total, à peu près autant que l’an dernier.');
  });
  it('under a week on both sides: says it cannot', () => {
    expect(answer('why', '2026-02', input({ records: since.filter((r) => r.day >= '2025-02-24') })).ok).toBe(false);
  });
  it('the room question compares the same days', () => {
    expect(answer('room', '2026-02', input()).lines[0]).toBe('Aucune pièce n’a augmenté par rapport à février 2025.');
  });
  it('the price of the kWh is named when it makes the gap', () => {
    const cost = (_f: string, to: string, recs: DayRecord[]) => total(recs, _f, to) * (to < '2026-01-01' ? 0.2 : 0.25);
    const t = answer('why', '2026-11', input({ cost, priceChange: () => 27 })).lines;
    expect(t.join(' ')).toContain('Dont le prix du kWh : +27 €');
    expect(t).toContain('L’écart vient surtout du prix du kWh.');
    // a cheaper kWh on average (more off-peak hours) with no price moved: no price named
    expect(answer('why', '2026-11', input({ cost, priceChange: () => 0 })).lines.join(' ')).not.toMatch(/prix du kWh/);
  });
  it('a radiator switched off on purpose makes the gap: named, not the « usages »', () => {
    const off = YEARS.filter((r) => !(r.room === 'b' && r.day >= '2026-01-01'));
    const t = answer('why', '2026-11', input({ records: off, stopped: new Set(['b']), stoppedSince: new Map([['b', '2026-01-01']]) })).lines.join(' ');
    expect(t).toContain('L’écart vient surtout d’un radiateur arrêté volontairement : b (−150 kWh).');
    expect(t).toContain('a évolué de 0 %, hors b.');
  });
  it('one day read out of thirty: neither « normal » nor « room » concludes', () => {
    const one = YEARS.filter((r) => r.day < '2026-11-01' || r.day === '2026-11-30');
    for (const q of ['why', 'normal', 'room'] as const) {
      const a = answer(q, '2026-11', input({ records: one, lastDay: '2026-11-30' }));
      expect([q, a.ok]).toEqual([q, false]);
      expect(a.lines[0]).toMatch(/trop peu de jours relevés/);
    }
  });
  it('« normal » says the days of a room without reading, and that the wood is not there', () => {
    const holed = YEARS.filter((r) => !(r.room === 'b' && within(r.day, '2026-11-01', '2026-11-04')));
    const t = answer('normal', '2026-11', input({ records: holed, wood: true })).lines.join(' ');
    expect(t).toContain('b : 4 jours sans relevé, ni comptés ni attendus.');
    expect(t).toContain('Électricité seule : le bois du poêle');
  });
});
