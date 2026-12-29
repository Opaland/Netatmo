// #990, #1168, #1190: a redraw that nobody asked for (the theme of the system, the network back) does
// not take away what is typed: neither the field being typed, nor the others of a form not saved yet.
import { afterPress } from './settle';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** A text-like field (not a box, a radio or a list): its change comes with a move of the focus. */
export const typed = (t: Element): boolean =>
  t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file'].includes((t as HTMLInputElement).type));

/** The field no longer holds what the page was drawn with: a redraw would put that back. */
export function unsaved(f: Field): boolean {
  if (f.tagName === 'SELECT') {
    const options = [...(f as HTMLSelectElement).options];
    const drawn = options.find((o) => o.defaultSelected) ?? options.find((o) => !o.disabled);
    return !!drawn && !drawn.selected;
  }
  const i = f as HTMLInputElement;
  return i.type === 'checkbox' || i.type === 'radio' ? i.checked !== i.defaultChecked : i.value !== i.defaultValue;
}

/**
 * `ask` draws now, or once nothing would be lost: looked at again each time a field is left and after
 * each click. Any other redraw (the form saved, another page) does it too: `drawn` says so, and
 * nothing waits any more. Nothing touched since the last drawing: only the field being typed waits
 * (a value set by the page itself is no typing). `data-live`, set where the fields are listened to: each
 * change is kept at once (a simulator, the panel), nothing there is ever « not saved ».
 */
export function asideRedraw(root: HTMLElement, draw: () => void) {
  let touched = false;
  let waiting: AbortController | null = null;
  root.addEventListener('input', () => (touched = true));
  const busy = (byPress: boolean) => {
    const now = document.activeElement;
    // a list opened by a press would close under the finger
    if (now && root.contains(now) && (typed(now) || (byPress && now.tagName === 'SELECT'))) return true;
    return touched && [...root.querySelectorAll<Field>('input, textarea, select')].some((f) => unsaved(f) && !f.closest('[data-live]'));
  };
  return {
    ask() {
      if (waiting) return;
      if (!busy(false)) return draw();
      const mine = (waiting = new AbortController());
      const again = (byPress: boolean) => waiting === mine && !busy(byPress) && draw();
      root.addEventListener('focusout', () => afterPress(again), { signal: mine.signal });
      root.addEventListener('click', () => afterPress(() => again(true)), { signal: mine.signal });
    },
    drawn() {
      touched = false;
      waiting?.abort();
      waiting = null;
    },
  };
}
