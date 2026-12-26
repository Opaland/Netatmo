// #318: state of the header pill « Données du 8 nov. » (pure, unit-tested; in the first screen,
// so kept apart from the quality report of data-quality.ts, which is loaded on demand).
// #750: the pill, État des données and the Accueil read the same two rules, written here once:
// the days of this month (`monthStatus`) and the tokens to renew (`toRenew`, the same rule as
// collector/reglages.py `to_renew`, both tested on web/src/__fixtures__/renew-cases.json).
import { type DayRecord, addDays, rawRecords } from './aggregate';

/** S-1.12: a token is to renew from this many days before its expiry (collector EXPIRY_WARNING_DAYS). */
export const RENEW_WARNING_DAYS = 30;

/** What the collector keeps of a source's token (meta.sources, never the secret). */
export interface TokenState {
  credential?: string;
  auth_expired?: boolean;
  expires?: string;
}

/** Days from `today` to the token's expiry (null: no valid date). */
export function daysLeft(s: TokenState | undefined, today: string): number | null {
  const date = s?.expires && /^\d{4}-\d{2}-\d{2}$/.test(s.expires) ? s.expires : null;
  return date ? Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000) : null;
}

/** #750: the token was refused, or expires within RENEW_WARNING_DAYS days (or is past its date). */
export function renewDue(s: TokenState | undefined, today: string): boolean {
  if (!s) return false;
  if (s.auth_expired) return true;
  const left = daysLeft(s, today);
  return left !== null && left <= RENEW_WARNING_DAYS;
}

/** #750: the sources whose token is to renew, sorted (collector/reglages.py `to_renew`). */
export function toRenew(sources: Record<string, TokenState> | undefined, today: string): string[] {
  return Object.entries(sources ?? {})
    .filter(([, s]) => renewDue(s, today))
    .map(([k]) => k)
    .sort();
}

/** Radiators, this month so far: complete, estimated and incomplete days. */
export interface MonthStatus {
  expected: number;
  ok: number;
  estimated: number;
  missing: number;
}

export interface MonthInput {
  last: string;
  rooms: { id: string; category: string }[];
  records: DayRecord[];
  estimated: Set<string>;
  stopped?: { room: string; from: string }[];
}

/**
 * This month so far, radiators: complete, estimated and incomplete days (a room without value).
 * #750: one count for the pill and for État des données (« 4 jours incomplets »).
 */
export function monthStatus(input: MonthInput): MonthStatus {
  const from = `${input.last.slice(0, 8)}01`;
  const res = { expected: 0, ok: 0, estimated: 0, missing: 0 };
  // #346: a radiator switched off on purpose before the month is not expected
  const off = new Set((input.stopped ?? []).filter((s) => s.from <= from).map((s) => s.room));
  const heating = new Set(input.rooms.filter((x) => x.category === 'heating' && !off.has(x.id)).map((x) => x.id));
  const byDay = new Map<string, Set<string>>();
  const raw = rawRecords(input.records);
  for (const rec of raw) if (heating.has(rec.room) && rec.day >= from) (byDay.get(rec.day) ?? byDay.set(rec.day, new Set()).get(rec.day)!).add(rec.room);
  const active = new Set<string>();
  for (const rec of raw) if (heating.has(rec.room) && rec.day < from) active.add(rec.room);
  for (let d = from; d <= input.last; d = addDays(d, 1)) {
    for (const x of byDay.get(d) ?? []) active.add(x);
    if (!active.size) continue;
    res.expected++;
    const got = byDay.get(d) ?? new Set();
    const est = [...got].some((x) => input.estimated.has(`${x}|${d}`));
    if ([...active].some((x) => !got.has(x))) res.missing++;
    else if (est) res.estimated++;
    else res.ok++;
  }
  return res;
}

/**
 * #841: the line under « 26 / 28 jours » in État des données. The estimated days count in that
 * total, so they are said even when days are missing (« dont 6 estimés · 2 jours incomplets »):
 * before, the incomplete days hid them and 26 days read as measured (revue-code.md § 1).
 */
export function monthNote(m: Pick<MonthStatus, 'estimated' | 'missing'>): string {
  const parts = [m.estimated ? `dont ${m.estimated} estimé${m.estimated > 1 ? 's' : ''}` : '', m.missing ? dayCount(m.missing, 'incomplet') : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'tous complets';
}

export interface Freshness {
  level: 'ok' | 'warn' | 'bad';
  /** Days since the last day of data. */
  days: number;
  /** Data stopped for more than 2 days (the collection is probably broken). */
  stale: boolean;
  /** Sources whose last attempt failed. */
  failing: string[];
  /** #750: sources whose token is refused or expires within 30 days. */
  renew: string[];
  /** Days of this month estimated from a monthly total. */
  uncertain: number;
  /** #750: days of this month where a radiator has no value (État des données, « incomplets »). */
  incomplete: number;
  /** Short state in words (never the colour alone). */
  text: string;
}

const dayCount = (n: number, word: string) => `${n} jour${n > 1 ? 's' : ''} ${word}${n > 1 ? 's' : ''}`;

/**
 * #318: state of the header pill. Red: the data stopped more than 2 days ago. Orange: a token to
 * renew (#750), a source failed at its last attempt, or days of the current month incomplete or
 * estimated (the count of État des données, `monthStatus`). Green otherwise.
 * The demo is never late (its data are generated up to the day before it was built).
 */
export function freshness(o: {
  last: string | null;
  now: number;
  demo: boolean;
  sources?: Record<string, TokenState & { ok?: string; error?: string }>;
  month?: Pick<MonthStatus, 'estimated' | 'missing'>;
  /** The local day, for the expiry of the tokens (default: the UTC day of `now`). */
  today?: string;
}): Freshness {
  const failing = Object.entries(o.sources ?? {})
    .filter(([, s]) => s.error && (!s.ok || s.error > s.ok))
    .map(([k]) => k)
    .sort();
  const renew = toRenew(o.sources, o.today ?? new Date(o.now).toISOString().slice(0, 10));
  const uncertain = o.month?.estimated ?? 0;
  const incomplete = o.month?.missing ?? 0;
  const base = { failing, renew, uncertain, incomplete };
  if (!o.last) return { level: 'warn', days: 0, stale: false, ...base, text: 'pas encore de données' };
  const n = Math.max(0, Math.floor((o.now - Date.parse(`${o.last}T12:00:00Z`)) / 86_400_000));
  const stale = !o.demo && n > 2;
  const level = stale ? 'bad' : renew.length || failing.length || incomplete || uncertain ? 'warn' : 'ok';
  const text = stale
    ? `arrêtées depuis ${n} jours`
    : renew.length
      ? `${renew.length > 1 ? `${renew.length} jetons` : 'un jeton'} à renouveler`
      : failing.length
        ? `${failing.length > 1 ? `${failing.length} sources` : 'une source'} en échec`
        : incomplete
          ? `${dayCount(incomplete, 'incomplet')} ce mois-ci`
          : uncertain
            ? `${dayCount(uncertain, 'estimé')} ce mois-ci`
            : 'à jour';
  return { level, days: n, stale, ...base, text };
}
