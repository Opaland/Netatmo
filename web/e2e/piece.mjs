// #313: the Pièces list (by cost, comfort pill, water heater apart) and the page of a room
// (« maintenant », planning, tiles, temperature, « Pourquoi il a fait froid », consumption, air,
// radiator), in the demo: content, household view (bedrooms grouped, never named), axe in light,
// dark and high contrast, 360 px with the system text at 200 % (no horizontal scroll).
// Run after `npm run build`: node e2e/piece.mjs  (starts `vite preview` itself; port: E2E_PORT;
// E2E_BROWSER=webkit|chromium). Captures in e2e/screenshots/piece-*.png.
import AxeBuilder from '@axe-core/playwright';
import { chromium, webkit } from 'playwright';
import { capturesOut } from './captures.mjs';
import { startPreview } from './lib.mjs';

const BROWSER = process.env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4185));
const errors = [];
const check = (ok, msg) => ok || errors.push(`${BROWSER}: ${msg}`);
const t0 = Date.now();
const progress = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] ${BROWSER} ${s}`);

const ready = (page) => page.waitForSelector('#view[data-ready]', { state: 'attached', timeout: 30000 });
async function go(page, key) {
  const tab = page.locator(`.tabs [data-view="${key}"]`);
  if (await tab.count()) await tab.click();
  else await page.evaluate((k) => (location.hash = `#${k}`), key);
  await page.waitForSelector(`#view[data-page="${key}"][data-ready]`, { state: 'attached', timeout: 30000 });
}
async function audit(page, where, enhanced = false) {
  progress(`axe ${where}`);
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', ...(enhanced ? ['wcag2aaa'] : [])]);
  if (enhanced) builder.withRules(['color-contrast-enhanced']);
  const { violations } = await builder.analyze();
  for (const v of violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'))
    errors.push(`${BROWSER} ${where} : axe « ${v.id} » → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
/** Euros (or kWh) of the list rows, in order. */
const values = (page, list) =>
  page.$$eval(`#view ul[aria-label="${list}"] .row .v`, (els) => els.map((e) => Number((e.firstChild?.textContent ?? '').replace(/[^\d]/g, ''))));

try {
  const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();
  const runs = [
    ['clair', { viewport: { width: 390, height: 900 } }],
    ['sombre', { viewport: { width: 390, height: 900 }, colorScheme: 'dark' }],
    ['contraste', { viewport: { width: 390, height: 900 }, contrast: 'more' }, true],
    ['texte-200', { viewport: { width: 360, height: 800 } }, false, true],
  ];
  for (const [name, opts, enhanced, big] of runs) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${BROWSER} ${name}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER} ${name} console: ${m.text()}`));
    await page.goto(base);
    await page.click('#demo');
    await page.waitForSelector('header.top', { timeout: 30000 });
    if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

    // ---------------------------------------------------------------- #731 (D114): one colour per room
    // The colour PAINTED at the centre of Salon's square on Accueil (« Ce qui a compté »), in
    // Pièces and on its own page: the same everywhere (the colour says the room, never its usage).
    progress(`${name} : couleur du Salon`);
    const salon = [];
    const paint = (sel) =>
      page.evaluate((s) => {
        const e = document.querySelector(s);
        if (!e) return null;
        const r = e.getBoundingClientRect();
        e.scrollIntoView({ block: 'center' });
        const q = e.getBoundingClientRect();
        const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        return { color: getComputedStyle(e).backgroundColor, painted: hit === e, w: r.width, h: r.height, round: getComputedStyle(e).borderRadius };
      }, sel);
    await go(page, 'accueil');
    await page.waitForSelector('#counted-card', { timeout: 15000 }).catch(() => errors.push(`${name} : « Ce qui a compté » absent`));
    const homeRow = await page.evaluate(() => {
      const a = [...document.querySelectorAll('#counted-card .row')].find((x) => x.querySelector('.t')?.textContent === 'Salon');
      a?.querySelector('.swatch')?.setAttribute('data-test-salon', '');
      return !!a;
    });
    check(homeRow, `${name} : Salon absent de « Ce qui a compté »`);
    salon.push(['Accueil', await paint('#counted-card [data-test-salon]')]);
    await go(page, 'pieces');
    salon.push(['Pièces', await paint('#view a[data-room-link="r-salon"] .swatch')]);
    await go(page, 'piece-r-salon');
    salon.push(['page Salon', await paint('#piece-conso [data-room-swatch]')]);
    // direction D (D139): a list of rows keeps its outline on the flat page, inside the column
    const lists = await page.evaluate(() => {
      const view = document.getElementById('view').getBoundingClientRect();
      return [...document.querySelectorAll('#view .list')].filter((l) => l.querySelector('a.row')).map((l) => {
        const b = l.getBoundingClientRect();
        return { out: Math.round(Math.max(view.left - b.left, b.right - view.right)), border: parseFloat(getComputedStyle(l).borderTopWidth) };
      });
    });
    check(lists.length > 0, `${name} : aucune liste de lignes touchables sur la page du Salon`);
    check(lists.every((l) => l.out <= 0 && l.border >= 1), `${name} : une liste touchable sort de la colonne ou perd son contour (${JSON.stringify(lists)})`);
    for (const [where, p] of salon) {
      check(p, `${name} : pas de carré de couleur du Salon (${where})`);
      if (p) check(p.painted && p.w >= 8 && p.h >= 8, `${name} : carré du Salon non peint (${where} : ${JSON.stringify(p)})`);
    }
    const colors = salon.map(([where, p]) => `${where} ${p?.color}`);
    check(new Set(salon.map(([, p]) => p?.color)).size === 1, `${name} : le Salon change de couleur (${colors.join(' · ')})`);
    // a room is a square; a state (État des données) a round dot, as painted
    const isRound = (p) => !!p && parseFloat(p.round) >= Math.min(p.w, p.h) / 2 - 0.5;
    check(salon.every(([, p]) => p && !isRound(p)), `${name} : le carré du Salon est rond (${colors.join(' · ')})`);
    await go(page, 'etat');
    const states = await page.$$eval('#view .source-quality > summary .swatch', (els) =>
      els.map((e) => ({ round: getComputedStyle(e).borderRadius, w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })),
    );
    check(states.length >= 2 && states.every(isRound), `${name} : les états d'État des données ne sont pas des ronds (${JSON.stringify(states.slice(0, 3))})`);
    // direction D (D139): on the flat page, the years of an opened source stay inside the column
    await page.locator('#view .source-quality > summary').first().click();
    const years = await page.evaluate(() => {
      const view = document.getElementById('view').getBoundingClientRect();
      return [...document.querySelectorAll('#view .source-quality[open] > .list')].map((l) => Math.round(Math.max(view.left - l.getBoundingClientRect().left, l.getBoundingClientRect().right - view.right)));
    });
    check(years.length > 0 && years.every((px) => px <= 0), `${name} : la liste des années d'une source sort de la colonne (${JSON.stringify(years)} px)`);

    // ---------------------------------------------------------------- the list
    progress(`${name} : Pièces`);
    await go(page, 'pieces');
    const eur = await values(page, 'Pièces chauffées, de la plus chère à la moins chère');
    check(eur.length >= 4, `${name} : liste des pièces vide (${eur.join(', ')})`);
    check(eur.every((v, i) => i === 0 || v <= eur[i - 1]), `${name} : pièces non triées par coût (${eur.join(', ')})`);
    check((await page.locator('#view .row .tag').count()) >= 4, `${name} : pastilles de confort absentes`);
    check((await page.locator('#view ul[aria-label=Appareils] a[href^="#piece-"]').count()) === 1, `${name} : chauffe-eau absent de la section Appareils`); // #887: to its own page
    check((await page.locator('#view a[href="#confort"]').count()) >= 1, `${name} : lien Air et confort absent`);
    check((await wide(page)) <= 1, `${name} : défilement horizontal sur Pièces (${await wide(page)} px)`);
    await audit(page, `${name}/pieces`, enhanced);
    await page.screenshot({ path: `${OUT}/piece-${BROWSER}-${name}-liste.png`, fullPage: true });

    // #413: « comparé à l'an dernier » — at text 200 % the bars become HTML rows, each name
    // whole and above its bars, none over another; the table's first column cuts nothing
    await page.waitForSelector(big ? '#rooms-chart .hbar-row' : '#rooms-chart canvas', { timeout: 15000 }).catch(() => errors.push(`${name} : graphique par pièce absent ou pas sous la forme attendue`));
    if (big) {
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll('#rooms-chart .hbar-label')].map((e) => {
          const r = e.getBoundingClientRect();
          return { text: e.textContent, top: r.top, bottom: r.bottom, right: r.right, max: e.closest('.chart').getBoundingClientRect().right };
        }),
      );
      check(rows.length >= 4 && rows.some((r) => r.text === 'Chambre parentale'), `${name} : noms du graphique par pièce incomplets (${rows.map((r) => r.text).join(', ')})`);
      check(rows.every((r, i) => i === 0 || r.top >= rows[i - 1].bottom - 0.5), `${name} : noms du graphique par pièce l'un sur l'autre`);
      check(rows.every((r) => r.right <= r.max + 0.5), `${name} : nom du graphique par pièce coupé`);
      // #914: as cards the frame of the table has no box (display: contents): its zone bounds the name
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('#pieces-compare table tbody td:first-child')].filter((td) => td.scrollWidth > td.clientWidth + 1 || td.getBoundingClientRect().right > (td.closest('.table-wrap').getBoundingClientRect().width ? td.closest('.table-wrap') : td.closest('#pieces-compare')).getBoundingClientRect().right + 1).length,
      );
      check(cut === 0, `${name} : ${cut} nom(s) de pièce coupé(s) dans la liste sous le graphique`);
      await page.locator('#rooms-chart .hbar-row').first().click();
      await page.waitForSelector('#view[data-page^="piece-"][data-ready]', { state: 'attached', timeout: 15000 }).catch(() => errors.push(`${name} : toucher une ligne du graphique par pièce n'ouvre pas sa page`));
      await go(page, 'pieces');
    }

    // ---------------------------------------------------------------- the most expensive room (Salon in the demo)
    progress(`${name} : page Pièce`);
    await page.locator('#view a[data-room-link]').first().click();
    await page.waitForSelector('#view[data-page^="piece-"][data-ready]', { state: 'attached', timeout: 30000 });
    await page.waitForSelector('#piece-temp-chart canvas', { timeout: 15000 }).catch(() => errors.push(`${name} : graphique de température absent`));
    await page.waitForSelector('#room-detail canvas', { timeout: 15000 }).catch(() => errors.push(`${name} : graphique de consommation absent`));
    await ready(page);
    const text = await page.locator('#view').innerText();
    check(/Maintenant/.test(text) && (await page.locator('#piece-now .now .temp').count()) === 1, `${name} : panneau « maintenant » absent`);
    check((await page.locator('#piece-now .sched').count()) === 1, `${name} : planning du jour absent`);
    check(/jusqu’à \d+\sh/.test(text), `${name} : mode sans « jusqu'à »`);
    check(/vs [a-zéû.]+ \d{4}/.test(await page.locator('#piece-cost').innerText()), `${name} : coût sans comparaison nommée`);
    check(/Temps à la consigne/.test(text) && /température demandée/.test(await page.locator('#piece-at-setpoint-def').innerText()), `${name} : « temps à la consigne » sans définition`);
    check(!/tps/i.test(text), `${name} : libellé « tps » encore présent`);
    check(/Pourquoi il a fait froid/.test(text), `${name} : « Pourquoi il a fait froid » absent`);
    check((await page.locator('#piece-radiator .row').count()) >= 3, `${name} : carte Radiateur incomplète`);
    check(/Surface/.test(await page.locator('#piece-radiator').innerText()), `${name} : surface absente du radiateur`);
    check(/CO₂ la nuit/.test(text), `${name} : air (CO₂ des nuits) absent`);
    const axis = await page.locator('#piece-temp-chart').getAttribute('aria-label');
    check(/jours? sous|Aucun jour sous/.test(axis ?? ''), `${name} : résumé du graphique de température sans les jours froids (« ${axis} »)`);
    // #782 (reste de #746): the period of the summary says its year, by the rule of the periods
    // (glossary.ts rangeLabel), never « de 1er nov. à 8 nov. »
    check(/, (du \S+ \S+( \d{4})? au \S+ \S+ \d{4}|le \S+ \S+ \d{4})\./.test(axis ?? '') && !/\bde 1er\b/.test(axis ?? ''), `${name} : résumé du graphique de température sans l’année ou en « de 1er » (« ${axis} »)`);
    check((await wide(page)) <= 1, `${name} : défilement horizontal sur la page Pièce (${await wide(page)} px)`);
    check((await page.locator('#piece-link').count()) === 0, `${name} : liaison proposée pour le salon, déjà lié à son module`);
    await audit(page, `${name}/piece`, enhanced);
    await page.screenshot({ path: `${OUT}/piece-${BROWSER}-${name}-salon.png`, fullPage: true });

    // #388: one period on the page of a room, said under each card; its cost on the same period
    check((await page.locator('#view .periodbar [data-set=pieces]').count()) === 4, `${name} : page Pièce sans sélecteur de période`);
    const uncounted = await page.evaluate(() =>
      [...document.querySelectorAll('#view section.card')].filter((c) => c.id !== 'piece-now' && !/Pour aller plus loin/.test(c.textContent) && !c.querySelector('.counted')).map((c) => c.querySelector('h2')?.textContent ?? c.id),
    );
    check(!uncounted.length, `${name} : cartes sans « Compté : » (${uncounted.join(', ')})`);
    check(/€/.test(await page.locator('#piece-conso').innerText()), `${name} : coût absent de la carte Consommation`);
    // #152: a goal at equal climate, its way said as a challenge, kept on this device
    await page.click('#piece-goal [data-goal="10"]');
    await ready(page);
    const goal = (await page.locator('#piece-goal').innerText()).replace(/\s+/g, ' ');
    check(/(Objectif atteint\s: −\d+\s% à climat égal, pour −10\s% visés\. Bravo|[−+]\d+\s% à climat égal\s: (déjà \d+\s% du chemin vers −10\s%|la baisse reste à venir))/.test(goal), `${name} : objectif de la pièce sans progression ni encouragement (« ${goal.slice(0, 300)} »)`);
    check((await page.locator('#piece-goal .gauge').count()) === 1, `${name} : objectif sans jauge`);
    await go(page, 'pieces');
    await page.locator('#view a[data-room-link]').first().click();
    await ready(page);
    check((await page.locator('#piece-goal [aria-checked=true]').innerText()).replace(/\s+/g, ' ') === '−10 %', `${name} : objectif de la pièce oublié`);
    await page.click('#piece-goal [data-goal=""]');
    await ready(page);
    check((await page.locator('#piece-goal #goal-progress').count()) === 0, `${name} : progression encore affichée sans objectif`);
    await page.click('#view .periodbar [data-value=year]');
    await ready(page);
    check(/^Année \d{4}, du 1er janv\./.test(await page.locator('#view .periodbar .scope').innerText()), `${name} : la période « Année » ne s'applique pas à la page Pièce`);
    check(/vs \d{4} à date/.test(await page.locator('#piece-cost').innerText()), `${name} : coût de l'année sans comparaison à date`);
    check(/Année \d{4}/.test(await page.locator('#piece-conso .counted').innerText()), `${name} : carte Consommation sur une autre période`);
    await go(page, 'pieces');
    check(/^Année \d{4}/.test(await page.locator('#view .periodbar .scope').innerText()), `${name} : Pièces ne garde pas la période choisie sur la page d'une pièce`);
    check(/Année \d{4}/.test(await page.locator('#pieces-compare .counted').innerText()), `${name} : « comparé à l'an dernier » sur une autre période que la liste`);
    await page.click('#view .periodbar [data-value=month]');
    await ready(page);

    // ---------------------------------------------------------------- a room with cold days (parents' bedroom: 18 °C asked, aired some mornings)
    if (name === 'clair') {
      await go(page, 'piece-r-ch1');
      await page.waitForSelector('#froid li', { timeout: 15000 }).catch(() => errors.push(`${name} : chambre parentale sans jour froid expliqué`));
      const cold = await page.locator('#froid').innerText();
      check(/température demandée de 18,0\s°C/.test(cold) && /\(1\d,\d\s°C\)\s:/.test(cold), `${name} : jours froids de la chambre parentale mal expliqués (« ${cold.slice(0, 200)} »)`);
      await page.screenshot({ path: `${OUT}/piece-${BROWSER}-${name}-chambre.png`, fullPage: true });

      // #467: the « Grenier » module sits in the parents' bedroom and follows its probe: proposed,
      // then linked, its reading becomes the room's
      progress(`${name} : module à lier`);
      const offer = await page.locator('#piece-link').innerText().catch(() => '');
      check(/Lier ce module à la pièce/.test(offer) && /«\s?Grenier\s?»/.test(offer) && /1,\d\s°C au-dessus/.test(offer), `${name} : liaison du module « Grenier » non proposée (« ${offer.slice(0, 200)} »)`);
      check(/Mesurée \(sonde du radiateur\)/.test(await page.locator('#piece-temp').innerText()), `${name} : chambre parentale déjà sur la station avant la liaison`);
      await audit(page, `${name}/piece-liaison`);
      await page.click('[data-piece=link-module]');
      await ready(page);
      check((await page.locator('#piece-link').count()) === 0, `${name} : liaison encore proposée une fois le module lié`);
      check(/Mesurée \(station\)/.test(await page.locator('#piece-temp').innerText()), `${name} : la mesure du module lié ne prime pas`);
      check(/Module «\sGrenier\s»/.test(await page.locator('#piece-air').innerText()), `${name} : air de la pièce sans le module lié`);
      // #498 (D29): the link is changed on its own sub-page of Air et confort
      check((await page.locator('#piece-air a[href="#confort-sondes"]').count()) === 1, `${name} : « changer le module lié » ne mène pas à « Radiateur et station »`);
      await go(page, 'confort-sondes');
      check((await page.locator('select[data-map-room="r-ch1"]').inputValue()) === 'm4', `${name} : liaison absente d'Air et confort`);
      check((await page.locator('select[data-map-room="r-salon"]').inputValue()) === 'm0', `${name} : la liaison a défait celle du salon`);

      // ---------------------------------------------------------------- household view: « Chambres » regroupées, never named
      progress(`${name} : vue foyer`);
      await go(page, 'parametres-affichage');
      await page.check('[data-toggle=household]');
      await ready(page);
      await go(page, 'pieces');
      const list = await page.locator('#view ul[aria-label^="Pièces chauffées"]').innerText();
      check(/Chambres/.test(list) && /regroupées/.test(list) && !/Chambre parentale/.test(list), `${name} : vue foyer non respectée dans la liste (« ${list.replace(/\s+/g, ' ').slice(0, 200)} »)`);
      await go(page, 'piece-__bedrooms__');
      await page.waitForSelector('#piece-temp-chart canvas', { timeout: 15000 }).catch(() => errors.push(`${name} : page Chambres sans température`));
      await ready(page);
      const ch = await page.locator('#view').innerText();
      check(!/Chambre parentale|Chambre enfant/.test(ch), `${name} : la page Chambres nomme une chambre`);
      check((await page.locator('[data-piece=show-air]').count()) === 1, `${name} : l'air des chambres n'est pas masqué par défaut`);
      await page.click('[data-piece=show-air]');
      await page.waitForSelector('#piece-air >> text=CO₂ la nuit', { timeout: 10000 }).catch(() => errors.push(`${name} : « Afficher l'air » sans effet`));
      await audit(page, `${name}/chambres`);
      await page.screenshot({ path: `${OUT}/piece-${BROWSER}-${name}-chambres.png`, fullPage: true });
      await go(page, 'parametres-affichage');
      await page.uncheck('[data-toggle=household]');
      await ready(page);
    }
    if (name === 'sombre') {
      // #467: « Ne pas lier » : the proposal is not made again for this pair on this device
      await go(page, 'piece-r-ch1');
      await page.click('[data-piece=decline-module]');
      await ready(page);
      check((await page.locator('#piece-link').count()) === 0, `${name} : « Ne pas lier » sans effet`);
      check(/Mesurée \(sonde du radiateur\)/.test(await page.locator('#piece-temp').innerText()), `${name} : « Ne pas lier » a lié le module`);
      await go(page, 'pieces');
      await go(page, 'piece-r-ch1');
      check((await page.locator('#piece-link').count()) === 0, `${name} : liaison proposée de nouveau après « Ne pas lier »`);
    }
    await ctx.close();
  }

  // #1147: without the half hours, « Maintenant » gives the mean of the last day, in good French
  {
    progress('sans relevés de la demi-heure');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route('**/demo/*room30*', (r) => r.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${BROWSER} sans demi-heure: ${e.message}`));
    await page.goto(base);
    await page.click('#demo');
    await ready(page);
    await page.evaluate(() => (location.hash = '#piece-r-ch1'));
    await page.waitForSelector('#view[data-page="piece-r-ch1"][data-ready] #piece-now .card-sub', { state: 'attached', timeout: 30000 });
    const when = await page.locator('#piece-now .card-sub').innerText();
    check(/^Dernière moyenne du \S/.test(when), `#1147 : « ${when} »`);
    await ctx.close();
  }
  await browser.close();
} catch (err) {
  errors.push(`${BROWSER}: ${err}`);
} finally {
  stop();
}
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`Pièce : OK (captures dans ${OUT})`);
