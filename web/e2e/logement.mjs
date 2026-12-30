// #462: the forms of ⚙ Mon logement keep what is typed.
// - « Localisation et toits »: the form as typed survives a change of tab, a visit to ⚙ Sources
//   de données and a reload (an encrypted draft on this device, never in clear); « Annuler » and
//   « Appliquer » / « Enregistrer pour le foyer » drop it; the coordinates are shown only while
//   editing.
// - « Poêle à bois »: the folds « Noter un achat de bois » and « Hypothèses » stay open after an
//   action, and the efficiency applies when its field is left, before the first purchase too; a
//   purchase without its price is refused, and what is refused stays in the fields (#1169).
// - « Surfaces »: a value typed does not redraw the grid; the focus goes on to the next field.
// - ⚙ Objectifs, « Alerte froid prolongé » (#599): choosing in a list keeps it where it was on
//   screen (the card is drawn again around it; WebKit sent the page up), and keeps the focus.
// - the network coming back in the middle of a typing (#1168) does not redraw the form, nor once the
//   field is left while the form is not saved (#1190).
// - ⚙ Foyer, « Mode locataire » (#1167): a lease date typed digit by digit is the one saved; left
//   incomplete or the wrong way round, it goes back and the card says why.
// - Outils › Absences (#1171): two days the wrong way round, or one missing, are said and not noted.
// - « Télécharger une sauvegarde chiffrée » pressed twice (#1172): one file, and the button says its label again.
// - « Emporter mes saisies » (#1194), on a real home (made-up data): typed on A, exported, taken back on an empty B, then on a
//   B with other data (what differs is shown and asked, cancelled, accepted, a second tab follows); a damaged file is refused.
// Run after `npm run build`: node e2e/logement.mjs (port: E2E_PORT; E2E_BROWSER=webkit|chromium).
// - two tabs of the home: an invoice typed in one shows in the other, and is not erased by the next one typed there,
//   a form begun before included; the lock delay chosen in one is followed by the other at once.
// - ⚙ Mon contrat, « Heures creuses » (#1190): a range refused stays in the form, another page seen meanwhile.
// Captures in e2e/screenshots/logement-*.png.
import { chromium, webkit } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { goto, openData, openDemo, ready, seriousAxe, serveFixtureAsData, settled, startPreview, frames, turn } from './lib.mjs';
import { capturesOut } from './captures.mjs';

const BROWSER = process.env.E2E_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4197));
const errors = [];
const check = (ok, msg) => ok || errors.push(`${BROWSER}: ${msg}`);
const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();
const SHORT = { timeout: 5000 };
// fictive values, recognisable in the storage if they were ever kept in clear
const TYPED = { commune: 'Villefictive-sur-Test', lat: '44,123', lon: '3,456', roof: 'Toit du test' };

const newPage = async (options = {}) => {
  const ctx = await browser.newContext({ ...options, viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: BROWSER === 'chromium' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${BROWSER}: erreur JS ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${BROWSER}: console ${m.text()}`));
  return { ctx, page };
};
const card = (page) => page.locator('#location-card');
const value = (page, sel) => page.locator(sel).inputValue(SHORT).catch(() => null);
/** The location form, as shown now (null fields when it is closed). */
const form = async (page) => ({
  commune: await value(page, '#loc-commune'),
  lat: await value(page, '#loc-lat'),
  lon: await value(page, '#loc-lon'),
  roof: await value(page, '[data-roof="0"] [data-f="name"]'),
});
const sameAsTyped = (f) => f.commune === TYPED.commune && f.lat === TYPED.lat && f.lon === TYPED.lon && f.roof === TYPED.roof;
/** Reload the app (closed by the phone): the demo key may be remembered, else the demo is reopened. */
/** One parcours: an exception stops it, not the others (each is seen red on its own). */
const part = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    errors.push(`${BROWSER} ${name}: ${e.message ?? e}`);
  }
};
const reopen = async (page) => {
  await ready(page); // what was just typed is written
  await page.goto('about:blank');
  await page.goto(`${base}#parametres-logement`);
  const demo = page.getByRole('button', { name: /données de démonstration/ });
  await Promise.race([demo.waitFor({ timeout: 60000 }), page.waitForSelector('header.top', { timeout: 60000 })]);
  if (await demo.isVisible().catch(() => false)) await demo.click();
  await page.waitForSelector('header.top', { timeout: 60000 });
  await card(page).locator('h2').waitFor({ state: 'attached', timeout: 15000 });
  await ready(page);
};

try {
  // ------------------------------------------------------------ Localisation et toits
  await part('localisation', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    await page.locator('#loc-edit').click();
    await page.locator('#loc-commune').fill(TYPED.commune);
    await page.locator('#loc-lat').fill(TYPED.lat);
    await page.locator('#loc-lon').fill(TYPED.lon);
    await page.locator('[data-roof="0"] [data-f="name"]').fill(TYPED.roof);
    await page.locator('#loc-precision').selectOption('3');
    await card(page).screenshot({ path: `${OUT}/logement-${BROWSER}-localisation.png` });
    // another tab, then ⚙ Sources de données (where the token is connected), then back
    await goto(page, 'accueil');
    await goto(page, 'parametres-sources');
    await goto(page, 'parametres-logement');
    await card(page).locator('h2').waitFor({ state: 'attached', timeout: 15000 });
    let f = await form(page);
    check(sameAsTyped(f), `localisation : saisie perdue après Accueil puis ⚙ Sources (${JSON.stringify(f)})`);
    check((await value(page, '#loc-precision')) === '3', 'localisation : précision choisie perdue');
    // nothing typed is kept in clear on this device
    const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`).join('\n'));
    for (const v of Object.values(TYPED)) check(!stored.includes(v), `localisation : « ${v} » en clair dans le stockage de l'appareil`);
    check(/location-draft/.test(stored), 'localisation : aucun brouillon chiffré sur l’appareil');
    // a reload (the app closed by the phone): the encrypted draft reopens the form
    await reopen(page);
    f = await form(page);
    check(sameAsTyped(f), `localisation : saisie perdue après rechargement (${JSON.stringify(f)})`);
    for (const v of await seriousAxe(page)) errors.push(`${BROWSER} localisation : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    // « Annuler » drops it: closed, coordinates hidden, and not back after a reload
    await page.locator('#loc-cancel').click();
    await frames(page);
    check((await page.locator('#loc-lat').count()) === 0, 'localisation : formulaire encore ouvert après Annuler');
    check(!(await card(page).innerText()).includes(TYPED.lat), 'localisation : coordonnées affichées hors édition');
    await reopen(page);
    check((await page.locator('#loc-lat').count()) === 0 && (await page.locator('#loc-edit').count()) === 1, 'localisation : brouillon revenu après Annuler');
    // typed again, then applied (demo; « Enregistrer pour le foyer » outside it): dropped too
    await page.locator('#loc-edit').click();
    await page.locator('#loc-commune').fill(TYPED.commune);
    await page.locator('#loc-lat').fill('44,5');
    await page.locator('#loc-lon').fill('3,5');
    await page.locator('#loc-save').click();
    await frames(page);
    check((await page.locator('#loc-lat').count()) === 0, 'localisation : formulaire encore ouvert après Appliquer');
    check((await card(page).innerText()).includes(TYPED.commune), 'localisation : localisation appliquée absente du résumé');
    await reopen(page);
    check((await page.locator('#loc-lat').count()) === 0, 'localisation : brouillon revenu après Appliquer');
    await ctx.close();
  });

  // ------------------------------------------------------------ Poêle à bois
  await part('bois', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    const wood = page.locator('#wood-card');
    await wood.waitFor({ state: 'attached', timeout: 15000 });
    // no purchase at all: the demo's are removed (the bug was before the first purchase)
    for (let i = 0; i < 10 && (await page.locator('[data-wood-remove]').count()) > 0; i++) {
      const b = page.locator('[data-wood-remove]').first();
      await b.evaluate((el) => el.closest('details')?.setAttribute('open', ''));
      await b.click();
      await ready(page);
    }
    const json = async () => JSON.parse(await page.locator('#wood-card .sim-json').innerText());
    check((await json()).purchases.length === 0, 'bois : achats de la démo non retirés');
    // efficiency typed and left: applied, the fold stays open
    await page.locator('#wood-card details:has(#wood-eff) > summary').click();
    await page.locator('#wood-eff').fill('85');
    await page.locator('#wood-eff').press('Tab');
    await ready(page);
    await page.waitForFunction(() => /"efficiency":85/.test(document.querySelector('#wood-card .sim-json')?.textContent ?? ''), null, SHORT).catch(() => {});
    check((await json()).efficiency === 85, `bois : rendement non appliqué à la sortie du champ (${JSON.stringify(await json())})`);
    check(await page.locator('#wood-card details:has(#wood-eff)').evaluate((d) => d.open).catch(() => false), 'bois : « Hypothèses » replié après la saisie');
    // two purchases in a row: « Noter l'achat » stays under the finger, the fold open
    const fold = page.locator('#wood-new');
    if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click();
    for (const price of ['120', '130']) {
      await page.locator('#wood-price').fill(price, SHORT).catch(() => errors.push(`${BROWSER}: bois : champ « Prix » caché (volet replié) avant l'achat à ${price} €`));
      // a tap as on the owner's phone (Safari): the field loses the focus and the button does not
      // take it, so no focus restored by the app reopens the fold behind the test's back
      const tapped = await page.evaluate(() => {
        const b = document.getElementById('wood-add');
        if (!b || !b.checkVisibility()) return false;
        document.activeElement?.blur();
        b.click();
        return true;
      });
      if (!tapped) errors.push(`${BROWSER}: bois : « Noter l’achat » caché (volet replié) pour l'achat à ${price} €`);
      await frames(page);
      await ready(page);
      check(await fold.evaluate((d) => d.open).catch(() => false), `bois : « Noter un achat de bois » replié après l'achat à ${price} €`);
    }
    const w = await json();
    check(w.purchases.length === 2, `bois : ${w.purchases.length} achat(s) noté(s) au lieu de 2`);
    check(w.efficiency === 85, `bois : rendement perdu au premier achat (${JSON.stringify(w)})`);
    check(await page.locator('#wood-card details:has(#wood-eff)').evaluate((d) => d.open).catch(() => false), 'bois : « Hypothèses » replié après un achat');
    await wood.screenshot({ path: `${OUT}/logement-${BROWSER}-bois.png` });
    await ctx.close();
  });

  // ------------------------------------------------------------ Saisies refusées (#1169)
  await part('refus', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    const wood = async () => JSON.parse(await page.locator('#wood-card .sim-json').innerText());
    const said = () => page.locator('#wood-card [role=status]').innerText(SHORT).catch(() => '');
    const fields = async () => `${await value(page, '#wood-steres')}|${await value(page, '#wood-species')}|${await value(page, '#wood-moisture')}|${await value(page, '#wood-price')}`;
    const n = (await wood()).purchases.length;
    await page.locator('#wood-new').evaluate((d) => (d.open = true));
    await page.locator('#wood-steres').fill('7');
    await page.locator('#wood-species').selectOption('resineux');
    await page.locator('#wood-moisture').fill('25');
    await page.locator('#wood-add').click();
    await settled(page);
    check((await wood()).purchases.length === n && /prix payé/.test(await said()), `#1169 : achat sans prix, ${(await wood()).purchases.length - n} noté(s), « ${await said()} »`);
    check((await fields()) === '7|resineux|25|', `#1169 : achat refusé, le formulaire montre ${await fields()}`);
    await page.locator('#wood-moisture').fill('70');
    await page.locator('#wood-price').fill('480');
    await page.locator('#wood-add').click();
    await settled(page);
    check((await wood()).purchases.length === n && /humidité/.test(await said()) && (await fields()) === '7|resineux|70|480', `#1169 : humidité refusée, le formulaire montre ${await fields()} (« ${await said()} »)`);
    // 0 typed is a price: wood of one's own
    await page.locator('#wood-moisture').fill('25');
    await page.locator('#wood-price').fill('0');
    await page.locator('#wood-add').click();
    await page.waitForFunction((n) => JSON.parse(document.querySelector('#wood-card .sim-json')?.textContent ?? '{}').purchases?.length === n, n + 1, SHORT).catch(() => {});
    await settled(page);
    check((await wood()).purchases.some((p) => p.steres === 7 && p.price === 0), `#1169 : 0 € tapé refusé (« ${await said()} »)`);
    // the reading of the wood burnt
    await page.locator('#wood-burnt').evaluate((d) => (d.open = true));
    await page.locator('#wood-burnt-kind').selectOption('left');
    await page.locator('#wood-burnt-value').fill('500');
    await page.locator('#wood-burn').click();
    await settled(page);
    const burnt = `${await value(page, '#wood-burnt-kind')}|${await value(page, '#wood-burnt-value')}`;
    check(!(await wood()).burnt && /Relevé non noté/.test(await said()) && burnt === 'left|500', `#1169 : relevé refusé, le formulaire montre ${burnt} (« ${await said()} »)`);
    // a radiator switched off, without its day
    await page.locator('#stop-reason').selectOption({ index: 1 });
    const reason = await value(page, '#stop-reason');
    await page.locator('#stop-label').fill('poêle du test');
    await page.locator('#stop-from').fill('');
    await page.locator('#stop-add').click();
    await settled(page);
    const stop_ = `${await value(page, '#stop-reason')}|${await value(page, '#stop-label')}`;
    check(/jour de l’arrêt/.test(await page.locator('#stopped-card [role=status]').innerText(SHORT).catch(() => '')) && stop_ === `${reason}|poêle du test`, `#1169 : radiateur arrêté refusé, le formulaire montre ${stop_}`);
    await ctx.close();
  });

  // ------------------------------------------------------------ Bois réellement brûlé (#465)
  await part('bois brûlé', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    await page.locator('#wood-card').waitFor({ state: 'attached', timeout: 15000 });
    await ready(page);
    const line = (y) => page.locator(`#wood-card [data-wood-season="${y}"]`).innerText();
    // the demo notes no reading: each season burns all it has, and says it is an assumption
    check(/tout brûlé \(supposé\)/.test(await line(2025)), `bois brûlé : hypothèse non dite (« ${await line(2025)} »)`);
    await page.locator('#wood-burnt > summary').click();
    await page.locator('#wood-burnt-season').selectOption('2025');
    await page.locator('#wood-burnt-kind').selectOption('left');
    await page.locator('#wood-burnt-value').fill('0.25');
    await page.locator('#wood-burn').click();
    await page.waitForFunction(() => /"burnt"/.test(document.querySelector('#wood-card .sim-json')?.textContent ?? ''), null, SHORT).catch(() => {});
    await ready(page);
    const w = JSON.parse(await page.locator('#wood-card .sim-json').innerText());
    check(JSON.stringify(w.burnt) === '[{"season":2025,"left":0.25}]', `bois brûlé : relevé non noté (${JSON.stringify(w.burnt)})`);
    check(/\(stock relevé au printemps\) · reste 0,25 stère/.test(await line(2025)), `bois brûlé : 2025–2026 sans son reste (« ${await line(2025)} »)`);
    check(/^0,25 stère reporté/.test(await line(2026)), `bois brûlé : stock non reporté en 2026–2027 (« ${await line(2026)} »)`);
    check(await page.locator('#wood-burnt').evaluate((d) => d.open).catch(() => false), 'bois brûlé : volet replié après le relevé');
    await page.locator('#wood-card').screenshot({ path: `${OUT}/logement-${BROWSER}-bois-brule.png` });
    await page.locator('[data-wood-unburn="2025"]').click();
    await ready(page);
    check(!/"burnt"/.test(await page.locator('#wood-card .sim-json').innerText()), 'bois brûlé : relevé non retiré');
    await ctx.close();
  });

  // ------------------------------------------------------------ Surfaces
  await part('surfaces', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    await page.locator('#works-card [data-works-surface]').first().waitFor({ state: 'attached', timeout: 15000 });
    await page.locator('#works-surfaces > summary').click();
    const inputs = page.locator('[data-works-surface]:not([disabled])');
    check((await inputs.count()) >= 2, 'surfaces : moins de deux champs à saisir');
    await page.evaluate(() => (window.__grid = document.querySelector('#works-surfaces .works-surfaces')));
    await inputs.nth(0).click();
    await page.keyboard.type('12');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => /m²/.test(document.querySelector('#works-surfaces > summary')?.textContent ?? ''), null, SHORT).catch(() => {});
    await frames(page);
    check(/12\sm²/.test(await page.locator('#works-surfaces > summary').innerText()), 'surfaces : valeur non prise en compte');
    check(await page.evaluate(() => window.__grid === document.querySelector('#works-surfaces .works-surfaces')), 'surfaces : la grille est reconstruite à la saisie');
    check(await inputs.nth(1).evaluate((el) => el === document.activeElement), 'surfaces : le focus ne passe pas au champ suivant');
    check(await page.locator('#works-surfaces').evaluate((d) => d.open), 'surfaces : volet replié après la saisie');
    // typing in the next field goes on where the caret is
    await page.keyboard.type('9');
    await page.keyboard.press('Tab');
    await frames(page);
    check((await inputs.nth(1).inputValue()) === '9', `surfaces : seconde valeur perdue (« ${await inputs.nth(1).inputValue()} »)`);
    await page.locator('#works-card').screenshot({ path: `${OUT}/logement-${BROWSER}-surfaces.png` });
    await ctx.close();
  });

  // ------------------------------------------------------------ ⚙ Objectifs : Alerte froid prolongé
  // #599: the card draws itself again around the list chosen from; WebKit sent the page ~900 px up
  await part('alerte froid', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-objectifs');
    await page.locator('#cold-card #cold-threshold').waitFor({ state: 'attached', timeout: 15000 });
    for (const [sel, v] of [['#cold-threshold', '10'], ['#cold-days', '2']]) {
      const list = page.locator(`#cold-card ${sel}`);
      await list.scrollIntoViewIfNeeded();
      const was = await list.evaluate((e) => ({ y: window.scrollY, top: e.getBoundingClientRect().top }));
      await list.focus();
      await list.selectOption(v);
      await frames(page);
      await ready(page);
      const now = await page.locator(`#cold-card ${sel}`).evaluate((e) => ({ y: window.scrollY, top: e.getBoundingClientRect().top, focused: e === document.activeElement, value: e.value }));
      check(was.y > 100, `alerte froid ${sel} : la liste n'est pas assez bas pour voir un saut (${Math.round(was.y)} px)`);
      check(Math.abs(now.top - was.top) <= 2, `alerte froid ${sel} : la liste a bougé à l'écran (${Math.round(was.top)} → ${Math.round(now.top)} px, défilement ${Math.round(was.y)} → ${Math.round(now.y)} px)`);
      check(now.focused && now.value === v, `alerte froid ${sel} : focus perdu ou choix non gardé`);
    }
    await ctx.close();
  });

  // ------------------------------------------------------------ Tableau électrique (#1054)
  await part('tableau', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    const panel = page.locator('#panel-card');
    await panel.locator('#panel-cut').waitFor(SHORT);
    check(/Aucune pièce/.test(await panel.locator('#panel-cut').innerText()), 'tableau de la démo : une pièce déjà coupée');
    // the demo house: the 4th radiator circuit of the first row supplies « Chambre enfant », silent since 5 nov.
    await panel.locator('#pn-0-0-summary').click();
    check((await value(page, '#pn-0-0-3-room')) === 'r-ch2', 'tableau de la démo : circuit de la chambre enfant introuvable');
    await page.locator('#pn-0-0-3-off').check();
    await panel.locator('#panel-cut b').waitFor(SHORT);
    check(/Chambre enfant/.test(await panel.locator('#panel-cut b').innerText()), 'tableau : la pièce coupée n’est pas nommée');
    check(await page.locator('#pn-0-0-3-off').evaluate((el) => el === document.activeElement), 'tableau : le focus quitte la case cochée');
    // #349: what measures each circuit, and the share of the meter, in the fold of the same card
    const cov = panel.locator('#panel-coverage');
    await cov.locator('summary').click();
    await ready(page);
    const said = await cov.innerText();
    check(/Couverture de mesure\s:\s\d+ circuits mesurés sur \d+/.test(said), 'couverture : compte des circuits absent');
    check(/Radiateur salon · 16 A · Intuis, Salon/.test(said), 'couverture : le radiateur du salon non dit mesuré');
    check(said.indexOf('Plaques · 32 A') < said.indexOf('Réserve · 16 A') && said.includes('Plaques · 32 A'), 'couverture : non mesurés mal classés');
    check(/font \d+\s% de la consommation du compteur/.test(said) && /Jours comptés\s:\s\d+ sur les \d+ du /.test(said), `couverture : part du compteur ou jours non dits (${said.match(/Part de[^\n]*/)?.[0] ?? ''})`);
    check((await page.locator('[data-pn-row="0-0"]').getAttribute('open')) !== null, 'tableau : la rangée se referme');
    for (const v of await seriousAxe(page)) errors.push(`${BROWSER} tableau : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    await panel.screenshot({ path: `${OUT}/logement-${BROWSER}-tableau.png` });
    check(await page.evaluate(() => !document.documentElement.innerHTML.includes('undefined') && !Object.values(localStorage).some((v) => v.includes('Radiateur chambre enfant'))), 'tableau : un nom de circuit en clair dans le stockage');
    check(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'tableau : déborde à 360 px');
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await frames(page);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= 360), 'tableau : déborde à 360 px, texte à 200 %, rangée ouverte');
    await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    // the room says why it is silent, without an alert; the draft survives a reload
    await goto(page, 'piece-r-ch2');
    await page.getByText(/coupée au tableau depuis le/).first().waitFor(SHORT);
    check(!/hors ligne/i.test(await page.locator('#view').innerText()), 'pièce coupée : encore dite « hors ligne »');
    await goto(page, 'accueil');
    check(!/Chambre enfant hors ligne/.test(await page.locator('#view').innerText()), 'accueil : pièce coupée encore dite « hors ligne »');
    await reopen(page);
    await page.locator('#panel-cut b').waitFor(SHORT);
    await page.locator('#panel-reset').click();
    await page.locator('#panel-cut').getByText(/Aucune pièce/).waitFor(SHORT);
    await goto(page, 'piece-r-ch2');
    await page.getByText(/hors ligne depuis le/).first().waitFor(SHORT); // the witness
    await ctx.close();
  });

  // ------------------------------------------------------------ Tableau électrique : focus au clavier
  await part('tableau, clavier', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-logement');
    await page.locator('#panel-cut').waitFor(SHORT);
    await page.locator('#pn-0-0-summary').click();
    // Enter on the button: the focus must not fall on <body>, whatever becomes of the button
    const enter = async (sel, what) => {
      await page.locator(sel).focus();
      await page.keyboard.press('Enter');
      await frames(page);
      await ready(page);
      const on = await page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? document.activeElement.id : null));
      check(on !== null, `tableau, ${what} : le focus tombe sur la page`);
      return on;
    };
    const last = (await page.locator('[data-pn-row="0-0"] [data-pn-remove]').count()) - 1;
    await enter(`#pn-0-0-${last}-remove`, 'dernier disjoncteur retiré');
    // up to the limit: the button that adds turns disabled
    for (let i = 0; i < 6 && !(await page.locator('#pn-0-row').isDisabled()); i++) await enter('#pn-0-row', 'rangée ajoutée');
    for (let i = 0; i < 2 && !(await page.locator('#panel-add-board').isDisabled()); i++) await enter('#panel-add-board', 'tableau ajouté');
    check((await page.locator('#panel-add-board').isDisabled()) && (await page.locator('#pn-0-row').isDisabled()), 'tableau : limites non atteintes, le cas « bouton grisé » n’est pas éprouvé');
    await enter('#panel-drop-board', 'tableau retiré');
    await enter('#panel-drop-board', 'dernier tableau ajouté retiré'); // the button goes with it
    await page.locator('#pn-0-0-summary').evaluate((e) => (e.parentElement.open = true));
    await enter('#pn-0-0-drop', 'rangée retirée');
    await enter('#panel-reset', 'retour au tableau du foyer');
    // emptied row by row until nothing is left to drop
    while ((await page.locator('[data-pn-drop]').count()) > 0) {
      await page.locator('[data-pn-row]').first().evaluate((e) => (e.open = true));
      await enter('[data-pn-drop] >> nth=0', 'rangées retirées');
    }
    if ((await page.locator('#panel-start').count()) > 0) await enter('#panel-start', 'saisie commencée');
    await ctx.close();
  });

  // ------------------------------------------------------------ ⚙ Foyer : dates du bail (#1167)
  await part('bail', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-foyer');
    await page.locator('#tenant-on').check();
    await settled(page);
    const lease = () => page.evaluate(() => JSON.parse(localStorage.getItem('intuis-history:tenant:demo')));
    const why = () => page.locator('#tenant-refused').innerText(SHORT).catch(() => '');
    const shown = async () => `${await value(page, '#tenant-from')} → ${await value(page, '#tenant-to')}`;
    const set = async (sel, v) => {
      await page.locator(sel).fill(v);
      await page.locator(sel).blur();
      await settled(page);
    };
    await set('#tenant-from', '2024-07-01');
    await set('#tenant-to', '2025-06-30');
    check((await shown()) === '2024-07-01 → 2025-06-30' && !(await why()), `bail : dates non gardées (${await shown()}, « ${await why()} »)`);
    for (const [sel, v, said] of [['#tenant-to', '2023-03-10', /^Fin du bail au 10 mars 2023, avant son début/], ['#tenant-from', '2025-12-01', /^Début du bail au .* décembre 2025, après sa fin/]]) {
      await set(sel, v);
      const l = await lease();
      check(l.leaseFrom === '2024-07-01' && l.leaseTo === '2025-06-30' && said.test(await why()), `#1167 : bail à l'envers (${sel} ${v}) : ${JSON.stringify(l)}, « ${await why()} »`);
      check((await shown()) === '2024-07-01 → 2025-06-30', `#1167 : bail à l'envers, le champ montre ${await shown()}`);
    }
    // emptied, the end is removed (the lease still runs)
    await set('#tenant-to', '');
    check((await lease()).leaseTo === null && !(await why()), `bail : fin vidée encore gardée (${JSON.stringify(await lease())}, « ${await why()} »)`);
    // WebKit on Linux takes no digit in a date field (see #981 in features.mjs)
    if (BROWSER === 'chromium') {
      const type = async (sel, digits) => {
        await page.locator(sel).focus();
        for (const d of digits) {
          await page.keyboard.press(d);
          await turn(page); // typed slowly: what a digit starts has run before the next one
        }
      };
      await type('#tenant-from', '11152023'); // the browser of the test types month first
      await page.locator('#tenant-from').blur();
      await settled(page);
      check((await lease()).leaseFrom === '2023-11-15', `#1167 : 15/11/2023 tapé chiffre à chiffre devient ${(await lease()).leaseFrom}`);
      // closed in the middle of the typing, the device keeps the date of before
      await type('#tenant-from', '120502');
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      check((await lease()).leaseFrom === '2023-11-15', `#1167 : fermée en pleine frappe, l'appli garde ${(await lease()).leaseFrom}`);
      // left by another field of the form: back to the date of before, and it is said
      await page.locator('#tenant-price').click();
      await settled(page);
      check((await lease()).leaseFrom === '2023-11-15' && /reste au 15 novembre 2023/.test(await why()), `#1167 : date incomplète, ${JSON.stringify(await lease())}, « ${await why()} »`);
      check((await page.evaluate(() => document.activeElement?.id)) === 'tenant-price', '#1167 : le champ touché après une date incomplète perd le focus');
    }
    await ctx.close();
  });

  // ------------------------------------------------------------ le réseau revient pendant une saisie (#1168)
  await part('réseau', async () => {
    const { ctx, page } = await newPage({ serviceWorkers: 'block' }); // it would answer before the route
    // a document that failed: it is asked again, and the page drawn, once the network is back
    let cut = true;
    let asked = 0;
    await page.route('**/solar.enc.json', (r) => {
      asked++;
      return cut ? r.fulfill({ status: 503 }) : r.continue();
    });
    await openDemo(page, base, null, 'parametres-logement');
    await page.locator('#wood-new').evaluate((d) => (d.open = true));
    await page.locator('#wood-steres').fill('7');
    await page.locator('#wood-price').click();
    await page.keyboard.type('48');
    cut = false;
    asked = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await settled(page);
    await page.keyboard.type('0');
    check((await value(page, '#wood-steres')) === '7' && (await value(page, '#wood-price')) === '480', `#1168 : le réseau revient, la saisie devient ${await value(page, '#wood-steres')} stère(s) à « ${await value(page, '#wood-price')} » €`);
    // #1190: the field left, the form is still not saved: nothing of it is lost
    await page.locator('#wood-species').selectOption({ index: 1 });
    const species = await value(page, '#wood-species');
    await page.locator('#wood-species').blur();
    await settled(page);
    const kept = [await value(page, '#wood-steres'), await value(page, '#wood-price'), await value(page, '#wood-species')].join();
    check(kept === `7,480,${species}` && asked === 0, `#1190 : champ quitté, achat non noté, il reste « ${kept} »`);
    await page.locator('#wood-add').click();
    await page.waitForFunction(() => document.querySelector('#wood-steres')?.value !== '7', null, SHORT).catch(() => {});
    await settled(page);
    check(asked > 0, '#1168 : achat noté, le document manquant n’est pas redemandé');
    // #1165: a failure the network never announced is tried again on coming back to the app
    cut = true;
    await page.reload();
    await openDemo(page, base, null, 'parametres-logement');
    cut = false;
    asked = 0;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await settled(page);
    check(asked > 0, '#1165 : retour dans l’application, le document en échec n’est pas redemandé');
    // a simulator keeps each value typed: once the field is left, the missing document is asked again
    cut = true;
    await page.reload();
    await openDemo(page, base, null, 'outils-solaire');
    await page.locator('#solar-form input').first().press('ArrowUp');
    await page.locator('#solar-form input').first().blur();
    cut = false;
    asked = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await settled(page);
    check(asked > 0, '#1190 : simulateur touché, le document en échec n’est plus redemandé');
    for (let i = errors.length - 1; i >= 0; i--) if (/console .*503/.test(errors[i])) errors.splice(i, 1); // the failure asked for
    await ctx.close();
  });

  // ------------------------------------------------------------ Outils › Absences : dates à l'envers (#1171)
  await part('absences', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'outils-absences');
    const list = page.locator('.absence-list li');
    await page.locator('#abs-add').waitFor(SHORT);
    const added = () => list.filter({ hasText: 'ajoutée' }).allInnerTexts();
    const add = async (from, to) => {
      await page.locator('#abs-from').fill(from);
      await page.locator('#abs-to').fill(to);
      await page.locator('#abs-add').click();
      await settled(page);
    };
    for (const [from, to, said] of [['2026-03-20', '2026-03-10', /dernier jour \(.*10 mars 2026\) est avant le premier/], ['', '2026-03-10', /premier et le dernier jour/]]) {
      await add(from, to);
      const why = await page.locator('#abs-refused').innerText(SHORT).catch(() => '');
      check(said.test(why) && (await added()).length === 0, `#1171 : absence du « ${from} » au « ${to} » : « ${why} », notée : ${await added()}`);
      check((await value(page, '#abs-from')) === from && (await value(page, '#abs-to')) === to, `#1171 : la saisie refusée est perdue (${await value(page, '#abs-from')} → ${await value(page, '#abs-to')})`);
    }
    for (const v of await seriousAxe(page)) errors.push(`${BROWSER} absences : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    await add('2026-03-20', '2026-03-20');
    await list.filter({ hasText: 'ajoutée' }).first().waitFor(SHORT).catch(() => {});
    check(/\b1 jour, ajoutée/.test((await added()).join()) && !/\b1 jours/.test((await added()).join()) && !(await page.locator('#abs-refused').innerText()), `#1171 : absence d'un jour : ${await added()}`);
    await ctx.close();
  });

  // ------------------------------------------------------------ Sauvegarde chiffrée : deux touches (#1172)
  await part('sauvegarde', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'outils-exports');
    const button = page.locator('#backup');
    const label = await button.innerText();
    let files = 0;
    page.on('download', () => files++);
    await button.evaluate((b) => (b.click(), b.click()));
    await page.waitForFunction(() => /téléchargée|impossible/.test(document.getElementById('backup').textContent), null, { timeout: 30000 });
    await button.evaluate((b) => b.click()); // while it still says the result
    // the label comes back by itself (after 4 s), and the button acts again
    await page.waitForFunction((l) => document.getElementById('backup').innerText === l, label, { timeout: 10000 }).catch(() => {});
    check((await button.innerText()) === label && files === 1, `#1172 : deux touches, ${files} sauvegarde(s), le bouton dit « ${await button.innerText()} »`);
    check((await button.getAttribute('aria-disabled')) === null, '#1172 : le bouton reste inactif');
    await ctx.close();
  });

  // ------------------------------------------------------------ Emporter mes saisies (#1194)
  await part('emporter ses saisies', async () => {
    /** A device with the real home open (demo folder served as data/, passphrase « demo »), its first launch done. */
    const device = async () => {
      const { ctx, page } = await newPage({ acceptDownloads: true, serviceWorkers: 'block' }); // it would answer before the route, in the second tab
      await serveFixtureAsData(ctx, base, fileURLToPath(new URL('../dist/demo', import.meta.url)));
      await ctx.addInitScript(() => localStorage.getItem('intuis-history:onboarding') ?? localStorage.setItem('intuis-history:onboarding', '{"done":true,"tip":false}'));
      await openData(page, base, 'demo', 'outils-facture');
      return { ctx, page };
    };
    const bills = (p) => p.locator('#invoice-card .absence-list li');
    const type = async (p, amounts, budget) => {
      await goto(p, 'outils-facture');
      for (const [i, amount] of amounts.entries()) {
        await p.fill('#inv-from', `2026-0${2 * i + 1}-01`);
        await p.fill('#inv-to', `2026-0${2 * i + 2}-28`);
        await p.fill('#inv-amount', amount);
        await p.click('#inv-add');
        await bills(p).nth(i).waitFor(SHORT);
      }
      await goto(p, 'parametres-objectifs');
      await p.fill('#budget-input', budget);
      await p.locator('#budget-input').press('Tab');
      await settled(p);
    };
    const state = async (p) => {
      await goto(p, 'parametres-objectifs');
      const budget = await value(p, '#budget-input');
      await goto(p, 'outils-facture');
      await p.locator('#inv-add').waitFor(SHORT);
      return `${(await bills(p).allInnerTexts()).map((t) => /[\d\s]+,\d\d\s€/.exec(t)?.[0].trim()).sort().join(' + ')} ; ${budget}`.replace(/\s/g, ' ');
    };
    const said = (p) => p.locator('#carry-msg').innerText();
    const give = async (p, file) => {
      await goto(p, 'outils-exports');
      await p.evaluate(() => document.activeElement?.blur()); // the last answer still has the focus: without this, the wait below ends before a slow browser has read the file
      await p.setInputFiles('#carry-file', file);
      await p.waitForFunction(() => document.activeElement?.id === 'carry-title' || document.activeElement?.id === 'carry-msg', null, SHORT);
    };
    const rows = async (p) => (await p.locator('#carry-diff .switch').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    const audit = async (p, where) => {
      for (const v of await seriousAxe(p)) errors.push(`${BROWSER} ${where} : axe « ${v.id} » → ${v.targets.join(' | ')}`);
    };

    const a = await device();
    await type(a.page, ['210', '340'], '1800');
    const typed = await state(a.page);
    await goto(a.page, 'outils-exports');
    check(/rien n’y est lisible sans la phrase de passe/.test(await a.page.locator('#carry-card').innerText()), '#1194 : l’écran ne dit pas que le fichier est illisible sans la phrase');
    const [dl] = await Promise.all([a.page.waitForEvent('download', { timeout: 15000 }), a.page.click('#carry-save')]);
    const name = dl.suggestedFilename();
    const buffer = readFileSync(await dl.path());
    check(/^saisies-energie-\d{4}-\d{2}-\d{2}\.json$/.test(name), `#1194 : fichier nommé ${name}`);
    check(Object.keys(JSON.parse(buffer)).join() === 'format,keyinfo,iv,ct' && Object.keys(JSON.parse(buffer).keyinfo).sort().join() === 'iter,salt', `#1194 : en clair dans le fichier : ${Object.keys(JSON.parse(buffer))}`);
    check(/Fichier téléchargé.*Factures.*Budget/s.test(await said(a.page)), `#1194 : export : « ${await said(a.page)} »`);
    const file = { name, mimeType: 'application/json', buffer };

    // B, with nothing typed: everything is absent here, already switched on
    const b = await device();
    await give(b.page, file);
    check((await rows(b.page)).every((r) => /ici : rien/.test(r)) && (await b.page.locator('#carry-diff input:not(:checked)').count()) === 0, `#1194 : appareil vierge : ${await rows(b.page)}`);
    await b.page.click('#carry-import');
    await b.page.waitForFunction(() => /reprises/.test(document.getElementById('carry-msg')?.textContent ?? ''), null, SHORT);
    check((await state(b.page)) === typed, `#1194 : B vierge montre « ${await state(b.page)} », A « ${typed} »`);
    await give(b.page, file);
    check(/Rien à reprendre/.test(await said(b.page)) && !(await b.page.locator('#carry-diff').count()), `#1194 : deuxième reprise : « ${await said(b.page)} »`);
    await b.ctx.close();

    // B, with other data: asked, cancelled, then accepted one by one, from the keyboard
    const c = await device();
    await type(c.page, ['99'], '700');
    const before = await state(c.page);
    await give(c.page, { ...file, buffer: buffer.subarray(0, buffer.length - 50) });
    check(/incomplet.*Rien n’a été changé/s.test(await said(c.page)), `#1194 : fichier tronqué : « ${await said(c.page)} »`);
    await give(c.page, file);
    const asked = await rows(c.page);
    check(asked.some((r) => /^Factures ici : 1 facture · dans le fichier : 2 factures$/.test(r)) && asked.some((r) => /^Budget annuel/.test(r)), `#1194 : différences montrées : ${asked}`);
    check((await c.page.locator('#carry-diff input:checked').count()) === 0, '#1194 : une saisie déjà présente est remplacée d’office');
    await audit(c.page, 'emporter, différences');
    await c.page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    await frames(c.page);
    const wide = await c.page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('#carry-card *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.id || e.className || e.tagName)]);
    check(wide.length === 1 && wide[0] <= 0, `#1194 : à 360 px et 200 %, déborde : ${wide}`);
    await c.page.locator('#carry-card').screenshot({ path: `${OUT}/logement-emporter-200.png` });
    await c.page.evaluate(() => (document.documentElement.style.fontSize = ''));
    await c.page.locator('#carry-card').screenshot({ path: `${OUT}/logement-emporter.png` });
    await c.page.click('#carry-cancel');
    const cancelled = await said(c.page);
    const after = await state(c.page);
    check(/annulée/.test(cancelled) && after === before, `#1194 : après « Annuler », « ${cancelled} », ${after}, avant : ${before}`);
    // a second tab, on the bills, while the first takes the file back
    const other = await c.ctx.newPage();
    await openData(other, base, 'demo', 'outils-facture');
    await bills(other).first().waitFor(SHORT);
    await c.page.bringToFront();
    await give(c.page, file);
    await c.page.locator('[data-carry=invoices]').focus();
    await c.page.keyboard.press('Space');
    await c.page.locator('#carry-import').focus();
    await c.page.keyboard.press('Enter');
    await c.page.waitForFunction(() => /1 saisie reprise/.test(document.getElementById('carry-msg')?.textContent ?? ''), null, SHORT);
    check((await c.page.evaluate(() => document.activeElement?.id)) === 'carry-msg', '#1194 : le résultat ne prend pas le focus');
    const [bill, budget] = [typed.split(' ; ')[0], before.split(' ; ')[1]];
    check((await state(c.page)) === `${bill} ; ${budget}`, `#1194 : factures seules activées : « ${await state(c.page)} », attendu « ${bill} ; ${budget} »`);
    await other.bringToFront();
    await bills(other).nth(1).waitFor(SHORT).catch(() => errors.push('#1194 : l’autre onglet garde l’ancienne liste'));
    await other.fill('#inv-from', '2025-11-01');
    await other.fill('#inv-to', '2025-12-31');
    await other.fill('#inv-amount', '55');
    await other.click('#inv-add');
    await bills(other).nth(2).waitFor(SHORT).catch(async () => errors.push(`#1194 : une facture notée dans l’autre onglet a réécrit l’ancienne liste (${await bills(other).count()} sur 3)`));

    // a file from before a rekey: sealed here with the same passphrase and another salt. Asked, a wrong one, then the right one
    const old = await c.page.evaluate(async () => {
      const salt = btoa('sel-fictif-ancien');
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('demo'), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: new TextEncoder().encode('sel-fictif-ancien'), iterations: 600000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
      const place = { commune: 'Ville-Exemple', lat: '45,76', lon: '4,84', precision: '2', roofs: [{ name: 'Abri', azimuth: '180', tilt: '30', kwc: '3', loss: '14' }] };
      const invoice = { from: '2026-01-01', to: '2026-02-28', amount: 77, kwh: null, subscription: true, estimated: false };
      const content = { source: 'data', made: '2026-06-01', saisies: { invoices: [invoice, null, null], 'location-draft': place } };
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(content)));
      return JSON.stringify({ format: 'intuis-history-saisies/1', keyinfo: { salt, iter: 600000 }, iv: b64(iv), ct: b64(ct) });
    });
    // the form « Localisation » read once on this device, before the import: nothing in it
    await goto(c.page, 'parametres-logement');
    await c.page.locator('#loc-edit').waitFor(SHORT);
    await goto(c.page, 'outils-exports');
    await c.page.setInputFiles('#carry-file', { ...file, buffer: Buffer.from(old) });
    await c.page.locator('#carry-pass').waitFor(SHORT);
    check((await c.page.evaluate(() => document.activeElement?.id)) === 'carry-pass', '#1194 : la phrase demandée ne prend pas le focus');
    await audit(c.page, 'emporter, phrase d’alors');
    await c.page.fill('#carry-pass', 'pas-la-bonne');
    await c.page.keyboard.press('Enter');
    await c.page.waitForFunction(() => /n’ouvre pas le fichier/.test(document.getElementById('carry-msg')?.textContent ?? ''), null, SHORT);
    check((await value(c.page, '#carry-pass')) === '', '#1194 : la phrase tapée reste à l’écran');
    await c.page.fill('#carry-pass', 'demo');
    await c.page.click('#carry-unlock');
    await c.page.locator('#carry-diff').waitFor(SHORT);
    check((await rows(c.page)).some((r) => /1 sur 3, le reste est illisible/.test(r)) && /lu en partie seulement.*1 sur 3/i.test(await said(c.page)), `#1194 : deux factures illisibles sur trois : ${await rows(c.page)} ; « ${await said(c.page)} »`);
    const place = c.page.locator('[data-carry=location-draft]');
    if (!(await place.isChecked())) await place.click();
    await c.page.click('#carry-import');
    await c.page.waitForFunction(() => /1 saisie reprise/.test(document.getElementById('carry-msg')?.textContent ?? ''), null, SHORT);
    check(!(await c.page.evaluate(() => Object.values(localStorage).join())).includes('pas-la-bonne'), '#1194 : la phrase tapée est gardée');
    await goto(c.page, 'parametres-logement');
    await c.page.locator('#loc-commune').waitFor(SHORT).catch(() => errors.push('#1194 : la localisation reprise ne se montre pas'));
    check((await value(c.page, '#loc-commune')) === 'Ville-Exemple', '#1194 : la localisation reprise n’est pas celle du fichier');
    await a.ctx.close();
    await c.ctx.close();
  });

  // ------------------------------------------------------------ Deux onglets : rien de saisi dans l'un n'est effacé par l'autre
  await part('deux onglets', async () => {
    const { ctx, page } = await newPage();
    const other = await ctx.newPage();
    for (const p of [page, other]) await openDemo(p, base, null, 'outils-facture');
    const bill = async (p, from, to, during) => {
      await p.bringToFront();
      await p.fill('#inv-from', from);
      await p.fill('#inv-to', to);
      await during?.();
      await p.fill('#inv-amount', '200');
      await p.click('#inv-add');
      await p.locator('#invoice-card .absence-list li').first().waitFor(SHORT);
    };
    await bill(page, '2026-01-01', '2026-02-28');
    await other.locator('#invoice-card .absence-list li').first().waitFor(SHORT).catch(() => errors.push('deux onglets : la facture de l’un n’apparaît pas dans l’autre'));
    await bill(other, '2026-03-01', '2026-04-30');
    await page.locator('#invoice-card .absence-list li').nth(1).waitFor(SHORT).catch(async () => errors.push(`deux onglets : ${await page.locator('#invoice-card .absence-list li').count()} facture(s) sur 2`));
    // a form begun in one, its list not drawn again: the bill added meanwhile in the other stays
    await bill(other, '2025-11-01', '2025-12-31', () => bill(page, '2025-09-01', '2025-10-31'));
    for (const [name, p] of [['l’un', page], ['l’autre', other]])
      await p.locator('#invoice-card .absence-list li').nth(3).waitFor(SHORT).catch(async () => errors.push(`deux onglets, formulaire entamé : ${await p.locator('#invoice-card .absence-list li').count()} facture(s) sur 4 dans ${name}`));
    await ctx.close();
  });

  // ------------------------------------------------------------ Deux onglets : un formulaire gardé d'un bloc garde les champs tapés dans l'autre (#1190)
  await part('deux onglets, localisation et tableau', async () => {
    const { ctx, page } = await newPage();
    const other = await ctx.newPage();
    // a slow device: another tab writes, or the page is drawn again, before a change is sealed (both seen on WebKit)
    await other.addInitScript(() => {
      const seal = crypto.subtle.encrypt.bind(crypto.subtle);
      crypto.subtle.encrypt = async (...a) => (await new Promise((r) => setTimeout(r, 150)), seal(...a));
    });
    for (const p of [page, other]) {
      await openDemo(p, base, null, 'parametres-logement');
      await p.locator('#loc-edit').click();
    }
    await page.locator('#loc-commune').fill(TYPED.commune);
    await page.locator('#loc-commune').blur();
    await ready(other);
    await other.bringToFront();
    await other.locator('#loc-lat').fill(TYPED.lat);
    await other.waitForFunction((v) => document.querySelector('#loc-commune')?.value === v, TYPED.commune, SHORT).catch(async () => errors.push(`deux onglets : la commune tapée dans l’autre est perdue (${JSON.stringify(await form(other))})`));
    check((await form(other)).lat === TYPED.lat, 'deux onglets : la latitude tapée ici est perdue');
    check(await other.evaluate(() => document.activeElement?.id === 'loc-lat'), 'deux onglets : le champ en cours de saisie a perdu le focus');
    // the panel: a board named in one, another added in the other
    const boards = (p) => p.locator('#panel-card [data-pn-board]').evaluateAll((l) => l.map((x) => x.value));
    const n = (await boards(page)).length;
    await other.locator('#panel-add-board').click();
    await page.bringToFront();
    await page.locator('#panel-card [data-pn-board="0"]').fill('Garage');
    await page.locator('#panel-card [data-pn-board="0"]').blur();
    await reopen(page);
    await page.locator('#panel-card [data-pn-board]').nth(n).waitFor(SHORT).catch(() => undefined);
    const now = await boards(page);
    check(now[0] === 'Garage' && now.length === n + 1, `deux onglets : tableau électrique ${JSON.stringify(now)} pour ${n + 1} tableaux, le premier « Garage »`);
    // a breaker taken off in one; in the other, whose rows stay under the caret, the next one renamed then taken off
    const names = (p) => p.locator('[data-pn-row="0-0"] [data-pn-f="label"]').evaluateAll((l) => l.map((x) => x.value));
    await reopen(other);
    for (const p of [page, other]) await p.locator('#pn-0-0-summary').click();
    const before = await names(page);
    check(before.length >= 4, `deux onglets : ${before.length} disjoncteurs dans la première rangée, 4 attendus au moins`);
    await other.bringToFront();
    await other.locator('#pn-0-0-1-label').fill('Renommé'); // the caret holds the redraw back
    await page.bringToFront();
    await page.locator('#pn-0-0-0-remove').click();
    await ready(page);
    await other.bringToFront();
    await other.locator('#pn-0-0-2-label').focus();
    await ready(other);
    await frames(other);
    check(JSON.stringify(await names(other)) === JSON.stringify([before[0], 'Renommé', ...before.slice(2)]), `deux onglets : les rangées ont bougé sous la saisie (${JSON.stringify(await names(other))})`);
    await other.locator('#pn-0-0-1-remove').click();
    const left = JSON.stringify(before.slice(2));
    await other.waitForFunction((v) => JSON.stringify([...document.querySelectorAll('[data-pn-row="0-0"] [data-pn-f="label"]')].map((x) => x.value)) === v, left, SHORT).catch(() => undefined);
    check(JSON.stringify(await names(other)) === left, `deux onglets : retirer « Renommé » laisse ${JSON.stringify(await names(other))} au lieu de ${left}`);
    // the last breaker of the row, renamed in one, its rating changed in the other before it is drawn again: one line
    for (const p of [page, other]) {
      await reopen(p);
      const row = p.locator('[data-pn-row="0-0"]');
      if (!(await row.evaluate((d) => d.open))) await p.locator('#pn-0-0-summary').click();
    }
    const last = (await names(page)).length - 1;
    await other.bringToFront();
    await other.locator('#pn-0-0-0-label').focus(); // the caret holds the redraw back
    await page.bringToFront();
    await page.locator(`#pn-0-0-${last}-label`).fill('Dernier');
    await page.locator(`#pn-0-0-${last}-label`).blur();
    await ready(page);
    await other.bringToFront();
    await other.locator(`#pn-0-0-${last}-amps`).selectOption('32');
    const lines = (p) => p.evaluate((i) => [...document.querySelectorAll('[data-pn-row="0-0"] [data-pn-f="label"]')].slice(i).map((x) => `${x.value} ${document.getElementById(x.id.replace('label', 'amps')).value}`).join(), last);
    await other.waitForFunction((i) => document.querySelector(`#pn-0-0-${i}-label`)?.value === 'Dernier', last, SHORT).catch(() => undefined);
    check((await lines(other)) === 'Dernier 32', `deux onglets : renommé dans l’un, 32 A dans l’autre : ${await lines(other)} au lieu de « Dernier 32 »`);
    await ctx.close();
  });

  // ------------------------------------------------------------ Heures creuses : ce qui est refusé reste à l'écran, même après un changement de page (#1190)
  await part('heures creuses refusées', async () => {
    const { ctx, page } = await newPage();
    await openDemo(page, base, null, 'parametres-contrat');
    const fold = page.locator('#hc-form');
    await fold.waitFor(SHORT);
    if (!(await fold.evaluate((d) => d.open))) await fold.locator('summary').click();
    const at = (k) => page.locator('#hc-card [data-hc-row="0"]').locator(`[data-hc="${k}"]`);
    await at('from').fill('12:30');
    await at('to').fill('');
    await page.locator('#hc-save').click();
    await page.locator('#hc-msg').getByText('Plage non enregistrée').waitFor(SHORT).catch(() => errors.push('heures creuses : une plage sans fin n’est pas refusée'));
    check((await at('from').inputValue()) === '12:30', 'heures creuses : le début tapé est effacé par le refus');
    await goto(page, 'accueil');
    await goto(page, 'parametres-contrat');
    await fold.waitFor(SHORT);
    check((await at('from').inputValue()) === '12:30', 'heures creuses : la plage refusée n’est plus affichée après un changement de page');
    await at('to').fill('14:30');
    await page.locator('#hc-save').click();
    await page.locator('#hc-msg').getByText('Plages enregistrées').waitFor(SHORT).catch(() => errors.push('heures creuses : la plage complétée n’est pas enregistrée'));
    await ctx.close();
  });

  // ------------------------------------------------------------ Deux onglets : le délai de verrouillage suit même pendant une saisie
  await part('deux onglets, verrouillage', async () => {
    const { ctx, page } = await newPage();
    const other = await ctx.newPage();
    await other.clock.install();
    await openDemo(page, base, null, 'parametres-securite');
    await openDemo(other, base, null, 'outils-facture');
    await other.fill('#inv-from', '2026-01-01');
    await page.locator('[data-lock-after]').selectOption('5');
    await turn(other);
    await other.clock.fastForward('06:00'); // over the 5 minutes just chosen, under the 15 of before
    await other.locator('main.lock').waitFor(SHORT).catch(() => errors.push('deux onglets : délai de verrouillage ramené à 5 min dans l’un, l’autre (saisie entamée) reste ouvert après 6 min'));
    await ctx.close();
  });

} catch (e) {
  errors.push(`${BROWSER}: ${e.stack ?? e}`);
} finally {
  await browser.close();
  stop();
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`${BROWSER} : Mon logement, saisies gardées (localisation, bois, surfaces)`);
