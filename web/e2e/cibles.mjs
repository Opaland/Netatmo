// #405, #744: « every control can be touched » — the size of what is painted, for the sweep (every
// route, fixture and display) and the component page (composants.mjs): one rule, one place
// (AGENTS.md §5). Measured on the box of each control (getBoundingClientRect), in width AND height:
//   - a control: at least --target-min (44 px, WCAG 2.5.5 « Target Size (Enhanced) », AAA, the
//     floor of the design system), read from the token so that it follows the system text size;
//   - a text button (.link, .term): at least 24 × 24 px (WCAG 2.5.8 « Target Size (Minimum) », AA),
//     and left aside only when it is really a word of a sentence — inline, with text of its own
//     block before or after it (the inline exception of 2.5.8). The ✕ « Supprimer cette période »
//     (13 × 24 px) passed while the rule measured only the height and left every .link aside.
//   - a slider is left aside (its label is the target), as are the hidden controls and those only
//     a screen reader reads, and « Aller au contenu » (.skip) until it is focused: it is then
//     measured like any other.

/** Controls measured (the same list for every caller). */
export const TARGETS =
  ':is(button, select, summary, a.btn, a.row, .switch, input:not([type=checkbox], [type=radio], [type=range], [type=hidden], [type=file]))';

/** The undersized controls of the page: [{ w, h, need, path, label }] (at most `max`). */
export function smallTargets(page, { root = '#app', max = 3 } = {}) {
  return page.evaluate(
    ({ root, max, sel }) => {
      const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
      const seg = (el) => {
        const cls = [...el.classList].slice(0, 2).join('.');
        return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`;
      };
      const path = (el) => {
        const parts = [];
        for (let a = el; a && a.id !== 'view' && a.id !== 'app' && a !== document.body; a = a.parentElement) parts.unshift(seg(a));
        return parts.length > 6 ? `… > ${parts.slice(-6).join(' > ')}` : parts.join(' > ');
      };
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;display:block;width:var(--target-min, 44px)';
      document.body.append(probe);
      const min = probe.getBoundingClientRect().width - 0.5;
      probe.remove();
      const floor = 24 - 0.5;
      // a word of a sentence: inline up to its block, with text of that block before or after it
      const inSentence = (el) => {
        for (let node = el; ; ) {
          const parent = node.parentElement;
          if (!parent || !getComputedStyle(node).display.startsWith('inline')) return false;
          const pd = getComputedStyle(parent).display;
          if (/flex|grid/.test(pd)) return false;
          for (const sib of parent.childNodes) {
            if (sib === node) continue;
            if (sib.nodeType === Node.TEXT_NODE && sib.textContent.trim()) return true;
            if (
              sib.nodeType === Node.ELEMENT_NODE &&
              !sib.matches('button, select, input, .sr-only') &&
              visible(sib) &&
              getComputedStyle(sib).display.startsWith('inline') &&
              sib.textContent.trim()
            )
              return true;
          }
          if (!pd.startsWith('inline')) return false;
          node = parent;
        }
      };
      const out = [];
      for (const el of document.querySelectorAll(`${root} ${sel}`)) {
        if (out.length >= max) break;
        if (!visible(el) || el.closest('.sr-only') || el.matches('.skip:not(:focus)')) continue;
        const text = el.matches('.link, .term');
        if (text && inSentence(el)) continue;
        const need = text ? floor : min;
        const { width: w, height: h } = el.getBoundingClientRect();
        if (w > 0 && h > 0 && (w < need || h < need))
          out.push({ w: Math.round(w), h: Math.round(h), need: Math.round(need), path: path(el), label: (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 25) });
      }
      return out;
    },
    { root, max, sel: TARGETS },
  );
}
