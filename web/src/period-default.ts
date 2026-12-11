// #736 (D115, proposée, à confirmer): the one rule of the period of a screen — its choices, its
// default, and how a remembered value is read back. Accueil, Pièces (and the page of a room),
// Compteur (and its detail pages) and Historique read it here, and so do the state defaults
// (app.ts) and the swipe on the header (main.ts). The control itself is `periodBar`
// (components.ts); period-bar.test.ts fails if a screen draws its own or keeps another default.

/** The period of Accueil, Pièces and Compteur. */
export type HomePeriod = 'month' | 'season' | '12m' | 'year';
/** Their segmented control, in its order (the swipe on the header follows it). */
export const HOME_PERIODS: [HomePeriod, string][] = [
  ['month', 'Mois'],
  ['season', 'Saison'],
  ['12m', '12 mois'],
  ['year', 'Année'],
];

/** The screens with one period for the whole page (and their sub-pages). */
export type PeriodScreen = 'accueil' | 'pieces' | 'compteur' | 'historique';
export const PERIOD_SCREENS: PeriodScreen[] = ['accueil', 'pieces', 'compteur', 'historique'];

/** Where each screen keeps its period in the state, and the `data-set` of its control. */
export const PERIOD_KEY = { accueil: 'home', pieces: 'pieces', compteur: 'meter', historique: 'period' } as const satisfies Record<PeriodScreen, string>;

/**
 * D115 (proposée, à confirmer, #736): « Mois » on every screen, so that the Accueil, Pièces and the
 * Compteur open on the same days; Historique is the exception, on « 12 mois »: its card shows
 * months side by side (a month alone would be one bar), and its choices are other ones (30 jours,
 * 12 mois, a calendar year, Tout). Left aside: « 12 mois » for the Compteur (its maquette, until
 * #736: the Accueil then said November and the Compteur twelve months), « 12 mois » everywhere.
 * A device that already remembered a period keeps it (it may be a choice).
 */
export const PERIOD_DEFAULT = { accueil: 'month', pieces: 'month', compteur: 'month', historique: '12m' } as const satisfies Record<PeriodScreen, string>;

/** The remembered period of a screen, or its default when the value is unknown (another version). */
export function screenPeriod(screen: Exclude<PeriodScreen, 'historique'>, v: unknown): HomePeriod {
  return HOME_PERIODS.some(([k]) => k === v) ? (v as HomePeriod) : PERIOD_DEFAULT[screen];
}

/** The periods of Historique apart from a year: shortest first, a year comes between 12 mois and Tout. */
export const HISTORY_FIXED: [string, string][] = [
  ['30d', '30 jours'],
  ['12m', '12 mois'],
  ['all', 'Tout'],
];

/** The remembered period of Historique (« 30d », « 12m », « all » or a year of the data), or its default. */
export function historyPeriod(v: unknown, years: number[]): string {
  if (HISTORY_FIXED.some(([k]) => k === v)) return v as string;
  return typeof v === 'string' && /^\d{4}$/.test(v) && years.includes(Number(v)) ? v : PERIOD_DEFAULT.historique;
}
