// #735: the typographic roles (docs/design/design-system.md § 3.3, D135 proposed): one size per
// role, read from the token of the role, measured on what is PAINTED on the 12 main screens of the
// demo (the five tabs, a room, the four simple pages, the help and ⚙ Paramètres), at 360 × 800, in
// the CI's font (DejaVu Sans, A6):
// - page title: the painted h1 of each screen in --font-xl;
// - card title: the first heading of every painted card in --font-lg, the same on every screen;
// - tile label: the label of every tile in --font-sm, and never a heading (it served three roles
//   as a h3, #735; a h2 under the page title on État des données and a room).
// « Painted »: the box of the text (a Range's rects, A28) is on screen and
// document.elementFromPoint at its centre is the element or inside it, after scrolling it into
// view; innerText and toBeVisible are not asked (they answer for hidden text).
// Run after `npm run build`: npm run e2e:titres   (port E2E_PORT, default 4214)
import { chromium } from 'playwright';
import { cutLines, frames, goto, openDemo, ready, roomRoutes, settled, startPreview } from './lib.mjs';

const PORT = Number(process.env.E2E_PORT ?? 4214);
const FONT = 'html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }';
/** The 12 main screens; « piece » is the first room of the list. */
const SCREENS = ['accueil', 'pieces', 'piece', 'historique', 'usages', 'outils', 'confort', 'chauffe-eau', 'etat', 'rapport', 'aide', 'parametres'];
// direction D (D139): the screens under Outils, Historique and Usages are flat too; their lists
// are measured as well
const SUB_SCREENS = ['outils-economies', 'outils-offres', 'outils-consigne', 'outils-voiture', 'outils-pac', 'outils-teletravail', 'outils-depart', 'outils-solaire', 'outils-thermodynamique', 'outils-facture', 'outils-plannings', 'outils-expliquer', 'outils-analyse', 'outils-questions', 'outils-exports',
  'historique-annees', 'historique-changements', 'historique-froid', 'historique-jours', 'historique-calendrier', 'historique-volets', 'historique-flambees', 'historique-station',
  'usages-flux', 'usages-journee', 'usages-veille', 'usages-autres', 'usages-electromenager', 'usages-heures-creuses', 'journee', 'journee-2026-11-07', 'chauffe-eau', 'aide',
  'parametres-contrat', 'parametres-logement', 'parametres-sources', 'parametres-objectifs', 'parametres-affichage', 'parametres-foyer', 'parametres-reprise', 'parametres-securite', 'parametres-apropos', 'parametres-aide', 'rapport'];
/** On a flat screen a list stays inside the column: in a card it ran to the card's edges, which
 *  are the screen's edges once the card is gone. How far each visible list sticks out, in px. */
const listsOut = (page) =>
  page.evaluate(() => {
    const view = document.getElementById('view').getBoundingClientRect();
    return [...document.querySelectorAll('#view .list')]
      .filter((l) => l.getClientRects().length)
      .map((l) => Math.round(Math.max(view.left - l.getBoundingClientRect().left, l.getBoundingClientRect().right - view.right)))
      .filter((px) => px > 0);
  });

const { base, stop } = await startPreview(PORT);
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {});
const failures = [];
const seen = { card: new Map(), tile: new Map(), page: new Map() };
const counted = { folds: 0, links: 0, alerts: 0 };
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => failures.push(`erreur de la page : ${e.message}`));
  await openDemo(page, base);
  await page.addStyleTag({ content: FONT });
  const room = (await roomRoutes(page))[0];
  if (!room) throw new Error('aucune pièce dans la liste de la démo');
  for (const screen of SCREENS) {
    const route = screen === 'piece' ? room : screen;
    await goto(page, route);
    await frames(page);
    await ready(page);
    const out = await listsOut(page);
    if (out.length) failures.push(`${screen} : une liste sort de la colonne (${out.join(', ')} px)`);
    const found = await page.evaluate(() => {
      const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const token = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) * root;
      /** The element is painted: its text has a box on screen and is what the screen shows there. */
      const painted = (el) => {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = [...range.getClientRects()].find((b) => b.width > 0 && b.height > 0);
        if (!r || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return false;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && (hit === el || el.contains(hit));
      };
      const text = (el) => el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
      const size = (el) => parseFloat(getComputedStyle(el).fontSize);
      const out = { tokens: { page: token('--font-xl'), card: token('--font-lg'), tile: token('--font-sm') }, page: [], card: [], tile: [], tileHeadings: [] };
      for (const h of document.querySelectorAll('h1')) if (painted(h)) out.page.push({ text: text(h), size: size(h) });
      for (const card of document.querySelectorAll('#view .card')) {
        if (card.parentElement.closest('.card')) continue; // a sub-card: its parent's title counts
        const title = [...card.querySelectorAll('h1, h2, h3, h4, h5, h6')].find((h) => h.closest('.card') === card);
        if (title && painted(title)) out.card.push({ text: text(title), size: size(title) });
      }
      for (const kpi of document.querySelectorAll('#view .kpi')) {
        for (const h of kpi.querySelectorAll('h1, h2, h3, h4, h5, h6')) out.tileHeadings.push(`${h.tagName} « ${text(h)} »`);
        const label = kpi.querySelector('.t-tile') ?? kpi.firstElementChild;
        if (label && painted(label)) out.tile.push({ text: text(label), size: size(label) });
      }
      // #885: what a control looks like, and the weights that are painted
      const shown = (el) => el.getClientRects().length > 0;
      const name = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
      const walker = document.createTreeWalker(document.querySelector('#view'), NodeFilter.SHOW_TEXT);
      const heavy = new Set();
      for (let n; (n = walker.nextNode()); ) {
        const el = n.parentElement;
        if (n.textContent.trim() && shown(el) && Number(getComputedStyle(el).fontWeight) > 600) heavy.add(`${name(el)} « ${text(el)} »`);
      }
      out.heavy = [...heavy];
      // #896: an alert is a sentence to act on, at the size of the text, never of a caption
      const alerts = [...document.querySelectorAll('#view .alert p')].filter(shown);
      out.alerts = alerts.length;
      out.smallAlerts = alerts.filter((p) => !p.matches('.muted') && size(p) < token('--font-md')).map(text);
      const marker = (s) => {
        const cs = getComputedStyle(s);
        const drawn = (pseudo) => !['none', 'normal'].includes(getComputedStyle(s, pseudo).content);
        return (cs.display === 'list-item' && cs.listStyleType !== 'none') || drawn('::before') || drawn('::after') || !!s.querySelector('svg, .icon');
      };
      out.folds = [...document.querySelectorAll('#view summary')].filter(shown).map((s) => ({ text: text(s), name: `${name(s.parentElement)} > summary`, marker: marker(s) }));
      const looks = new Map();
      for (const a of document.querySelectorAll('#view a[href]')) {
        if (!shown(a) || a.closest('.row, .tabs, nav') || a.matches('.btn, .row, .chip') || a.querySelector('.swatch')) continue;
        const cs = getComputedStyle(a);
        const look = `${cs.color}, ${cs.textDecorationLine}, graisse ${cs.fontWeight}`;
        looks.set(look, [...(looks.get(look) ?? []), text(a)]);
      }
      out.links = [...looks];
      return out;
    });
    const where = `${screen === 'piece' ? `pièce (${route})` : screen}`;
    for (const [role, label] of [
      ['page', 'titre de page'],
      ['card', 'titre de carte'],
      ['tile', 'étiquette de tuile'],
    ])
      for (const t of found[role]) {
        seen[role].set(t.size, [...(seen[role].get(t.size) ?? []), `${where} « ${t.text} »`]);
        if (Math.abs(t.size - found.tokens[role]) > 0.05) failures.push(`${where} : ${label} « ${t.text} » à ${t.size} px, son rôle dit ${found.tokens[role]} px`);
      }
    for (const h of found.heavy) failures.push(`${where} : graisse au-dessus de 600 peinte sur ${h} (#885)`);
    counted.alerts += found.alerts;
    for (const t of found.smallAlerts) failures.push(`${where} : alerte « ${t} » écrite à la taille d'une légende (#896)`);
    for (const f of found.folds) if (!f.marker) failures.push(`${where} : repli « ${f.text} » sans marqueur (${f.name}, #885)`);
    if (found.links.length > 1) failures.push(`${where} : ${found.links.length} apparences de lien (${found.links.map(([look, texts]) => `${look} : « ${texts[0]} »`).join(' ; ')}, #885)`);
    counted.folds += found.folds.length;
    counted.links += found.links.reduce((n, [, texts]) => n + texts.length, 0);
    for (const h of found.tileHeadings) failures.push(`${where} : l'étiquette d'une tuile est un titre (${h})`);
    console.log(`${where} : ${found.page.length} titre(s) de page, ${found.card.length} titre(s) de carte, ${found.tile.length} étiquette(s) de tuile peints`);
  }
  let subLists = 0;
  let subCards = 0;
  for (const screen of [...SUB_SCREENS, 'pieces', room]) {
    await goto(page, screen);
    await frames(page);
    await ready(page);
    const out = await listsOut(page);
    if (out.length) failures.push(`${screen} : une liste sort de la colonne (${out.join(', ')} px)`);
    // « what has an outline can be touched »: a list of rows that open something is outlined, a
    // list of results is not
    const lists = await page.evaluate(() => ({
      page: document.getElementById('view').dataset.page,
      lists: [...document.querySelectorAll('#view .card:not(.fold) .list')]
        .filter((l) => l.getClientRects().length)
        .map((l) => ({ mixed: !!l.querySelector('a.row, button.row') && !!l.querySelector(':scope > li > div.row'), touch: !!l.querySelector('a.row, button.row'), border: parseFloat(getComputedStyle(l).borderTopWidth) })),
    }));
    if (lists.page !== screen) failures.push(`${screen} : l'écran rendu est « ${lists.page} »`);
    // a section of a flat screen has no box: no side border, no background of its own
    const boxed = await page.evaluate(
      () =>
        [...document.querySelectorAll('#view .card:not(.fold)')].filter((c) => {
          const s = getComputedStyle(c);
          return c.getClientRects().length && (parseFloat(s.borderLeftWidth) > 0 || s.backgroundColor !== 'rgba(0, 0, 0, 0)');
        }).length,
    );
    if (boxed) failures.push(`${screen} : ${boxed} section(s) restée(s) en boîte`);
    subCards += await page.evaluate(() => document.querySelectorAll('#view .card:not(.fold)').length);
    subLists += lists.lists.length;
    const wrong = lists.lists.filter((l) => l.touch !== l.border > 0).length;
    if (wrong) failures.push(`${screen} : ${wrong} liste(s) dont le contour ne dit pas si elle se touche`);
    // #920: in the page of a room, what is read is not framed with the row that opens something
    const mixed = screen === room ? lists.lists.filter((l) => l.mixed).length : 0;
    if (mixed) failures.push(`${screen} : ${mixed} liste(s) mêlant des faits et une ligne à toucher (#920)`);
  }
  // D99 (#692): no line cut before its punctuation, on every one of these screens, text at 100 % then 200 %
  let larger = null;
  for (const size of [100, 200]) {
    if (size === 200) larger = await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const screen of new Set([...SCREENS.map((s) => (s === 'piece' ? room : s)), ...SUB_SCREENS])) {
      await goto(page, screen);
      await frames(page);
      await ready(page);
      const cut = await cutLines(page);
      if (cut.length) failures.push(`${screen}, texte ${size} % : ligne coupée avant sa ponctuation ou son unité, ${cut.slice(0, 3).join(', ')}`);
    }
  }
  await larger.evaluate((el) => el.remove()); // the measures below are those of the ordinary size
  if (!subLists || !subCards) failures.push(`sous-écrans : listes (${subLists}) ou sections (${subCards}) non mesurées, le test ne mesure rien`);
  if (!counted.folds || !counted.links || !counted.alerts) failures.push(`replis (${counted.folds}), liens (${counted.links}) ou alertes (${counted.alerts}) non mesurés : le test ne mesure rien`);
  for (const [role, label] of [
    ['page', 'titres de page'],
    ['card', 'titres de carte'],
    ['tile', 'étiquettes de tuile'],
  ]) {
    if (seen[role].size > 1) failures.push(`${label} de tailles différentes : ${[...seen[role]].map(([s, w]) => `${s} px (${w.length}, dont ${w[0]})`).join(' ; ')}`);
    if (!seen[role].size) failures.push(`aucun ${label.replace(/s\b/g, '')} peint sur les ${SCREENS.length} écrans : le test ne mesure rien`);
  }
  // #914: the tables of figures shown outside a fold read as cards on a phone (no sideways scroll,
  // every value under the name of its column), and stay tables on a wide screen
  let stacked = 0;
  for (const [width, asCards] of [
    [360, true],
    [1280, false],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [route, sel] of [
      ['pieces', '#pieces-compare .table-stack'],
      ['historique-annees', '#years-card .table-stack'],
      ['historique-froid', '#sig-table .table-stack'],
      ['historique-froid', '#sig-wind .table-stack'],
    ]) {
      await goto(page, route);
      await page.waitForSelector(sel, { timeout: 20000 });
      await ready(page);
      const t = await page.evaluate((q) => {
        const w = document.querySelector(q);
        const cells = [...w.querySelectorAll('tbody td[data-th]')];
        return {
          over: Math.round(w.querySelector('table').getBoundingClientRect().right - document.documentElement.clientWidth),
          focusable: (w.focus({ preventScroll: true }), document.activeElement === w),
          row: getComputedStyle(w.querySelector('tbody tr')).display,
          unnamed: cells.filter((c) => getComputedStyle(c, '::before').content.replace(/^"|"$/g, '').replaceAll('\\"', '"') !== c.dataset.th).length,
          cells: cells.length,
          head: w.querySelector('thead').getBoundingClientRect().height,
        };
      }, sel);
      stacked += t.cells;
      const where = `${route} ${sel} à ${width} px`;
      if (asCards) {
        if (t.over > 1) failures.push(`${where} : le tableau défile de côté (${t.over} px, #914)`);
        if (t.row !== 'block') failures.push(`${where} : les lignes ne sont pas des fiches (display ${t.row}, #914)`);
        if (t.unnamed) failures.push(`${where} : ${t.unnamed} valeur(s) sans l'intitulé de leur colonne (#914)`);
        // nothing scrolls any more: a block of 1 600 px is not a stop of the Tab key (WebKit put its focus under the tab bar)
        if (t.focusable) failures.push(`${where} : le tableau en fiches reçoit encore le focus (#914)`);
      } else if (!t.focusable) failures.push(`${where} : le tableau qui défile ne reçoit plus le focus (clavier, #594)`);
      else if (t.row !== 'table-row' || t.head < 10) failures.push(`${where} : le tableau n'est plus un tableau (display ${t.row}, en-tête de ${t.head} px, #914)`);
    }
  }
  if (!stacked) failures.push('aucune cellule de tableau en fiches mesurée : le test ne mesure rien (#914)');
  // the finishing touches of the flat screens, each measured where it was seen
  const styleOf = (sel, prop) => page.evaluate(([q, p]) => [...document.querySelectorAll(q)].map((e) => getComputedStyle(e)[p]), [sel, prop]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await goto(page, 'rapport');
  await ready(page);
  const tiles = await page.evaluate(() => [...document.querySelectorAll('.report > .kpis > .kpi')].map((k) => ({ top: Math.round(k.getBoundingClientRect().top), line: parseFloat(getComputedStyle(k).borderTopWidth) })));
  if (tiles.length !== 4 || tiles[0].top !== tiles[1].top || tiles[2].top !== tiles[3].top || tiles[2].top === tiles[0].top || !tiles[2].line) failures.push(`rapport : les quatre tuiles ne sont pas deux par deux avec un filet entre les rangées (#968) : ${JSON.stringify(tiles)}`);
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate(() => [...document.querySelectorAll('#view :is(.chart-settings, .table-details:not([open]))')].filter((e) => e.getClientRects().length).length);
  if (printed) failures.push(`rapport : ${printed} commande(s) d'écran imprimée(s) (#967)`);
  await page.emulateMedia({ media: null });
  // #984: for the time of the print a chart is drawn at the width of the sheet; #966: in the dark
  // theme the button prints the light one, all its sections there, and gives the theme back
  const drawn = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('#view .chart canvas')].map((c) => parseFloat(c.style.width))));
  // back from the paper above, a chart takes its box again at the next frame, not at once: read too
  // early, « its own width » was the paper's (1 248 px instead of 1 064)
  await page.waitForFunction(() => [...document.querySelectorAll('#view .chart')].every((e) => [...e.querySelectorAll('canvas')].every((c) => Math.abs(parseFloat(c.style.width) - e.clientWidth) <= 1)));
  const own = await drawn();
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  const sheet = await drawn();
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  if (!(own > 700) || sheet > 680 || (await drawn()) !== own) failures.push(`rapport : graphique de ${own} px, ${sheet} px à l'impression, ${await drawn()} px ensuite (#984)`);
  await page.emulateMedia({ colorScheme: 'dark' });
  await ready(page);
  const themes = () => page.evaluate(() => ({ html: document.documentElement.dataset.theme ?? 'système', kept: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /"theme"/.test(localStorage[k])) ?? '') ?? '{}').theme ?? null }));
  const was = await themes();
  await page.evaluate(() => {
    // what the browser does around the sheet, asked by the button as by its own menu
    window.print = () => {
      dispatchEvent(new Event('beforeprint'));
      window.printedAs = { theme: document.documentElement.dataset.theme, charts: getComputedStyle(document.querySelector('#view .chart canvas')).filter, inked: document.documentElement.dataset.printDark !== undefined };
      dispatchEvent(new Event('afterprint'));
    };
  });
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  await page.click('#print', { force: true }).catch(() => page.evaluate(() => document.getElementById('print').click()));
  const paper = await page.evaluate(() => window.printedAs);
  const back = await themes();
  if (paper?.theme !== 'light' || !paper.inked || !/invert/.test(paper.charts) || JSON.stringify(back) !== JSON.stringify(was)) failures.push(`rapport en thème sombre : ${JSON.stringify(paper)}, avant ${JSON.stringify(was)}, après ${JSON.stringify(back)} (#966)`);
  await page.emulateMedia({ media: null });
  await page.emulateMedia({ colorScheme: null });
  // what a drawing in HTML says with a background is printed: the bars of « D'où vient l'écart », the
  // shares and the marks of the incidents were blank on paper
  for (const [key, sel] of [['outils-expliquer', '.cascade-track i'], ['usages', '.share > span'], ['etat', '.frise-mark']]) {
    await goto(page, key);
    await page.waitForSelector(`#view ${sel}`, { state: 'attached', timeout: 20000 });
    await page.emulateMedia({ media: 'print' });
    const kept = await styleOf(`#view ${sel}`, 'printColorAdjust');
    if (!kept.length || kept.some((k) => k !== 'exact')) failures.push(`${key} : « ${sel} » s'imprime sans sa couleur (${[...new Set(kept)]})`);
    await page.emulateMedia({ media: null });
  }
  // in the dark theme a share keeps the colour of its key
  await page.emulateMedia({ colorScheme: 'dark' });
  await goto(page, 'usages-heures-creuses');
  await page.waitForSelector('#view .share > span', { timeout: 20000 });
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  const [bar, key] = [await styleOf('#view .share > span', 'filter'), await styleOf('#view .legend i', 'filter')];
  if (!bar.length || bar[0] !== key[0]) failures.push(`usages-heures-creuses, imprimé depuis le thème sombre : la barre (${bar[0]}) n'a pas la couleur de sa légende (${key[0]})`);
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: null, colorScheme: null });
  // a wide table fits the sheet (704 px between margins of 12 mm): cut on its right, it also shrank the page
  await page.setViewportSize({ width: 704, height: 1000 });
  for (const key of ['pieces', 'historique-jours', 'historique-annees']) {
    await goto(page, key);
    await page.waitForSelector('#view .table-wrap table', { state: 'attached', timeout: 20000 });
    await page.emulateMedia({ media: 'print' });
    const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#view .table-wrap table')].map((t) => t.getBoundingClientRect().right)));
    if (!(right > 0) || right > 705) failures.push(`${key} : à l'impression, un tableau va jusqu'à ${Math.round(right)} px sur une feuille de 704`);
    await page.emulateMedia({ media: null });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  // the first card starts the sheet, however deep in its zone: held whole, a long one left it blank
  for (const [key, first] of [['outils-solaire', '#solar-card'], ['usages-autres', '#breakdown-card']]) {
    await goto(page, key);
    await page.waitForSelector(first, { timeout: 20000 });
    await page.emulateMedia({ media: 'print' });
    const inside = (await styleOf(first, 'breakInside'))[0];
    if (inside !== 'auto') failures.push(`${key} : à l'impression, la première carte (break-inside ${inside}) laisse une première feuille vide`);
    await page.emulateMedia({ media: null });
  }
  // no blank sheet at the end (#1190): nothing takes room below the last line of the page
  await goto(page, 'historique-froid');
  await settled(page);
  await page.emulateMedia({ media: 'print' });
  const below = await page.evaluate(() => {
    const end = document.getElementById('app').getBoundingClientRect().bottom;
    return [...document.body.children].filter((e) => e.id !== 'app' && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().bottom > end).map((e) => e.id || e.tagName);
  });
  if (below.length) failures.push(`historique-froid : à l'impression, ${below.join(', ')} suit la dernière ligne et ajoute une feuille blanche`);
  await page.emulateMedia({ media: null });
  await page.setViewportSize({ width: 390, height: 800 });
  await goto(page, 'parametres-objectifs');
  await ready(page);
  const frames969 = await styleOf('fieldset.sim-choices', 'borderTopWidth');
  if (!frames969.length || frames969.some((b) => b !== '0px')) failures.push(`parametres-objectifs : le groupe de pièces garde le cadre du navigateur (${frames969}, #969)`);
  await goto(page, 'journee-2026-11-07');
  await ready(page);
  const pads = await styleOf('.day-table :is(th, td):first-child', 'paddingLeft');
  if (!pads.length || pads.some((b) => b !== '0px')) failures.push(`journee : le tableau est en retrait du texte (#954)`);
  // #958: a day without a reading says so, and the chart comes back with a day that has some
  await goto(page, 'usages-journee');
  await page.waitForSelector('#curve-day', { timeout: 20000 });
  await ready(page);
  const day = await page.inputValue('#curve-day');
  for (const [value, empty] of [['2020-01-01', true], [day, false]]) {
    await page.evaluate((v) => {
      const i = document.getElementById('curve-day');
      i.value = v;
      i.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    await ready(page);
    const shown = await page.evaluate(() => ({ text: !!document.getElementById('curve-day-empty')?.textContent, chart: !!document.getElementById('curve-day-chart').getClientRects().length }));
    if (shown.text !== empty || shown.chart === empty) failures.push(`usages-journee, ${value} : message ${shown.text ? 'affiché' : 'absent'}, graphique ${shown.chart ? 'affiché' : 'absent'} (#958)`);
  }
  // D163: from 80rem the tabs stand in a rail beside the page, still in sight at its end; below, and
  // in the simple view, they stay on top. The page keeps the width it had. #955: a list stops at 48rem
  const wide = () =>
    page.evaluate(async () => {
      for (const d of document.querySelectorAll('#view details.table-details')) d.open = true;
      window.scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const box = (el) => el.getBoundingClientRect();
      const tabs = box(document.querySelector('.tabs'));
      const out = {
        beside: tabs.right <= box(document.querySelector('main')).left,
        inSight: tabs.top >= 0 && tabs.bottom <= innerHeight,
        scrolled: scrollY,
        view: Math.round(box(document.getElementById('view')).width),
        lists: [...document.querySelectorAll('#view :is(.list, .source-quality)')].map((l) => Math.round(box(l).width)).filter((w) => w > 0),
        tables: [...document.querySelectorAll('#view .table-wrap')].filter((t) => t.clientWidth && t.scrollWidth > t.clientWidth + 1).map((t) => `${t.scrollWidth} dans ${t.clientWidth}`),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
      window.scrollTo(0, 0);
      return out;
    });
  for (const [width, route, rail, scrolls] of [
    [1280, 'accueil', true, 0],
    [1280, 'pieces', true, 1], // the comparison room by room (1 600 px) has always scrolled
    [1280, 'historique', true, 0],
    [1280, 'outils', true, 0],
    [1280, 'etat', true, 0],
    [1280, 'usages-autres', true, 0],
    [1920, 'parametres-logement', true, 0],
    [1279, 'usages-autres', false, 0],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await goto(page, route);
    await ready(page);
    const w = await wide();
    const where = `${route} à ${width} px`;
    if (w.beside !== rail) failures.push(`${where} : les onglets ${rail ? 'ne sont pas' : 'sont'} à côté de la page (D163)`);
    if (rail && !(w.scrolled > 100)) failures.push(`${where} : la page ne défile pas, la tenue du rail n'est pas mesurée`);
    if (rail && !w.inSight) failures.push(`${where} : le rail sort de l'écran en bas de page (D163)`);
    if (w.view < 1060) failures.push(`${where} : la page n'a plus que ${w.view} px (D163)`);
    if (w.tables.length !== scrolls) failures.push(`${where} : un tableau défile de côté (${w.tables.join(', ')} px, D163)`);
    if (route !== 'accueil' && w.lists.some((l) => l > 768)) failures.push(`${where} : une liste large de ${Math.max(...w.lists)} px (#955)`);
    if (w.over > 0) failures.push(`${where} : la page défile de ${w.over} px en largeur`);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => document.body.classList.add('simple-nav'));
  if ((await wide()).beside) failures.push('vue simple à 1280 px : les onglets ne sont plus en haut (D163)');
  await page.evaluate(() => document.body.classList.remove('simple-nav'));
  // Back: the page left comes back where the reader was, its late cards included (the Accueil came back
  // 800 px too high), and a sheet open over a page goes with it (it stayed, modal, over the next one)
  await page.setViewportSize({ width: 360, height: 740 });
  await goto(page, 'historique');
  await page.locator('.tabs a').first().click();
  await settled(page);
  const link = page.locator('#view a[href="#outils-analyse"]').last();
  await link.scrollIntoViewIfNeeded();
  const left = await page.evaluate(() => scrollY);
  await link.click();
  await settled(page);
  await page.goBack();
  await settled(page);
  const at = await page.waitForFunction((y) => Math.abs(scrollY - y) <= 2, left, { timeout: 5000 }).then(() => left, () => page.evaluate(() => scrollY));
  if (!(left > 1000) || at !== left) failures.push(`accueil : quitté à ${left} px, retrouvé à ${at} px par le bouton Retour`);
  // moved since, then left by Forward: Back returns there, not to where the link had been touched
  await page.evaluate(() => scrollTo(0, 300));
  await page.waitForFunction(() => scrollY === 300);
  await page.goForward();
  await settled(page);
  await page.goBack();
  await settled(page);
  const again = await page.waitForFunction(() => Math.abs(scrollY - 300) <= 2, null, { timeout: 5000 }).then(() => 300, () => page.evaluate(() => scrollY));
  if (again !== 300) failures.push(`accueil : quitté à 300 px par Avancer, retrouvé à ${again} px par Retour`);
  // opened again in between (reload, lock): the first entry of before keeps its own place, not the one of the page left since
  {
    const tab = await browser.newPage({ viewport: { width: 360, height: 740 } });
    await openDemo(tab, base);
    await settled(tab);
    await tab.evaluate(() => scrollTo(0, 300));
    await tab.waitForFunction(() => scrollY === 300);
    await tab.locator('.tabs a').nth(1).click();
    await settled(tab);
    await tab.reload();
    await tab.getByRole('button', { name: /données de démonstration/ }).click();
    await ready(tab, 60000);
    await settled(tab);
    await tab.evaluate(() => scrollTo(0, 100));
    await tab.waitForFunction(() => scrollY === 100);
    await tab.goBack();
    await settled(tab);
    const kept = await tab.waitForFunction(() => Math.abs(scrollY - 300) <= 2, null, { timeout: 5000 }).then(() => 300, () => tab.evaluate(() => scrollY));
    if (kept !== 300) failures.push(`accueil : quitté à 300 px avant un rechargement, retrouvé à ${kept} px par Retour`);
    await tab.close();
  }
  await page.locator('.tabs a').nth(1).click();
  await settled(page);
  await page.locator('#view [data-chart-settings]').first().click();
  await page.waitForSelector('dialog[open]');
  await page.goBack();
  await settled(page);
  const sheets = await page.evaluate(() => document.querySelectorAll('dialog[open]').length);
  if (sheets) failures.push('réglages du graphique : la fenêtre reste ouverte sur la page précédente après Retour');
  // a button that its own gesture takes away leaves the focus to a title, never to the top of the document
  for (const [key, sel, to] of [
    ['confort-humidite', '[data-comfort="show-bedrooms"]', 'Humidité des pièces'],
    ['parametres-logement', '#stopped-card [data-stop-remove]', 'Radiateurs arrêtés volontairement'],
    ['parametres-apropos', '#legal-open', 'Cadre juridique'],
    ['historique-calendrier', '#absence-card [data-absence]', null],
  ]) {
    await goto(page, key);
    await page.waitForSelector(sel, { timeout: 20000 });
    await page.locator(sel).last().focus();
    await page.keyboard.press('Enter');
    await settled(page);
    const said = await page.waitForFunction(() => document.activeElement !== document.body && document.activeElement?.textContent, null, { timeout: 5000 }).then((h) => h.jsonValue(), () => null);
    if (said === null || (to && !said.startsWith(to))) failures.push(`${key} : après « ${sel} », le focus est ${said === null ? 'perdu' : `sur « ${said.slice(0, 40)} »`}${to ? `, attendu sur « ${to} »` : ''}`);
  }
  // the outcome of the backup, written for 4 s on its button, is announced
  await goto(page, 'outils-exports');
  const file = page.waitForEvent('download', { timeout: 30000 }).catch(() => null);
  await page.click('#backup');
  await file;
  const heard = await page.waitForFunction(() => /^Sauvegarde (téléchargée|impossible)/.test(document.getElementById('sr-status')?.textContent ?? ''), null, { timeout: 5000 }).then(() => true, () => false);
  if (!heard) failures.push('sauvegarde : le résultat n’est pas annoncé au lecteur d’écran');
  // every column of a table of values has a name to read
  for (const [key, table] of [['accueil', '#view .table-details table'], ['historique', '#cmp-table table']]) {
    await goto(page, key);
    await page.waitForSelector(table, { state: 'attached', timeout: 20000 });
    const heads = await page.evaluate((q) => [...document.querySelectorAll(`${q} th`)].map((h) => h.textContent.trim()), table);
    if (!heads.length || heads.includes('')) failures.push(`${key} : une colonne de tableau sans nom (${heads.join(' · ')})`);
  }
} finally {
  await browser.close();
  stop();
}
if (failures.length) {
  console.error(`Rôles typographiques : ${failures.length} défaut(s)\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`Rôles typographiques : une taille par rôle sur les ${SCREENS.length} écrans (titres de page, de carte, étiquettes de tuile).`);
