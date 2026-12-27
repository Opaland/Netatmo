// #799: the heating of the days to come, from the temperatures announced (weather.forecast, kept by
// the nightly collection) and the energy signature of the home (fitSeason, analysis.ts: the rule of
// the unusual days and of the setpoint simulation). No AI, no new source. Pure: the view
// (views/week.ts) gives it the records, the weather, the forecast and the days not judged.
//
// The range is not a formula: it is what the same sum missed in the past, on every run of as many
// days of the fitted season, with the temperature known. The error of the forecast itself comes on
// top and is said in words, not guessed in figures.
import { type DayRecord, addDays, seasonOf } from './aggregate';
import { type Fit, type Weather, fitSeason, signaturePoints } from './analysis';

/** #799 (décision 1, proposée, à confirmer): how many days ahead. */
export const FORECAST_DAYS = 7;
/** Under this many days announced in a row, nothing is shown: two days are not « les jours qui viennent ». */
export const FORECAST_MIN_DAYS = 3;
/** A season under this many heating days is too young to forecast with: the season before is used. */
export const FORECAST_MIN_POINTS = 30;
/** Under this many past runs, the range falls back on the daily residuals (√n, days taken as independent). */
export const FORECAST_MIN_RUNS = 10;

export type Forecast = Map<string, [number, number, number]>; // day -> [min, max, mean] announced

/** The document's forecast, keeping only well-formed days (a day key and three finite numbers). */
export function readForecast(raw: unknown): Forecast {
  const out: Forecast = new Map();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [day, v] of Object.entries(raw)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(v) || v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    out.set(day, v as [number, number, number]);
  }
  return out;
}

/** The day the forecast was read, when it is one. */
export const readMade = (raw: unknown): string | null => (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null);

/**
 * The days after `last` (the last complete day of the data) with a temperature, in a row, at most
 * FORECAST_DAYS: the forecast of the day, else the temperature already filed for it (the day of the
 * collection is in `weather`, itself a forecast until the archive replaces it).
 */
export function aheadDays(weather: Weather | null, forecast: Forecast, last: string): [string, number][] {
  const out: [string, number][] = [];
  for (let d = addDays(last, 1); out.length < FORECAST_DAYS; d = addDays(d, 1)) {
    const t = forecast.get(d) ?? weather?.get(d);
    if (!t) break;
    out.push([d, t[2]]);
  }
  return out;
}

export interface ForecastFit {
  season: string;
  fit: Fit;
  /** The season's days kept for the fit and the range: [outdoor mean, heating kWh, day]. */
  points: [number, number, string][];
}

/**
 * The signature to forecast with: the season of `day` once it has FORECAST_MIN_POINTS heating days,
 * else the most recent season before it that has a fit. `exclude`: the days not judged, as for the
 * unusual days.
 */
export function forecastFit(records: DayRecord[], weather: Weather, exclude: Set<string>, day: string): ForecastFit | null {
  const sig = signaturePoints(records, weather);
  const current = seasonOf(day);
  for (const season of [...sig.keys()].filter((s) => s <= current).sort().reverse()) {
    const points = sig.get(season)!.filter((p) => !exclude.has(p[2]));
    const fit = fitSeason(points);
    if (!fit || fit.slope >= 0) continue;
    if (season === current && fit.n < FORECAST_MIN_POINTS) continue;
    return { season, fit, points };
  }
  return null;
}

/** What the signature expects of a day at `t` °C outdoors: never less than nothing. */
export const expectedKwh = (fit: Fit, t: number): number => Math.max(0, fit.slope * t + fit.intercept);

/**
 * How far the sum of `n` days in a row has been from the signature, in kWh (root mean square over
 * every run of n calendar days of the season, temperature known). Days that follow each other err
 * the same way (a cold house stays cold): a run says it, √n would not. Fallback under
 * FORECAST_MIN_RUNS runs: the daily residual × √n.
 */
export function runError(f: ForecastFit, n: number): number {
  const byDay = new Map(f.points.map(([t, k, day]) => [day, k - expectedKwh(f.fit, t)]));
  let sum = 0;
  let runs = 0;
  for (const day of byDay.keys()) {
    let err = 0;
    let k = 0;
    for (; k < n; k++) {
      const r = byDay.get(addDays(day, k));
      if (r === undefined) break;
      err += r;
    }
    if (k === n) (sum += err * err), runs++;
  }
  if (runs >= FORECAST_MIN_RUNS) return Math.sqrt(sum / runs);
  const res = [...byDay.values()];
  const daily = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / Math.max(1, res.length - 2));
  return daily * Math.sqrt(n);
}

/** What the mean announced for a week misses the measured one by, in °C (one standard deviation): an
 * assumption, said on the screen; the archive does not keep past forecasts to measure it. */
export const ANNOUNCED_ERROR = 1;

/**
 * The half range of the heating expected over `n` days, `perDay` kWh a day at `mean` °C announced: 1.96
 * times what these err by together —
 * - the home itself: runError, and more on days colder than those it was read on (a habit is a share of the kWh);
 * - the line: read on N days, it is less sure away from their mean temperature, and N days that follow
 *   each other say less than N (`alike`);
 * - the weather announced: ANNOUNCED_ERROR, times what the home burns per degree.
 * With the first alone, « 95 % » held the truth 54 to 89 times in 100 on fictitious homes, and 39 to 79 once
 * the weather was one degree off (forecast-justesse.test.ts).
 */
export function weekMargin(f: ForecastFit, n: number, mean: number, perDay: number): number {
  const N = f.points.length;
  const avgT = f.points.reduce((s, p) => s + p[0], 0) / N;
  const avgK = f.points.reduce((s, p) => s + p[1], 0) / N;
  const spread = f.points.reduce((s, p) => s + (p[0] - avgT) ** 2, 0);
  const daily2 = f.points.reduce((s, [t, k]) => s + (k - expectedKwh(f.fit, t)) ** 2, 0) / Math.max(1, N - 2);
  const colder = avgK > 0 ? Math.max(1, perDay / avgK) : 1;
  const home = runError(f, n) * colder;
  const alike = daily2 > 0 ? Math.max(1, runError(f, n) ** 2 / (n * daily2)) : 1;
  const line = n * Math.sqrt(daily2 * alike * (1 / N + (spread > 0 ? (mean - avgT) ** 2 / spread : 0)));
  const weather = n * f.fit.slope * ANNOUNCED_ERROR;
  return 1.96 * Math.hypot(home, line, weather);
}

export interface WeekForecast {
  from: string;
  to: string;
  days: { day: string; mean: number; kwh: number }[];
  /** Heating expected over the days, and its range (weekMargin). */
  kwh: number;
  low: number;
  high: number;
  /** Mean of the outdoor means announced. */
  mean: number;
  season: string;
  /** The same number of days ending on `last`: their heating and their outdoor mean, when all are measured. */
  past: { kwh: number; mean: number } | null;
}

export type NoForecast = 'sans-meteo' | 'sans-prevision' | 'sans-signature';

export function weekForecast(records: DayRecord[], weather: Weather | null, forecast: Forecast, exclude: Set<string>, last: string): WeekForecast | NoForecast {
  if (!weather) return 'sans-meteo';
  const ahead = aheadDays(weather, forecast, last);
  if (ahead.length < FORECAST_MIN_DAYS) return 'sans-prevision';
  const f = forecastFit(records, weather, exclude, ahead[0][0]);
  if (!f) return 'sans-signature';
  const days = ahead.map(([day, mean]) => ({ day, mean, kwh: expectedKwh(f.fit, mean) }));
  const kwh = days.reduce((s, d) => s + d.kwh, 0);
  const mean = days.reduce((s, d) => s + d.mean, 0) / days.length;
  const margin = weekMargin(f, days.length, mean, kwh / days.length);
  return {
    from: days[0].day,
    to: days[days.length - 1].day,
    days,
    kwh,
    low: Math.max(0, kwh - margin),
    high: kwh + margin,
    mean,
    season: f.season,
    past: pastDays(records, weather, exclude, last, days.length),
  };
}

/** The `n` days ending on `last`: heating kWh and outdoor mean, null unless each is measured, judged and has a temperature. */
function pastDays(records: DayRecord[], weather: Weather, exclude: Set<string>, last: string, n: number): { kwh: number; mean: number } | null {
  const from = addDays(last, 1 - n);
  const perDay = new Map<string, number>();
  for (const r of records) if (r.cat === 'heating' && r.day >= from && r.day <= last) perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.kwh);
  let kwh = 0;
  let mean = 0;
  for (let d = from; d <= last; d = addDays(d, 1)) {
    const k = perDay.get(d);
    const w = weather.get(d);
    if (k === undefined || !w || exclude.has(d)) return null;
    kwh += k;
    mean += w[2];
  }
  return { kwh, mean: mean / n };
}

export interface ThreadDay {
  day: string;
  /** Heating of the day: measured, or expected when `ahead`; null: no heating record that day. */
  kwh: number | null;
  /** Outdoor mean of the day, measured or announced; null when not known. */
  mean: number | null;
  ahead: boolean;
}

/**
 * #884: the thread of days of the Accueil. The `n` days ending on `last` as they were measured
 * (heating only), then the days expected (`ahead`, the days of weekForecast, none without one).
 */
export function threadDays(records: DayRecord[], weather: Weather | null, last: string, ahead: WeekForecast['days'], n = FORECAST_DAYS): ThreadDay[] {
  const from = addDays(last, 1 - n);
  const perDay = new Map<string, number>();
  for (const r of records) if (r.cat === 'heating' && r.day >= from && r.day <= last) perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.kwh);
  const out: ThreadDay[] = [];
  for (let d = from; d <= last; d = addDays(d, 1)) out.push({ day: d, kwh: perDay.get(d) ?? null, mean: weather?.get(d)?.[2] ?? null, ahead: false });
  for (const a of ahead) out.push({ day: a.day, kwh: a.kwh, mean: a.mean, ahead: true });
  return out;
}

/** The words of a missing forecast (nothing more without weather: the card says it already). */
export const NO_FORECAST_TEXT: Record<NoForecast, string> = {
  'sans-meteo': '',
  'sans-prevision': 'Jours à venir : pas de prévision relevée, elle arrive avec la prochaine collecte.',
  'sans-signature': 'Jours à venir : pas encore assez de jours de chauffe pour estimer ce que le froid annoncé coûtera.',
};
