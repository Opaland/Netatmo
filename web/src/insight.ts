// AI analysis helpers (pure, no DOM): usefulness votes kept on this device (S-5.8),
// usage and cost line, pseudonym legend (S-5.7).
import { escapeHtml } from './charts';
import type { InsightUsage } from './data';
import { MONTHS_LONG } from './glossary';
import { lsKey } from './scope';

export type Vote = 'up' | 'down';
export type Votes = Record<string, Vote>; // analysed month "YYYY-MM" -> vote

const KEY = lsKey('insight-votes');

/**
 * Whether an analysis can be voted on: one of a month (« 2026-11 »), the key of the votes. #753: the
 * demo's example (period « exemple ») cannot, and ⚙ Sources then does not invite to vote either.
 */
export const votable = (period: string): boolean => /^\d{4}-\d{2}$/.test(period);

export function validVotes(v: unknown): Votes {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter(([k, x]) => votable(k) && (x === 'up' || x === 'down'))) as Votes;
}

export function loadVotes(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Votes {
  try {
    return validVotes(JSON.parse(storage?.getItem(KEY) ?? '{}'));
  } catch {
    return {};
  }
}

/** Records (or clears, with null) the vote for one analysed month; returns the new votes. */
/** #1013: « Analyse de novembre 2026 »; « Analyse du mois » for a period that is no month (the demo's example). */
export function insightTitle(period: string): string {
  const m = votable(period) ? MONTHS_LONG[Number(period.slice(5)) - 1] : undefined;
  if (!m) return 'Analyse du mois';
  return `Analyse ${/^[aeiouo]/.test(m) ? 'd’' : 'de '}${m} ${period.slice(0, 4)}`;
}

export function saveVote(period: string, vote: Vote | null, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): Votes {
  const votes = loadVotes(storage);
  if (vote) votes[period] = vote;
  else delete votes[period];
  try {
    storage?.setItem(KEY, JSON.stringify(votes));
  } catch {
    /* private browsing: the vote lasts for this page only */
  }
  return votes;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

const monthsBack = (month: string, n: number) => {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 - n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/**
 * ADR-5: analyses of the last 3 months (the 3 months before the current one, the
 * analysis of month M being written early in M+1) judged useful on this device.
 */
export function usefulRate(votes: Votes, today: string): { useful: number; rated: number; months: string[] } {
  const cur = today.slice(0, 7);
  const months = [3, 2, 1].map((n) => monthsBack(cur, n));
  const rated = months.filter((m) => votes[m]);
  return { useful: rated.filter((m) => votes[m] === 'up').length, rated: rated.length, months };
}

const nf = (digits: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits });
const money = (v: number) => nf(v < 0.1 ? 3 : 2).format(v);

/** "claude-opus-5-5 · 1 requête · 3 000 jetons (2 000 en entrée, 1 000 en sortie) · environ 0,024 € (0,028 $)". */
export function usageLine(model: string, u: InsightUsage | undefined): string {
  if (!u) return `Modèle ${model} · jetons et coût non mesurés pour cette analyse (antérieure à la v1.3)`;
  const served = u.served_by?.length ? u.served_by.join(', ') : model;
  const input = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  return [
    `Modèle ${served}`,
    `${u.requests} requête${u.requests > 1 ? 's' : ''}`,
    `${nf(0).format(input + u.output_tokens)} jetons (${nf(0).format(input)} en entrée, ${nf(0).format(u.output_tokens)} en sortie)`,
    `coût estimé ${money(u.cost_eur)} € (${money(u.cost_usd)} $ au tarif public)`,
  ].join(' · ');
}

/** "Pièce A = Salon" pairs: rooms first, then sensors, A…Z before AA. */
export function pseudonymLegend(map: Record<string, string> | undefined): [string, string][] {
  const rank = (s: string) => [s.startsWith('Pièce') ? 0 : 1, s.length] as const;
  return Object.entries(map ?? {}).sort(([a], [b]) => {
    const [ra, rb] = [rank(a), rank(b)];
    return ra[0] - rb[0] || ra[1] - rb[1] || a.localeCompare(b);
  });
}

/** First sentence of the monthly analysis, without the markdown marks (« Un mois plus sobre… »). */
export function firstSentence(md: string, max = 90): string {
  const line =
    md
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#') && !l.startsWith('|') && !l.startsWith('---')) ?? '';
  const plain = line.replace(/^[-*>]\s+/, '').replace(/[*_`]/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  const s = /^(.*?[.!?])(\s|$)/.exec(plain)?.[1] ?? plain;
  return s.length > max ? `${(/^(.*[^\d\s]|.*\d(?=\s\D))\s.*$/.exec(s.slice(0, max))?.[1] ?? s.slice(0, max - 1)).replace(/[\s,;:]+$/, '')}…` : s;
}

/** #729: the budget guards of the calls to Claude, as the collection keeps them (meta.ia_budget, written
 * by collector/claude_budget.py; the ledger counts in UTC days and months). */
export interface IaBudget {
  months?: Record<string, { calls?: number; cost_usd?: number }>;
  days?: Record<string, { calls?: number }>;
  limits?: { day_calls?: number; month_usd?: number };
  breaker?: { since?: string; reason?: string };
  /** The lines of the issue « IA bloquée », the same text here (guard, date, how to rearm, no amount). */
  alerts?: string[];
}

export interface IaBudgetState {
  spent: number;
  cap: number | null;
  callsToday: number;
  capToday: number | null;
  breaker: boolean;
  alerts: string[];
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** What the app says of the AI budget (null: the collection never kept one). Read defensively: the meta
 * is decrypted data, a wrong type reads as nothing, never as an exception. */
export function iaBudgetState(b: unknown, now: Date): IaBudgetState | null {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const x = b as IaBudget;
  const iso = now.toISOString();
  const month = x.months?.[iso.slice(0, 7)];
  const day = x.days?.[iso.slice(0, 10)];
  return {
    spent: count(month?.cost_usd) ?? 0,
    cap: count(x.limits?.month_usd),
    callsToday: count(day?.calls) ?? 0,
    capToday: count(x.limits?.day_calls),
    breaker: !!x.breaker && typeof x.breaker === 'object',
    alerts: Array.isArray(x.alerts) ? x.alerts.filter((a): a is string => typeof a === 'string') : [],
  };
}

/** « dépense estimée du mois 0,42 $ sur 2,00 $ (IA_BUDGET_MOIS_USD) · 3 appels aujourd'hui sur 20 (IA_MAX_APPELS_JOUR) · disjoncteur armé ». */
export function iaBudgetLine(s: IaBudgetState): string {
  const usd = (v: number) => `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} $`;
  return [
    `dépense estimée du mois ${usd(s.spent)}${s.cap !== null ? ` sur ${usd(s.cap)} (IA_BUDGET_MOIS_USD)` : ''}`,
    `${s.callsToday} appel${s.callsToday > 1 ? 's' : ''} aujourd’hui${s.capToday !== null ? ` sur ${s.capToday} (IA_MAX_APPELS_JOUR)` : ''}`,
    s.breaker ? 'disjoncteur coupé' : 'disjoncteur armé',
  ].join(' · ');
}

/**
 * « Voir exactement ce qui a été envoyé à l'IA »: the facts of a note, in the one block every AI text
 * uses. It scrolls (style.css .facts-json), so it takes the focus and has a name (v3.1 review: axe
 * « scrollable-region-focusable » once the <details> is open).
 */
export const sentFacts = (facts: unknown): string =>
  `<pre class="facts-json" tabindex="0" role="group" aria-label="Données envoyées à l'IA">${escapeHtml(JSON.stringify(facts, null, 2))}</pre>`;
