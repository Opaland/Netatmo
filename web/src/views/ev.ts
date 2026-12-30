// S-2.14: "Et avec une voiture électrique ?" — charging simulation in Comparer (lazy module).
// Cost per offer (Base, HP/HC, Tempo) with and without the charge over the last 12 months, and,
// with the Linky 30-min curve, the half hours where the subscribed power would be exceeded.
import { addDays, bucketKeys, minusYears } from '../aggregate';
import { KVA_STEPS, compareOffers, comparedOffers, NO_BASE_TEXT, daySplits, offPeakShares } from '../analysis';
import { datasetDoc, ds, state } from '../app';
import { lastCurveDay } from '../curve';
import { loadCurve } from '../data';
import { daysBetween } from '../periods';
import { EV_DEFAULT, EV_POWERS, type EvInput, MIN_OFFER_DAYS, addCharge, chargePeaks, evPlan, evPlanOn, kmPerYear, noOffersText, parseEvInput } from '../ev';
import { periodAt, simulatedOver } from '../offers';
import { tenant } from '../tenant';
import { contracts, esc, firstDay, fmtEur, lastDay, longDate, nf0, offCol, table } from '../ui';
import { html } from '../trusted';
import '../simulators.css';
import { lsKey, sourceKey } from '../scope';
import { alertHtml, statusLine, waiting } from '../components';
import { offPeakSentence, shareOn } from '../offpeak';
import { offPeakNow } from './offpeak-state';
import { GEAR, icon } from '../icons';

const key = () => sourceKey(lsKey('ev'), ds!.source); // #1163
const POWERS: [(typeof EV_POWERS)[number], string][] = [
  [2.3, '2,3 kW (prise domestique)'],
  [3.7, '3,7 kW (prise renforcée)'],
  [7.4, '7,4 kW (borne)'],
  [11, '11 kW (borne triphasée)'],
];
const REF_KWH_100 = 17; // kWh/100 km of a typical compact car, for the distance hint only

function load(): EvInput {
  try {
    return parseEvInput(JSON.parse(localStorage.getItem(key()) ?? '{}'), EV_POWERS);
  } catch {
    return { ...EV_DEFAULT };
  }
}
function save(v: EvInput) {
  try {
    localStorage.setItem(key(), JSON.stringify(v));
  } catch {
    /* kept for this visit */
  }
}

// #247: the Linky curve of the dataset shown (forgotten when it changes and on lock).
const curveDoc = datasetDoc((d) => loadCurve(d));

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const kw = (w: number) => `${nf1.format(w / 1000)} kW`;
const hh = (h: number) => `${String(h % 24).padStart(2, '0')} h`;
const duration = (hours: number) => {
  const m = Math.round(hours * 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const contractKva = (day: string) => periodAt(contracts(), day)?.kva ?? 9;
const kvaAt = (day: string) => state.simKva ?? contractKva(day);
/** #946: does the power simulated in Offres change what is computed on these days? */
const simulated = (days: Iterable<string>) => simulatedOver(state.simKva, days, contractKva);

/** Entry point: appends the card to the Compare view (once), when the offers can be priced. */
export function mountEv(view: HTMLElement) {
  if (!ds || !view.isConnected || tenant().on || document.getElementById('ev-card')) return;
  if (!ds.offers.size || !ds.tempo.rows.length) return;
  const input = load();
  const hasCurve = !!((ds.meta as { linky_curve_years?: number[] }).linky_curve_years ?? []).length;
  view.insertAdjacentHTML(
    'beforeend',
    html`<section class="card" id="ev-card">
    <div class="card-head"><h2>Et avec une voiture électrique ? <small class="muted">simulation de recharge, 12 derniers mois</small></h2></div>
    <p class="hint muted">Ajoutez une recharge quotidienne à votre consommation réelle : coût par offre avec et sans voiture${hasCurve ? ', et demi-heures où le compteur dépasserait la puissance souscrite' : ''}.</p>
    <div class="sim-form">
      <label>Énergie rechargée par semaine (kWh)<input id="ev-kwh" type="number" inputmode="numeric" min="1" max="500" step="1" value="${input.kwhWeek}"></label>
      <label>Début de la recharge<select id="ev-start">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === input.startHour ? 'selected' : ''}>${hh(h)}</option>`).join('')}</select></label>
      <label>Puissance de charge<select id="ev-power">${POWERS.map(([p, l]) => `<option value="${p}" ${p === input.powerKw ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div id="ev-result" class="sim-result" aria-live="polite"></div>
    <div id="ev-peak" class="sim-result"></div>
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint">Chaque jour, la voiture se recharge de l'énergie de la semaine divisée par 7, à puissance constante, à partir de l'heure choisie (au-delà de minuit si besoin). Les heures creuses sont celles dites sous le résultat : lues dans vos relevés à la demi-heure, sinon saisies dans ${GEAR}Mon contrat, sinon supposées de 22 h à 6 h ; une demi-heure coupée par une borne compte au prorata de ses minutes. Cette énergie est ajoutée aux heures creuses ou pleines de chaque jour des 12 derniers mois, puis les trois offres sont recalculées comme dans « Quelle offre coûte le moins ? » : tarifs réglementés en vigueur chaque jour (CRE), abonnement compris, couleur Tempo réelle du jour où la recharge commence, puissance de votre contrat (ou celle simulée dans « Quelle offre coûte le moins ? »).</p>
      <p class="hint">Dépassements : à chaque demi-heure de la courbe de charge Linky, on ajoute la puissance de la recharge et on compare à la puissance souscrite (kVA assimilés à des kW). La courbe est une moyenne sur 30 minutes : un appel bref plus fort n'y apparaît pas, la marge réelle est donc plus faible.</p>
      <p class="hint muted">Hypothèses : recharge tous les jours à la même heure, pertes de charge comprises dans l'énergie saisie (environ 10 %), aucun changement d'habitude les jours rouges Tempo, pas d'offre spéciale véhicule électrique (heures super creuses). La conversion en kilomètres suppose ${REF_KWH_100} kWh/100 km.</p>
    </details>
  </section>`,
  );
  const card = document.getElementById('ev-card')!;
  const kwhEl = card.querySelector<HTMLInputElement>('#ev-kwh')!;
  const startEl = card.querySelector<HTMLSelectElement>('#ev-start')!;
  const powerEl = card.querySelector<HTMLSelectElement>('#ev-power')!;

  // Same day splits as the comparator, over the last 12 months.
  const d = ds;
  const last = lastDay();
  const from = addDays(minusYears(last), 1);
  const off = offCol();
  const splits = daySplits(d.records, d.tariffs, off, offPeakShares(d.tariffs, off), d.linky.size ? d.linky : null).filter(
    (s) => s.day >= from && s.day <= last,
  );
  const base = d.offers.get('edf-trv-base') ?? [];
  const hphc = d.offers.get('edf-trv-hphc') ?? [];
  const without = compareOffers(splits, kvaAt, base, hphc, d.tempo.rows, d.tempo.days);

  // #946: the power chosen in « Quelle offre ? » holds here too: never without a word
  const simulatedAt = state.simKva === null ? '' : `<p class="hint" id="ev-sim-kva">Puissance simulée : <strong>${state.simKva} kVA</strong>, choisie dans <a class="link" href="#outils-offres">Quelle offre ?</a></p>`;

  const read = (): EvInput => ({ kwhWeek: Number(kwhEl.value.replace(',', '.')), powerKw: Number(powerEl.value), startHour: Number(startEl.value) });
  const show = () => {
    const v = read();
    const zoneHc = card.querySelector<HTMLElement>('#ev-result')!;
    // #428: the shared off-peak hours (read, typed or assumed)
    const hc = offPeakNow(() => card.isConnected && show());
    if (!hc) {
      zoneHc.innerHTML = html(waiting('des heures creuses'));
      return;
    }
    // #797: the day described (« chaque jour ») is the last one, with the ranges of its season
    const plan = evPlan(v, shareOn(hc, last));
    const planOn = evPlanOn(v, hc); // #441: each day with the ranges in force that day
    const zone = card.querySelector<HTMLElement>('#ev-result')!;
    const peakZone = card.querySelector<HTMLElement>('#ev-peak')!;
    if (!plan || v.kwhWeek > 500) {
      zone.innerHTML = html('<p class="hint">Saisissez une énergie entre 1 et 500 kWh par semaine : à cette puissance, la recharge doit tenir en moins de 48 h.</p>');
      peakZone.innerHTML = html('');
      return;
    }
    save(v);
    const withEv = compareOffers(addCharge(splits, planOn ?? plan), kvaAt, base, hphc, d.tempo.rows, d.tempo.days);
    // #1035: the same days with and without the car, so the same offers
    const keys = comparedOffers(withEv);
    const names = { base: 'Base', hphc: 'Heures creuses', tempo: 'Tempo' };
    const tot = (r: typeof without, k: 'base' | 'hphc' | 'tempo') => r[k].energy + r[k].subscription;
    const best = (r: typeof without) => keys.reduce((a, b) => (tot(r, b) < tot(r, a) ? b : a), 'hphc');
    const bWith = best(withEv);
    const bWithout = best(without);
    const days = withEv.hphc.days;
    if (days < MIN_OFFER_DAYS) {
      // #946: the days do not depend on the charge typed, but on the power: no Base offer above 15 kVA
      zone.innerHTML = html(`<p class="hint">${esc(noOffersText(kvaAt(last), base, hphc, d.tempo.rows, daysBetween(firstDay(), last)))}</p>${simulatedAt}`);
      peakZone.innerHTML = html('');
      return;
    }
    const endMin = Math.round((v.startHour + plan.hours) * 60) % 1440;
    const hcPct = (plan.hc / plan.kwhDay) * 100;
    const evKwh = plan.kwhDay * days;
    const bestCost = tot(withEv, bWith) - tot(without, bWith);
    zone.innerHTML = html`<p class="hint">≈ <strong>${nf0.format(kmPerYear(v.kwhWeek, REF_KWH_100))} km par an</strong> pour une voiture à ${REF_KWH_100} kWh/100 km. Chaque jour : ${nf1.format(plan.kwhDay)} kWh en ${duration(plan.hours)}, de ${hh(v.startHour)} à ${hh(Math.floor(endMin / 60))} ${String(endMin % 60).padStart(2, '0')}, dont <strong>${nf0.format(hcPct)} %</strong> en heures creuses.</p>
    <p class="hint muted">${offPeakSentence(hc)}.</p>
    <div class="verdict">
      <span class="verdict-icon" aria-hidden="true">${icon(bWith === bWithout ? 'equal' : 'swap', 'inline')}</span>
      <div><p class="verdict-title">Avec la voiture, l'offre la moins chère serait ${names[bWith]}</p>
      <p class="verdict-sub">${
        bWith === bWithout ? 'Comme sans voiture.' : `Sans voiture, c'est ${names[bWithout]}.`
      } La recharge y coûterait ${fmtEur(bestCost)} sur ${days} jours (${nf0.format(evKwh)} kWh), soit ${nf1.format(((bestCost / evKwh) * REF_KWH_100) / 0.9)} € pour 100 km.</p></div>
    </div>
    ${table(
      ['Offre (12 mois)', 'Sans voiture', 'Avec', 'Recharge'],
      keys.map((k) => [
        `${names[k]}${k === bWith ? ' <span class="tag tag-info">moins chère</span>' : ''}`,
        fmtEur(tot(without, k)),
        fmtEur(tot(withEv, k)),
        `+${fmtEur(tot(withEv, k) - tot(without, k))}`,
      ]),
    )}
    ${withEv.base.days ? '' : html`<p class="hint" id="ev-nobase">${NO_BASE_TEXT}</p>`}
    ${simulated(splits.map((s) => s.day)) ? html`<p class="hint">Puissance souscrite simulée : ${state.simKva} kVA (choisie dans <a href="#outils-offres">Quelle offre coûte le moins ?</a>), pas celle de votre contrat.</p>` : ''}
    <p class="hint muted">Abonnement compris, ${days} jours chiffrés entre le ${longDate(splits[0]?.day ?? from)} et le ${longDate(last)}, ${
      d.linky.size ? 'tout le logement (Linky)' : 'radiateurs et chauffe-eau seulement (sans Linky, « sans voiture » ne couvre pas tout le logement ; la différence reste juste)'
    }.</p>`;
    drawPeaks(peakZone, plan, hasCurve);
  };
  card.dataset.live = ''; // unsaved.ts
  kwhEl.addEventListener('input', show);
  startEl.addEventListener('change', show);
  powerEl.addEventListener('change', show);
  show();
}

function drawPeaks(zone: HTMLElement, plan: NonNullable<ReturnType<typeof evPlan>>, hasCurve: boolean) {
  if (!ds) return;
  if (!hasCurve) {
    zone.innerHTML = html('<p class="hint muted">Dépassements de la puissance souscrite : disponibles avec la courbe de charge Linky (30 min), à activer dans votre espace Enedis.</p>');
    return;
  }
  const curve = curveDoc.get(ds, () => zone.isConnected && drawPeaks(zone, plan, hasCurve));
  if (!curve) {
    const failed = curveDoc.status(ds) === 'failed';
    zone.innerHTML = html(
      !failed ? waiting('de la courbe de charge') : statusLine(navigator.onLine ? 'Courbe de charge indisponible.' : 'Courbe de charge indisponible hors ligne.'),
    );
    return;
  }
  const end = lastCurveDay(curve);
  if (!end) {
    zone.innerHTML = html('<p class="hint muted">La courbe de charge Linky ne contient encore aucune mesure.</p>');
    return;
  }
  const from = addDays(minusYears(end), 1);
  const r = chargePeaks(curve, ds.meta.home.timezone, from, end, plan, kvaAt);
  const kva = kvaAt(end);
  const limit = simulated(bucketKeys(from, end, 'day')) ? `puissance simulée (${kva} kVA)` : `puissance souscrite (${kva} kVA aujourd'hui)`;
  const need = KVA_STEPS.find((k) => k * 1000 >= r.maxW) ?? 36;
  const when = r.maxKey ? ` le ${longDate(r.maxKey.slice(0, 10))} à ${r.maxKey.slice(11, 16)}` : '';
  zone.innerHTML = html`<h3>Le compteur tiendrait-il ?</h3>${
    r.slots
      ? alertHtml('warn', `Sur ${nf0.format(r.covered / 48)} jours de courbe de charge, <strong>${nf0.format(r.slots)} demi-heure${r.slots > 1 ? 's' : ''}</strong> (${r.days} jour${r.days > 1 ? 's' : ''}) dépasseraient la ${limit} avec la recharge, contre ${nf0.format(r.slotsBefore)} sans. Il faudrait au moins <strong>${need} kVA</strong>, ou une recharge plus lente ou plus tardive.`, { role: 'status' })
      : `<p class="hint"><strong>Aucune demi-heure</strong> au-dessus de la ${limit} sur ${nf0.format(r.covered / 48)} jours de courbe de charge, recharge comprise.</p>`
  }
  <p class="hint muted">Demi-heure la plus chargée avec la recharge : ${kw(r.maxW)}${when} (sans la voiture, le maximum était ${kw(r.maxBeforeW)}).</p>`;
}
