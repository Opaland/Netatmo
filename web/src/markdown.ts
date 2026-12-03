// Tiny, safe Markdown renderer for the AI analysis: headings, lists, bold, italics,
// paragraphs. Everything is escaped first; no links, images or raw HTML.

import { escapeHtml } from './charts';

const inline = (s: string) =>
  escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>');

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

export function renderMarkdown(md: string, top = 3): string {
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
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`), (para = []);
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`), (list = []);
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
