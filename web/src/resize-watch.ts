// #937: the one ResizeObserver of the app (charts.ts, tabbar.ts, plan-text.ts watch through it;
// resize-watch.test.ts refuses another one).
//
// What went wrong. A browser delivers resize observations in a loop, shallowest elements first;
// after each round it lays the page out again and only reports what lies DEEPER than the round
// just delivered. An observation that changed and is not deeper is skipped, and the page gets the
// error « ResizeObserver loop completed with undelivered notifications ». A new observation counts
// as changed, whatever its size. Now, WebKit runs the microtasks left pending when a callback of
// the loop returns: a load that had just settled re-rendered the page THERE (measured: DatasetDoc
// settle → render, five microtasks after the callback of the tab bar, same frame), and the render
// observed its new tab bar, as deep as the one just delivered: skipped, error. Nothing the
// callbacks did was at fault, so deferring their work would not have helped: what counts is that
// code of the app can run inside the loop, where it may observe, remove or resize anything.
//
// The rule, held here by construction:
// - observe() is only called from an animation frame. Animation frames run before the loop, never
//   inside it, and the microtasks pending then are run when the frame's callback returns: the
//   notification that follows (a new observation always gets one) finds nothing left to run.
// - a notification that reports a change disconnects everything BEFORE any handler runs, and
//   observes again at the next frame. While the handlers, and whatever the browser runs after the
//   callback, change the page, nothing is observed: nothing can be skipped.
// - a notification that reports no change (the one that follows observing again) runs no handler.
// - unwatchSize() stops observing at once: an element about to leave the page is not reported.

type Watch = { handler: () => void; width: number; height: number };

const watched = new Map<Element, Watch>();
let observer: ResizeObserver | null = null;
let frame = 0;

const supported = () => typeof ResizeObserver !== 'undefined' && typeof requestAnimationFrame === 'function';

/**
 * Calls `handler` once `el` has been measured, then each time the size of its content box
 * changes. Watching an element again replaces its handler. The handler may change the page as it
 * likes (resize a chart, write a height): nothing is observed while it runs.
 */
export function watchSize(el: Element, handler: () => void) {
  if (!supported()) return;
  const known = watched.get(el);
  if (known) {
    known.handler = handler;
    return;
  }
  watched.set(el, { handler, width: Number.NaN, height: Number.NaN });
  observeAtNextFrame();
}

/** Stops watching `el`, at once (before it is removed or replaced). */
export function unwatchSize(el: Element) {
  if (watched.delete(el)) observer?.unobserve(el);
}

/** For the tests: how many elements are watched. */
export const watchedSizes = () => watched.size;

function observeAtNextFrame() {
  frame ||= requestAnimationFrame(observeAll);
}

function observeAll() {
  frame = 0;
  observer ??= new ResizeObserver(told);
  // every observation starts anew: each element is reported once, and compared with what the
  // handlers last saw (a size that changed while nothing was observed is not lost)
  observer.disconnect();
  for (const el of watched.keys()) observer.observe(el);
}

function told(entries: ResizeObserverEntry[]) {
  const changed: Element[] = [];
  for (const entry of entries) {
    const watch = watched.get(entry.target);
    const { width, height } = entry.contentRect;
    if (!watch || (watch.width === width && watch.height === height)) continue;
    watch.width = width;
    watch.height = height;
    changed.push(entry.target);
  }
  if (!changed.length) return;
  observer?.disconnect();
  observeAtNextFrame();
  // a handler may stop watching another element: read again
  for (const el of changed) watched.get(el)?.handler();
}
