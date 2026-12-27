// v1.6 #301 / #308: the Usages tab, « Compteur » until #754 (maquette docs/design/maquettes/compteur.html),
// and its detail pages, in Chromium and in WebKit (E2E_BROWSER=webkit, #596):
// - one period for the tab: the control changes every card, each card says what it counts;
// - a room filter left on is named (it does not apply to the meter);
// - 360 px phone, text at 200 %: no horizontal scroll, nothing sticks out, « Veille » on one line;
// - axe-core clean in light, dark and high contrast (7:1), light and dark;
// - #754 (D117): its label « Usages » painted in the tab bar (360 px, text at 200 %, DejaVu Sans,
//   dark), the addresses of before the tidy-up (#compteur…, #outils-absences, #outils-volets) on
//   the right screen, cold and in an open app, and no link of « Ce qui a compté » to a setting.
// Run after `npm run build`: node e2e/usages.mjs   (port E2E_PORT, captures: e2e/captures.mjs)
import { spawn } from 'node:child_process';
import AxeBuilder from '@axe-core/playwright';
import { chromium, webkit } from 'playwright';
import { BROWSER, SHOT, capturesOut } from './captures.mjs';

const PORT = Number(process.env.E2E_PORT ?? 4183);
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const busy = await fetch(`http://localhost:${PORT}/`).then(
  () => true,
  () => false,
);
if (busy) {
  console.error(`E2E : le port ${PORT} est déjà utilisé, définir E2E_PORT.`);
  process.exit(1);
}
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const base = `http://localhost:${PORT}/`;
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const t0 = Date.now();
const progress = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] usages ${s}`);
const PAGES = ['usages', 'usages-flux', 'usages-journee', 'usages-veille', 'usages-autres', 'usages-heures-creuses'];

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('preview server did not start');
}
const ready = (page) => page.waitForSelector('#view[data-ready]', { state: 'attached', timeout: 30000 });
async function go(page, key) {
  const tab = page.locator(`.tabs [data-view="${key}"]`);
  if (await tab.count()) await tab.click();
  else await page.evaluate((k) => (location.hash = `#${k}`), key);
  await page.waitForSelector(`#view[data-page="${key}"][data-ready]`, { state: 'attached', timeout: 30000 });
}
async function openDemo(page) {
  await page.goto(base);
  await page.click('#demo');
  await page.waitForSelector('header.top', { timeout: 30000 });
}
async function audit(page, where, enhanced = false) {
  progress(`axe ${where}`);
  const builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', ...(enhanced ? ['wcag2aaa'] : [])]);
  if (enhanced) builder.withRules(['color-contrast-enhanced']);
  const { violations } = await builder.analyze();
  for (const v of violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')) {
    errors.push(`${where} : axe ${v.impact} « ${v.id} » ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  }
}

try {
  await waitForServer();
  const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();

  // the period, what each card counts, the filter that does not apply
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`usages: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`usages: ${m.text()}`));
    await openDemo(page);
    await go(page, 'usages');
    progress('période et « Compté : »');
    // #736 (D115, proposée): the Usages tab opens on « Mois », like the Accueil and Pièces
    check((await page.locator('[data-set=meter][aria-checked=true]').textContent()) === 'Mois', 'la période d’Usages n’est pas « Mois » par défaut (D115)');
    check(/nov\. 2026/.test(await page.locator('#share-card .card-period').innerText()), 'la période « Mois » ne s’applique pas à la part des usages');
    check(/du 1er nov\. au 8 nov\. 2026 \(8 jours\)/.test(await page.locator('#share-card .counted').innerText()), `« Compté » du mois : ${await page.locator('#share-card .counted').innerText()}`);
    await page.click('[data-set=meter][data-value="12m"]');
    await ready(page);
    check(/tout le logement, relevé par le compteur Linky/.test(await page.locator('.periodbar .scope').innerText()), 'ligne de portée absente');
    for (const id of ['share-card', 'power-card']) {
      check(/^Compté\s:/.test((await page.locator(`#${id} .counted`).innerText()).trim()), `#${id} : ne dit pas ce qu’il compte`);
      check(/12 derniers mois/.test(await page.locator(`#${id} .card-period`).innerText()), `#${id} : période absente`);
    }
    const share = await page.locator('#share-card .share').getAttribute('aria-label');
    const pct = [...share.matchAll(/(\d+)\s%/g)].map((m) => Number(m[1]));
    check(pct.length === 3 && pct.reduce((a, b) => a + b) === 100, `part des usages : ${share}`);
    check(/kVA/.test(await page.locator('#power-card .big').innerText()), 'puissance maximale absente');
    check(await page.locator('#power-card .gauge').count(), 'puissance : jauge souscrits / utilisés absente');
    // D164 (#806): how often the peak came near the subscribed power
    const near = await page.locator('#power-days').innerText();
    check(/^(Aucun jour|\d+ jours?) sur \d+ à 90\s% ou plus de la puissance souscrite/.test(near), `puissance : jours proches de la souscription (« ${near} »)`);
    await page.waitForFunction(() => /\d+\sW en permanence/.test(document.querySelector('a[href="#usages-veille"] .s')?.textContent ?? ''), null, { timeout: 15000 }).catch(() =>
      errors.push('ligne « Veille » sans la puissance permanente'),
    );
    await page.screenshot({ path: `${OUT}/${SHOT}usages-mobile.png`, fullPage: true });
    // one period for the tab and its pages: « Mois » changes the cards and is kept on a detail page
    await page.click('[data-set=meter][data-value=month]');
    await ready(page);
    check(/nov\. 2026/.test(await page.locator('#share-card .card-period').innerText()), 'la période « Mois » ne s’applique pas à la part des usages');
    await go(page, 'usages-veille');
    check((await page.locator('[data-set=meter][aria-checked=true]').textContent()) === 'Mois', 'la période n’est pas gardée sur la page Veille');
    check(/8 nuits/.test(await page.locator('#standby-card .counted').innerText()), `Veille : nuits comptées → ${await page.locator('#standby-card .counted').innerText()}`);
    await page.click('[data-set=meter][data-value="12m"]');
    await ready(page);
    check(/60 nuits sur 365/.test(await page.locator('#standby-card .counted').innerText()), 'Veille : la courbe (60 jours) n’est pas dite sur 12 mois');
    // #348: « Autres usages en détail » gives the same standby as the Veille page, and why its row differs
    const standby = (await page.locator('#standby-card .meter-big .big').innerText()).replace(/\s/g, ' ').trim();
    // #807: every kWh of the meter goes to a row; each ribbon ends at the middle of its row; the rows are links
    await go(page, 'usages-flux');
    await page.waitForSelector('.flow .row', { timeout: 15000 });
    const flow = await page.evaluate(() => {
      // the figure before « kWh », whatever comes first on the line (« Chauffage · 1 234 kWh », #1015)
      const num = (s) => Number((/([\d\s]+(?:,\d+)?)\s*kWh/.exec(s)?.[1] ?? 'x').replace(/\s/g, '').replace(',', '.'));
      const rows = [...document.querySelectorAll('.flow .row')];
      const box = document.querySelector('.flow > svg').getBoundingClientRect();
      const n = rows.length;
      return {
        total: num(document.querySelector('#flow-total strong').innerText),
        sum: rows.reduce((s, r) => s + num(r.querySelector('.s').innerText), 0),
        links: rows.filter((r) => r.matches('a[href^="#"]')).length,
        n,
        off: Math.max(...rows.map((r, i) => Math.abs(box.top + (box.height * (i + 0.5)) / n - (r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2)))),
        tall: Math.max(...rows.map((r) => r.getBoundingClientRect().height)),
        paths: document.querySelectorAll('.flow path').length,
      };
    });
    check(Math.abs(flow.sum - flow.total) <= flow.n * 0.5, `#807 : les destinations font ${flow.sum} kWh pour ${flow.total} au compteur`);
    check(flow.n >= 5 && flow.links === flow.n && flow.paths === flow.n, `#807 : ${flow.n} lignes, ${flow.links} liens, ${flow.paths} rubans`);
    check(flow.off < 2, `#807 : un ruban finit à ${flow.off} px du milieu de sa ligne`);
    check(flow.tall < 120, `#807 : une ligne fait ${flow.tall} px de haut`);
    await go(page, 'usages-autres');
    await page.waitForSelector('#bd-parts .row', { timeout: 15000 });
    const veilleRow = (await page.locator('#bd-parts .row', { hasText: 'Veille' }).innerText()).replace(/\s/g, ' ');
    check(veilleRow.includes(`veille ${standby} la nuit`), `Autres usages : la ligne « Veille » ne reprend pas les ${standby} de la page Veille → ${veilleRow}`);
    check(/appareils permanents/.test(veilleRow), `Autres usages : l’écart avec la page Veille n’est pas expliqué → ${veilleRow}`);
    // #348: shedding says what a day counts
    await go(page, 'usages');
    await page.waitForSelector('#offload-line:not([hidden])', { timeout: 15000 }).catch(() => {});
    const shed = await page.locator('#offload-line').innerText();
    check(/\d+ jours? avec au moins un délestage|Aucun radiateur coupé/.test(shed), `délestage : libellé → ${shed}`);
    await go(page, 'usages-veille');
    // every detail page says what it counts
    for (const key of PAGES.slice(1)) {
      await go(page, key);
      await page.waitForSelector('#view .counted', { timeout: 15000 }).catch(() => errors.push(`#${key} : pas de ligne « Compté : »`));
      await page.screenshot({ path: `${OUT}/${SHOT}${key}-mobile.png`, fullPage: true });
    }
    check(/pas tout le logement/.test(await page.locator('#offpeak-card .counted').innerText()), 'heures creuses : ne dit pas qu’elles ne comptent que les radiateurs et le chauffe-eau');
    // #301: a filter left on elsewhere is named on the tab
    await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => x.endsWith(':state'));
      if (k) localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), cat: 'water_heater' }));
    });
    await openDemo(page);
    await go(page, 'usages');
    check(/Le filtre «\sEau chaude\s» ne s'applique pas ici/.test(await page.locator('.periodbar .scope').innerText()), 'filtre Eau chaude non signalé sur Usages');
    await ctx.close();
  }

  // #439: leaving a page while a chart is still painting. zrender paints a layer of « incremental »
  // elements (ECharts 6.1 marks every heatmap cell so: « Par jour et par heure » of Journée type)
  // in slices of 15 ms, the next one in a requestAnimationFrame that dispose() does not cancel; on
  // a loaded CI runner a slice ran out, the page changed, and the next slice painted a disposed
  // chart: « Cannot read properties of null (reading 'layerStack') ». Made certain here: a clock
  // 20 ms later at every read, so each slice paints one cell and the heatmap is still painting
  // when the page changes.
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const before = errors.length;
    page.on('pageerror', (e) => errors.push(`#439 : ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`#439 : ${m.text()}`));
    progress('graphique quitté pendant qu’il se peint (#439)');
    await openDemo(page);
    await go(page, 'usages');
    await page.evaluate(() => {
      let t = Date.now();
      Date.now = () => (t += 20);
    });
    await page.evaluate(() => (location.hash = '#usages-journee'));
    await page.waitForSelector('#hour-grid canvas', { timeout: 30000 });
    // the precondition: the heatmap paints on an incremental layer (a canvas of its own), unfinished
    check((await page.locator('#hour-grid canvas').count()) > 1, '#439 : la carte de chaleur n’a pas de calque incrémental, le test ne prouve plus rien');
    await go(page, 'usages');
    // the slice that was due runs in the next frames
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    check(errors.length === before, '#439 : erreur en quittant un graphique en cours de rendu');
    await ctx.close();
  }

  // 360 px phone, text at 200 %
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`360-200: ${e.message}`));
    await openDemo(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const key of PAGES) {
      progress(`360 px, texte 200 % : ${key}`);
      await go(page, key);
      if (key === 'usages-flux') await page.waitForSelector('.flow .row', { timeout: 15000 });
      if (key === 'usages-autres') await page.waitForSelector('#bd-parts .row', { timeout: 15000 });
      const out = await page.evaluate(() => {
        const found = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) found.push(`page ${document.documentElement.scrollWidth}px`);
        for (const el of document.querySelectorAll('#view .seg button, #view .card-head, #view .legend, #view .list .row, #view .counted, #view .meter-big, #view .gauge')) {
          if (el.closest('details:not([open])') || el.closest('[hidden]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width && r.right > window.innerWidth + 1) found.push(`${el.className || el.tagName} déborde (${Math.round(r.right)} px)`);
        }
        // « Veille » (was « Veille non attribuée (talon) » on 3 lines): one line
        for (const t of document.querySelectorAll('#bd-parts .row .t')) {
          const range = document.createRange();
          range.selectNodeContents(t);
          const lines = new Set([...range.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size;
          if (t.textContent === 'Veille' && lines > 1) found.push(`« Veille » sur ${lines} lignes`);
        }
        return found;
      });
      check(!out.length, `360 px, texte 200 %/${key} : ${out.slice(0, 5).join(', ')}`);
      await page.screenshot({ path: `${OUT}/${SHOT}usages-texte200-${key}.png`, fullPage: true });
    }
    await audit(page, '360 px, texte 200 %/usages-autres');
    await go(page, 'usages-flux');
    await page.waitForSelector('.flow .row', { timeout: 15000 });
    await audit(page, '360 px, texte 200 %/usages-flux');
    const drawn = await page.evaluate(() => document.querySelector('.flow > svg').getBoundingClientRect().width);
    check(drawn <= 44, `#807 : à 200 %, le dessin garde ${drawn} px de large`);
    await ctx.close();
  }

  // #754 (D117, the owner's decision): « Compteur » became « Usages ». Its label is PAINTED in the
  // tab bar where it is hardest to hold: 360 px, text at 200 % in the widest font (DejaVu Sans, A6),
  // dark theme. Painted = each line box of the label is the topmost thing at its centre (A28:
  // innerText would give the text of a label that is not rendered).
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 1, hasTouch: true, colorScheme: 'dark', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`#754 onglet: ${e.message}`));
    await openDemo(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    for (const view of ['accueil', 'usages']) {
      progress(`#754 : libellé « Usages » peint (360 px, 200 %, sombre) sur ${view}`);
      await go(page, view);
      let out = 'non mesuré';
      for (let i = 0; i < 20 && out; i++) {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        out = await page.evaluate(() => {
          const tab = document.querySelector('.tabs a[data-view="usages"]');
          if (!tab) return 'pas d’onglet usages';
          if ([...document.querySelectorAll('.tabs a')].some((a) => /Compteur/.test(a.textContent))) return 'un onglet s’appelle encore « Compteur »';
          const span = tab.querySelector('span');
          if (!span || span.textContent.trim() !== 'Usages') return `libellé « ${span?.textContent ?? ''} »`;
          if (!matchMedia('(prefers-color-scheme: dark)').matches) return 'thème clair';
          const range = document.createRange();
          range.selectNodeContents(span);
          const lines = [...range.getClientRects()].filter((q) => q.width > 0 && q.height > 0);
          if (!lines.length) return 'libellé non rendu (icône seule)';
          for (const q of lines) {
            if (q.left < -0.5 || q.right > window.innerWidth + 0.5 || q.bottom > window.innerHeight + 0.5) return 'libellé hors de l’écran';
            const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
            if (!hit || !span.contains(hit)) return `libellé recouvert (${hit ? hit.tagName.toLowerCase() : 'rien'})`;
          }
          return '';
        });
      }
      check(!out, `#754 : 360 px, texte 200 %, sombre/${view} : onglet « Usages » → ${out}`);
    }
    await page.screenshot({ path: `${OUT}/${SHOT}usages-onglet-sombre-texte200.png` });
    await ctx.close();
  }

  // #754: the addresses of before the tidy-up open the right screen and become the new address,
  // in an open app (a link touched, a bookmark) and cold (the link of an older issue, « 📈 Veille
  // en hausse » pointed to #compteur-veille, opened before the app is unlocked)
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`#754 adresses: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`#754 adresses: ${m.text()}`));
    const MOVED = [
      ['compteur', 'usages', '#share-card'],
      ['compteur-veille', 'usages-veille', '#standby-card'],
      ['compteur-heures-creuses', 'usages-heures-creuses', '#offpeak-card'],
      ['outils-absences', 'historique-calendrier', '#absence-card'],
      ['outils-mensualites', 'outils-facture', '#bill-card'],
      ['outils-volets', 'historique-volets', '#shutters-card'],
    ];
    await openDemo(page);
    for (const [old, now, sel] of MOVED) {
      progress(`#754 : #${old} → #${now}`);
      await page.evaluate((k) => (location.hash = `#${k}`), old);
      const ok = await page.waitForSelector(`#view[data-page="${now}"][data-ready]`, { state: 'attached', timeout: 15000 }).then(() => true, () => false);
      check(ok, `#754 : #${old} ne mène pas à #${now} (page « ${await page.locator('#view').getAttribute('data-page')} »)`);
      if (!ok) continue;
      check((await page.evaluate(() => location.hash)) === `#${now}`, `#754 : #${old} n’est pas réécrite en #${now}`);
      check(await page.locator(`#view ${sel}`).count(), `#754 : #${old} → #${now} sans ${sel}`);
    }
    await ctx.close();
    // cold, in a new browser: the address first, then the demo opened from the lock screen
    const cold = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const fresh = await cold.newPage();
    fresh.on('pageerror', (e) => errors.push(`#754 adresse à froid: ${e.message}`));
    await fresh.goto(`${base}#compteur-veille`);
    await fresh.click('#demo');
    const ok = await fresh.waitForSelector('#view[data-page="usages-veille"][data-ready]', { state: 'attached', timeout: 30000 }).then(() => true, () => false);
    check(ok, `#754 : le lien d’une ancienne issue (#compteur-veille) n’ouvre pas Usages › Veille (page « ${await fresh.locator('#view').getAttribute('data-page')} »)`);
    if (ok) check((await fresh.evaluate(() => location.hash)) === '#usages-veille', '#754 : #compteur-veille ouverte à froid n’est pas réécrite en #usages-veille');
    await cold.close();
  }

  // #754: « Ce qui a compté » on the Accueil is read, not set: none of its links opens a setting
  // (#parametres-…). The stove's row went to ⚙ Mon logement (6,9 screens of forms): it opens the
  // evenings of the stove. The demo has a stove and wood: the row is checked to be there (else the
  // test would prove nothing).
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`#754 ce qui a compté: ${e.message}`));
    await openDemo(page);
    for (const period of ['month', 'season', '12m', 'year']) {
      await page.click(`[data-set=home][data-value="${period}"]`);
      await ready(page);
      const links = await page.locator('#counted-card a[href]').evaluateAll((as) => as.map((a) => [a.getAttribute('href'), a.textContent.replace(/\s+/g, ' ').trim()]));
      progress(`#754 : « Ce qui a compté » (${period}) : ${links.length} liens`);
      check(links.length > 0, `#754 : « Ce qui a compté » (${period}) sans lien`);
      for (const [href, text] of links) check(!/^#parametres/.test(href), `#754 : « Ce qui a compté » (${period}) : « ${text} » ouvre un réglage (${href})`);
      const stove = links.filter(([, text]) => /Poêle/.test(text));
      if (period === '12m') check(stove.length === 1, `#754 : « Ce qui a compté » (12 mois) sans la ligne du poêle : le test ne prouve plus rien`);
      for (const [href] of stove) check(href === '#historique-flambees', `#754 : la ligne du poêle mène à ${href}, pas aux flambées`);
    }
    await ctx.close();
  }

  // axe: light, dark, high contrast light and dark (7:1)
  for (const [name, opts, enhanced] of [
    ['clair', { colorScheme: 'light' }, false],
    ['sombre', { colorScheme: 'dark' }, false],
    ['contraste-clair', { colorScheme: 'light', contrast: 'more' }, true],
    ['contraste-sombre', { colorScheme: 'dark', contrast: 'more' }, true],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await openDemo(page);
    for (const key of PAGES) {
      await go(page, key);
      if (key === 'usages') await page.locator('#power-card details summary').click(); // the shedding table too
      await ready(page);
      await audit(page, `${name}/${key}`, enhanced);
    }
    await ctx.close();
  }
  await browser.close();
} catch (err) {
  errors.push(`usages: ${err}`);
} finally {
  server.kill();
}
if (errors.length) {
  console.error(`${errors.length} problème(s) :\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Usages : OK');
