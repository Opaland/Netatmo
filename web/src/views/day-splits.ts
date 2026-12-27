// #1020: the off-peak and peak kWh of each day of the home, read by every screen that prices them (the
// comparison of the offers, the bill, the invoice check): two ways to split them gave two bills
// for the same twelve months (2 573 € and 2 600 €).
import { type DaySplit, daySplits, offPeakShares } from '../analysis';
import { ds, onLock } from '../app';
import { offCol } from '../ui';

let last: { deps: unknown[]; value: DaySplit[] } | null = null;
onLock(() => (last = null)); // #232: nothing decrypted survives the lock
export function homeSplits(): DaySplit[] {
  const deps = [ds, offCol()];
  if (!last || deps.some((d, i) => d !== last!.deps[i])) {
    last = { deps, value: daySplits(ds!.records, ds!.tariffs, offCol(), offPeakShares(ds!.tariffs, offCol()), ds!.linky.size ? ds!.linky : null) };
  }
  return last.value;
}
