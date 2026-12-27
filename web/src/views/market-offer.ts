// Outils → Quelle offre ? (#798), loaded on demand: an offer of the market, copied from its price
// sheet, on the last twelve months of the home. Kept on this device only, encrypted with the data
// key (local-store.ts); nothing is sent.
import { ds, onDatasetLoaded } from '../app';
import { switchField } from '../components';
import { onCard } from '../events';
import { loadNote, saveNote } from '../local-store';
import { MAX_MONTH, MAX_NAME, MAX_PRICE, type MarketOffer, type MarketResult, priceOffer, validOffer } from '../market-offer';
import { html } from '../trusted';
import { tenant } from '../tenant';
import { costAvailable, esc, fmtEur, fmtKwh, lastDay, longDate, nf0 } from '../ui';
import { meterPricing } from './bill-state';
import { yearSplits } from './offer-comparison';

const NOTE = 'market-offer';
let offer: MarketOffer | null = null;
let loaded = false;
let persisted = true;
onDatasetLoaded(() => {
  offer = null;
  loaded = false;
  persisted = true;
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

function verdict(r: MarketResult, name: string): string {
  if (r.same) return `<strong>${name}</strong> et votre contrat coûtent <strong>à peu près le même prix</strong> : moins de 1 % d'écart.`;
  // the gap between the two totals of the table, as they are written there
  const gap = Math.abs(Math.round(r.offer.total) - Math.round(r.now.total));
  return `Avec <strong>${name}</strong>, vous auriez payé ≈ <strong>${fmtEur(gap)} de ${r.diff < 0 ? 'moins' : 'plus'}</strong> qu'avec votre contrat.`;
}

function result(o: MarketOffer): string {
  const now = meterPricing().priceAt(lastDay());
  const { days, scope } = yearSplits();
  const r = now && priceOffer(days, o, now);
  if (!r) return '<p class="hint" id="market-result" tabindex="-1">Aucun jour mesuré ou aucun prix connu sur les douze derniers mois : rien à comparer.</p>';
  const name = o.name ? esc(o.name) : 'cette offre';
  const row = (label: string, a: number, b: number) => `<tr><th scope="row">${label}</th><td class="num">${fmtEur(a)}</td><td class="num">${fmtEur(b)}</td></tr>`;
  return `<div id="market-result" tabindex="-1">
    <p class="period-total">${verdict(r, name)}</p>
    <p class="hint">Sur ${r.days < 360 ? `${r.days} jours mesurés seulement` : 'douze mois'}, au ${longDate(lastDay())} : ${fmtKwh(r.kwh)} ${
      scope === 'logement' ? 'pour tout le logement' : 'pour les radiateurs et le chauffe-eau seulement (ajoutez le Linky pour tout le logement)'
    }${r.weekend > 0 ? `, dont ${nf0.format(r.weekend * 100)} % au prix du week-end` : ''}.</p>
    <div class="table-wrap" tabindex="0"><table>
      <thead><tr><th scope="col">En euros TTC</th><th scope="col" class="num">Votre contrat</th><th scope="col" class="num">L'offre</th></tr></thead>
      <tbody>${row('Énergie', r.now.energy, r.offer.energy)}${row('Abonnement', r.now.subscription, r.offer.subscription)}${row('Total', r.now.total, r.offer.total)}</tbody>
    </table></div>
  </div>`;
}

const field = (id: string, label: string, value: number | null, max: number, step: string, required = false) =>
  `<label class="money-field">${label} <input type="number" id="${id}" min="0" max="${max}" step="${step}" inputmode="decimal" value="${value ?? ''}"${required ? ' required' : ''}></label>`;

function card(): string {
  if (!costAvailable()) return '';
  const o = offer;
  return `<section class="card" id="market-card">
    <h2>Et une offre de marché ?</h2>
    ${o ? result(o) : '<p>Recopiez les prix TTC d\'une offre qu\'on vous propose : l\'appli les applique à votre consommation des douze derniers mois.</p>'}
    <div class="offer-form">
      <label class="money-field">Nom de l'offre <input type="text" id="mo-name" maxlength="${MAX_NAME}" autocomplete="off" placeholder="facultatif" value="${esc(o?.name ?? '')}"></label>
      ${field('mo-month', 'Abonnement (€ par mois)', o?.month ?? null, MAX_MONTH, '0.01', true)}
    </div>
    <fieldset class="offer-form"><legend>Prix du kWh</legend>
      ${field('mo-hp', 'Heures pleines (€)', o?.hp ?? null, MAX_PRICE, '0.0001', true)}
      ${field('mo-hc', 'Heures creuses (€)', o?.hc ?? null, MAX_PRICE, '0.0001')}
      <p class="hint muted">Un seul prix ? Laissez les heures creuses vides.</p>
    </fieldset>
    <fieldset class="offer-form"><legend>Le week-end, si le prix change</legend>
      ${field('mo-we-hp', 'Heures pleines (€)', o?.weHp ?? null, MAX_PRICE, '0.0001')}
      ${field('mo-we-hc', 'Heures creuses (€)', o?.weHc ?? null, MAX_PRICE, '0.0001')}
    </fieldset>
    ${switchField('Jours fériés au prix du week-end', o?.holidays ?? false, { id: 'mo-holidays' })}
    <p><button type="button" class="primary small" id="mo-go">Comparer cette offre</button>${o ? ' <button type="button" class="link" id="mo-del">Retirer l\'offre</button>' : ''} <span class="hint form-msg-inline" id="mo-msg" role="status"></span></p>
    ${persisted ? '' : '<p class="hint muted">Cette offre durera jusqu\'au verrouillage : reconnectez-vous avec la phrase de passe pour qu\'elle soit enregistrée (chiffrée) sur cet appareil.</p>'}
    <details class="table-details"><summary>Comment c'est calculé</summary>
      <p class="hint">Les kWh de chaque jour des douze derniers mois sont comptés deux fois : aux prix de l'offre, puis à ceux de votre contrat <strong>en vigueur aujourd'hui</strong>${priceNow()}, abonnements au prorata des jours. Les prix d'hier fausseraient la comparaison : l'offre est à prendre maintenant.</p>
      <p class="hint">Les heures creuses de l'offre sont supposées être les vôtres. Les jours fériés sont ceux de la métropole, sans les deux jours propres à l'Alsace-Moselle. Une remise de bienvenue, un prix indexé ou des jours à prix majoré (« Sobriété », « Flex ») ne sont pas comptés.</p>
      <p class="hint muted">Les prix saisis restent sur cet appareil, chiffrés ; ils ne sont jamais envoyés.</p>
    </details>
  </section>`;
}

function priceNow(): string {
  const p = meterPricing().priceAt(lastDay());
  if (!p) return '';
  return p.hc === p.hp ? ` (${per(p.hp)} le kWh)` : ` (${per(p.hp)} en heures pleines, ${per(p.hc)} en heures creuses)`;
}

async function keep(o: MarketOffer | null) {
  offer = o;
  persisted = await saveNote(NOTE, ds!.source, ds!.key, o);
  draw();
  document.getElementById(o ? 'market-result' : 'mo-name')?.focus();
}

onCard({
  click(el) {
    if (el.id === 'mo-del') {
      void keep(null);
      return true;
    }
    if (el.id !== 'mo-go') return false;
    const input = (id: string) => document.getElementById(id) as HTMLInputElement;
    const ids = ['mo-month', 'mo-hp', 'mo-hc', 'mo-we-hp', 'mo-we-hc'];
    // the browser names the field and the reason (missing, over 2 €: typed in cents)
    const bad = ids.map(input).find((i) => !i.checkValidity());
    if (bad) {
      bad.reportValidity();
      document.getElementById('mo-msg')!.textContent = `Vérifiez les prix : en euros par kWh (0,1850 et non 18,50), ${MAX_PRICE} € au plus.`;
      return true;
    }
    const [month, hp, hc, weHp, weHc] = ids.map((id) => (input(id).value === '' ? null : input(id).valueAsNumber));
    const o = validOffer({ name: input('mo-name').value, month, hp, hc, weHp, weHc, holidays: input('mo-holidays').checked });
    if (!o) {
      document.getElementById('mo-msg')!.textContent = 'Indiquez au moins l\'abonnement et le prix du kWh, au-dessus de zéro.';
      return true;
    }
    void keep(o);
    return true;
  },
});
