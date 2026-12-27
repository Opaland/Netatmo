// #798 (D169): an offer the owner copies from its price sheet, whose kWh costs less on weekends and
// public holidays, priced over the owner's own days. No price is shipped: no open source publishes
// the grids of the market offers. Pure: views/market-offer.ts gives it the figures.
import type { DaySplit, OfferCost } from './analysis';
import { addDays, dayShareOfYear } from './aggregate';

export interface MarketOffer {
  name: string;
  /** € per kWh, taxes included: [peak, off-peak]. */
  week: [number, number];
  weekend: [number, number];
  /** Public holidays at the weekend price. */
  holidays: boolean;
  /** Subscription, € per month, taxes included. */
  monthly: number;
}

/** Easter Sunday (Gregorian computus, Meeus / Jones / Butcher). */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const g = Math.floor((8 * b + 13) / 25);
  const h = (19 * a + b - Math.floor(b / 4) - g + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const FIXED = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'];

/** The 11 public holidays of the labour code (not the two more of Alsace-Moselle). */
export function isHoliday(day: string): boolean {
  if (FIXED.includes(day.slice(5))) return true;
  const e = easter(Number(day.slice(0, 4)));
  return day === addDays(e, 1) || day === addDays(e, 39) || day === addDays(e, 50);
}

export function isWeekend(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

export interface MarketCost extends OfferCost {
  /** Share of the energy used at the weekend price, 0 to 1. */
  cheap: number;
}

export function marketCost(splits: DaySplit[], o: MarketOffer): MarketCost {
  let energy = 0;
  let subscription = 0;
  let cheap = 0;
  let kwh = 0;
  for (const s of splits) {
    const low = isWeekend(s.day) || (o.holidays && isHoliday(s.day));
    const [hp, hc] = low ? o.weekend : o.week;
    energy += s.hp * hp + s.hc * hc;
    subscription += dayShareOfYear(o.monthly * 12, s.day);
    kwh += s.hp + s.hc;
    if (low) cheap += s.hp + s.hc;
  }
  return { energy, subscription, days: splits.length, cheap: kwh > 0 ? cheap / kwh : 0 };
}

/** What the offer would have cost next to peak / off-peak, under one euro « autant ». */
export function marketGap(offer: number, hphc: number): { word: 'moins' | 'plus' | 'autant'; eur: number } {
  const gap = hphc - offer;
  return { word: Math.abs(gap) < 1 ? 'autant' : gap > 0 ? 'moins' : 'plus', eur: Math.abs(gap) };
}

/** The fields of the form, as typed. An off-peak price left empty is the peak one (single price). */
export interface MarketForm {
  name: string;
  weekHp: string;
  weekHc: string;
  weekendHp: string;
  weekendHc: string;
  holidays: boolean;
  monthly: string;
}

/** Digits only: `Number` would read « 0x10 » as 16 and « 1e1 » as 10. */
const num = (s: string) => (/^\d+([.,]\d+)?$/.test(s.trim()) ? Number(s.trim().replace(',', '.')) : NaN);
const MIN_PRICE = 0.001;
/** Over this, a price per kWh was typed in cents. */
const MAX_PRICE = 2;
const MAX_MONTHLY = 200;

/** The offer, or what to correct. */
export function parseMarketForm(f: MarketForm): MarketOffer | string {
  const price = (v: number) => Number.isFinite(v) && v >= MIN_PRICE && v <= MAX_PRICE;
  const pair = (hp: string, hc: string): [number, number] => [num(hp), hc.trim() ? num(hc) : num(hp)];
  const week = pair(f.weekHp, f.weekHc);
  const weekend = pair(f.weekendHp, f.weekendHc);
  const monthly = num(f.monthly);
  if (![...week, ...weekend].every(price)) return 'Prix du kWh attendu en euros TTC, entre 0 et 2 (par exemple 0,21).';
  if (!Number.isFinite(monthly) || monthly < 0 || monthly > MAX_MONTHLY) return 'Abonnement attendu en euros TTC par mois, entre 0 et 200.';
  return { name: f.name.trim().slice(0, 40) || 'Offre saisie', week, weekend, holidays: f.holidays, monthly: Math.round(monthly * 100) / 100 };
}

/**
 * #1014: what the form takes and a slip explains better: said next to the result, never refused (an
 * offer may be dear). `regulated`: the subscription of the regulated tariff, € per month.
 */
export function marketDoubts(o: MarketOffer, regulated: number | null): string[] {
  const out: string[] = [];
  if (regulated && o.monthly > 4 * regulated) out.push('L’abonnement saisi vaut plus de quatre fois celui du tarif réglementé : est-ce le montant d’une année ? Il est attendu par mois.');
  if (o.week[1] > o.week[0] || o.weekend[1] > o.weekend[0]) out.push('Les heures creuses saisies sont plus chères que les heures pleines : les deux prix sont peut-être inversés.');
  return out;
}

/** The note kept on the device, read back: same limits as the form; null when it is not an offer. */
export function readMarketOffer(v: unknown): MarketOffer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Partial<Record<keyof MarketOffer, unknown>>;
  if (typeof o.name !== 'string' || !Array.isArray(o.week) || !Array.isArray(o.weekend) || typeof o.monthly !== 'number') return null;
  const s = (x: unknown) => (typeof x === 'number' ? String(x) : 'x');
  const r = parseMarketForm({
    name: o.name,
    weekHp: s(o.week[0]),
    weekHc: s(o.week[1]),
    weekendHp: s(o.weekend[0]),
    weekendHc: s(o.weekend[1]),
    holidays: o.holidays === true,
    monthly: s(o.monthly),
  });
  return typeof r === 'string' ? null : r;
}
