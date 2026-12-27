// #966, #984: the page on paper. The sheet is white and narrower than a desktop screen: the light
// theme is applied and the charts take the width of the sheet for the time of the print, then the
// screen comes back. A chart is a picture, drawn in the colours of its theme: only a page redrawn
// in the light theme prints in its colours, so the print button of the report redraws it first
// (`printPage`). Printing from the menu of the browser cannot wait for a redraw: the texts are
// light, the charts have the right width and the colours of the screen.
import { rerender } from './app';
import { chartsToPaper, chartsToScreen, darkTheme } from './charts';
import { onceReady } from './ready';

let paper = false;
/** Redrawn for the sheet: to be redrawn for the screen once printed. */
let redrawn = false;

/** The theme to apply: the light one on paper, else the one chosen on this device. */
export const themeNow = (chosen: string) => (paper ? 'light' : chosen);

function onPaper(root: HTMLElement) {
  if (!paper) before = root.dataset.theme;
  paper = true;
  root.dataset.theme = 'light';
}
let before: string | undefined;

function onScreen(root: HTMLElement) {
  if (!paper) return;
  paper = false;
  if (before === undefined) delete root.dataset.theme;
  else root.dataset.theme = before;
  if (redrawn) {
    redrawn = false;
    rerender();
  } else chartsToScreen();
}

export function watchPrint(root: HTMLElement) {
  addEventListener('beforeprint', () => {
    onPaper(root);
    chartsToPaper();
  });
  addEventListener('afterprint', () => onScreen(root));
}

/** Print the page: from a dark screen, redrawn in the light theme first. */
export function printPage(root: HTMLElement) {
  if (!darkTheme()) return window.print();
  onPaper(root);
  redrawn = true;
  rerender();
  onceReady(() => {
    window.print();
    // a browser that never says `afterprint`: the first touch of the page brings the screen back
    addEventListener('pointerdown', () => onScreen(root), { once: true });
  });
}
