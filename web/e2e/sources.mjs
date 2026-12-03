// #751: ⚙ Sources de données, the configuration first, the diagnostic in État des données. On what
// is painted, at 390 × 844 (the issue's screen):
// - « sans-prise » opened as real data (the identifiers are on the page): the first-launch assistant
//   (its button), the title « 2. Vos identifiants » and the line of its first group (Intuis,
//   mandatory) are painted in the first screen, above the tab bar;
// - no diagnostic on Sources: no « État des sources » list, no station batteries, no anticipation
//   and lowering, no Linky peak; a link leads to État des données, which has them (one list);
// - the demo: the time of the Linky peak is in the Compteur (« Puissance maximale »), painted;
// - the demo: a name given to a Shelly clamp in ⚙ Sources de données is applied in « Ce qui
//   compose les autres usages » without reloading, after that card had been computed once.
// Run after `npm run build`: node e2e/sources.mjs   (port E2E_PORT; the fixtures are made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SHOT, capturesOut } from './captures.mjs';
import { frames, goto, openData, openDemo, ready, seedStorage, seriousAxe, serveFixtureAsData, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(WEB, 'dist/demo-fixtures');
if (!existsSync(join(FIXTURES, 'sans-prise', 'meta.enc.json'))) execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', FIXTURES, 'sans-prise'], { cwd: join(WEB, '..'), stdio: 'inherit' });
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const SCREEN = { width: 390, height: 844 }; // #751: « tiennent dans le premier écran (390 × 844) »
const NAME = 'Pince du four test';
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4208));
const browser = await chromium.launch();

/**
 * Where `css` is painted with the page at its top: 'ok' when its centre is the element itself (or
 * inside it) and its box ends above the tab bar (the bottom of the first screen), else why not.
 */
const inFirstScreen = (page, css) =>
  page.evaluate((css) => {
    const el = document.querySelector(css);
    if (!el) return 'absent';
    const r = el.getBoundingClientRect();
    const bar = document.querySelector('nav.tabs, .tabbar, nav')?.getBoundingClientRect().top ?? innerHeight;
    const limit = Math.min(bar, innerHeight);
    if (r.width === 0 || r.height === 0) return 'non peint (taille nulle)';
    if (r.top < 0 || r.bottom > limit) return `hors du premier écran (de ${Math.round(r.top)} à ${Math.round(r.bottom)} px, écran utile ${Math.round(limit)} px)`;
    const hit = document.elementFromPoint(r.x + Math.min(r.width / 2, 40), r.y + r.height / 2);
    return hit && (el === hit || el.contains(hit)) ? 'ok' : `recouvert par ${hit?.tagName}.${hit?.className}`;
  }, css);

/** Poll until `fn` returns 'ok' (a layout that settles, a lazy card that arrives), or its last answer. */
async function until(page, fn) {
  let last = '';
  for (let i = 0; i < 40 && last !== 'ok'; i++) {
    last = await fn();
    if (last !== 'ok') await frames(page);
  }
  return last;
}

/** The text painted on the page (innerText: folded or hidden parts are not read). */
const painted = (page) => page.evaluate(() => document.getElementById('view')?.innerText ?? '');

try {
  // 1. As real data: the configuration in the first screen, no diagnostic
  {
    const ctx = await browser.newContext({ viewport: SCREEN, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await seedStorage(ctx, { state: '{}' }); // a device already used: no first launch
    await serveFixtureAsData(ctx, base, join(FIXTURES, 'sans-prise'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`sans-prise : erreur JS ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errors.push(`sans-prise : console ${m.text()}`));
    await openData(page, base, 'demo', 'parametres-sources');
    await goto(page, 'parametres-sources');
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const [css, what] of [
      ['#setup-open', 'le bouton de l’assistant de premier lancement'],
      ['#secrets-title', 'le titre « 2. Vos identifiants »'],
      ['#secrets-form details[data-fold-group="intuis"] > summary', 'la ligne du groupe Intuis (obligatoire)'],
    ])
      check((await until(page, () => inFirstScreen(page, css))) === 'ok', `⚙ Sources, 390 × 844 : ${what} n’est pas dans le premier écran (${await inFirstScreen(page, css)})`);
    const text = await painted(page);
    for (const [re, what] of [
      [/Dernière collecte|dernier succès le/, 'la liste « État des sources »'],
      [/piles et signal|Pile faible/, 'les piles de la station'],
      [/Anticipation et abaissement/, 'l’anticipation et l’abaissement'],
      [/Heure du pic|pic quotidien/, 'le pic Linky'],
      [/Passerelle Intuis/, 'la passerelle'],
    ])
      check(!re.test(text), `⚙ Sources : ${what} est encore affiché(e) (diagnostic attendu dans État des données)`);
    check(!(await page.locator('#view ul.status-list').count()), '⚙ Sources : une liste « État des sources » (attendue dans État des données seulement)');
    const link = page.locator('#view a[href="#etat"]');
    check((await link.count()) === 1, `⚙ Sources : ${await link.count()} lien(s) vers État des données, 1 attendu`);
    for (const v of await seriousAxe(page)) errors.push(`⚙ Sources : axe ${v.id} → ${v.targets.join(' | ')}`);
    await page.screenshot({ path: `${OUT}/${SHOT}sources-premier-ecran.png` });
    // the link leads to État des données, where the list is (one list, AGENTS.md §5)
    if (await link.count()) {
      await link.click();
      await frames(page);
      await ready(page);
    } else await goto(page, 'etat');
    check((await page.evaluate(() => location.hash)) === '#etat', 'le lien de ⚙ Sources ne mène pas à État des données');
    check((await page.locator('#sources-fold ul.status-list').count()) === 1, 'État des données : pas de liste « État des sources »');
    await ctx.close();
  }

  // 2. The demo: the Linky peak in the Compteur; a clamp's name applied without reloading
  {
    const ctx = await browser.newContext({ viewport: SCREEN, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`démo : erreur JS ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`démo : console ${m.text()}`));
    await openDemo(page, base);
    await goto(page, 'compteur');
    const peak = await until(page, async () => {
      const r = await page.evaluate(() => {
        const p = [...document.querySelectorAll('#power-card p')].find((x) => /pic quotidien/.test(x.textContent));
        if (!p) return 'absent';
        p.scrollIntoView({ block: 'center' });
        const b = p.getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + Math.min(b.width / 2, 40), b.y + b.height / 2);
        return hit && p.contains(hit) ? 'ok' : `recouvert par ${hit?.tagName}`;
      });
      return r;
    });
    check(peak === 'ok', `Compteur : l’heure du pic Linky n’est pas peinte dans « Puissance maximale » (${peak})`);

    // the card computed once (what kept the old names until a reload)
    const parts = () => page.evaluate(() => document.getElementById('bd-parts')?.innerText ?? '');
    await goto(page, 'compteur-autres');
    check((await until(page, async () => ((await parts()) ? 'ok' : 'vide'))) === 'ok', 'Compteur → Autres usages : pas de décomposition');
    check(!(await parts()).includes(NAME), 'Compteur → Autres usages : le nom de test est déjà là');
    await goto(page, 'parametres-sources');
    // the first Shelly clamp (a channel of the clamp meter; the Meross plugs come after it)
    const input = page.locator('#view input[data-shelly-name]').first();
    await input.waitFor({ timeout: 15000 });
    await input.fill(NAME);
    await input.press('Tab'); // the change event
    await goto(page, 'compteur-autres');
    const named = await until(page, async () => ((await parts()).includes(NAME) ? 'ok' : (await parts()).replace(/\s+/g, ' ').slice(0, 160)));
    check(named === 'ok', `Compteur → Autres usages : le nom donné à la pince n’est pas appliqué sans recharger (« ${named} »)`);
    await ctx.close();
  }
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Sources : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Sources (premier écran, diagnostic dans État des données, pic au Compteur, nom de pince sans recharger) : OK');
