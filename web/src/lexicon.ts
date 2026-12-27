// #748: the lexicon of the whole app (it was the glossary of the simple mode only, S-7.13). One
// list of terms, each with the words that name it on screen and a one-sentence definition in plain
// French: touching the term shows the definition (and main.ts reads it aloud). The definitions are
// written once, here; « Aide et lexique » (⚙, views/aide.ts) lists them all.
//
// Where a term is touchable: `term()` writes it in a sentence by hand (vue simple), and
// `glossView()` does it for every other page as soon as the view is drawn (`watchLexicon`, main.ts): the first
// time a term appears in a card (and in the page outside the cards), it becomes a touchable term.
// One place, so that a page added later is covered without anyone thinking of it (AGENTS.md §6);
// the sweep checks it on the rendered pages (e2e/sweep.mjs, « lexique »).
import { escapeHtml as esc } from './charts';
import { html } from './trusted';

export type Term = 'kwh' | 'kva' | 'hc' | 'dju' | 'cop' | 'talon' | 'signature' | 'consigne' | 'climat' | 'delestage' | 'veille';

export interface LexiconEntry {
  /** The word of the term in the lexicon and in `term()` by default. */
  label: string;
  /** The definition: one sentence of 15 words at most, no acronym (S-7.13, plain.test.ts). */
  def: string;
  /** The words that name it on screen (case written as on screen: « HC », never « hc »). */
  match: RegExp;
}

/**
 * The terms, in the order of the lexicon. Vocabulary proposed by #748, to be confirmed by the
 * owner: « talon » and « veille » name the same thing (the Usages tab says « Veille », the absences
 * « talon »); both are defined, each pointing to the other, until one word is chosen.
 */
export const GLOSSARY: Record<Term, LexiconEntry> = {
  kwh: { label: 'kWh', def: "Un kWh, c'est l'électricité d'un radiateur de 1 000 watts allumé une heure.", match: /\bkWh\b/ },
  kva: {
    label: 'kVA',
    def: 'Le kVA mesure la puissance que votre abonnement autorise en même temps.',
    match: /\bkVA\b/,
  },
  hc: {
    label: 'heures creuses',
    def: 'Les heures creuses coûtent moins cher, souvent la nuit ; les autres sont les heures pleines.',
    match: /[Hh]eures (?:creuses|pleines)|\bH[PC]\b/,
  },
  dju: {
    label: 'degrés-jours',
    def: 'Les degrés-jours mesurent le froid : 18 °C moins la température moyenne de chaque jour.',
    match: /[Dd]egrés?-jours?|\bDJU\b/,
  },
  cop: {
    label: 'COP',
    def: "Le coefficient de performance : les kWh de chaleur donnés pour 1 kWh d'électricité.",
    match: /\bCOP\b/,
  },
  talon: {
    label: 'talon',
    def: 'Le talon, aussi appelé veille, est ce que le logement consomme sans arrêt.',
    match: /\b[Tt]alon\b/,
  },
  signature: {
    label: 'signature énergétique',
    def: 'La signature énergétique relie le chauffage de chaque jour au froid dehors.',
    match: /\b[Ss]ignatures?\b/,
  },
  consigne: {
    label: 'consigne',
    def: "La consigne est la température demandée aux radiateurs, que la pièce n'atteint pas toujours.",
    match: /\b[Cc]onsignes?\b/,
  },
  climat: {
    label: 'climat égal',
    def: "À climat égal, le chauffage est compté par degré-jour, sans l'effet de la météo.",
    match: /[Cc]limat égal/,
  },
  delestage: {
    label: 'délestage',
    def: 'Le délestage coupe un radiateur un moment pour ne pas dépasser votre puissance.',
    match: /[Dd]élestages?/,
  },
  veille: { label: 'veille', def: 'La veille est ce que la maison consomme sans arrêt, même la nuit.', match: /\b[Vv]eille\b/ },
};
export const TERMS = Object.keys(GLOSSARY) as Term[];

let uid = 0;
/**
 * A term the reader can touch: a disclosure button followed by its definition (hidden until
 * touched). The definition follows the button in reading order; main.ts also announces it.
 */
export function term(t: Term, label = GLOSSARY[t].label): string {
  const id = `def-${t}-${++uid}`;
  return `<button type="button" class="term" data-term="${t}" aria-expanded="false" aria-controls="${id}">${esc(label)}</button><span class="term-def" id="${id}" hidden> (${esc(GLOSSARY[t].def)})</span>`;
}

/** Toggle a term button; returns the definition to announce when it opens, else null. */
export function toggleTerm(btn: HTMLElement): string | null {
  const def = document.getElementById(btn.getAttribute('aria-controls') ?? '');
  if (!def) return null;
  const open = btn.getAttribute('aria-expanded') !== 'true';
  btn.setAttribute('aria-expanded', String(open));
  def.hidden = !open;
  return open ? (GLOSSARY[btn.dataset.term as Term]?.def ?? null) : null;
}

/** The first term named in `text`, with its place ({ t, at, len }), or null. */
export function findTerm(text: string, terms: readonly Term[] = TERMS): { t: Term; at: number; len: number } | null {
  let best: { t: Term; at: number; len: number } | null = null;
  for (const t of terms) {
    const m = GLOSSARY[t].match.exec(text);
    if (m && (!best || m.index < best.at)) best = { t, at: m.index, len: m[0].length };
  }
  return best;
}

/**
 * The block a term is explained in once: its card, else the page. A term defined in a card is
 * touchable in that card; one written outside the cards, in the page itself.
 */
export const UNIT = '.card';
/**
 * Where a word is not made touchable: controls (a button in a button or a label is invalid), what is
 * not read on screen, the definitions themselves, and a table that scrolls sideways (a button in it
 * slid under its pinned first column when reached by Tab: e2e/clavier.mjs, Air et confort): a card
 * whose term is only in such a table says it in a sentence (term()).
 */
export const NOT_HERE =
  '.table-wrap, button, a, label, select, option, textarea, input, summary, [role=button], [role=tab], [role=radio], [contenteditable], script, style, svg, canvas, pre, code, kbd, [hidden], [aria-hidden="true"], .sr-only, .term-def, .term-wrap, dfn, [_echarts_instance_]';
const HEADING = 'h1, h2, h3, h4, h5, h6, .card-head';

/**
 * #748: make the first occurrence of each term touchable in every card of `root` (and in `root`
 * outside the cards), unless the card already has it. Sentences first, then a title, never inside a
 * control; an occurrence in a closed fold comes after one in sight. A number stays on its line with
 * its unit made touchable (#389: the non-breaking space before it still holds, e2e/aide.mjs).
 */
export function glossView(root: HTMLElement) {
  const unitOf = (n: Node) => (n.parentElement?.closest(UNIT) as HTMLElement | null) ?? root;
  const done = new Map<HTMLElement, Set<string>>();
  const has = (u: HTMLElement) => done.get(u) ?? done.set(u, new Set()).get(u)!;
  root.querySelectorAll<HTMLElement>('button.term[data-term], dfn[data-term]').forEach((b) => has(unitOf(b)).add(b.dataset.term!));
  const texts: Text[] = [];
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/\S/.test(n.nodeValue ?? '') && !n.parentElement?.closest(NOT_HERE)) texts.push(n as Text);
  const pass = (keep: (n: Text) => boolean) => {
    // `texts` grows while it is read: the rest of a text after a term may name another one
    for (const n of texts) {
      if (!n.isConnected || !keep(n)) continue;
      const seen = has(unitOf(n));
      const hit = findTerm(n.nodeValue ?? '', TERMS.filter((t) => !seen.has(t)));
      if (!hit) continue;
      seen.add(hit.t);
      const rest = wrap(n, hit);
      if (rest) texts.push(rest);
    }
  };
  const folded = (n: Text) => !!n.parentElement?.closest('details:not([open])');
  const heading = (n: Text) => !!n.parentElement?.closest(HEADING);
  pass((n) => !heading(n) && !folded(n));
  pass((n) => !heading(n));
  pass(() => true);
}

/**
 * #748: keep the view glossed whatever redraws it: a whole page, a lazy card, or a card redrawn in
 * place by its own control (a switch, a segment), which does not draw the page again. A mutation
 * observer runs before the next frame, so the terms are there when the card is painted. What
 * `glossView` itself changes, and what a chart draws inside its box, start nothing.
 */
export function watchLexicon(app: HTMLElement) {
  const run = () => {
    const view = app.querySelector<HTMLElement>('#view');
    if (view) glossView(view);
    obs.takeRecords(); // its own changes
  };
  const obs = new MutationObserver((records) => {
    if (records.some((r) => r.addedNodes.length && !(r.target as Element).closest?.('[_echarts_instance_], .term-wrap'))) run();
  });
  obs.observe(app, { childList: true, subtree: true });
  run();
}

/** Replace the occurrence in `n` by a touchable term (in a span that marks it); returns the text after it. */
function wrap(n: Text, hit: { t: Term; at: number; len: number }): Text | null {
  // a text right in a flex or grid box is one item: split, it would become three side by side
  // (a legend « Température demandée (consigne) » ran 5 px past a 360 px screen)
  const parent = n.parentElement;
  if (parent && /flex|grid/.test(getComputedStyle(parent).display)) {
    const item = document.createElement('span');
    n.replaceWith(item);
    item.append(n);
  }
  const span = document.createElement('span');
  span.className = 'term-wrap';
  span.innerHTML = html(term(hit.t, (n.nodeValue ?? '').slice(hit.at, hit.at + hit.len)));
  const mid = n.splitText(hit.at);
  const rest = mid.splitText(hit.len);
  // a button is a box: the line broke between « ( » and it, and before the « ) »
  if (n.data.endsWith('(')) (n.data = n.data.slice(0, -1)), span.prepend('(');
  const end = /^[).,;]+/.exec(rest.data)?.[0];
  if (end) (rest.data = rest.data.slice(end.length)), span.append(end);
  mid.replaceWith(span);
  return rest.nodeValue ? rest : null;
}
