// #770, #752: the smart-plug lines of « État des sources » and of the first launch, on three
// made-up homes (collector/fixtures.py): « shelly-seul » (the demo without its Meross plugs, #703),
// the demo (Shelly and Meross plugs since #703), « meross-seul » (the
// household's case: Meross plugs only, the state of the source written by the collector's own
// path) and « sans-prise » (no plug at all). Checked, on what is painted:
// - each home sees the line of each brand it has, and never the line of a brand it has not;
// - the Meross line says its last success and its note, like the other sources;
// - a home without any plug sees one generic line « Prises connectées — non configuré » (label
//   proposed, to confirm), which leads to the identifiers: « Ajouter des prises », in État des
//   données (#751: the only « État des sources »), to the Meross field of ⚙ Sources, shown and focused;
// - ⚙ Sources de données has the Meross group (e-mail, masked password), like the other groups;
// - the first launch (« Vos sources de données ») follows the same rule;
// - axe clean on ⚙ Sources de données; nothing sticks out at 360 px with text at 200 %.
// Run after `npm run build`: node e2e/prises.mjs   (port E2E_PORT; the fixtures are made if absent)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { SHOT, capturesOut } from './captures.mjs';
import { frames, goto, openData, openDemo, ready, seedStorage, seriousAxe, serveFixtureAsData, startPreview } from './lib.mjs';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(WEB, 'dist/demo-fixtures');
for (const f of ['shelly-seul', 'meross-seul', 'sans-prise']) {
  if (!existsSync(join(FIXTURES, f, 'meta.enc.json'))) execFileSync('python3', ['-m', 'collector', 'fixtures', '-o', FIXTURES, f], { cwd: join(WEB, '..'), stdio: 'inherit' });
}
const OUT = capturesOut(); // #583: e2e/screenshots/ only in the CI's font
const LABELS = ['Prises Meross', 'Prises Shelly', 'Prises connectées'];
const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4207));
const browser = await chromium.launch();

/**
 * The plug lines of the list `where` (« sources » or « etat »), as painted: for each line whose
 * label starts it, its text once scrolled into view, and whether its label is the element painted
 * at its centre (not hidden, not covered). Polled until the list is there (AGENTS.md §4).
 */
async function plugLinesPainted(page, where) {
  for (let i = 0; i < 40; i++) {
    const lines = await page.evaluate(
      ({ where, labels }) => {
        // the list of the page (not a new attribute: the test must read the same list before #770)
        const ul = document.querySelector(where === 'etat' ? '#sources-fold ul.status-list' : '#view section.card ul.status-list');
        if (!ul) return null;
        return [...ul.querySelectorAll(':scope > li')]
          .map((li) => ({ li, text: li.innerText.replace(/\s+/g, ' ').trim() }))
          .filter(({ text }) => labels.some((l) => text.startsWith(l)))
          .map(({ li, text }) => {
            li.scrollIntoView({ block: 'center' });
            const r = li.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + Math.min(r.width / 2, 40), r.y + r.height / 2);
            // #733: the state of the line is an icon of the sprite (check, todo, bang), not a glyph
            const mark = li.querySelector(':scope > span[aria-hidden="true"] > svg.icon use')?.getAttribute('href')?.replace('#i-', '') ?? '';
            return { text, mark, painted: r.width > 0 && !!hit && li.contains(hit) };
          });
      },
      { where, labels: LABELS },
    );
    if (lines) return lines;
    await frames(page);
  }
  return [];
}

/** #751: « État des sources » is in État des données only: its plug lines, the fold opened. */
async function etatLines(page) {
  await goto(page, 'etat');
  await page.evaluate(() => (document.getElementById('sources-fold').open = true));
  return plugLinesPainted(page, 'etat');
}

/** The lines named `label` among `lines`. */
const named = (lines, label) => lines.filter((l) => l.text.startsWith(label));

/** The rows of the first launch, step 3 (« Vos sources de données »), as painted. */
async function onboardingRows(page) {
  await goto(page, 'bienvenue-3');
  return page.evaluate(() =>
    [...document.querySelectorAll('#view li')].map((li) => {
      li.scrollIntoView({ block: 'center' });
      const r = li.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { text: li.innerText.replace(/\s+/g, ' ').trim(), painted: !!hit && li.contains(hit), href: li.querySelector('a')?.getAttribute('href') ?? '' };
    }),
  );
}

async function demoPage(fixture) {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${fixture ?? 'démo'} : erreur JS ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${fixture ?? 'démo'} : console ${m.text()}`));
  await openDemo(page, base, fixture);
  return { ctx, page };
}

try {
  // 1. Shelly plugs only (the demo without its Meross plugs)
  {
    const { ctx, page } = await demoPage('shelly-seul');
    const lines = await etatLines(page);
    check(named(lines, 'Prises Shelly').length === 1 && named(lines, 'Prises Shelly')[0].painted, `shelly-seul : « Prises Shelly » absente ou recouverte (${JSON.stringify(lines)})`);
    check(/^Prises Shelly dernier succès le /.test(named(lines, 'Prises Shelly')[0]?.text ?? '') && named(lines, 'Prises Shelly')[0]?.mark === 'check', `shelly-seul : « Prises Shelly » ne dit pas son dernier succès (${named(lines, 'Prises Shelly')[0]?.text})`);
    check(!named(lines, 'Prises Meross').length, 'shelly-seul : « Prises Meross » affichée sans prise Meross');
    check(!named(lines, 'Prises connectées').length, 'shelly-seul : la ligne générique est affichée alors que Shelly est configuré');
    const rows = await onboardingRows(page);
    check(rows.some((r) => /^Prises Shelly gros appareils actif$/.test(r.text) && r.painted), `shelly-seul, premier lancement : « Prises Shelly … actif » absente (${rows.map((r) => r.text).join(' | ')})`);
    check(!rows.some((r) => /Prises Meross|Prises connectées/.test(r.text)), 'shelly-seul, premier lancement : une autre ligne de prises');
    await ctx.close();
  }

  // 1bis. #703: the published demo, both brands (its Meross plugs written by the collection itself)
  {
    const { ctx, page } = await demoPage(null);
    const lines = await etatLines(page);
    for (const label of ['Prises Shelly', 'Prises Meross']) {
      check(named(lines, label).length === 1 && named(lines, label)[0].painted, `démo : « ${label} » absente ou recouverte (${JSON.stringify(lines)})`);
    }
    check(/^Prises Meross dernier succès le /.test(named(lines, 'Prises Meross')[0]?.text ?? '') && named(lines, 'Prises Meross')[0]?.mark === 'check', `démo : « Prises Meross » ne dit pas son dernier succès (${named(lines, 'Prises Meross')[0]?.text})`);
    const note = await page.evaluate(() => {
      const li = [...document.querySelectorAll('#sources-fold ul.status-list > li')].find((l) => /Prises Meross/.test(l.textContent));
      const next = li?.nextElementSibling;
      return next?.classList.contains('hint') ? next.textContent.trim() : '';
    });
    // the note as the collection wrote it, the week reported at 0 Wh counted, never kept
    check(/^3 prises, 3 en ligne, 2 avec historique.*7 à 0\sWh non gardés/.test(note), `démo : la note de la source Meross n'est pas sous sa ligne (« ${note} »)`);
    check(!named(lines, 'Prises connectées').length, 'démo : la ligne générique est affichée alors que les prises sont configurées');
    await ctx.close();
  }

  // 2. Meross plugs only (the household's case)
  {
    const { ctx, page } = await demoPage('meross-seul');
    const lines = await etatLines(page);
    const meross = named(lines, 'Prises Meross');
    check(meross.length === 1 && meross[0].painted, `meross-seul : « Prises Meross » absente ou recouverte (${JSON.stringify(lines)})`);
    check(/^Prises Meross dernier succès le /.test(meross[0]?.text ?? '') && meross[0]?.mark === 'check', `meross-seul : « Prises Meross » ne dit pas son dernier succès (${meross[0]?.text})`);
    check(!named(lines, 'Prises Shelly').length, `meross-seul : « Prises Shelly » est affichée (${JSON.stringify(lines)})`);
    check(!named(lines, 'Prises connectées').length, 'meross-seul : la ligne générique est affichée');
    const note = await page.evaluate(() => {
      const li = [...document.querySelectorAll('#sources-fold ul.status-list > li')].find((l) => /Prises Meross/.test(l.textContent));
      const next = li?.nextElementSibling;
      return next?.classList.contains('hint') ? next.textContent.trim() : '';
    });
    check(/^3 prises, 2 en ligne, 2 avec historique/.test(note), `meross-seul : la note de la source Meross n'est pas sous sa ligne (« ${note} »)`);
    const rows = await onboardingRows(page);
    check(rows.some((r) => /^Prises Meross électroménager actif$/.test(r.text) && r.painted), `meross-seul, premier lancement : « Prises Meross … actif » absente (${rows.map((r) => r.text).join(' | ')})`);
    check(!rows.some((r) => /Prises Shelly|Prises connectées/.test(r.text)), 'meross-seul, premier lancement : une ligne Shelly ou générique');
    await goto(page, 'parametres-sources');
    await page.screenshot({ path: `${OUT}/${SHOT}prises-meross-seul.png` });
    await ctx.close();
  }

  // 3. No plug at all, in the demo: one generic line, which leads to ⚙ Sources de données
  {
    const { ctx, page } = await demoPage('sans-prise');
    await goto(page, 'etat');
    await page.evaluate(() => (document.getElementById('sources-fold').open = true));
    const etat = await plugLinesPainted(page, 'etat');
    check(etat.length === 1 && /^Prises connectées non configuré Ajouter des prises$/.test(etat[0].text) && etat[0].mark === 'todo' && etat[0].painted, `sans-prise, État des données : « ${etat.map((l) => l.text).join(' | ')} »`);
    await page.locator('#sources-fold ul.status-list a[href="#parametres-sources"]').click();
    await frames(page);
    await ready(page);
    check((await page.evaluate(() => location.hash)) === '#parametres-sources', 'sans-prise : « Ajouter des prises » ne mène pas à ⚙ Sources de données');
    const rows = await onboardingRows(page);
    const generic = rows.filter((r) => /^Prises connectées/.test(r.text));
    check(generic.length === 1 && /Meross ou Shelly, facultatif à activer/.test(generic[0].text) && generic[0].href === '#parametres-sources' && generic[0].painted, `sans-prise, premier lancement : « ${rows.map((r) => `${r.text} → ${r.href}`).join(' | ')} »`);
    check(!rows.some((r) => /Prises Shelly|Prises Meross/.test(r.text)), 'sans-prise, premier lancement : une ligne d’une marque absente');
    await ctx.close();
  }

  // 4. No plug, as real data (⚙ Sources has its identifiers): « Ajouter des prises » → the Meross field
  {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    await seedStorage(ctx, { state: '{}' }); // a device already used: no first launch
    await serveFixtureAsData(ctx, base, join(FIXTURES, 'sans-prise'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`sans-prise (données) : erreur JS ${e.message}`));
    // #782: a home without Shelly has no shelly.enc.json and the app no longer asks for it
    // (plug-sources.ts plugConfigured): no request, no 404, nothing in the console.
    const missing = [];
    const asked = [];
    page.on('request', (r) => /\/data\/shelly\.enc\.json$/.test(new URL(r.url()).pathname) && asked.push(r.url()));
    page.on('response', (r) => r.status() === 404 && missing.push(new URL(r.url()).pathname.replace(/^.*\/data\//, 'data/')));
    page.on('console', (m) => m.type() === 'error' && errors.push(`sans-prise (données) : console ${m.text()}`));
    await openData(page, base, 'demo', 'etat');
    // #751: the line is in État des données only; its link leads to the Meross field of ⚙ Sources
    const lines = await etatLines(page);
    check(lines.length === 1 && /^Prises connectées non configuré Ajouter des prises$/.test(lines[0].text) && lines[0].mark === 'todo' && lines[0].painted, `sans-prise, État des données : « ${lines.map((l) => l.text).join(' | ')} »`);
    await page.locator('#sources-fold [data-go-field="MEROSS_EMAIL"]').click();
    await frames(page);
    await ready(page);
    check((await page.evaluate(() => location.hash)) === '#parametres-sources', 'sans-prise (données) : « Ajouter des prises » ne mène pas à ⚙ Sources de données');
    const group = await page.evaluate(() => {
      const fs = document.querySelector('#secrets-form fieldset[data-group="meross"]');
      if (!fs) return null;
      const inputs = [...fs.querySelectorAll('input')].map((i) => `${i.name}:${i.type}`);
      return { legend: fs.querySelector('legend')?.textContent ?? '', inputs, help: fs.querySelector('.hint')?.textContent ?? '' };
    });
    check(!!group && group.legend === 'Prises connectées Meross (facultatif)', `⚙ Sources : pas de groupe Meross (${JSON.stringify(group)})`);
    check(group?.inputs.join(' ') === 'MEROSS_EMAIL:text MEROSS_PASSWORD:password', `⚙ Sources : champs Meross « ${group?.inputs.join(' ')} »`);
    check(/sans double authentification/.test(group?.help ?? ''), `⚙ Sources : l'aide Meross ne dit pas « sans double authentification » (${group?.help})`);
    let reached = '';
    for (let i = 0; i < 40 && reached !== 'ok'; i++) {
      reached = await page.evaluate(() => {
        const input = document.querySelector('#secrets-form input[name="MEROSS_EMAIL"]');
        const r = input.getBoundingClientRect();
        if (r.top < 0 || r.bottom > innerHeight) return `hors de l'écran (${Math.round(r.top)} px)`;
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (hit !== input && !input.closest('label')?.contains(hit)) return `recouvert par ${hit?.tagName}`;
        const a = document.activeElement;
        return a === input || (a?.tagName === 'FIELDSET' && a.contains(input)) ? 'ok' : `focus sur ${a?.tagName}`;
      });
      if (reached !== 'ok') await frames(page);
    }
    check(reached === 'ok', `sans-prise : « Ajouter des prises » n'amène pas au champ Meross (${reached})`);
    for (const v of await seriousAxe(page)) errors.push(`sans-prise, ⚙ Sources : axe ${v.id} → ${v.targets.join(' | ')}`);
    await page.screenshot({ path: `${OUT}/${SHOT}prises-sans-prise.png` });
    // 360 px, text at 200 %, the widest font (A6): nothing sticks out of the window
    await page.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    await frames(page);
    const out = await page.evaluate(() =>
      [...document.querySelectorAll('#view *')]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .filter((el) => {
          for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
          return true;
        })
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    );
    check(!out.length, `sans-prise, ⚙ Sources à 360 px, texte 200 % : dépasse de l'écran : ${out.join(', ')}`);
    check(!asked.length, `sans-prise (données) : shelly.enc.json demandé sans Shelly configuré (#782)`);
    check(!missing.length, `sans-prise (données) : fichiers absents ${missing.join(', ')}`);
    await ctx.close();
  }
} catch (err) {
  errors.push(`exception : ${err?.stack ?? err}`);
} finally {
  await browser.close();
  stop();
}
if (errors.length) {
  console.error(`Prises : ${errors.length} échec(s)\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('Prises (Meross seul, Shelly seul, sans prise) : OK');
