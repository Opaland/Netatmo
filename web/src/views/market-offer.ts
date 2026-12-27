// Outils → Quelle offre ? (#798), loaded on demand: an offer of the market, copied from its price
// sheet, on the last twelve months of the home. Kept on this device only, encrypted with the data
// key (local-store.ts); nothing is sent. What is being typed is kept across the redraws of the page.
import { ds, onDatasetLoaded, state } from '../app';
import { switchField } from '../components';
import { onCard } from '../events';
import { loadNote, noteKey, saveNote, writeSealed } from '../local-store';
import { MAX_NAME, type MarketOffer, type MarketResult, type OfferDraft, type OfferField, missingPrice, priceOffer, readDraft, validOffer } from '../market-offer';
import { periodAt } from '../offers';
import { html } from '../trusted';
import { tenant } from '../tenant';
import { contracts, costAvailable, esc, fmtEur, fmtKwh, lastDay, longDate, nf0, priceMode } from '../ui';
import { meterPricing } from './bill-state';
import { yearSplits } from './offer-comparison';

const NOTE = 'market-offer';
let offer: MarketOffer | null = null;
let draft: OfferDraft | null = null; // what is typed and not compared yet
let loaded = false;
let unsaved: 'offer' | 'removal' | null = null;
let saving: Promise<unknown> = Promise.resolve();
onDatasetLoaded(() => {
  offer = null;
  draft = null;
  loaded = false;
  unsaved = null;
});

/** Called by compare.ts once this module is loaded. */
export async function fillMarketOffer() {
  if (tenant().on) return;
  if (!loaded) {
    const d = ds!;
    const read = await loadNote(NOTE, d.source, d.key, validOffer, null);
    if (ds !== d) return; // #247: locked or another dataset since
    offer = read;
    loaded = true;
  }
  draw();
}

function draw() {
  const zone = document.getElementById('market-zone');
  if (zone && ds) zone.innerHTML = html(card());
}

const per = (v: number) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;
/** The power of the contract: the subscription of a price sheet depends on it. Null with prices typed by hand. */
const kva = () => (priceMode() === 'trve' ? (periodAt(contracts(), lastDay())?.kva ?? null) : null);

function verdict(r: MarketResult, name: string, scope: 'logement' | 'chauffage'): string {
  const what = scope === 'logement' ? 'une année comme la dernière' : 'une année de chauffage et d’eau chaude comme la dernière';
  const span = r.days < 360 ? `ces ${r.days} jours` : what;
  if (r.same) return `Avec <strong>${name}</strong>, ${span} coûterait <strong>à peu près le même prix</strong> qu'avec votre contrat.`.replace(/(jours) coûterait/, '$1 coûteraient');
  // the gap between the two totals of the table, as they are written there
  const gap = Math.abs(Math.round(r.offer.total) - Math.round(r.now.total));
  return `Avec <strong>${name}</strong>, ${span} coûterai${r.days < 360 ? 'en' : ''}t ≈ <strong>${fmtEur(gap)} de ${r.diff < 0 ? 'moins' : 'plus'}</strong> qu'avec votre contrat, aux prix d'aujourd'hui.`;
}

function result(o: MarketOffer): string {
  const open = '<div id="market-result" tabindex="-1" role="group" aria-label="Résultat">';
  const lacks = priceMode() === 'manual' ? missingPrice(state.prices) : null;
  if (lacks)
    return `${open}<p>Il manque ${lacks === 'sub' ? 'l’abonnement' : 'un prix du kWh'} de votre contrat pour comparer : <a class="link" href="#parametres-contrat">complétez-le dans Contrat et prix</a>.</p></div>`;
  const now = meterPricing().priceAt(lastDay());
  const { days, scope } = yearSplits();
  const r = now && priceOffer(days, o, now);
  if (!r) return `${open}<p>Aucun jour mesuré ou aucun prix connu sur les douze derniers mois : rien à comparer.</p></div>`;
  const row = (label: string, a: number, b: number) => `<tr><th scope="row">${label}</th><td class="num">${fmtEur(a)}</td><td class="num">${fmtEur(b)}</td></tr>`;
  const power = kva();
  return `${open}
    <p class="period-total">${verdict(r, o.name ? esc(o.name) : 'cette offre', scope)}</p>
    <p class="hint" id="market-stale"${draft ? '' : ' hidden'}>Calculé avec les prix d'avant votre modification : touchez « Comparer cette offre ».</p>
    <p class="hint">Sur ${r.days < 360 ? `${r.days} jours mesurés seulement` : 'douze mois'}, au ${longDate(lastDay())} : ${fmtKwh(r.kwh)} ${
      scope === 'logement' ? 'pour tout le logement' : 'pour les radiateurs et le chauffe-eau seulement (ajoutez le Linky pour tout le logement)'
    }${r.weekend > 0 ? `, dont ${nf0.format(r.weekend * 100)} % au prix du week-end` : ''}.${power ? ` Abonnements pour ${power} kVA.` : ''}</p>
    <div class="table-wrap" tabindex="0"><table>
      <thead><tr><th scope="col">En euros TTC</th><th scope="col" class="num">Contrat</th><th scope="col" class="num">Offre</th></tr></thead>
      <tbody>${row('Énergie', r.now.energy, r.offer.energy)}${row('Abonnement', r.now.subscription, r.offer.subscription)}${row('Total', r.now.total, r.offer.total)}</tbody>
    </table></div>
  </div>`;
}

const written = (v: number | null) => (v === null ? '' : v.toLocaleString('fr-FR', { useGrouping: false, maximumFractionDigits: 6 }));
const asDraft = (o: MarketOffer | null): OfferDraft => ({
  name: o?.name ?? '',
  holidays: o?.holidays ?? false,
  month: written(o?.month ?? null),
  hp: written(o?.hp ?? null),
  hc: written(o?.hc ?? null),
  weHp: written(o?.weHp ?? null),
  weHc: written(o?.weHc ?? null),
});

// (a text field: a number field in a browser that is not in French swallows the comma, « 12,5 » became 125)
const field = (f: OfferField, label: string, value: string, example: string) =>
  `<label class="money-field">${label} <input type="text" inputmode="decimal" autocomplete="off" maxlength="12" id="mo-${f}" data-mo="${f}" placeholder="${example}" value="${esc(value)}" aria-describedby="mo-msg"></label>`;

function card(): string {
  const d = draft ?? asDraft(offer);
  const power = kva();
  if (!costAvailable())
    return `<section class="card" id="market-card"><h2>Et une offre de marché ?</h2><p>Pour comparer une offre qu'on vous propose, <a class="link" href="#parametres-contrat">renseignez d'abord votre contrat ou vos prix</a>.</p></section>`;
  return `<section class="card" id="market-card">
    <h2>Et une offre de marché ?</h2>
    ${offer ? result(offer) : '<p>Recopiez les prix TTC d\'une offre qu\'on vous propose : l\'appli les applique à votre consommation des douze derniers mois.</p>'}
    <div class="no-print">
    <div class="offer-form">
      <label class="money-field">Nom de l'offre <input type="text" id="mo-name" data-mo="name" maxlength="${MAX_NAME}" autocomplete="off" placeholder="facultatif" value="${esc(d.name)}"></label>
      ${field('month', 'Abonnement (€ par mois)', d.month, 'ex. 15,65')}
      <p class="hint muted">${power ? `L'abonnement dépend de la puissance : prenez la ligne <strong>${power} kVA</strong>, celle de votre contrat.` : "L'abonnement dépend de la puissance : prenez la ligne de celle de votre contrat."}</p>
    </div>
    <fieldset class="offer-form"><legend>Prix du kWh</legend>
      ${field('hp', 'Prix, ou heures pleines (€)', d.hp, 'ex. 0,1850')}
      ${field('hc', 'Heures creuses (€)', d.hc, 'si différent')}
    </fieldset>
    <fieldset class="offer-form"><legend>Le week-end, si le prix change</legend>
      ${field('weHp', '<span class="sr-only">Week-end : </span>Prix, ou heures pleines (€)', d.weHp, 'si différent')}
      ${field('weHc', '<span class="sr-only">Week-end : </span>Heures creuses (€)', d.weHc, 'si différent')}
      ${switchField('Les jours fériés aussi', d.holidays, { id: 'mo-holidays', 'data-mo': 'holidays' })}
    </fieldset>
    <p class="form-msg" id="mo-msg" role="status"></p>
    <p><button type="button" class="primary small" id="mo-go">Comparer cette offre</button>${offer ? ' <button type="button" class="link" id="mo-del">Retirer l\'offre</button>' : ''}</p>
    ${
      unsaved
        ? `<p class="hint muted">${unsaved === 'offer' ? "Cette offre durera jusqu'au verrouillage : reconnectez-vous avec la phrase de passe pour qu'elle soit enregistrée (chiffrée) sur cet appareil." : "L'offre n'a pas pu être effacée de cet appareil : elle reviendra au prochain déverrouillage."}</p>`
        : ''
    }
    </div>
    <details class="table-details"><summary>Comment c'est calculé</summary>
      ${how()}
    </details>
  </section>`;
}

function how(): string {
  const p = meterPricing().priceAt(lastDay());
  const single = !p || p.hc === p.hp;
  return `<p class="hint">Les kWh de chaque jour des douze derniers mois sont comptés deux fois : aux prix de l'offre, puis à ceux de votre contrat <strong>au ${longDate(lastDay())}</strong>${
    p ? (single ? ` (${per(p.hp)} le kWh)` : ` (${per(p.hp)} en heures pleines, ${per(p.hc)} en heures creuses)`) : ''
  }, abonnements au prorata des jours. Ce n'est pas ce que vous avez payé : les tarifs ont changé dans l'année, et l'offre est à prendre maintenant.</p>
      <p class="hint">${
        single
          ? "Votre contrat n'a pas d'heures creuses : si l'offre en a, elles sont supposées celles que votre compteur ou vos radiateurs laissent deviner."
          : "Les heures creuses de l'offre sont supposées être les vôtres."
      } La part des radiateurs et du chauffe-eau y est mesurée quand elle est connue ; celle des autres usages est <strong>estimée</strong>, répartie sur la journée (8 h sur 24), week-end compris.</p>
      <p class="hint">Jours fériés de la métropole, sans les deux jours propres à l'Alsace-Moselle. Ne sont pas comptés : un jour de semaine au choix à prix réduit, des jours à prix majoré (« Sobriété », « Flex », Tempo), un prix indexé, une remise de bienvenue.</p>
      <p class="hint muted">Les prix saisis restent sur cet appareil, chiffrés ; ils ne sont jamais envoyés.</p>`;
}

/** Shown at once, saved after: nothing typed meanwhile is lost, and two saves never cross. */
function keep(o: MarketOffer | null) {
  const d = ds!;
  offer = o;
  draft = null;
  unsaved = null;
  draw();
  document.getElementById(o ? 'market-result' : 'mo-name')?.focus();
  if (!o) say('Offre retirée.', false);
  saving = saving.then(async () => {
    const done = o ? await saveNote(NOTE, d.source, d.key, o) : await writeSealed(noteKey(NOTE, d.source), d.key, null, true);
    if (done || ds !== d || offer !== o) return;
    unsaved = o ? 'offer' : 'removal';
    if (!draft) draw();
  });
}

const say = (text: string, fault = true) => {
  const msg = document.getElementById('mo-msg');
  if (!msg) return;
  msg.textContent = text;
  msg.toggleAttribute('data-wait', !fault); // not in the colour of an error
};

function compare() {
  const read = readDraft(draft ?? asDraft(offer));
  document.querySelectorAll('#market-card [aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
  if ('offer' in read) return keep(read.offer);
  say(read.message);
  const input = document.getElementById(`mo-${read.field}`);
  input?.setAttribute('aria-invalid', 'true');
  input?.focus();
}

function typed(t: HTMLElement): boolean {
  const key = t.dataset.mo as keyof OfferDraft | undefined;
  if (!key) return false;
  const i = t as HTMLInputElement;
  draft = { ...(draft ?? asDraft(offer)), [key]: key === 'holidays' ? i.checked : i.value };
  i.removeAttribute('aria-invalid');
  const stale = document.getElementById('market-stale');
  if (stale) stale.hidden = false;
  return true;
}

onCard({
  input: (t) => typed(t),
  change: (t) => typed(t),
  click(el) {
    if (el.id === 'mo-del') keep(null);
    else if (el.id === 'mo-go') compare();
    else return false;
    return true;
  },
});
