// #733: every icon of the app is a symbol of the sprite (src/icons.ts), PAINTED, hidden from
// assistive tech, with its label as text next to it. Measured on what is painted, never on the
// class list (A28):
// - the `<use>` resolves to a symbol of the sprite and draws something: its geometry (getBBox) is
//   not empty, which it is when the sprite is missing or the name unknown;
// - the icon is on screen and nothing covers it: document.elementFromPoint at its centre (scrolled
//   into view) is the icon itself;
// - aria-hidden="true" on the icon;
// - its label: the text painted next to it in the same control, message or line (the boxes of a
//   Range over the text nodes, A28), or the name of the link or button it sits in.
// Used by e2e/demo.mjs, in Chromium and WebKit.

/** The icons painted in the page: { name, where, drawn, painted, hidden, label }. */
export const paintedIcons = (page) =>
  page.evaluate(() => {
    const CONTAINER = 'a, button, summary, label, li, p, dd, td, th, h1, h2, h3, .verdict, .alert, .state, .delta, .chip, .tag, .frise-lane, .proche-verdict';
    /** Painted text of `el`, outside any svg. */
    const textOf = (el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let out = '';
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.data.trim() || n.parentElement.closest('svg, .sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        if ([...range.getClientRects()].some((r) => r.width > 0 && r.height > 0)) out += n.data;
      }
      return out.replace(/\s+/g, ' ').trim();
    };
    const out = [];
    for (const svg of document.querySelectorAll('svg.icon')) {
      if (svg.closest('details:not([open]) > :not(summary), [hidden]')) continue;
      const cs = getComputedStyle(svg);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      let r = svg.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      // an icon of a fixed bar (the tab bar) is always on screen: it is measured where it is, the
      // page not scrolled for it. In WebKit (CI, 15/12/2026) the Accueil tab alone was covered on
      // Pièces, by the open room panel (z-index 15, above the bar's 10): what Chromium shows once the
      // page is scrolled by some 380 px; WebKit's scrollIntoView on a fixed element is the likely
      // scroller (not reproduced: no WebKit here)
      let fixed = false;
      for (let e = svg; e && !fixed; e = e.parentElement) fixed = getComputedStyle(e).position === 'fixed';
      if (!fixed) svg.scrollIntoView({ block: 'center', inline: 'nearest' });
      r = svg.getBoundingClientRect();
      const use = svg.querySelector('use');
      const href = use?.getAttribute('href') ?? '';
      const symbol = href.startsWith('#') ? document.getElementById(href.slice(1)) : null;
      let box = { width: 0, height: 0 };
      try {
        box = use ? use.getBBox() : box;
      } catch {}
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      // the label: the text of the nearest container that has some (a status mark « ✓ » in its
      // own label, then the line it sits on), else the name of the link or button
      let holder = svg.parentElement.closest(CONTAINER) ?? svg.parentElement;
      while (!textOf(holder) && !holder.matches('a, button')) {
        const next = holder.parentElement?.closest(CONTAINER);
        if (!next) break;
        holder = next;
      }
      const named = holder.closest('a, button')?.getAttribute('aria-label') ?? '';
      out.push({
        name: href.replace('#i-', ''),
        where: (holder.className?.baseVal ?? holder.className ?? holder.tagName).toString().slice(0, 30) || holder.tagName,
        drawn: !!symbol && symbol.tagName.toLowerCase() === 'symbol' && box.width > 0 && box.height > 0,
        painted: !!hit && (hit === svg || svg.contains(hit)),
        hidden: svg.getAttribute('aria-hidden') === 'true',
        label: textOf(holder) || named,
      });
    }
    window.scrollTo(0, 0);
    return out;
  });

/** What is wrong with the icons measured on several screens ({ where, icons }[]). */
export function iconFaults(measured) {
  const out = [];
  for (const { where, icons } of measured)
    for (const i of icons) {
      const what = `${where} : icône « ${i.name} » (${i.where})`;
      if (!i.drawn) out.push(`${what} non dessinée (symbole du sprite absent ou vide)`);
      if (!i.painted) out.push(`${what} non peinte (couverte ou hors de l'écran)`);
      if (!i.hidden) out.push(`${what} sans aria-hidden`);
      if (!i.label) out.push(`${what} sans libellé à côté`);
    }
  return out;
}
