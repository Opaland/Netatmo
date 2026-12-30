// #999: what the price of the kWh alone did between a period and the same days a year earlier: the
// kWh of the period, day by day at the price of their day, then at the price of the same day a year
// before. The rise of the price was never named as a cause. Pure functions, no DOM.
import { type DayRecord, minusYears, pctChange } from './aggregate';
import { type PriceAt, type TariffMap, energyCostTrve, offPeakShares } from './analysis';
import { signedPct } from './glossary';

export interface PriceChange {
  /** Euros the same kWh cost more (or less) at this year's prices, subscription left out. */
  eur: number;
  /** The same, in %. */
  pct: number;
}

/**
 * Null when the kWh of a day have no price on one side: a part of them would read as a fall. The price
 * is the one of the contract in force each day, so a change of offer counts as a change of price.
 */
export function priceChange(records: DayRecord[], from: string, to: string, tariffs: TariffMap, priceAt: PriceAt, off: 1 | 2): PriceChange | null {
  const recs = records.filter((r) => r.day >= from && r.day <= to && r.kwh > 0);
  if (!recs.length || recs.some((r) => !priceAt(r.day) || !priceAt(minusYears(r.day)))) return null;
  const shares = offPeakShares(tariffs, off);
  const at = (price: PriceAt) => energyCostTrve(recs, tariffs, price, 0, off, shares).energy;
  const then = at((d) => priceAt(minusYears(d)));
  const now = at(priceAt);
  const pct = pctChange(now, then);
  return pct === null ? null : { eur: now - then, pct };
}

/** « Le prix du kWh a monté (+4 %) : ≈ 6 € de plus pour les mêmes kWh. », or '' under one euro or 1 %. */
export function priceSentence(c: PriceChange | null, of = ''): string {
  if (!c) return '';
  const eur = Math.round(Math.abs(c.eur));
  if (eur < 1 || Math.abs(c.pct) < 1) return '';
  return `Le prix du kWh a ${c.eur > 0 ? 'monté' : 'baissé'} en un an (${signedPct(c.pct)})\u00a0: ≈\u00a0${eur}\u00a0€ de ${c.eur > 0 ? 'plus' : 'moins'} pour les mêmes kWh${of}.`;
}
