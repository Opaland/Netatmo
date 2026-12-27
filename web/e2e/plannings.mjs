// v1.6 #211 / #210: Outils → « Mes plannings » (#754: was « … et les heures creuses ») and the absences rebuilt from
// the absence mode of the radiators, with the demo, in Chromium and in WebKit (E2E_BROWSER=webkit, #596):
// - plannings: what is counted, share in off-peak hours, a comfort start per room with its real
//   warm-up, one figured suggestion (the living room: start earlier, in off-peak hours), a slot
//   never reached (the bathroom), read-only said;
// - absences: start and end hours, the detection delay and its correction, the heating saved; a
//   room alone in frost guard kept apart; Historique says how many days away each winter;
// - 360 px phone, text at 200 %: no horizontal scroll, nothing sticks out;
// - axe-core clean in light, dark and high contrast (7:1), light and dark.
// Run after `npm run build`: node e2e/plannings.mjs   (port E2E_PORT, captures: e2e/captures.mjs)
import { spawn } from 'node:child_process';
import { axeAudit, axeKept } from './lib.mjs';
import { chromium, webkit } from 'playwright';
import { BROWSER, SHOT, capturesOut } from './captures.mjs';

const PORT = Number(process.env.E2E_PORT ?? 4187);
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
const progress = (s) => console.log(`[${Math.round((Date.now() - t0) / 1000)} s] plannings ${s}`);
const PAGES = ['outils-plannings', 'historique-calendrier', 'parametres-contrat'];
const WAIT = { 'outils-plannings': '#plannings-summary', 'historique-calendrier': '#absence-card', 'parametres-contrat': '#hc-card #hc-now', 'outils-voiture': '#ev-card #ev-result table' };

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
  await page.waitForSelector(WAIT[key] ?? '#view', { timeout: 20000 });
}
async function openDemo(page) {
  await page.goto(base);
  await page.click('#demo');
  await page.waitForSelector('header.top', { timeout: 30000 });
}
async function audit(page, where, enhanced = false) {
  progress(`axe ${where}`);
  const { violations } = await axeAudit(page, { enhanced }).analyze();
  for (const v of violations.filter(axeKept)) {
    errors.push(`${where} : axe ${v.impact} « ${v.id} » ${v.help} → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  }
}
const text = async (page, sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');

try {
  await waitForServer();
  const browser = await (BROWSER === 'webkit' ? webkit : chromium).launch();

  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, hasTouch: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`plannings: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`plannings: ${m.text()}`));
    await openDemo(page);

    // ------------------------------------------------------------ the tool, from the Outils tab
    await go(page, 'outils');
    check(await page.locator('#view a[href="#outils-plannings"]').count(), 'Outils : pas de ligne « Mes plannings »');
    await go(page, 'outils-plannings');
    progress('plannings');
    const sum = await text(page, '#plannings-summary');
    check(/Compté\s: 4 semaines, du .+ au 8 nov\. 2026/.test(sum), `plannings : « Compté : » → ${sum.slice(0, 200)}`);
    check(/En heures creuses \d+\s%/.test(sum), `plannings : part en heures creuses absente → ${sum.slice(0, 300)}`);
    check(/Gain possible/.test(sum), 'plannings : tuile « Gain possible » absente');
    check(/Lecture seule/.test(sum) && /ne modifie jamais/.test(sum), 'plannings : la lecture seule n’est pas dite');
    // #754 (D117): the off-peak hours have one place, Usages › Heures pleines / creuses: a link from here
    check(await page.locator('#plannings-hc-link a[href="#usages-heures-creuses"]').count(), 'plannings : pas de lien vers Usages › Heures pleines / creuses');
    const salon = await text(page, '#plan-r-salon');
    check(/7\sh → 20,0\s°C/.test(salon), `Salon : relance de 7 h absente → ${salon.slice(0, 300)}`);
    check(/Avancer la relance de 7\sh à \d+\sh/.test(salon) && /€ par mois de chauffe/.test(salon), `Salon : pas de suggestion chiffrée → ${salon.slice(0, 400)}`);
    check(/heures pleines/.test(salon), 'Salon : part en heures pleines de la montée absente');
    check(await page.locator('#plan-r-salon .sched').count(), 'Salon : planning type absent');
    const sdb = await text(page, '#plan-r-sdb');
    check(/À revoir/.test(sdb) && /n'est atteint que/.test(sdb), `Salle de bain : créneau jamais atteint non signalé → ${sdb.slice(0, 400)}`);
    check(/sans atteindre la consigne/.test(sdb), 'Salle de bain : heures de montée inutiles absentes');
    await page.screenshot({ path: `${OUT}/${SHOT}plannings-mobile.png`, fullPage: true });

    // ------------------------------------------------------------ #428: one source of the off-peak hours
    // The demo counts its half hours HC from 22 h to 6 h: read in the data, they win over what is typed.
    progress('heures creuses');
    await go(page, 'parametres-contrat');
    check(/Heures creuses lues dans vos relevés\s: 22\sh → 6\sh/.test(await text(page, '#hc-now')), `⚙ Mon contrat : source des heures creuses → ${await text(page, '#hc-now')}`);
    await page.locator('#hc-form summary').click();
    const rows = page.locator('#hc-card [data-hc-row]');
    check((await rows.count()) === 2, `⚙ Mon contrat : ${await rows.count()} plage(s) proposée(s), 2 attendues`);
    // fictitious ranges: one at night, one in the afternoon, bounds inside a half hour
    await rows.nth(0).locator('[data-hc=from]').fill('02:15');
    await rows.nth(0).locator('[data-hc=to]').fill('07:45');
    await rows.nth(1).locator('[data-hc=from]').fill('13:15');
    await rows.nth(1).locator('[data-hc=to]').fill('15:45');
    await page.locator('#hc-save').click();
    await page
      .waitForFunction(() => /Saisies\s: 2\sh 15 → 7\sh 45, 13\sh 15 → 15\sh 45/.test((document.querySelector('#hc-form')?.textContent ?? '').replace(/\s+/g, ' ')), null, { timeout: 10000 })
      .catch(() => errors.push('⚙ Mon contrat : les plages saisies ne sont pas relues'));
    check(/lues dans vos relevés/.test(await text(page, '#hc-now')), '⚙ Mon contrat : les plages saisies passent avant celles des relevés');
    // #441: a new fictitious range « à compter du » a day, next to the old ones
    check((await rows.count()) === 3, `⚙ Mon contrat : ${await rows.count()} ligne(s) après deux plages, 3 attendues`);
    await rows.nth(2).locator('[data-hc=from]').fill('00:20');
    await rows.nth(2).locator('[data-hc=to]').fill('05:20');
    await rows.nth(2).locator('[data-hc=since]').fill('2026-10-01');
    await page.locator('#hc-save').click();
    await page
      .waitForFunction(
        () => /Saisies\s: 0\sh 20 → 5\sh 20 depuis le 1er octobre 2026\s; avant le 1er octobre 2026, 2\sh 15 → 7\sh 45, 13\sh 15 → 15\sh 45/.test((document.querySelector('#hc-form')?.textContent ?? '').replace(/\s+/g, ' ')),
        null,
        { timeout: 10000 },
      )
      .catch(() => errors.push('⚙ Mon contrat : la plage « à compter du » n’est pas relue avec sa date'));
    check((await rows.nth(2).locator('[data-hc=since]').inputValue()) === '2026-10-01', '⚙ Mon contrat : la date « à compter du » n’est pas remise dans le formulaire');
    await page.screenshot({ path: `${OUT}/${SHOT}heures-creuses-mobile.png`, fullPage: true });
    await go(page, 'outils-voiture');
    check(/Heures creuses lues dans vos relevés\s: 22\sh → 6\sh/.test(await text(page, '#ev-result')), 'recharge : la source des heures creuses n’est pas dite');
    // #797 (D142): a fictitious afternoon range in summer only, typed with the ranges of 1 October:
    // the ranges typed with a season win over those read, each season said with its bounds
    await go(page, 'parametres-contrat');
    // the form stays open once used
    await page.waitForSelector('#hc-form[open]', { timeout: 10000 }).catch(() => errors.push('⚙ Mon contrat : le formulaire des plages ne reste pas ouvert'));
    check((await rows.count()) === 4, `⚙ Mon contrat : ${await rows.count()} ligne(s) après trois plages, 4 attendues`);
    check((await rows.nth(3).locator('[data-hc=season]').inputValue()) === '', '⚙ Mon contrat : une plage nouvelle ne vaut pas « Toute l’année » par défaut');
    await rows.nth(3).locator('[data-hc=from]').fill('12:00');
    await rows.nth(3).locator('[data-hc=to]').fill('15:00');
    await rows.nth(3).locator('[data-hc=season]').selectOption('summer');
    await rows.nth(3).locator('[data-hc=since]').fill('2026-10-01');
    await page.locator('#hc-save').click();
    await page
      .waitForFunction(() => /Saisies\s: .*à compter du 1er octobre 2026\s: 0\sh 20 → 5\sh 20, 12\sh → 15\sh \(été\)/.test((document.querySelector('#hc-form')?.textContent ?? '').replace(/\s+/g, ' ')), null, { timeout: 10000 })
      .catch(() => errors.push('⚙ Mon contrat : la plage d’été n’est pas relue avec sa saison'));
    const seasonal = await text(page, '#hc-now');
    check(
      /Heures creuses selon la saison\. Du 1er avril au 31 octobre, saisies dans Paramètres → Mon contrat\s: 0\sh 20 → 5\sh 20, 12\sh → 15\sh depuis le 1er octobre 2026/.test(seasonal),
      `⚙ Mon contrat : les plages d’été ne sont pas dites → ${seasonal}`,
    );
    check(/Du 1er novembre au 31 mars, saisies dans Paramètres → Mon contrat\s: 0\sh 20 → 5\sh 20 depuis le 1er octobre 2026/.test(seasonal), `⚙ Mon contrat : les plages d’hiver ne sont pas dites → ${seasonal}`);
    check(/Pour contrôle, vos relevés des jours chauffés montrent\s: 22\sh → 6\sh/.test(await text(page, '#hc-read')), '⚙ Mon contrat : les plages lues ne restent pas à l’écran pour contrôle');
    check((await rows.nth(3).locator('[data-hc=season]').inputValue()) === 'summer', '⚙ Mon contrat : la saison n’est pas remise dans le formulaire');
    // each field of a range has its label, the season too (WCAG 1.3.1, 4.1.2)
    check((await page.getByLabel('Plage 4, saison').count()) === 1, '⚙ Mon contrat : le choix de la saison n’a pas de libellé');
    const box = await rows.nth(3).locator('[data-hc=season]').boundingBox();
    check(box && box.height >= 44, `⚙ Mon contrat : le choix de la saison fait ${box?.height} px de haut, 44 attendus`);
    await page.screenshot({ path: `${OUT}/${SHOT}heures-creuses-saisons-mobile.png`, fullPage: true });
    await go(page, 'outils-voiture');
    check(/Heures creuses selon la saison\. Du 1er avril au 31 octobre, saisies/.test(await text(page, '#ev-result')), `recharge : les heures creuses par saison ne sont pas dites → ${(await text(page, '#ev-result')).slice(0, 300)}`);
    // A35: the two views that read the half hours themselves take the typed season too (the demo
    // ends in November: the winter ranges typed « à compter du 1er octobre »)
    const bandSays = (view) =>
      page.waitForFunction(
        (v) => [...document.querySelectorAll(`#view[data-page="${v}"] [aria-label]`)].some((e) => /heures creuses 0\sh 20 → 5\sh 20/.test(e.getAttribute('aria-label').replace(/\s+/g, ' '))),
        view,
        { timeout: 20000 },
      );
    await go(page, 'outils-plannings');
    await bandSays('outils-plannings').catch(() => errors.push('plannings : la bande d’un planning ne prend pas les heures creuses saisies pour la saison'));
    await page.evaluate(() => (location.hash = '#piece-r-salon'));
    await bandSays('piece-r-salon').catch(() => errors.push('pièce : la bande du planning ne prend pas les heures creuses saisies pour la saison'));
    await go(page, 'parametres-contrat');
    await page.locator('#hc-clear').click();
    await page
      .waitForFunction(() => !/Saisies\s:/.test(document.querySelector('#hc-form')?.textContent ?? ''), null, { timeout: 10000 })
      .catch(() => errors.push('⚙ Mon contrat : « Effacer les plages saisies » ne les efface pas'));

    // ------------------------------------------------------------ absences (S-13.7), in Historique since #754
    await go(page, 'historique-calendrier');
    progress('absences');
    await page.waitForSelector('#absence-card .absence-list', { timeout: 15000 });
    const abs = await text(page, '#absence-card');
    check(/du 24 sept\. \d+\sh au 1er oct\. \d+\sh/.test(abs), `absences : heures de début et de fin absentes → ${abs.slice(0, 300)}`);
    check(/confirmée par le mode de consigne/.test(abs), 'absences : période non confirmée par le mode');
    check(/économie estimée/.test(abs), 'absences : économie estimée absente');
    check(/sans doute commencé vers le 24 sept\. \d+\sh/.test(abs), 'absences : délai de détection non signalé');
    check(/Bureau 4 jours/.test(abs), `absences : la pièce seule en hors-gel n’est pas mise à part → ${abs.slice(-400)}`);
    const before = abs.match(/du (24 sept\. \d+\sh)/)?.[1];
    await page.locator('#absence-card [data-absence-earlier]').first().click();
    await page.waitForFunction(() => /Début avancé de 12\sh/.test(document.querySelector('#absence-card')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => errors.push('absences : la correction du début ne s’applique pas'));
    const after = (await text(page, '#absence-card')).match(/du (\d+ sept\. \d+\sh)/)?.[1];
    check(before && after && before !== after, `absences : début inchangé après correction (${before} → ${after})`);
    await page.screenshot({ path: `${OUT}/${SHOT}absences-mobile.png`, fullPage: true });
    await page.locator('#absence-card [data-absence-earlier]').first().click(); // back as seen by the radiators
    await page.waitForFunction(() => !/Début avancé de 12\sh/.test(document.querySelector('#absence-card')?.textContent ?? ''), null, { timeout: 10000 }).catch(() => errors.push('absences : la correction ne s’annule pas'));

    // ------------------------------------------------------------ Historique: absences next to the calendar (#386)
    // #754 (D117): one place, Historique › Calendrier et absences: the summary and the journal on
    // the same page, Outils lists no absences
    const hist = await text(page, '#hist-absences');
    check(/\d+ jours? d'absence l'hiver 2026–2027/.test(hist), `Historique : jours d’absence de l’hiver absents → ${hist.slice(0, 300)}`);
    check(await page.locator('#view #absence-card').count(), 'Historique : le journal des absences n’est pas sur la page du calendrier');
    await go(page, 'outils');
    check(!(await page.locator('#view a[href="#outils-absences"], #view a[href="#outils-volets"], #view a[href^="#parametres-logement"]').count()), 'Outils : une ligne de journal (absences, volets, travaux) y est encore');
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
      const out = await page.evaluate(() => {
        const found = [];
        if (document.documentElement.scrollWidth > window.innerWidth + 1) found.push(`page ${document.documentElement.scrollWidth}px`);
        for (const el of document.querySelectorAll('#view .card-head, #view .card-sub, #view .legend, #view .list .row, #view .kpi, #view .alert, #view .sched, #view .plan-rises li, #view .absence-list li, #view .link')) {
          if (el.closest('details:not([open])') || el.closest('[hidden]')) continue;
          const r = el.getBoundingClientRect();
          if (r.width && r.right > window.innerWidth + 1) found.push(`${el.className || el.tagName} déborde (${Math.round(r.right)} px)`);
        }
        return found;
      });
      check(!out.length, `360 px, texte 200 %/${key} : ${out.slice(0, 5).join(', ')}`);
      await page.screenshot({ path: `${OUT}/${SHOT}plannings-texte200-${key}.png`, fullPage: true });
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
      await ready(page);
      await audit(page, `${name}/${key}`, enhanced);
    }
    await ctx.close();
  }
  await browser.close();
} catch (err) {
  errors.push(`plannings: ${err}`);
} finally {
  server.kill();
}
if (errors.length) {
  console.error(`${errors.length} problème(s) :\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Plannings et absences : OK');
