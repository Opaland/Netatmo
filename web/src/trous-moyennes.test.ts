// A day, an hour or a series that is missing is said, never averaged in as 0 nor left out without a word.
import { describe, expect, it } from 'vitest';
import type { DayRecord } from './aggregate';
import { dayProfile, weekHourGrid } from './analysis';
import { absenceSaving } from './away';
import { absentDays, savedWhen, summarizeAbsence } from './habits';
import { researchDocument } from './research';
import { pmaxSectionHtml } from './report-sections';
import { daysSummary, rankSummary, slopeSummary, summarize } from './summary';

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

describe('« Journée type » sur quelques jours seulement (le 3 du mois)', () => {
  // Monday 2 to Wednesday 4 November 2026: 2 kWh at 7 h each day
  const hourly = new Map([['a', new Map(['2026-11-02', '2026-11-03', '2026-11-04'].flatMap((d) => Array.from({ length: 24 }, (_, h) => [`${d}T${String(h).padStart(2, '0')}`, h === 7 ? 2 : 0] as [string, number])))]]);
  it('la courbe est la moyenne des jours relevés, pas de sept dont quatre à zéro', () => {
    expect(dayProfile(hourly, new Set(['a']), '2026-11-01', '2026-11-04')[7]).toBe(2);
  });
  it('un jour de la semaine sans relevé n’a pas de valeur', () => {
    const g = weekHourGrid(hourly, null, '2026-11-01', '2026-11-04');
    expect(g.map((row) => row[7])).toEqual([2, 2, 2, null, null, null, null]);
  });
  it('aucune heure relevée : aucune courbe', () => {
    expect(dayProfile(hourly, new Set(['b']), '2026-11-01', '2026-11-04')).toEqual(new Array(24).fill(null));
  });
});

describe('absences : un jour sans relevé n’est pas une économie', () => {
  const heat = new Map([['2026-01-10', 4], ['2026-01-13', 4]]); // the 11th and 12th lost
  const p = { from: '2026-01-10', to: '2026-01-13' };
  it('l’économie ne compte que les jours relevés', () => {
    const s = absenceSaving(['10', '11', '12', '13'].map((d) => [`2026-01-${d}`, 24]), heat, () => 20)!;
    expect(s).toEqual({ kwh: 32, expected: 40, measured: 8, days: 2 });
    expect(absenceSaving([['2026-01-11', 24]], heat, () => 20)).toBeNull();
  });
  it('la part de l’habituel aussi', () => {
    expect(summarizeAbsence(p, heat, new Map(), () => 20)).toMatchObject({ days: 4, heatDays: 2, heat: 8, heatExpected: 40, heatPct: 20 });
    // a day whose outdoor temperature is unknown has nothing usual to be set against
    expect(summarizeAbsence(p, heat, new Map(), (d) => (d === '2026-01-13' ? null : 20))).toMatchObject({ heat: 8, heatPct: 20 });
  });
  it('une période ajoutée par-dessus une période détectée ne compte pas ses jours deux fois', () => {
    expect(absentDays([{ from: '2026-01-01', to: '2026-01-10' }, { from: '2026-01-03', to: '2026-01-06' }], '2025-09-01', '2026-08-31')).toBe(10);
    expect(absentDays([{ from: '2025-08-30', to: '2025-09-02' }], '2025-09-01', '2026-08-31')).toBe(2);
  });
  it('l’économie des douze absences affichées ne passe pas pour celle de toutes', () => {
    expect(savedWhen(12, 12)).toBe('pendant ces absences');
    expect(savedWhen(12, 15)).toBe('pendant les 12 plus récentes, listées ci-dessous');
  });
});

describe('résumé lu à la place d’un graphique', () => {
  const s = (name: string) => ({ name, data: [1, 2] });
  it('huit séries (six pièces, « Autres pièces », le chauffe-eau) : les deux non détaillées sont nommées', () => {
    const parts = summarize(['oct.', 'nov.'], ['A', 'B', 'C', 'D', 'E', 'F', 'Autres pièces', 'Chauffe-eau'].map(s));
    expect(parts).toHaveLength(7);
    expect(parts[6]).toBe('sans le détail de : Autres pièces et Chauffe-eau');
    expect(summarize(['oct.', 'nov.'], ['A', 'B', 'C', 'D', 'E', 'F'].map(s))).toHaveLength(6);
  });
  it('accorde « autre » et « jour » au singulier', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `P${i}`);
    expect(rankSummary(nine, nine.map((_, i) => i + 1), 'kWh')).toMatch(/, et 1 autre$/);
    expect(rankSummary([...nine, 'x'], [...nine, 'x'].map((_, i) => i + 1), 'kWh')).toMatch(/, et 2 autres$/);
    expect(slopeSummary([{ name: '2026–2027', days: 1, slope: null, unit: '' }])).toBe('2026–2027 : 1 jour');
    expect(plain(daysSummary([['2026-01-01', 12]], (d) => d))).toMatch(/^1 jour, total/);
  });
});

describe('export recherche : une heure à moitié relevée au compteur', () => {
  it('n’est pas écrite comme une heure entière', () => {
    const meta = { home: { id: 'h', name: 'Maison', timezone: 'Europe/Paris' }, rooms: [] };
    const doc = researchDocument(
      { meta, records: [] as DayRecord[], temps: new Map(), weather: null, linky: new Map(), station: null, hourly: null, stationHourly: null, curve: new Map([['2025-01-01T05:00', 500], ['2025-01-01T05:30', 700], ['2025-01-01T06:00', 600]]) },
      { license: 'CC0-1.0', shift: true, zone: null },
    );
    expect(doc.rows.map((r) => [r.time, r.value])).toEqual([[5, 1.2]]);
  });
});

describe('dates du rapport', () => {
  it('« 1er janvier », comme partout ailleurs', () => {
    expect(pmaxSectionHtml({ year: 2025, peak: { max: 6, day: '2025-01-01', kva: 9 }, months: [], daysOver: 0, daysNear: 0 })).toContain('le 1er janvier 2025');
  });
});
