// Accueil and ⚙ Objectifs, loaded on demand (S-7.10): annual budget (S-2.12), CO₂ footprint (S-2.13)
// and the effect of a new regulated tariff (S-2.11). Filled into placeholders left by
// views/home.ts; every figure carries its method.
import { addDays, dayOfYear, daysInYear, minusYears, total } from '../aggregate';
import { homeScope } from './verdict-scope';
import { daysRead, energyCostTrve, firstDayOf, offPeakShares, projectYear } from '../analysis';
import { withLostDays } from '../room-offline';
import { offlineInfo } from './offline-rooms';
import { ds, rerender } from '../app';
import { periodAt } from '../offers';
import {
  CO2_DEFAULT,
  CO2_SOURCE,
  LS_BUDGET,
  LS_BUDGET_ALERT,
  LS_BUDGET_SCOPE,
  LS_CO2,
  LS_GRID_SEEN,
  LS_PLAN,
  budgetStatus,
  co2Factor,
  co2Of,
  fmtCo2,
  fmtFactor,
  gridImpact,
  newGrid,
  readPref,
  sourceKey,
  writePref,
} from '../money';
import { contracts, costAvailable, costOf, esc, firstDay, fmtEur, fmtKwh, lastDay, longDate, nf0, offCol, pct, priceMode } from '../ui';
import { html } from '../trusted';
import { TODO_RANK, type TodoItem, budgetItem } from '../todo';
import { BILL_MIN_DAYS, BUDGET_ALERT_MARGIN, BUDGET_SCOPE_WORDS, type BillPlan, type BudgetScope, DEFAULT_COUNT, MAX_MONTHLY, PLAN_COUNTS, asksWhich, budgetAlert, changedMonthly, correctedMonthly, fairMonthly, gapText, periodLabel, rangeText, regularisation, regularisationText, settleMonthly } from '../bill';
import { MONTHS_LONG, dayShort } from '../glossary';
import { PACE_MIN_DAYS } from '../periods';
import { BILL_HREF, billBudget, billNow, billPeriod, billPlan, yearBill } from './bill-state';
import { addTodo } from './todo';
import { onCard } from '../events';
import { onceReady } from '../ready';
import { alert, gauge } from '../components';
import { GEAR } from '../icons';

/** #1118: the demo keeps its settings apart from the real ones. */
const key = (name: string) => sourceKey(name, ds!.source);
const signedEur = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtEur(Math.abs(v))}`;
const num = (v: number, d = 2) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Replace a placeholder by its content (cards must stay direct children of #view for the simple mode). */
function put(id: string, markup: string) {
  const el = document.getElementById(id);
  if (!el) return;
  if (markup) el.outerHTML = html(markup);
  else el.remove();
}

/**
 * The budget of the year against its projection, over what the budget counts (#801): the heating
 * and the hot water without the subscription (the first budget, S-2.12), or the whole bill of the
 * home, subscription included (bill.ts). Null without a budget, when its scope cannot be told, or
 * when it is too early in the year to project anything (#1166): untoldBudget says why.
 */
function yearBudget() {
  const all = ds!.records;
  const last = lastDay();
  const year = Number(last.slice(0, 4));
  const from = `${year}-01-01`;
  const set = billBudget();
  if (!set || !costAvailable()) return null;
  const { budget, scope } = set;
  if (scope === 'home') {
    const p = yearBill();
    if (typeof p === 'string') return null;
    const gap = p.total - budget;
    return { year, scope, spent: p.soFar.total, projected: p.total, budget, gap, over: gap > 0, toDate: 0, method: 'bill' as const };
  }
  const spent = costOf(all, from, last);
  if (spent === null) return null;
  const { lost } = offlineInfo();
  const p = projectYear(withLostDays(all, lost, firstDay(), minusYears(`${year}-12-31`)), last, undefined, homeScope(all, from, last).missed); // #1001: the days without a reading were used too, as in the year-end tile
  const start = firstDayOf(all);
  const status = budgetStatus(budget, spent, total(all, from, last), p?.projected ?? null, dayOfYear(last) + 1, daysInYear(last), daysRead(all, start > from ? start : from, last, lost).read); // #244: the last day is paid, so it counts
  return status && { year, scope, ...status };
}
type YearBudget = NonNullable<ReturnType<typeof yearBudget>>;

/** « Chauffage et eau chaude, hors abonnement ». */
const scopeWords = (scope: BudgetScope, capital = false) => (capital ? `${BUDGET_SCOPE_WORDS[scope][0].toUpperCase()}${BUDGET_SCOPE_WORDS[scope].slice(1)}` : BUDGET_SCOPE_WORDS[scope]);

/**
 * #801: is the year heading above the budget? With the margin and the memory of budgetAlert
 * (bill.ts), kept on this device, so that the row of « À faire » does not come and go. The memory is the year's:
 * a December over its budget says nothing of January. « 1 », written before the year was kept, stands
 * for this year once (rewritten here): an update does not put out an alert that is on.
 */
function alertNow(b: YearBudget | null): boolean {
  const year = lastDay().slice(0, 4);
  const kept = readPref(key(LS_BUDGET_ALERT));
  const on = !!b && budgetAlert(kept === year || kept === '1', b.projected, b.budget);
  if ((on ? year : null) !== kept) writePref(key(LS_BUDGET_ALERT), on ? year : null);
  return on;
}

/** #311: called by Accueil (views/home.ts) once this module is loaded. */
export function fillHome() {
  const tariff = gridCard('accueil');
  if (tariff) addTodo(tariff);
  const b = yearBudget();
  // #801: the budget exceeded in projection is one row of « À faire » (D140), which opens the bill;
  // the card « Budget » left the Accueil for that page (the Accueil holds in three screens, #311)
  if (alertNow(b)) addTodo(budgetItem(b!, BILL_HREF));
  // « Fin d'année estimée » (a home without the meter: no whole bill): its gap to the budget, or where to set one
  const line = document.getElementById('budget-line');
  if (line) {
    line.innerHTML = html(
      b
        ? `<br><span class="delta ${b.over ? 'up' : 'down'}"><b>${fmtEur(Math.abs(b.gap))} ${b.over ? 'au-dessus du' : 'de marge sur le'}</b> <span class="vs">budget de ${fmtEur(b.budget)}</span></span>`
        : costAvailable() && !billBudget()
          ? '<br><a class="link" href="#parametres-objectifs">Fixer un budget annuel</a>'
          : '',
    );
  }
  put('budget-zone', '');
}

/** The annual budget on the page of the bill: spent, hatched projection, margin (maquette « Budget 2026 »). */
export function budgetCard(): string {
  const b = yearBudget();
  if (!b) return untoldBudgetCard();
  const max = Math.max(b.budget, b.projected) * 1.02;
  return `<section class="card" id="budget-card" aria-labelledby="budget-title">
    <div class="card-head"><h2 id="budget-title">Budget ${b.year}</h2><span class="sub muted">${fmtEur(b.budget)}, ${esc(scopeWords(b.scope))}</span></div>
    ${gauge({
      label: `Budget ${b.year}, ${scopeWords(b.scope)} : ${fmtEur(b.spent)} dépensés, fin d'année estimée à ${fmtEur(b.projected)}, soit ${fmtEur(Math.abs(b.gap))} ${b.over ? 'au-dessus du budget' : 'de marge'}`,
      value: b.spent,
      max,
      projected: b.projected,
      expected: b.projected > b.budget ? b.budget : null,
      color: b.over ? '--state-bad' : '--series-measure',
      scale: [`${fmtEur(b.spent)} dépensés`, `fin d'année ≈ ${fmtEur(b.projected)}`],
    })}
    <p class="delta ${b.over ? 'up' : 'down'}"><b>${fmtEur(Math.abs(b.gap))} ${b.over ? 'au-dessus du budget' : 'de marge'}</b> <span class="vs">${b.scope === 'home' ? 'si le reste de l’année ressemble aux précédentes' : "si l'hiver est normal"}</span></p>
    <p class="card-foot"><a class="link" href="#parametres-objectifs">Changer le budget</a></p>
  </section>`;
}

/** Why a saved budget cannot be followed yet, in the words of what it counts. */
function untoldBudget(scope: BudgetScope): string {
  const last = lastDay();
  if (!costAvailable() || (scope === 'heat' && costOf(ds!.records, `${last.slice(0, 4)}-01-01`, last) === null)) return gapText('no-price');
  if (scope === 'heat') return `Pas encore de fin d’année estimée : il faut une première dépense depuis le 1er janvier et, sans année précédente, au moins ${BILL_MIN_DAYS} jours relevés.`;
  const bill = yearBill();
  return gapText(typeof bill === 'string' ? bill : 'no-price');
}

/** #1117: a saved budget that cannot be followed yet keeps its card, with why; empty without a budget. */
function untoldBudgetCard(): string {
  const set = billBudget();
  if (!set) return '';
  return `<section class="card" id="budget-card" aria-labelledby="budget-title">
    <div class="card-head"><h2 id="budget-title">Budget ${lastDay().slice(0, 4)}</h2><span class="sub muted">${fmtEur(set.budget)}, ${esc(scopeWords(set.scope))}</span></div>
    <p class="hint">${esc(untoldBudget(set.scope))}</p>
    <p class="card-foot"><a class="link" href="#parametres-objectifs">Changer le budget</a></p>
  </section>`;
}

/** D140: the new regulated tariff, whole, above the comparison of the offers (Outils → Quelle offre ?). */
export function fillOffers() {
  // #911: the zone is filled, not replaced: it is the one named for a failed load (compare.ts)
  const zone = document.getElementById('grid-zone');
  if (zone) zone.innerHTML = html(gridCard('offres') ?? '');
}

/** #309: the budget and CO₂ inputs, on ⚙ Objectifs et alertes. */
export function fillGoals() {
  put('money-zone', planCard() + moneyCard(yearBudget()));
}

// ------------------------------------------------------------------ monthly payments (#802)
/** #1052: a new payment waiting for « correction ou changement ? », valid while the saved one is `from`. */
let asked: { eur: number; from: number } | null = null;

/** #1120: the last payment typed was too large to be kept: said until the next change of the plan. */
let refused = false;

const question = (from: number, eur: number): string => `<div id="plan-which" role="group" aria-labelledby="plan-which-q">
    <p id="plan-which-q" role="status"><strong>De ${fmtEur(from)} à ${fmtEur(eur)} : correction ou changement ?</strong> Rien n’est enregistré tant que vous n’avez pas répondu.</p>
    <p class="alert-actions"><button type="button" class="link" id="plan-fix">Correction : ${fmtEur(from)} était une erreur</button> <button type="button" class="link" id="plan-change">Changement : à partir de maintenant</button></p>
  </div>`;

/**
 * #802: the monthly payment and the month of the regularisation invoice, typed here; the
 * regularisation expected, its range and the payment that would fall right are said at once (the
 * whole computation is on the page of the bill).
 */
function planCard(): string {
  const now = billNow();
  const plan = billPlan();
  const p = now.projection;
  let said: string;
  if (!plan) {
    said = '<p class="hint">Saisissez votre mensualité et le mois de votre facture annuelle : l’appli dira la régularisation attendue, avant qu’elle n’arrive.</p>';
  } else if (typeof p === 'string') {
    said = `<p class="hint">${esc(gapText(p))}</p>`;
  } else {
    const r = regularisation(p, plan);
    const range = rangeText(r.low, r.high);
    const text = regularisationText(r, plan.month);
    const settle = settleMonthly(p, plan, lastDay());
    said = `<p id="plan-result">Régularisation attendue : <strong>${esc(text)}</strong>${range ? ` (${esc(range)})` : ''}. ${settle ? `Pour solder d’ici là : <strong>${fmtEur(settle.monthly)}</strong> par mois${settle.over >= 1 ? `, et ${fmtEur(settle.over)} vous seraient quand même rendus. ` : ` sur ${settle.left > 1 ? `les ${settle.left} mensualités qui restent (une par mois)` : 'la mensualité qui reste'}. `}` : ''}Pour la période suivante, à facture égale : <strong>${fmtEur(fairMonthly(p.total, plan.count))}</strong> par mois.</p>
    <p class="hint muted">${plan.paid && r.paid !== plan.monthly * plan.count ? `Ce qui est déjà versé et les mensualités de ${fmtEur(plan.monthly)} qui suivent couvrent` : `${plan.count} mensualités de ${fmtEur(plan.monthly)} couvrent`} ${fmtEur(r.paid)} ; la facture du logement prévue de ${esc(periodLabel(p.period))}, abonnement compris, est d’environ ${fmtEur(p.total)}.</p>`;
  }
  const months = MONTHS_LONG.map((m, i) => `<option value="${i + 1}"${(plan?.month ?? 0) === i + 1 ? ' selected' : ''}>${m}</option>`).join('');
  const counts = PLAN_COUNTS.map((c) => `<option value="${c}"${(plan?.count ?? DEFAULT_COUNT) === c ? ' selected' : ''}>${c}</option>`).join('');
  return `<section class="card" id="plan-card">
    <div class="card-head"><h2 id="plan-title" tabindex="-1">Mensualités</h2><span class="tag" title="Cet appareil : gardé dans ce navigateur seulement">ce téléphone</span></div>
    ${said}
    <label class="money-field">Mensualité (€ par mois)
      <input type="number" id="plan-monthly" inputmode="decimal" min="0" max="${MAX_MONTHLY - 1}" step="1" placeholder="ex. 120" value="${(asked && plan?.monthly === asked.from ? asked.eur : plan?.monthly) ?? ''}"></label>
    ${refused ? `<p class="hint ko-red" id="plan-refused" role="alert">Mensualité non enregistrée : elle doit être inférieure à ${fmtEur(MAX_MONTHLY)}.${plan ? ` L’ancienne, ${fmtEur(plan.monthly)} par mois, est gardée.` : ''}</p>` : ''}
    ${asked && plan?.monthly === asked.from ? question(asked.from, asked.eur) : ''}
    <label class="money-field">Mois de la facture de régularisation
      <select id="plan-month">${plan ? '' : '<option value="" selected>à choisir</option>'}${months}</select></label>
    <label class="money-field">Mensualités par an
      <select id="plan-count">${counts}</select></label>
    ${plan ? `<label class="money-field">Déjà versé depuis le ${esc(dayShort(now.period.from, true))} (€) <small>${plan.paid ? 'à l’ancien montant, mois en cours compris : à corriger si besoin, à effacer si la mensualité n’a jamais changé' : 'facultatif, si la mensualité a changé depuis ; mois en cours compris'}</small>
      <input type="number" id="plan-paid" inputmode="decimal" min="0" max="${MAX_MONTHLY * 12 - 1}" step="1" value="${plan.paid && plan.paid.on >= now.period.from ? plan.paid.eur : ''}"></label>` : ''}
    <p class="card-foot"><a class="link" href="${BILL_HREF}">Voir la facture du logement en détail</a></p>
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint">La période va du 1<sup>er</sup> du mois de régularisation à la veille de son retour. Régularisation = facture du logement prévue sur cette période (compteur Linky au prix de chaque jour de votre contrat, abonnement compris, puis les jours à venir comme les années passées) − mensualités versées. Avec moins de 12 mensualités par an, l’appli suppose que les mois sans prélèvement sont les derniers de la période. La fourchette va de « comme les années passées » à « au rythme de cette année ». Votre fournisseur peut compter autrement (relevé estimé, dates décalées, services en plus) : c’est un ordre de grandeur, pas sa facture. Gardé sur cet appareil seulement.</p>
    </details>
  </section>`;
}

// ------------------------------------------------------------------ budget + CO₂ card
function moneyCard(b: ReturnType<typeof yearBudget>): string {
  const all = ds!.records;
  const last = lastDay();
  const year = last.slice(0, 4);
  const from = `${year}-01-01`;
  const set = billBudget();
  const budget = set?.budget ?? null;
  const scope = set?.scope ?? 'heat';
  // the whole bill can carry a budget when the app can tell it (the meter, a year before)
  const home = yearBill();
  const kwhYtd = total(all, from, last);
  const from12 = addDays(minusYears(last), 1);
  const kwh12 = total(all, from12, last);
  const f = co2Factor(ds!.source);
  let budgetHtml: string;
  if (!costAvailable()) {
    budgetHtml = `<p class="hint muted">Renseignez votre contrat ou vos prix (${GEAR}Paramètres → Contrat et prix) pour suivre un budget en euros.</p>`;
  } else if (b) {
    const share = Math.min(100, (b.spent / b.budget) * 100);
    budgetHtml = `<p>${esc(scopeWords(b.scope, true))}. Dépensé depuis le 1<sup>er</sup> janvier : <strong>${fmtEur(b.spent)}</strong>${
      b.method === 'profile' ? ` (le rythme habituel prévoit ${fmtEur(b.toDate)} à cette date)` : ''
    }. Projeté au 31 décembre : <strong>${fmtEur(b.projected)}</strong> pour un budget de ${fmtEur(b.budget)}, soit <strong class="${b.over ? 'ko-red' : ''}">${
      b.over ? `${fmtEur(b.gap)} au-dessus du budget` : `dans le budget (${fmtEur(-b.gap)} de marge)`
    }</strong>.</p>
    <div class="share" role="img" aria-label="Part du budget déjà dépensée"><span style="flex:${share};background:var(--${b.over ? 'state-bad' : 'series-measure'})"></span><span style="flex:${100 - share};background:var(--usage-other)"></span></div>
    <p class="share-legend"><span>${nf0.format(share)} % du budget dépensé</span></p>`;
  } else if (set) {
    budgetHtml = `<p class="hint">${scope === 'home' ? 'Budget sur la facture du logement : ' : ''}${esc(untoldBudget(scope))}</p>`;
  } else {
    budgetHtml = '<p class="hint">Fixez un budget annuel : l\'écart projeté s\'affichera ici, et une ligne « À faire » de l\'Accueil préviendra si l\'année part au-dessus.</p>';
  }
  const scopes: [BudgetScope, string][] = [
    ['heat', 'le chauffage et l’eau chaude'],
    ['home', 'toute la facture du logement'],
  ];
  return `<section class="card" id="money-card">
    <div class="card-head"><h2>Budget et empreinte ${year}</h2><span class="tag" title="Cet appareil : gardé dans ce navigateur seulement">ce téléphone</span></div>
    ${budgetHtml}
    ${
      costAvailable()
        ? `<label class="money-field">Budget annuel (€, sur cet appareil)
      <input type="number" id="budget-input" inputmode="numeric" min="0" step="10" placeholder="ex. 1500" value="${budget ?? ''}"></label>
    ${
      home === 'no-meter'
        ? ''
        : `<label class="money-field">Le budget porte sur
      <select id="budget-scope">${scopes.map(([v, t]) => `<option value="${v}"${v === scope ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`
    }`
        : ''
    }
    <h3 class="money-h">Empreinte carbone <small class="muted">chauffage + eau chaude</small></h3>
    <p>≈ <strong>${fmtCo2(co2Of(kwhYtd, f))}</strong> depuis le 1<sup>er</sup> janvier, ${fmtCo2(co2Of(kwh12, f))} sur 12 mois.</p>
    <p class="hint muted">${fmtKwh(kwhYtd)} × ${fmtFactor(f)}${f === CO2_DEFAULT ? ` (facteur par défaut : ${esc(CO2_SOURCE)})` : ' (facteur saisi sur cet appareil)'}.</p>
    <label class="money-field">Facteur d'émission (kg CO₂e par kWh)
      <input type="number" id="co2-input" inputmode="decimal" min="0" max="2" step="0.001" value="${f}"></label>
    ${f !== CO2_DEFAULT ? '<button type="button" class="link" id="co2-reset">Revenir au facteur par défaut</button>' : ''}
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint"><strong>Budget sur le chauffage et l'eau chaude</strong> : coût de l'énergie (hors abonnement) du chauffage et du chauffe-eau, au prix de chaque jour selon votre contrat. La projection ajoute aux euros déjà dépensés les kWh encore attendus d'ici au 31 décembre (projection de fin d'année : le reste de l'année comme les années passées, au rythme de celle-ci dès ${PACE_MIN_DAYS} jours relevés, compté entre la moitié et le double), au prix moyen payé depuis janvier${
        b?.method === 'prorata' ? ' ; faute d\'année précédente, elle est faite ici au rythme moyen des jours relevés depuis janvier, sans tenir compte de la saison' : ''
      }.</p>
      <p class="hint"><strong>Budget sur toute la facture</strong> : le compteur Linky au prix de chaque jour de votre contrat, abonnement compris, puis les jours à venir comme les mêmes jours des années passées, au rythme de cette année (page « Ma facture » des Outils).</p>
      <p class="hint"><strong>Alerte</strong> : la ligne « À faire » de l'Accueil apparaît quand la projection dépasse le budget de plus de ${Math.round(BUDGET_ALERT_MARGIN * 100)} %, et disparaît quand elle repasse sous le budget, pour ne pas clignoter d'un jour à l'autre. Le budget est gardé sur cet appareil seulement.</p>
      <p class="hint"><strong>CO₂</strong> : kWh × facteur d'émission. Le facteur par défaut (${fmtFactor(CO2_DEFAULT)}) est celui du mix électrique moyen français ; l'ADEME publie aussi un facteur « usage chauffage », plus élevé (de l'ordre de 0,08), car on chauffe l'hiver, quand l'électricité est plus carbonée. Choisissez celui que vous voulez citer : il sert partout, rapport annuel compris.</p>
    </details>
  </section>`;
}

// ------------------------------------------------------------------ S-2.11 new regulated tariff
function gridCard(where: 'accueil'): TodoItem | null;
function gridCard(where: 'offres'): string | null;
function gridCard(where: 'accueil' | 'offres'): TodoItem | string | null {
  if (priceMode() !== 'trve' || !ds!.offers.size) return null;
  const last = lastDay();
  const c = periodAt(contracts(), last);
  const rows = c ? ds!.offers.get(c.offer) : null;
  if (!c || !rows) return null;
  const g = newGrid(rows, c.kva, last);
  if (!g || readPref(key(LS_GRID_SEEN)) === g.next.from) return null;
  const from = addDays(minusYears(last), 1);
  if (firstDay() > from) return null; // #1003: « par an » needs a year of data
  const recs = ds!.records.filter((r) => r.day >= from && r.day <= last);
  const off = offCol();
  const shares = offPeakShares(ds!.tariffs, off);
  const at = (row: typeof g.prev) => energyCostTrve(recs, ds!.tariffs, () => row, 0, off, shares).energy;
  const imp = gridImpact(at(g.prev), at(g.next), g.prev, g.next);
  const kwh = recs.reduce((s, r) => s + r.kwh, 0);
  const future = g.next.from > last;
  const priceLine = (r: typeof g.prev) =>
    r.hc === r.hp ? `${num(r.hp, 4)} €/kWh` : `HC ${num(r.hc, 4)} · HP ${num(r.hp, 4)} €/kWh`;
  // #311 (constat C2): a tariff change is information, not an overconsumption: an « info » alert
  const when = `${future ? 'à partir du' : 'depuis le'} ${longDate(g.next.from)}`;
  // direction D (D140): on the Accueil, one row of « À faire »; the whole alert (how
  // it is computed, « Masquer ») is on the screen the row opens
  if (where === 'accueil')
    return {
      key: 'tariff',
      rank: TODO_RANK.tariff,
      state: 'info',
      // a rise is a reason to compare; a fall is only worth knowing
      title: imp.total > 0 ? 'Comparer les offres' : 'Nouveau tarif réglementé',
      sub: `Nouveau tarif réglementé ${when}\u00a0: ${signedEur(imp.total)} par an pour le chauffage et l’eau chaude.`,
      href: '#outils-offres',
    };
  const action = `<p><strong>${signedEur(imp.total)} par an</strong>${imp.pct !== null ? ` (${pct(imp.pct)})` : ''} pour votre chauffage et votre eau chaude.</p>
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint">Dont ${signedEur(imp.energy)} d'énergie et ${signedEur(imp.subscription)} d'abonnement. Les mêmes ${fmtKwh(kwh)} (chauffage + chauffe-eau, du ${longDate(from)} au ${longDate(last)}, avec leur répartition heures pleines / creuses) sont chiffrés à l'ancienne grille (${priceLine(g.prev)}, abonnement ${fmtEur(g.prev.fixedYear)} par an) puis à la nouvelle (${priceLine(g.next)}, abonnement ${fmtEur(g.next.fixedYear)} par an), pour ${c.kva} kVA. Source : grille publiée par la CRE (open data EDF). Le reste du logement n'est pas compté.</p>
    </details>
    <p class="alert-actions"><button type="button" class="link grid-seen" id="grid-seen">Masquer jusqu'au prochain tarif</button></p>`;
  return `<div id="grid-card">${alert('info', `Nouveau tarif réglementé ${when}`, '', action)}</div>`;
}

const demo = () => ds!.source === 'demo';
/** The scope the select shows (absent on a home without the meter: the first budget). */
const scopeShown = () => ((document.getElementById('budget-scope') as HTMLSelectElement | null)?.value === 'home' ? 'home' : null);

/**
 * #802: the plan as typed. A payment and a month make a plan; a payment emptied removes it (« {} »:
 * emptied on purpose, so that the demo does not put its own back); a month still to choose keeps
 * what was saved.
 */
function savePlan(changed: string): boolean {
  const field = (id: string) => (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  const monthly = Number(field('plan-monthly').replace(',', '.'));
  // #1120: an amount validPlan would reject on the next read must not replace the plan kept
  refused = Math.round(monthly * 100) / 100 >= MAX_MONTHLY;
  if (refused) {
    asked = null;
    return true;
  }
  if (!(monthly > 0)) {
    writePref(key(LS_PLAN), demo() ? '{}' : null);
    return true;
  }
  const month = Number(field('plan-month'));
  if (!month) return false;
  const typed = field('plan-paid').replace(',', '.');
  const count = Number(field('plan-count')) || DEFAULT_COUNT;
  const old = billPlan();
  // #1052: while the question waits, another field is saved with the old payment; the new one stays held
  const held = changed !== 'plan-monthly' && asked && asked.from === old?.monthly ? asked : null;
  const eur = held ? held.from : Math.round(monthly * 100) / 100;
  const day = lastDay();
  let plan: BillPlan = { monthly: eur, month, count };
  asked = held;
  if (changed === 'plan-paid') {
    // dated: the payments after that day are the ones of the plan
    if (typed !== '' && Number(typed) >= 0) plan.paid = { eur: Math.round(Number(typed) * 100) / 100, on: day };
  } else if (old?.month === month) {
    // another month is another period: nothing is known of what was paid on it
    if (asksWhich({ ...old, count }, eur, day)) {
      asked = { eur, from: old.monthly };
      return true;
    }
    if (old.paid && old.paid.on >= billPeriod(old).from) plan.paid = old.paid;
  }
  writePref(key(LS_PLAN), JSON.stringify(plan));
  return true;
}

// ------------------------------------------------------------------ events (#257: registered, dispatched by main.ts)
onCard({
  change(t) {
    if (t.id === 'budget-input') {
      const v = Number(t.value);
      // « 0 »: emptied on purpose (in the demo, an absent budget is the demo's)
      writePref(key(LS_BUDGET), v > 0 ? String(Math.round(v)) : demo() ? '0' : null);
      // the scope shown is the scope kept (the demo's default budget is on the whole bill)
      writePref(key(LS_BUDGET_SCOPE), scopeShown());
      writePref(key(LS_BUDGET_ALERT), null); // another budget: the alert starts afresh
      rerender();
      return true;
    }
    if (t.id === 'budget-scope') {
      if (demo() && readPref(key(LS_BUDGET)) === null && billBudget()) writePref(key(LS_BUDGET), String(billBudget()!.budget));
      writePref(key(LS_BUDGET_SCOPE), t.value === 'home' ? 'home' : null);
      writePref(key(LS_BUDGET_ALERT), null);
      rerender();
      return true;
    }
    if (t.id === 'plan-monthly' || t.id === 'plan-month' || t.id === 'plan-count' || t.id === 'plan-paid') {
      // a payment typed before its month is kept in the field: nothing is redrawn until both are known
      if (savePlan(t.id)) rerender();
      // #1052: the Tab that typed the payment left before the question was drawn: back to it
      // (the redraw is deferred by main.ts, and this card is drawn lazily: once the view is ready)
      if (t.id === 'plan-monthly' && asked)
        onceReady(() =>
          // after the focus given back to the field reached by Tab (main.ts restoreFocus)
          queueMicrotask(() => document.activeElement?.id === 'plan-month' && document.getElementById('plan-fix')?.focus()),
        );
      return true;
    }
    if (t.id === 'co2-input') {
      const v = Number(t.value.replace(',', '.'));
      if (v > 0 && v < 2) {
        writePref(key(LS_CO2), v === CO2_DEFAULT ? null : String(v));
        rerender();
      }
      return true;
    }
    return false;
  },
  click(el) {
    if (el.id === 'plan-fix' || el.id === 'plan-change') {
      const old = billPlan();
      if (old && asked?.from === old.monthly) {
        const made = el.id === 'plan-fix' ? correctedMonthly : changedMonthly;
        writePref(key(LS_PLAN), JSON.stringify(made(old, asked.eur, lastDay())));
      }
      asked = null;
      rerender();
      // the button is gone with its question: the focus goes to the title of the card (no keyboard opens)
      onceReady(() => document.getElementById('plan-title')?.focus());
      return true;
    }
    if (el.id === 'co2-reset') {
      writePref(key(LS_CO2), null);
      rerender();
      return true;
    }
    if (el.id === 'grid-seen') {
      const c = periodAt(contracts(), lastDay());
      const g = c ? newGrid(ds!.offers.get(c.offer) ?? [], c.kva, lastDay()) : null;
      if (g) writePref(key(LS_GRID_SEEN), g.next.from);
      rerender();
      // #912: the button is gone with its alert: the focus goes to the title of the screen
      document.getElementById('page-title')?.focus();
      return true;
    }
    return false;
  },
});
