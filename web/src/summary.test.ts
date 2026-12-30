import { describe, expect, it } from 'vitest';
import { bucketLabel } from './aggregate';
import { rangeLabel } from './glossary';
import { changeSummary, chartSentence, daysSummary, gridSummary, rankSummary, slopeSummary } from './summary';

// #305: every type of chart has a sentence with figures for a screen reader.
const sp = (s: string) => s.replace(/[\u202f\u00a0]/g, ' ');

describe('résumés par type de graphique (#305)', () => {
  it('classement des pièces, du plus au moins', () => {
    expect(sp(rankSummary(['Bureau', 'Salon', 'Cuisine'], [432, 1263, null], 'kWh'))).toBe('du plus au moins : Salon 1 263 kWh, Bureau 432 kWh');
    expect(rankSummary([], [], 'kWh')).toBe('pas de donnée');
  });
  it('évolution : départ, arrivée, plus forte hausse et baisse', () => {
    const s = sp(changeSummary({ label: '2025', value: 6265 }, { label: '2026', value: 5273 }, [
      { name: 'Salon', delta: -310 },
      { name: 'Bureau', delta: 12 },
    ]));
    expect(s).toContain('de 6 265 kWh (2025) à 5 273 kWh (2026)');
    expect(s).toContain('plus forte baisse : Salon −310 kWh');
    expect(s).toContain('plus forte hausse : Bureau +12 kWh');
  });
  it('chauffage selon le froid : jours et kWh par degré, sans le mot « pente » (#386)', () => {
    expect(slopeSummary([{ name: '2025–2026', days: 228, slope: -2.33, unit: 'kWh de plus par °C de froid' }])).toBe('2025–2026 : 228 jours, 2,3 kWh de plus par °C de froid');
  });
  it('calendrier : total, moyenne et jour le plus consommateur', () => {
    const s = daysSummary(
      [
        ['2026-01-01', 40],
        ['2026-01-02', 20],
      ],
      (d) => d,
    );
    expect(s).toBe('2 jours, total 60 kWh, moyenne 30 kWh par jour ; jour le plus consommateur : 2026-01-01 (40 kWh)');
  });
  it('carte de chaleur : pointe et creux', () => {
    expect(gridSummary(['0 h', '1 h'], ['Lun'], [[0, 0, 0.4], [1, 0, 0.1]], 'kWh')).toBe('pointe : Lun 0 h (0,4 kWh) ; creux : Lun 1 h (0,1 kWh)');
  });
});

describe('phrase d’un graphique (#746)', () => {
  it('un seul point final, même quand le dernier mot est abrégé (« nov. »)', () => {
    expect(chartSentence('Consommation par mois', ['déc. 2025', 'nov. 2026'], ['Chauffage : total 12 kWh, maximum 3 kWh (nov. 2026)'])).toBe(
      'Consommation par mois, de déc. 2025 à nov. 2026. Chauffage : total 12 kWh, maximum 3 kWh (nov. 2026).',
    );
    expect(chartSentence('Cumul', ['janv.', 'nov.'], ['2026 : 812 kWh au 8 nov.'])).toBe('Cumul, de janv. à nov. 2026 : 812 kWh au 8 nov.');
    expect(chartSentence('Vide', [], [])).toBe('Vide, de — à —.');
  });
  // #865 L6: Usages by day, open windows, cold rooms, probes: « de 1 nov. 2026 à 8 nov. 2026 »
  it('des jours ou des semaines en étiquettes se disent « du … au … », les mois, années et heures « de … à … »', () => {
    const said = (from: string, to: string) => chartSentence('G', [from, 'x', to], []);
    expect(said(bucketLabel('2026-11-01', 'day'), bucketLabel('2026-11-08', 'day'))).toBe('G, du 1er nov. 2026 au 8 nov. 2026.');
    expect(said('1er août', '31 août')).toBe('G, du 1er août au 31 août.');
    expect(said('sem. du 3 nov. 2025', bucketLabel('2026-11-02', 'week'))).toBe('G, de la sem. du 3 nov. 2025 à la sem. du 2 nov. 2026.');
    expect(said('oct. 2025', 'sept. 2026')).toBe('G, d’oct. 2025 à sept. 2026.');
    expect(said('2024', '2026')).toBe('G, de 2024 à 2026.');
    expect(said('12 mois', '24 mois')).toBe('G, de 12 mois à 24 mois.');
    expect(said('0 h', '23 h')).toBe('G, de 0 h à 23 h.');
    expect(said('00:00', '23:30')).toBe('G, de 00:00 à 23:30.');
  });
  it('#782 : une période de jours se dit par la règle des périodes (« du 1er nov. au 8 nov. 2026 »)', () => {
    expect(chartSentence('Salon', ['1er nov.', '8 nov.'], ['Mesurée : moyenne 19 °C'], rangeLabel('2026-11-01', '2026-11-08'))).toBe(
      'Salon, du 1er nov. au 8 nov. 2026. Mesurée : moyenne 19 °C.',
    );
  });
});
