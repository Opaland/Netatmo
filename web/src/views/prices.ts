// Prices and contract form (#309: ⚙ Paramètres → Contrat et prix, « ce téléphone » unless shared).
import { type Prices, inferKvaChange } from '../analysis';
import { type State, ds, keepState, rerender, setState, state } from '../app';
import { onceSettled } from '../settle';
import { type ContractPeriod, OFFERS, periodAt } from '../offers';
import { contractInfo, contracts, esc, lastDay, longDate, nf0, priceAt, priceMode, tariffNames } from '../ui';
import { tenant, tenantPricesForm } from '../tenant';
import { dayLong } from '../glossary';
import { term } from '../lexicon';
import { alertHtml, radioField } from '../components';
import { icon } from '../icons';

/**
 * #889: a price typed changes every cost of the app without a word. The change says so once, in
 * the form (drawn again around the field) and to screen readers, with a way back to the price
 * before. `saved` lives for one drawing: the next one (another setting, another screen) drops it.
 */
let saved: { key: keyof Prices; before: number | null } | null = null;
const say = (msg: string) => {
  const el = document.getElementById('sr-status');
  if (el) el.textContent = msg;
};
export const PRICE_SAVED = 'Enregistré : les coûts sont recalculés.';
export const PRICE_UNDONE = 'Annulé : le prix d’avant est remis.';

/**
 * #990: a date is saved at each change, so that it is not lost when the app closes on it. Left with
 * an incomplete year (« 02 »), the day and month typed stayed with the year of before: the contract
 * goes back to what it was when the typing began, and the form says so for one drawing.
 */
let typing: { field: EventTarget; contracts: ContractPeriod[]; contractLocalEdit: boolean; places: number[] | null } | null = null;
let backTo: { row: number; from: string } | null = null;
const WHOLE = /^20\d\d-/; // not empty, nor a year being typed (0002, 0020, 0202), nor one digit too many
function watchDate(t: HTMLInputElement) {
  if (typing?.field === t) return;
  const row = placeOf(Number(t.dataset.contract));
  const { from } = contracts()[row];
  const start = (typing = { field: t, contracts: state.contracts, contractLocalEdit: state.contractLocalEdit, places });
  // #1011: the app closed in the middle of the typing (no blur comes then): what is kept on the device
  // is the contract of before, not the day typed with the year of before
  const closing = () => {
    if (typing !== start || !t.isConnected || WHOLE.test(t.value)) return;
    places = start.places; // back from the page cache, the typing goes on on the same period
    keepState({ contracts: start.contracts, contractLocalEdit: start.contractLocalEdit });
  };
  window.addEventListener('pagehide', closing);
  t.addEventListener(
    'blur',
    () => {
      typing = null;
      window.removeEventListener('pagehide', closing);
      if (WHOLE.test(t.value) || !t.isConnected) return;
      places = start.places;
      backTo = { row, from };
      t.value = from;
      // kept at once, so that what is pressed next acts on the contract of before; drawn after it
      keepState({ contracts: start.contracts, contractLocalEdit: start.contractLocalEdit });
      say(incomplete(from));
      onceSettled(() => backTo && rerender()); // null: drawn since, by that press
    },
    { once: true },
  );
}
const incomplete = (from: string) => `Date incomplète : la période reste au ${longDate(from)}.`;

/**
 * #981: the list is sorted at each change of a date, while the form, drawn again only once the field
 * is left, still shows the old order: `places[row]` is where the period of a row of the form stands
 * in the list. A click or a change on that form acts on the right period; once drawn again, the
 * focus follows the period it was on, whose new number is said.
 */
let places: number[] | null = null;
const placeOf = (row: number) => places?.[row] ?? row;
function followMoved() {
  const was = places;
  places = null;
  if (!was || was.every((now, row) => now === row)) return;
  setTimeout(() => {
    const el = document.activeElement as HTMLElement | null;
    const { contract, contractDel, field } = el?.dataset ?? {};
    const row = contract ?? contractDel;
    if (row === undefined || was[Number(row)] === undefined) return; // the focus is elsewhere: another screen
    const now = was[Number(row)];
    const to = contractDel === undefined ? `[data-contract="${now}"][data-field="${field}"]` : `[data-contract-del="${now}"]`;
    (document.querySelector<HTMLElement>(to) ?? document.querySelector<HTMLElement>(`[data-contract="${now}"][data-field="from"]`))?.focus();
    if (now !== Number(row)) say(`Cette période est maintenant la période ${now + 1}.`);
  });
}

export function pricesForm(labelledBy: string) {
  followMoved();
  const p = state.prices;
  const done = saved;
  saved = null;
  const back = backTo;
  backTo = null;
  if (tenant().on) return tenantPricesForm(p.base, p.sub, labelledBy); // S-12.6
  const [n1, n2] = tariffNames();
  const input = (key: keyof Prices, label: string, ph: string) =>
    `<label><span>${esc(label)}</span><input data-price="${key}" type="number" inputmode="decimal" step="0.0001" min="0" placeholder="${ph}" value="${p[key] ?? ''}"></label>`;
  const kvas = [...new Set(ds!.trve.map((r) => r.kva))].sort((a, b) => a - b);
  const now = priceAt(lastDay());
  const fmt4 = (v: number) => v.toFixed(4).replace('.', ',');
  const rows = contracts()
    .map(
      // #964: a named group per period, a visible label per field; the ✕ stands by the name of
      // the period it removes
      (c, i) => `<div class="contract-row" role="group" aria-labelledby="contract-${i}-title">
        <div class="contract-head"><p class="contract-title" id="contract-${i}-title">Période ${i + 1}</p>
        ${i > 0 ? `<button type="button" class="icon-btn contract-del" data-contract-del="${i}" aria-label="Supprimer la période ${i + 1}">${icon('close', 'inline')}</button>` : ''}</div>
        <label><span>Depuis le</span><input type="date" data-settle data-contract="${i}" data-field="from" min="2000-01-01" max="2099-12-31" value="${c.from}"></label>
        <label><span>Puissance</span><select data-contract="${i}" data-field="kva">${kvas.map((k) => `<option value="${k}" ${k === c.kva ? 'selected' : ''}>${k} kVA</option>`).join('')}</select></label>
        <label class="contract-offer"><span>Offre</span><select data-contract="${i}" data-field="offer">${OFFERS.map((o) => `<option value="${o.id}" ${o.id === c.offer ? 'selected' : ''}>${esc(o.supplier)} ${esc(o.label)}</option>`).join('')}</select></label>${back?.row === i ? `<p class="hint contract-back">${incomplete(back.from)}</p>` : ''}
      </div>`,
    )
    .join('');
  const mode = priceMode();
  const trve = ds!.offers.size
    ? `${radioField('Tarifs officiels selon mon contrat', mode === 'trve', { name: 'pmode', 'data-pmode': 'trve' })}
      ${
        mode === 'trve'
          ? `<p class="hint muted">Mon contrat, une période par changement d'offre ou de puissance souscrite :</p>${sharing()}${rows}
        <button type="button" class="link" id="contract-add">+ Ajouter un changement (puissance, offre)</button>
        ${kvaHint()}
        ${now ? `<p class="hint muted">Aujourd'hui : HP ${fmt4(now.hp)}\u00a0€, HC ${fmt4(now.hc)}\u00a0€/kWh, abonnement ${nf0.format(now.fixedYear / 12)}\u00a0€/mois TTC. Chaque jour est compté au tarif en vigueur ce jour-là (CRE, open data).</p>` : ''}`
          : ''
      }
      ${radioField('Mes propres prix', mode === 'manual', { name: 'pmode', 'data-pmode': 'manual' })}
      ${mode === 'manual' ? sharing() : ''}`
    : '';
  const manual =
    mode === 'manual' || !ds!.trve.length
      ? `<p class="hint muted">Prix TTC par ${term('kwh')}${ds!.meta.has_tariffs ? `, selon les ${term('hc', 'heures pleines et creuses')}` : ''}.</p>
    ${input('base', ds!.meta.has_tariffs ? 'Prix unique / avant HP-HC (€/kWh)' : 'Prix du kWh (€/kWh)', 'ex. 0,2516')}
    ${ds!.meta.has_tariffs ? input('t1', `${n1} (€/kWh)`, 'ex. 0,27') + input('t2', `${n2} (€/kWh)`, 'ex. 0,20') : ''}
    ${input('sub', 'Abonnement (€/mois)', 'ex. 15,65')}${
      done ? `<p class="hint" id="price-saved">${esc(PRICE_SAVED)} <button type="button" class="link" id="price-undo" data-price-undo="${done.key}" data-before="${done.before ?? ''}">Annuler</button></p>` : ''
    }`
      : '';
  // #746: named by the title of its card; a visually hidden legend was a box of 1 px whose text,
  // under the text spacing of WCAG 1.4.12, was cut
  return `<fieldset class="prices" aria-labelledby="${labelledBy}">${trve}${manual}</fieldset>`;
}

/** #309: one line for the settings list: « EDF Heures creuses · 9 kVA depuis le 1er oct. 2023 ». */
export function contractSummary(): string {
  if (priceMode() === 'manual') return 'mes propres prix';
  const list = contracts();
  const c = list[list.length - 1];
  if (!c) return '';
  const o = OFFERS.find((x) => x.id === c.offer);
  return `${o ? `${o.supplier} ${o.label}` : c.offer} · ${c.kva} kVA depuis le ${dayLong(c.from)}${contractInfo().source === 'shared' ? ' (partagé)' : ''}`;
}

/** The contract in force is the shared one (« foyer »). */
export const sharedNow = () => contractInfo().source === 'shared';

/** S-12.1: where the contract comes from, and how to share it or go back to the shared one. */
function sharing() {
  const info = contractInfo();
  const demo = ds!.source === 'demo';
  const share = demo ? '' : '<button type="button" class="link" data-share-contract>Partager</button>';
  if (info.source === 'shared') {
    return `<p class="hint"><span class="tag tag-info">partagé</span> <span class="muted">Contrat commun à tous les appareils (enregistré par la collecte).</span></p>${
      info.differs
        ? alertHtml(
            'info',
            `<p>Le contrat saisi sur cet appareil diffère du contrat partagé : c'est le contrat partagé qui s'applique.</p>
        <p class="alert-actions"><button type="button" class="link" id="contract-use-local">Utiliser plutôt celui de cet appareil</button>
        <button type="button" class="link" id="contract-forget-local">Oublier celui de cet appareil</button></p>`,
          )
        : ''
    }`;
  }
  if (info.shared) {
    return alertHtml(
      'info',
      `<p><strong>Modifié sur cet appareil</strong> · ${share || 'non partagé'} : les autres appareils gardent le contrat partagé.</p>
      <p class="alert-actions"><button type="button" class="link" id="contract-revert">Revenir au contrat partagé</button></p>`,
    );
  }
  return demo ? '' : `<p class="hint muted">Enregistré sur cet appareil seulement · ${share}</p>`;
}

/** S-2.8: propose the subscribed-power change the Linky max power reveals. */
function kvaHint() {
  if (!ds!.pmax.size) return '';
  const list = contracts();
  const first = list[0];
  const change = inferKvaChange(ds!.pmax, first.kva);
  if (!change) return `<p class="hint muted">Linky : votre puissance maximale n'a jamais dépassé ${first.kva} kVA.</p>`;
  const known = list.some((c) => c.kva >= change.to && c.from <= change.firstOver);
  if (known) return `<p class="hint muted">Linky : cohérent avec votre contrat (dépassement de ${first.kva} kVA le ${longDate(change.firstOver)}).</p>`;
  return alertHtml('warn', `<p>Votre Linky a dépassé <strong>${change.from} kVA</strong> pour la première fois le <strong>${longDate(change.firstOver)}</strong> : le compteur coupe au-delà de la puissance souscrite, vous étiez donc déjà en <strong>${change.to} kVA</strong> ce jour-là${
    change.lastWithin ? ` (passage entre le ${longDate(change.lastWithin)} et le ${longDate(change.firstOver)}, ou plus tôt)` : ''
  }.</p>
    <p class="alert-actions"><button type="button" class="primary small" id="kva-apply" data-day="${change.firstOver}" data-kva="${change.to}">Ajouter ce changement à mon contrat</button></p>`);
}

// ------------------------------------------------------------------ events
/** Contract periods buttons. Returns true when the click belonged to this form. */
export function handleClick(btn: HTMLElement): boolean {
  if (btn.id === 'price-undo') {
    const key = btn.dataset.priceUndo as keyof Prices;
    const before = btn.dataset.before ? Number(btn.dataset.before) : null;
    setState({ prices: { ...state.prices, [key]: before } });
    say(PRICE_UNDONE);
    // the button is gone with the message: the focus goes back to the field it was about
    document.querySelector<HTMLElement>(`[data-price="${key}"]`)?.focus();
    return true;
  }
  if (btn.id === 'contract-revert' || btn.id === 'contract-forget-local') {
    setState({ contracts: [], contractLocalEdit: false });
    return true;
  }
  if (btn.id === 'contract-use-local') {
    setState({ contractLocalEdit: true });
    return true;
  }
  if (btn.id === 'kva-apply') {
    const list = contracts().map((c) => ({ ...c }));
    const prev = periodAt(list, btn.dataset.day!)!;
    list.push({ from: btn.dataset.day!, offer: prev.offer, kva: Number(btn.dataset.kva) });
    setState({ contracts: list.sort((a, b) => (a.from < b.from ? -1 : 1)), contractLocalEdit: contractInfo().shared });
    return true;
  }
  if (btn.id === 'contract-add' || btn.dataset.contractDel !== undefined) {
    const at = placeOf(Number(btn.dataset.contractDel));
    const list = contracts().map((c) => ({ ...c }));
    if (btn.id === 'contract-add') list.push({ ...list[list.length - 1], from: lastDay() });
    else list.splice(at, 1);
    places = null;
    setState({ contracts: list, contractLocalEdit: contractInfo().shared });
    // the period added takes the focus; the one removed leaves it to the ✕ that took its place,
    // else to the one before, else to « + Ajouter » (the focus fell back to the top of the page)
    const n = contracts().length;
    if (btn.id === 'contract-add') {
      say(`Période ${n} ajoutée.`);
      document.querySelector<HTMLElement>(`[data-contract="${n - 1}"][data-field="from"]`)?.focus();
    } else {
      const i = at;
      say(`Période ${i + 1} supprimée.`);
      // the first period has no ✕: its date, when the one removed was the first
      document.querySelector<HTMLElement>(i === 0 ? '[data-contract="0"][data-field="from"]' : n > 1 ? `[data-contract-del="${Math.min(i, n - 1)}"]` : '#contract-add')?.focus();
    }
    return true;
  }
  return false;
}

/** Prices, price mode and contract fields. Returns true when the change belonged to this form. */
export function handleChange(t: HTMLInputElement | HTMLSelectElement): boolean {
  if (t.dataset.price) {
    const v = parseFloat(t.value.replace(',', '.'));
    const key = t.dataset.price as keyof Prices;
    const before = state.prices[key] ?? null;
    const next = Number.isFinite(v) && v > 0 ? v : null;
    if (next !== before) saved = { key, before };
    setState({ prices: { ...state.prices, [key]: next } });
    if (next !== before) say(PRICE_SAVED);
    return true;
  }
  if (t.dataset.pmode) {
    const next = t.dataset.pmode as State['priceMode'];
    const info = contractInfo();
    // Leaving the official tariffs while a shared contract applies is a change made here only.
    if (info.source === 'shared' && next === 'manual') setState({ priceMode: next, contracts: info.periods.map((c) => ({ ...c })), contractLocalEdit: true });
    else setState({ priceMode: next });
    return true;
  }
  if (t.dataset.contract !== undefined) {
    const list = contracts().map((c) => ({ ...c }));
    const row = Number(t.dataset.contract);
    const c = list[placeOf(row)];
    if (t.dataset.field === 'kva') c.kva = Number(t.value);
    else if (t.dataset.field === 'offer') c.offer = t.value;
    else {
      watchDate(t as HTMLInputElement);
      if (t.value === c.from || !WHOLE.test(t.value)) return true;
      c.from = t.value;
    }
    const order = [...list];
    list.sort((a, b) => (a.from < b.from ? -1 : 1));
    places = list.map((_, k) => list.indexOf(order[placeOf(k)]));
    setState({ contracts: list, contractLocalEdit: contractInfo().shared });
    return true;
  }
  return false;
}
