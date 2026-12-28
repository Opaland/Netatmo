// #797 (D142): off-peak ranges that differ in summer (1 April → 31 October) and in winter
// (1 November → 31 March), typed in ⚙ Mon contrat. Fictitious ranges only (never a real contract).
// A35: every reader of the ranges is tested on its total over a year (car charge, solar
// simulator, hours of the water heater, band of the schedules), not on one line.
import { describe, expect, it, vi } from 'vitest';
import { addDays } from './aggregate';
import { addCharge, evPlanOn } from './ev';
import {
  type HcRange,
  type TypedRange,
  FALLBACK_RANGES,
  declaredRangesOn,
  offPeakSentence,
  parseHcRanges,
  periodsText,
  periodsOfTyped,
  rangesOfDay,
  rangesText,
  resolveOffPeak,
  seasonOf,
  shareOn,
  slotShares,
  typedText,
} from './offpeak';
import { simulate } from './solar';

const hm = (h: number, m = 0) => h * 60 + m;
/** Winter: one night range, 22 h → 6 h. */
const WINTER: HcRange[] = [{ from: hm(22), to: hm(6) }];
/** Summer: 1 h → 6 h at night and 12 h → 15 h in the afternoon (8 h too). */
const SUMMER: HcRange[] = [
  { from: hm(1), to: hm(6) },
  { from: hm(12), to: hm(15) },
];
const TYPED: TypedRange[] = [...WINTER.map((r) => ({ ...r, season: 'winter' as const })), ...SUMMER.map((r) => ({ ...r, season: 'summer' as const }))];
/** What the half hours of the radiators show (read): 23 h 30 → 7 h 30. */
const READ: HcRange[] = [{ from: hm(23, 30), to: hm(7, 30) }];
/** The 365 days of 2027: 214 of summer (1 April → 31 October), 151 of winter. */
const Y2027 = Array.from({ length: 365 }, (_, k) => addDays('2027-01-01', k));
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('#797 la saison d’un jour : dates fixes (D142)', () => {
  it('les jours de bascule : 31 mars en hiver, 1er avril en été, 31 octobre en été, 1er novembre en hiver', () => {
    expect(seasonOf('2027-03-31')).toBe('winter');
    expect(seasonOf('2027-04-01')).toBe('summer');
    expect(seasonOf('2027-10-31')).toBe('summer');
    expect(seasonOf('2027-11-01')).toBe('winter');
    expect(seasonOf('2027-01-01')).toBe('winter');
    expect(seasonOf('2027-12-31')).toBe('winter');
    expect(Y2027.filter((d) => seasonOf(d) === 'summer')).toHaveLength(214);
  });

  it('les jours de changement d’heure ne déplacent rien : 28 mars 2027 en hiver, 31 octobre 2027 en été, 48 demi-heures', () => {
    const o = resolveOffPeak(null, TYPED);
    // 28 March 2027 (23 h of clock) is still winter, 31 October 2027 (25 h) is the last summer day
    expect(shareOn(o, '2027-03-28')).toEqual(slotShares(WINTER));
    expect(shareOn(o, '2027-10-31')).toEqual(slotShares(SUMMER));
    for (const d of ['2027-03-28', '2027-10-31']) expect(shareOn(o, d)).toHaveLength(48);
    // the season is read in the text of the day, never through a Date: the same in any time zone
    for (const zone of ['Pacific/Kiritimati', 'America/Los_Angeles', 'Europe/Paris']) {
      vi.stubEnv('TZ', zone);
      expect([seasonOf('2027-04-01'), seasonOf('2027-03-31'), seasonOf('2027-10-31'), seasonOf('2027-11-01')]).toEqual(['summer', 'winter', 'summer', 'winter']);
    }
    vi.unstubAllEnvs();
  });
});

describe('#797 saisie relue : une saison ou aucune', () => {
  it('« summer », « winter » gardées ; vide = toute l’année ; une saison inconnue écarte la plage', () => {
    expect(
      parseHcRanges([
        { from: '01:00', to: '06:00', season: 'summer' },
        { from: '22:00', to: '06:00', season: 'winter', since: '2027-04-01' },
        { from: '12:00', to: '15:00', season: '' },
        { from: '13:00', to: '15:00', season: null },
        { from: '02:00', to: '03:00', season: 'printemps' },
        { from: '02:00', to: '03:00', season: 1 },
        { from: '02:00', to: '03:00', season: ['summer'] },
      ]),
    ).toEqual([
      { from: 60, to: 360, season: 'summer' },
      { from: 1320, to: 360, since: '2027-04-01', season: 'winter' },
      { from: 720, to: 900 },
      { from: 780, to: 900 },
    ]);
  });

  it('sans saison saisie, rien ne change à l’octet près (non-régression)', () => {
    const typed = parseHcRanges([
      { from: '23:10', to: '07:10' },
      { from: '11:40', to: '14:40', since: '2026-07-01' },
    ]);
    // the exact value before #797, written out: no new key, the same order
    expect(JSON.stringify(typed)).toBe('[{"from":1390,"to":430},{"from":700,"to":880,"since":"2026-07-01"}]');
    const o = resolveOffPeak(null, typed);
    expect(Object.keys(o)).toEqual(['ranges', 'share', 'source', 'periods']);
    expect(JSON.stringify(o.periods.map(({ since, ranges }) => ({ since, ranges })))).toBe(
      '[{"since":null,"ranges":[{"from":1390,"to":430}]},{"since":"2026-07-01","ranges":[{"from":700,"to":880}]}]',
    );
    expect(JSON.stringify(periodsOfTyped(typed))).toBe('[{"since":null,"ranges":[{"from":1390,"to":430}]},{"since":"2026-07-01","ranges":[{"from":700,"to":880}]}]');
    const dated = periodsText([
      { since: null, ranges: [{ from: 1390, to: 430 }] },
      { since: '2026-07-01', ranges: [{ from: 700, to: 880 }] },
    ]);
    expect(dated).toContain('depuis le 1er juillet 2026 ; avant le 1er juillet 2026, ');
    expect(offPeakSentence(o)).toBe(`Heures creuses saisies dans Paramètres → Contrat et prix : ${dated}`);
    expect(typedText(typed)).toBe(dated);
    // every day of both seasons with the ranges in force that day, as before
    expect(shareOn(o, '2026-05-01')).toEqual(slotShares([{ from: 1390, to: 430 }]));
    expect(shareOn(o, '2026-12-01')).toEqual(slotShares([{ from: 700, to: 880 }]));
    // read ranges win over typed ones without a season, in summer too
    const read = resolveOffPeak(READ, typed);
    expect(Object.keys(read)).toEqual(['ranges', 'share', 'source', 'periods']);
    for (const d of ['2027-01-15', '2027-07-15']) expect(rangesOfDay(read, d)).toEqual(READ);
  });
});

describe('#797 chaque jour avec les plages de sa saison', () => {
  it('saisies seules : l’hiver jusqu’au 31 mars, l’été du 1er avril au 31 octobre', () => {
    const o = resolveOffPeak(null, TYPED);
    expect(o.source).toBe('saisies');
    expect(rangesOfDay(o, '2027-03-31')).toEqual(WINTER);
    expect(rangesOfDay(o, '2027-04-01')).toEqual(SUMMER);
    expect(rangesOfDay(o, '2027-10-31')).toEqual(SUMMER);
    expect(rangesOfDay(o, '2027-11-01')).toEqual(WINTER);
    expect(shareOn(o, '2027-04-01')).toEqual(slotShares(SUMMER));
    expect(shareOn(o, '2027-11-01')).toEqual(slotShares(WINTER));
  });

  it('une plage sans saison vaut toute l’année, à côté d’une plage d’été seulement', () => {
    const night = { from: hm(23), to: hm(5) };
    const noon = { from: hm(12), to: hm(14) };
    const o = resolveOffPeak(null, [night, { ...noon, season: 'summer' }]);
    expect(rangesOfDay(o, '2027-01-10')).toEqual([night]);
    expect(rangesOfDay(o, '2027-07-10')).toEqual([noon, night]);
  });

  it('les plages d’une saison saisie passent avant les relevés, cette saison-là seulement', () => {
    // summer typed only: the radiators are off in summer, the half hours read tell nothing then
    const o = resolveOffPeak(READ, SUMMER.map((r) => ({ ...r, season: 'summer' as const })));
    expect(o.source).toBe('releves');
    expect(rangesOfDay(o, '2027-07-10')).toEqual(SUMMER);
    expect(rangesOfDay(o, '2027-01-10')).toEqual(READ);
    // both seasons typed: both win
    const both = resolveOffPeak(READ, TYPED);
    expect(rangesOfDay(both, '2027-01-10')).toEqual(WINTER);
    expect(rangesOfDay(both, '2027-07-10')).toEqual(SUMMER);
  });

  it('« à compter du » : les plages par saison ne valent qu’à partir de leur jour ; une saisie sans saison plus récente rend la main aux relevés', () => {
    const typed: TypedRange[] = [
      ...SUMMER.map((r) => ({ ...r, season: 'summer' as const, since: '2027-04-01' })),
      { from: hm(0), to: hm(8), since: '2028-01-01' },
    ];
    const o = resolveOffPeak(READ, typed);
    expect(rangesOfDay(o, '2026-07-10')).toEqual(READ);
    expect(rangesOfDay(o, '2027-07-10')).toEqual(SUMMER);
    expect(rangesOfDay(o, '2027-12-10')).toEqual(READ);
    expect(rangesOfDay(o, '2028-07-10')).toEqual(READ);
    // without half hours read, the typed ranges of the day
    const alone = resolveOffPeak(null, typed);
    expect(rangesOfDay(alone, '2027-07-10')).toEqual(SUMMER);
    expect(rangesOfDay(alone, '2028-07-10')).toEqual([{ from: hm(0), to: hm(8) }]);
    expect(rangesOfDay(alone, '2028-12-10')).toEqual([{ from: hm(0), to: hm(8) }]);
  });

  it('sans relevé : une plage d’hiver seulement, saisie plus tard, ne change pas l’été', () => {
    const all = { from: hm(22), to: hm(6) };
    const o = resolveOffPeak(null, [all, { from: hm(23), to: hm(7), season: 'winter', since: '2027-11-01' }]);
    expect(rangesOfDay(o, '2028-07-10')).toEqual([all]);
    expect(rangesOfDay(o, '2028-01-10')).toEqual([{ from: hm(23), to: hm(7) }]);
    expect(rangesOfDay(o, '2027-10-31')).toEqual([all]);
  });

  it('une saison sans plage saisie ni relevé prend celles de l’autre saison, plutôt qu’aucune heure creuse', () => {
    const o = resolveOffPeak(null, SUMMER.map((r) => ({ ...r, season: 'summer' as const })));
    expect(rangesOfDay(o, '2027-01-10')).toEqual(SUMMER);
    expect(rangesOfDay(o, '2027-07-10')).toEqual(SUMMER);
    expect(FALLBACK_RANGES).toHaveLength(1);
  });
});

describe('#797 chaque lecteur des plages, sur le total d’une année (A35)', () => {
  const o = resolveOffPeak(null, TYPED);
  const at = (i: number, wh: number) => new Array<number>(48).fill(0).map((_, j) => (j === i ? wh : 0));

  it('la recharge : 1 kWh à midi chaque jour, en heures creuses les 214 jours d’été, pleines les 151 d’hiver', () => {
    const splits = Y2027.map((day) => ({ day, hc: 0, hp: 0 }));
    const charged = addCharge(splits, evPlanOn({ kwhWeek: 7, powerKw: 2, startHour: 12 }, o)!);
    expect(sum(charged.map((x) => x.hc))).toBeCloseTo(214);
    expect(sum(charged.map((x) => x.hp))).toBeCloseTo(151);
    expect(sum(charged.map((x) => x.hc + x.hp))).toBeCloseTo(365);
    expect(charged.find((x) => x.day === '2027-03-31')!.hc).toBeCloseTo(0);
    expect(charged.find((x) => x.day === '2027-04-01')!.hc).toBeCloseTo(1);
    expect(charged.find((x) => x.day === '2027-10-31')!.hc).toBeCloseTo(1);
    expect(charged.find((x) => x.day === '2027-11-01')!.hc).toBeCloseTo(0);
    // the same with half hours read in winter and summer ranges typed
    const mixed = addCharge(splits, evPlanOn({ kwhWeek: 7, powerKw: 2, startHour: 12 }, resolveOffPeak(READ, SUMMER.map((r) => ({ ...r, season: 'summer' as const }))))!);
    expect(sum(mixed.map((x) => x.hc))).toBeCloseTo(214);
  });

  it('le simulateur solaire : 1 kWh autoconsommé à midi, au prix creux l’été, plein l’hiver', () => {
    const a = { priceHp: 0.25, priceHc: 0.2, feedIn: 0, costPerKwc: 0, batteryCostPerKwh: 0, batteryEfficiency: 0.9 };
    const days = Y2027.map((day) => ({ day, wh: at(24, 1000), prod: at(24, 1000), shiftable: 0, rebuilt: false }));
    const sim = simulate({ days }, { kwc: 1, pilotKw: 0, scenario: { pilot: false, battery: 0 }, a, offPeak: (d) => shareOn(o, d) });
    expect(sim.saving).toBeCloseTo(214 * 0.2 + 151 * 0.25);
  });

  it('les heures du chauffe-eau : 8 h par jour dans les deux saisons, soit 2 920 h sur l’année', () => {
    const hours = Y2027.map((d) => sum(shareOn(o, d)) / 2);
    expect(Math.min(...hours)).toBeCloseTo(8);
    expect(Math.max(...hours)).toBeCloseTo(8);
    expect(sum(hours)).toBeCloseTo(2920);
  });

  it('les plannings et la bande d’une pièce : les plages saisies pour la saison du jour, sinon rien (les relevés)', () => {
    expect(declaredRangesOn(TYPED, '2027-04-01')).toEqual(SUMMER);
    expect(declaredRangesOn(TYPED, '2027-03-31')).toEqual(WINTER);
    const summerOnly = SUMMER.map((r) => ({ ...r, season: 'summer' as const, since: '2027-04-01' }));
    expect(declaredRangesOn(summerOnly, '2027-07-10')).toEqual(SUMMER);
    expect(declaredRangesOn(summerOnly, '2027-01-10')).toBeNull();
    expect(declaredRangesOn(summerOnly, '2026-07-10')).toBeNull();
    expect(declaredRangesOn([{ from: 0, to: 60 }], '2027-07-10')).toBeNull();
    expect(declaredRangesOn([], '2027-07-10')).toBeNull();
    // a later range without a season hands the days back to the half hours
    expect(declaredRangesOn([...summerOnly, { from: 0, to: 480, since: '2028-01-01' }], '2028-07-10')).toBeNull();
    // the 365 days: one answer per day, the season's
    expect(Y2027.filter((d) => declaredRangesOn(TYPED, d) === null)).toEqual([]);
    expect(Y2027.filter((d) => JSON.stringify(declaredRangesOn(TYPED, d)) === JSON.stringify(SUMMER))).toHaveLength(214);
  });
});

describe('#797 dit en mots', () => {
  const [w, su, r] = [rangesText(WINTER), rangesText(SUMMER), rangesText(READ)];

  it('saisies pour les deux saisons', () => {
    expect(su).toContain(', ');
    expect(offPeakSentence(resolveOffPeak(null, TYPED))).toBe(
      `Heures creuses selon la saison. Du 1er avril au 31 octobre, saisies dans Paramètres → Contrat et prix : ${su}. Du 1er novembre au 31 mars, saisies dans Paramètres → Contrat et prix : ${w}`,
    );
  });

  it('l’été saisi, l’hiver lu dans les relevés', () => {
    expect(offPeakSentence(resolveOffPeak(READ, SUMMER.map((x) => ({ ...x, season: 'summer' as const }))))).toBe(
      `Heures creuses selon la saison. Du 1er avril au 31 octobre, saisies dans Paramètres → Contrat et prix : ${su}. Du 1er novembre au 31 mars, lues dans vos relevés : ${r}`,
    );
  });

  it('la liste de ce qui est saisi nomme la saison de chaque plage et son jour', () => {
    expect(typedText(TYPED)).toBe(`${w} (hiver), ${rangesText([SUMMER[0]])} (été), ${rangesText([SUMMER[1]])} (été)`);
    const night = { from: hm(23), to: hm(5) };
    const noon = { from: hm(12), to: hm(14) };
    expect(typedText([night, { ...noon, season: 'summer', since: '2027-04-01' }])).toBe(`${rangesText([night])} ; à compter du 1er avril 2027 : ${rangesText([noon])} (été)`);
  });
});
