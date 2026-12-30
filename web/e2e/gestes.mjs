// #808 « Mes gestes » (« #outils-gestes », D145), on the demo. Checked:
// - reached from Outils by a touch; the demo's two made-up actions are there, each with a result
//   in words (a change beyond the noise, « pas d'effet mesurable », or why there is no measure);
// - the fresh demo's Accueil announces nothing (its actions are already seen);
// - an action noted with a date in the past gets its result at once; one noted today says
//   « Résultat le <date> » and the Accueil then shows ONE line that leads back to the page;
// - an action not measured (an offer changed) says why, with a link;
// - modify: the form takes the action's values, the focus goes to the date, then back to the
//   action; remove: the focus goes to « Annuler », which brings the action back, focus on it;
// - the actions are still there after the demo is opened again (encrypted on the device);
// - « C'est fait » on a line of « Où sont les économies ? » opens the form on that kind;
// - axe clean; touch targets of 44 px; nothing sticks out at 360 px with text at 200 % (DejaVu Sans).
// Run after `npm run build`: node e2e/gestes.mjs   (port E2E_PORT)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { smallTargets } from './cibles.mjs';
import { frames, goto, openDemo, ready, seriousAxe, startPreview } from './lib.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4231));
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
page.on('console', (m) => m.type() === 'error' && errors.push(`console : ${m.text()}`));
page.on('pageerror', (e) => errors.push(`erreur de page : ${e.message}`));

const said = (text) => page.waitForFunction((t) => (document.getElementById('acts-msg')?.textContent ?? '').includes(t), text, { timeout: 20000 });
const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('data-act-edit') || document.activeElement?.tagName || '');
const titles = () => page.$$eval('#acts-list li.act h2', (hs) => hs.map((h) => h.innerText.replace(/\s+/g, ' ').trim()));
const RESULT = /% (de chauffage à climat égal|d’eau chaude par jour)|Pas d’effet mesurable pour l’instant|Pas de mesure|Résultat le /;
const localDay = () => page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });

/** Fill the form and save; waits for the status to say so. */
async function note(day, kind, text, done = 'Geste noté.') {
  await page.fill('#act-day', day);
  await page.selectOption('#act-kind', kind);
  await page.fill('#act-note', text);
  await page.click('#act-save');
  await ready(page); // written: the message of the note before says the same
  await said(done);
}

try {
  await openDemo(page, base);

  // 1. The fresh demo's Accueil announces nothing
  await goto(page, 'accueil');
  check((await page.locator('#acts-home').count()) === 1 && (await page.locator('#acts-home a').count()) === 0, 'Accueil de la démo neuve : une ligne « Mes gestes » alors que rien n’est nouveau ni attendu');

  await page.waitForSelector('#todo a[href="#outils-economies"]', { timeout: 20000 }); // the gain keeps its row (D166)

  // 2. From Outils, by a touch
  await goto(page, 'outils');
  const row = page.locator('#view a[href="#outils-gestes"]');
  check((await row.count()) === 1, 'Outils : pas de ligne « Mes gestes »');
  await row.click();
  await ready(page);
  await page.waitForSelector('#acts-list li.act', { timeout: 20000 });
  check((await page.locator('#page-title').innerText()).trim() === 'Mes gestes', 'titre de la page');
  const demo = await titles();
  check(demo.length === 2, `démo : ${demo.length} gestes au lieu de 2 (${demo.join(' | ')})`);
  for (const li of await page.locator('#acts-list li.act').all()) {
    const text = (await li.innerText()).replace(/\s+/g, ' ');
    check(RESULT.test(text), `démo : un geste sans résultat en mots → ${text.slice(0, 160)}`);
    check(!/NaN|undefined|Infinity|∞/.test(text), `démo : valeur impossible → ${text.slice(0, 200)}`);
  }
  for (const v of await seriousAxe(page)) errors.push(`Mes gestes : axe ${v.id} → ${v.targets.join(' | ')}`);

  // 3. An action two weeks before the last day of the demo (8 Nov 2026): its result at once
  const last = (await page.evaluate(() => document.querySelector('#act-day')?.getAttribute('min'))) ? '2026-11-08' : '';
  await note('2026-10-26', 'consigne', 'salon à 19 °C');
  check((await focused()) !== 'BODY', `après « Noter » : le focus est perdu (${await focused()})`);
  let all = await titles();
  check(all.length === 3 && all.some((t) => /^Consigne baissée — salon à 19\s°C 26 octobre 2026$/.test(t)), `geste noté absent ou mal écrit : ${all.join(' | ')}`);
  const noted = page.locator('#acts-list li.act', { hasText: 'salon à 19 °C' });
  const result = (await noted.innerText()).replace(/\s+/g, ' ');
  check(/% de chauffage à climat égal/.test(result) && /Les 14 jours après \(du 26 oct\. au 8 nov\. 2026\) contre les 14 jours avant/.test(result), `geste du 26 oct. : pas de résultat sur 14 jours → ${result.slice(0, 400)}`);
  check(/Sur l’année d’avant, deux périodes voisines sans geste .+comparaisons\)/.test(result), `geste du 26 oct. : le bruit du logement n’est pas dit → ${result.slice(0, 400)}`);
  check(/Nouveau calcul le 16 novembre 2026, sur 21 jours/.test(result), `geste du 26 oct. : la date du prochain calcul n’est pas dite → ${result.slice(0, 500)}`);
  // an effect is announced only beyond the noise, and then with its weight
  if (/Pas d’effet mesurable/.test(result)) check(!/de moins|de plus/.test(result), `« pas d’effet mesurable » suivi d’un gain → ${result.slice(0, 300)}`);
  else check(/Soit ≈\s.+ (de moins|de plus)/.test(result), `effet annoncé sans son poids → ${result.slice(0, 300)}`);

  // 4. An action of today: « Résultat le », and ONE line on the Accueil
  const today = await localDay();
  await note(today, 'chauffe-eau', '');
  const waiting = (await page.locator('#acts-list li.act').first().innerText()).replace(/\s+/g, ' ');
  check(/^Chauffe-eau reprogrammé/.test(waiting) && /Résultat le \d/.test(waiting) && /Il faut 7 jours relevés/.test(waiting), `geste d’aujourd’hui : pas de « Résultat le » → ${waiting.slice(0, 200)}`);
  await note(last, 'offre', 'Tempo');
  const offer = (await page.locator('#acts-list li.act', { hasText: 'Tempo' }).innerText()).replace(/\s+/g, ' ');
  check(/Pas de mesure avant \/ après/.test(offer) && (await page.locator('#acts-list li.act a[href="#outils-offres"]').count()) === 1, `offre changée : la raison ou le lien manque → ${offer.slice(0, 200)}`);
  const small = await smallTargets(page, { root: '#view' });
  check(!small.length, `cibles trop petites → ${small.map((t) => `${t.path} ${t.w} × ${t.h} px (au moins ${t.need})`).join(', ')}`);

  await goto(page, 'accueil');
  await page.waitForSelector('#acts-home a', { timeout: 20000 });
  const home = page.locator('#acts-home a');
  check((await home.count()) === 1, `Accueil : ${await home.count()} lignes « Mes gestes » au lieu d’une`);
  const homeText = (await home.first().innerText()).replace(/\s+/g, ' ');
  check(/Chauffe-eau reprogrammé du .+ · résultat le /.test(homeText), `Accueil : la ligne ne dit pas le résultat attendu → ${homeText}`);
  // the line takes the place of the largest gain in « À faire »: the Accueil has no room for one more
  // row (#311)
  check((await page.locator('#todo a[href="#outils-economies"]').count()) === 0, 'Accueil : le plus grand gain reste dans « À faire » à côté de la ligne du geste');
  // on a slow network the gain is there first: the focus on it goes to its neighbour, not to the page
  // (a context of its own: the service worker of the other one answers in place of the network)
  const apart = await browser.newContext({ serviceWorkers: 'block', storageState: await page.context().storageState(), viewport: page.viewportSize() });
  const slow = await apart.newPage();
  let held = 0;
  await slow.route(/mes-gestes-[^/]*\.js/, async (r) => {
    // (two chunks have this name: the other one is the data, which the gain needs too)
    const file = new URL(`../dist/assets/${r.request().url().split('/').pop()}`, import.meta.url);
    if (!readFileSync(file, 'utf8').includes('résultat le')) return r.continue();
    held++;
    await slow.waitForSelector('#todo a[href="#outils-economies"]', { timeout: 15000 });
    await slow.focus('#todo a[href="#outils-economies"]');
    await r.continue();
  });
  await openDemo(slow, base);
  await slow.waitForSelector('#acts-home a', { timeout: 20000 });
  await ready(slow);
  const kept = await slow.evaluate(() => [!document.querySelector('#todo a[href="#outils-economies"]'), !!document.activeElement.closest('#todo, #acts-home')]);
  check(held > 0 && kept[0] && kept[1], `Accueil : gain retiré sous le focus → ${JSON.stringify([held, ...kept])}`);
  await apart.close();
  const height = await page.evaluate(() => [document.documentElement.scrollHeight, 3 * window.screen.height]);
  console.log(`Accueil avec la ligne « Mes gestes » : ${height[0]} px (3 écrans : ${height[1]} px)`);
  await home.first().click();
  await ready(page);
  await page.waitForSelector('#acts-list li.act', { timeout: 20000 });
  check((await titles()).length === 5, `retour depuis l’Accueil : ${(await titles()).length} gestes au lieu de 5`);

  // 5. Modify: the form takes the values, the focus follows
  const edit = noted.locator('[data-act-edit]');
  const id = await edit.getAttribute('data-act-edit');
  await edit.click();
  check((await focused()) === 'act-day', `« Modifier » : le focus n’est pas sur la date (${await focused()})`);
  check((await page.inputValue('#act-day')) === '2026-10-26' && (await page.inputValue('#act-kind')) === 'consigne' && (await page.inputValue('#act-note')) === 'salon à 19 °C', 'Modifier : le formulaire ne reprend pas le geste');
  check((await page.locator('#acts-form-title').innerText()) === 'Modifier le geste' && (await page.locator('#act-cancel').isVisible()), 'Modifier : ni le titre ni « Annuler »');
  await page.fill('#act-note', 'salon à 18,5 °C');
  await page.click('#act-save');
  await said('Geste modifié.');
  all = await titles();
  check(all.length === 5 && all.some((t) => /salon à 18,5\s°C/.test(t)) && !all.some((t) => /19\s°C/.test(t)), `après modification : ${all.join(' | ')}`);
  check((await focused()) === id, `après « Enregistrer » : le focus n’est pas revenu au geste (${await focused()})`);
  check((await page.locator('#acts-form-title').innerText()) === 'Noter un geste', 'après modification : le formulaire reste en « Modifier »');

  // 6. Remove, with « Annuler »: the focus is never lost
  await page.locator(`[data-act-del="${id}"]`).click();
  await page.waitForSelector('#acts-undo-btn', { timeout: 20000 });
  check((await titles()).length === 4, 'Retirer : le geste est encore là');
  check((await focused()) === 'acts-undo-btn', `après « Retirer » : le focus n’est pas sur « Annuler » (${await focused()})`);
  check(/salon à 18,5\s°C.+retiré/.test((await page.locator('#acts-undo').innerText()).replace(/\s+/g, ' ')), 'Retirer : le message ne nomme pas le geste');
  await page.click('#acts-undo-btn');
  await page.waitForFunction(() => document.querySelectorAll('#acts-list li.act').length === 5, null, { timeout: 20000 });
  check((await focused()) === id, `après « Annuler » : le focus n’est pas sur le geste revenu (${await focused()})`);
  check((await page.locator('#acts-undo').count()) === 0, 'après « Annuler » : le message reste');

  // 7. Still there once the demo is opened again (kept encrypted on the device)
  const again = await context.newPage();
  await openDemo(again, base, null, 'outils-gestes');
  await again.waitForSelector('#acts-list li.act', { timeout: 20000 });
  all = await again.$$eval('#acts-list li.act h2', (hs) => hs.map((h) => h.innerText.replace(/\s+/g, ' ').trim()));
  await again.close();
  check(all.length === 5 && all.some((t) => /salon à 18,5\s°C/.test(t)), `démo rouverte : ${all.join(' | ')}`);

  // 8. « C'est fait » on a gain opens the form on its kind
  check((await page.locator('#view > #acts-zone a[href="#outils-economies"]').count()) === 1, 'Mes gestes : pas de lien vers « Où sont les économies ? »');
  await goto(page, 'outils-economies');
  await page.waitForSelector('#geste-consigne [data-act-kind]', { timeout: 20000 });
  {
    const small = await smallTargets(page, { root: '#view' });
    check(!small.length, `Où sont les économies ? : cibles trop petites → ${small.map((t) => `${t.path} ${t.w} × ${t.h} px (au moins ${t.need})`).join(', ')}`);
  }
  await page.locator('#geste-consigne [data-act-kind]').click();
  await ready(page);
  await page.waitForSelector('#act-kind', { timeout: 20000 });
  check((await page.evaluate(() => location.hash)) === '#outils-gestes' && (await page.inputValue('#act-kind')) === 'consigne', `« C’est fait » (1 °C de moins) : ${await page.evaluate(() => location.hash)}, nature ${await page.inputValue('#act-kind')}`);
  await goto(page, 'outils-economies');
  await page.waitForSelector('#geste-offre [data-act-kind]', { timeout: 20000 });
  await page.locator('#geste-offre [data-act-kind]').click();
  await ready(page);
  await page.waitForSelector('#act-kind', { timeout: 20000 });
  check((await page.inputValue('#act-kind')) === 'offre', `« C’est fait » (offre) : nature ${await page.inputValue('#act-kind')}`);

  // 9. 360 px, text 200 %, DejaVu Sans (A6): nothing sticks out of the window
  await page.setViewportSize({ width: 360, height: 800 });
  await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  await goto(page, 'outils-gestes');
  await page.waitForSelector('#acts-list li.act', { timeout: 20000 });
  let out = ['?'];
  for (let i = 0; i < 20 && out.length; i++) {
    if (i) await frames(page);
    out = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth > 360 ? [`page ${document.documentElement.scrollWidth} px`] : [];
      return [
        ...wide,
        ...[...document.querySelectorAll('#view *')]
          .filter((el) => !el.matches('.sr-only') && el.getClientRects().length && el.getBoundingClientRect().right > 360 + 0.5)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - 360)} px)`),
      ].slice(0, 4);
    });
  }
  check(!out.length, `360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
  for (const v of await seriousAxe(page)) errors.push(`Mes gestes 360 px 200 % : axe ${v.id} → ${v.targets.join(' | ')}`);
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}

if (errors.length) {
  console.error(`Mes gestes : ${errors.length} problème(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Mes gestes : depuis Outils, gestes de la démo et leur résultat, geste noté (résultat sur 14 jours, bruit dit), geste du jour (« Résultat le », une ligne sur l’Accueil), offre non mesurée, modifier, retirer / annuler (focus), gardés à la réouverture, « C’est fait » depuis les économies, cibles, axe, 360 px à 200 % : OK');
