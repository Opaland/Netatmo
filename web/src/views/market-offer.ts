// #798 (D169): Outils → « Quelle offre ? », the card « Une offre de marché ». The owner copies the
// prices of an offer (week, weekend and holidays); it is priced over the last twelve months, on the
// same days as the regulated offers of the card above. Kept on this device, encrypted (local-store.ts).
import '../simulators.css';
import { datasetDoc, ds, onDatasetLoaded } from '../app';
import { alertHtml, countedNote, waiting } from '../components';
import { loadNote, noteKey, writeSealed } from '../local-store';
import { type MarketForm, type MarketOffer, marketCost, parseMarketForm, readMarketOffer } from '../market-offer';
import { html } from '../trusted';
import { esc, fmtEur, nf0, table } from '../ui';
import { comparison } from './offer-comparison';
import { scopeTag } from './settings';

const NOTE = 'offre-marche';
const doc = datasetDoc((d) => loadNote<MarketOffer | null>(NOTE, d.source, d.key, readMarketOffer, null));
// Set from `doc`, then by the form (until the dataset changes).
let offer: MarketOffer | null | undefined;
/** What was typed and refused: shown again, not lost. */
let draft: MarketForm | null = null;
let message: { ok: boolean; text: string } | null = null;
let formOpen = false;
onDatasetLoaded(() => {
  offer = undefined;
  draft = message = null;
  formOpen = false;
});

/** A year is said from this many days (winter included); under it, the days are. */
const FULL_YEAR = 360;

const typed = (v: number) => String(v).replace('.', ',');
const asForm = (o: MarketOffer): MarketForm => ({
  name: o.name,
  weekHp: typed(o.week[0]),
  weekHc: o.week[1] === o.week[0] ? '' : typed(o.week[1]),
  weekendHp: typed(o.weekend[0]),
  weekendHc: o.weekend[1] === o.weekend[0] ? '' : typed(o.weekend[1]),
  holidays: o.holidays,
  monthly: typed(o.monthly),
});
const EMPTY: MarketForm = { name: '', weekHp: '', weekHc: '', weekendHp: '', weekendHc: '', holidays: true, monthly: '' };

function result(o: MarketOffer): string {
  const { yearDays, year, scope } = comparison();
  const days = yearDays();
  if (!days.length) return '<p class="hint muted">Aucun jour des 12 derniers mois ne peut être comparé aux tarifs réglementés.</p>';
  const mine = marketCost(days, o);
  const total = (c: { energy: number; subscription: number }) => c.energy + c.subscription;
  const gap = total(year.hphc) - total(mine);
  const span = days.length >= FULL_YEAR ? 'Sur les 12 derniers mois' : `Sur les ${days.length} jours comparables des 12 derniers mois`;
  const verdict =
    Math.abs(gap) < 1
      ? `elle aurait coûté autant que les heures pleines / creuses au tarif réglementé`
      : `elle aurait coûté <strong>${fmtEur(Math.abs(gap))} de ${gap > 0 ? 'moins' : 'plus'}</strong> que les heures pleines / creuses au tarif réglementé`;
  const rows: [string, number][] = [
    [o.name, total(mine)],
    ['Heures pleines / creuses', total(year.hphc)],
    ['Base', total(year.base)],
    ['Tempo', total(year.tempo)],
  ];
  rows.sort((a, b) => a[1] - b[1]);
  return `<p id="market-result">${span}, ${verdict}.</p>
    ${table(['Offre', 'Coût, abonnement compris'], rows.map(([name, eur]) => [esc(name), fmtEur(eur)]))}
    ${countedNote(
      `${scope === 'logement' ? 'tout le logement' : 'les radiateurs et le chauffe-eau seulement'}, ${days.length} jours, vos habitudes telles quelles. ${nf0.format(mine.cheap * 100)} % de votre consommation tombe ${
        o.holidays ? 'un week-end ou un jour férié' : 'un week-end'
      }. Les prix saisis sont appliqués à toute la période ; les tarifs réglementés, ceux en vigueur chaque jour. Heures creuses supposées aux mêmes heures que les vôtres.`,
    )}`;
}

export function mountMarketOffer(el: HTMLElement | null) {
  if (!el || !ds) return;
  if (offer === undefined) {
    const v = doc.get(ds, () => el.isConnected && mountMarketOffer(el));
    if (v === undefined && doc.status(ds) !== 'failed') {
      el.innerHTML = html(`<section class="card">${waiting('de votre offre')}</section>`);
      return;
    }
    offer = v ?? null;
  }
  const f = draft ?? (offer ? asForm(offer) : EMPTY);
  const field = (key: Exclude<keyof MarketForm, 'holidays'>, label: string, placeholder: string, text = false) =>
    `<label>${label}<input type="text"${text ? ' maxlength="40"' : ' inputmode="decimal"'} autocomplete="off" data-market="${key}" placeholder="${placeholder}" value="${esc(f[key])}"></label>`;
  el.innerHTML = html(`<section class="card" id="market-card" aria-labelledby="market-title">
    <div class="card-head"><h2 id="market-title">Une offre de marché</h2>${scopeTag('appareil')}</div>
    ${offer ? result(offer) : '<p class="hint">Certaines offres vendent le kWh moins cher le week-end, et plus cher en semaine. Recopiez leurs prix : l’appli les applique à vos 12 derniers mois.</p>'}
    <details class="table-details" id="market-form"${formOpen || draft ? ' open' : ''}><summary>${offer ? 'Modifier les prix' : 'Saisir les prix d’une offre'}</summary>
      <p class="hint">Sur la fiche tarifaire du fournisseur, en euros TTC, pour la puissance de votre contrat. Sans heures creuses dans l’offre, laissez leurs champs vides.</p>
      <div class="sim-form">
        ${field('name', 'Nom de l’offre', 'ex. Week-end', true)}
        ${field('monthly', 'Abonnement (€ par mois)', 'ex. 16,50')}
        ${field('weekHp', 'Semaine, heures pleines (€/kWh)', 'ex. 0,2300')}
        ${field('weekHc', 'Semaine, heures creuses (€/kWh)', 'facultatif')}
        ${field('weekendHp', 'Week-end, heures pleines (€/kWh)', 'ex. 0,1700')}
        ${field('weekendHc', 'Week-end, heures creuses (€/kWh)', 'facultatif')}
      </div>
      <label class="switch"><span>Jours fériés au prix du week-end</span><input type="checkbox" role="switch" data-market="holidays"${f.holidays ? ' checked' : ''}></label>
      <div class="controls">
        <button type="button" class="btn secondary" id="market-save">Comparer cette offre</button>
        ${offer ? '<button type="button" class="link" id="market-clear">Effacer l’offre saisie</button>' : ''}
      </div>
      <p class="hint muted">Les offres dont certains jours d’hiver coûtent beaucoup plus cher (jours de sobriété, de pointe) ne sont pas simulées : le résultat serait trop beau. Les deux jours fériés propres à l’Alsace-Moselle ne sont pas comptés.</p>
    </details>
    ${message ? alertHtml(message.ok ? 'info' : 'bad', esc(message.text), { role: 'status' }) : ''}
  </section>`);
  const redraw = (focus: string) => {
    if (!el.isConnected) return;
    mountMarketOffer(el);
    el.querySelector<HTMLElement>(focus)?.focus();
  };
  const keep = async (o: MarketOffer | null, done: string) => {
    offer = o;
    draft = null;
    const kept = await writeSealed(noteKey(NOTE, ds!.source), ds!.key, o, o === null);
    message = { ok: true, text: kept ? `${done}.` : `${done} (jusqu’au verrouillage seulement : cet appareil n’a pas pu l’enregistrer).` };
    redraw('#market-form summary');
  };
  el.querySelector('#market-form')?.addEventListener('toggle', (e) => {
    formOpen = (e.currentTarget as HTMLDetailsElement).open;
  });
  el.querySelector('#market-save')?.addEventListener('click', () => {
    const v = (k: keyof MarketForm) => el.querySelector<HTMLInputElement>(`[data-market="${k}"]`)!;
    const form: MarketForm = {
      name: v('name').value,
      weekHp: v('weekHp').value,
      weekHc: v('weekHc').value,
      weekendHp: v('weekendHp').value,
      weekendHc: v('weekendHc').value,
      holidays: v('holidays').checked,
      monthly: v('monthly').value,
    };
    const o = parseMarketForm(form);
    if (typeof o === 'string') {
      draft = form;
      message = { ok: false, text: o };
      return redraw('#market-save');
    }
    formOpen = false;
    void keep(o, 'Offre enregistrée, chiffrée sur cet appareil');
  });
  el.querySelector('#market-clear')?.addEventListener('click', () => void keep(null, 'Offre effacée'));
}
