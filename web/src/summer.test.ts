// #1197: « Pièces trop chaudes l'été », the computation (made-up series only).
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import type { Day30 } from './room30';
import { type Hours, type Source, dawnGap, gapText, heatOf, hottest, radiatorHours, type RoomSummer, roomSummer as anySummer, sameDays, stationHours, summerOf } from './summer';

const pad = (h: number) => String(h).padStart(2, '0');
/** Whole days at one temperature by day (6 h to 22 h) and one by night; `skip`: hours not read. */
function flat(from: string, count: number, day: number, night = day, skip: (h: number) => boolean = () => false): Hours {
  const out: Hours = new Map();
  for (let i = 0; i < count; i++) for (let h = 0; h < 24; h++) if (!skip(h)) out.set(`${addDays(from, i)}T${pad(h)}`, h >= 6 && h < 22 ? day : night);
  return out;
}
const join = (...m: Hours[]): Hours => new Map(m.flatMap((x) => [...x]));
const station = (hours: Hours): Source => ({ kind: 'station', hours });
const radiator = (hours: Hours): Source => ({ kind: 'radiator', hours });
const none = () => null;
const roomSummer = (...a: Parameters<typeof anySummer>) => anySummer(...a) as RoomSummer;
const S26 = summerOf('2026-11-08');

describe('gapText: the end-of-night gap', () => {
  it('#1241: says when it rests on one night', () => {
    expect(gapText({ mean: 4, nights: 1 })).toContain('une seule nuit');
    expect(gapText({ mean: 4, nights: 12 })).not.toContain('nuit');
    expect(gapText(null)).toBe('—');
  });
});

describe('summerOf: which summer the page shows', () => {
  it('the running summer stops at the last day of the data', () => {
    expect(summerOf('2026-07-20')).toEqual({ year: 2026, from: '2026-06-01', to: '2026-07-20', running: true });
    expect(summerOf('2026-06-01').running).toBe(true);
    expect(summerOf('2026-09-15').running).toBe(true);
  });
  it('out of summer, the last one finished', () => {
    expect(summerOf('2026-09-16')).toEqual({ year: 2026, from: '2026-06-01', to: '2026-09-15', running: false });
    expect(summerOf('2026-05-31')).toMatchObject({ year: 2025, running: false });
    expect(summerOf('2027-01-01')).toMatchObject({ year: 2026, to: '2026-09-15' });
  });
});

describe('heatOf: hours above the thresholds', () => {
  it('28 °C by day (6 h to 22 h) and 26 °C by night, strictly above', () => {
    const at = (day: number, night: number) => {
      const h = heatOf(flat('2026-07-01', 1, day, night), S26.from, S26.to);
      return [h.day, h.night];
    };
    expect(at(28, 26)).toEqual([0, 0]);
    expect(at(28.1, 26.1)).toEqual([16, 8]);
    expect(at(27, 27)).toEqual([0, 8]); // 27 °C is too hot at night only
  });

  it('a day without a reading is not a cool day: it is not counted at all', () => {
    const h = heatOf(join(flat('2026-07-01', 2, 30), flat('2026-07-05', 1, 20)), S26.from, S26.to);
    expect([...h.days.keys()]).toEqual(['2026-07-01', '2026-07-02', '2026-07-05']);
    expect(h.days.get('2026-07-05')).toEqual({ day: 0, night: 0 });
    expect(h.days.has('2026-07-03')).toBe(false);
  });

  it('missing hours: under 18 the day is set apart, but its highest reading is kept', () => {
    const h = heatOf(join(flat('2026-07-01', 1, 30, 20, (x) => x >= 18), flat('2026-07-02', 1, 33, 20, (x) => x >= 17)), S26.from, S26.to);
    expect([...h.days.keys()]).toEqual(['2026-07-01']); // 18 hours read
    expect(h).toMatchObject({ day: 12, night: 0, partial: new Set(['2026-07-02']), max: { t: 33, at: '2026-07-02T06' } });
  });

  it('only the days of the summer', () => {
    const h = heatOf(join(flat('2026-05-31', 1, 35), flat('2026-09-15', 2, 31)), S26.from, S26.to);
    expect(h.days.size).toBe(1);
    expect(h.max?.t).toBe(31);
  });

  it('the clock changes: 23 hours in spring, two hours under one key in autumn', () => {
    const spring = heatOf(flat('2026-03-29', 1, 29, 27, (h) => h === 2), '2026-03-29', '2026-03-29');
    expect(spring).toMatchObject({ day: 16, night: 7, partial: new Set() });
    const autumn = heatOf(flat('2026-10-25', 1, 29, 27), '2026-10-25', '2026-10-25');
    expect(autumn).toMatchObject({ day: 16, night: 8, partial: new Set() });
  });
});

describe('sameDays: against the previous summer', () => {
  it('only the dates counted in both summers', () => {
    const now = heatOf(flat('2026-07-01', 10, 30, 27), S26.from, S26.to);
    const before = heatOf(flat('2025-07-08', 10, 29, 20), '2025-06-01', '2025-09-15');
    expect(sameDays(now, before)).toEqual({ days: 3, now: { day: 48, night: 24 }, before: { day: 48, night: 0 } });
  });
  it('no date in common: no comparison, never « 0 h last year »', () => {
    expect(sameDays(heatOf(flat('2026-07-01', 3, 30), S26.from, S26.to), heatOf(new Map(), '2025-06-01', '2025-09-15'))).toBeNull();
  });
});

describe('dawnGap: what the end of the night leaves', () => {
  it('the mean of 4 h and 5 h less outdoors, on the nights both were read', () => {
    // 3 h is not the end of the night, and May is not the summer
    const room = join(flat('2026-05-20', 1, 40), flat('2026-07-01', 2, 30, 27), flat('2026-07-03', 1, 30, 27, (h) => h === 5), new Map([['2026-07-01T03', 40]]));
    const out = (d: string) => ({ '2026-05-20': 0, '2026-07-01': 20, '2026-07-02': 23, '2026-07-03': 10 })[d] ?? null;
    expect(dawnGap(room, out, S26.from, S26.to)).toEqual({ mean: 5.5, nights: 2 });
    expect(dawnGap(room, none, S26.from, S26.to)).toBeNull();
  });
});

describe('the readings', () => {
  it('station: an hour without a temperature is absent', () => {
    const h = stationHours(new Map([['m0', new Map([['2026-07-01T10', [30, 50, null]], ['2026-07-01T11', [null, 50, null]]])]]) as never, 'm0');
    expect([...h]).toEqual([['2026-07-01T10', 30]]);
    expect(stationHours(null, 'm0').size).toBe(0);
  });
  it('radiator: the half hours read, averaged; a day without temperature gives nothing', () => {
    const t = new Array<number | null>(48).fill(null);
    [t[20], t[21], t[22]] = [29, 30, 31];
    const days = new Map<string, Day30>([['2026-07-01', [0, null, t, null]], ['2026-07-02', [0, null, null, null]], ['2025-01-01', [0, null, 19, null]]]);
    expect([...radiatorHours(days, '2025-06-01')]).toEqual([['2026-07-01T10', 29.5], ['2026-07-01T11', 31]]);
  });
});

describe('roomSummer: a room with several sensors', () => {
  it('one sensor only, the one that read the most days; the station when equal', () => {
    const [st, rad] = [station(flat('2026-07-01', 5, 30)), radiator(flat('2026-07-01', 5, 35))];
    expect(roomSummer([[st, rad]], none, S26)).toMatchObject({ kinds: ['station'], heat: { max: { t: 30 } } });
    const late = station(flat('2026-09-01', 2, 30));
    const r = roomSummer([[late, rad]], none, S26)!;
    expect(r.kinds).toEqual(['radiator']);
    expect(r.heat.days.size).toBe(5); // never the two added up
  });

  it('#1241: compared by the other sensor that has the most days in both summers', () => {
    const st = station(flat('2026-07-01', 10, 30));
    const one = radiator(join(flat('2026-07-01', 2, 29), flat('2025-07-01', 1, 20)));
    const four = radiator(join(flat('2026-07-01', 4, 29), flat('2025-07-01', 4, 20)));
    expect(roomSummer([[st, one, four]], none, S26)).toMatchObject({ comparedKind: 'radiator', compared: { days: 4 } });
  });

  it('the previous summer from the same sensor, never one against the other', () => {
    const st = station(flat('2026-07-01', 5, 30));
    expect(roomSummer([[st]], none, S26)!.compared).toBeNull();
    // the radiator knows both summers: it makes the comparison alone, and it is said
    const rad = radiator(join(flat('2026-07-01', 4, 29), flat('2025-07-01', 4, 20)));
    expect(roomSummer([[st, rad]], none, S26)).toMatchObject({ kinds: ['station'], comparedKind: 'radiator', compared: { days: 4, now: { day: 64 }, before: { day: 0 } } });
  });

  it('nothing read this summer: no line, even when the previous one was', () => {
    expect(roomSummer([[station(flat('2025-07-01', 5, 30))]], none, S26)).toEqual({ unread: 'silent', hot: null, max: null });
    expect(roomSummer([[]], none, S26)).toEqual({ unread: 'silent', hot: null, max: null });
  });

  it('grouped bedrooms: the hottest one, on the hours all were read; a silent one is counted', () => {
    const [a, b] = [flat('2026-07-01', 3, 30, 20), flat('2026-07-02', 3, 20, 27)];
    expect(hottest([a, b]).size).toBe(48);
    const r = roomSummer([[station(a)], [radiator(b)], []], none, S26)!;
    expect(r.heat).toMatchObject({ day: 32, night: 16 });
    expect(r).toMatchObject({ kinds: ['station', 'radiator'], silent: 1 });
    expect(r.heat.days.size).toBe(2);
    // no comparison borrowed from one bedroom's other sensor for the whole group
    const other = radiator(join(flat('2026-07-02', 1, 20), flat('2025-07-02', 1, 20)));
    expect(roomSummer([[station(a), other], [radiator(b)]], none, S26)!.compared).toBeNull();
  });

  it('grouped bedrooms: one read far less than the others is left out and counted, its peak kept', () => {
    const long = station(flat('2026-06-01', 107, 30, 20));
    const r = roomSummer([[long], [radiator(flat('2026-07-20', 1, 35, 20))]], none, S26);
    expect(r).toMatchObject({ sparse: 1, silent: 0, kinds: ['station'], heat: { day: 107 * 16, night: 0, max: { t: 35, at: '2026-07-20T06' } } });
    // half the days is enough to stay in the group, one less is not
    const other = (n: number) => roomSummer([[station(flat('2026-06-01', 10, 30, 20))], [station(flat('2026-06-01', n, 20))]], none, S26);
    expect(other(5)).toMatchObject({ sparse: 0, heat: { day: 80 } });
    expect(other(5).heat.partial.size).toBe(5); // the days one bedroom alone was read: not counted, not « no reading »
    expect(other(4)).toMatchObject({ sparse: 1, heat: { day: 160 } });
  });

  it('grouped bedrooms: the hot hours of the ones left out are kept, those of the hottest', () => {
    const group = (...b: Hours[]) => roomSummer([[station(flat('2026-06-01', 107, 22))], ...b.map((x) => [station(x)])], none, S26);
    expect(group(flat('2026-07-01', 50, 30), flat('2026-07-01', 40, 30), flat('2026-07-01', 45, 20))).toMatchObject({ sparse: 3, aside: { hours: 1200, days: 50 }, heat: { day: 0, night: 0 } });
    expect(group(flat('2026-07-01', 50, 20)).aside).toBeNull();
    expect(group(flat('2026-06-01', 107, 30)).aside).toBeNull(); // in the group: nothing left out
  });

  it('grouped bedrooms: one hardly read the previous summer is left out of both sides of the comparison', () => {
    const a = station(join(flat('2026-07-01', 10, 22), flat('2025-07-01', 10, 22)));
    const b = (n: number) => station(join(flat('2026-07-01', 10, 30), flat('2025-07-01', n, 30)));
    expect(roomSummer([[a], [b(4)]], none, S26)).toMatchObject({ heat: { day: 160 }, comparedRooms: 1, compared: { days: 10, now: { day: 0 }, before: { day: 0 } } });
    expect(roomSummer([[a], [b(5)]], none, S26)).toMatchObject({ comparedRooms: 2, compared: { days: 5, now: { day: 80 }, before: { day: 80 } } });
  });

  it('grouped bedrooms never read on the same dates: not « without a reading »', () => {
    expect(roomSummer([[station(flat('2026-06-01', 20, 30))], [station(flat('2026-07-01', 20, 20))]], none, S26)).toEqual({ unread: 'apart', hot: { t: 30, at: '2026-06-01T00' }, max: { t: 30, at: '2026-06-01T00' } });
  });

  it('only incomplete days: said apart, with the highest reading above its threshold', () => {
    const at = (day: number, night: number) => roomSummer([[station(flat('2026-07-20', 1, day, night, (h) => h > 10))]], none, S26);
    expect(at(35, 20)).toEqual({ unread: 'partial', hot: { t: 35, at: '2026-07-20T06' }, max: { t: 35, at: '2026-07-20T06' } });
    expect(at(28, 27)).toEqual({ unread: 'partial', hot: { t: 27, at: '2026-07-20T00' }, max: { t: 28, at: '2026-07-20T06' } }); // 28 °C by day is not too hot
    expect(at(28, 26)).toEqual({ unread: 'partial', hot: null, max: { t: 28, at: '2026-07-20T06' } });
  });

  it('the running summer is compared up to the same date', () => {
    const s = summerOf('2026-07-03');
    const h = join(flat('2026-07-01', 3, 30), flat('2025-07-01', 30, 30));
    expect(roomSummer([[station(h)]], none, s)!.compared).toMatchObject({ days: 3, now: { day: 48 }, before: { day: 48 } });
  });
});
