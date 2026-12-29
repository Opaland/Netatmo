// S-12.6: "Mode locataire" card of the Settings view (lazy module). Per-device setting.
import { ds, rerender, setState, state } from '../app';
import { say, watchTyping, wholeDate } from '../date-field';
import { onCard } from '../events';
import { onceSettled } from '../settle';
import { esc, firstDay, lastDay, longDate } from '../ui';
import { type Tenant, leaseRefusal, leaseWindow, setTenant, tenant } from '../tenant';
import { html } from '../trusted';
import '../simulators.css';
import { switchField } from '../components';
import { GEAR } from '../icons';

/** #1167: why the date typed was not kept, said for one drawing. */
let refused: string | null = null;

export function mountTenant(card: HTMLElement | null) {
  if (!card || !ds || !card.isConnected) return;
  const t = tenant();
  const why = refused;
  refused = null;
  const price = state.prices.base;
  const lease = leaseWindow(t, firstDay(), lastDay());
  card.hidden = false;
  card.innerHTML = html`<h2>Mode locataire <small class="muted">sur cet appareil</small></h2>
    <p class="hint muted">Pour suivre son chauffage sans le compteur Linky ni le contrat du titulaire (propriétaire, bailleur), avec un coût juste et un bilan de fin de bail.</p>
    ${switchField('Je suis locataire', t.on, { id: 'tenant-on' })}
    ${
      t.on
        ? `<div class="sim-form">
      <label>Prix moyen du kWh (€)<input id="tenant-price" type="number" inputmode="decimal" min="0" step="0.0001" placeholder="ex. 0,2516" value="${price ?? ''}"></label>
      <label>Début du bail<input id="tenant-from" type="date" data-settle data-lease="leaseFrom" min="1900-01-01" max="2099-12-31" value="${t.leaseFrom ?? ''}"></label>
      <label>Fin du bail (facultatif)<input id="tenant-to" type="date" data-settle data-lease="leaseTo" min="1900-01-01" max="2099-12-31" value="${t.leaseTo ?? ''}"></label>
    </div>${why ? `<p class="hint" id="tenant-refused">${esc(why)}</p>` : ''}
    <p class="hint">${price === null ? '<strong>Saisissez un prix moyen</strong> (total de vos factures ÷ kWh facturés) : sans lui, aucun coût n\'est affiché.' : `Tous les coûts utilisent ${String(price).replace('.', ',')} € par kWh, quel que soit l'horaire.`} ${
      lease ? `Le rapport anonymisé couvre le bail : du ${longDate(lease.from)} au ${longDate(lease.to)}.` : 'Avec la date de début du bail, le rapport anonymisé ne couvre que le bail.'
    }</p>`
        : ''
    }
    <details class="table-details" ${t.on ? 'open' : ''}><summary>Ce qui change en mode locataire</summary>
      <ul class="facts">
        <li><strong>Coûts</strong> : votre prix moyen au kWh (et, si vous le saisissez dans ${GEAR}Paramètres → Contrat et prix, votre abonnement), jamais le contrat du titulaire.</li>
        <li><strong>Masqués, avec une phrase d'explication</strong> : les cartes Linky (part du logement, puissance maximale, courbe de charge), le comparateur d'offres et la simulation de recharge, le contrat partagé, les travaux (avant / après, affaire du propriétaire). Ils supposent le compteur et le contrat du titulaire.</li>
        <li><strong>Rapport anonymisé</strong> : la période du bail seulement, sans comparaison avec l'année d'avant (un autre occupant).</li>
        <li><strong>Inchangé</strong> : consommation des radiateurs et du chauffe-eau, comparaison des années, signature énergétique, consigne, pompe à chaleur, confort.</li>
      </ul>
    </details>`;
}

type Lease = 'leaseFrom' | 'leaseTo';
/** A lease date typed: same rule as the dates of the contract (date-field.ts); emptied, it is removed. */
function leaseTyped(t: HTMLInputElement) {
  const key = t.dataset.lease as Lease;
  const empty = () => t.value === '' && !t.validity.badInput; // badInput: a day without its year yet
  const next = (): Tenant => ({ ...tenant(), [key]: t.value || null });
  const ok = () => (empty() || wholeDate(t)) && !leaseRefusal(key, next(), longDate);
  watchTyping(t, () => {
    const before = { ...tenant() };
    return {
      ok,
      restore: () => setTenant({ leaseFrom: before.leaseFrom, leaseTo: before.leaseTo }),
      left: (kept) => {
        if (kept) {
          // emptied part by part: only the first one is a change of the field
          if (tenant()[key] === (t.value || null)) return;
          setTenant({ [key]: t.value || null });
          return onceSettled(rerender);
        }
        const was = before[key];
        const end = key === 'leaseTo';
        refused =
          (wholeDate(t) && leaseRefusal(key, next(), longDate)) || `Date incomplète : ${was ? `${end ? 'la fin' : 'le début'} du bail reste au ${longDate(was)}` : 'elle n’est pas enregistrée'}.`;
        t.value = was ?? '';
        say(refused);
        onceSettled(() => refused && rerender()); // null: drawn since, by that press
      },
    };
  });
  if (!ok() || tenant()[key] === (t.value || null)) return;
  setTenant({ [key]: t.value || null });
  setState({});
}

// #257: dispatched by main.ts, which waits for the field to be left before the page is drawn again
onCard({
  change(t) {
    if (t.id === 'tenant-on') setTenant({ on: (t as HTMLInputElement).checked });
    else if (t.id === 'tenant-price') {
      const v = parseFloat(t.value.replace(',', '.'));
      setState({ prices: { ...state.prices, base: Number.isFinite(v) && v > 0 ? v : null } });
      return true;
    } else if (t.dataset.lease !== undefined) {
      leaseTyped(t as HTMLInputElement);
      return true;
    } else return false;
    setState({});
    return true;
  },
});
