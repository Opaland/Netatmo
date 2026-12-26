import { describe, expect, it } from 'vitest';
import { stripModel, stripSvg, stripTicks } from './month-strip';

const days = (n: number, heating: number, water: number) => Array.from({ length: n }, (_, i) => ({ day: i + 1, heating, water }));

describe('le mois en bandes (D139)', () => {
  it('the expected line is the expected amount at this date spread over the days elapsed', () => {
    expect(stripModel(days(8, 2, 1), 30, 27, null).expectedPerDay).toBeCloseTo(27 / 8);
    expect(stripModel(days(8, 2, 1), 30, null, null).expectedPerDay).toBeNull();
  });

  it('the days to come add up, with the days spent, to the projection of the verdict', () => {
    const m = stripModel(days(8, 2, 1), 30, 27, 126);
    const spent = m.spent.reduce((a, d) => a + d.heating + d.water, 0);
    expect(spent + m.restPerDay! * (30 - 8)).toBeCloseTo(126);
  });

  it('a projection under what is already spent draws no negative day, and the last day has no day to come', () => {
    expect(stripModel(days(8, 2, 1), 30, 27, 10).restPerDay).toBe(0);
    expect(stripModel(days(30, 2, 1), 30, 90, 90).restPerDay).toBeNull();
  });

  it('nothing spent yet: a scale that still draws (no division by zero)', () => {
    const m = stripModel(days(1, 0, 0), 30, null, null);
    expect(m.max).toBe(1);
    expect(stripSvg(m, 'x')).not.toMatch(/NaN|Infinity/);
  });

  it('draws one column per day spent and one hatched column per day to come, inside the frame', () => {
    const svg = stripSvg(stripModel(days(8, 2, 1), 30, 27, 126), 'Novembre : 24 € dépensés');
    expect(svg.match(/class="h"/g)?.length).toBe(8);
    expect(svg.match(/class="w"/g)?.length).toBe(8);
    expect(svg.match(/class="r"/g)?.length).toBe(22);
    expect(svg.match(/class="e"/g)?.length).toBe(1);
    expect(svg).toContain('role="img" aria-label="Novembre : 24 € dépensés"');
    for (const m of svg.matchAll(/ y="(-?[\d.]+)"/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(0);
    for (const m of svg.matchAll(/ height="(-?[\d.]+)"/g)) expect(Number(m[1])).toBeGreaterThan(0);
  });

  it('a day without hot water has no blue box, a day without heating no orange one', () => {
    const svg = stripSvg(stripModel([{ day: 1, heating: 2, water: 0 }, { day: 2, heating: 0, water: 1 }], 30, null, null), 'x');
    expect(svg.match(/class="h"/g)?.length).toBe(1);
    expect(svg.match(/class="w"/g)?.length).toBe(1);
  });

  it('the ticks name the first and the last day, each once, inside the strip', () => {
    const html = stripTicks(stripModel(days(8, 2, 1), 28, null, null));
    expect([...html.matchAll(/>(\d+)<\/span>/g)].map((m) => m[1])).toEqual(['1', '8', '15', '22', '28']);
    for (const m of html.matchAll(/left:([\d.]+)%/g)) expect(Number(m[1])).toBeLessThan(100);
    expect(stripTicks(stripModel(days(8, 2, 1), 22, null, null)).match(/<span/g)?.length).toBe(4);
  });
});
