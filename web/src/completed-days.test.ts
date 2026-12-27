// A total set against a grid (kWh/m² a year, the DPE mark): days lost must not give a better letter.
// Seen red on the sum of the days read: a home in class E read D after six winter weeks lost.
import { describe, expect, it } from 'vitest';
import { type DayRecord, addDays, dayOfYear } from './aggregate';
import { dpeMark } from './isolation';
import { completedDays, completedText, lostRoomDays } from './room-offline';

const LAST = '2026-06-30';
const FROM = '2025-07-01';
const heat = (day: string) => Math.max(0, 40 * Math.cos(((dayOfYear(`2025${day.slice(4)}`) - 15) / 365) * 2 * Math.PI));
function year(...holes: [string, string][]): DayRecord[] {
  const out: DayRecord[] = [];
  for (let day = FROM; day <= LAST; day = addDays(day, 1)) {
    if (holes.some(([a, b]) => day >= a && day <= b)) continue;
    out.push({ day, room: 'salon', cat: 'heating', kwh: heat(day) * 0.6 }, { day, room: 'chambre', cat: 'heating', kwh: heat(day) * 0.4 }, { day, room: 'ballon', cat: 'water_heater', kwh: 6 });
  }
  return out;
}
const mark = (records: DayRecord[]) => {
  const done = completedDays(records, lostRoomDays(records, LAST), FROM, LAST);
  return { done, m: dpeMark(done.records, { salon: 32, chambre: 30 }, ['salon', 'chambre'], ['ballon'], [], null, FROM, LAST, LAST)! };
};

describe('jours perdus : un total de l’année reste celui de l’année', () => {
  const whole = mark(year()).m;
  for (const [name, hole] of [['six semaines d’hiver', ['2026-01-05', '2026-02-15']], ['trois semaines de mars', ['2026-03-01', '2026-03-21']], ['un mois d’été', ['2025-08-01', '2025-08-31']]] as [string, [string, string]][])
    it(name, () => {
      const { done, m } = mark(year(hole));
      expect(m.primaryPerM2 / whole.primaryPerM2).toBeCloseTo(1, 1);
      expect(m.cls).toBe(whole.cls);
      expect(done.tooMany).toBe(false);
    });

  it('sans la règle, la lettre changeait', () => {
    const cut = dpeMark(year(['2026-01-05', '2026-02-15']), { salon: 32, chambre: 30 }, ['salon', 'chambre'], ['ballon'], [], null, FROM, LAST, LAST)!;
    expect(cut.cls).not.toBe(whole.cls);
  });

  it('trois mois d’hiver perdus : trop pour un repère', () => {
    expect(mark(year(['2025-12-01', '2026-02-28'])).done.tooMany).toBe(true);
  });

  it('une pièce jamais relevée sur la période n’est pas inventée ; rien de perdu, rien d’ajouté', () => {
    const old: DayRecord = { day: '2025-01-01', room: 'grenier', cat: 'heating', kwh: 9 };
    const records = [old, ...year()];
    const done = completedDays(records, lostRoomDays(records, LAST), FROM, LAST);
    expect(done).toEqual({ records, days: 0, tooMany: false });
  });

  it('une chambre regroupée est complétée sous le nom affiché', () => {
    const raw = year(['2026-03-01', '2026-03-10']);
    const done = completedDays(raw, lostRoomDays(raw, LAST), FROM, LAST, new Map([['chambre', 'chambres']]));
    expect(done.days).toBe(10);
    expect(done.records.filter((r) => r.room === 'chambres')).toHaveLength(10);
    expect(completedText(10)).toBe('10 jours sans relevé, estimés d’après les jours voisins');
    expect(completedText(1)).toBe('1 jour sans relevé, estimé d’après les jours voisins');
  });
});
