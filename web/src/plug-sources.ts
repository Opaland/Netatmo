// #770, #752: which smart-plug lines the state of the sources shows. One rule for ⚙ Sources de
// données, État des données and the first-launch assistant (AGENTS.md §5): a brand is listed
// when it is configured (the collector's flag, its state in the sources, or its document), and a
// home without any plug sees one generic line that leads to the configuration.

export type PlugBrand = 'meross' | 'shelly';

/** #770: the one line of a home without any plug. Proposed by the issue, to confirm by the owner. */
export const NO_PLUG_LABEL = 'Prises connectées';

/** Where the generic line leads on ⚙ Sources de données: the first plug group of the identifiers. */
export const NO_PLUG_FIELD = 'MEROSS_EMAIL';

/** The plug brands, in the order of the lists, with their label (the words of SOURCE_NAME). */
export const PLUG_BRANDS: { key: PlugBrand; label: string; flag: 'has_meross' | 'has_shelly' }[] = [
  { key: 'meross', label: 'Prises Meross', flag: 'has_meross' },
  { key: 'shelly', label: 'Prises Shelly', flag: 'has_shelly' },
];

export interface PlugLine {
  /** null: the generic line of a home without any plug. */
  key: PlugBrand | null;
  label: string;
  /** Configured: the collector wrote its flag or has a state for it (ok or failing). */
  on: boolean;
}

/**
 * #770, #782: a brand is configured when the collector wrote its flag (a day measured) or a state for
 * it in the sources (ok or failing). The rule of the lines below, and of the request of
 * shelly.enc.json at unlock (data.ts): a home without Shelly does not ask for a file it has not.
 */
export function plugConfigured(meta: { has_meross?: boolean; has_shelly?: boolean; sources?: Record<string, unknown> }, brand: PlugBrand, sources = meta.sources): boolean {
  const flag = PLUG_BRANDS.find((b) => b.key === brand)!.flag;
  return meta[flag] === true || (!!sources && Object.hasOwn(sources, brand) && !!sources[brand]);
}

/**
 * The plug lines of the state of the sources. `docs`: brands whose document the app already holds
 * (the Shelly document is read with the dataset).
 */
export function plugLines(
  meta: { has_meross?: boolean; has_shelly?: boolean },
  sources: Record<string, unknown> | undefined,
  docs: Partial<Record<PlugBrand, unknown>> = {},
): PlugLine[] {
  const lines = PLUG_BRANDS.filter((b) => plugConfigured(meta, b.key, sources) || !!docs[b.key]).map((b) => ({ key: b.key, label: b.label, on: true }));
  return lines.length ? lines : [{ key: null, label: NO_PLUG_LABEL, on: false }];
}
