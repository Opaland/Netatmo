// #555: the EDF offer comparison, shared by its card (views/compare.ts, loaded with Historique and
// the tools) and its one-line summary in Outils (first screen), so that Outils does not pull the
// whole compare view into the first screen.
import { compareOffers, daySplits, offPeakShares } from '../analysis';
import { ds, state } from '../app';
import { periodAt } from '../offers';
import { tenant } from '../tenant';
import { addDays, minusYears } from '../aggregate';
import { plural } from '../glossary';
import { contracts, fmtEur, lastDay, offCol } from '../ui';

// #256: the comparator card and its chart both need it; the year chips do not change it.
let lastComparison: { deps: unknown[]; value: ReturnType<typeof computeComparison> } | null = null;
export function comparison() {
  const deps = [ds, state.simKva, contracts()];
  if (!lastComparison || deps.some((d, i) => d !== lastComparison!.deps[i])) lastComparison = { deps, value: computeComparison() };
  return lastComparison.value;
}

function computeComparison() {
  const off = offCol();
  const linky = ds!.linky.size ? ds!.linky : null;
  const splits = daySplits(ds!.records, ds!.tariffs, off, offPeakShares(ds!.tariffs, off), linky);
  const kvaAt = (d: string) => state.simKva ?? periodAt(contracts(), d)?.kva ?? 9;
  const base = ds!.offers.get('edf-trv-base') ?? [];
  const hphc = ds!.offers.get('edf-trv-hphc') ?? [];
  const years = [...new Set(splits.map((s) => Number(s.day.slice(0, 4))))].sort();
  const perYear = years.map((y) => ({
    y,
    r: compareOffers(splits.filter((s) => s.day.startsWith(String(y))), kvaAt, base, hphc, ds!.tempo.rows, ds!.tempo.days),
  }));
  // « Où sont les économies ? »: the twelve months that end on the last day, the year a contract runs
  const last = lastDay();
  const from = addDays(minusYears(last), 1);
  // at the power of the contract, never the one simulated in Offres: a gain announced is one to have
  const year = compareOffers(splits.filter((s) => s.day >= from && s.day <= last), (d) => periodAt(contracts(), d)?.kva ?? 9, base, hphc, ds!.tempo.rows, ds!.tempo.days);
  // the same months at the power picked in Offres
  const shown = state.simKva === null ? year : compareOffers(splits.filter((s) => s.day >= from && s.day <= last), kvaAt, base, hphc, ds!.tempo.rows, ds!.tempo.days);
  return { perYear, shown, year, scope: linky ? 'logement' : 'chauffage' };
}

/** #314: one-line summary of the comparator for its row in Outils (the last twelve months, #1002). */
export function offersLine(): string {
  if (tenant().on || !ds!.offers.size || !ds!.tempo.rows.length) return '';
  const { year } = comparison();
  if (!year.hphc.days) return '';
  const eur = (k: 'base' | 'hphc' | 'tempo') => fmtEur(year[k].energy + year[k].subscription);
  return `${year.hphc.days >= 360 ? '12 derniers mois' : plural(year.hphc.days, 'jour')} : Base ${eur('base')} · Heures creuses ${eur('hphc')} · Tempo ${eur('tempo')}`;
}
