// #308: addresses of the pages (hash routing). Pure module: no DOM, no state, unit-tested.
// Each page has a stable address (« #accueil », « #piece-r-salon », « #parametres-contrat ») so
// that the system Back button, a shared link and the remembered last page all work.

export type Tab = 'accueil' | 'pieces' | 'historique' | 'usages' | 'outils';

/**
 * The five tabs, in their order on screen (swipe follows it). #754 (D117, the owner's decision of
 * 02/12/2026, option A): « Compteur » became « Usages » (Linky, plugs, appliances).
 */
export const TABS: [Tab, string][] = [
  ['accueil', 'Accueil'],
  ['pieces', 'Pièces'],
  ['historique', 'Historique'],
  ['usages', 'Usages'],
  ['outils', 'Outils'],
];

/**
 * Tools of the Outils tab, each on its own sub-page (« #outils-facture »), grouped as on screen.
 * #754 (D117): Outils keeps the simulators, the checks and the reports; the journals (absences,
 * shutters) moved to Historique, the works stay in ⚙ Mon logement.
 */
export const TOOLS = {
  economies: 'Où sont les économies ?',
  gestes: 'Mes gestes', // #808 (D145): what the household changed, and what it measured after
  offres: 'Quelle offre coûte le moins ?',
  voiture: 'Une voiture électrique',
  pac: 'Une pompe à chaleur',
  solaire: 'Des panneaux solaires',
  thermodynamique: 'Un chauffe-eau thermodynamique',
  consigne: 'Demander 1\u00a0°C de moins aux radiateurs',
  teletravail: 'Une journée de télétravail',
  depart: 'Je pars quelques jours',
  facture: 'Ma facture', // the bill expected, the monthly payments, the budget and the check of a real invoice
  plannings: 'Mes plannings',
  analyse: 'Analyse IA du mois',
  expliquer: 'Expliquer un mois',
  questions: 'Questions types',
  exports: 'Exporter mes données',
} as const;
export type Tool = keyof typeof TOOLS;

/** #309: the pages of the settings centre (#748: « Aide et lexique », in both views) (« #parametres-contrat »). */
export const SETTINGS = {
  contrat: 'Contrat et prix',
  logement: 'Mon logement',
  sources: 'Sources de données',
  objectifs: 'Objectifs et alertes',
  affichage: 'Affichage et accessibilité',
  foyer: 'Foyer et partage',
  reprise: 'Fiche de reprise', // #1198: two pages to print for whoever takes over
  securite: 'Sécurité',
  apropos: 'À propos et confidentialité',
  aide: 'Aide et lexique',
} as const;
export type SettingsPage = keyof typeof SETTINGS;

/** The detail pages of the Usages tab (« #usages-veille »), in the order of its list. */
export const METER_PAGES = {
  flux: 'Où va l\'électricité', // #807
  journee: 'Journée type',
  veille: 'Veille',
  autres: 'Autres usages en détail',
  electromenager: 'Électroménager', // #702: only listed with Meross plugs (has_meross)
  'heures-creuses': 'Heures pleines / creuses',
} as const;
export type MeterPage = keyof typeof METER_PAGES;

/**
 * #386: the sub-pages of the Historique tab (« #historique-froid »), in the order of its list
 * « Pour aller plus loin ». The tab itself keeps « hiver contre hiver » and « en détail ».
 */
export const HISTORY_PAGES = {
  annees: 'Année par année',
  changements: 'Qu’est-ce qui a changé ?',
  froid: 'Le logement face au froid',
  jours: 'Jours inhabituels',
  calendrier: 'Calendrier et absences',
  volets: 'Volets fermés le soir', // #754 (D117): a journal, out of Outils
  flambees: 'Flambées du poêle',
  station: 'Station météo',
} as const;
export type HistoryPage = keyof typeof HISTORY_PAGES;

/**
 * #498 (D29, decided by delegation of the owner on 27/12/2026): the sub-pages of « Air et confort »
 * (« #confort-co2 »), in the order of its list « Pour aller plus loin ». The page itself keeps the
 * summary: what the air and the comfort of the home say now, and what calls for an action.
 */
export const COMFORT_PAGES = {
  co2: 'CO₂ de la nuit',
  humidite: 'Humidité des pièces',
  froid: 'Heures sous le seuil',
  ete: 'Pièces trop chaudes l’été', // #1197
  fenetres: 'Fenêtres ouvertes et radiateurs',
  'niveau-inferieur': 'Niveau inférieur',
  sondes: 'Radiateur et station',
  capteurs: 'Capteurs Home Assistant',
  pression: 'Pression et bruit',
} as const;
export type ComfortPage = keyof typeof COMFORT_PAGES;

/** The address (state.view) is « Air et confort » or one of its sub-pages. */
export function onComfort(address: string): boolean {
  if (address === 'confort') return true;
  return address.startsWith('confort-') && Object.hasOwn(COMFORT_PAGES, address.slice('confort-'.length));
}

export type Route =
  | { page: Tab }
  | { page: 'piece'; room: string }
  | { page: 'confort' | 'chauffe-eau' | 'etat' | 'rapport' | 'aide' }
  | { page: 'outil'; tool: Tool; month?: string }
  | { page: 'usages-detail'; sub: MeterPage }
  | { page: 'historique-detail'; sub: HistoryPage; day?: string }
  | { page: 'confort-detail'; sub: ComfortPage }
  | { page: 'journee'; day?: string }
  | { page: 'parametres'; section: SettingsPage | null }
  | { page: 'bienvenue'; step: OnboardingStep };

/**
 * #771: « Ma journée » (proposed name, to be confirmed by the owner): one day of electricity and
 * its split (radiators, water heater, plugs, the rest), « #journee-2026-12-01 »; « #journee » alone
 * shows the last day of the data.
 */
export const DAY_PAGE_TITLE = 'Ma journée';

/** #312: the four screens of the first launch (« #bienvenue », « #bienvenue-2 »…). */
export type OnboardingStep = 1 | 2 | 3 | 4;

/** A day of the calendar (« 2026-02-31 » is not one: Date would read it as 3 March, #359). */
const realDay = (d: string) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

const SIMPLE_PAGES = new Set(['confort', 'chauffe-eau', 'etat', 'rapport', 'aide']);
const isTab = (s: string): s is Tab => TABS.some(([t]) => t === s);

/**
 * #754 (D117): the addresses of before the tidy-up, still read, so that a bookmark, the remembered
 * last page or the link of an older issue (« #compteur-veille ») opens the right screen; main.ts
 * then rewrites the address to the new one.
 */
const MOVED: Readonly<Record<string, string>> = { 'outils-absences': 'historique-calendrier', 'outils-volets': 'historique-volets', 'outils-mensualites': 'outils-facture' };
export function movedAddress(h: string): string {
  if (Object.hasOwn(MOVED, h)) return MOVED[h];
  return /^compteur(?:-|$)/.test(h) ? `usages${h.slice('compteur'.length)}` : h;
}

/** Route of an address (« piece-r-salon », with or without « # »), or null when unknown. */
export function parseRoute(hash: string): Route | null {
  const h = movedAddress(hash.replace(/^#\/?/, ''));
  if (isTab(h)) return { page: h };
  if (SIMPLE_PAGES.has(h)) return { page: h as 'confort' };
  if (h === 'parametres') return { page: 'parametres', section: null };
  if (h === 'bienvenue') return { page: 'bienvenue', step: 1 };
  const b = /^bienvenue-([2-4])$/.exec(h);
  if (b) return { page: 'bienvenue', step: Number(b[1]) as OnboardingStep };
  // #359: own keys only (`in` also accepts « constructor », « hasOwnProperty »…)
  let m = /^parametres-(.+)$/.exec(h);
  if (m) return Object.hasOwn(SETTINGS, m[1]) ? { page: 'parametres', section: m[1] as SettingsPage } : null;
  m = /^usages-(.+)$/.exec(h);
  if (m) return Object.hasOwn(METER_PAGES, m[1]) ? { page: 'usages-detail', sub: m[1] as MeterPage } : null;
  m = /^historique-jours-(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/.exec(h); // #725: the day of an alert
  if (m) return realDay(m[1]) ? { page: 'historique-detail', sub: 'jours', day: m[1] } : null;
  m = /^journee-(\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))$/.exec(h); // #771: « Ma journée »
  if (m) return realDay(m[1]) ? { page: 'journee', day: m[1] } : null;
  if (h === 'journee') return { page: 'journee' };
  m = /^historique-(.+)$/.exec(h);
  if (m) return Object.hasOwn(HISTORY_PAGES, m[1]) ? { page: 'historique-detail', sub: m[1] as HistoryPage } : null;
  m = /^confort-(.+)$/.exec(h); // #498
  if (m) return Object.hasOwn(COMFORT_PAGES, m[1]) ? { page: 'confort-detail', sub: m[1] as ComfortPage } : null;
  m = /^outils-expliquer-(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(h); // #337: « expliquer » a month
  if (m) return { page: 'outil', tool: 'expliquer', month: m[1] };
  m = /^outils-(.+)$/.exec(h);
  if (m) return Object.hasOwn(TOOLS, m[1]) ? { page: 'outil', tool: m[1] as Tool } : null;
  m = /^piece-(.+)$/.exec(h);
  if (m) {
    try {
      const room = decodeURIComponent(m[1]);
      encodeURIComponent(room); // #359: half a UTF-16 pair decodes but would make routeKey throw
      return { page: 'piece', room };
    } catch {
      return null;
    }
  }
  return null;
}

/** Address of a route, without « # ». */
export function routeKey(r: Route): string {
  switch (r.page) {
    case 'piece':
      return `piece-${encodeURIComponent(r.room)}`;
    case 'outil':
      return `outils-${r.tool}${r.month ? `-${r.month}` : ''}`;
    case 'usages-detail':
      return `usages-${r.sub}`;
    case 'historique-detail':
      return `historique-${r.sub}${r.sub === 'jours' && r.day ? `-${r.day}` : ''}`;
    case 'confort-detail':
      return `confort-${r.sub}`;
    case 'parametres':
      return r.section ? `parametres-${r.section}` : 'parametres';
    case 'journee':
      return r.day ? `journee-${r.day}` : 'journee';
    case 'bienvenue':
      return r.step > 1 ? `bienvenue-${r.step}` : 'bienvenue';
    default:
      return r.page;
  }
}

/**
 * Direction D (D139): the screens whose sections lie flat (`#view[data-flat]`, style.css). « tab »:
 * a tab, a room, État des données and the tools; « sub »: every other screen, so that a new one is
 * flat without a line of CSS. Null: the Accueil, which has rules of its own, and the menus.
 */
export function flatOf(key: string): 'tab' | 'sub' | null {
  if (/^(accueil|outils|parametres|bienvenue(-\d+)?)$/.test(key)) return null;
  return /^(pieces?(-.*)?|historique|usages|confort|etat|outils-.*)$/.test(key) ? 'tab' : 'sub';
}

/** Tab lit for a route (a sub-page lights its parent tab); null for the settings. */
export function tabOf(r: Route): Tab | null {
  switch (r.page) {
    case 'piece':
    case 'confort':
    case 'confort-detail':
    case 'chauffe-eau':
      return 'pieces';
    case 'usages-detail':
    case 'journee':
      return 'usages';
    case 'historique-detail':
      return 'historique';
    case 'outil':
    case 'etat':
    case 'rapport':
      return 'outils';
    case 'parametres':
    case 'aide':
    case 'bienvenue':
      return null;
    default:
      return r.page;
  }
}

/** Where the back arrow of a sub-page leads; null on a tab (no arrow). */
export function parentOf(r: Route): string | null {
  switch (r.page) {
    case 'piece':
    case 'confort':
    case 'chauffe-eau':
      return 'pieces';
    case 'confort-detail':
      return 'confort'; // #498: back to the summary
    case 'usages-detail':
      return 'usages';
    case 'journee':
      return 'usages-journee'; // #771: back to « Une journée », its main entry (proposed)
    case 'historique-detail':
      return 'historique';
    case 'outil':
    case 'etat':
    case 'rapport':
      return 'outils';
    case 'parametres':
      return r.section ? 'parametres' : 'accueil';
    case 'aide':
      return 'accueil';
    default:
      return null; // a tab, or the first launch (its own header, #312)
  }
}

/** Title of a sub-page (its heading, focused on arrival); the tab name for a tab. */
export function titleOf(r: Route, roomName: (id: string) => string = (id) => id): string {
  switch (r.page) {
    case 'piece':
      return roomName(r.room);
    case 'confort':
      return 'Air et confort';
    case 'chauffe-eau':
      return 'Heures du chauffe-eau'; // #887: not the name of the room, whose page is another one
    case 'etat':
      return 'État des données';
    case 'rapport':
      return 'Rapport annuel';
    case 'aide':
      return 'Aide';
    case 'bienvenue':
      return 'Bienvenue';
    case 'outil':
      return TOOLS[r.tool];
    case 'usages-detail':
      return METER_PAGES[r.sub];
    case 'historique-detail':
      return HISTORY_PAGES[r.sub];
    case 'confort-detail':
      return COMFORT_PAGES[r.sub];
    case 'journee':
      return DAY_PAGE_TITLE;
    case 'parametres':
      return r.section ? SETTINGS[r.section] : 'Paramètres';
    default:
      return TABS.find(([t]) => t === r.page)![1];
  }
}

export const APP_TITLE = 'Historique énergie';

/**
 * D100: the title of the browser tab says the view (WCAG 2.4.2). Never the name of a room: it would stay
 * in the browser history, in the tab switcher and on a shared screen, even once the app is locked.
 */
export function documentTitle(r: Route): string {
  return `${titleOf(r, () => 'Une pièce')} · ${APP_TITLE}`;
}

/**
 * The tab bar of the simple mode (« vue Proche », architecture § 6): Accueil, Ma pièce, Aide.
 * « Ma pièce » is the pinned room, or the list of rooms when none is pinned.
 */
export function simpleTabs(pinned: string | null): [string, string][] {
  return [
    ['accueil', 'Accueil'],
    [pinned ? routeKey({ page: 'piece', room: pinned }) : 'pieces', 'Ma pièce'],
    ['aide', 'Aide'],
  ];
}

/** Hidden tab: the Usages tab (the meter's) is replaced by a line in Outils in tenant mode (#308). */
export function visibleTabs(tenant: boolean): [Tab, string][] {
  return tenant ? TABS.filter(([t]) => t !== 'usages') : TABS;
}

/** A route the page can show: the meter pages fall back to Outils in tenant mode. */
export function allowed(r: Route, tenant: boolean): Route {
  if (tenant && (r.page === 'usages' || r.page === 'usages-detail' || r.page === 'journee')) return { page: 'outils' };
  return r;
}
