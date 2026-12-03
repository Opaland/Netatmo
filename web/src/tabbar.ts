// #747: the tab bar fixed at the bottom of a phone is 65 px high at 100 % of text; with a large
// text its labels wrap on two or three rows (style.css, the container query of .tabs), and it
// grows. The page keeps that height free under its content (#app and html, `--tabbar-h`), so that
// its end, and a control brought into view, stop above the bar, never under it (WCAG 2.4.11).

let watcher: ResizeObserver | null = null;

/** The height of `bar` as the page reserves it: whole pixels, rounded up. */
export const reservedHeight = (bar: Element) => Math.ceil(bar.getBoundingClientRect().height);

function reserve(bar: Element | null) {
  const root = document.documentElement.style;
  if (bar?.isConnected) root.setProperty('--tabbar-h', `${reservedHeight(bar)}px`);
  else root.removeProperty('--tabbar-h');
}

/** Follows the height of the tab bar just drawn (null: a page without one, such as the first launch). */
export function followTabBar(bar: Element | null) {
  watcher?.disconnect();
  reserve(bar);
  if (!bar || typeof ResizeObserver === 'undefined') return;
  watcher ??= new ResizeObserver((entries) => entries.forEach((e) => reserve(e.target)));
  watcher.observe(bar);
}
