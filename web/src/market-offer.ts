// #798: an offer of the market typed by hand (weekday / weekend prices × peak / off-peak hours),
// priced on the measured days of the home. Pure functions: views/market-offer.ts gives the days.
//
// Both sides are priced at one date: the typed offer is today's, so the contract is priced with the
// tariff in force on the last day, over the same days. Against the tariffs of each past day, an old
// cheaper price would have passed for a saving of the contract.
import type { DaySplit } from './analysis';
import { addDays, dayShareOfYear } from './aggregate';

export interface MarketOffer {
  name: string; // free text, may be empty
  month: number; // subscription, € per month
  hp: number; // € per kWh, peak hours on a weekday
  hc: number | null; // off-peak hours (null: as in peak hours)
  weHp: number | null; // peak hours at the weekend (null: as on a weekday)
  weHc: number | null; // off-peak hours at the weekend
  holidays: boolean; // the public holidays are at the price of the weekend
}

export const MAX_PRICE = 2; // € per kWh: « 18,5 » typed in cents is refused, not read as euros
export const MAX_MONTH = 200;
export const MAX_NAME = 40;

const within = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);

/** A clean offer or null (the note of the device is not trusted blindly). */
export function validOffer(v: unknown): MarketOffer | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const month = o.month === 0 ? 0 : within(o.month, MAX_MONTH);
  const hp = within(o.hp, MAX_PRICE);
  if (month === null || hp === null) return null;
  const opt = (x: unknown) => (x === null || x === undefined ? null : within(x, MAX_PRICE));
  // a price given and unreadable is an error, not « the same price as the other hours »
  for (const k of ['hc', 'weHp', 'weHc'] as const) if (o[k] !== null && o[k] !== undefined && opt(o[k]) === null) return null;
  return {
    name: typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '',
    month,
    hp,
    hc: opt(o.hc),
    weHp: opt(o.weHp),
    weHc: opt(o.weHc),
    holidays: o.holidays === true,
  };
}

/** A number as it is typed or pasted (« 0,1850 », « 15.65 € »): null when empty, NaN when it is not one. */
export function readNumber(text: string): number | null {
  const t = text.replace(/[\s€]/g, '').replace(',', '.');
  return t === '' ? null : /^\d+(\.\d*)?$|^\.\d+$/.test(t) ? Number(t) : Number.NaN;
}

export type OfferField = 'month' | 'hp' | 'hc' | 'weHp' | 'weHc';
export type OfferDraft = Record<OfferField, string> & { name: string; holidays: boolean };
const FIELD: Record<OfferField, string> = {
  month: 'l’abonnement',
  hp: 'le prix du kWh',
  hc: 'le prix en heures creuses',
  weHp: 'le prix du week-end',
  weHc: 'le prix du week-end en heures creuses',
};

/** What is typed, as an offer, or the first field at fault and what to do about it. */
export function readDraft(d: OfferDraft): { offer: MarketOffer } | { field: OfferField; message: string } {
  const v = {} as Record<OfferField, number | null>;
  for (const f of Object.keys(FIELD) as OfferField[]) {
    const n = readNumber(d[f]);
    const max = f === 'month' ? MAX_MONTH : MAX_PRICE;
    const fr = (x: number) => x.toLocaleString('fr-FR', { maximumFractionDigits: 5 });
    if (n === null && (f === 'month' || f === 'hp')) return { field: f, message: `Indiquez ${FIELD[f]}.` };
    if (n !== null && Number.isNaN(n)) return { field: f, message: `« ${d[f].trim()} » : ${FIELD[f]} doit être un nombre, par exemple ${f === 'month' ? '15,65' : '0,1850'}.` };
    if (n !== null && f !== 'month' && n > max && n <= max * 100) return { field: f, message: `${fr(n)} € le kWh, c’est trop : ${FIELD[f]} s’écrit en euros. Pour ${fr(n)} centimes, tapez ${fr(n / 100)}.` };
    if (n !== null && n > max) return { field: f, message: `Vérifiez ${FIELD[f]} : ${max} € au plus.` };
    if (n === 0 && f !== 'month') return { field: f, message: `Vérifiez ${FIELD[f]} : il est à zéro.${f === 'hp' ? '' : ' Laissez vide s’il ne change pas.'}` };
    v[f] = n;
  }
  const offer = validOffer({ ...v, name: d.name, holidays: d.holidays });
  return offer ? { offer } : { field: 'hp', message: 'Vérifiez les prix.' };
}

/** The contract cannot be priced from prices typed in part: 0 € of subscription would pass for a saving. */
export const missingPrice = (p: { base: number | null; t1: number | null; t2: number | null; sub: number | null }): 'sub' | 'kwh' | null =>
  p.sub === null ? 'sub' : p.base === null && (p.t1 === null || p.t2 === null) ? 'kwh' : null;

/** Easter Sunday (Gregorian calendar, Meeus / Butcher). */
function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const FIXED = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'];
/** The eleven public holidays of mainland France (the two more of Alsace-Moselle left out). */
export function isHoliday(day: string): boolean {
  if (FIXED.includes(day.slice(5))) return true;
  const e = easter(Number(day.slice(0, 4)));
  return day === addDays(e, 1) || day === addDays(e, 39) || day === addDays(e, 50);
}
export const isWeekend = (day: string): boolean => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

export interface OfferSide {
  energy: number;
  subscription: number;
  total: number;
}
export interface MarketResult {
  days: number;
  kwh: number;
  /** Share of the kWh drawn at the weekend price (0..1); 0 when the offer has none. */
  weekend: number;
  now: OfferSide;
  offer: OfferSide;
  /** What the offer costs more (> 0) or less (< 0) than the contract. */
  diff: number;
  /** Under 1 % of the bill, or the same euros: the two offers cost the same, given what is estimated. */
  same: boolean;
}

export function priceOffer(days: DaySplit[], o: MarketOffer, now: { hc: number; hp: number; fixedYear: number }): MarketResult | null {
  const hasWeekend = o.weHp !== null || o.weHc !== null;
  const week = { hp: o.hp, hc: o.hc ?? o.hp };
  // one weekend price given: it is the price of the whole day, unless the offer has off-peak hours
  const we = { hp: o.weHp ?? week.hp, hc: o.weHc ?? (o.hc === null ? (o.weHp ?? week.hc) : week.hc) };
  const r = { kwh: 0, we: 0, nowE: 0, nowS: 0, offE: 0, offS: 0 };
  for (const d of days) {
    const kwh = d.hc + d.hp;
    const off = hasWeekend && (isWeekend(d.day) || (o.holidays && isHoliday(d.day)));
    const p = off ? we : week;
    r.kwh += kwh;
    if (off) r.we += kwh;
    r.offE += d.hc * p.hc + d.hp * p.hp;
    r.offS += dayShareOfYear(o.month * 12, d.day);
    r.nowE += d.hc * now.hc + d.hp * now.hp;
    r.nowS += dayShareOfYear(now.fixedYear, d.day);
  }
  if (!days.length || r.kwh <= 0) return null;
  const side = (energy: number, subscription: number): OfferSide => ({ energy, subscription, total: energy + subscription });
  const nowSide = side(r.nowE, r.nowS);
  const offer = side(r.offE, r.offS);
  const diff = offer.total - nowSide.total;
  return { days: days.length, kwh: r.kwh, weekend: r.we / r.kwh, now: nowSide, offer, diff, same: Math.abs(diff) < nowSide.total * 0.01 || Math.round(offer.total) === Math.round(nowSide.total) };
}
