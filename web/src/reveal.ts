// #335: « Afficher la phrase de passe », an eye button next to a masked field.
//
// - A toggle button (aria-pressed), its name stays the same in both states, so a screen reader
//   says « Afficher la phrase de passe, bouton bascule, activé / désactivé ».
// - Shown, the field becomes type="text" with autocomplete="off": the browser keeps nothing in
//   its autofill history; its own autocomplete value comes back once masked again (#233: the
//   secrets of Paramètres keep « one-time-code », never offered for saving).
// - hideSecrets() masks every field again: call it before reading or sending (after a submit).
import { icon } from './icons';

/** The toggle button for the masked input `id` (markup, to place right after the input). */
export function revealButton(id: string, label = 'Afficher la phrase de passe'): string {
  return `<button type="button" class="reveal" data-reveal="${id}" aria-controls="${id}" aria-pressed="false" title="${label}">${icon('eye', 'reveal-show')}${icon('eye-off', 'reveal-hide')}<span class="sr-only">${label}</span></button>`;
}

/** Show or mask the field of a toggle button. */
export function setRevealed(btn: HTMLElement, shown: boolean, doc: Document = btn.ownerDocument) {
  const input = doc.getElementById(btn.dataset.reveal ?? '') as HTMLInputElement | null;
  if (!input) return;
  if (shown && input.type === 'password') {
    input.dataset.autocomplete = input.getAttribute('autocomplete') ?? '';
    input.setAttribute('autocomplete', 'off');
    input.type = 'text';
  } else if (!shown && input.type !== 'password') {
    input.type = 'password';
    if (input.dataset.autocomplete) input.setAttribute('autocomplete', input.dataset.autocomplete);
    else input.removeAttribute('autocomplete');
    delete input.dataset.autocomplete;
  }
  btn.setAttribute('aria-pressed', String(shown));
}

/** Handles the clicks on the toggle buttons inside `root` (delegated, once per root). */
export function bindReveal(root: HTMLElement) {
  if (root.dataset.revealBound) return;
  root.dataset.revealBound = '1';
  root.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-reveal]');
    if (btn && root.contains(btn)) setRevealed(btn, btn.getAttribute('aria-pressed') !== 'true');
  });
}

/** Mask again every field shown inside `root` (after a submit, before the value is used). */
export function hideSecrets(root: ParentNode) {
  for (const btn of root.querySelectorAll<HTMLElement>('[data-reveal][aria-pressed="true"]')) setRevealed(btn, false);
}
