import { describe, expect, it, vi } from 'vitest';
import { APP_TITLE, COMFORT_PAGES, HISTORY_PAGES, METER_PAGES, SETTINGS, TABS, TOOLS, allowed, flatOf, movedAddress, onComfort, documentTitle, parentOf, parseRoute, routeKey, simpleTabs, tabOf, titleOf, visibleTabs } from './router';
import { fmt1 } from './glossary';
import { dispatch, type Handlers } from './events';

const fsName = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsName)) as { readFileSync: (u: URL, enc: 'utf8') => string };

describe('router (#308)', () => {
  it('five tabs, in the order of the mock-ups; #754 (D117): « Compteur » became « Usages »', () => {
    expect(TABS.map(([, l]) => l)).toEqual(['Accueil', 'Pièces', 'Historique', 'Usages', 'Outils']);
  });

  it('#754 (D117): the addresses of before the tidy-up still open the right screen', () => {
    // a bookmark, the remembered last page, the link of an older issue (« 📈 Veille en hausse »)
    const moved: [string, string][] = [
      ['#compteur', 'usages'],
      ['compteur', 'usages'],
      ...Object.keys(METER_PAGES).map((m): [string, string] => [`#compteur-${m}`, `usages-${m}`]),
      ['#outils-absences', 'historique-calendrier'],
      ['#outils-mensualites', 'outils-facture'],
      ['#outils-volets', 'historique-volets'],
    ];
    for (const [old, now] of moved) {
      const r = parseRoute(old);
      expect(r, old).not.toBeNull();
      expect(routeKey(r!), old).toBe(now);
    }
    // only these: an unknown old page stays unknown, a word that starts alike is not one
    for (const k of ['#compteur-inconnu', '#compteur-__proto__', '#compteurs', '#outils-travaux', '#outils-constructor']) expect(parseRoute(k), k).toBeNull();
    expect(movedAddress('usages-veille')).toBe('usages-veille');
    expect(movedAddress('constructor')).toBe('constructor');
  });

  it('#754 (D117): Outils keeps simulators, checks and reports; the journals are in Historique', () => {
    expect(Object.keys(TOOLS)).not.toContain('absences');
    expect(Object.keys(TOOLS)).not.toContain('volets');
    expect(HISTORY_PAGES.volets).toBe('Volets fermés le soir');
    expect(HISTORY_PAGES.calendrier).toBe('Calendrier et absences');
    // one place for the off-peak hours (Usages): the planning tool no longer names them
    expect(TOOLS.plannings).not.toMatch(/heures creuses/i);
    expect(METER_PAGES['heures-creuses']).toBe('Heures pleines / creuses');
  });

  it('every address reads back to itself (stable names)', () => {
    const keys = [
      ...TABS.map(([t]) => t),
      'piece-r-salon',
      'confort',
      'chauffe-eau',
      'etat',
      'rapport',
      'aide',
      'parametres',
      ...Object.keys(SETTINGS).map((s) => `parametres-${s}`),
      ...Object.keys(TOOLS).map((t) => `outils-${t}`),
      ...Object.keys(METER_PAGES).map((m) => `usages-${m}`),
      ...Object.keys(HISTORY_PAGES).map((m) => `historique-${m}`),
      ...Object.keys(COMFORT_PAGES).map((m) => `confort-${m}`),
    ];
    for (const k of keys) {
      const r = parseRoute(`#${k}`);
      expect(r, k).not.toBeNull();
      expect(routeKey(r!)).toBe(k);
    }
  });

  it('#725: the unusual day of an alert has its own address, a real day only', () => {
    const r = parseRoute('#historique-jours-2026-12-02');
    expect(r).toEqual({ page: 'historique-detail', sub: 'jours', day: '2026-12-02' });
    expect(routeKey(r!)).toBe('historique-jours-2026-12-02');
    expect(tabOf(r!)).toBe('historique');
    expect(titleOf(r!)).toBe('Jours inhabituels');
    for (const k of ['#historique-jours-2026-02-31', '#historique-jours-2026-13-01', '#historique-jours-2026-12-2', '#historique-froid-2026-12-02']) expect(parseRoute(k), k).toBeNull();
  });

  it('#771: « Ma journée » has its own address, a real day only, under the Usages tab', () => {
    const r = parseRoute('#journee-2026-12-01');
    expect(r).toEqual({ page: 'journee', day: '2026-12-01' });
    expect(routeKey(r!)).toBe('journee-2026-12-01');
    expect(parseRoute('#journee')).toEqual({ page: 'journee' });
    expect(routeKey({ page: 'journee' })).toBe('journee');
    expect(tabOf(r!)).toBe('usages');
    expect(parentOf(r!)).toBe('usages-journee');
    expect(titleOf(r!)).toBe('Ma journée');
    expect(allowed(r!, true)).toEqual({ page: 'outils' });
    for (const k of ['#journee-2026-02-31', '#journee-2026-02-29', '#journee-2026-13-01', '#journee-2026-12-1', '#journee-', '#journee-constructor', '#journee-2026-12-01-x']) expect(parseRoute(k), k).toBeNull();
    expect(parseRoute('#journee-2024-02-29')).toEqual({ page: 'journee', day: '2024-02-29' });
  });

  it('a room id is encoded in its address', () => {
    const r = { page: 'piece' as const, room: 'Chambre 1/é' };
    expect(parseRoute(routeKey(r))).toEqual(r);
  });

  it('unknown addresses are not routes (anchors, #installer, old names)', () => {
    for (const k of ['#installer', '#quality', '#overview', '#outils-inconnu', '#usages-inconnu', '#compteur-inconnu', '#historique-inconnu', '#historique-constructor', '#parametres-x', '#piece-%E0%A4%A', '']) expect(parseRoute(k)).toBeNull();
  });

  it('a sub-page lights its tab and goes back to it', () => {
    expect(tabOf({ page: 'piece', room: 'x' })).toBe('pieces');
    expect(parentOf({ page: 'piece', room: 'x' })).toBe('pieces');
    expect(tabOf({ page: 'outil', tool: 'facture' })).toBe('outils');
    expect(parentOf({ page: 'etat' })).toBe('outils');
    expect(parentOf({ page: 'parametres', section: 'contrat' })).toBe('parametres');
    expect(parentOf({ page: 'parametres', section: null })).toBe('accueil');
    expect(parentOf({ page: 'historique' })).toBeNull();
    expect(tabOf({ page: 'parametres', section: null })).toBeNull();
    expect(tabOf({ page: 'usages-detail', sub: 'veille' })).toBe('usages');
    expect(parentOf({ page: 'usages-detail', sub: 'veille' })).toBe('usages');
    // #386: the sub-pages of Historique
    expect(tabOf({ page: 'historique-detail', sub: 'froid' })).toBe('historique');
    expect(parentOf({ page: 'historique-detail', sub: 'froid' })).toBe('historique');
    expect(titleOf({ page: 'historique-detail', sub: 'froid' })).toBe('Le logement face au froid');
  });

  it('#498 (D29): Air et confort keeps its address and has its sub-pages, under Pièces', () => {
    expect(parseRoute('#confort')).toEqual({ page: 'confort' });
    expect(Object.keys(COMFORT_PAGES)).toEqual(['co2', 'humidite', 'froid', 'ete', 'fenetres', 'niveau-inferieur', 'sondes', 'capteurs', 'pression']);
    const r = parseRoute('#confort-sondes');
    expect(r).toEqual({ page: 'confort-detail', sub: 'sondes' });
    expect(routeKey(r!)).toBe('confort-sondes');
    expect(tabOf(r!)).toBe('pieces');
    expect(parentOf(r!)).toBe('confort'); // back to the summary, which goes back to Pièces
    expect(parentOf({ page: 'confort' })).toBe('pieces');
    expect(titleOf(r!)).toBe('Radiateur et station');
    expect(titleOf({ page: 'confort-detail', sub: 'niveau-inferieur' })).toBe('Niveau inférieur');
    expect(allowed(r!, true)).toEqual(r); // not a meter page: shown in tenant mode too
    // own keys only, and no longer address under the name
    for (const k of ['#confort-', '#confort-inconnu', '#confort-constructor', '#confort-__proto__', '#confort-sondes-x', '#conforts', '#confort-co2-2026-12-01']) expect(parseRoute(k), k).toBeNull();
    // the address of a page of Air et confort (the views redraw themselves only while one is shown)
    for (const k of ['confort', 'confort-co2', 'confort-niveau-inferieur']) expect(onComfort(k), k).toBe(true);
    for (const k of ['conforts', 'pieces', 'chauffe-eau', '', 'confort-inconnu', 'confort-constructor']) expect(onComfort(k), k).toBe(false);
  });

  it('D100 : le titre de l’onglet dit la vue, jamais le nom d’une pièce', () => {
    expect(documentTitle({ page: 'confort' })).toBe('Air et confort · Historique énergie');
    expect(documentTitle({ page: 'piece', room: 'Salon' })).toBe('Une pièce · Historique énergie');
    // the page before the app starts, and the locked app, have the plain title
    expect(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).toContain(`<title>${APP_TITLE}</title>`);
  });

  it('titles of the sub-pages', () => {
    expect(titleOf({ page: 'piece', room: 'r1' }, (id) => (id === 'r1' ? 'Salon' : id))).toBe('Salon');
    expect(titleOf({ page: 'parametres', section: 'contrat' })).toBe('Contrat et prix');
    expect(titleOf({ page: 'outil', tool: 'facture' })).toBe('Ma facture');
    // #337: a month to explain, in the address (link of Accueil, shareable)
    expect(parseRoute('#outils-expliquer-2026-01')).toEqual({ page: 'outil', tool: 'expliquer', month: '2026-01' });
    expect(routeKey({ page: 'outil', tool: 'expliquer', month: '2026-01' })).toBe('outils-expliquer-2026-01');
    expect(parseRoute('#outils-expliquer')).toEqual({ page: 'outil', tool: 'expliquer' });
    expect(parseRoute('#outils-expliquer-2026-13')).toBeNull();
    expect(titleOf({ page: 'outil', tool: 'expliquer', month: '2026-01' })).toBe('Expliquer un mois');
    expect(titleOf({ page: 'usages-detail', sub: 'heures-creuses' })).toBe('Heures pleines / creuses');
  });

  it('tenant mode: no Usages tab, its address falls back to Outils', () => {
    expect(visibleTabs(true).map(([t]) => t)).not.toContain('usages');
    expect(visibleTabs(false)).toHaveLength(5);
    expect(allowed({ page: 'usages' }, true)).toEqual({ page: 'outils' });
    expect(allowed({ page: 'usages' }, false)).toEqual({ page: 'usages' });
    expect(allowed({ page: 'usages-detail', sub: 'veille' }, true)).toEqual({ page: 'outils' });
    expect(allowed(parseRoute('#compteur-veille')!, true)).toEqual({ page: 'outils' });
  });

  it('simple view: three tabs, « Ma pièce » is the pinned room or the list', () => {
    expect(simpleTabs('r1').map(([k]) => k)).toEqual(['accueil', 'piece-r1', 'aide']);
    expect(simpleTabs(null)[1][0]).toBe('pieces');
  });
});

describe('flatOf (direction D, D139)', () => {
  it('every sub-screen is flat, a new one too; the Accueil and the menus are not', () => {
    for (const k of ['accueil', 'outils', 'parametres', 'bienvenue', 'bienvenue-2']) expect(flatOf(k), k).toBeNull();
    for (const k of ['pieces', 'piece-r-salon', 'historique', 'usages', 'confort', 'etat', ...Object.keys(TOOLS).map((t) => `outils-${t}`)]) expect(flatOf(k), k).toBe('tab');
    const subs = [
      ...Object.keys(SETTINGS).map((x) => `parametres-${x}`),
      ...Object.keys(METER_PAGES).map((x) => `usages-${x}`),
      ...Object.keys(HISTORY_PAGES).map((x) => `historique-${x}`),
    ];
    for (const k of [...subs, 'chauffe-eau', 'journee', 'journee-2026-11-07', 'aide', 'rapport', 'historique-jours-2026-11', 'un-ecran-neuf']) expect(flatOf(k), k).toBe('sub');
  });
});

describe('fmt1 (#258)', () => {
  it('one decimal, comma, typographic minus, never « −0,0 »', () => {
    expect(fmt1(-2.5)).toBe('−2,5');
    expect(fmt1(19)).toBe('19,0');
    expect(fmt1(19.04)).toBe('19,0');
    expect(fmt1(-0.04)).toBe('0,0');
    expect(fmt1(1.25)).toBe('1,3');
  });
});

describe('dispatch (#257)', () => {
  it('stops at the first handler that owns the event, skips sets without that kind', () => {
    const a = vi.fn(() => false);
    const b = vi.fn(() => true);
    const c = vi.fn(() => true);
    const sets: Handlers[] = [{ change: a }, { click: a }, { click: b }, { click: c }];
    expect(dispatch(sets, 'click', {}, {})).toBe(true);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(c).not.toHaveBeenCalled();
    expect(dispatch(sets, 'submit', {}, {})).toBe(false);
  });
});
