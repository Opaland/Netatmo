// #594: the keyboard alone (WCAG 2.2, 2.4.7 « Focus visible » and 2.4.11 « Focus non masqué »).
// On every route of the registry (src/router.ts, as the sweep) and every room, at 360 × 800, for
// the demo and the fuller account (fixture « compte-charge », opened as real data, longer names):
// every fold of the view is opened (what is folded by default is what a probe forgets), the focus
// is put back at the start of the page, then Tab until the focus comes back to an element already
// seen (or leaves the page). At each stop, named invariants:
//   - focus-sans-anneau (2.4.7): the focused element draws a ring (outline or box-shadow);
//   - anneau-trop-fin, anneau-pale (#739, 2.4.7 and 1.4.11): that ring is at least RING_MIN_PX
//     wide and at RING_MIN_CONTRAST against the background next to it (the first painted
//     background of the ancestors, or the element's own when the ring is drawn inside it):
//     a ring merely present, 1 px at 1.24:1 (the checked segment before #739), is not seen;
//   - focus-masque (2.4.11): the focused element is PAINTED (document.elementFromPoint at the
//     centre of the part on screen of at least one of its lines, getClientRects(): a link on two
//     lines has its bounding-box centre between them, a chart taller than the screen its centre
//     off it), not under the tab bar, a pinned column, a sheet…;
//   - focus-coupe-tableau: in a scrolled table (.table-wrap), the focused field is painted at
//     both its left and right edges: whole, beside the pinned first column, not under it;
//   - focus-sur-colonne (#614): the focused field of such a table does not overlap the pinned
//     cell of its row, even painted above it (WebKit): the name and the field must both read.
// The walk runs in the light theme; the dark theme, high contrast and both (#739: the ring is
// a colour, each palette has its own) walk the demo at 100 % (CLAVIER_THEMES=clair,sombre,…).
// A self-check first: an element under another, one without a ring, a thin ring, a pale ring
// and a field half under a pinned cell, slipped into the page, must each fail on its invariant.
//
// Run after `npm run build` (and the fixtures, python -m collector fixtures, generated when
// missing): node e2e/clavier.mjs   E2E_PORT=4205  E2E_BROWSER=webkit|chromium
//   CLAVIER_ROUTES=<regex>  CLAVIER_FIXTURES=demo,compte-charge  CLAVIER_TEXTE=100,200  CLAVIER_200=tout
//   CLAVIER_THEMES=clair,sombre,contraste-clair,contraste-sombre
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
import { RICH_STORAGE, dataFixtures, frames, goto, openData, openDemo, ready, registryRoutes, roomRoutes, seedStorage, serveFixtureAsData, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const BROWSER = env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const ROUTE_FILTER = env.CLAVIER_ROUTES ? new RegExp(env.CLAVIER_ROUTES) : null;
const RUNS = [
  { name: 'demo', data: null },
  { name: 'compte-charge', data: 'compte-charge', storage: RICH_STORAGE },
].filter((r) => !env.CLAVIER_FIXTURES || env.CLAVIER_FIXTURES.split(',').includes(r.name));
const VIEWPORT = { width: 360, height: 800 };
// #614: text at 200 % too (system text size, as the sweep's « texte-200 »), on the views holding a
// table of fields (a field in a .table-wrap): there the pinned first column grows with the text
// and the room left beside it for a focused field is the thing to keep (2.4.11, 1.4.4). The other
// views are walked at 100 % only in the CI (the sweep measures them at 200 %); CLAVIER_200=tout
// walks every view at 200 % (a review pass).
const SIZES = [
  { name: '100 %', big: false },
  { name: '200 %', big: true },
].filter((s) => !env.CLAVIER_TEXTE || env.CLAVIER_TEXTE.split(',').includes(s.name.replace(' %', '')));
// #739: a focus ring of 2 px at 3:1 against its neighbour (WCAG 2.4.7 read with 1.4.11; the
// thickness of 2.4.13 « Focus Appearance », AAA, as the floor; the app draws 3 px)
const RING_MIN_PX = 2;
const RING_MIN_CONTRAST = 3;
const THEMES = [
  { name: 'clair', media: {} },
  { name: 'sombre', media: { colorScheme: 'dark' } },
  { name: 'contraste-clair', media: { contrast: 'more' } },
  { name: 'contraste-sombre', media: { colorScheme: 'dark', contrast: 'more' } },
].filter((t) => !env.CLAVIER_THEMES || env.CLAVIER_THEMES.split(',').includes(t.name));
const FIELD_TABLE = '#view .table-wrap:has(td :is(input, select, textarea))';
const MAX_STOPS = 400; // a page that would hold more stops is itself a finding (see below)

// ------------------------------------------------------------------ in the page
/** Put the sequential focus navigation starting point at the start of the document. */
function focusStart() {
  window.__e2eSeen = new WeakSet();
  let start = document.getElementById('e2e-focus-start');
  if (!start) {
    start = Object.assign(document.createElement('span'), { id: 'e2e-focus-start', tabIndex: -1 });
    document.body.prepend(start);
  }
  start.focus();
}

/** The stop reached by the last Tab: { end } when the walk is over, else { what, kinds }. `again`: the same stop, measured once more. */
function focusStop({ minPx, minContrast, again = false }) {
  const el = document.activeElement;
  if (!el || el === document.body || el.id === 'e2e-focus-start' || (!again && window.__e2eSeen.has(el))) return { end: true };
  window.__e2eSeen.add(el);
  const what = (() => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
    const name = el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    return `${tag}${id}${cls}${name ? ` « ${name.slice(0, 40)} »` : ''}`;
  })();
  const kinds = [];
  const notes = [];
  const cs = getComputedStyle(el);
  const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
  if (!ring) kinds.push('focus-sans-anneau');
  else {
    // #739: the ring as painted — its width, its colour against the background next to it
    const rgba = (c) => {
      const cv = (window.__e2eCanvas ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }));
      cv.clearRect(0, 0, 1, 1);
      cv.fillStyle = '#000';
      cv.fillStyle = c; // any CSS colour (rgb, oklch, color-mix…) as the browser resolves it
      cv.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3])).concat(1);
    const bgBehind = (from) => {
      const layers = [];
      for (let n = from; n && n.nodeType === 1; n = n.parentElement) {
        const c = rgba(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      return layers.reduceRight((acc, c) => over(c, acc), [255, 255, 255, 1]);
    };
    const lum = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const contrast = (a, b) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    let width = 0;
    let color = null;
    let offset = 0;
    if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) {
      width = parseFloat(cs.outlineWidth);
      color = cs.outlineColor;
      offset = parseFloat(cs.outlineOffset) || 0;
    } else {
      // a box-shadow ring: « <colour> 0px 0px <blur> <spread> », the widest unblurred spread
      for (const m of cs.boxShadow.matchAll(/((?:rgba?|oklch|oklab|color|lab|lch|hsla?)\([^)]*\)|#[0-9a-f]+|[a-z]+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?(?:\s+(-?[\d.]+)px)?(\s+inset)?/gi)) {
        const [, c, x, y, blur = '0', spread = '0', inset] = m;
        if (+x === 0 && +y === 0 && +blur === 0 && +spread > width) {
          width = +spread;
          color = c;
          offset = inset ? -width : 0;
        }
      }
    }
    // outside the element the ring lies on the ancestors' background, inside it on its own
    const next = bgBehind(offset + width <= 0 ? el : el.parentElement);
    const ratio = color ? contrast(over(rgba(color), next), next) : 0;
    if (width < minPx) kinds.push('anneau-trop-fin');
    if (ratio < minContrast) kinds.push('anneau-pale');
    if (width < minPx || ratio < minContrast) notes.push(`anneau ${width} px à ${ratio.toFixed(2)}:1`);
  }
  const paints = (x, y) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el.contains(hit));
  };
  const lines = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  // the part of each line on screen (#614: a chart taller than the screen has its centre off it)
  const shown = lines
    .map((r) => ({ left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, innerWidth), bottom: Math.min(r.bottom, innerHeight) }))
    .filter((r) => r.right > r.left && r.bottom > r.top);
  if (!shown.some((r) => paints((r.left + r.right) / 2, (r.top + r.bottom) / 2))) {
    kinds.push('focus-masque');
    const b = el.getBoundingClientRect();
    notes.push(`masqué : boîte ${Math.round(b.top)} à ${Math.round(b.bottom)} px, écran ${innerHeight} px, dessus ${document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2)?.id || '?'}`);
  }
  const wrap = el.closest('.table-wrap');
  if (wrap && wrap !== el && lines.length) {
    const r = lines[0];
    const y = r.top + r.height / 2;
    // a field wider than the room beside the pinned column cannot be whole: its start (where
    // its value is written) must then sit right after the column, and the rest is a note
    const cell = el.closest('th, td');
    const first = cell?.parentElement?.firstElementChild;
    const pinnedRight = first && first !== cell ? first.getBoundingClientRect().right : wrap.getBoundingClientRect().left;
    const visibleRight = wrap.getBoundingClientRect().left + wrap.clientLeft + wrap.clientWidth;
    const tooWide = r.width > visibleRight - pinnedRight;
    if (!paints(r.left + 2, y) || (!tooWide && !paints(r.right - 2, y))) kinds.push('focus-coupe-tableau');
    else if (tooWide) notes.push('plus-large-que-la-place');
    // #614: painted, but over the pinned column (WebKit paints a list above a sticky cell): the
    // field and the name beside it no longer read (1.4.10), though the focus is « visible »
    if (first && first !== cell) {
      const p = first.getBoundingClientRect();
      if (r.left < p.right - 1 && r.right > p.left + 1 && r.top < p.bottom - 1 && r.bottom > p.top + 1) kinds.push('focus-sur-colonne');
    }
  }
  return { what, kinds, notes };
}

/** Open every fold of the view (and say how many were closed). */
function openFolds() {
  let n = 0;
  for (const d of document.querySelectorAll('#view details:not([open])')) {
    d.open = true;
    n++;
  }
  return n;
}

// ------------------------------------------------------------------ the walk of one page
async function walk(page) {
  await page.evaluate(focusStart);
  const stops = [];
  for (let i = 0; i < MAX_STOPS; i++) {
    await page.keyboard.press('Tab');
    const probe = { minPx: RING_MIN_PX, minContrast: RING_MIN_CONTRAST };
    let s = await page.evaluate(focusStop, probe);
    if (s.end) return stops;
    if (s.kinds.includes('focus-masque')) {
      // the browser may still be scrolling to the element Tab reached (WebKit, seen once in 7 606 stops):
      // what is really covered still is two frames later, and only that is a finding
      await frames(page);
      s = await page.evaluate(focusStop, { ...probe, again: true });
    }
    stops.push(s);
  }
  stops.push({ what: `plus de ${MAX_STOPS} arrêts`, kinds: ['focus-sans-fin'] });
  return stops;
}

async function openRun(browser, base, run, size = SIZES[0] ?? { big: false }, theme = THEMES[0] ?? { media: {} }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, serviceWorkers: 'block', ...theme.media });
  const storage = { ...(run.storage ?? {}) };
  if (run.data) {
    storage.state ??= '{}'; // a device already used: no first launch
    await serveFixtureAsData(ctx, base, join(WEB, 'dist/demo-fixtures', run.data));
  }
  await seedStorage(ctx, storage);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  if (run.data) await openData(page, base, 'demo');
  else await openDemo(page, base);
  // the CI's wide font everywhere (A6): a field pushed further right here is pushed there too
  await page.addStyleTag({ content: `${size.big ? 'html { font-size: 200% !important; } ' : ''}html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }` });
  return { ctx, page, errors };
}

const failures = [];
const notes = []; // not failures: what only a decision can settle (said in the report)
let stopsCount = 0;
let pagesCount = 0;

async function walkRun(browser, base, run, size, theme = THEMES[0]) {
  const { ctx, page, errors } = await openRun(browser, base, run, size, theme);
  const at = `${size.big ? ` (texte ${size.name})` : ''}${theme && theme.name !== 'clair' ? ` (${theme.name})` : ''}`;
  try {
    const rooms = await roomRoutes(page);
    const all = [...ROUTES.slice(0, 5), ...rooms, ...ROUTES.slice(5)].filter((r) => !ROUTE_FILTER || ROUTE_FILTER.test(r));
    for (const route of all) {
      await goto(page, route);
      if (await page.evaluate(openFolds)) {
        await frames(page);
        await ready(page);
      }
      if (size.big && env.CLAVIER_200 !== 'tout' && !(await page.locator(FIELD_TABLE).count())) continue;
      const stops = await walk(page);
      pagesCount++;
      stopsCount += stops.length;
      for (const s of stops) for (const kind of s.kinds) failures.push({ run: run.name + at, route, kind, what: s.what + (kind.startsWith('anneau-') ? ` (${s.notes.find((n) => n.startsWith('anneau '))})` : '') });
      for (const s of stops) for (const kind of (s.notes ?? []).filter((n) => !n.startsWith('anneau '))) notes.push({ run: run.name + at, route, kind, what: s.what });
      if (!stops.length) failures.push({ run: run.name + at, route, kind: 'aucun-arret', what: 'Tab n’atteint rien' });
    }
    for (const e of errors) failures.push({ run: run.name + at, route: '-', kind: 'erreur-console', what: e });
  } finally {
    await ctx.close();
  }
}

// ------------------------------------------------------------------ self-check
async function selfCheck(browser, base) {
  const { ctx, page } = await openRun(browser, base, RUNS[0] ?? { name: 'demo', data: null });
  try {
    await goto(page, ROUTES[0]);
    await page.evaluate(() => {
      const view = document.getElementById('view');
      // under another element (2.4.11)
      const hidden = Object.assign(document.createElement('button'), { id: 'auto-controle-masque', textContent: 'x' });
      const cover = document.createElement('div');
      Object.assign(cover.style, { position: 'relative', zIndex: '50', marginTop: '-44px', height: '60px', background: 'var(--surface-card)' });
      // without a ring (2.4.7)
      const bare = Object.assign(document.createElement('button'), { id: 'auto-controle-sans-anneau', textContent: 'y' });
      bare.style.cssText = 'outline: none !important; box-shadow: none !important;';
      // #739: a ring merely present — 1 px at 3:1 and over, then 3 px at the background's colour
      const thin = Object.assign(document.createElement('button'), { id: 'auto-controle-anneau-fin', textContent: 'v' });
      thin.style.cssText = 'outline: 1px solid var(--text) !important;';
      const pale = Object.assign(document.createElement('button'), { id: 'auto-controle-anneau-pale', textContent: 'u' });
      pale.style.cssText = 'outline: 3px solid var(--border) !important; outline-offset: 2px !important;';
      // a field of a scrolled table, its left part under a pinned cell (the bug of #594)
      const wrap = Object.assign(document.createElement('div'), { className: 'table-wrap', tabIndex: 0 });
      const el = (tag, props = {}, css = '') => Object.assign(document.createElement(tag), props, css ? { style: css } : {});
      const pinned = el('td', { textContent: 'Tableau électrique fictif' });
      const cell = el('td', {}, 'position: relative');
      cell.append(el('input', { id: 'auto-controle-tableau', ariaLabel: 'z' }), el('span', {}, 'position: absolute; z-index: 3; left: 0; top: 0; bottom: 0; width: 40%; background: var(--surface-card)'));
      const row = el('tr');
      row.append(pinned, cell);
      const table = el('table');
      table.append(el('tbody'));
      table.firstChild.append(row);
      wrap.append(table);
      // a field painted over the pinned cell of its row (#614, as WebKit does at 200 %)
      const over = Object.assign(document.createElement('div'), { className: 'table-wrap', tabIndex: 0 });
      const overRow = el('tr');
      overRow.append(el('td', { textContent: 'Pièce fictive' }), el('td'));
      overRow.lastChild.append(el('input', { id: 'auto-controle-colonne', ariaLabel: 'w' }, 'position: relative; z-index: 3; margin-left: -60px'));
      const overTable = el('table');
      overTable.append(el('tbody'));
      overTable.firstChild.append(overRow);
      over.append(overTable);
      view.append(hidden, cover, bare, thin, pale, wrap, over);
    });
    const kinds = (await walk(page)).filter((s) => s.what.includes('auto-controle')).flatMap((s) => s.kinds.map((k) => `${s.what.split(' ')[0]} ${k}`));
    const want = ['button#auto-controle-masque focus-masque', 'button#auto-controle-sans-anneau focus-sans-anneau', 'button#auto-controle-anneau-fin anneau-trop-fin', 'button#auto-controle-anneau-pale anneau-pale', 'input#auto-controle-tableau focus-coupe-tableau', 'input#auto-controle-colonne focus-sur-colonne'];
    const missing = want.filter((w) => !kinds.includes(w));
    // and neither of the two is taken for the other: a thin ring at contrast, a thick one pale
    for (const wrong of ['button#auto-controle-anneau-fin anneau-pale', 'button#auto-controle-anneau-pale anneau-trop-fin']) if (kinds.includes(wrong)) missing.push(`${wrong} (à tort)`);
    if (missing.length) throw new Error(`auto-contrôle : invariants muets (${missing.join(', ')}) ; vus : ${kinds.join(', ') || 'aucun'}`);
  } finally {
    await ctx.close();
  }
}

// ------------------------------------------------------------------ main
const ROUTES = registryRoutes();
const t0 = Date.now();
const { base, stop } = await startPreview(Number(env.E2E_PORT ?? 4205));
const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();
let crashed = null;
try {
  if (RUNS.some((r) => r.data)) dataFixtures();
  await selfCheck(browser, base);
  console.log(`Auto-contrôle (${BROWSER}) : un élément focalisé sous un autre, un focus sans anneau, un anneau trop fin, un anneau pâle, un champ à moitié sous une colonne collante et un champ peint sur elle sont vus.`);
  for (const theme of THEMES) {
    // the light theme everywhere; the others, colours only, on the demo at 100 %
    if (theme.name === 'clair') for (const size of SIZES) for (const run of RUNS) await walkRun(browser, base, run, size, theme);
    else if (RUNS.some((r) => r.name === 'demo') && SIZES.some((z) => !z.big)) await walkRun(browser, base, RUNS.find((r) => r.name === 'demo'), SIZES.find((z) => !z.big), theme);
  }
} catch (err) {
  crashed = err;
} finally {
  await browser.close();
  stop();
}
for (const f of notes) console.log(`note : ${f.run} · ${f.route} : ${f.kind} → ${f.what}`);
for (const f of failures) console.log(`échec : ${f.run} · ${f.route} : ${f.kind} → ${f.what}`);
console.log(`\nParcours au clavier (${BROWSER}, 360 × 800, texte ${SIZES.map((z) => z.name).join(' et ')}, thèmes ${THEMES.map((t) => t.name).join(', ')}) : ${pagesCount} pages, ${stopsCount} arrêts en ${Math.round((Date.now() - t0) / 1000)} s : ${failures.length} échec(s).`);
if (crashed) {
  console.error(`Parcours interrompu : ${crashed}`);
  process.exit(1);
}
process.exit(failures.length ? 1 : 0);
