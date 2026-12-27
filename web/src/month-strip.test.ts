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

  const rects = (svg: string, cls: string) =>
    [...svg.matchAll(new RegExp(`<rect class="${cls}" x="([\\d.]+)" y="([\\d.]+)" width="([\\d.]+)" height="([\\d.]+)"`, 'g'))].map((m) => ({ x: +m[1], y: +m[2], w: +m[3], h: +m[4] }));
  const BASE = 96;

  it('a day twice as dear is a column twice as high, and the blue sits on the orange', () => {
    const svg = stripSvg(stripModel([{ day: 1, heating: 2, water: 0 }, { day: 2, heating: 4, water: 2 }], 30, null, null), 'x');
    const [a, b] = rects(svg, 'h');
    expect(b.h / a.h).toBeCloseTo(2, 1);
    expect(a.y + a.h).toBeCloseTo(BASE, 1);
    const [w] = rects(svg, 'w');
    expect(w.y + w.h).toBeLessThanOrEqual(b.y); // the bottom of the blue never bites the orange
    expect(BASE - w.y).toBeCloseTo(b.h * 1.5, 0); // top of the stack = heating + water
  });

  it('the columns keep their day and stay inside the frame, the 31st included', () => {
    const svg = stripSvg(stripModel(days(31, 2, 1), 31, null, null), 'x');
    const h = rects(svg, 'h');
    expect(h.length).toBe(31);
    for (let k = 1; k < h.length; k++) expect(h[k].x).toBeGreaterThanOrEqual(h[k - 1].x + h[k - 1].w);
    expect(h[30].x + h[30].w).toBeLessThanOrEqual(330);
    // a day without a reading keeps its place: the next one does not slide
    const gap = rects(stripSvg(stripModel([{ day: 1, heating: 2, water: 0 }, { day: 2, heating: 0, water: 0 }, { day: 3, heating: 2, water: 0 }], 31, null, null), 'x'), 'h');
    expect(gap[1].x).toBeCloseTo(h[2].x, 1);
  });

  it('the expected line is drawn at the height of an expected day, across the month', () => {
    const svg = stripSvg(stripModel(days(8, 4, 0), 30, 16, null), 'x'); // 2 a day expected, 4 spent
    const [, x2, y1] = svg.match(/class="e" x1="0" x2="([\d.]+)" y1="([\d.]+)"/)!;
    expect(+x2).toBe(330);
    const [col] = rects(svg, 'h');
    expect((BASE - +y1) / col.h).toBeCloseTo(0.5, 1);
  });

  it('days to come dearer than every day spent set the scale: nothing is clipped', () => {
    const m = stripModel(days(8, 1, 0), 30, null, 8 + 22 * 5);
    expect(m.max).toBeCloseTo(5);
    const svg = stripSvg(m, 'x');
    expect(rects(svg, 'r')[0].h / rects(svg, 'h')[0].h).toBeCloseTo(5, 0);
  });

  it('#905: a tiny amount of hot water draws nothing rather than a pixel bitten out of the heating', () => {
    const svg = stripSvg(stripModel([{ day: 1, heating: 10, water: 0.01 }, { day: 2, heating: 10, water: 3 }], 30, null, null), 'x');
    expect(svg.match(/class="w"/g)).toHaveLength(1);
    for (const h of [...svg.matchAll(/class="w"[^>]* height="([\d.]+)"/g)].map((m) => Number(m[1]))) expect(h).toBeGreaterThan(1);
  });

  it('#905: a small amount of hot water in a cold month is still drawn, at its true height', () => {
    // 1.5 kWh of water on a day of 60: 2.4 % of the scale, 2.2 units of the 90
    const svg = stripSvg(stripModel([{ day: 1, heating: 60, water: 1.5 }], 30, null, null), 'x');
    const h = Number(/class="w"[^>]* height="([\d.]+)"/.exec(svg)?.[1]);
    expect(h).toBeGreaterThan(2);
    expect(h).toBeLessThan(2.4);
  });

  it('#901: a day without a reading is marked under its column, a day at zero is not', () => {
    const svg = stripSvg(stripModel([{ day: 1, heating: 4, water: 1 }, { day: 2, heating: 0, water: 0, missing: true }, { day: 3, heating: 0, water: 0 }], 30, null, null), 'x');
    const marks = [...svg.matchAll(/class="m" x="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(marks).toHaveLength(1);
    // under the second day (330 / 30 = 11 units a day)
    expect(marks[0]).toBeGreaterThanOrEqual(11);
    expect(marks[0]).toBeLessThan(22);
  });
});

describe('D172: the average expected is over the days read', () => {
  it('a day lost expects nothing', () => {
    const day = (n: number, missing = false) => ({ day: n, heating: missing ? 0 : 3, water: 0, missing });
    expect(stripModel([day(1), day(2, true), day(3, true), day(4)], 30, 6, null).expectedPerDay).toBe(3);
  });
});
