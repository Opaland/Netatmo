// #1054: what the app says of a room cut at the panel: « coupée au tableau », never « hors ligne ».
import { describe, expect, it } from 'vitest';
import { leftOut } from './home';
import { type OfflineRun, applyCut, estimateOffline, offlineText } from './room-offline';

const run = (over: Partial<OfflineRun> = {}): OfflineRun => ({ room: 'r-bureau', from: '2026-01-10', to: '2026-02-01', days: 23, ongoing: true, ...over });

describe('#1054: « coupée au tableau »', () => {
  it('marks the ongoing silence of a cut room only', () => {
    const past = run({ ongoing: false, from: '2025-03-01', to: '2025-03-05' });
    const stopped = run({ stopped: { room: 'r-bureau', from: '2026-01-01', reason: 'poele', label: '' } });
    const other = run({ room: 'r-salon' });
    expect(applyCut([past, stopped, other, run()], new Set(['r-bureau'])).map((r) => !!r.cut)).toEqual([false, false, false, true]);
    expect(applyCut([run()], new Set()).map((r) => !!r.cut)).toEqual([false]);
  });

  it('says so, not « hors ligne »', () => {
    expect(offlineText({ ...run(), cut: true }, false)).toBe('coupée au tableau depuis le 10 janv.');
    expect(offlineText(run(), false)).toBe('hors ligne depuis le 10 janv.');
    expect(leftOut(['Bureau'], ['Bureau'])).toBe('hors Bureau, coupée au tableau');
    expect(leftOut(['Bureau', 'Salon'], ['Bureau', 'Salon'])).toBe('hors Bureau et Salon, coupées au tableau');
    expect(leftOut(['Bureau', 'Salon'], ['Bureau'])).toBe('hors Bureau et Salon, hors ligne ou coupées au tableau');
    expect(leftOut(['Salon'], ['Bureau'])).toBe('hors Salon, hors ligne');
  });

  it('estimates nothing for a circuit off: the meter is not shared out to it', () => {
    const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2025, 11, 1 + i)).toISOString().slice(0, 10));
    const linky = new Map(days.map((d) => [d, 10]));
    const records = days.filter((d) => d < '2026-01-10').map((d) => ({ day: d, room: 'r-bureau', kwh: 2, cat: 'heating' as const }));
    const gone = run({ to: days.at(-1)! });
    const all = [...records, ...days.map((d) => ({ day: d, room: 'r-salon', kwh: 1, cat: 'heating' as const }))];
    expect(estimateOffline(all, [gone], linky, null).days.size).toBeGreaterThan(0); // the witness
    expect(estimateOffline(all, [{ ...gone, cut: true }], linky, null).days.size).toBe(0);
  });
});
