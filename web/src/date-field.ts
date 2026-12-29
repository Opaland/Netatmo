// #981, #990, #1011, #1167: a date typed at the keyboard changes at every digit of its year (0002,
// 0020, 0202, 2023). One rule for the dates saved as they are typed (contract, lease): marked
// `data-settle` (main.ts draws the page once they are left), and only a whole date is saved.

/** The status line read by screen readers. */
export const say = (msg: string) => {
  const el = document.getElementById('sr-status');
  if (el) el.textContent = msg;
};

/** Not empty, nor a year being typed, nor one digit too many: within the `min` and `max` of the field. */
export const wholeDate = (t: Pick<HTMLInputElement, 'value' | 'min' | 'max'>) => t.value.length === 10 && t.value >= t.min && t.value <= t.max;

export interface Typing {
  /** What the field holds now can be kept. */
  ok(): boolean;
  /** Puts back, on this device, what was saved when the typing began. */
  restore(): void;
  /** The field is left (`ok` or not, then restored just before). */
  left(ok: boolean): void;
}

let typing: { field: HTMLInputElement } | null = null;

/** At the first change of a date: `start` notes what is saved, and says how to go back to it. */
export function watchTyping(field: HTMLInputElement, start: () => Typing) {
  if (typing?.field === field) return;
  const now = (typing = { field });
  const { ok, restore, left } = start();
  // #1011: the app closed in the middle of the typing (no blur comes then): what is kept on the
  // device is what was there before. Back from the page cache, the typing goes on.
  const closing = () => {
    if (typing === now && field.isConnected && !ok()) restore();
  };
  window.addEventListener('pagehide', closing);
  field.addEventListener(
    'blur',
    () => {
      typing = null;
      window.removeEventListener('pagehide', closing);
      if (!field.isConnected) return;
      const kept = ok();
      if (!kept) restore();
      left(kept);
    },
    { once: true },
  );
}
