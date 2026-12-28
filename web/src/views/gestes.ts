// « Où sont les économies ? » (Outils), loaded on demand: the gains computed on other screens,
// ranked by euros per year (gestes.ts). Each figure is the one of its own screen, linked from its
// line: the offer comparison over the last twelve months, the subscribed power against the highest
// peak, one degree less by the setpoint simulation. The standby is listed apart: its cost is
// measured, what can be saved on it is not.
import { TODO_RANK, type TodoItem } from '../todo';
import { addTodo } from './todo';
import { addDays, minusYears } from '../aggregate';
import { trveAt } from '../analysis';
import { ds } from '../app';
import { alert, list } from '../components';
import { type Geste, MIN_GESTE_DAYS, OFFER_NAME, type OfferKey, lowerPower, offerSaving, rankGestes } from '../gestes';
import { onCard } from '../events';
import { fmt1 } from '../glossary';
import { pendingKind } from '../mes-gestes';
import { lazyCard } from '../lazy';
import { kva } from '../meter';
import { periodAt } from '../offers';
import { tenant } from '../tenant';
import { html } from '../trusted';
import { contracts, esc, filtered, fmtEur, fmtKwh, lastDay, nf0, priceMode } from '../ui';
import { comparison } from './offer-comparison';
import { oneDegreeLess } from './setpoint';

const OFFER_OF: Record<string, OfferKey> = { 'edf-trv-base': 'base', 'edf-trv-hphc': 'hphc' };
const OFFER_CAUTION: Record<OfferKey, string> = {
  tempo: 'Tempo suppose de consommer moins les jours rouges (22 par hiver, de 6 h à 22 h) : le calcul reprend vos habitudes telles quelles. Tarifs réglementés d’EDF, les offres de marché ne sont pas comparées.',
  hphc: 'Tarifs réglementés d’EDF, les offres de marché ne sont pas comparées. Les heures creuses sont celles relevées ou saisies dans l’appli.',
  base: 'Tarifs réglementés d’EDF, les offres de marché ne sont pas comparées.',
};

/** The twelve months that end on the last day of the data. */
const year = (): [string, string] => [addDays(minusYears(lastDay()), 1), lastDay()];

/** The contract in force, when the costs follow the regulated tariff (else the offer is not known). */
function contract(): { offer: OfferKey; id: string; kva: number } | null {
  if (tenant().on || priceMode() !== 'trve') return null;
  const c = periodAt(contracts(), lastDay());
  const offer = c && Object.hasOwn(OFFER_OF, c.offer) ? OFFER_OF[c.offer] : null;
  return c && offer ? { offer, id: c.offer, kva: c.kva } : null;
}

function offerGeste(): Geste | null {
  const c = contract();
  if (!c || !ds!.offers.size || !ds!.tempo.rows.length) return null;
  const cmp = comparison();
  const s = offerSaving(cmp.year, c.offer);
  if (!s) return null;
  return {
    id: 'offre',
    title: `Passer à l’offre ${OFFER_NAME[s.best]}`,
    eur: s.eur,
    detail: `Votre consommation des 12 derniers mois (${cmp.scope === 'logement' ? 'tout le logement' : 'chauffage et eau chaude'}, ${nf0.format(s.days)} jours comparables), facturée à l’offre ${OFFER_NAME[s.best]} au lieu de ${OFFER_NAME[c.offer]}, abonnement compris.`,
    caution: OFFER_CAUTION[s.best],
    href: '#outils-offres',
    link: 'Voir la comparaison des offres',
  };
}

function powerGeste(): Geste | null {
  const c = contract();
  if (!c) return null;
  const [from, to] = year();
  let peak = 0;
  let days = 0;
  for (const [d, v] of ds!.pmax) if (d >= from && d <= to) (days++, (peak = Math.max(peak, v)));
  if (days < MIN_GESTE_DAYS) return null;
  const step = lowerPower(peak, c.kva);
  const rows = ds!.offers.get(c.id) ?? [];
  const now = trveAt(rows, c.kva, to);
  const lower = step === null ? null : trveAt(rows, step, to);
  if (step === null || !now || !lower) return null;
  return {
    id: 'puissance',
    title: `Baisser la puissance souscrite à ${step} kVA`,
    eur: now.fixedYear - lower.fixedYear,
    detail: `Le pic le plus haut des 12 derniers mois est de ${kva(peak)} pour ${c.kva} kVA souscrits (${nf0.format(days)} jours relevés par le compteur) : à ${step} kVA, il reste ${fmt1(step - peak)} kVA de marge et l’abonnement coûte moins.`,
    caution: 'À confirmer sur un hiver froid : au-delà de la puissance souscrite, le compteur coupe. Le fournisseur peut facturer le changement.',
    href: '#usages',
    link: 'Voir la puissance maximale',
  };
}

function setpointGeste(): Geste | null {
  const s = oneDegreeLess(filtered());
  if (!s || s.eur <= 0) return null;
  return {
    id: 'consigne',
    title: 'Demander 1 °C de moins aux radiateurs',
    eur: s.eur,
    detail: `≈ ${fmtKwh(s.kwh)} de chauffage en moins (${nf0.format(s.pct)} %) sur la saison ${s.season.replace('-', '–')}${s.complete ? '' : ' (en cours)'}, d’après la pente mesurée de votre logement, au prix actuel.`,
    caution: 'Estimation : elle suppose toutes les pièces baissées d’un degré et ne dit rien du confort.',
    href: '#outils-consigne',
    link: 'Voir la simulation',
  };
}

/** The gains worth a line, the largest first. */
export const gestes = (): Geste[] => rankGestes([offerGeste(), powerGeste(), setpointGeste()]);

/** « Le plus rentable : passer à l’offre Tempo, ≈ 301 € par an », the subtitle of the row in Outils. */
export function gestesLine(): string {
  const [first, ...rest] = gestes();
  if (!first) return '';
  return `${first.title}, ≈ ${fmtEur(first.eur)} par an${rest.length ? ` · ${rest.length} autre${rest.length > 1 ? 's' : ''} piste${rest.length > 1 ? 's' : ''}` : ''}`;
}

/**
 * D166: the largest gain the app knows, as the last row of « À faire »: an action too, in euros a
 * year, with how many others there are; null when it knows none.
 */
export function gainsItem(all: Geste[]): TodoItem | null {
  const [first, ...rest] = all;
  if (!first) return null;
  return {
    key: 'gains',
    rank: TODO_RANK.gains,
    state: 'info',
    title: `Gagner ≈\u00a0${fmtEur(first.eur)} par an`,
    sub: `${first.title}${rest.length ? `, et ${rest.length} autre${rest.length > 1 ? 's' : ''} piste${rest.length > 1 ? 's' : ''}` : ''}.`,
    href: '#outils-economies',
  };
}

export function addGains() {
  const item = gainsItem(gestes());
  if (item) addTodo(item, true);
}

const gesteHtml = (g: Geste, i: number) => `<li class="card geste" id="geste-${g.id}">
    <h2>${i + 1}. ${esc(g.title)}</h2>
    <p class="geste-eur"><b class="num">≈\u00a0${esc(fmtEur(g.eur))}</b> par an</p>
    <p>${esc(g.detail)}</p>
    <p class="hint muted">${esc(g.caution)}</p>
    <p><a class="link" href="${esc(g.href)}">${esc(g.link)}</a></p>
    <p class="act-actions"><button type="button" class="link" data-act-kind="${g.id}">C’est fait : le noter dans Mes gestes<span class="sr-only"> (${esc(g.title)})</span></button></p>
  </li>`;

// #808: « C'est fait » opens the form of « Mes gestes » on the kind of this gain
onCard({
  click(el) {
    if (el.dataset.actKind === undefined) return false;
    pendingKind.set(el.dataset.actKind);
    location.hash = '#outils-gestes';
    return true;
  },
});

const hasCurve = () => !!((ds!.meta as { linky_curve_years?: number[] }).linky_curve_years ?? []).length;

export function mountGestes(zone: HTMLElement | null) {
  if (!zone?.isConnected) return;
  const all = gestes();
  const t = tenant().on;
  const veille = !t && hasCurve();
  zone.removeAttribute('aria-busy');
  zone.innerHTML = html(`${
    all.length
      ? `<p class="hint">Les gains que l’appli calcule déjà sur ses autres écrans, classés par euros par an, sur vos données réelles. Chaque ligne mène à son calcul.</p>
  <ol class="gestes" aria-label="Économies possibles, la plus grande d’abord">${all.map(gesteHtml).join('')}</ol>
  <p class="hint muted">Ces montants ne s’additionnent pas toujours : changer d’offre change aussi ce que rapporte un degré de moins.</p>`
      : alert(
          'info',
          'Rien de plus rentable à signaler',
          t
            ? 'En mode locataire, l’offre et la puissance du titulaire ne sont pas comparées, et la saison ne suffit pas encore à estimer un degré de moins.'
            : 'Votre offre est la moins chère de celles comparées, votre puissance est adaptée, ou il manque encore des jours pour le dire (il en faut près d’un an).',
        )
  }
  <p class="section-title">À examiner</p>
  ${list(
    [
      ...(veille ? [{ title: 'Veille', sub: 'ce que le logement consomme en permanence', href: '#usages-veille' }] : []),
      ...(t ? [] : [{ title: 'Autres usages en détail', sub: 'prises mesurées, appareils saisis, veille', href: '#usages-autres' }]),
      { title: 'Mes plannings', sub: 'la pièce monte-t-elle vraiment, et chauffe-t-elle en heures creuses ?', href: '#outils-plannings' },
    ],
    'À examiner',
  )}
  <p class="hint muted">Leur coût est mesuré ; ce qu’on peut y gagner dépend de ce qu’on y trouve, l’appli ne le chiffre pas.</p>`);
  const row = zone.querySelector<HTMLElement>('a[href="#usages-veille"] .s');
  const [from, to] = year();
  if (row) void lazyCard(() => import('./linky'), (m) => row.isConnected && m.standbyRow(row, { from, to }), { zone: null, what: 'Veille' });
}
