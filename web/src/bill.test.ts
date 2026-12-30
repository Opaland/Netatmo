// #802, #801: the whole bill of the home, its projection, the monthly payments and the budget alert.
// Every rule below was seen red first (the module did not exist), then again by removing its
// guard: the prorata of the subscription, the price of each day, the days without a reading
// counted at the average (never 0), the reference year left out when it has holes, the
// hysteresis of the alert.
import { describe, expect, it } from 'vitest';
import { addDays } from './aggregate';
import type { TrveRow } from './analysis';
import {
  BILL_MIN_DAYS,
  BUDGET_ALERT_MARGIN,
  type BillProjection,
  type BillSoFar,
  billSoFar,
  billTile,
  gapText,
  billingPeriod,
  budgetAlert,
  calendarMonth,
  calendarYear,
  fairMonthly,
  periodLabel,
  projectBill,
  rangeText,
  regularisation,
  regularisationText,
  validBudgetScope,
  validPlan,
  asksWhich,
  changedMonthly,
  paymentsLeft,
  correctedMonthly,
  paidOver,
  settleMonthly,
  whyDue,
} from './bill';
import type { InvoiceData } from './invoice';

const row = (from: string, to: string | null, price: number, fixedYear: number): TrveRow => ({ from, to, kva: 9, fixedYear, hc: price, hp: price });
const priceOf = (rows: TrveRow[]) => (day: string) => rows.find((r) => r.from <= day && (!r.to || day <= r.to)) ?? null;
/** One flat price for ever: 0,20 €/kWh, 365 € of subscription a year (1 € a day of a common year). */
const FLAT = priceOf([row('2000-01-01', null, 0.2, 365)]);

function linky(from: string, to: string, kwh: number | ((day: string) => number), skip: string[] = []): Map<string, number> {
  const m = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) if (!skip.includes(d)) m.set(d, typeof kwh === 'number' ? kwh : kwh(d));
  return m;
}
const data = (l: Map<string, number>, priceAt = FLAT, offShare = 0): InvoiceData => ({ linky: l, heat: new Map(), water: new Map(), priceAt, offShare });
/** The texts with plain spaces (the amounts are written with no-break spaces). */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');
const ok = <T extends object>(v: T | string): T => {
  if (typeof v === 'string') throw new Error(`attendu un résultat, reçu « ${v} »`);
  return v;
};

describe('billingPeriod (#802)', () => {
  it('runs from the 1st of the regularisation month to the eve of its return, around the last day', () => {
    expect(billingPeriod(3, '2026-12-26')).toEqual({ from: '2026-03-01', end: '2027-02-28' });
    expect(billingPeriod(3, '2027-02-28')).toEqual({ from: '2026-03-01', end: '2027-02-28' });
    expect(billingPeriod(3, '2026-03-01')).toEqual({ from: '2026-03-01', end: '2027-02-28' });
  });
  it('ends on 29 February in a leap year', () => {
    expect(billingPeriod(3, '2027-03-01')).toEqual({ from: '2027-03-01', end: '2028-02-29' });
  });
  it('is the calendar year for January', () => {
    expect(billingPeriod(1, '2026-06-15')).toEqual(calendarYear('2026-06-15'));
    expect(calendarYear('2026-06-15')).toEqual({ from: '2026-01-01', end: '2026-12-31' });
  });
  it('is named with its two ends', () => {
    expect(plain(periodLabel({ from: '2026-03-01', end: '2027-02-28' }))).toBe('mars 2026 à févr. 2027');
    expect(plain(periodLabel({ from: '2026-01-01', end: '2026-12-31' }))).toBe('2026');
  });
});

describe('billSoFar: energy of the meter at the price of each day, plus the subscription', () => {
  it('adds the energy and the subscription prorated per day', () => {
    const b = ok<BillSoFar>(billSoFar('2026-06-01', '2026-06-30', data(linky('2026-06-01', '2026-06-30', 10))));
    expect(b.kwh).toBeCloseTo(300, 6);
    expect(b.energy).toBeCloseTo(60, 6);
    expect(b.subscription).toBeCloseTo(30, 6); // 30 days at 365 € / 365 days
    expect(b.total).toBeCloseTo(90, 6);
    expect(b.missingDays).toBe(0);
  });
  it('prorates the subscription over the 366 days of a leap year', () => {
    const b = ok<BillSoFar>(billSoFar('2028-02-01', '2028-02-29', data(linky('2028-02-01', '2028-02-29', 10))));
    expect(b.subscription).toBeCloseTo((29 * 365) / 366, 6);
  });
  it('prices each day at the price in force that day (a change during the period)', () => {
    const p = priceOf([row('2000-01-01', '2026-06-30', 0.2, 365), row('2026-07-01', null, 0.3, 730)]);
    const b = ok<BillSoFar>(billSoFar('2026-06-21', '2026-07-10', data(linky('2026-06-21', '2026-07-10', 10), p)));
    expect(b.energy).toBeCloseTo(10 * 10 * 0.2 + 10 * 10 * 0.3, 6);
    expect(b.subscription).toBeCloseTo(10 * 1 + 10 * 2, 6);
  });
  it('prices the off-peak share at the off-peak price', () => {
    const p = (): TrveRow => ({ from: '2000-01-01', to: null, kva: 9, fixedYear: 0, hc: 0.1, hp: 0.3 });
    const b = ok<BillSoFar>(billSoFar('2026-06-01', '2026-06-10', data(linky('2026-06-01', '2026-06-10', 10), p, 0.25)));
    expect(b.energy).toBeCloseTo(100 * (0.25 * 0.1 + 0.75 * 0.3), 6);
  });
  it('covers a period over two years, each day in its own year', () => {
    // 2027 has 365 days, 2028 has 366: 31 days of December, 31 of January
    const b = ok<BillSoFar>(billSoFar('2027-12-01', '2028-01-31', data(linky('2027-12-01', '2028-01-31', 10))));
    expect(b.days).toBe(62);
    expect(b.subscription).toBeCloseTo(31 + (31 * 365) / 366, 6);
  });
  it('counts a day without a reading at the average of the others: « incomplet », never 0', () => {
    const b = ok<BillSoFar>(billSoFar('2026-06-01', '2026-06-30', data(linky('2026-06-01', '2026-06-30', 10, ['2026-06-10', '2026-06-11', '2026-06-30']))));
    expect(b.missingDays).toBe(3);
    expect(b.measuredDays).toBe(27);
    expect(b.kwh).toBeCloseTo(300, 6);
    expect(b.energy).toBeCloseTo(60, 6);
    expect(b.subscription).toBeCloseTo(30, 6); // the subscription is owed on a day without a reading
  });
  it('says why it cannot tell, and invents nothing', () => {
    expect(billSoFar('2026-06-01', '2026-06-30', data(new Map()))).toBe('no-meter');
    expect(billSoFar('2026-06-01', '2026-06-30', data(linky('2026-06-01', addDays('2026-06-01', BILL_MIN_DAYS - 2), 10)))).toBe('too-few-days');
    // ten days read out of thirty: more than half the period is unknown
    expect(billSoFar('2026-06-01', '2026-06-30', data(linky('2026-06-01', '2026-06-10', 10)))).toBe('too-many-missing');
    expect(billSoFar('2026-06-01', '2026-06-30', data(linky('2026-06-01', '2026-06-30', 10), () => null))).toBe('no-price');
  });
  it('keeps a short start of period: seven days read are enough', () => {
    const b = ok<BillSoFar>(billSoFar('2026-06-01', '2026-06-07', data(linky('2026-06-01', '2026-06-07', 10))));
    expect(b.total).toBeCloseTo(70 * 0.2 + 7, 6);
  });
});

describe('projectBill: the rest of the period as in the previous years (the rule of the Accueil)', () => {
  const year = calendarYear('2026-06-30');
  it('adds the rest of the period of the year before, at the pace of this one', () => {
    // 2025: 10 kWh a day; 2026: 12 kWh a day, to 30 June (181 days); 184 days left
    const l = linky('2025-01-01', '2026-06-30', (d) => (d < '2026-01-01' ? 10 : 12));
    const p = ok<BillProjection>(projectBill(year, '2026-06-30', data(l)));
    expect(p.ratio).toBeCloseTo(1.2, 6);
    expect(p.restKwh).toBeCloseTo(184 * 10 * 1.2, 6);
    expect(p.total).toBeCloseTo(181 * 12 * 0.2 + 184 * 10 * 1.2 * 0.2 + 365, 6);
    // the range: between « as last year » and « at this year's pace »
    expect(p.low).toBeCloseTo(181 * 12 * 0.2 + 184 * 10 * 0.2 + 365, 6);
    expect(p.high).toBeCloseTo(p.total, 6);
    expect(p.refs).toBe(1);
  });
  it('takes the range from the reference years when they differ', () => {
    const l = linky('2024-01-01', '2026-06-30', (d) => (d < '2025-01-01' ? 8 : 10));
    const p = ok<BillProjection>(projectBill(year, '2026-06-30', data(l)));
    expect(p.refs).toBe(2);
    expect([...p.paces]).toEqual([[1, 1], [2, 1.25]]);
    expect(p.ratio).toBeCloseTo(10 / 9, 6); // what the average of the two is multiplied by
    // D209: each year at its own pace, 8 kWh × 1,25 and 10 × 1: the 9 of the plain average was the usage of no year
    expect(p.restKwh).toBeCloseTo(184 * 10, 6);
    expect(p.low).toBeLessThan(p.total);
    expect(p.high).toBeCloseTo(p.total, 6);
    expect(p.high - p.low).toBeCloseTo(184 * 2 * 0.2, 6);
  });
  it('#1184, D209: a home that halved its usage a year ago is expected at its usage of today', () => {
    const l = linky('2022-01-01', '2026-06-30', (d) => (d < '2025-01-01' ? 40 : 20));
    const p = ok<BillProjection>(projectBill(year, '2026-06-30', data(l)));
    expect(p.refs).toBe(4);
    expect(p.restKwh / 184).toBeCloseTo(20, 6);
    // the range keeps its two hypotheses: at this year's pace, and as the highest year was
    expect(p.low).toBeCloseTo(p.total, 6);
    expect(p.high - p.total).toBeCloseTo(184 * 20 * 0.2, 6);
  });
  it('D209: a year whose start was not read has no pace: it gives way to those that have one', () => {
    // the archive starts in March 2024, 40 kWh a day until the end of that year, 20 since
    const l = linky('2024-03-01', '2026-06-30', (d) => (d < '2025-01-01' ? 40 : 20));
    const p = ok<BillProjection>(projectBill(year, '2026-06-30', data(l)));
    expect(p.refs).toBe(1);
    expect(p.restKwh / 184).toBeCloseTo(20, 6);
    // alone, it counts as it was
    const only = ok<BillProjection>(projectBill(year, '2026-06-30', data(linky('2025-03-01', '2026-06-30', (d) => (d < '2026-01-01' ? 40 : 20)))));
    expect([only.refs, only.ratio]).toEqual([1, 1]);
  });
  it('does not take the pace of a period under thirty days', () => {
    const l = linky('2025-01-01', '2026-01-20', (d) => (d < '2026-01-01' ? 10 : 20));
    const p = ok<BillProjection>(projectBill(calendarYear('2026-01-20'), '2026-01-20', data(l)));
    expect(p.ratio).toBe(1);
  });
  it('fills a reference year with a few days missing, and leaves out one with holes', () => {
    // 2025: 18 days missing out of the 184 to come (under 10 %): counted at the average
    const few = linky('2025-01-01', '2026-06-30', 10, Array.from({ length: 18 }, (_, i) => addDays('2025-08-01', i)));
    expect(ok<BillProjection>(projectBill(year, '2026-06-30', data(few))).restKwh).toBeCloseTo(184 * 10, 6);
    // 60 days missing: that year is no reference, and there is no other
    const many = linky('2025-01-01', '2026-06-30', 10, Array.from({ length: 60 }, (_, i) => addDays('2025-08-01', i)));
    expect(projectBill(year, '2026-06-30', data(many))).toBe('no-reference');
  });
  it('#1025: one day missing over the last days of a month is no hole', () => {
    const month = calendarMonth('2026-11-26');
    const one = linky('2025-01-01', '2026-11-26', 10, ['2025-11-28']);
    expect(ok<BillProjection>(projectBill(month, '2026-11-26', data(one))).restKwh).toBeCloseTo(40, 6);
    expect(projectBill(month, '2026-11-26', data(linky('2025-01-01', '2026-11-26', 10, ['2025-11-28', '2025-11-29'])))).toBe('no-reference');
    expect(projectBill(month, '2026-11-29', data(linky('2025-01-01', '2026-11-29', 10, ['2025-11-30'])))).toBe('no-reference'); // the only day there was
  });
  it('has no projection without a year before', () => {
    expect(projectBill(year, '2026-06-30', data(linky('2026-01-01', '2026-06-30', 10)))).toBe('no-reference');
  });
  it('is the bill itself once the period is over', () => {
    const p = ok<BillProjection>(projectBill(year, '2026-12-31', data(linky('2026-01-01', '2026-12-31', 10))));
    expect(p.total).toBeCloseTo(3650 * 0.2 + 365, 6);
    expect(p.low).toBe(p.total);
    expect(p.high).toBe(p.total);
    expect(p.restKwh).toBe(0);
  });
  it('prices the days to come at the prices announced for them, and their subscription', () => {
    // a new price on 1 October: 92 of the 184 days to come at 0,40 €, subscription doubled
    const p = priceOf([row('2000-01-01', '2026-09-30', 0.2, 365), row('2026-10-01', null, 0.4, 730)]);
    const l = linky('2025-01-01', '2026-06-30', 10);
    const b = ok<BillProjection>(projectBill(year, '2026-06-30', data(l, p)));
    expect(b.restEnergy).toBeCloseTo(184 * 10 * ((92 * 0.2 + 92 * 0.4) / 184), 6);
    expect(b.restSubscription).toBeCloseTo(92 + 92 * 2, 6);
  });
  it('weighs the prices to come by the kWh of their days: a winter price counts for a winter', () => {
    // 5 kWh a day in summer, 25 from October to December, when the price doubles
    const p = priceOf([row('2000-01-01', '2026-09-30', 0.2, 365), row('2026-10-01', null, 0.4, 365)]);
    const l = linky('2025-01-01', '2026-06-30', (d) => (d.slice(5) >= '10-01' ? 25 : 5));
    const b = ok<BillProjection>(projectBill(year, '2026-06-30', data(l, p)));
    expect(b.restEnergy).toBeCloseTo(92 * 5 * 0.2 + 92 * 25 * 0.4, 6);
  });
  it('a day read in no reference year still weighs its price, at the kWh of an average day', () => {
    // the meter was silent in December 2025 (under the 10 % allowed), when the price to come doubles
    const p = priceOf([row('2000-01-01', '2026-11-30', 0.2, 365), row('2026-12-01', null, 0.4, 365)]);
    const silent = Array.from({ length: 30 }, (_, i) => addDays('2025-12-01', i));
    const b = ok<BillProjection>(projectBill(year, '2026-02-28', data(linky('2025-01-01', '2026-02-28', 10, silent), p)));
    expect(b.restEnergy).toBeCloseTo(275 * 10 * 0.2 + 31 * 10 * 0.4, 6);
  });
  it('weighs the prices to come at the pace of each year, as the kWh', () => {
    // 40 kWh a day in 2024 with twice that in December, 20 since: December weighs as at today's pace
    const p = priceOf([row('2000-01-01', '2026-11-30', 0.2, 365), row('2026-12-01', null, 0.4, 365)]);
    const l = linky('2024-01-01', '2026-06-30', (d) => (d < '2025-01-01' ? (d >= '2024-12-01' ? 80 : 40) : 20));
    const b = ok<BillProjection>(projectBill(year, '2026-06-30', data(l, p)));
    // at the pace ½: 20 then 40 in 2024, 20 and 20 in 2025, so 20 a day then 30 in December
    expect(b.restEnergy).toBeCloseTo(153 * 20 * 0.2 + 31 * 30 * 0.4, 6);
  });
  it('the range keeps the total between its ends when the usage falls', () => {
    const b = ok<BillProjection>(projectBill(year, '2026-06-30', data(linky('2025-01-01', '2026-06-30', (d) => (d < '2026-01-01' ? 20 : 10)))));
    expect(b.low).toBeCloseTo(b.total, 6);
    expect(b.high).toBeGreaterThan(b.total + 100);
  });
  it('passes on why the bill so far is unknown', () => {
    expect(projectBill(year, '2026-06-30', data(new Map()))).toBe('no-meter');
  });
});

describe('regularisation (#802)', () => {
  const p = { total: 1500, low: 1400, high: 1650 };
  it('is the projected bill less the payments of the plan', () => {
    const r = regularisation(p, { monthly: 110, month: 3, count: 11 });
    expect(r.paid).toBe(1210);
    expect(r.due).toBe(290);
    expect(r.low).toBe(190);
    expect(r.high).toBe(440);
    expect(r.settled).toBe(false);
    expect(plain(regularisationText(r, 3))).toBe('≈ 290 € à payer en mars');
  });
  it('is a refund when the payments exceed the bill', () => {
    const r = regularisation(p, { monthly: 150, month: 8, count: 11 });
    expect(r.due).toBe(-150);
    expect(plain(regularisationText(r, 8))).toBe('≈ 150 € remboursés en août');
  });
  it('is settled within the tolerance of the invoice check (3 %)', () => {
    const r = regularisation(p, { monthly: 136, month: 4, count: 11 });
    expect(r.due).toBe(4);
    expect(r.settled).toBe(true);
    expect(plain(regularisationText(r, 4))).toBe('régularisation proche de zéro en avril');
  });
  it('gives the payment that would fall right, rounded up to the euro', () => {
    expect(fairMonthly(1500, 11)).toBe(137);
    expect(fairMonthly(1320, 12)).toBe(110);
  });
  const period = { from: '2026-03-01', end: '2027-02-28' };
  it('gives the payment that settles the period under way, on the payments left', () => {
    // 11 × 110 € for 1 500 €: 290 € short; at the end of September four payments are left
    expect(settleMonthly({ total: 1500, period }, { monthly: 110, month: 3, count: 11 }, '2026-09-30')).toEqual({ monthly: 183, left: 4, over: 0 });
    expect(settleMonthly({ total: 1500, period }, { monthly: 110, month: 3, count: 11 }, '2026-12-05')).toEqual({ monthly: 400, left: 1, over: 0 });
    // the last month: nothing left to change; settled already: nothing to say; paid too much: never under 0
    expect(settleMonthly({ total: 1500, period }, { monthly: 110, month: 3, count: 11 }, '2027-02-10')).toBeNull();
    expect(settleMonthly({ total: 1500, period }, { monthly: 136, month: 3, count: 11 }, '2026-09-30')).toBeNull();
    expect(settleMonthly({ total: 1500, period }, { monthly: 250, month: 3, count: 11 }, '2026-11-30')).toEqual({ monthly: 0, left: 2, over: 750 });
  });
  it('counts the payments by their rank in the period: the months without one are the last (#1116)', () => {
    // March to February: with 11 payments the last is in January, with 10 in December
    const left = (count: number, day: string) => paymentsLeft({ monthly: 100, month: 3, count }, period, day);
    expect([left(11, '2026-03-10'), left(11, '2027-01-15'), left(11, '2027-02-10')]).toEqual([10, 0, 0]);
    expect([left(10, '2026-11-30'), left(10, '2026-12-15'), left(10, '2027-01-15')]).toEqual([1, 0, 0]);
    expect([left(12, '2026-03-10'), left(12, '2027-01-15'), left(12, '2027-02-10')]).toEqual([11, 1, 0]);
    // before the period, every payment is still to come
    expect(left(11, '2026-01-15')).toBe(11);
    // a payment changed once all are made: nothing is left to pay at the new amount
    const next = changedMonthly({ monthly: 100, month: 3, count: 11 }, 200, '2027-01-15');
    expect(paidOver(next, period)).toBe(1100);
  });
  it('counts what is said to be paid, then the payments since', () => {
    const plan = { monthly: 200, month: 3, count: 11, paid: { eur: 700, on: '2026-09-30' } };
    expect(paidOver(plan, period)).toBe(1500);
    expect(regularisation({ ...p, period }, plan).due).toBe(0);
    // said on another period: it says nothing about this one
    expect(paidOver({ ...plan, paid: { eur: 700, on: '2025-09-30' } }, period)).toBe(2200);
    expect(validPlan({ monthly: 200, month: 3, count: 11, paid: { eur: -5, on: '2026-09-30' } })).toEqual({ monthly: 200, month: 3, count: 11 });
  });
  it('following the advice settles the period: the months gone keep their old amount', () => {
    const old = { monthly: 180, month: 3, count: 11 };
    const p0 = { total: 2140, low: 2140, high: 2140, period };
    const advice = settleMonthly(p0, old, '2026-10-31')!;
    const next = changedMonthly(old, advice.monthly, '2026-10-31');
    expect(next.paid).toEqual({ eur: 1440, on: '2026-10-31' });
    expect(regularisation(p0, next).settled).toBe(true);
    // changed again later, over what was already said to be paid
    expect(changedMonthly({ ...old, paid: { eur: 1000, on: '2026-09-30' } }, 220, '2026-12-05').paid).toEqual({ eur: 1540, on: '2026-12-05' });
  });
  it('says whether the bill or the payments explain what is due', () => {
    const r = regularisation(p, { monthly: 110, month: 3, count: 11 });
    expect(plain(whyDue(r, 1500, 1200))).toContain('monte de 25 % face à la période précédente (1 200 € d’après l’appli), et les mensualités n’ont pas suivi');
    expect(whyDue(r, 1500, 1400)).toContain('déjà trop basses sans cette hausse');
    expect(whyDue(r, 1500, 1490)).toContain('mensualités trop basses');
    expect(whyDue(r, 1500, 1800)).toContain('baisse de 17');
    expect(whyDue(r, 1500, null)).toBe('');
    expect(whyDue({ ...r, due: -100 }, 1500, 1200)).toBe('');
  });
  it('writes the range in the order of the amounts', () => {
    expect(plain(rangeText(190, 440))).toBe('entre 190 € et 440 € à payer');
    expect(plain(rangeText(-200, -50))).toBe('entre 50 € et 200 € remboursés');
    expect(plain(rangeText(-60, 90))).toBe('entre 60 € remboursés et 90 € à payer');
    expect(plain(rangeText(100, 100.4))).toBe('');
  });
});

describe('budgetAlert (#801): no alert that blinks from one day to the next', () => {
  const B = 1000;
  it('starts above the budget by the margin, not before', () => {
    expect(budgetAlert(false, B * (1 + BUDGET_ALERT_MARGIN) + 1, B)).toBe(true);
    expect(budgetAlert(false, B * (1 + BUDGET_ALERT_MARGIN) - 1, B)).toBe(false);
    expect(budgetAlert(false, B + 1, B)).toBe(false);
  });
  it('stays until the projection is back under the budget', () => {
    expect(budgetAlert(true, B + 1, B)).toBe(true);
    expect(budgetAlert(true, B, B)).toBe(false);
    expect(budgetAlert(true, B - 1, B)).toBe(false);
  });
  it('never alerts on a budget or a projection that is not an amount', () => {
    expect(budgetAlert(true, Number.NaN, B)).toBe(false);
    expect(budgetAlert(true, 2000, 0)).toBe(false);
  });
});

describe('preferences read back', () => {
  it('keeps a plan as typed', () => {
    expect(validPlan({ monthly: 120, month: 3, count: 11 })).toEqual({ monthly: 120, month: 3, count: 11 });
    expect(validPlan({ monthly: 120.5, month: 12 })).toEqual({ monthly: 120.5, month: 12, count: 11 });
  });
  it('drops anything else', () => {
    for (const v of [null, 'x', [], {}, { monthly: 0, month: 3 }, { monthly: -5, month: 3 }, { monthly: 120, month: 13 }, { monthly: 120, month: 2.5 }, { monthly: 1e9, month: 3 }, { monthly: 120, month: 3, count: 9 }, { monthly: '120', month: 3 }])
      expect(validPlan(v)).toBeNull();
  });
  it('reads the scope of the budget: the whole bill only when written so', () => {
    expect(validBudgetScope('home')).toBe('home');
    expect(validBudgetScope('heat')).toBe('heat');
    expect(validBudgetScope(null)).toBe('heat');
    expect(validBudgetScope('__proto__')).toBe('heat');
  });
});

describe('billTile: the one tile of the Accueil, each amount with its scope in its label', () => {
  const soFar: BillSoFar = { from: '2026-03-01', to: '2026-11-08', days: 253, measuredDays: 253, missingDays: 0, missingWords: '', kwh: 9000, energy: 1500, subscription: 150, total: 1650, avgPrice: 0.2 };
  const p: BillProjection = { period: { from: '2026-03-01', end: '2027-02-28' }, soFar, restKwh: 4000, restEnergy: 800, restSubscription: 60, total: 2510, low: 2400, high: 2700, refs: 1, ratio: 1, paces: new Map() };
  const month: BillSoFar = { ...soFar, from: '2026-11-01', days: 8, measuredDays: 8, total: 61.4 };
  it('names the period and says the subscription is in', () => {
    const t = billTile(p, month, { monthly: 215, month: 3, count: 11 });
    expect(plain(t.label)).toBe('Facture du logement, mars 2026 à févr. 2027, abonnement compris');
    expect(plain(t.value)).toBe('≈ 2 510 €');
    expect(plain(t.month)).toBe('dont novembre, au 8 : 61 €');
    expect(plain(t.line)).toBe('Régularisation : ≈ 145 € à payer en mars');
  });
  it('#1019: the month at its end, only when it is told and not over', () => {
    const end = { ...p, total: 240.2 };
    expect(plain(billTile(p, month, null, end).month)).toBe('dont novembre, au 8 : 61 €, ≈ 240 € à la fin du mois');
    expect(plain(billTile(p, month, null, { ...end, refs: 0 }).month)).toBe('dont novembre, au 8 : 61 €');
  });
  it('#1019: the month is the days read, then those of a year before at the pace of the year', () => {
    const l = linky('2025-01-01', '2026-02-10', (day) => (day < '2026-01-01' ? 10 : 20));
    const r = projectBill(calendarMonth('2026-02-10'), '2026-02-10', data(l), new Map([[1, 1.5]])) as BillProjection;
    expect(r.period).toEqual({ from: '2026-02-01', end: '2026-02-28' });
    expect(r.total).toBeCloseTo(10 * 20 * 0.2 + 18 * 10 * 1.5 * 0.2 + 28, 6);
    expect(calendarMonth('2024-02-10').end).toBe('2024-02-29');
    expect(calendarMonth('2026-12-31')).toEqual({ from: '2026-12-01', end: '2026-12-31' });
  });
  it('asks the question when no payment is known, and leaves out a month it cannot tell', () => {
    const t = billTile(p, null, null);
    expect(t.month).toBe('');
    expect(t.line).toBe('Ma mensualité est-elle la bonne ?');
  });
  it('writes a bill that is over without « ≈ »', () => {
    expect(plain(billTile({ ...p, refs: 0, restKwh: 0 }, null, null).value)).toBe('2 510 €');
  });
});

describe('gapText: why there is no bill, in words', () => {
  it('has a sentence for every reason, none with a figure invented', () => {
    for (const g of ['no-meter', 'no-price', 'too-few-days', 'too-many-missing', 'no-reference'] as const) {
      expect(gapText(g).length).toBeGreaterThan(20);
      expect(gapText(g)).not.toMatch(/€/);
    }
    expect(gapText('no-meter')).toMatch(/Linky/);
    expect(gapText('too-few-days')).toMatch(/7 jours/);
  });
});

describe('#1052: a mistyped payment, corrected', () => {
  const wrong = { monthly: 1800, month: 3, count: 12 };

  it('asks when months were already paid at the old amount', () => {
    expect(asksWhich(wrong, 180, '2026-10-31')).toBe(true);
    expect(asksWhich(wrong, 1800, '2026-10-31')).toBe(false);
  });

  it('a correction leaves nothing paid at the wrong amount; what was said to be paid stays', () => {
    expect(correctedMonthly(wrong, 180, '2026-10-31')).toEqual({ monthly: 180, month: 3, count: 12 });
    const said = { ...wrong, paid: { eur: 700, on: '2026-09-30' } };
    expect(correctedMonthly(said, 180, '2026-10-31').paid).toEqual(said.paid);
  });
});
