import { describe, expect, it } from 'vitest';
import { insightTitle, firstSentence, iaBudgetLine, iaBudgetState, loadVotes, pseudonymLegend, saveVote, usageLine, usefulRate } from './insight';

describe('firstSentence (#314: the row of the monthly analysis in Outils)', () => {
  it('skips the title and the markdown marks', () => {
    expect(firstSentence('## Novembre 2026\n\n**Un mois plus sobre** que l’an dernier. Le salon a moins chauffé.')).toBe('Un mois plus sobre que l’an dernier.');
    expect(firstSentence('- [Lien](x) court')).toBe('Lien court');
    expect(firstSentence('')).toBe('');
  });
  it('cuts between two words', () => {
    expect(firstSentence('Le chauffage a baissé alors que le mois a été froid.', 36)).toBe('Le chauffage a baissé alors que le…');
    expect(firstSentence('Le salon a consommé 1 234 kWh ce mois.', 25)).toBe('Le salon a consommé…');
  });
  it('cuts a long sentence', () => {
    const s = firstSentence('a'.repeat(200), 20);
    expect(s).toHaveLength(20);
    expect(s.endsWith('…')).toBe(true);
  });
});

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('S-5.8 usefulness votes and cost', () => {
  it('keeps one vote per analysed month on the device, a second click withdraws it', () => {
    const s = memory();
    saveVote('2026-08', 'up', s);
    saveVote('2026-09', 'down', s);
    saveVote('2026-10', 'up', s);
    expect(loadVotes(s)).toEqual({ '2026-08': 'up', '2026-09': 'down', '2026-10': 'up' });
    saveVote('2026-09', null, s);
    expect(loadVotes(s)).toEqual({ '2026-08': 'up', '2026-10': 'up' });
    expect(loadVotes({ getItem: () => '{"x":"up","2026-01":"maybe"}' })).toEqual({});
    expect(loadVotes({ getItem: () => 'not json' })).toEqual({});
    expect(loadVotes(null)).toEqual({});
  });

  it('rates the analyses of the last 3 months (ADR-5)', () => {
    const votes = { '2026-07': 'up', '2026-08': 'up', '2026-09': 'down', '2026-10': 'up' } as const;
    expect(usefulRate(votes, '2026-11-09')).toEqual({ useful: 2, rated: 3, months: ['2026-08', '2026-09', '2026-10'] });
    expect(usefulRate(votes, '2027-01-02')).toMatchObject({ useful: 1, rated: 1, months: ['2026-10', '2026-11', '2026-12'] });
  });

  it('shows model, tokens and estimated cost', () => {
    const line = usageLine('claude-opus-5-5', {
      requests: 2,
      input_tokens: 2000,
      output_tokens: 1000,
      cost_usd: 0.028,
      cost_eur: 0.0244,
      served_by: ['claude-opus-5-5'],
    });
    expect(line).toBe(
      'Modèle claude-opus-5-5 · 2 requêtes · 3 000 jetons (2 000 en entrée, 1 000 en sortie) · coût estimé 0,024 € (0,028 $ au tarif public)',
    );
    expect(usageLine('claude-opus-5-5', undefined)).toContain('non mesurés');
  });
});

describe('S-5.7 pseudonym legend', () => {
  it('lists rooms first, then sensors', () => {
    expect(pseudonymLegend({ 'Capteur A': 'Chambre', 'Pièce B': 'Cuisine', 'Pièce AA': 'Cave', 'Pièce A': 'Salon' })).toEqual([
      ['Pièce A', 'Salon'],
      ['Pièce B', 'Cuisine'],
      ['Pièce AA', 'Cave'],
      ['Capteur A', 'Chambre'],
    ]);
  });
});

describe('#729 budget of the calls to Claude (meta.ia_budget)', () => {
  const now = new Date(Date.UTC(2026, 11, 3, 4, 30));
  const ledger = {
    months: { '2026-11': { calls: 30, cost_usd: 1.9 }, '2026-12': { calls: 4, cost_usd: 0.4234 } },
    days: { '2026-12-02': { calls: 9 }, '2026-12-03': { calls: 3 } },
    limits: { day_calls: 20, month_usd: 2 },
    alerts: [],
  };
  it('says the spending of the current month (UTC) against its cap, and the calls of the day', () => {
    const s = iaBudgetState(ledger, now)!;
    expect(s).toEqual({ spent: 0.4234, cap: 2, callsToday: 3, capToday: 20, breaker: false, alerts: [] });
    expect(iaBudgetLine(s)).toBe(
      'dépense estimée du mois 0,42 $ sur 2,00 $ (IA_BUDGET_MOIS_USD) · 3 appels aujourd’hui sur 20 (IA_MAX_APPELS_JOUR) · disjoncteur armé',
    );
  });
  it('a new month starts at zero, and the breaker and its alert lines are said', () => {
    const tripped = { ...ledger, breaker: { since: '2026-12-31T23:00:00+00:00', reason: 'rafale-heure' }, alerts: ['IA coupée par le disjoncteur…', 7] };
    const s = iaBudgetState(tripped, new Date(Date.UTC(2027, 0, 1)))!;
    expect([s.spent, s.callsToday, s.breaker, s.alerts]).toEqual([0, 0, true, ['IA coupée par le disjoncteur…']]);
    expect(iaBudgetLine(s)).toContain('disjoncteur coupé');
  });
  it('nothing kept by the collection: nothing said; caps unknown: not invented', () => {
    expect(iaBudgetState(undefined, now)).toBeNull();
    expect(iaBudgetState([1, 2], now)).toBeNull();
    const s = iaBudgetState({ months: { '2026-12': { cost_usd: -3 } }, limits: { month_usd: 'deux' } }, now)!;
    expect(iaBudgetLine(s)).toBe('dépense estimée du mois 0,00 $ · 0 appel aujourd’hui · disjoncteur armé');
  });

  it('#1013: le titre dit le mois commenté', () => {
    expect(insightTitle('2026-11')).toBe('Analyse de novembre 2026');
    expect(insightTitle('2026-08')).toBe('Analyse d’août 2026');
    for (const p of ['exemple', '2026-13', '']) expect(insightTitle(p)).toBe('Analyse du mois');
  });
});
