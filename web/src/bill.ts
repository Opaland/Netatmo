// #802, #801: the whole bill of the home — « combien va me coûter l'électricité, et ma mensualité
// est-elle la bonne ? ». Pure functions (bill.test.ts); the views give the meter, the prices and
// the preferences (views/bill-state.ts).
//
// One rule, one place (AGENTS.md §5): the bill of a period is what « Recouper avec une facture »
// computes (invoice.ts, reconcile: the Linky kWh at the price of each day of the contract, a day
// without a reading at the average of the others, the subscription prorated per day), and the
// rest of the period is the one of the Accueil (home.ts, referenceRests: the same days of the
// previous years, at the pace of this one).
import { pairedPace } from './meter-gaps';
import { addDays, dayShareOfYear, minusYears, pctChange } from './aggregate';
import { MONTHS_LONG, monthShort, withUnit } from './glossary';
import { referenceRests } from './home';
import { type InvoiceData, periodDays, reconcile, tolerance } from './invoice';
import { PACE_MIN_DAYS } from './periods';

// ------------------------------------------------------------------ preferences read back
/** The monthly payments of the supplier's plan. */
export interface BillPlan {
  /** € a month. */
  monthly: number;
  /** Month of the regularisation invoice, 1 to 12 (the anniversary of the plan). */
  month: number;
  /** Payments a year: the regularisation invoice often takes the place of the twelfth. */
  count: number;
  /** What was already paid on the period on a given day, when the payment changed since: said, never guessed. */
  paid?: { eur: number; on: string };
}
export const PLAN_COUNTS = [10, 11, 12] as const;
export const DEFAULT_COUNT = 11;
/** A payment read back is kept under this (€ a month). */
export const MAX_MONTHLY = 10000;

/** A clean plan or null: what the device stored is never trusted blindly (fuzz.test.ts). */
export function validPlan(v: unknown): BillPlan | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const { monthly, month } = o;
  const count = o.count === undefined ? DEFAULT_COUNT : o.count;
  if (typeof monthly !== 'number' || !Number.isFinite(monthly) || monthly <= 0 || monthly >= MAX_MONTHLY) return null;
  if (typeof month !== 'number' || !Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!PLAN_COUNTS.some((c) => c === count)) return null;
  const p = (o.paid && typeof o.paid === 'object' ? o.paid : {}) as Record<string, unknown>;
  const said = typeof p.eur === 'number' && p.eur >= 0 && p.eur < MAX_MONTHLY * 12 && typeof p.on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.on) && !Number.isNaN(Date.parse(p.on));
  return { monthly, month, count: count as number, ...(said ? { paid: { eur: p.eur as number, on: p.on as string } } : {}) };
}

/** What the annual budget counts: the heating and the hot water without the subscription (the first budget), or the whole bill. */
export type BudgetScope = 'heat' | 'home';
export const validBudgetScope = (v: unknown): BudgetScope => (v === 'home' ? 'home' : 'heat');

// ------------------------------------------------------------------ the period billed
export interface BillPeriod {
  from: string;
  /** Last day, included. */
  end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The twelve months of the regularisation invoice of `month`: from its 1st to the eve of its return, around `last`. */
export function billingPeriod(month: number, last: string): BillPeriod {
  const y = Number(last.slice(0, 4));
  const start = last >= `${y}-${pad(month)}-01` ? y : y - 1;
  return { from: `${start}-${pad(month)}-01`, end: addDays(`${start + 1}-${pad(month)}-01`, -1) };
}

/** The calendar month of `last`. */
export const calendarMonth = (last: string): BillPeriod => ({ from: `${last.slice(0, 7)}-01`, end: new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0)).toISOString().slice(0, 10) });

/** Without a plan, the year of the budget: 1 January to 31 December. */
export const calendarYear = (last: string): BillPeriod => ({ from: `${last.slice(0, 4)}-01-01`, end: `${last.slice(0, 4)}-12-31` });

/** « 2026 », « mars 2026 à févr. 2027 ». */
export function periodLabel(p: BillPeriod): string {
  if (p.from.endsWith('-01-01') && p.end === `${p.from.slice(0, 4)}-12-31`) return p.from.slice(0, 4);
  return `${monthShort(p.from.slice(0, 7))} à ${monthShort(p.end.slice(0, 7))}`;
}

// ------------------------------------------------------------------ the bill so far
/** Why the app cannot tell the bill: it says so, and invents nothing. */
export type BillGap = 'no-meter' | 'no-price' | 'too-few-days' | 'too-many-missing' | 'no-reference';

/** Days read by the meter under which a period says nothing yet. */
export const BILL_MIN_DAYS = 7;
/** Share of the days read under which the average of the others no longer stands for the missing ones. */
export const BILL_MIN_COVERAGE = 0.5;
/** Share of the days read under which a previous year is no reference for the days to come. */
export const REF_MIN_COVERAGE = 0.9;

export interface BillSoFar {
  from: string;
  to: string;
  days: number;
  measuredDays: number;
  /** Days without a reading, estimated (« incomplet », never 0): see meter-gaps.ts. */
  missingDays: number;
  /** How they are counted, in words. */
  missingWords: string;
  /** kWh of the meter, the days without a reading included. */
  kwh: number;
  energy: number;
  subscription: number;
  total: number;
  /** €/kWh, all taxes included, over the days read. */
  avgPrice: number;
}

/**
 * What the supplier would bill for [from, to]: the invoice check asked for a period with no
 * invoice (reconcile, subscription included).
 */
export function billSoFar(from: string, to: string, d: InvoiceData): BillSoFar | BillGap {
  // without the meter, reconcile prices the radiators and the water heater: not the whole bill
  if (!d.linky.size) return 'no-meter';
  const r = reconcile({ from, to, amount: 0, kwh: null, subscription: true, estimated: false }, d);
  if (r.linkyDays < BILL_MIN_DAYS) return 'too-few-days';
  if (r.linkyDays / r.days < BILL_MIN_COVERAGE) return 'too-many-missing';
  if (r.energy === null || r.subscription === null || r.appTotal === null || r.avgPrice === null) return 'no-price';
  return { from, to, days: r.days, measuredDays: r.linkyDays, missingDays: r.missingDays, missingWords: r.missingWords, kwh: r.appKwh, energy: r.energy, subscription: r.subscription, total: r.appTotal, avgPrice: r.avgPrice };
}

// ------------------------------------------------------------------ the projection
export interface BillProjection {
  period: BillPeriod;
  soFar: BillSoFar;
  /** kWh still expected to the end of the period. */
  restKwh: number;
  restEnergy: number;
  restSubscription: number;
  /** The bill at the end of the period, and its range (« as the years before » to « at this year's pace »). */
  total: number;
  low: number;
  high: number;
  /** Previous years the rest is taken from (0 once the period is over). */
  refs: number;
  /** What the average of those years is multiplied by (1 when no pace is known). */
  ratio: number;
  /** D209: the pace of this period against each reference year (years back → ½ to 2), empty when unknown. */
  paces: Map<number, number>;
}

/** kWh of the meter over [from, to], the few days without a reading at the average; null when too many are missing. */
function meterSum(linky: Map<string, number>, from: string, to: string): number | null {
  const days = periodDays(from, to);
  let kwh = 0;
  let read = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const v = linky.get(d);
    if (v === undefined) continue;
    kwh += v;
    read++;
  }
  // #1025: a single day missing never rules a year out: over the last ten days of a month it is more
  // than one in ten, and the forecast of the month went away without a word
  const missing = days - read;
  if (!read || (missing > 1 && read / days < REF_MIN_COVERAGE) || read * 2 < days) return null;
  return (kwh / read) * days;
}

/**
 * The bill at the end of `period`, on the last day of the data: what is billed so far, plus the
 * days to come as the same days of the previous years (referenceRests, the rule of « fin de
 * période » of the Accueil), each at the pace of this period against that very year (D209, as projectYear), priced at the prices known for those days,
 * plus their subscription. The range goes from the lowest reference year « as it was » to the
 * highest « at this year's pace »: two hypotheses named, no figure invented. `known`: the paces already known
 * over a longer period, for one too short to have its own (#1019, the month).
 */
export function projectBill(period: BillPeriod, last: string, d: InvoiceData, known?: Map<number, number>): BillProjection | BillGap {
  const soFar = billSoFar(period.from, last < period.end ? last : period.end, d);
  if (typeof soFar === 'string') return soFar;
  if (last >= period.end) return { period, soFar, restKwh: 0, restEnergy: 0, restSubscription: 0, total: soFar.total, low: soFar.total, high: soFar.total, refs: 0, ratio: 1, paces: new Map() };
  let first = '';
  for (const day of d.linky.keys()) if (!first || day < first) first = day;
  let years: number[] = []; // how many years back each reference is
  let refs = referenceRests(
    (f, t) => {
      const kwh = meterSum(d.linky, f, t);
      if (kwh !== null) years.push(Number(period.end.slice(0, 4)) - Number(t.slice(0, 4)));
      return kwh;
    },
    last,
    period.end,
    first,
  );
  if (!refs.length) return 'no-reference';
  // the pace: this period against the same days of each reference year, once it is long enough to say
  // (on the days read both years: a winter month lost on one side is no change of pace)
  const paceOf = (k: number) => (minusYears(period.from, k) >= first ? pairedPace((day) => d.linky.get(day), period.from, last, PACE_MIN_DAYS, k) : null);
  const paces = new Map<number, number>();
  for (const k of years) {
    const v = known ? known.get(k) : paceOf(k);
    if (typeof v === 'number') paces.set(k, v);
  }
  // a year without a pace, beside others that have one, would bring back a usage that is over
  if (paces.size) {
    refs = refs.filter((_, i) => paces.has(years[i]));
    years = years.filter((k) => paces.has(k));
  }
  const pace = (i: number) => paces.get(years[i]) ?? 1;
  // the days to come: the price announced for each (a new tariff counts for its days), and their subscription
  const s = Math.min(1, Math.max(0, d.offShare));
  // each price weighs the kWh its day had in the reference years: a winter price counts for a winter
  // at the pace of each, as restKwh
  const usual = (day: string) => {
    const read = years.flatMap((k, i) => {
      const v = d.linky.get(minusYears(day, k));
      return v === undefined ? [] : [v * pace(i)];
    });
    return read.length ? read.reduce((a, b) => a + b, 0) / read.length : null;
  };
  let price = 0;
  let priced = 0;
  let read = 0;
  let flat = 0;
  let unread = 0; // days read in none of the reference years: their count, and the sum of their prices
  let unreadPrice = 0;
  let restSubscription = 0;
  for (let day = addDays(last, 1); day <= period.end; day = addDays(day, 1)) {
    const p = d.priceAt(day);
    if (!p) continue;
    const unitOf = s * p.hc + (1 - s) * p.hp;
    const kwh = usual(day);
    if (kwh === null) {
      unread++;
      unreadPrice += unitOf;
    } else {
      price += kwh * unitOf;
      priced += kwh;
      read++;
    }
    flat += unitOf;
    restSubscription += dayShareOfYear(p.fixedYear, day);
  }
  // a day that was not read weighs an average one, as in meterSum: a price of its own still counts
  const typical = read ? priced / read : 0;
  const days = read + unread;
  const unit = priced ? (price + typical * unreadPrice) / (priced + typical * unread) : days ? flat / days : soFar.avgPrice;
  const mean = refs.reduce((a, b) => a + b, 0) / refs.length;
  const at = (kwh: number) => soFar.total + kwh * unit + restSubscription;
  const restKwh = refs.reduce((a, kwh, i) => a + kwh * pace(i), 0) / refs.length;
  return {
    period,
    soFar,
    restKwh,
    restEnergy: restKwh * unit,
    restSubscription,
    total: at(restKwh),
    low: at(Math.min(...refs.map((kwh, i) => kwh * Math.min(1, pace(i))))),
    high: at(Math.max(...refs.map((kwh, i) => kwh * Math.max(1, pace(i))))),
    refs: refs.length,
    ratio: mean > 0 ? restKwh / mean : 1,
    paces,
  };
}

// ------------------------------------------------------------------ monthly payments (#802)
export interface Regularisation {
  /** What the plan pays over the period. */
  paid: number;
  /** Projected bill − payments: positive to pay, negative refunded. */
  due: number;
  low: number;
  high: number;
  /** Under the tolerance of the invoice check: the payments are right. */
  settled: boolean;
}

/**
 * Payments still to come after the month of `day` (that month's is taken as paid). The plan debits
 * `count` months, taken to be the first of the period: the months without a debit are the last ones
 * (an assumption, D193, to be confirmed by the owner).
 */
export function paymentsLeft(plan: BillPlan, period: BillPeriod, day: string): number {
  const rank = (d: string) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const made = Math.max(0, rank(day) - rank(period.from) + 1);
  return Math.max(0, plan.count - made);
}

/** What is paid over the period: every payment of the plan, or what was said to be paid and the payments since. */
export function paidOver(plan: BillPlan, period?: BillPeriod): number {
  const { paid } = plan;
  if (!paid || !period || paid.on < period.from || paid.on > period.end) return plan.monthly * plan.count;
  return paid.eur + paymentsLeft(plan, period, paid.on) * plan.monthly;
}

/** The payment that would settle THIS period from now on, and how many are left; null when none is, or when nothing is to settle. */
export function settleMonthly(p: { total: number; period: BillPeriod }, plan: BillPlan, last: string): { monthly: number; left: number; over: number } | null {
  const left = paymentsLeft(plan, p.period, last);
  const paid = paidOver(plan, p.period);
  if (!left || Math.abs(p.total - paid) <= tolerance(p.total)) return null;
  const monthly = (p.total - paid) / left + plan.monthly;
  // paid more than the whole bill already: even without another payment, `over` comes back
  return { monthly: Math.max(0, Math.ceil(monthly - 1e-9)), left, over: Math.max(0, -monthly * left) };
}

/**
 * The payment changes on `day`: what the old plan had paid by then stays paid at the old amount (the
 * new one never rewrites the months gone), else following the advice of settleMonthly would undo it.
 */
export function changedMonthly(old: BillPlan, monthly: number, day: string): BillPlan {
  const period = billingPeriod(old.month, day);
  const eur = Math.max(0, paidOver(old, period) - paymentsLeft(old, period, day) * old.monthly);
  return { ...old, monthly, paid: { eur: Math.round(eur * 100) / 100, on: day } };
}

/**
 * #1052: whether a new payment typed for the same period is ambiguous. A correction (the old one was
 * mistyped) and a change (it applies from `day` on) only differ when something was paid at the old amount.
 */
export const asksWhich = (old: BillPlan, monthly: number, day: string): boolean =>
  old.monthly !== monthly && (changedMonthly(old, monthly, day).paid?.eur ?? 0) > 0;

/** #1052: the old payment was mistyped: the new one stands for the whole period; what was said to be paid stays. */
export function correctedMonthly(old: BillPlan, monthly: number, day: string): BillPlan {
  const { paid, ...rest } = old;
  return { ...rest, monthly, ...(paid && paid.on >= billingPeriod(old.month, day).from ? { paid } : {}) };
}

/** Why there is something to pay: the bill against the one of the twelve months before. Empty when it says nothing. */
export function whyDue(r: Regularisation, total: number, before: number | null): string {
  const pct = before === null ? null : pctChange(total, before);
  if (r.settled || r.due <= 0 || before === null || pct === null) return '';
  const was = `la période précédente (${eur(before)} d’après l’appli)`;
  if (pct >= 3) {
    const low = before - r.paid > tolerance(before);
    return `La facture prévue monte de ${nf0.format(pct)} % face à ${was}${low ? '. Les mensualités étaient déjà trop basses sans cette hausse' : ', et les mensualités n’ont pas suivi'}.`;
  }
  return `La facture prévue ${pct <= -3 ? `baisse de ${nf0.format(-pct)} %` : 'est au même niveau'} face à ${was} : ce reste à payer vient de mensualités trop basses, pas d’une hausse.`;
}

export function regularisation(p: { total: number; low: number; high: number; period?: BillPeriod }, plan: BillPlan): Regularisation {
  const paid = paidOver(plan, p.period);
  const due = p.total - paid;
  return { paid, due, low: p.low - paid, high: p.high - paid, settled: Math.abs(due) <= tolerance(p.total) };
}

/** The monthly payment that would leave nothing to settle, rounded up to the euro. */
export const fairMonthly = (total: number, count: number): number => Math.ceil(total / count - 1e-9);

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const eur = (v: number) => withUnit(nf0.format(Math.round(Math.abs(v))), '€');
const inMonth = (month: number) => `en ${MONTHS_LONG[month - 1]}`;

/** « ≈ 140 € à payer en mars », « ≈ 60 € remboursés en mars », « régularisation proche de zéro en mars ». */
export function regularisationText(r: Regularisation, month: number): string {
  if (r.settled) return `régularisation proche de zéro ${inMonth(month)}`;
  return `≈ ${eur(r.due)} ${r.due > 0 ? 'à payer' : 'remboursés'} ${inMonth(month)}`;
}

/** The range of a regularisation, in the order of the amounts written; empty when both ends read the same. */
export function rangeText(low: number, high: number): string {
  const [a, b] = [Math.round(low), Math.round(high)];
  if (a === b) return '';
  if (a >= 0) return `entre ${eur(a)} et ${eur(b)} à payer`;
  if (b <= 0) return `entre ${eur(b)} et ${eur(a)} remboursés`;
  return `entre ${eur(a)} remboursés et ${eur(b)} à payer`;
}

// ------------------------------------------------------------------ budget alert (#801)
/** The projection must exceed the budget by this share before the alert starts (the noise of a projection). */
export const BUDGET_ALERT_MARGIN = 0.05;

/**
 * #801: is the alert « budget dépassé en projection » on? It starts once the projection exceeds
 * the budget by BUDGET_ALERT_MARGIN, and stays (`was`) until the projection is back under the
 * budget: a projection that hovers around the budget does not blink from one day to the next.
 */
export function budgetAlert(was: boolean, projected: number, budget: number): boolean {
  if (!Number.isFinite(projected) || !Number.isFinite(budget) || budget <= 0) return false;
  if (projected > budget * (1 + BUDGET_ALERT_MARGIN)) return true;
  if (projected <= budget) return false;
  return was;
}

/** What a budget counts, in the words of its label (one total per scope on a screen: #749, #886). */
export const BUDGET_SCOPE_WORDS: Record<BudgetScope, string> = {
  heat: 'chauffage et eau chaude, hors abonnement',
  home: 'facture du logement, abonnement compris',
};

// ------------------------------------------------------------------ words
/** Why there is no bill (or no projection), said to who reads: nothing is invented in its place. */
export function gapText(g: BillGap): string {
  switch (g) {
    case 'no-meter':
      return 'Sans compteur Linky, l’appli ne connaît que le chauffage et l’eau chaude : elle ne peut pas dire la facture entière du logement.';
    case 'no-price':
      return 'Aucun prix connu sur cette période : renseignez votre contrat ou vos prix pour chiffrer la facture.';
    case 'too-few-days':
      return `La période commence : moins de ${BILL_MIN_DAYS} jours relevés par le compteur Linky. Rien n’est estimé avant.`;
    case 'too-many-missing':
      return 'Plus de la moitié des jours de la période n’ont pas de relevé Linky : la facture n’est pas estimée sur si peu.';
    default:
      return 'Pas d’année précédente relevée par le compteur Linky sur les jours à venir : la facture à ce jour est connue, pas sa projection.';
  }
}

export interface BillTile {
  /** « Facture du logement, mars 2026 à févr. 2027, abonnement compris ». */
  label: string;
  /** « ≈ 2 510 € ». */
  value: string;
  /** « dont novembre, au 8 : 61 €, ≈ 240 € à la fin du mois » (empty when the month cannot be told yet). */
  month: string;
  /** The regularisation expected, or the question that leads to the detail. */
  line: string;
}

/** « dont novembre, au 8 : 61 €, ≈ 240 € à la fin du mois » (empty when the month cannot be told yet). */
export function monthText(month: BillSoFar | null, monthEnd: BillProjection | null): string {
  if (!month) return '';
  const day = Number(month.to.slice(8, 10));
  return `dont ${MONTHS_LONG[Number(month.to.slice(5, 7)) - 1]}, au ${day === 1 ? '1er' : day}\u00a0: ${eur(month.total)}${monthEnd?.refs ? `, ≈ ${eur(monthEnd.total)} à la fin du mois` : ''}`;
}

/** The words of the tile « Facture du logement » of the Accueil: the scope of each amount is in its label. */
export function billTile(p: BillProjection, month: BillSoFar | null, plan: BillPlan | null, monthEnd: BillProjection | null = null): BillTile {
  return {
    label: `Facture du logement, ${periodLabel(p.period)}, abonnement compris`,
    value: `${p.refs ? '≈ ' : ''}${eur(p.total)}`,
    month: monthText(month, monthEnd),
    line: plan ? `Régularisation\u00a0: ${regularisationText(regularisation(p, plan), plan.month)}` : 'Ma mensualité est-elle la bonne ?',
  };
}
