// #988: the four fine documents are a frozen yearly file plus one file per month written over it
// (collector/storage.py, which holds the same rule: __fixtures__/month-files.json). Here: the files of
// one year, and their union.
import type { Meta } from './aggregate';

export type FineKind = 'hourly' | 'room30' | 'linky30' | 'station_h';

const DATED = /^\d{4}-(0[1-9]|1[0-2])-\d{2}/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** The files of `kind` for `year`, in reading order: the yearly one (unless the year only has months,
 * never asked then: offline, an absent file fails the load), then its months. */
export function partNames(meta: Meta, kind: FineKind, year: number): string[] {
  const annual = meta.month_only_years?.[kind]?.includes(year) ? [] : [`${year}.${kind}`];
  const months = (meta.month_files?.[kind] ?? []).filter((m) => m.startsWith(`${year}-`)).sort();
  return [...annual, ...months.map((m) => `${m}.${kind}`)];
}

/** `over` (a month) over `base`, without modifying either: a dated key is replaced whole, the objects
 * above it are merged. A Map keeps a « __proto__ » key a key. */
function mergeOver(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const out = new Map(Object.entries(base));
  for (const [k, v] of Object.entries(over)) {
    const cur = out.get(k);
    out.set(k, !DATED.test(k) && isObject(v) && isObject(cur) ? mergeOver(cur, v) : v);
  }
  return Object.fromEntries(out);
}

/** The document the files of one year make (the absent ones left out), or null. */
export function mergeParts<T extends object>(docs: (T | null)[]): T | null {
  const found = docs.filter((d): d is T => isObject(d));
  if (!found.length) return null;
  return found.reduce((all, d) => mergeOver(all as Record<string, unknown>, d as Record<string, unknown>) as T);
}
