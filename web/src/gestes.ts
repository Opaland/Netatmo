// « Où sont les économies ? » (Outils): the gains the app already computes on other screens (the
// offer comparison, the subscribed power, one degree less), brought together and ranked by euros
// per year. No new rule of calculation: each figure comes from the function its own screen uses
// (compareOffers, powerVerdict, simulateSetpoint); this module only turns them into yearly amounts
// and orders them. Pure: the view (views/gestes.ts) gives it the figures.
import { KVA_STEPS, type OfferCost, comparedOffers } from './analysis';
import { powerVerdict } from './meter';

/** Under this many euros a year, a gain is not worth a line (a rounding of the comparison). */
export const MIN_GESTE_EUR = 20;
/** A yearly figure needs nearly a year of days priced or measured, winter included. */
export const MIN_GESTE_DAYS = 300;

export type OfferKey = 'base' | 'hphc' | 'tempo';
export const OFFER_NAME: Record<OfferKey, string> = { base: 'Base', hphc: 'Heures pleines / creuses', tempo: 'Tempo' };

export interface OfferSaving {
  best: OfferKey;
  /** Euros a year the best offer saves against the current one (energy and subscription). */
  eur: number;
  days: number;
}

/**
 * The cheapest of the compared offers against the contract's, over the days they can all be priced
 * (compareOffers), brought to a year. Null: too few days, the contract's offer is the cheapest, or
 * the gain is under MIN_GESTE_EUR.
 */
export function offerSaving(costs: Record<OfferKey, OfferCost>, current: OfferKey): OfferSaving | null {
  const days = costs[current].days;
  if (days < MIN_GESTE_DAYS) return null;
  const totalOf = (k: OfferKey) => costs[k].energy + costs[k].subscription;
  const best = comparedOffers(costs).reduce<OfferKey>((a, k) => (totalOf(k) < totalOf(a) ? k : a), current);
  const eur = ((totalOf(current) - totalOf(best)) * 365) / days;
  return best === current || eur < MIN_GESTE_EUR ? null : { best, eur, days };
}

/**
 * The lowest subscribed power that the highest peak leaves « adaptée » (powerVerdict: never
 * « au plus près »), below the contract's. Null when the contract's power is not « wide » for this
 * peak, or when no lower step holds it.
 */
export function lowerPower(peak: number, subscribed: number): number | null {
  if (powerVerdict(peak, subscribed).level !== 'wide') return null;
  const step = KVA_STEPS.find((s) => s < subscribed && powerVerdict(peak, s).level !== 'tight');
  return step ?? null;
}

export type GesteId = 'offre' | 'puissance' | 'consigne';

export interface Geste {
  id: GesteId;
  title: string;
  /** Euros a year. */
  eur: number;
  /** What the figure is made of, in one sentence. */
  detail: string;
  /** What it supposes, or what to check before acting. */
  caution: string;
  href: string;
  link: string;
}

/** The gains worth a line, the largest first (the order of the ids on a tie, to stay stable). */
export function rankGestes(all: readonly (Geste | null)[]): Geste[] {
  return all.filter((g): g is Geste => g !== null && Number.isFinite(g.eur) && g.eur >= MIN_GESTE_EUR).sort((a, b) => b.eur - a.eur || (a.id < b.id ? -1 : 1));
}
