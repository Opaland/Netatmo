// Outils → Ma facture (#802, #801), loaded on demand: the whole bill of
// the home over the period billed (the Linky meter at the prices of the contract, subscription
// included), its projection with a range, the regularisation the monthly payments lead to, and
// the annual budget. The rules are in bill.ts; the inputs (payment, month, budget) are typed in
// ⚙ Objectifs et alertes.
import { type BillProjection, type BillSoFar, fairMonthly, gapText, monthText, periodLabel, paymentsLeft, rangeText, regularisation, regularisationText, settleMonthly, whyDue } from '../bill';
import { alertHtml, gauge, howDetails } from '../components';
import { MONTHS_LONG, dayShort } from '../glossary';
import { GEAR } from '../icons';
import { INCOMPLETE, missingText } from '../periods';
import { html } from '../trusted';
import { esc, fmtEur, fmtKwh, lastDay } from '../ui';
import { type BillNow, billNow } from './bill-state';
import { budgetCard } from './budget';

const SETTINGS = '#parametres-objectifs';
/** One line of a bill: what it is (with how it is counted, under it) and its amount. */
const row = (head: string, value: string, note = '') => `<div><dt>${head}${note ? `<small class="muted">${note}</small>` : ''}</dt><dd class="num">${value}</dd></div>`;
const lines = (rows: string) => `<dl class="bill-lines">${rows}</dl>`;

/** The days without a reading of the bill so far, said (never counted as 0). */
const missingNote = (b: BillSoFar) =>
  b.missingDays ? `<p class="hint"><span class="tag tag-warn">${INCOMPLETE}</span> ${esc(missingText(b.missingDays))} au compteur Linky sur ${b.days}, ${esc(b.missingWords)}.</p>` : '';

function soFarRows(b: BillSoFar): string {
  return `${row('Énergie', fmtEur(b.energy), `${esc(fmtKwh(b.kwh))} au compteur Linky`)}
      ${row('Abonnement', fmtEur(b.subscription), `au prorata de ${b.days} jours`)}
      ${row(`Facturé au ${esc(dayShort(b.to))}`, `<strong>${fmtEur(b.total)}</strong>`)}`;
}

/** The current month, in the words of the Accueil; without « dont » when no amount stands above it. */
const monthLine = (text: string, alone = false) => {
  const month = alone ? text.replace(/^dont /, '') : text;
  return month ? `<p class="hint">${esc(`${month[0].toUpperCase()}${month.slice(1)}`)}, abonnement compris.</p>` : '';
};

export function billCard(now: BillNow): string {
  const { projection: p, soFar, period } = now;
  const title = `<div class="card-head"><h2 id="bill-title">Facture du logement</h2><span class="sub muted">${esc(periodLabel(period))}, abonnement compris</span></div>`;
  if (typeof soFar === 'string') {
    return `<section class="card" id="bill-card" aria-labelledby="bill-title">${title}
      ${alertHtml('info', esc(gapText(soFar)))}
      ${monthLine(monthText(now.month, now.monthEnd), true)}
      <p class="card-foot"><a class="link" href="${soFar === 'no-meter' ? '#parametres-sources' : soFar === 'no-price' ? '#parametres-contrat' : '#etat'}">${soFar === 'no-meter' ? `${GEAR}Sources de données` : soFar === 'no-price' ? `${GEAR}Contrat et prix` : 'État des données'}</a></p>
    </section>`;
  }
  if (typeof p === 'string') {
    return `<section class="card" id="bill-card" aria-labelledby="bill-title">${title}
      <p class="bill-lead"><b class="num">${fmtEur(soFar.total)}</b> facturés du ${esc(dayShort(soFar.from, true))} au ${esc(dayShort(soFar.to, true))}.</p>
      ${alertHtml('info', esc(gapText(p)))}
      ${missingNote(soFar)}
      ${lines(soFarRows(soFar))}
      ${monthLine(monthText(now.month, now.monthEnd))}
    </section>`;
  }
  return `<section class="card" id="bill-card" aria-labelledby="bill-title">${title}
    <p class="bill-lead"><b class="num" id="bill-total">${p.refs ? '≈ ' : ''}${fmtEur(p.total)}</b> ${p.refs ? 'prévus' : 'facturés'} du ${esc(dayShort(period.from, true))} au ${esc(dayShort(period.end, true))}${
      Math.round(p.low) !== Math.round(p.high) ? `, entre ${fmtEur(p.low)} et ${fmtEur(p.high)}` : ''
    }.</p>
    ${gauge({
      label: `Facture du logement, ${periodLabel(period)}, abonnement compris : ${fmtEur(soFar.total)} facturés au ${dayShort(soFar.to)}, environ ${fmtEur(p.total)} prévus à la fin de la période`,
      value: soFar.total,
      max: Math.max(p.high, p.total) * 1.02,
      projected: p.total,
      color: '--series-measure',
      scale: [`${fmtEur(soFar.total)} au ${dayShort(soFar.to)}`, `fin de période ≈ ${fmtEur(p.total)}`],
    })}
    ${missingNote(soFar)}
    ${lines(`
      ${soFarRows(soFar)}
      ${p.refs ? row(`Reste attendu d’ici au ${esc(dayShort(period.end, true))}`, `≈ ${fmtEur(p.restEnergy + p.restSubscription)}`, `≈ ${esc(fmtKwh(p.restKwh))} et ${fmtEur(p.restSubscription)} d’abonnement`) : ''}
      ${p.refs ? row('Facture prévue', `<strong>≈ ${fmtEur(p.total)}</strong>`) : ''}`)}
    ${monthLine(monthText(now.month, now.monthEnd))}
    ${howDetails('Comment c’est calculé', how(p))}
  </section>`;
}

function how(p: BillProjection): string {
  return `<p class="hint"><strong>À ce jour</strong> : les kWh du compteur Linky (tout le logement) au prix de chaque jour de votre contrat, taxes comprises, avec les heures creuses mesurées du chauffage et du chauffe-eau, le reste du logement étant supposé réparti sur la journée (8 h creuses sur 24) ; l’abonnement au prorata des jours ; un jour sans relevé compte comme les mêmes jours d’une année passée, au rythme des jours relevés (sans année précédente, à la moyenne des autres), jamais pour zéro. C’est le calcul de « Recouper avec une facture », sans facture en face.</p>
  <p class="hint"><strong>Jours à venir</strong> : les mêmes jours des années passées au compteur (${p.refs} année${p.refs > 1 ? 's' : ''} ici)${
    p.paces.size
      ? `, ${p.paces.size > 1 ? 'chacune ' : ''}au rythme de cette période face aux mêmes jours de cette année-là (${[...p.paces].map(([k, v]) => `× ${v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} face à ${k > 1 ? `${k} ans` : 'un an'} plus tôt`).join(', ')})${p.paces.size > 1 ? ', puis leur moyenne' : ''}`
      : ''
  }, aux prix connus pour ces jours, plus leur abonnement. Une année passée dont plus d’un jour sur dix manque au compteur (un seul jour manquant est toujours accepté) ne sert pas de référence, ni une année sans rythme connu quand d’autres en ont un.</p>
  <p class="hint"><strong>Fourchette</strong> : de l’année passée la plus basse, telle quelle, à la plus haute au rythme de cette année. Elle ne couvre ni un hiver hors norme, ni un changement de prix non annoncé, ni un changement d’équipement.</p>
  <p class="hint">Votre fournisseur peut compter autrement (relevé estimé, dates de relevé, offre de marché, services)\u00a0: vérifiez une facture reçue plus bas, dans « Recouper avec une facture ».</p>`;
}

function planCard(now: BillNow): string {
  const { plan, projection: p } = now;
  const head = '<div class="card-head"><h2 id="plan-title">Mensualités</h2></div>';
  if (!plan) {
    return `<section class="card" id="bill-plan" aria-labelledby="plan-title">${head}
      <p class="hint">Dites votre mensualité et le mois de votre facture annuelle : l’appli dira la régularisation attendue et la mensualité qui tomberait juste.</p>
      <p class="card-foot"><a class="link" href="${SETTINGS}">Saisir ma mensualité</a></p>
    </section>`;
  }
  if (typeof p === 'string') {
    return `<section class="card" id="bill-plan" aria-labelledby="plan-title">${head}
      <p class="hint">${plan.count} mensualités de ${fmtEur(plan.monthly)}, régularisation en ${MONTHS_LONG[plan.month - 1]}. ${esc(gapText(p))}</p>
      <p class="card-foot"><a class="link" href="${SETTINGS}">Changer ma mensualité</a></p>
    </section>`;
  }
  const r = regularisation(p, plan);
  const range = rangeText(r.low, r.high);
  const text = regularisationText(r, plan.month);
  const why = whyDue(r, p.total, now.before);
  const settle = settleMonthly(p, plan, lastDay());
  const month = MONTHS_LONG[plan.month - 1];
  const said = plan.paid && plan.paid.on >= p.period.from && plan.paid.on <= p.period.end ? plan.paid : null;
  const paidNote = said ? `${fmtEur(said.eur)} versés au ${dayShort(said.on)}, puis ${paymentsLeft(plan, p.period, said.on)} × ${fmtEur(plan.monthly)}` : `${plan.count} × ${fmtEur(plan.monthly)}`;
  return `<section class="card" id="bill-plan" aria-labelledby="plan-title">${head}
    <p class="bill-lead"><b class="num" id="bill-due">${esc(`${text[0].toUpperCase()}${text.slice(1)}`)}</b>${range ? `, ${esc(range)}` : ''}.</p>
    ${why ? `<p class="hint" id="bill-why">${esc(why)}</p>` : ''}
    ${lines(`
      ${row('Facture prévue', `≈ ${fmtEur(p.total)}`, `${esc(periodLabel(p.period))}, abonnement compris`)}
      ${row('Mensualités de la période', fmtEur(r.paid), esc(paidNote))}
      ${row('Régularisation attendue', `<strong>${r.due > 0 ? '+' : r.due < 0 ? '−' : ''}${fmtEur(Math.abs(r.due))}</strong>`, r.due > 0 ? 'à payer' : r.due < 0 ? 'remboursés' : '')}
      ${settle ? row(`Pour solder d’ici ${esc(month)}`, `<strong>${fmtEur(settle.monthly)}</strong> par mois`, settle.over >= 1 ? `et ${fmtEur(settle.over)} vous seraient quand même rendus` : settle.left > 1 ? `sur les ${settle.left} mensualités qui restent, une par mois` : 'sur la mensualité qui reste') : ''}
      ${row('Pour la période suivante', `<strong>${fmtEur(fairMonthly(p.total, plan.count))}</strong> par mois`, `${plan.count} mensualités, à facture égale`)}`)}
    <p class="hint muted">${r.settled ? 'Votre mensualité suit la facture prévue.' : r.due > 0 ? 'Demander une mensualité plus haute à votre fournisseur évite une facture de régularisation lourde ; rien ne l’y oblige.' : 'Demander une mensualité plus basse à votre fournisseur évite d’avancer cet argent.'} L’appli ne fait aucune démarche.</p>
    <p class="card-foot"><a class="link" href="${SETTINGS}">Changer ma mensualité</a></p>
  </section>`;
}

/** Called by pages.ts once this module is loaded. */
export function mountBill(zone: HTMLElement | null) {
  if (!zone || !zone.isConnected) return;
  const now = billNow();
  const budget = budgetCard();
  zone.removeAttribute('aria-busy');
  zone.outerHTML = html(
    `${billCard(now)}${planCard(now)}${
      budget ||
      `<section class="card" id="budget-card" aria-labelledby="budget-title"><div class="card-head"><h2 id="budget-title">Budget ${lastDay().slice(0, 4)}</h2></div>
        <p class="hint">Aucun budget fixé. Avec un budget, une ligne « À faire » de l’Accueil prévient quand l’année part au-dessus.</p>
        <p class="card-foot"><a class="link" href="${SETTINGS}">Fixer un budget annuel</a></p></section>`
    }`,
  );
}
