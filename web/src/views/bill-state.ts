// #802, #801: the whole bill of the home, as the screens read it (the tile of the Accueil, the
// page « Ma facture », ⚙ Objectifs et alertes, the budget): the meter,
// the prices of the contract and the preferences of this device given to the pure rules of
// bill.ts. One place, so that two screens never give two bills.
import { addDays, minusYears } from '../aggregate';
import { ds } from '../app';
import {
  type BillGap,
  type BillPeriod,
  type BillPlan,
  type BillProjection,
  type BillSoFar,
  type BudgetScope,
  billSoFar,
  billingPeriod,
  calendarMonth,
  calendarYear,
  projectBill,
} from '../bill';
import type { InvoiceData } from '../invoice';
import { homeSplits } from './day-splits';
import { LS_BUDGET, LS_PLAN, budgetPref, budgetScopePref, planPref, readPref, sourceKey } from '../money';
import { tenant } from '../tenant';
import { costAvailable, dayPrices, lastDay } from '../ui';

/** The page that shows the bill whole (Outils → Vérifier). */
export const BILL_HREF = '#outils-facture';

/**
 * The demo (made-up home): a plan and a budget, so that its screens show a regularisation and a
 * budget followed; they give way to what the visitor types (a field emptied stays empty).
 */
export const DEMO_PLAN: BillPlan = { monthly: 180, month: 3, count: 11 };
export const DEMO_BUDGET = 2300;
const demo = () => ds!.source === 'demo';

/** The monthly payments known on this device (the demo's when nothing was typed there). */
export const billPlan = (): BillPlan | null => (demo() && readPref(sourceKey(LS_PLAN, ds!.source)) === null ? DEMO_PLAN : planPref(ds!.source));

/** The annual budget and what it counts (the demo's, on the whole bill, when nothing was typed there). */
export function billBudget(): { budget: number; scope: BudgetScope } | null {
  if (demo() && readPref(sourceKey(LS_BUDGET, ds!.source)) === null) return ds!.linky.size ? { budget: DEMO_BUDGET, scope: 'home' } : null;
  const budget = budgetPref(ds!.source);
  return budget ? { budget, scope: budgetScopePref(ds!.source) } : null;
}

/**
 * How a kWh of the meter is priced, for the invoice check (views/invoice.ts) and for the bill: the
 * price of each day (#252: the shared contract, the manual prices) and the off-peak share of the day,
 * the one the offers are compared with (#1020; irrelevant for a single-price offer).
 */
export function meterPricing(): Pick<InvoiceData, 'priceAt' | 'offShare' | 'offAt'> {
  const off = new Map<string, number>();
  let hc = 0;
  let all = 0;
  for (const s of homeSplits()) {
    const kwh = s.hc + s.hp;
    if (kwh > 0) off.set(s.day, s.hc / kwh), (hc += s.hc), (all += kwh);
  }
  return { priceAt: dayPrices(), offShare: all > 0 ? hc / all : 0.3, offAt: (day) => off.get(day) };
}

/**
 * The energy of the meter over [from, to] (the days of `skip` left out), in euros, at the prices of
 * those days, or with `yearBefore` at the prices of the same days a year earlier: the difference is
 * what the price alone changed. Null when a day has no reading or no price.
 */
export function meterEnergy(from: string, to: string, skip: Set<string>, yearBefore = false): number | null {
  const { linky, priceAt, offAt, offShare } = billInputs();
  let sum = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (skip.has(d)) continue;
    const kwh = linky.get(d);
    const p = priceAt(yearBefore ? minusYears(d) : d);
    if (kwh === undefined || !p) return null;
    const off = offAt?.(d) ?? offShare;
    sum += kwh * (off * p.hc + (1 - off) * p.hp);
  }
  return sum;
}

/**
 * What the bill of a period is computed from. A tenant has neither the meter nor the contract of
 * the holder (S-12.6): no whole bill; without prices, no price row (never a bill of 0 €).
 */
export function billInputs(): InvoiceData {
  const pricing = meterPricing();
  return {
    linky: tenant().on ? new Map() : ds!.linky,
    heat: new Map(),
    water: new Map(),
    ...pricing,
    priceAt: costAvailable() ? pricing.priceAt : () => null,
  };
}

/** The period the bill is told over: the twelve months of the plan, else the calendar year. */
export const billPeriod = (plan: BillPlan | null = billPlan()): BillPeriod => (plan ? billingPeriod(plan.month, lastDay()) : calendarYear(lastDay()));

export interface BillNow {
  plan: BillPlan | null;
  period: BillPeriod;
  /** The bill at the end of the period, or why it cannot be told. */
  projection: BillProjection | BillGap;
  /** The bill so far, known even without a projection. */
  soFar: BillSoFar | BillGap;
  /** The current month so far (null: too few days to tell). */
  month: BillSoFar | null;
  /** #1019: that month at its end, at the paces of the period when known (null: not told). */
  monthEnd: BillProjection | null;
  /** The bill of the twelve months before, whole (null: not read, or not priced). */
  before: number | null;
}

/** The bill of the home on the last day of the data. */
export function billNow(): BillNow {
  const plan = billPlan();
  const period = billPeriod(plan);
  const last = lastDay();
  const d = billInputs();
  const projection = projectBill(period, last, d);
  const soFar = typeof projection === 'string' ? billSoFar(period.from, last, d) : projection.soFar;
  const month = billSoFar(`${last.slice(0, 8)}01`, last, d);
  // #1025: the month follows its own readings: the year not told (a hole in January) does not hide it
  const monthEnd = projectBill(calendarMonth(last), last, d, typeof projection === 'string' ? undefined : projection.paces);
  const past = plan ? billSoFar(minusYears(period.from), minusYears(period.end), d) : null;
  return { plan, period, before: past && typeof past !== 'string' && past.missingDays <= past.days / 10 ? past.total : null, projection, soFar, month: typeof month === 'string' ? null : month, monthEnd: typeof monthEnd === 'string' ? null : monthEnd };
}

/** The bill of the calendar year, the one a budget on the whole bill is set against. */
export const yearBill = (): BillProjection | BillGap => projectBill(calendarYear(lastDay()), lastDay(), billInputs());
