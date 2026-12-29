// #748: « every term of the lexicon written in a card can be touched in that card » — the check of
// the rendered page, for the sweep (every route, fixture and display) and the help page e2e. The
// words of each term are read from src/lexicon.ts (one list, AGENTS.md §5); the rest is measured on
// the page: every text the reader sees counts (a label, an option, a button too), but not a
// definition already opened, what is hidden, nor what only a screen reader reads. A link counts
// for the page it opens, not this one (« Veille » in the list of the Usages tab opens the page
// Veille, where the term is touchable, and the sweep checks it there): no button fits in a link. Nor does a name written as such count
// (translate=no, as in NOT_HERE of lexicon.ts): « Veille de la collecte » is a program of GitHub.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lexicon.ts');

/** [term, regex source, flags] of each term of the lexicon (src/lexicon.ts, `match:`). */
export function lexiconMatches() {
  const src = readFileSync(SRC, 'utf8');
  const block = /export const GLOSSARY[\s\S]*?\n\};/.exec(src)?.[0];
  if (!block) throw new Error('lexicon.ts : GLOSSARY introuvable');
  const out = [...block.matchAll(/^ {2}(\w+): \{[\s\S]*?match: \/((?:\\\/|[^/\n])+)\/(\w*)/gm)].map((m) => [m[1], m[2], m[3]]);
  const keys = [...block.matchAll(/^ {2}(\w+): \{/gm)].map((m) => m[1]);
  if (!out.length || out.length !== keys.length) throw new Error(`lexicon.ts : ${keys.length} termes, ${out.length} motifs lus`);
  return out;
}

/**
 * Terms written in the view without a touchable definition in their card (or in the page, outside
 * the cards): [{ term, card }] where `card` is the title of the card (or its number when `quiet`,
 * real data: no text of the page in the logs).
 */
export function untermed(page, quiet = false) {
  return page.evaluate(
    ({ matches, quiet }) => {
      const view = document.getElementById('view');
      if (!view) return [];
      const SKIP = 'a[href], .term-def, [hidden], .sr-only, [aria-hidden="true"], [translate=no], script, style, template, [_echarts_instance_]';
      const units = new Map();
      const walk = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const el = n.parentElement;
        if (!el || el.closest(SKIP)) continue;
        const u = el.closest('.card') ?? view;
        units.set(u, (units.get(u) ?? '') + n.nodeValue + ' ');
      }
      const out = [];
      const cards = [...view.querySelectorAll('.card')];
      for (const [u, text] of units) {
        for (const [t, src, flags] of matches) {
          if (!new RegExp(src, flags).test(text)) continue;
          const ok = [...u.querySelectorAll(`button.term[data-term="${t}"], dfn[data-term="${t}"]`)].some((b) => (b.closest('.card') ?? view) === u);
          if (ok) continue;
          const title = u === view ? 'la page' : (u.querySelector('h2, h3')?.textContent?.trim() ?? '').slice(0, 60);
          out.push({ term: t, card: quiet ? (u === view ? 'la page' : `carte ${cards.indexOf(u) + 1}`) : title || `carte ${cards.indexOf(u) + 1}` });
        }
      }
      return out;
    },
    { matches: lexiconMatches(), quiet },
  );
}
