// #1054: the electrical panel entered in ⚙ Mon logement, and the room « coupée au tableau ».
// Fictitious circuits only.
import { describe, expect, it } from 'vitest';
import cases from './__fixtures__/panel-cut.json';
import { MAX_BOARDS, MAX_BREAKERS, MAX_ROWS, cutRooms, panelJson, parsePanel } from './panel';
import { SECRET_MAX_BYTES, secretTooBig } from './settings';

const panelOf = (breakers: unknown[]) => parsePanel({ boards: [{ name: 'A', rows: [{ rcd: 'AC', breakers }] }] });

describe('#1054: reading a panel', () => {
  it('keeps what is well formed and drops the rest', () => {
    const p = parsePanel({
      boards: [
        {
          name: '  Tableau\tA ',
          rows: [{ rcd: 'B', breakers: [{ label: 'Bureau', amps: 16, use: 'radiateur', room: 'r-bureau', off: true }, { use: 'inconnu', amps: 999, room: 'a b', off: 'oui' }, null, 'x'] }],
        },
        null,
      ],
    });
    expect(p).toEqual({
      boards: [
        {
          name: 'Tableau A',
          rows: [
            {
              rcd: '',
              breakers: [
                { label: 'Bureau', amps: 16, use: 'radiateur', room: 'r-bureau', off: true },
                { label: '', amps: 0, use: 'autre', room: '', off: false },
              ],
            },
          ],
        },
      ],
    });
  });

  it('is null without a board, and reads back its own text', () => {
    for (const v of [null, 3, 'x', [], {}, { boards: [] }, { boards: 'x' }, { boards: [null] }]) expect(parsePanel(v), JSON.stringify(v)).toBeNull();
    const p = panelOf([{ label: 'Four', amps: 32, use: 'cuisson' }])!;
    expect(parsePanel(JSON.parse(panelJson(p)))).toEqual(p);
  });

  it('is bounded, and the largest panel still fits in a repository secret', () => {
    const b = { label: '😀'.repeat(60), amps: 40, use: 'seche-serviettes', room: 'r'.repeat(64), off: true };
    const p = parsePanel({ boards: Array.from({ length: 9 }, () => ({ name: '😀'.repeat(60), rows: Array.from({ length: 20 }, () => ({ rcd: 'AC', breakers: Array.from({ length: 40 }, () => b) })) })) })!;
    expect(p.boards.length).toBe(MAX_BOARDS);
    expect(p.boards.every((x) => x.rows.length <= MAX_ROWS)).toBe(true);
    expect(p.boards.flatMap((x) => x.rows.flatMap((r) => r.breakers)).length).toBe(MAX_BREAKERS);
    const text = panelJson(p);
    expect(secretTooBig(text)).toBeNull();
    expect(new TextEncoder().encode(text).length).toBeLessThan(SECRET_MAX_BYTES);
  });
});

describe('#1054: the rooms cut at the panel', () => {
  for (const c of cases.cases)
    it(c.name, () => {
      expect([...cutRooms(panelOf(c.breakers), cases.rooms)].sort()).toEqual([...c.cut].sort());
    });
  it('no panel, no room cut', () => expect(cutRooms(null, cases.rooms).size).toBe(0));
});
