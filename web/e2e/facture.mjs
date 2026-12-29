// #802, #801: the whole bill of the home, the monthly payments and the budget alert, on the demo.
// Checked, as a person would do it (the fields are typed, the links touched):
// - Accueil (iPhone 13): ONE tile « Facture du logement, <période>, abonnement compris » in place of
//   « Fin d'année estimée », painted, with the regularisation the demo's payments lead to; no
//   budget card on the Accueil any more, and the Accueil still holds in its three screens (#311);
// - the tile leads to Outils → « Ma facture », which says the same total and
//   the same regularisation, whose lines add up (energy + subscription = billed so far), and the
//   budget with its scope;
// - ⚙ Objectifs et alertes: a payment typed changes the regularisation at once (to pay, then
//   refunded), the same amount on the three screens; emptied, the tile asks the question and the
//   bill is told over the calendar year; a payment typed before its month is kept in the field;
// - a budget under the projection puts ONE row « Budget … dépassé en projection » in « À faire »,
//   which opens the page of the bill; the row stays while the projection is above the budget
//   (hysteresis), is not there on a device that never saw the alert within the margin, and leaves
//   once the budget is above the projection;
// - with twelve days of data (fixture quelques-jours): a reason in words, never a bill of 0 €;
// - axe on the three screens; at 360 px with text at 200 % (DejaVu Sans, the CI's font) nothing
//   sticks out of the window.
// Run after `npm run build`: node e2e/facture.mjs   (port E2E_PORT; the fixtures are made if absent)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices } from 'playwright';
import { measureHeight } from './hauteurs-limites.mjs';
import { dataFixtures, frames, goto, openData, openDemo, ready, seedStorage, seriousAxe, serveFixtureAsData, startPreview } from './lib.mjs';

const errors = [];
const check = (ok, msg) => ok || errors.push(msg);
const { base, stop } = await startPreview(Number(process.env.E2E_PORT ?? 4203));
const browser = await chromium.launch();
// The fixtures are dated from today (collector/fixtures.py, Europe/Paris): twelve days, up to
// yesterday. The expected words follow the same day, never a date written here.
function readScope(day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' })) {
  const today = Date.parse(day);
  const [first, last] = [12, 1].map((back) => new Date(today - back * 86_400_000));
  const to = last.getUTCDate();
  const month = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0)).getUTCDate();
  const ord = (d) => (d === 1 ? '1er' : String(d));
  // twelve days that started before this month: the month is read from its first day
  const from = first.getUTCMonth() === last.getUTCMonth() ? first.getUTCDate() : 1;
  const span = from > 1 ? `relevé du ${from} au ${ord(to)}` : `du 1er au ${ord(to)}`;
  const read = to - from + 1;
  return to < month ? `${read === 1 ? `le ${ord(to)}` : span} (${read} jour${read > 1 ? 's' : ''} sur ${month})` : span;
}

const IPHONE = { ...devices['iPhone 13'], deviceScaleFactor: 1 };

/** A page of a new device (empty storage), on the demo or one of its fixtures. */
async function device(opts = IPHONE, fixture = null, what = 'démo') {
  const context = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`console (${what}) : ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`erreur de page (${what}) : ${e.message}`));
  await openDemo(page, base, fixture);
  return page;
}

/** Is the element painted where it is (its centre, once scrolled into view, hits it)? Polled (A3). */
async function painted(page, css) {
  let state = '?';
  for (let i = 0; i < 20 && state !== 'peint'; i++) {
    if (i) await frames(page);
    state = await page.evaluate((css) => {
      const el = document.querySelector(css);
      if (!el) return 'absent';
      el.scrollIntoView({ block: 'center' });
      const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return 'vide';
      const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2);
      return hit && (hit === el || el.contains(hit)) ? 'peint' : `recouvert par ${hit?.tagName ?? 'rien'}`;
    }, css);
  }
  return state;
}

const text = async (page, css) => ((await page.locator(css).count()) ? (await page.locator(css).first().innerText()).replace(/[\s\u00a0\u202f]+/g, ' ').trim() : '');
/** The first amount of a text, in euros (« ≈ 2 115 € » → 2115). */
const euros = (s) => {
  const m = /(\d[\d ]*)\s?€/.exec(s);
  return m ? Number(m[1].replace(/ /g, '')) : null;
};
/** Type a value in a field as a person does: typed, then left (the `change` the app listens to). */
async function type(page, css, value) {
  await page.locator(css).fill(value);
  await page.locator(css).blur();
  await frames(page);
  await ready(page);
}
const sticksOut = (page, css) =>
  page.evaluate(
    (css) =>
      [...document.querySelectorAll(css)]
        .filter((el) => el.getClientRects().length && el.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} (+${Math.round(el.getBoundingClientRect().right - window.innerWidth)} px)`)
        .slice(0, 3),
    css,
  );

try {
  // ---------------------------------------------------------------- 1. the tile of the Accueil
  const page = await device();
  await goto(page, 'accueil');
  check((await painted(page, '#home-bill .kpi-value')) === 'peint', `Accueil : tuile « Facture du logement » non peinte (${await painted(page, '#home-bill .kpi-value')})`);
  const label = await text(page, '#home-bill .t-tile');
  check(/^Facture du logement, mars 2026 à févr\. 2027, abonnement compris$/.test(label), `Accueil : le libellé de la tuile ne dit pas sa période et son périmètre (« ${label} »)`);
  const tileTotal = euros(await text(page, '#home-bill .kpi-value'));
  check(!!tileTotal && tileTotal > 500, `Accueil : montant de la facture prévue (« ${await text(page, '#home-bill .kpi-value')} »)`);
  const tileSub = await text(page, '#home-bill .kpi-sub');
  check(/dont novembre, au 8\s: \d+\s€/.test(tileSub), `Accueil : le mois en cours manque à la tuile (« ${tileSub} »)`);
  const tileLine = await text(page, '#home-bill a');
  check(/^Régularisation\s: ≈\s\d[\d ]* € à payer en mars$/.test(tileLine), `Accueil : régularisation attendue de la démo (« ${tileLine} »)`);
  check((await page.locator('#year-end').count()) === 0, 'Accueil : « Fin d’année estimée » à côté de la facture du logement (une seule tuile de projection)');
  check((await page.locator('#view .kpi .t-tile', { hasText: 'Facture du logement' }).count()) === 1, 'Accueil : plus d’une tuile « Facture du logement »');
  check((await page.locator('#budget-card').count()) === 0, 'Accueil : la carte Budget y est encore (elle est sur la page de la facture)');
  check((await page.locator('#todo a[href="#outils-facture"]').count()) === 0, 'Accueil : ligne « Budget dépassé » alors que le budget de la démo tient');
  const h = await measureHeight(page, 'accueil', 'iphone');
  check(h.ok, h.message);
  for (const v of await seriousAxe(page)) errors.push(`Accueil : axe ${v.id} → ${v.targets.join(' | ')}`);

  // ---------------------------------------------------------------- 2. the tile leads to the detail
  await page.locator('#home-bill a').click();
  await ready(page);
  check((await page.evaluate(() => location.hash)) === '#outils-facture', `la tuile ne mène pas à la facture (${await page.evaluate(() => location.hash)})`);
  for (const css of ['#bill-total', '#bill-due', '#budget-card .delta']) check((await painted(page, css)) === 'peint', `Facture du logement : ${css} non peint (${await painted(page, css)})`);
  check(euros(await text(page, '#bill-total')) === tileTotal, `la page dit ${await text(page, '#bill-total')} et la tuile ${tileTotal} €`);
  const due = await text(page, '#bill-due');
  check(tileLine.toLowerCase().endsWith(due.toLowerCase()), `régularisation : la page dit « ${due} », la tuile « ${tileLine} »`);
  const lines = await page.locator('#bill-card .bill-lines > div').evaluateAll((rows) => rows.map((r) => [r.querySelector('dt').firstChild.textContent.trim(), r.querySelector('dd').textContent.replace(/[\s\u00a0\u202f]+/g, ' ')]));
  const amount = (name) => euros(lines.find(([k]) => k.startsWith(name))?.[1] ?? '');
  const [energy, sub, billed, rest, planned] = ['Énergie', 'Abonnement', 'Facturé', 'Reste attendu', 'Facture prévue'].map(amount);
  check([energy, sub, billed, rest, planned].every((v) => v !== null && v > 0), `Facture du logement : une ligne manque ou vaut 0 (${JSON.stringify(lines)})`);
  check(Math.abs(energy + sub - billed) <= 1, `énergie ${energy} € + abonnement ${sub} € ≠ facturé ${billed} €`);
  check(Math.abs(billed + rest - planned) <= 1 && planned === tileTotal, `facturé ${billed} € + reste ${rest} € ≠ facture prévue ${planned} € (tuile : ${tileTotal} €)`);
  const paid = await text(page, '#bill-plan .bill-lines');
  check(/Mensualités de la période 11 × 180\s€ 1\s980\s€/.test(paid), `mensualités de la période de la démo (« ${paid} »)`);
  const budget = await text(page, '#budget-card');
  check(/facture du logement, abonnement compris/.test(budget) && /de marge/.test(budget), `Budget : périmètre ou marge absents (« ${budget} »)`);
  const yearEnd = euros(/fin d'année ≈\s(\d[\d ]* €)/.exec(budget)?.[1] ?? '');
  check(!!yearEnd, `Budget : fin d'année illisible (« ${budget} »)`);
  for (const v of await seriousAxe(page)) errors.push(`Facture du logement : axe ${v.id} → ${v.targets.join(' | ')}`);

  // ---------------------------------------------------------------- 3. typing a monthly payment
  await page.locator('#bill-plan a', { hasText: 'Changer ma mensualité' }).click();
  await ready(page);
  check((await page.evaluate(() => location.hash)) === '#parametres-objectifs', '« Changer ma mensualité » ne mène pas à ⚙ Objectifs et alertes');
  check((await painted(page, '#plan-monthly')) === 'peint', 'Objectifs : champ « Mensualité » non peint');
  for (const v of await seriousAxe(page)) errors.push(`Objectifs : axe ${v.id} → ${v.targets.join(' | ')}`);
  await type(page, '#plan-monthly', '150');
  await page.locator('#plan-change').click(); // #1052: the demo's payment changes
  await frames(page);
  await ready(page);
  // the months gone at 180 € are kept; emptied: the plan was always at 150 €
  check(Number(await page.locator('#plan-paid').inputValue()) % 180 === 0 && (await page.locator('#plan-paid').inputValue()) !== '', 'mensualité de la démo changée : les mois passés ne sont pas retenus à 180 €');
  await type(page, '#plan-paid', '');
  const said = await text(page, '#plan-result');
  const expected = tileTotal - 150 * 11;
  check(/à payer en mars/.test(said) && Math.abs(euros(said) - expected) <= 1, `150 € par mois : attendu ≈ ${expected} € à payer en mars, lu « ${said} »`);
  const next = euros(/facture égale\s: (\d[\d ]* €) par mois/.exec(said)?.[1] ?? '');
  check(next !== null && Math.abs(next - Math.ceil(tileTotal / 11)) <= 1, `période suivante : ≈ ${Math.ceil(tileTotal / 11)} € par mois attendus (« ${said} »)`);
  // what settles THIS period: the payments left carry the whole gap (none left in the last month)
  const settle = /Pour solder d’ici là\s: (\d[\d ]* €) par mois sur (?:les (\d+) mensualités qui restent|la mensualité qui reste)/.exec(said);
  const month = Number(await page.evaluate(() => new Date().getMonth()));
  if (settle) {
    const left = Number(settle[2] ?? 1);
    check(Math.abs((euros(settle[1]) - 150) * left - expected) <= left + 1, `solde : ${settle[1]} sur ${left} mensualités ne couvre pas ${expected} € (« ${said} »)`);
  } else check(month === 1 || month === 2, `aucune mensualité pour solder la période en cours (« ${said} »)`);
  // the payment changed on the way: what is already paid is typed, and counted as such
  await type(page, '#plan-paid', '1000');
  const kept = await text(page, '#plan-card');
  if (settle) check(new RegExp(`qui suivent couvrent ${1000 + 150 * Number(settle[2] ?? 1)}\\s€`).test(kept.replace(/(\d)\s(\d{3})/g, '$1$2')), `déjà versé : 1 000 € et les mensualités qui restent attendus (« ${kept} »)`);
  check(/Ce qui est déjà versé et les mensualités de 150\s€ qui suivent couvrent/.test(kept), `déjà versé : non compté (« ${kept} »)`);
  await type(page, '#plan-paid', '');
  check((await text(page, '#plan-result')) === said, 'déjà versé effacé : le résultat ne revient pas');
  await goto(page, 'accueil');
  check(euros(await text(page, '#home-bill a')) === euros(said), `Accueil : « ${await text(page, '#home-bill a')} » après la saisie, Objectifs disait « ${said} »`);
  await goto(page, 'outils-facture');
  check(euros(await text(page, '#bill-due')) === euros(said), `Facture du logement : « ${await text(page, '#bill-due')} » après la saisie`);
  // a payment above the bill: a refund
  await goto(page, 'parametres-objectifs');
  await type(page, '#plan-monthly', '250');
  // #1052: a correction or a change? asked, painted, and nothing moves until answered
  check((await painted(page, '#plan-change')) === 'peint', 'mensualité modifiée : « correction ou changement ? » non posée');
  check((await text(page, '#plan-result')) === said, 'mensualité modifiée : enregistrée avant la réponse');
  await page.locator('#plan-change').click();
  await frames(page);
  await ready(page);
  // the months gone stay at 150 €: said in the field, and emptied for a plan that never changed
  check((await page.locator('#plan-paid').inputValue()) !== '', 'mensualité changée en route : rien de retenu dans « Déjà versé »');
  await type(page, '#plan-paid', '');
  check(/≈\s\d[\d ]* € remboursés en mars/.test(await text(page, '#plan-result')), `250 € par mois : un remboursement attendu (« ${await text(page, '#plan-result')} »)`);
  // #1052: a mistyped payment, corrected: nothing was ever paid at it
  const before = await text(page, '#plan-result');
  for (const eur of ['2500', '250']) {
    await type(page, '#plan-monthly', eur);
    await page.locator('#plan-fix').click();
    await frames(page);
    await ready(page);
  }
  check((await text(page, '#plan-result')) === before && (await page.locator('#plan-paid').inputValue()) === '', `mensualité mal tapée puis corrigée : « ${await text(page, '#plan-result')} » au lieu de « ${before} »`);
  // #1052: while the question waits, the other fields are saved with the OLD payment
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith(':bill-plan:demo')))));
  const settled = async () => {
    await frames(page);
    await ready(page);
  };
  const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
  // typed at the keyboard: Tab reaches the question, though it was drawn after the Tab
  await page.locator('#plan-monthly').fill('2500');
  await page.locator('#plan-monthly').press('Tab');
  await settled();
  check((await focused()) === 'plan-fix', `Tab après la mensualité : focus sur « ${await focused()} » au lieu de la question`);
  for (const [what, act, field, value] of [
    ['le mois', () => page.locator('#plan-month').selectOption('5'), 'month', 5],
    ['le nombre', () => page.locator('#plan-count').selectOption('12'), 'count', 12],
    ['« Déjà versé »', () => type(page, '#plan-paid', '500'), 'paid', 500],
  ]) {
    await act();
    await settled();
    const s = await saved();
    check(s.monthly === 250 && (field === 'paid' ? s.paid?.eur : s[field]) === value, `question en attente, ${what} changé : enregistré ${JSON.stringify(s)}`);
    check((await painted(page, '#plan-which')) === 'peint' && (await page.locator('#plan-monthly').inputValue()) === '2500', `question en attente, ${what} changé : la question ou la saisie a disparu`);
  }
  // answered at the keyboard: the focus goes to the title of the card, not to <body>
  for (const button of ['#plan-fix', '#plan-change']) {
    if (button === '#plan-change') await type(page, '#plan-monthly', '2500');
    await page.locator(button).press('Enter');
    await settled();
    check((await focused()) === 'plan-title', `réponse ${button} : focus sur « ${await focused()} »`);
    check((await saved()).monthly === 2500, `réponse ${button} : la saisie n'est pas enregistrée`);
    if (button === '#plan-fix') {
      await type(page, '#plan-monthly', '250');
      await page.locator('#plan-fix').click();
      await settled();
    }
  }
  await type(page, '#plan-monthly', '250');
  await page.locator('#plan-fix').click();
  await settled();
  await type(page, '#plan-paid', '');
  await page.locator('#plan-count').selectOption('11');
  await settled();
  await page.locator('#plan-month').selectOption('3');
  await settled();
  // another month: another period
  await page.locator('#plan-month').selectOption('7');
  await frames(page);
  await ready(page);
  check(/en juillet/.test(await text(page, '#plan-result')) && /juil\. 2026 à juin 2027/.test(await text(page, '#plan-card')), `régularisation en juillet : période attendue « juil. 2026 à juin 2027 » (« ${await text(page, '#plan-card')} »)`);
  // emptied: no plan, the tile asks the question, the bill is the calendar year's
  await type(page, '#plan-monthly', '');
  check((await page.locator('#plan-result').count()) === 0, `mensualité effacée : une régularisation reste affichée (« ${await text(page, '#plan-result')} »)`);
  await goto(page, 'accueil');
  check((await text(page, '#home-bill a')) === 'Ma mensualité est-elle la bonne ?' && /^Facture du logement, 2026, abonnement compris$/.test(await text(page, '#home-bill .t-tile')), `sans mensualité : tuile « ${await text(page, '#home-bill .t-tile')} » / « ${await text(page, '#home-bill a')} »`);
  check(euros(await text(page, '#home-bill .kpi-value')) === yearEnd, `sans mensualité : la tuile dit ${await text(page, '#home-bill .kpi-value')}, le budget de l'année ${yearEnd} €`);
  // a payment typed before its month stays in the field, and says nothing yet
  await goto(page, 'parametres-objectifs');
  await type(page, '#plan-monthly', '200');
  check((await page.locator('#plan-monthly').inputValue()) === '200' && (await page.locator('#plan-result').count()) === 0, 'mensualité saisie avant le mois : le champ est vidé, ou une régularisation est dite sans mois');
  await page.locator('#plan-month').selectOption('3');
  await frames(page);
  await ready(page);
  check(/en mars/.test(await text(page, '#plan-result')), `mois choisi après la mensualité : « ${await text(page, '#plan-result')} »`);

  // ---------------------------------------------------------------- 4. the budget alert
  const row = '#todo a[href="#outils-facture"]';
  const setBudget = async (p, value) => {
    await goto(p, 'parametres-objectifs');
    await type(p, '#budget-input', String(value));
  };
  await setBudget(page, yearEnd - 600);
  check(/Facture du logement, abonnement compris\./.test(await text(page, '#money-card')) && /au-dessus du budget/.test(await text(page, '#money-card')), `budget sous la projection : Objectifs ne le dit pas (« ${await text(page, '#money-card')} »)`);
  await goto(page, 'accueil');
  check((await painted(page, row)) === 'peint', `budget dépassé : ligne « À faire » non peinte (${await painted(page, row)})`);
  const todo = await text(page, row);
  check(/Budget 2026 dépassé en projection/.test(todo) && /Facture du logement, abonnement compris\s: ≈\s\d[\d ]* € prévus pour un budget de \d[\d ]* €\./.test(todo), `ligne « À faire » du budget (« ${todo} »)`);
  check((await page.locator(row).count()) === 1, 'budget dépassé : plus d’une ligne');
  for (const v of await seriousAxe(page)) errors.push(`Accueil, budget dépassé : axe ${v.id} → ${v.targets.join(' | ')}`);
  await page.locator(row).click();
  await ready(page);
  check(/au-dessus du budget/.test(await text(page, '#budget-card')), `la ligne mène à un budget qui ne dit pas le dépassement (« ${await text(page, '#budget-card')} »)`);
  // within the margin (3 % above the budget): the alert that was on stays…
  const near = Math.round(yearEnd / 1.03);
  await goto(page, 'accueil'); // the alert is known on this device
  await page.evaluate((near) => {
    // the budget moved without its field (the field starts the alert afresh): as a projection that came down would
    const key = Object.keys(localStorage).find((k) => k.endsWith(':budget:demo'));
    localStorage.setItem(key, String(near));
  }, near);
  await page.reload();
  await page.getByRole('button', { name: /données de démonstration/ }).click();
  await ready(page, 60000);
  await goto(page, 'accueil');
  check((await page.locator(row).count()) === 1, `projection 3 % au-dessus du budget, alerte déjà allumée : la ligne a disparu (hystérésis)`);
  // … and does not start on a device that never saw it
  const other = await device();
  await setBudget(other, near);
  await goto(other, 'accueil');
  check((await other.locator(row).count()) === 0, 'projection 3 % au-dessus du budget, jamais alertée : la ligne apparaît sous la marge');
  await other.context().close();
  // back under the budget: the row leaves
  await setBudget(page, yearEnd + 100);
  await goto(page, 'accueil');
  check((await page.locator(row).count()) === 0, 'budget au-dessus de la projection : la ligne reste');
  // the first budget, on heating and hot water, still says its scope
  await goto(page, 'parametres-objectifs');
  await page.locator('#budget-scope').selectOption('heat');
  await frames(page);
  await ready(page);
  check(/Chauffage et eau chaude, hors abonnement\./.test(await text(page, '#money-card')), `budget sur le chauffage : périmètre non dit (« ${await text(page, '#money-card')} »)`);
  await page.context().close();

  // ---------------------------------------------------------------- 5. nothing invented
  const fixtures = dataFixtures();
  check(fixtures.includes('quelques-jours'), 'fixture quelques-jours absente');
  for (const fixture of ['quelques-jours'].filter((f) => fixtures.includes(f))) {
    const p = await device(IPHONE, fixture, fixture);
    await goto(p, 'outils-facture');
    const card = await text(p, '#bill-card');
    check((await p.locator('#bill-total').count()) === 0 && (await p.locator('#bill-card .alert').count()) === 1, `${fixture} : une facture prévue est affichée, ou aucune raison n’est dite (« ${card} »)`);
    check(!/(^|[^\d])0\s€/.test(await text(p, '#view')), `${fixture} : un montant de 0 € sur la page de la facture (« ${await text(p, '#view')} »)`);
    await goto(p, 'accueil');
    check((await p.locator('#home-bill').count()) === 0, `${fixture} : tuile « Facture du logement » sans facture`);
    // twelve days read: no screen counts the days before, compares with a year never read, or concludes
    const scope = await text(p, '#view');
    check(scope.includes(readScope()), `${fixture} : portée de l’Accueil, « ${readScope()} » attendu (« ${scope.slice(0, 200)} »)`);
    for (const [hash, wanted] of [
      ['historique-changements', /Pas encore de comparaison : les relevés commencent le/],
      ['historique-jours', /Trop peu de jours de chauffage relevés/],
      ['outils-consigne', /Pas encore de simulation/],
      ['outils-pac', /Pas encore de simulation/],
      ['outils-depart', /Économie pas encore connue/],
      ['outils-offres', /Pas encore de comparaison : 12 jours de relevés/],
    ]) {
      await goto(p, hash);
      const said = await text(p, '#view');
      check(wanted.test(said), `${fixture}, #${hash} : conclusion sur douze jours (« ${said.slice(0, 300)} »)`);
    }
    // m-1 (v3.2): the watts come from twelve nights, the amount is said as a year at that level
    await goto(p, 'outils-economies');
    await p.waitForFunction(() => /W en permanence/.test(document.querySelector('#view a[href="#usages-veille"] .s')?.textContent ?? ''), null, { timeout: 20000 });
    const standby = await text(p, '#view a[href="#usages-veille"] .s');
    check(/sur une année à ce niveau/.test(standby) && !/par an/.test(standby), `${fixture} : ligne « Veille » (« ${standby} »)`);
    await p.context().close();
  }

  // ---------------------------------------------------------------- 5 bis. the first days of a month (#1064, L2)
  // Twelve days read on the 1st (they end with the month before) and on the 2nd (one day of the month):
  // the fixture is made as of that day and the browser's clock set to it, whatever day the run is.
  const tmp = mkdtempSync(join(tmpdir(), 'e2e-facture-'));
  try {
    for (const today of ['2026-12-01', '2026-12-02']) {
      const what = `quelques-jours au ${today}`;
      execFileSync('python3', ['-m', 'collector', 'fixtures', '--today', today, '-o', join(tmp, today), 'quelques-jours'], { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: 'ignore' });
      const context = await browser.newContext({ ...IPHONE, serviceWorkers: 'block' });
      await serveFixtureAsData(context, base, join(tmp, today, 'quelques-jours'));
      const p = await context.newPage();
      p.on('console', (m) => m.type() === 'error' && errors.push(`console (${what}) : ${m.text()}`));
      p.on('pageerror', (e) => errors.push(`erreur de page (${what}) : ${e.message}`));
      await p.clock.setFixedTime(new Date(`${today}T12:00:00+01:00`));
      await openData(p, base, 'demo');
      await goto(p, 'accueil'); // real data: the first launch is shown first
      const scope = await text(p, '#view');
      check(scope.includes(readScope(today)), `${what} : portée de l’Accueil, « ${readScope(today)} » attendu (« ${scope.slice(0, 200)} »)`);
      check((await p.locator('#home-bill').count()) === 0, `${what} : tuile « Facture du logement » sans facture`);
      await goto(p, 'outils-facture');
      check((await p.locator('#bill-total').count()) === 0 && (await p.locator('#bill-card .alert').count()) === 1, `${what} : une facture prévue est affichée, ou aucune raison n’est dite (« ${await text(p, '#bill-card')} »)`);
      check(!/(^|[^\d])0\s€/.test(await text(p, '#view')), `${what} : un montant de 0 € sur la page de la facture (« ${await text(p, '#view')} »)`);
      await context.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  // ---------------------------------------------------------------- 6. 360 px, text at 200 %
  const small = await device({ viewport: { width: 360, height: 800 }, hasTouch: true }, null, '360 px, 200 %');
  await small.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
  for (const [hash, css] of [
    ['accueil', '#home-bill, #home-bill *'],
    ['outils-facture', '#bill-card, #bill-card *, #bill-plan, #bill-plan *, #budget-card, #budget-card *'],
    ['parametres-objectifs', '#plan-card, #plan-card *, #money-card, #money-card *'],
  ]) {
    await goto(small, hash);
    await small.addStyleTag({ content: 'html { font-size: 200% !important; } html, body, button, input, select, textarea { font-family: "DejaVu Sans", system-ui, sans-serif !important; }' });
    let out = ['?'];
    for (let i = 0; i < 20 && out.length; i++) {
      if (i) await frames(small);
      out = await sticksOut(small, css);
    }
    check(!out.length, `${hash}, 360 px, texte 200 % : dépasse de l’écran : ${out.join(', ')}`);
    check((await small.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, `${hash}, 360 px, texte 200 % : la page défile de côté`);
  }
  await small.context().close();

  // ---------------------------------------------------------------- 7. #1221: an offer without a price list at that power
  const contractOf = async (contracts) => {
    const context = await browser.newContext({ ...IPHONE, serviceWorkers: 'block' });
    await seedStorage(context, { 'state:demo': JSON.stringify({ contracts, contractLocalEdit: true }) });
    const p = await context.newPage();
    p.on('pageerror', (e) => errors.push(`erreur de page (sans tarif) : ${e.message}`));
    await openDemo(p, base);
    return p;
  };
  const none = { from: '2022-01-01', offer: 'edf-trv-base', kva: 18 };
  const unpriced = await contractOf([none]);
  for (const hash of ['accueil', 'pieces', 'rapport', 'historique-annees', 'outils-plannings', 'outils-facture']) {
    await goto(unpriced, hash);
    if (hash === 'outils-plannings') await unpriced.waitForSelector('#plannings-summary');
    const said = await text(unpriced, '#view');
    check(!/(^|[^\d,.\s])\s?0\s€/.test(said), `sans tarif, ${hash} : un montant de 0 € (« ${/.{0,40}[^\d]0\s€.{0,20}/.exec(said)?.[0]} »)`);
  }
  await unpriced.context().close();
  // the year before without a price: its cell says so, and the changes of the rooms are taken in kWh
  const partly = await contractOf([none, { from: '2026-01-01', offer: 'edf-trv-hphc', kva: 9 }]);
  const changes = (await text(partly, '#counted-card')).match(/[+−]\d+\s%/g) ?? [];
  check(changes.length > 0, `prix inconnu l’an dernier : « Ce qui a compté » sans évolution (« ${await text(partly, '#counted-card')} »)`);
  await goto(partly, 'historique-annees');
  const cells = await partly.$$eval('#years-card table', (ts) => [...ts[0].tBodies[0].rows].map((r) => [r.cells.length, ts[0].tHead.rows[0].cells.length, r.textContent]));
  check(cells.length > 1 && cells.every(([n, head]) => n === head), `prix inconnu l’an dernier : colonnes décalées dans « Totaux par année » (${JSON.stringify(cells)})`);
  await partly.context().close();
} finally {
  await browser.close();
  stop();
}

if (errors.length) {
  console.error(`✗ e2e:facture : ${errors.length} défaut(s)`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('✓ e2e:facture : tuile de l’Accueil, page de la facture, mensualité saisie, alerte de budget et son hystérésis, rien d’inventé sur douze jours, 360 px à 200 %, prix inconnu sans 0 €');
