import { describe, expect, it } from 'vitest';
import {
  ofMonth,
  monthLong,
  ofMonthShort,
  agreePlurals,
  dayLong,
  fmtTemp,
  dayShort,
  hour,
  hourMin,
  hourRange,
  localDateTime,
  localDay,
  monthShort,
  periodBounds,
  periodLine,
  plural,
  rangeLabel,
  seasonLabel,
  signedPct,
  usageLabel,
  vsLabel,
} from './glossary';
import { twelveMonths } from './synthese';

describe('glossaire : le jour d’aujourd’hui est le jour local (#299)', () => {
  it('aucune vue ne prend la date du jour en UTC (toISOString), toutes passent par localDay()', async () => {
    const fsName = 'node:fs';
    const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as {
      readFileSync: (u: URL, enc: 'utf8') => string;
      readdirSync: (u: URL) => string[];
    };
    const src = new URL('./', import.meta.url);
    const files = ['', 'views/'].flatMap((d) => readdirSync(new URL(d, src)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => `${d}${f}`));
    // « now » written in UTC: between midnight and 1 or 2 am, it is still yesterday
    const found = files.filter((f) => /new Date\(\)\.toISOString\(\)|new Date\(Date\.now\(\)\)\.toISOString\(\)/.test(readFileSync(new URL(f, src), 'utf8')));
    expect(found).toEqual([]);
  });
});

describe('glossaire : dates et heures (#299)', () => {
  it('écrit « 1er » et les mois en français', () => {
    expect(dayLong('2026-08-01')).toBe('1er août 2026');
    expect(dayLong('2026-11-08')).toBe('8 novembre 2026');
    expect(dayShort('2026-11-01')).toBe('1er nov.');
    expect(dayShort('2026-11-08', true)).toBe('8 nov. 2026');
    expect(monthShort('2026-02')).toBe('févr. 2026');
    expect(rangeLabel('2025-11-09', '2026-11-08')).toBe('du 9 nov. 2025 au 8 nov. 2026');
    expect(rangeLabel('2026-10-10', '2026-11-08')).toBe('du 10 oct. au 8 nov. 2026');
  });
  it('écrit les heures « 19 h », « 19 h 30 », jamais « 19:00 »', () => {
    expect(hour(19)).toBe('19 h');
    expect(hour(24)).toBe('0 h');
    expect(hourMin('19:30')).toBe('19 h 30');
    expect(hourMin('07:00')).toBe('7 h');
    expect(hourMin(4, 5)).toBe('4 h 05');
    expect(hourRange(22, 7)).toBe('22 h – 7 h');
  });
  it('saisons avec tiret demi-cadratin, jour local', () => {
    expect(seasonLabel(2025)).toBe('2025–2026');
    expect(localDay(new Date(2026, 10, 9, 0, 30))).toBe('2026-11-09');
    expect(localDateTime('not a date')).toBe('not a date');
    expect(localDateTime(new Date(2026, 10, 9, 13, 5).toISOString())).toBe('9 novembre 2026 à 13 h 05');
  });
});

describe('périodes standard avec leurs bornes (§ 7.1, #299)', () => {
  const last = '2026-11-08';
  it('bornes', () => {
    expect(periodBounds('12m', last)).toEqual(['2025-11-09', last]);
    // across a 29 February, the days the cards count (twelveMonths), not one less
    for (const d of [last, '2028-02-29', '2028-12-31', '2029-02-27', '2029-02-28']) expect(periodBounds('12m', d)).toEqual(twelveMonths(d));
    expect(periodLine('12m', '2028-12-31')).toBe('12 mois (1er janv. – 31 déc. 2028)');
    expect(periodBounds('30j', last)).toEqual(['2026-10-10', last]);
    expect(periodBounds('saison', last)).toEqual(['2026-09-01', last]);
    expect(periodBounds('hiver', last)).toEqual(['2026-11-01', last]);
    expect(periodBounds('hiver', '2026-07-01')).toEqual(['2025-11-01', '2026-03-31']);
  });
  it('libellés', () => {
    expect(periodLine('mois', last)).toBe('novembre 2026 (au 8)');
    expect(periodLine('annee', last)).toBe('2026 (au 8 nov.)');
    expect(periodLine('12m', last)).toBe('12 mois (9 nov. 2025 – 8 nov. 2026)');
    expect(periodLine('30j', last)).toBe('30 jours (10 oct. – 8 nov. 2026)');
    expect(periodLine('saison', last)).toBe('saison 2026–2027 (sept. – août, au 8 nov.)');
    expect(periodLine('hiver', '2026-07-01')).toBe('hiver 2025–2026 (nov. – mars)');
  });
});

describe('glossaire : nombres et comparaisons (#315)', () => {
  it('#389 : l’unité ne se sépare jamais de son nombre (espace insécable)', () => {
    expect(fmtTemp(19.94)).toBe('19,9 °C');
    expect(signedPct(-16)).toBe('−16 %');
  });
  it('pourcentages signés', () => {
    expect(signedPct(-16.4)).toBe('−16 %');
    expect(signedPct(2.6)).toBe('+3 %');
    expect(signedPct(-0.2)).toBe('0 %');
  });
  it('dit toujours à quoi on se compare', () => {
    expect(vsLabel('2026-11-01', '2026-11-08')).toBe('vs nov. 2025 au 8');
    expect(vsLabel('2026-10-01', '2026-10-31')).toBe('vs oct. 2025');
    expect(vsLabel('2026-01-01', '2026-11-08')).toBe('vs 2025 à date');
    expect(vsLabel('2025-01-01', '2025-12-31')).toBe('vs 2024');
    expect(vsLabel('2025-11-09', '2026-11-08')).toBe('vs les 12 mois précédents');
    expect(vsLabel('2026-10-10', '2026-11-08')).toBe("vs la même période l'an dernier");
  });
});

describe('glossaire : usage et pluriels (#406)', () => {
  it("l'usage s'appelle « Eau chaude » partout, l'appareil « Chauffe-eau » ailleurs", () => {
    expect(usageLabel('heating')).toBe('Chauffage');
    expect(usageLabel('water_heater')).toBe('Eau chaude');
  });
  it('accorde un nombre et son nom (pluriel à partir de 2)', () => {
    expect(plural(0, 'jour')).toBe('0 jour');
    expect(plural(1, 'jour')).toBe('1 jour');
    expect(plural(2, 'jour')).toBe('2 jours');
    expect(plural(3, 'travail', 'travaux')).toBe('3 travaux');
  });
  it('accorde les notes du collecteur écrites « module(s) » (données d’avant la v1.7)', () => {
    expect(agreePlurals('pile faible : 1 module(s)')).toBe('pile faible : 1 module');
    expect(agreePlurals('8 modules, 2 module(s) injoignable(s), 0 mise(s) à jour de firmware détectée(s), passerelle redémarrée 0 fois (7 j)')).toBe(
      '8 modules, 2 modules injoignables, 0 mise à jour de firmware détectée, passerelle redémarrée 0 fois (7 j)',
    );
    expect(agreePlurals("1 prise(s) sans compteur d'énergie : non exploitable(s) sans hub")).toBe("1 prise sans compteur d'énergie : non exploitable sans hub");
    expect(agreePlurals('12 345 relevé(s)')).toBe('12 345 relevés');
    expect(agreePlurals('relevé(s) manquant(s)')).toBe('relevés manquants');
    expect(agreePlurals('161 relevés sur 168 heures (7 derniers jours)')).toBe('161 relevés sur 168 heures (7 derniers jours)');
  });
});

describe('ofMonth : « de » élidé devant une voyelle (revue du 17/12)', () => {
  it('écrit « d’avril », « d’août », « d’octobre » et « de novembre »', () => {
    expect(ofMonth('2026-04')).toBe('d’avril 2026');
    expect(ofMonth('2026-08')).toBe('d’août 2026');
    expect(ofMonth('2026-10')).toBe('d’octobre 2026');
    expect(ofMonth('2026-11')).toBe('de novembre 2026');
    expect(ofMonth('2026-01')).toBe('de janvier 2026');
  });
});

describe('#1077: the elided « de » before a month, everywhere', () => {
  it('ofMonth and ofMonthShort, the twelve months', () => {
    const vowel = [4, 8, 10];
    for (let m = 1; m <= 12; m++) {
      const ym = `2026-${String(m).padStart(2, '0')}`;
      const de = vowel.includes(m) ? 'd’' : 'de ';
      expect(ofMonth(ym)).toBe(`${de}${monthLong(ym)}`);
      expect(ofMonthShort(ym)).toBe(`${de}${monthShort(ym)}`);
    }
  });
  it('no view writes « de » itself before a month name', () => {
    const views = import.meta.glob('./views/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(views).length).toBeGreaterThan(20);
    const bare = Object.entries(views).flatMap(([file, src]) => (src.match(/\bde \$\{(esc\()?month(Long|Short)\(/g) ?? []).map((m) => `${file}: ${m}`));
    expect(bare).toEqual([]);
  });
});
