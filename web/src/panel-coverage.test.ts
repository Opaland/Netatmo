// #349 « couverture de mesure »: which noted circuits an Intuis reading measures, and the share of
// the meter the measured rooms make. Fictitious circuits and consumption only.
import { describe, expect, it } from 'vitest';
import { addDays, type DayRecord } from './aggregate';
import { parsePanel } from './panel';
import { coverageOf } from './panel-coverage';

const rooms = [
  { id: 'r-salon', name: 'Salon', category: 'heating' as const },
  { id: 'r-bureau', name: 'Bureau', category: 'heating' as const },
  { id: 'r-ce', name: 'Chauffe-eau', category: 'water_heater' as const },
];
const panel = parsePanel({
  boards: [
    {
      name: 'A',
      rows: [
        {
          breakers: [
            { label: 'Lumière', amps: 10, use: 'eclairage' },
            { label: 'Radiateur salon', amps: 16, use: 'radiateur', room: 'r-salon' },
            { label: 'Sans calibre', use: 'prises' },
            { label: 'Plaques', amps: 32, use: 'cuisson', room: 'r-salon' },
            { label: 'Ballon', amps: 20, use: 'chauffe-eau', room: 'r-ce' },
            { label: 'Radiateur bureau', amps: 16, use: 'radiateur', room: 'r-bureau' },
            { label: 'Sèche-serviettes', amps: 16, use: 'seche-serviettes', room: 'r-salon' },
            { label: 'Radiateur ailleurs', amps: 16, use: 'radiateur' },
          ],
        },
      ],
    },
  ],
});
const LAST = '2026-03-31';
const days = Array.from({ length: 365 }, (_, i) => addDays(LAST, i - 364));
const linky = new Map(days.map((d) => [d, 10]));
const rec = (room: string, kwh: number, of = days): DayRecord[] => of.map((day) => ({ day, room, kwh, cat: room === 'r-ce' ? 'water_heater' : 'heating' }));
const run = (records: DayRecord[], meter = linky, estimated = new Set<string>()) => coverageOf({ panel, rooms, records, linky: meter, estimated })!;

describe('#349: the measured circuits', () => {
  it('lists the circuits an Intuis room measures, then the others by rating, unrated last', () => {
    const c = run([...rec('r-salon', 2), ...rec('r-ce', 3)]);
    expect(c.measured.map((m) => [m.label, m.room])).toEqual([
      ['Radiateur salon', 'Salon'],
      ['Ballon', 'Chauffe-eau'],
    ]);
    expect(c.unmeasured.map((m) => m.label)).toEqual(['Plaques', 'Radiateur bureau', 'Sèche-serviettes', 'Radiateur ailleurs', 'Lumière', 'Sans calibre']);
    // a room linked but never read over the year is not « measured »
    expect(c.unmeasured.find((m) => m.label === 'Radiateur bureau')!.silent).toBe('Bureau');
    expect(c.unmeasured[0].silent).toBe('');
  });
  it('is null without a breaker', () => expect(coverageOf({ panel: null, rooms, records: [], linky, estimated: new Set() })).toBeNull());
});

describe('#349: the share of the meter', () => {
  it('counts each measured room once, on the days all of them and the meter were read', () => {
    const salon = rec('r-salon', 2, days.slice(10));
    const meter = new Map([...linky].filter(([d]) => d !== days[20]));
    const c = run([...salon, ...rec('r-ce', 3)], meter, new Set([`r-ce|${days[30]}`]));
    expect(c.share).toEqual({ from: days[0], to: LAST, total: 365, days: 353, kwh: 353 * 5, linky: 3530 });
  });
  it('looks at the last 12 months of the meter only', () => {
    const old = addDays(LAST, -400);
    const c = run([...rec('r-salon', 2), ...rec('r-salon', 999, [old])], new Map([...linky, [old, 999]]));
    expect(c.share).toMatchObject({ days: 365, kwh: 730, linky: 3650 });
  });
  it('gives no number without a basis', () => {
    expect(run(rec('r-salon', 2), new Map()).share).toBe('no-meter');
    expect(run([]).share).toBe('nothing');
    expect(run(rec('r-salon', 2, days.slice(0, 100))).share).toBe('short');
    expect(run(rec('r-salon', 11)).share).toBe('incoherent');
  });
});
