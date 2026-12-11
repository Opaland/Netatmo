// #732: every label of the app is the one `.tag` component: the labels PAINTED on a screen all have
// the same height (to ±1 px, one line; n lines are n times the line) and the same radius. Measured
// on what is painted (document.elementFromPoint at the centre of the label, scrolled into view),
// never on the class list; the « pastille d'état » of the header (a link, 44 px target) is apart.
// Used by e2e/demo.mjs on six screens.

/** The labels painted in the page: { text, h, lines, radius, edge, painted }. */
export const paintedTags = (page) =>
  page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('.tag:not(.tag-state)')) {
      if (el.closest('details:not([open]) > :not(summary), [hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = new Set([...range.getClientRects()].filter((q) => q.height > 0).map((q) => Math.round(q.top)));
      out.push({
        text: el.textContent.trim().slice(0, 40),
        h: r.height,
        lines: Math.max(1, tops.size),
        radius: cs.borderTopLeftRadius,
        edge: parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom),
        painted: !!hit && (hit === el || el.contains(hit)),
      });
    }
    window.scrollTo(0, 0);
    return out;
  });

/**
 * What is wrong with labels measured on several screens ({ where, tags }[]): a label not painted,
 * a height off the one-line height of the others by more than 1 px (n lines: n times its line),
 * a radius that differs. Returns the faults (empty when all agree).
 */
export function tagSizeFaults(measured) {
  const all = measured.flatMap(({ where, tags }) => tags.map((t) => ({ ...t, where })));
  const out = [];
  for (const t of all) if (!t.painted) out.push(`${t.where} : « ${t.text} » n'est pas peinte`);
  const single = all.filter((t) => t.lines === 1).map((t) => t.h).sort((a, b) => a - b);
  if (!single.length) return [...out, 'aucune étiquette sur une ligne'];
  const ref = single[Math.floor(single.length / 2)];
  for (const t of all) {
    const want = t.lines === 1 ? ref : t.lines * (ref - t.edge) + t.edge;
    if (Math.abs(t.h - want) > 1) out.push(`${t.where} : « ${t.text} » haute de ${t.h.toFixed(1)} px (${t.lines} ligne${t.lines > 1 ? 's' : ''}, attendu ${want.toFixed(1)})`);
  }
  const radii = new Set(all.map((t) => t.radius));
  if (radii.size > 1) out.push(`rayons différents : ${[...radii].join(', ')}`);
  return out;
}
