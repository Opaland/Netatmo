// Supplier offers: price history files. To add a supplier, add an entry and its CSV
// (same columns as the CRE open-data files: DATE_DEBUT, DATE_FIN, P_SOUSCRITE,
// PART_FIXE_TTC and either PART_VARIABLE_HC_TTC + PART_VARIABLE_HP_TTC or PART_VARIABLE_TTC).

import type { ResolvedContract } from './contract';
import { type TempoRow, type TrveRow, parseTempoCsv, parseTrveCsv } from './analysis';

export interface Offer {
  id: string;
  supplier: string;
  label: string;
  file: string; // under public/tarifs/
  offPeak: boolean; // an off-peak and a peak price
}

export const OFFERS: Offer[] = [
  { id: 'edf-trv-hphc', supplier: 'EDF', label: 'Tarif Bleu — Heures pleines / creuses', file: 'Option_HPHC.csv', offPeak: true },
  { id: 'edf-trv-base', supplier: 'EDF', label: 'Tarif Bleu — Base', file: 'Option_Base.csv', offPeak: false },
];

/** One contract period: from that day on (until the next period), this offer and power. */
export interface ContractPeriod {
  from: string; // YYYY-MM-DD
  offer: string;
  kva: number;
}

export async function loadOffers(): Promise<Map<string, TrveRow[]>> {
  const out = new Map<string, TrveRow[]>();
  await Promise.all(
    OFFERS.map(async (o) => {
      try {
        const resp = await fetch(`tarifs/${o.file}`, { cache: 'no-cache' });
        if (!resp.ok || (resp.headers.get('content-type') ?? '').includes('text/html')) return;
        out.set(o.id, parseTrveCsv(await resp.text()));
      } catch {
        /* offer unavailable offline: costs for it stay empty */
      }
    }),
  );
  return out;
}

/**
 * #946: a power simulated in Offres that differs from the one of the contract on at least one of
 * these days: it changes a figure computed over them, so it is said. A contract that changed power
 * during the year is the case a comparison with the last day alone would miss.
 */
export function simulatedOver(sim: number | null, days: Iterable<string>, contractKva: (day: string) => number): boolean {
  if (!sim) return false;
  for (const d of days) if (contractKva(d) !== sim) return true;
  return false;
}

/** #1241: with no contract typed, « celle de mon contrat » is a default one (resolveContract): said. */
export const contractPowerLabel = (source: ResolvedContract['source'], kva: number) =>
  source === 'default' ? `celle de mon contrat (aucun saisi : ${kva} kVA)` : 'celle de mon contrat';

export function periodAt(contracts: ContractPeriod[], day: string): ContractPeriod | null {
  let found: ContractPeriod | null = null;
  for (const c of [...contracts].sort((a, b) => (a.from < b.from ? -1 : 1))) if (c.from <= day) found = c;
  return found ?? contracts[0] ?? null;
}

/**
 * #1221: does the official price list of its offer say a price for period `i` of the contract (sorted), on
 * one day of it at least? « Base » stops at 15 kVA. The first period holds before its date too (periodAt).
 */
export function periodPriced(list: ContractPeriod[], i: number, offers: Map<string, TrveRow[]>): boolean {
  const c = list[i];
  const [from, next] = [i ? c.from : '', list[i + 1]?.from ?? '9999'];
  return (offers.get(c.offer) ?? []).some((r) => r.kva === c.kva && r.from < next && (!r.to || r.to >= from));
}

/** EDF Tempo prices (CRE) and the public history of day colours (1 blue, 2 white, 3 red). */
export async function loadTempo(): Promise<{ rows: TempoRow[]; days: Map<string, number> }> {
  const get = async (f: string) => {
    try {
      const r = await fetch(`tarifs/${f}`, { cache: 'no-cache' });
      return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html') ? r : null;
    } catch {
      return null;
    }
  };
  const [csv, days] = await Promise.all([get('Option_Tempo.csv'), get('tempo_jours.json')]);
  return {
    rows: csv ? parseTempoCsv(await csv.text()) : [],
    days: days ? new Map(Object.entries((await days.json()) as Record<string, number>)) : new Map(),
  };
}
