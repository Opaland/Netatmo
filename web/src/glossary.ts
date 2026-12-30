// #315 / #299: one vocabulary for the whole interface (docs/design/architecture-cible.md § 4,
// docs/design/audit-graphiques.md § 7). Period names, categories, units, comparison phrasing and
// date / hour formats live here only; views import them instead of writing their own.
import { type Category, MONTHS_LONG, MONTHS_SHORT, addDays, minusYears } from './aggregate';

export { MONTHS_LONG, MONTHS_SHORT };

// ------------------------------------------------------------------ periods (§ 4.1)
export const PERIOD = {
  month: 'Ce mois-ci',
  ytd: 'Depuis le 1er janvier',
  '12m': '12 derniers mois',
  '30d': '30 derniers jours',
  season: 'Saison de chauffe',
  lastYear: "L'an dernier",
  projection: "Fin d'année estimée",
  all: 'Tout l’historique',
} as const;
/**
 * Owner feedback (v1.6): « consigne » alone is unclear. The setpoint is always written out, and
 * temperatures always say what was measured, where.
 */
export const TEMP = {
  setpoint: 'température demandée aux radiateurs (consigne)',
  setpointShort: 'Température demandée (consigne)',
  measured: 'Température mesurée dans la pièce',
  outdoor: 'Température extérieure',
} as const;
/** The definition said once, in the interface and in the help. */
export const SEASON_DEFINITION = 'du 1er septembre au 31 août';

// ------------------------------------------------------------------ categories (§ 4.3)
export const CATEGORY = {
  heating: 'Chauffage',
  /** the usage */
  water: 'Eau chaude',
  /** the appliance */
  waterHeater: 'Chauffe-eau',
  other: 'Autres usages',
  standby: 'Veille',
} as const;
/**
 * #406: the name of a category when it is a USAGE (a share, a filter, a series): « Eau chaude »,
 * as on Accueil and Usages. CATEGORY_LABEL (aggregate.ts) names the APPLIANCE of a room
 * (« Chauffe-eau » in the list of rooms).
 */
export const usageLabel = (c: Category): string => (c === 'heating' ? CATEGORY.heating : c === 'water_heater' ? CATEGORY.water : 'Ignoré');

/** « 1 jour », « 3 jours », « 0 jour » (French: singular under 2). `many`: an irregular plural. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n > 1 ? many : one}`;

/** « Chambre enfant », « Chambre enfant et Bureau », « A, B et C ». */
export const andList = (a: string[]) => (a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} et ${a.at(-1)}`);

/**
 * #406: « 2 module(s) injoignable(s) » → « 2 modules injoignables ». Every « word(s) » takes the
 * number written last before it (a note written by the collector before v1.7, kept in the data).
 */
export function agreePlurals(text: string): string {
  let n = 2;
  return text.replace(/(\d[\d\u202f\u00a0]*(?:,\d+)?)|([\p{L}'’-]+)\((s|x)\)/gu, (m, num: string | undefined, word: string | undefined, end: string | undefined) => {
    if (num !== undefined) {
      n = Number(num.replace(/[\u202f\u00a0]/g, '').replace(',', '.'));
      return m;
    }
    return `${word}${n >= 2 ? end : ''}`;
  });
}

// ------------------------------------------------------------------ units and numbers (§ 4.2)
export const UNIT = { energy: 'kWh', power: 'kVA', watt: 'W', temp: '°C', co2: 'kg CO₂e', ppm: 'ppm', eur: '€' } as const;
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
/** « −16 % », « +3 % », « 0 % » (typographic minus, never « -0 »). */
export function signedPct(p: number): string {
  const r = Math.round(p);
  return withUnit(`${r > 0 ? '+' : r < 0 ? '−' : ''}${nf0.format(Math.abs(r))}`, '%');
}
/** #389: the space between a number and its unit is non-breaking (« 19,9 °C », « −16 % »,
 * « 135 € »): a narrow screen or a large text never leaves the unit alone on its line. */
export const NBSP = '\u00a0';
export const withUnit = (n: string, unit: string) => `${n}${NBSP}${unit}`;
const nf1max = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
/** « 58,6 kWh », « 2 080 kWh »: one decimal under 100 (#1149: every report writes it this way). */
export const fmtKwh = (v: number) => withUnit((Math.abs(v) < 100 ? nf1max : nf0).format(v), 'kWh');
/**
 * #258: one decimal, French style, typographic minus: « 19,5 », « −2,5 », « 0,0 » (never « -0,0 »).
 * The one copy of the app (temperatures, kWh/°C, hours, kVA).
 */
export function fmt1(v: number): string {
  const r = Math.round(v * 10) / 10;
  const s = Math.abs(r).toFixed(1).replace('.', ',');
  return r < 0 ? `−${s}` : s;
}
/** « 19,9 °C » (#389). */
export const fmtTemp = (v: number) => withUnit(fmt1(v), UNIT.temp);
// CO₂: money.ts fmtCo2() writes « 274 kg CO₂e » with the unit above.

// ------------------------------------------------------------------ dates and hours (§ 7.2)
const dayNum = (day: string) => Number(day.slice(8, 10));
const ord = (d: number) => (d === 1 ? '1er' : String(d));
/** « 1er août 2026 », « 8 novembre 2026 » (text). */
export function dayLong(day: string, withYear = true): string {
  return `${ord(dayNum(day))} ${MONTHS_LONG[Number(day.slice(5, 7)) - 1]}${withYear ? ` ${day.slice(0, 4)}` : ''}`;
}
/** « 1er nov. », « 8 nov. 2026 » (axes, tooltips, tight places). */
export function dayShort(day: string, withYear = false): string {
  return `${ord(dayNum(day))} ${MONTHS_SHORT[Number(day.slice(5, 7)) - 1]}${withYear ? ` ${day.slice(0, 4)}` : ''}`;
}
/** « novembre 2026 » from « 2026-11 » or a day. */
export const monthLong = (ym: string) => `${MONTHS_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** « de novembre 2026 », « d’avril 2026 » (elided before a vowel: avril, août, octobre). */
const elided = (m: string) => (/^[aeiouy]/i.test(m) ? `d’${m}` : `de ${m}`);
export const ofMonth = (ym: string) => elided(monthLong(ym));
/** « nov. 2026 » from « 2026-11 » or a day. */
export const monthShort = (ym: string) => `${MONTHS_SHORT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
/** « de nov. 2026 », « d’oct. 2026 » (#1077). */
export const ofMonthShort = (ym: string) => elided(monthShort(ym));
/** « 19 h », « 0 h ». */
export const hour = (h: number) => `${((h % 24) + 24) % 24} h`;
/** « 19 h », « 19 h 30 » from « 19:30 » or (19, 30). */
export function hourMin(h: number | string, m = 0): string {
  if (typeof h === 'string') [h, m] = h.split(':').map(Number) as [number, number];
  return m ? `${h} h ${String(m).padStart(2, '0')}` : hour(h);
}
/** « 22 h – 7 h ». */
export const hourRange = (from: number | string, to: number | string) => `${hourMin(from)} – ${hourMin(to)}`;
/** « 2025–2026 » (season or winter starting in `y`). */
export const seasonLabel = (y: number) => `${y}–${y + 1}`;
/** Local calendar day (« YYYY-MM-DD »), never the UTC one of toISOString(). */
export function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** An ISO instant (UTC) shown in local time: « 9 novembre 2026 à 13 h 05 ». */
export function localDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${dayLong(localDay(d))} à ${hourMin(d.getHours(), d.getMinutes())}`;
}
/** « du 9 nov. 2025 au 8 nov. 2026 » (bounds of a period). */
export function rangeLabel(from: string, to: string): string {
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `du ${dayShort(from, !sameYear)} au ${dayShort(to, true)}`;
}

// ------------------------------------------------------------------ standard periods (§ 7.1, #299)
/** The seven periods of the app: a card says which one it shows, with its bounds. */
export type PeriodCode = 'mois' | 'annee' | '12m' | '30j' | '90j' | 'saison' | 'hiver';
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** First and last day of a standard period ending at (or running on) `last`. */
export function periodBounds(code: PeriodCode, last: string): [string, string] {
  const y = Number(last.slice(0, 4));
  const m = Number(last.slice(5, 7));
  switch (code) {
    case 'mois':
      return [`${last.slice(0, 7)}-01`, last];
    case 'annee':
      return [`${y}-01-01`, last];
    case '12m':
      return [addDays(minusYears(last), 1), last]; // 366 days across a 29 February, as every « 12 mois » (synthese.ts)
    case '30j':
      return [shift(last, -29), last];
    case '90j':
      return [shift(last, -89), last];
    case 'saison': {
      const s = m >= 9 ? y : y - 1;
      return [`${s}-09-01`, last];
    }
    case 'hiver': {
      const s = m >= 11 ? y : y - 1;
      const end = `${s + 1}-03-31`;
      return [`${s}-11-01`, last < end ? last : end];
    }
  }
}
/**
 * The line under a card title (§ 7.1 rule 1): « novembre 2026 (au 8) », « 2026 (au 8 nov.) »,
 * « 12 mois (9 nov. 2025 – 8 nov. 2026) », « saison 2026–2027 (sept. – août, au 8 nov.) »…
 */
export function periodLine(code: PeriodCode, last: string): string {
  const [from, to] = periodBounds(code, last);
  const range = `${dayShort(from, from.slice(0, 4) !== to.slice(0, 4))} – ${dayShort(to, true)}`;
  const y = Number(from.slice(0, 4));
  switch (code) {
    case 'mois':
      return `${monthLong(last)}${isLastOfMonth(last) ? '' : ` (au ${dayNum(last)})`}`;
    case 'annee':
      return `${y}${last.slice(5) === '12-31' ? '' : ` (au ${dayShort(last)})`}`;
    case '12m':
      return `12 mois (${range})`;
    case '30j':
      return `30 jours (${range})`;
    case '90j':
      return `90 jours (${range})`;
    case 'saison':
      return `saison ${seasonLabel(y)} (sept. – août${last.slice(5) === '08-31' ? '' : `, au ${dayShort(last)}`})`;
    case 'hiver':
      return `hiver ${seasonLabel(y)} (nov. – mars${to.slice(5) === '03-31' ? '' : `, au ${dayShort(to)}`})`;
  }
}

// ------------------------------------------------------------------ comparisons (#310 review rule)
const isLastOfMonth = (day: string) => {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0));
  return d.getUTCDate() === dayNum(day);
};
/**
 * The reference of a year-over-year change, always explicit (never a bare « vs N-1 »):
 * « vs nov. 2025 au 8 », « vs nov. 2025 », « vs 2025 à date », « vs 2025 »,
 * « vs les 12 mois précédents », « vs la même période l'an dernier ».
 */
export function vsLabel(from: string, to: string): string {
  const y = Number(from.slice(0, 4)) - 1;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  if (sameMonth && dayNum(from) === 1) {
    return `vs ${MONTHS_SHORT[Number(from.slice(5, 7)) - 1]} ${y}${isLastOfMonth(to) ? '' : ` au ${dayNum(to)}`}`;
  }
  if (from.slice(5) === '01-01' && from.slice(0, 4) === to.slice(0, 4)) return `vs ${y}${to.slice(5) === '12-31' ? '' : ' à date'}`;
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  if (days >= 365 && days <= 366) return 'vs les 12 mois précédents';
  return "vs la même période l'an dernier";
}
/** No year-ago data to compare with. */
export const NO_REFERENCE = "pas de comparaison avec l'an dernier";
