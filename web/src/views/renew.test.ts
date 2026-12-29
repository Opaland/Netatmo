import { describe, expect, it } from 'vitest';
import { GROUPS } from '../settings';
import { RENEW_FIELD, renewAlert, renewLine } from './renew';

describe('the alert « jeton à renouveler » (#750)', () => {
  const today = '2026-11-09';
  const sources = { ia: { auth_expired: true, error: '2026-11-08T04:12:00+00:00' }, linky: { expires: '2026-12-01', expires_estimated: true }, intuis: { ok: '2026-11-09T04:12:00+00:00' } };

  it('each field to fill is a field of ⚙ Sources de données', () => {
    const fields = new Set(GROUPS.flatMap((g) => g.fields.map((f) => f.name)));
    for (const [source, field] of Object.entries(RENEW_FIELD)) expect([source, fields.has(field)]).toEqual([source, true]);
  });

  it('says what happened to each token', () => {
    expect(renewLine('ia', sources.ia, today)).toBe('Analyse IA : refusé par la source depuis le 8 nov.');
    expect(renewLine('ia', { ...sources.ia, refused_since: '2026-11-02' }, today)).toBe('Analyse IA : refusé par la source depuis le 2 nov.'); // #1175
    expect(renewLine('linky', sources.linky, today)).toBe('Linky : expire le 1er déc. (date estimée)');
    expect(renewLine('linky', { expires: '2026-11-09' }, today)).toBe("Linky : expire aujourd'hui");
    expect(renewLine('netatmo', { expires: '2026-10-01' }, today)).toBe('Station Netatmo : expiré depuis le 1er oct.');
    expect(renewLine('meross', { auth_expired: true }, today)).toBe('Prises Meross : refusé par la source');
  });

  it('links to the page from État des données, to the field on the page', () => {
    expect(renewAlert({ intuis: sources.intuis }, today, 'etat')).toBe('');
    const home = renewAlert(sources, today, 'etat');
    expect(home).toContain('2 jetons à renouveler');
    expect(home).toContain('href="#parametres-sources"');
    expect(home).not.toContain('data-renew-field');
    const page = renewAlert(sources, today, 'sources');
    expect(page).toContain('data-renew-field="ANTHROPIC_API_KEY"');
    expect(page).toContain('data-renew-field="ENEDIS_TOKEN"');
    expect(page).toContain('Connectez-vous d’abord à GitHub');
    expect(renewAlert(sources, today, 'sources', true)).not.toContain('Connectez-vous');
    expect(renewAlert({ ia: sources.ia }, today, 'etat', false, 'Données du 8 nov. 2026 : un jeton à renouveler')).toContain('<b>Données du 8 nov. 2026 : un jeton à renouveler</b>');
  });
});
