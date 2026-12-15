// Tiny, safe Markdown renderer for the AI analysis: headings, lists, bold, italics,
// paragraphs. Everything is escaped first; no images or raw HTML, and no link written by the text:
// the only links are the words the app chose (#753, `split`), with an address built by the app.

import { escapeHtml } from './charts';
import type { Segment } from './insight-links';

/** Cuts a line of text into plain pieces and links (insight-links.ts `splitLinks`). */
export type LinkSplit = (text: string) => Segment[];

// #753: a link stands in the line as a mark of two private-use characters around its number while
// the line is escaped and its bold and italics read, then becomes its `<a>`. Marks already in the
// text are removed first: a text cannot forge one.
const MARK = /[\uE000\uE001]/g;
const LINK = /\uE000(\d+)\uE001/g;

const inline = (s: string, split?: LinkSplit) => {
  const anchors: string[] = [];
  const clean = s.replace(MARK, '');
  const text = split
    ? split(clean)
        .map((x) => {
          if (typeof x === 'string') return x;
          anchors.push(`<a class="link" href="${escapeHtml(x.href)}">${escapeHtml(x.text)}</a>`);
          return `\uE000${anchors.length - 1}\uE001`;
        })
        .join('')
    : clean;
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
    .replace(LINK, (_m, i: string) => anchors[Number(i)]);
};

/**
 * #745: the levels of the text's headings, from `top` (the level under the heading of the card
 * that holds it) and without a skipped level (1.3.1): the distinct depths used (`#`…`####`) are
 * ranked, the shallowest gives `top`, and a heading never goes more than one level below the one
 * before it (the first one is `top`). The AI writes `##` for its sections: they were h4 under a
 * card h2.
 */
export function headingLevels(depths: number[], top = 3): number[] {
  const ranked = [...new Set(depths)].sort((a, b) => a - b);
  let prev = top - 1;
  return depths.map((d) => (prev = Math.min(top + ranked.indexOf(d), prev + 1, 6)));
}

/** `split` (#753): the words of the text to link, in paragraphs and list items (never in headings). */
export function renderMarkdown(md: string, top = 3, split?: LinkSplit): string {
  const lines = md.split('\n').map((raw) => raw.trimEnd());
  const heading = (line: string) => /^(#{1,4})\s+(.*)$/.exec(line);
  const levels = headingLevels(
    lines.flatMap((l) => heading(l)?.[1].length ?? []),
    top,
  );
  const out: string[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '), split)}</p>`), (para = []);
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l, split)}</li>`).join('')}</ul>`), (list = []);
  };
  let n = 0;
  for (const line of lines) {
    const h = heading(line);
    const li = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (!line.trim()) flush();
    else if (h) {
      flush();
      const lv = levels[n++];
      out.push(`<h${lv}>${inline(h[2])}</h${lv}>`);
    }
    else if (li) {
      if (para.length) flush();
      list.push(li[1]);
    } else {
      if (list.length) flush();
      para.push(line.trim());
    }
  }
  flush();
  return out.join('');
}
