// #638: « à climat égal » — the change of heating per degree day between two periods — is one
// rule (perDjuChange, ratioChange in aggregate.ts, beside pctChange), not six hand-written ratios with five guards
// (AGENTS.md §5). And the window around a marker is one rule too (markerWindow, works.ts).
import { type DayRecord, MIN_DJU_SPAN, addDays, onWeather, perDjuChange, ratioChange } from './aggregate';
import vector from './__fixtures__/climat-egal.json';
import { unmeasuredReasons } from './room-offline';
import { describe, expect, it } from 'vitest';
import { markerWindow } from './works';
import { type Weather, atColdOf, climateMonthly, verdict } from './analysis';
import { lostRoomDays } from './room-offline';

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
  readFileSync: (u: URL, enc: 'utf8') => string;
  readdirSync: (u: URL) => string[];
};
const src = new URL('./', import.meta.url);

/** The source files of the app (tests left out), with their text. */
function sources(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ['', 'views/'])
    for (const f of readdirSync(new URL(dir, src)))
      if (f.endsWith('.ts') && !f.endsWith('.test.ts')) out.push([dir + f, readFileSync(new URL(dir + f, src), 'utf8')]);
  return out;
}

describe('onWeather, la règle du collecteur (#841)', () => {
  it.each(vector.heat_on_weather)('$name', (c) => {
    const records = Object.entries(c.kwh as Record<string, number>).map(([day, kwh]) => ({ day, kwh }));
    const kept = onWeather(records, new Set(c.weather_days)).filter((r) => r.day >= c.from && r.day <= c.to);
    expect(kept.reduce((s, r) => s + r.kwh, 0)).toBe(c.expected);
  });

  // Revue du 25/12: same weather and same heating every day, some days without a temperature
  const room = (from: string, to: string): DayRecord[] => {
    const out: DayRecord[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ day: d, room: 'a', cat: 'heating', kwh: 10 });
    return out;
  };
  const records = [...room('2024-01-01', '2024-01-31'), ...room('2025-01-01', '2025-01-31')];
  const weather = (without: string[] = []): Weather => {
    const w: Weather = new Map();
    for (const r of records) if (!without.includes(r.day)) w.set(r.day, [0, 10, 5]);
    return w;
  };
  const nine = (year: string) => Array.from({ length: 9 }, (_, i) => `${year}-01-${String(i + 10)}`);

  it.each([
    ['avant', nine('2024')],
    ['pendant', nine('2025')],
  ])('verdict : 9 jours sans température %s ne changent rien', (_n, without) => {
    const v = verdict(records, '2025-01-01', '2025-01-31', weather(without), '2024-01-01')!;
    expect(v.climate).toBe(true);
    expect(v.pct).toBeCloseTo(0, 9);
    expect(v.expected).toBeCloseTo(310, 9);
  });

  it.each([
    ['avant', nine('2024')],
    ['pendant', nine('2025')],
  ])('hiver contre hiver : 9 jours sans température %s ne changent rien', (_n, without) => {
    const got = atColdOf(records, weather(without), ['2025-01-01', '2025-01-31'], ['2024-01-01', '2024-01-31']);
    expect(got).toBeCloseTo(310, 9);
  });

  // #1000: 10 kWh and 13 degree days every day, 15 days lost: nothing changed
  it('mois par mois : des jours perdus ne sont pas une économie, trop peu de jours ne disent rien', () => {
    const lost = (n: number) => records.filter((r) => !(r.day >= '2025-01-10' && r.day < addDays('2025-01-10', n)));
    const of = (rs: DayRecord[], stopped: { room: string; from: string }[] = []) => climateMonthly(rs, weather(), '2025-02-10', lostRoomDays(rs, '2025-02-10', stopped)).get(2025)![0];
    const full = of(records)!;
    expect(of(lost(15))).toBeCloseTo(full, 9);
    expect(of(records.filter((r) => r.day < '2025-01-01' || r.day <= '2025-01-04'))).toBeNull();
    // switched off on purpose on 17 January: its silence is a real 0, the cold of these days counts
    const off = records.filter((r) => r.day < '2025-01-17' || r.day >= '2025-02-01');
    expect(of(off, [{ room: records[0].room, from: '2025-01-17' }])!).toBeLessThan(full * 0.6);
  });
  it('#1033 : une seule pièce ou le chauffe-eau perd des jours, le mois ne baisse pas', () => {
    const w: Weather = new Map();
    const home: DayRecord[] = [];
    for (let d = '2024-01-01'; d <= '2025-01-31'; d = addDays(d, 1)) {
      const t = Number(d.slice(8)) % 2 ? 0 : 10; // cold every other day
      w.set(d, [t - 5, t + 5, t]);
      for (const [room, cat] of [['a', 'heating'], ['b', 'heating'], ['eau', 'water_heater']] as const) home.push({ day: d, room, cat, kwh: cat === 'heating' ? (18 - t) / 2 : 4 });
    }
    const of = (rs: DayRecord[]) => climateMonthly(rs, w, '2025-01-31', lostRoomDays(rs, '2025-01-31')).get(2025)![0]!;
    const full = of(home);
    const without = (room: string, from: string) => home.filter((r) => !(r.room === room && r.day >= from && r.day <= '2025-01-24'));
    expect(of(without('b', '2025-01-10'))).toBeCloseTo(full, 6);
    expect(of(without('eau', '2025-01-10'))).toBeCloseTo(full, 6);
    expect(of(without('b', '2025-01-10').filter((r) => !(r.day >= '2025-01-08' && r.day <= '2025-01-14')))).toBeCloseTo(full, 6); // and a cut of the whole home
    expect(of(without('b', '2025-01-01').filter((r) => !(r.room === 'b' && r.day > '2025-01-05')))).toBeLessThan(full * 0.8); // under a week: as measured
  });
  it('un chauffe-eau relevé depuis peu : ses jours suivis seulement, rien d’estimé sous sept jours', () => {
    const w: Weather = new Map();
    for (let d = '2024-10-01'; d <= '2025-01-31'; d = addDays(d, 1)) w.set(d, [0, 10, 5]);
    const water = (f: string, t: string) => room(f, t).map((r) => ({ ...r, room: 'eau', cat: 'water_heater' as const, kwh: 6 }));
    const heat = room('2024-10-01', '2025-01-31');
    const nov = (rs: DayRecord[]) => climateMonthly([...heat, ...rs], w, '2025-01-31', lostRoomDays([...heat, ...rs], '2025-01-31')).get(2024)![10]!;
    const alone = nov([]);
    expect(nov([...water('2024-11-30', '2025-01-31')]) - alone).toBeCloseTo(6, 6);
    expect(nov([...water('2024-11-11', '2024-11-14'), ...water('2024-11-25', '2025-01-31')]) - alone).toBeCloseTo(180, 6);
  });
  it('mois par mois : des jours sans température ne gonflent pas le mois corrigé', () => {
    const full = climateMonthly(records, weather(), '2025-01-31');
    const holes = climateMonthly(records, weather(nine('2024')), '2025-01-31');
    expect(holes.get(2024)![0]).toBeCloseTo(full.get(2024)![0]!, 9);
  });

  it('mois par mois : le mois en cours ne compte pas les degrés-jours au-delà du dernier relevé', () => {
    // the collection writes the weather up to today, the readings stop the day before (or earlier
    // when the heating API is down): same cold and same heating every day, so the corrected month
    // is the measured one, whatever the days of weather ahead of the readings
    const rec: DayRecord[] = [...room('2024-12-01', '2024-12-31'), ...room('2025-12-01', '2025-12-03')];
    const w: Weather = new Map();
    for (let d = '2024-12-01'; d <= '2024-12-31'; d = addDays(d, 1)) w.set(d, [0, 10, 5]);
    for (let d = '2025-12-01'; d <= '2025-12-03'; d = addDays(d, 1)) w.set(d, [0, 10, 5]);
    expect(climateMonthly(rec, w, '2025-12-03').get(2025)![11]).toBeCloseTo(30, 9);
    for (let d = '2025-12-04'; d <= '2025-12-06'; d = addDays(d, 1)) w.set(d, [0, 10, 5]);
    expect(climateMonthly(rec, w, '2025-12-03').get(2025)![11]).toBeCloseTo(30, 9);
  });

  it('mois par mois : une archive commencée le 15 ne donne pas une économie au premier mois', () => {
    const w: Weather = new Map();
    for (let d = '2024-11-01'; d <= '2025-11-30'; d = addDays(d, 1)) w.set(d, [0, 10, 5]);
    const both = (f: string, t: string) => [...room(f, t), ...room(f, t).map((r) => ({ ...r, room: 'eau', cat: 'water_heater' as const }))];
    const got = climateMonthly([...both('2024-11-15', '2024-11-30'), ...both('2025-11-01', '2025-11-30')], w, '2025-11-30');
    expect(got.get(2024)![10]).toBeCloseTo(got.get(2025)![10]!, 9);
  });

  it('chaque écran qui divise par des degrés-jours passe par onWeather ou compare jour à jour', () => {
    const calls = sources().filter(([f, text]) => f !== 'aggregate.ts' && /perDjuChange\(/.test(text));
    // week.ts refuses a span with a missing day, goal.ts adds the days in pairs that have both
    expect(calls.filter(([, text]) => !text.includes('onWeather(')).map(([f]) => f).sort()).toEqual(['goal.ts', 'week.ts']);
  });
});

describe('à climat égal et écart en % : une seule règle (#638, #677)', () => {
  it('aucun rapport « a / b − 1 » écrit à la main (ratioChange, perDjuChange)', () => {
    // `(x / y - 1) * 100`, whatever x and y are (a ratio of ratios included)
    const handWritten = /\/[^;\n]*-\s*1\)\s*\*\s*100/;
    const found = sources()
      .filter(([, text]) => handWritten.test(text))
      .map(([f]) => f);
    expect(found).toEqual([]);
  });

  // Revue du 25/12: a heating per degree day written by hand escaped the two guards above. Every
  // division by a degree-day total is listed here, each one keeping the days with a temperature
  // only (aggregate.ts, dju.ts yearCold, works.ts `side` skips the others). A guard of names: a
  // total called otherwise escapes it.
  const byDju = /[^\s()]+\)* \/ (?:\w+[.!]+)*(?:dju|\w*Dju|deg|\w*Deg|dj|da|db)\b(?!\.length)/g;
  it.skipIf(sources().some(([, text]) => text.includes('stryMutAct_')))('aucune division par des degrés-jours écrite à la main ailleurs', () => {
    const found = sources().flatMap(([f, text]) =>
      text
        .split('\n')
        .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
        .flatMap((l) => (l.replace(/\s\/\/ .*$/, '').match(byDju) ?? []).map((m) => `${f}: ${m}`)),
    );
    expect(found.sort()).toEqual([
      'aggregate.ts: before / beforeDju',
      'aggregate.ts: now / nowDju',
      'aggregate.ts: weather)) / dju', // kwhPerDju
      'analysis.ts: nm) / dj', // climateMonthly: hw, the days with a temperature
      'dju.ts: heat / deg',
      'lower.ts: kwh / deg', // lowerDays keeps the days with a temperature only
      'lower.ts: nKwh / nDeg',
      'works.ts: 1000) / deg',
    ].sort());
  });

  // #677: the other way to write a change in %, `((a - b) / b) * 100`, is pctChange's own rule:
  // nowhere else. Whatever a and b are, as long as the denominator is the number subtracted.
  // #649 n° 3: the 100 before or after, or none (a share compared with a threshold).
  const handWrittenChange = /\([^()]+?\s-\s*([\w.]+)\s*\)\s*(?:\*\s*100\s*)?\)?\s*\/\s*\1(?![\w.(])/g;
  it('la garde voit « ((a − b) / b) * 100 », et pas une largeur ni une part', () => {
    const seen = (code: string) => (code.match(handWrittenChange) ?? []).length;
    expect(seen('pct: ((now - ref) / ref) * 100,')).toBe(1);
    expect(seen('signedPct(((w.now - w.ref) / w.ref) * 100)')).toBe(1);
    expect(seen('signedPct(((end - opts.start) / opts.start) * 100)')).toBe(1);
    expect(seen('const p = ((actual - expected)/expected)*100;')).toBe(1);
    expect(seen('pct = (100 * (total - before)) / before;')).toBe(1);
    expect(seen('pct = ((total - before) * 100) / before;')).toBe(1);
    expect(seen('if ((now - ref) / ref > 0.1)')).toBe(1);
    expect(seen('width:${pctW(((b - a) / 24) * 100)}')).toBe(0); // a width in % of a day
    expect(seen('nf0.format((sum(yr, "heating") / Math.max(tot, 1)) * 100)')).toBe(0); // a share
    expect(seen('((Number(d.slice(8, 10)) - 1) / n) * 100')).toBe(0); // a position
    expect(seen('((a - b) / c) * 100')).toBe(0); // not a change: the denominator is not b
    expect(seen('(a - b) / b2')).toBe(0);
  });

  // Revue de fin de v3.0: in the sandbox of `npm run mutation`, Stryker rewrites aggregate.ts with
  // its own markers (stryMutAct_…), so pctChange's text is no longer there and this guard of the
  // SOURCE failed the dry run: the whole mutation measure stopped before its first mutant. The
  // guard reads text, it kills no mutant; it is skipped there, and only there (the files carry
  // Stryker's markers). Every other run (vitest, the gate, the CI) reads the real sources.
  const mutating = sources().some(([, text]) => text.includes('stryMutAct_'));
  it.skipIf(mutating)('aucun « ((a − b) / b) * 100 » écrit à la main hors de pctChange', () => {
    const found = sources().flatMap(([f, text]) => (text.match(handWrittenChange) ?? []).map((m) => `${f}: ${m}`));
    expect(found).toEqual(['aggregate.ts: (now - before) / before']);
    const rule = /export function pctChange\(now: number, before: number\): number \| null \{\n\s*return before > 0 \? \(\(now - before\) \/ before\) \* 100 : null;/;
    expect(sources().find(([f]) => f === 'aggregate.ts')?.[1]).toMatch(rule);
  });

  it('aucune fenêtre « marker ± windowDays » recopiée hors de markerWindow', () => {
    const copied = /addDays\(marker,\s*-\w+\)\s*</;
    expect(sources().filter(([, text]) => copied.test(text)).map(([f]) => f)).toEqual([]);
  });

  it('plus aucune fonction exportée ne s’appelle windowDays (deux règles sans rapport)', () => {
    expect(sources().filter(([, text]) => /export function windowDays\b/.test(text)).map(([f]) => f)).toEqual([]);
  });
});

describe('perDjuChange', () => {
  it('le chauffage par degré-jour, après sur avant, en %', () => {
    // 1 000 kWh for 100 DJU against 1 000 kWh for 125 DJU: 10 against 8 kWh per DJU, +25 %
    expect(perDjuChange(1000, 100, 1000, 125)).toBeCloseTo(25, 10);
    expect(perDjuChange(800, 100, 1000, 100)).toBeCloseTo(-20, 10);
  });

  it('rien quand l’avant n’a aucun kWh de chauffage : jamais « +∞ % » ni « NaN % »', () => {
    expect(perDjuChange(500, 900, 0, 900)).toBeNull();
    expect(perDjuChange(0, 900, 0, 900)).toBeNull();
  });

  it('rien sous le seuil de degrés-jours, de chaque côté, borne comprise', () => {
    expect(perDjuChange(500, MIN_DJU_SPAN, 500, 900)).toBeNull();
    expect(perDjuChange(500, 900, 500, MIN_DJU_SPAN)).toBeNull();
    expect(perDjuChange(500, MIN_DJU_SPAN + 1, 500, MIN_DJU_SPAN + 1)).toBeCloseTo(0, 10);
    // a month (Questions types) passes its own threshold
    expect(perDjuChange(50, 6, 50, 6, 5)).toBeCloseTo(0, 10);
    expect(perDjuChange(50, 5, 50, 6, 5)).toBeNull();
  });

  it('ratioChange : null d’un côté ou dénominateur nul, rien', () => {
    expect(ratioChange(12, 10)).toBeCloseTo(20, 10);
    expect(ratioChange(null, 10)).toBeNull();
    expect(ratioChange(12, null)).toBeNull();
    expect(ratioChange(12, 0)).toBeNull();
    expect(ratioChange(0, 10)).toBeCloseTo(-100, 10);
  });
});

describe('markerWindow', () => {
  it('n jours de chaque côté, le jour du repère compte après, bornés aux données', () => {
    expect(markerWindow('2025-06-01', '2020-01-01', '2030-12-31', 10)).toEqual({
      before: ['2025-05-22', '2025-05-31'],
      after: ['2025-06-01', '2025-06-10'],
    });
    expect(markerWindow('2025-06-01', '2025-05-28', '2025-06-03', 10)).toEqual({
      before: ['2025-05-28', '2025-05-31'],
      after: ['2025-06-01', '2025-06-03'],
    });
  });
});

// #722: the review of a season or a year (collector/review.py) writes « à climat égal » with the
// collector's copy of these rules; both sides read the same cases (tests/test_bilan.py, AGENTS.md §5).
describe('à climat égal : les mêmes cas que le collecteur (#722)', () => {
  it('le seuil des degrés-jours est le même', () => {
    expect(vector.min_dju_span).toBe(MIN_DJU_SPAN);
  });

  it.each(vector.per_dju_change.map((c) => [c.name, c] as const))('perDjuChange : %s', (_n, c) => {
    const got = perDjuChange(c.now, c.now_dju, c.before, c.before_dju, 'min_dju' in c ? c.min_dju : undefined);
    if (c.expected === null) expect(got).toBeNull();
    else expect(got).toBeCloseTo(c.expected, 5);
  });

  it.each(vector.unmeasured.map((c) => [c.name, c] as const))('unmeasuredReasons : %s', (_n, c) => {
    const records: DayRecord[] = Object.entries(c.days as unknown as Record<string, string[]>).flatMap(([room, days]) => days.map((day) => ({ day, room, cat: 'heating' as const, kwh: 1 })));
    const got = unmeasuredReasons(records, c.from, c.to, c.prev_from, c.prev_to, new Set(c.keep));
    expect(Object.fromEntries(got)).toEqual(c.expected);
  });
});
