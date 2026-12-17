// #724: one rule for the standby and its drift. The collector (collector/standby.py) opens the issue
// « 📈 Consommation de veille en hausse »; the app shows the watts and the euros on the Usages tab. Both
// sides are held to the same cases (AGENTS.md §5): tests/test_veille_en_hausse.py reads this same file.
import { describe, expect, it } from 'vitest';
import raw from './__fixtures__/standby-drift.json';
import { type Curve, measuredWatts, standbyTalon } from './curve';
import { type StandbyDrift, TALON_DERIVE_NUITS, TALON_DERIVE_W, TALON_REF_JOURS, TALON_REF_MIN_NUITS, standbyDrift } from './standby-drift';

interface Case {
  name: string;
  tz: string;
  curve: Record<string, number>;
  hourly: Record<string, Record<string, number>>; // kWh per local hour
  rooms: string[];
  standby: number | null;
  drift: StandbyDrift | null;
}
const vector = raw as unknown as { thresholds: Record<string, number>; cases: Case[] };

function inputs(c: Case) {
  const curve: Curve = new Map(Object.entries(c.curve));
  const hourly = new Map(Object.entries(c.hourly).map(([r, h]) => [r, new Map(Object.entries(h))]));
  const minus = c.rooms.length ? measuredWatts(hourly, new Set(c.rooms), c.tz) : undefined;
  return { curve, minus };
}

describe('veille en hausse : la règle de l’appli et celle du collecteur (standby-drift.json)', () => {
  it('les mêmes seuils (D111)', () => {
    expect({ TALON_DERIVE_W, TALON_DERIVE_NUITS, TALON_REF_JOURS, TALON_REF_MIN_NUITS }).toEqual(vector.thresholds);
  });

  it.each(vector.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const { curve, minus } = inputs(c);
    const got = standbyDrift(curve, c.tz, minus);
    if (c.drift === null) {
      expect(got).toBeNull();
    } else {
      expect(got).not.toBeNull();
      expect(got!.drifting).toBe(c.drift.drifting);
      expect(got!.last).toBe(c.drift.last);
      expect(got!.ref_nights).toBe(c.drift.ref_nights);
      expect(got!.reference).toBeCloseTo(c.drift.reference, 6);
      expect(got!.excess).toBeCloseTo(c.drift.excess, 6);
      expect(got!.nights.map(([d]) => d)).toEqual(c.drift.nights.map(([d]) => d));
      got!.nights.forEach(([, w], i) => expect(w).toBeCloseTo(c.drift!.nights[i][1], 6));
    }
    const days = [...curve.keys()].map((k) => k.slice(0, 10)).sort();
    const s = days.length ? standbyTalon(curve, c.tz, days[0], days[days.length - 1], minus) : null;
    if (c.standby === null) expect(s).toBeNull();
    else expect(s!.watts).toBeCloseTo(c.standby, 6);
  });

  it('le vecteur couvre la dérive, le bruit d’une nuit, le retour sous le seuil et le non-jugé', () => {
    const by = (re: RegExp) => vector.cases.filter((c) => re.test(c.name));
    expect(by(/^dérive/).every((c) => c.drift?.drifting)).toBe(true);
    expect(by(/bruit/).every((c) => c.drift && !c.drift.drifting)).toBe(true);
    expect(by(/retour sous le seuil/).every((c) => c.drift && !c.drift.drifting)).toBe(true);
    expect(by(/non jugé/).filter((c) => c.drift === null).length).toBeGreaterThanOrEqual(4);
  });
});
