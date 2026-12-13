// #733: the one set of icons of the app. Line icons (24 × 24, stroke 2, round ends), as the tab
// bar had them; written once here, mounted once as an inline SVG sprite (`mountIcons`), and
// drawn with `icon()` (`<use href="#i-…">`). No emoji and no Unicode glyph stands for an icon
// anywhere in the interface: their drawing changes from one system to another
// (icons.test.ts keeps them out).
//
// Every icon is decoration: aria-hidden, with its label as text next to it (or the accessible
// name of its button). The line style is the default proposed for direction A of D113,
// « proposée, à confirmer » (docs/bmad/decisions.md, D134).
import { html } from './trusted';

const PATHS = {
  // the tab bar and the header (unchanged drawings)
  accueil: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  pieces: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="3" width="8" height="8" rx="1"/><rect x="3" y="13" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/>',
  historique: '<path d="M3 17l5-5 4 3 8-8"/><path d="M3 21h18"/>',
  compteur: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M8 5l-1-2M16 5l1-2"/>',
  outils: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  piece: '<path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-7h6v7"/>',
  aide: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  // the chart settings (« Réglages du graphique », charts.ts) and the passphrase eye (reveal.ts)
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off':
    '<path d="M3 3l18 18"/><path d="M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  next: '<path d="M9 18l6-6-6-6"/>',
  // changes and verdicts (were ▲ ▼ = ~ ⇄)
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  equal: '<path d="M5 9h14M5 15h14"/>',
  approx: '<path d="M4 10c2.7-2.7 5.3-2.7 8 0s5.3 2.7 8 0M4 16c2.7-2.7 5.3-2.7 8 0s5.3 2.7 8 0"/>',
  swap: '<path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  // states and messages (were ✓ ○ ! i … ⌁ ⚠ ✕)
  check: '<path d="M20 6L9 17l-5-5"/>',
  todo: '<circle cx="12" cy="12" r="8"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 8h.01"/>',
  bang: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5h.01"/>',
  warning: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  loading: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>',
  offline: '<path d="M3 3l18 18"/><path d="M8.5 16.4a5 5 0 0 1 6.1-.7M5 12.9a10 10 0 0 1 4.2-2.6M19 12.9a10 10 0 0 0-2.4-1.7M2 8.8a15 15 0 0 1 3.5-2.4M22 8.8A15 15 0 0 0 10.7 5M12 20h.01"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>',
  // incidents (were the lightning, globe, antenna and battery emoji)
  power: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  internet: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  signal: '<path d="M12 12h.01M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 11v2"/>',
  // the vote on the analysis (were the thumbs-up and thumbs-down emoji)
  'thumb-up': '<path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM7 10l4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.6a2 2 0 0 1 2 2.3l-1.4 8a2 2 0 0 1-2 1.7H7"/>',
  'thumb-down': '<g transform="rotate(180 12 12)"><path d="M7 10v11H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM7 10l4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.6a2 2 0 0 1 2 2.3l-1.4 8a2 2 0 0 1-2 1.7H7"/></g>',
} as const;

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];
/** The drawing of an icon (the chevron of a fold in style.css is held to `next`, icons.test.ts). */
export const iconPath = (name: IconName) => PATHS[name];

const STROKE = 'fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/**
 * An icon of the sprite: decoration only (aria-hidden), its label is text next to it. `cls`:
 * `inline` for an icon in a sentence (1 em, on the baseline), else the 22 px of the tab bar.
 */
export const icon = (name: IconName, cls = '') =>
  `<svg class="icon${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ${STROKE} stroke="currentColor"><use href="#i-${name}"/></svg>`;

/** The gear of the header, in a sentence that points at it (« dans ⚙ Mon logement »). */
export const GEAR = `${icon('settings', 'inline')}\u00a0`;

/** The sprite: one <symbol> per icon, inline in the document so that `<use>` needs no request. */
export const spriteHtml = () =>
  `<svg class="icon-sprite" aria-hidden="true" focusable="false">${ICON_NAMES.map((n) => `<symbol id="i-${n}" viewBox="0 0 24 24">${PATHS[n]}</symbol>`).join('')}</svg>`;

/** Mount the sprite once, before the first icon is drawn (main.ts, demo-composants.ts). */
export function mountIcons(doc: Document = document) {
  if (doc.getElementById('i-settings')) return;
  doc.body.insertAdjacentHTML('afterbegin', html(spriteHtml()) as string);
}

/**
 * The same drawing for a canvas (a chart label cannot `<use>` the sprite): an SVG image in a
 * data URL, stroked in `color` (a resolved colour, not currentColor).
 */
export const iconDataUrl = (name: IconName, color: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" ${STROKE} stroke="${color}">${PATHS[name]}</svg>`)}`;
