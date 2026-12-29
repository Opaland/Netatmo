import { describe, expect, it, vi } from 'vitest';
import { leaks } from '../anon';
import { NOT_HERE } from '../lexicon';
import type { SourceStatus } from '../settings';
import type { Handover } from './handover';

// app.ts reads the page: an empty one is enough, the sheet is built from its input alone
vi.stubGlobal('document', { getElementById: () => null, addEventListener: () => undefined });
const mocks = vi.hoisted(() => ({ ds: { meta: { sources: {} }, insights: null } }));
vi.mock('../app', async (load) => ({ ...(await load<object>()), ds: mocks.ds }));
vi.stubGlobal('window', { addEventListener: () => undefined, matchMedia: () => ({ matches: false, addEventListener: () => undefined }) });
const { OTHER_SCHEDULED, handoverHtml, mountHandover } = await import('./handover');

const fsName = 'node:fs';
const { readFileSync, readdirSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync(p: URL, e: string): string; readdirSync(p: URL): string[] };

const ok = '2026-12-28T04:12:00+00:00';
/** A made-up home where every source is on, with everything the sheet must not repeat. */
const SECRETS = ['empreinte9f3a', 'proche@exemple.fr', '01234567890123', 'Maison Fictive', 'github_pat_FICTIF', 'phrase-fictive'];
const s = (extra: Partial<SourceStatus> = {}): SourceStatus => ({ ok, credential: SECRETS[0], message: `${SECRETS[1]} ${SECRETS[2]}`, note: SECRETS[5], ...extra });
const FULL: Handover = {
  href: `https://${SECRETS[5]}:x@exemple.github.io/maison/?token=${SECRETS[4]}#parametres-reprise`,
  repo: 'exemple/maison',
  today: '2026-12-29',
  ai: true,
  meta: Object.assign(
    { has_station: true, has_linky: true, has_meross: true, has_shelly: true, sources: { intuis: s(), netatmo: s(), linky: s({ expires: '2029-03-01', expires_estimated: true }), meross: s(), shelly: s(), ia: s() } },
    { home: { name: SECRETS[3] } },
  ),
};
const BARE: Handover = { ...FULL, ai: false, meta: { sources: { intuis: s(), 'open-meteo': { ok } } } };
const names = (h: string) => [...h.matchAll(/<tr role="row"><td role="cell">([^<]+)</g)].map((m) => m[1]);

describe('fiche de reprise (#1198)', () => {
  it('writes no identifier, token, e-mail or passphrase, and asks for none', () => {
    const h = handoverHtml(FULL);
    expect(leaks(h, SECRETS)).toEqual([]);
    for (const secret of SECRETS) expect(h).not.toContain(secret);
    expect(h).not.toMatch(/[\w.]@[\w]|sk-ant|\d{14}|<input|<textarea|contenteditable/);
  });

  it('leaves a blank line for the passphrase, with the advice to keep the sheet apart', () => {
    const phrase = handoverHtml(FULL).split('id="handover-phrase"')[1].split('</section>')[0];
    expect(phrase).toMatch(/<span class="handwrite"><span class="sr-only">Phrase de passe, emplacement vide à remplir à la main<\/span><\/span>/);
    expect(phrase).toContain('Rangez-la à part');
  });

  it('gives the address without what follows it, and the repository', () => {
    const h = handoverHtml(FULL);
    expect(h).toContain('>https://exemple.github.io/maison/<');
    expect(h).toContain('>https://github.com/exemple/maison<');
    // an address that means nothing elsewhere: a line to fill
    expect(handoverHtml({ ...FULL, href: 'http://192.168.0.9/app/' })).toContain('Adresse du site, emplacement vide');
    const elsewhere = handoverHtml({ ...FULL, repo: null });
    expect(elsewhere).toContain('Adresse du dépôt, emplacement vide');
    expect(elsewhere).not.toContain('https://github.com/');
  });

  it('lists the accounts of this home only, by the name of their service', () => {
    expect(names(handoverHtml(FULL))).toEqual(['GitHub', 'Intuis (Muller)', 'Netatmo', 'Enedis, par le service Conso API', 'Meross', 'Shelly', 'Anthropic (Claude)']);
    const bare = handoverHtml(BARE);
    expect(names(bare)).toEqual(['GitHub', 'Intuis (Muller)']);
    expect(bare).not.toMatch(/Netatmo|Enedis|Meross|Shelly|Anthropic/);
  });

  it('says what costs money', () => {
    expect(handoverHtml(FULL)).toContain('Un seul service est payant : Anthropic.');
    expect(handoverHtml(BARE)).toContain('Aucun de ces services n’est payant.');
  });

  it('says what expires, never a made-up date', () => {
    const linky = (x: Partial<SourceStatus>) => handoverHtml({ ...FULL, meta: { has_linky: true, sources: { linky: s(x) } } });
    expect(linky({ expires: '2029-03-01', expires_estimated: true })).toMatch(/Expire le 1er mars 2029<\/strong> \(date estimée\)/);
    expect(linky({ expires: '2026-12-01' })).toContain('Expiré depuis le 1er décembre 2026');
    expect(linky({ auth_expired: true })).toContain('Refusé en ce moment : à renouveler');
    expect(linky({})).toContain('date inconnue');
  });

  it('off github.io, the repository of origin is never printed as the one of the home', () => {
    const location = { href: 'https://maison.exemple.fr/', hostname: 'maison.exemple.fr', pathname: '/' };
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    const el = { innerHTML: '' };
    mountHandover(el as unknown as HTMLElement);
    expect(String(el.innerHTML)).toContain('Adresse du dépôt, emplacement vide');
    expect(String(el.innerHTML).toLowerCase()).not.toContain('opaland');
  });

  it('after a pause, names every other scheduled program of the repository', () => {
    const dir = new URL('../../../.github/workflows/', import.meta.url);
    const scheduled = readdirSync(dir)
      .map((f) => readFileSync(new URL(f, dir), 'utf8'))
      .filter((y) => /^ {2}schedule:/m.test(y))
      .map((y) => /^name: (.+)$/m.exec(y)![1]);
    expect([...OTHER_SCHEDULED, 'Collecte quotidienne'].sort()).toEqual(scheduled.sort());
    const broken = handoverHtml(FULL).split('id="handover-broken"')[1].split('</section>')[0];
    for (const n of scheduled) expect(broken.replace(/<[^>]+>/g, '')).toContain(`« ${n} »`);
    // a proper name: its « Veille » is not the standby power of the lexicon
    expect(broken).toContain('<span translate="no">Veille de la collecte</span>');
    expect(NOT_HERE).toContain('[translate=no]');
  });

  it('says how to stop everything, the accesses of this home included', () => {
    const stop = (o: Handover) => handoverHtml(o).split('id="handover-stop"')[1];
    for (const w of ['Garder une copie', 'Disable actions', 'Enedis :', 'Netatmo :', 'Delete this repository']) expect(stop(FULL)).toContain(w);
    expect(stop(FULL)).toMatch(/« Disable actions », puis « Save »/);
    expect(stop(FULL)).toContain('« Voir plus de détails »'); // the export is out of the simple view
    expect(stop(FULL)).toMatch(/copies d’un dépôt public .* restent, relevés chiffrés compris/);
    expect(stop(BARE)).not.toContain('Retirer les accès');
  });
});
