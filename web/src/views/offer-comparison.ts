// #555: the EDF offer comparison, shared by its card (views/compare.ts, loaded with Historique and
// the tools) and its one-line summary in Outils (first screen), so that Outils does not pull the
// whole compare view into the first screen.
import { type DaySplit, comparableDays, comparedOffers, compareOffers } from '../analysis';
import { homeSplits } from './day-splits';
import { ds, state } from '../app';
import { periodAt } from '../offers';
import { tenant } from '../tenant';
import { addDays, minusYears } from '../aggregate';
import { contracts, fmtEur, lastDay } from '../ui';

// #256: the comparator card and its chart both need it; the year chips do not change it.
let lastComparison: { deps: unknown[]; value: ReturnType<typeof computeComparison> } | null = null;
export function comparison() {
  const deps = [ds, state.simKva, contracts()];
  if (!lastComparison || deps.some((d, i) => d !== lastComparison!.deps[i])) lastComparison = { deps, value: computeComparison() };
  return lastComparison.value;
}

function computeComparison() {
  const linky = ds!.linky.size ? ds!.linky : null;
  const splits = homeSplits();
  const contractKva = (d: string) => periodAt(contracts(), d)?.kva ?? 9;
  const kvaAt = (d: string) => state.simKva ?? contractKva(d);
  const base = ds!.offers.get('edf-trv-base') ?? [];
  const hphc = ds!.offers.get('edf-trv-hphc') ?? [];
  const years = [...new Set(splits.map((s) => Number(s.day.slice(0, 4))))].sort();
  const perYear = years.map((y) => ({
    y,
    r: compareOffers(splits.filter((s) => s.day.startsWith(String(y))), kvaAt, base, hphc, ds!.tempo.rows, ds!.tempo.days),
  }));
  const all = compareOffers(splits, kvaAt, base, hphc, ds!.tempo.rows, ds!.tempo.days);
  // « Où sont les économies ? »: the twelve months that end on the last day, the year a contract runs
  const last = lastDay();
  const from = addDays(minusYears(last), 1);
  const priced = (s: DaySplit[], kva = kvaAt) => compareOffers(s, kva, base, hphc, ds!.tempo.rows, ds!.tempo.days);
  const lastYear = splits.filter((s) => s.day >= from && s.day <= last);
  // at the power of the contract, never the one simulated in Offres: a gain announced is one to have
  const year = priced(lastYear, contractKva);
  // the same months at the power picked in Offres: what its card says and draws
  const shown = state.simKva === null ? year : priced(lastYear);
  // #798: for an offer typed by hand, priced on the very same days. At the power of the contract, never
  // the one simulated: the subscription typed is the contract's
  const market = () => ({ year: priced(lastYear, contractKva), days: comparableDays(lastYear, (s) => priced(s, contractKva)) });
  return { perYear, all, shown, year, market, scope: linky ? 'logement' : 'chauffage' };
}

/** #314: one-line summary of the comparator for its row in Outils, on the twelve months of its card (#1002). */
export function offersLine(): string {
  if (tenant().on || !ds!.offers.size || !ds!.tempo.rows.length) return '';
  const r = comparison().year;
  if (!r.hphc.days) return '';
  const eur = (k: 'base' | 'hphc' | 'tempo') => fmtEur(r[k].energy + r[k].subscription);
  const short = { base: 'Base', hphc: 'Heures creuses', tempo: 'Tempo' };
  return `12 derniers mois${r.hphc.days < 360 ? ` (${r.hphc.days} j)` : ''} : ${comparedOffers(r)
    .map((k) => `${short[k]} ${eur(k)}`)
    .join(' · ')}`;
}
