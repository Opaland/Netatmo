// Direction D (D140), « À faire »: what calls for an action on the Accueil, as one
// short list of rows to touch, in place of stacked alerts. Pure: the views give the items.
import { BUDGET_SCOPE_WORDS, type BudgetScope } from './bill';
import { withUnit } from './glossary';

export type TodoState = 'bad' | 'warn' | 'info';

export interface TodoItem {
  /** One item per key: a source that speaks again replaces its item. */
  key: string;
  /** Order of the list: the lowest first (what is urgent before what is useful). */
  rank: number;
  state: TodoState;
  /** What to do, or what is wrong, in a few words: the row is touched to act. */
  title: string;
  /** Why, in one sentence. */
  sub: string;
  /** Where it is done. */
  href: string;
}

/** Ranks of the sources: a home that is cold, then data that stop, then money. */
export const TODO_RANK = { cold: 1, offline: 2, renew: 3, tariff: 4, budget: 5, gains: 6 } as const;

/** D166: the gain is left out beside four rows more urgent (the Accueil holds in three screens, #311). */
const ROWS_WITH_GAIN = 4;

/** The items in the order of the list, one per key (the last given wins). */
export function orderTodo(items: TodoItem[]): TodoItem[] {
  const byKey = new Map<string, TodoItem>();
  for (const x of items) byKey.set(x.key, x);
  if (byKey.size > ROWS_WITH_GAIN) byKey.delete('gains');
  return [...byKey.values()].sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key));
}

/** « A », « A et B », « A, B et C ». */
export const namesList = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`);

/**
 * The rooms out of reach as one item: one room goes to its page, several to the list of rooms
 * (the list stays short: #311, the Accueil holds in three screens).
 */
export function offlineItem(rooms: { name: string; since: string; href: string }[], allHref: string): TodoItem | null {
  if (!rooms.length) return null;
  const one = rooms.length === 1;
  return {
    key: 'offline',
    rank: TODO_RANK.offline,
    state: 'warn',
    title: one ? 'Radiateur hors ligne' : `${rooms.length} radiateurs hors ligne`,
    sub: one ? `${rooms[0].name}, depuis le ${rooms[0].since}` : namesList(rooms.map((r) => r.name)),
    href: one ? rooms[0].href : allHref,
  };
}

/**
 * The tokens to renew as one item; `lines` are their sentences (« Linky : expire le 12 nov. »).
 * #910: one source says its sentence, several say their names only (the detail is on the page
 * the row leads to).
 */
export function renewItem(lines: string[], href: string): TodoItem | null {
  if (!lines.length) return null;
  const said = lines.length > 1 ? namesList(lines.map((l) => l.split(' : ')[0])) : lines[0];
  return {
    key: 'renew',
    rank: TODO_RANK.renew,
    state: 'warn',
    title: lines.length > 1 ? `Renouveler ${lines.length} jetons` : 'Renouveler un jeton',
    sub: said.endsWith('.') ? said : `${said}.`,
    href,
  };
}

/** « 3 jours », or « 2 à 9 jours » when the rooms have not been cold for as long. */
export function daysSpan(days: number[]): string {
  const lo = Math.min(...days);
  const hi = Math.max(...days);
  return lo === hi ? `${hi} jour${hi > 1 ? 's' : ''}` : `${lo} à ${hi} jours`;
}

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const eur = (v: number) => withUnit(nf0.format(Math.round(v)), '€');

/**
 * #801: the year heads above the budget (bill.ts, budgetAlert: with its margin, so that the row
 * does not come and go). What the budget counts is said with the amounts (#749: a total, a scope).
 */
export function budgetItem(o: { year: number; scope: BudgetScope; projected: number; budget: number }, href: string): TodoItem {
  const words = BUDGET_SCOPE_WORDS[o.scope];
  return {
    key: 'budget',
    rank: TODO_RANK.budget,
    state: 'warn',
    title: `Budget ${o.year} dépassé en projection`,
    sub: `${words[0].toUpperCase()}${words.slice(1)}\u00a0: ≈ ${eur(o.projected)} prévus pour un budget de ${eur(o.budget)}.`,
    href,
  };
}
