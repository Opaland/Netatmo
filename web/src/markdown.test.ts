import { describe, expect, it } from 'vitest';
import { headingLevels, renderMarkdown } from './markdown';

const levels = (html: string) => [...html.matchAll(/<h(\d)>/g)].map((m) => Number(m[1]));

describe('renderMarkdown, levels of the headings (#745)', () => {
  it('gives `##` sections the level under the card heading, not two below it', () => {
    expect(levels(renderMarkdown('## Un mois sobre\n\ntexte\n\n## Ce qui a compté\n- a\n\n## À essayer'))).toEqual([3, 3, 3]);
  });

  it('ranks the depths used: `#` then `###` are one level apart', () => {
    expect(levels(renderMarkdown('# A\n### B\n### C\n# D'))).toEqual([3, 4, 4, 3]);
  });

  it('never goes more than one level below the heading before it', () => {
    // the deeper depth comes first: it starts at `top`, then the next one may only go one below
    expect(headingLevels([3, 1, 2, 3])).toEqual([3, 3, 4, 5]);
    expect(headingLevels([4, 4])).toEqual([3, 3]);
    for (const ds of [[1, 4], [2, 3, 4, 1, 4], [4, 1, 3, 2], [1, 2, 3, 4]]) {
      const lv = headingLevels(ds);
      expect(lv[0]).toBe(3);
      lv.forEach((l, i) => i && expect(l - lv[i - 1]).toBeLessThanOrEqual(1));
    }
  });

  it('starts from the level asked (a text under an h3)', () => {
    expect(levels(renderMarkdown('## A\n### B', 4))).toEqual([4, 5]);
  });
});
