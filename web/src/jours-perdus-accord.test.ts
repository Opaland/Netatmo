// The rule of the days lost exists twice: here (readOnBoth, room-offline.ts) and in the collector
// (review.not_compared), which prepares what the AI comments. A comment said « its twin »; the same cases
// on both sides hold it (AGENTS.md §5; tests/test_jours_perdus_accord.py).
import { describe, expect, it } from 'vitest';
import shared from './__fixtures__/jours-perdus.json';
import { type DayRecord, addDays, minusYears } from './aggregate';
import { lostRoomDays, readOnBoth, unmeasuredRooms, withoutRooms } from './room-offline';

interface Room {
  from: string;
  to: string;
  trous?: string[][];
}
interface Case {
  nom: string;
  debut: string;
  fin: string;
  pieces: Record<string, Room>;
  arrets?: { room: string; from: string }[];
  sorties: string[];
  jours: string[][];
}
const span = ([a, b]: string[]) => {
  const out: string[] = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
};

describe('jours perdus : l’application et le collecteur écartent la même chose', () => {
  it.each(shared.cas as unknown as Case[])('$nom', (c) => {
    const records = Object.entries(c.pieces).flatMap(([room, p]) => {
      const gone = new Set((p.trous ?? []).flatMap(span));
      return span([p.from, p.to]).filter((d) => !gone.has(d)).map((day): DayRecord => ({ day, room, cat: 'heating', kwh: 1 }));
    });
    const stops = c.arrets ?? [];
    const out = unmeasuredRooms(records, c.debut, c.fin, minusYears(c.debut), minusYears(c.fin), new Set(stops.map((s) => s.room)));
    const r = readOnBoth(withoutRooms(records, out).records, lostRoomDays(records, '2026-02-28', stops), c.debut, c.fin);
    expect([...out, ...r.silent].sort()).toEqual(c.sorties);
    expect([...r.cut].sort()).toEqual(c.jours.flatMap(span).sort());
  });
});
