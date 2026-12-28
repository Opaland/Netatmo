// The sentence « À climat égal » of the yearly report, one wording for the full report and the
// anonymised one (#1139: the second gave the household the fall due to the stove). Pure.
import { fmtKwh, signedPct } from './glossary';

export interface ClimateFigures {
  change: number; // % of heating kWh per degree day vs the year before
  /** The same with the stove's wood on both sides (null: no wood burnt). */
  withWood: number | null;
  burnt: [now: number, before: number]; // kWh of wood
  /** The doubts and days compared, already escaped ('' if none). No room name in it. */
  caveat: string;
  /** #1006: radiators switched off on purpose in the fall; `wood`: all for a stove. */
  stopped: { wood: boolean; rooms: string } | null;
}

/** The inner HTML of the line. `named`: the rooms switched off are named (never in the anonymised report). */
export function climateSentence(c: ClimateFigures, year: number, named: boolean): string {
  const wood =
    c.withWood !== null
      ? `, et de <strong>${signedPct(c.withWood)}</strong> avec le bois du poêle (${fmtKwh(c.burnt[0])}, contre ${fmtKwh(c.burnt[1])}), qui l’a en partie remplacé`
      : '';
  const off =
    c.withWood === null && c.stopped
      ? ` Une partie vient ${c.stopped.wood ? 'd’un autre mode de chauffage' : 'de radiateurs arrêtés volontairement'}, pas des réglages${named ? ` : ${c.stopped.rooms}` : ''}.`
      : '';
  return `À climat égal, le chauffage${c.withWood !== null ? ' électrique' : ''} a évolué de <strong>${signedPct(c.change)}</strong> par degré-jour par rapport à ${year - 1}${wood}${c.caveat ? ` (${c.caveat})` : ''}.${off}`;
}
