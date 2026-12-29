// #726: « Cette semaine » on the Accueil — the last seven complete days, a quicker look back than the
// monthly report. No new data, no AI: the kWh and the cost of the screens, the « à climat égal » of
// perDjuChange (aggregate.ts, one rule, #638) and the unusual days of `anomalies` (analysis.ts, the
// rule of the alert of the day after, #725). Pure: the view (views/week.ts) gives it the records,
// the weather, the days not judged and the cost.
import { type DayRecord, addDays, minusYears, perDjuChange, total } from './aggregate';
import { type Anomaly, type Weather, anomalies, judgedDays, judgedSeasons, MIN_SEASON_DAYS, signaturePoints } from './analysis';
import { djuSpan } from './dju';
import { dayShort } from './glossary';
import { unmeasuredReasons, withoutRooms } from './room-offline';

/**
 * #726 (D126, proposée, à confirmer): which seven days. « glissante »: the seven days that end on the
 * last day of the data (« les 7 derniers jours complets » of the issue, always up to date);
 * « calendaire »: the last whole week from Monday to Sunday, which can be up to six days old.
 */
export type WeekKind = 'glissante' | 'calendaire';
export const WEEK_KIND: WeekKind = 'glissante';

/**
 * #726 (D126, proposée, à confirmer): under this many degree days on either side, a week is too mild
 * to compare its heating « à climat égal ». 5 DJU was the month's threshold when the card was written
 * (D90), kept for a week rather than a new number: a week of 5 DJU is a mild week of heating already.
 * Since D102 the month's threshold is 20 DJU (`collector/climat.json`); the week was not changed.
 */
export const WEEK_MIN_DJU = 5;

/**
 * D188: under this gap, in %, one week against another says nothing by itself: homes where nothing changed
 * stay under it at least three times in four, nine in ten in January (week-bruit.test.ts). Written, but coloured neither as a saving
 * nor as a rise.
 */
export const WEEK_NOISE = 25;

/** The seven days of the card, and the seven that end on the same date a year before. */
export interface WeekSpan {
  from: string;
  to: string;
  beforeFrom: string;
  beforeTo: string;
}

/** The week of the card, `last` being the last complete day of the data. */
export function weekSpan(last: string, kind: WeekKind = WEEK_KIND): WeekSpan {
  let to = last;
  if (kind === 'calendaire') {
    const wd = new Date(`${last}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    if (wd !== 0) to = addDays(last, -wd); // the Sunday before: the week of `last` is not over
  }
  const from = addDays(to, -6);
  // #881: seven days back from the same date a year before. minusYears(from) would give six or eight
  // days around a 29 February
  const beforeTo = minusYears(to);
  return { from, to, beforeFrom: addDays(beforeTo, -6), beforeTo };
}

/** « du 2 au 8 nov. », « du 28 oct. au 3 nov. », « du 29 déc. 2025 au 4 janv. ». */
export function spanText(from: string, to: string): string {
  const start = from.slice(0, 4) !== to.slice(0, 4) ? dayShort(from, true) : from.slice(0, 7) === to.slice(0, 7) ? dayShort(from).split(' ')[0] : dayShort(from);
  return `du ${start} au ${dayShort(to)}`;
}

/** Why the week has no « à climat égal »: said in words, never a « 0 % ». */
export type NoClimate = 'sans-meteo' | 'meteo-incomplete' | 'sans-reference' | 'reference-incomplete' | 'semaine-incomplete' | 'trop-doux';

export interface WeekSummary extends WeekSpan {
  kwh: number;
  /** Cost at the contract's prices, without the subscription; null without prices. */
  eur: number | null;
  /** Change of heating kWh per degree day against the same dates a year before, in %. */
  climate: number | null;
  noClimate: NoClimate | null;
  /** #782: the rooms left out of both sides of `climate` (unmeasuredReasons, #570; raw ids), each with its reason. */
  leftOut: Map<string, string | null>;
  /** The unusual days of the week, the most recent first (the rule of the alert of the day after). */
  unusual: Anomaly[];
  /** Days `anomalies` can judge: heated, cold, read whole, in a season with a fit. The others are neither usual nor unusual. */
  judged: number;
  /** Whether a season has enough heating days to say that none is unusual. */
  enough: boolean;
  /** Whether the rooms shown hold any heating (the filter « Eau chaude » does not). */
  heating: boolean;
}

/**
 * The card's figures. `exclude`: the days not judged (lost, estimated, cut: `judgedOut`), left out
 * of the unusual days as on every screen; `cost(from, to)`: the cost of the records shown.
 * `rooms`: the rooms stopped on purpose (raw ids), kept in the comparison (#346), and the days not judged once
 * the rooms left out are gone (a hole of theirs no longer matters).
 */
export function weekSummary(
  records: DayRecord[],
  weather: Weather | null,
  exclude: Set<string>,
  last: string,
  cost: (from: string, to: string) => number | null,
  kind: WeekKind = WEEK_KIND,
  rooms: { keep?: Set<string>; excludeWithout?: (out: Set<string>) => Set<string> } = {},
): WeekSummary {
  const s = weekSpan(last, kind);
  const kwh = total(records, s.from, s.to);
  const out: WeekSummary = { ...s, kwh, eur: cost(s.from, s.to), climate: null, noClimate: null, unusual: [], leftOut: new Map(), judged: 0, enough: false, heating: true };
  if (!weather) return { ...out, noClimate: 'sans-meteo' };
  // the whole fit of the season: a week alone is too few points for a signature
  out.unusual = anomalies(records, weather, exclude).filter((a) => a.day >= s.from && a.day <= s.to);
  const seasons = judgedSeasons(records, weather, exclude);
  out.judged = seasons.flatMap((x) => x.heating).filter(([, , d]) => d >= s.from && d <= s.to).length;
  // the first cold days of a season have no fit yet, even after years: said too, not « rien à juger »
  const waiting = [...signaturePoints(records, weather).values()].flat().some(([t, k, d]) => d >= s.from && d <= s.to && t < 15 && k > 0.2 && !exclude.has(d));
  out.enough = judgedDays(records, weather, exclude) >= MIN_SEASON_DAYS && (out.judged > 0 || !waiting);
  out.heating = records.some((r) => r.cat === 'heating');
  const allHeat = records.filter((r) => r.cat === 'heating');
  // #782: a radiator added since, or offline all week, would make a rise or a fall out of a measure
  // that does not exist: out of both sides, and named (the rule of every comparison, #570)
  const leftOut = unmeasuredReasons(allHeat, s.from, s.to, s.beforeFrom, s.beforeTo, rooms.keep);
  const heat = withoutRooms(allHeat, new Set(leftOut.keys())).records;
  const judged = leftOut.size && rooms.excludeWithout ? rooms.excludeWithout(new Set(leftOut.keys())) : exclude;
  const now = djuSpan(weather, s.from, s.to);
  const before = djuSpan(weather, s.beforeFrom, s.beforeTo);
  // a missing day counts 0 degree day: a week with a hole would pass for a mild one (#464)
  if (now.missing) return { ...out, noClimate: 'meteo-incomplete' };
  // before the hole of the weather: a home read for twelve days has no year before, whatever the weather
  const heatBefore = total(heat, s.beforeFrom, s.beforeTo);
  if (heatBefore <= 0) return { ...out, noClimate: 'sans-reference' };
  if (before.missing) return { ...out, noClimate: 'meteo-incomplete' };
  // #240, #570 (revue du 03/12, M1): the week of a year before counts only when each of its days is
  // measured (a heating record) and judged (not lost, estimated nor cut: `exclude`). Four days of
  // seven would make « +75 % » of a week half measured. This holds verdict's rule (#240, the
  // reference covered from its first day, referenceWindows) too, and is stricter: a day before the
  // first day of the data has no record. A window of seven days rather than verdict's few years.
  if (!measuredDays(heat, judged, s.beforeFrom, s.beforeTo)) return { ...out, noClimate: 'reference-incomplete' };
  // #782: the same for the week itself, whose hole would pass for a saving
  if (!measuredDays(heat, judged, s.from, s.to)) return { ...out, noClimate: 'semaine-incomplete' };
  out.leftOut = leftOut;
  out.climate = perDjuChange(total(heat, s.from, s.to), now.dju, heatBefore, before.dju, WEEK_MIN_DJU);
  if (out.climate === null) out.noClimate = 'trop-doux';
  return out;
}

/** Whether every day of [from, to] has a record of `records` and is not in `exclude`. */
function measuredDays(records: DayRecord[], exclude: Set<string>, from: string, to: string): boolean {
  const seen = new Set(records.filter((r) => r.day >= from && r.day <= to).map((r) => r.day));
  for (let d = from; d <= to; d = addDays(d, 1)) if (!seen.has(d) || exclude.has(d)) return false;
  return true;
}

/** The words of a missing « à climat égal ». */
export const NO_CLIMATE_TEXT: Record<NoClimate, string> = {
  'sans-meteo': 'pas de comparaison à climat égal : température extérieure non relevée',
  'meteo-incomplete': 'pas de comparaison à climat égal : des jours sans température extérieure',
  'sans-reference': 'pas de comparaison avec l’an dernier : pas de chauffage relevé ces jours-là',
  'reference-incomplete': 'pas de comparaison avec l’an dernier : ces jours-là ne sont pas tous relevés',
  'semaine-incomplete': 'pas de comparaison à climat égal : des jours de cette semaine ne sont pas tous relevés',
  'trop-doux': 'pas de comparaison à climat égal : trop peu de froid pour comparer',
};
