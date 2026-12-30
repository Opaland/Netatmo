// Outils → Une facture, loaded on demand: reconcile the cost with a real invoice (S-2.3).
// Fills the placeholder #invoice-zone left by overview.ts. The invoices typed here stay on
// this device, encrypted with the data key (local-store.ts), and are never sent anywhere.
import { type DayRecord, minusYears } from '../aggregate';
import { ds, onDatasetLoaded } from '../app';
import { type Invoice, type Reconciliation, invoiceKey, looksLikeBalance, reconcile, validInvoice, validInvoices } from '../invoice';
import { loadNote, noteKept, updateNote } from '../local-store';
import { costAvailable, costOf, esc, fmtKwh, firstDay, lastDay, longDate, nf0, useTrve } from '../ui';
import { meterPricing } from './bill-state';
import { html } from '../trusted';
import { onCard } from '../events';
import { alertHtml, switchField } from '../components';
import { GEAR } from '../icons';

const NOTE = 'invoices';
let invoices: Invoice[] | null = null;
let selected: string | null = null;
onDatasetLoaded(() => {
  invoices = null;
  selected = null;
});

const eur2 = (v: number) => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur2(Math.abs(v))}`;

/** Called by overview.ts once this module is loaded. */
export async function fillInvoice() {
  const zone = document.getElementById('invoice-zone');
  if (!zone) return;
  if (!invoices) {
    const d = ds!;
    const list = await loadNote(NOTE, d.source, d.key, validInvoices, []);
    if (ds !== d) return; // #247: locked or another dataset since
    invoices = list;
  }
  draw();
}

function draw() {
  const el = document.getElementById('invoice-zone') ?? document.getElementById('invoice-card');
  if (!el || !ds) return;
  el.outerHTML = html(card());
}

/** `yearBefore`: the same kWh at the prices of the same days a year earlier. */
function compute(inv: Invoice, yearBefore = false): Reconciliation {
  const pricing = meterPricing(); // one rule with the bill of the home (#802)
  const heat = new Map<string, number>();
  const water = new Map<string, number>();
  const heatRecs: DayRecord[] = [];
  const waterRecs: DayRecord[] = [];
  for (const r of ds!.records) {
    if (r.day < inv.from || r.day > inv.to) continue;
    const m = r.cat === 'water_heater' ? water : heat;
    m.set(r.day, (m.get(r.day) ?? 0) + r.kwh);
    (r.cat === 'water_heater' ? waterRecs : heatRecs).push(r);
  }
  return reconcile(inv, {
    linky: ds!.linky,
    heat,
    water,
    ...pricing,
    ...(yearBefore ? { priceAt: (day: string) => pricing.priceAt(minusYears(day)) } : {}),
    heatCost: costOf(heatRecs, inv.from, inv.to),
    waterCost: costOf(waterRecs, inv.from, inv.to),
  });
}

function result(inv: Invoice): string {
  const r = compute(inv);
  const period = `du ${longDate(inv.from)} au ${longDate(inv.to)} (${r.days} jours)`;
  const outside = inv.from < firstDay() || inv.to > lastDay();
  if (r.verdict === 'no-price' || r.appTotal === null || r.gap === null) {
    return alertHtml('info', `Facture ${period} : aucun prix connu pour cette période (contrat ou tarifs à renseigner dans le menu, ou période hors des données).`);
  }
  // the balance typed in place of the whole bill (150 € for twelve months): asked, never explained
  if (looksLikeBalance(inv, r)) {
    return alertHtml('warn', `Facture ${period} : ${eur2(inv.amount)} saisis, ${eur2(r.appTotal)} calculés par l’appli. Est-ce le solde à payer, une fois les mensualités déduites ? Recopiez plutôt le total TTC de la période, avant cette déduction.`);
  }
  const share = (v: number | null) => (v === null || inv.amount <= 0 ? '' : ` (${nf0.format((v / inv.amount) * 100)} % de la facture)`);
  const sourceKwh = r.scope === 'heating' ? 'radiateurs et chauffe-eau (pas de compteur Linky)' : 'compteur Linky';
  return `<div class="invoice-result">
    <p><strong>Facture ${period}</strong> <span class="tag ${r.verdict === 'ok' ? 'tag-good' : 'tag-warn'}">${r.verdict === 'ok' ? 'écart expliqué' : 'écart en partie inexpliqué'}</span></p>
    ${outside ? `<p class="hint">La période dépasse les données de l'appli (du ${longDate(firstDay())} au ${longDate(lastDay())}) : les jours hors données sont comptés comme manquants.</p>` : ''}
    <div class="table-wrap" tabindex="0"><table><tbody>
      <tr><th scope="row">Montant de la facture</th><td class="num">${eur2(inv.amount)}${inv.kwh !== null ? ` · ${fmtKwh(inv.kwh)}` : ''}</td></tr>
      <tr><th scope="row">Calculé par l'appli</th><td class="num">${eur2(r.appTotal)} · ${fmtKwh(r.appKwh)}</td></tr>
      <tr><th scope="row">dont énergie <small class="muted">${sourceKwh} × ${r.avgPrice!.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} €/kWh en moyenne</small></th><td class="num">${eur2(r.energy!)}</td></tr>
      ${r.subscription !== null ? `<tr><th scope="row">dont abonnement <small class="muted">au prorata</small></th><td class="num">${eur2(r.subscription)}</td></tr>` : ''}
      <tr><th scope="row">Écart (facture − appli)</th><td class="num"><strong>${signed(r.gap)}</strong>${r.gapPct !== null ? ` (${r.gapPct > 0 ? '+' : r.gapPct < 0 ? '−' : ''}${nf0.format(Math.abs(r.gapPct))} %)` : ''}</td></tr>
    </tbody></table></div>
    <h3 class="money-h">D'où vient l'écart</h3>
    <ul class="facts">${r.lines.map((l) => `<li>${esc(l.text)}</li>`).join('')}</ul>
    ${yearBefore(inv, r)}
    <h3 class="money-h">Part du chauffage et de l'eau chaude</h3>
    <p>Radiateurs : <strong>${fmtKwh(r.heatKwh)}</strong>${r.heatCost !== null ? `, ${eur2(r.heatCost)}${share(r.heatCost)}` : ''} · chauffe-eau : <strong>${fmtKwh(r.waterKwh)}</strong>${r.waterCost !== null ? `, ${eur2(r.waterCost)}${share(r.waterCost)}` : ''}${r.otherCost !== null ? ` · autres usages du logement (compteur moins radiateurs et chauffe-eau) : ${eur2(r.otherCost)}${share(r.otherCost)}` : ''}.</p>
    <p class="hint muted">Les autres usages (cuisine, éclairage, appareils) : <a class="link" href="#usages-flux">Où va l’électricité</a>.</p>
  </div>`;
}

/**
 * The same days a year earlier: how much of the change is the consumption, how much the price of
 * the kWh. Said only when every day was read on both sides: a lost day is not a cheaper bill.
 */
function yearBefore(inv: Invoice, r: Reconciliation): string {
  const before = compute({ ...inv, from: minusYears(inv.from), to: minusYears(inv.to) });
  if (r.missingDays || before.missingDays || r.energy === null || !before.energy) return '';
  const same = compute(inv, true).energy;
  if (same === null) return '';
  const price = r.energy - same;
  const used = r.energy - before.energy - price;
  return `<h3 class="money-h">Les mêmes jours, un an plus tôt</h3>
    <p id="inv-year">Hors abonnement, d’après l’appli : ${eur2(before.energy)} pour ${fmtKwh(before.appKwh)}, contre ${eur2(r.energy)} pour ${fmtKwh(r.appKwh)} cette fois, soit <strong>${signed(r.energy - before.energy)}</strong> : la consommation ${signed(used)}, le prix du kWh ${signed(price)}. <a class="link" href="#outils-expliquer">Expliquer un mois</a></p>`;
}

function card(): string {
  const list = invoices ?? [];
  const current = list.find((i) => invoiceKey(i) === selected) ?? list[list.length - 1] ?? null;
  const min = firstDay();
  const max = lastDay();
  return `<section class="card" id="invoice-card">
    <div class="card-head"><h2>Recouper avec une facture</h2></div>
    ${
      !costAvailable()
        ? `<p class="hint">Renseignez votre contrat ou vos prix (${GEAR}Paramètres → Contrat et prix) pour comparer une facture.</p>`
        : `<p class="hint muted">Recopiez la période de consommation et le total TTC, avant déduction des mensualités, d'une facture d'électricité : l'appli calcule ce qu'elle aurait facturé avec ${ds!.linky.size ? 'le compteur Linky' : 'les radiateurs et le chauffe-eau'} et ${useTrve() ? 'le tarif de votre contrat' : 'les prix que vous avez saisis'}, puis explique l'écart.</p>
    ${current ? result(current) : ''}
    <div class="absence-add invoice-form">
      <label class="money-field">Du <input type="date" id="inv-from" min="${min}" max="${max}" required></label>
      <label class="money-field">Au <input type="date" id="inv-to" min="${min}" max="${max}" required></label>
      <label class="money-field">Total TTC de la période (€) <small>avant déduction des mensualités</small> <input type="number" id="inv-amount" min="0" step="0.01" inputmode="decimal" required></label>
      <label class="money-field">kWh facturés <small>(facultatif)</small> <input type="number" id="inv-kwh" min="0" step="1" inputmode="numeric"></label>
    </div>
    ${switchField("Le montant comprend l'abonnement", true, { id: 'inv-sub' })}
    ${switchField('Index de fin estimé par le fournisseur', false, { id: 'inv-est' })}
    <p><button type="button" class="primary small" id="inv-add">Comparer cette facture</button> <span class="hint form-msg-inline" id="inv-msg" role="status"></span></p>
    ${
      list.length
        ? `<ul class="absence-list">${list
            .map(
              (i, n) => `<li><div><strong>${longDate(i.from)} → ${longDate(i.to)}</strong> · ${eur2(i.amount)}${i.estimated ? ' · <small class="muted">index estimé</small>' : ''}</div>
              ${current && invoiceKey(i) === invoiceKey(current) ? '<small class="muted">affichée ci-dessus</small> ' : `<button type="button" class="link" data-inv-show="${n}">Afficher</button> `}<button type="button" class="link" data-inv-del="${n}">Retirer</button></li>`,
            )
            .join('')}</ul>`
        : ''
    }
    ${noteKept(NOTE, ds!.source) ? '' : '<p class="hint muted">Ces factures dureront jusqu\'au verrouillage : reconnectez-vous avec la phrase de passe pour qu\'elles soient enregistrées (chiffrées) sur cet appareil.</p>'}
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint">Chaque jour de la période, la consommation du compteur Linky est comptée ${useTrve() ? "au prix du tarif réglementé du contrat en vigueur ce jour-là (prix TTC publiés par la CRE : TVA, accise et contribution d'acheminement comprises)" : 'aux prix que vous avez saisis'}, avec les heures creuses mesurées sur vos radiateurs et votre chauffe-eau, le reste du logement étant supposé réparti sur la journée (8 h creuses sur 24) ; l'abonnement est compté au prorata des jours. Un jour sans relevé compte comme les mêmes jours d’une année passée, au rythme des jours relevés (sans année précédente, à la moyenne des autres). L'écart est ensuite expliqué par les kWh facturés en plus ou en moins que le compteur (relevé estimé), puis le reste est jugé négligeable sous 3 % de la facture (2 € au moins).</p>
      <p class="hint muted">Les factures saisies restent sur cet appareil, chiffrées avec votre phrase de passe ; elles ne sont jamais envoyées (ni à GitHub, ni à l'IA), et un autre appareil ne les voit pas : seul le fichier « Emporter mes saisies » (Outils → Exporter mes données) les y porte.</p>
    </details>`
    }
  </section>`;
}

async function save(change: (now: Invoice[]) => Invoice[]) {
  const d = ds!;
  const { value } = await updateNote(NOTE, d.source, d.key, validInvoices, [], change);
  if (ds !== d) return; // #247: locked or another dataset since
  invoices = value;
  draw();
}

// #257: the controls of the card, dispatched by main.ts (no `onclick =` on the elements).
onCard({
  click(el) {
    const val = (id: string) => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';
    const checked = (id: string) => !!(document.getElementById(id) as HTMLInputElement | null)?.checked;
    if (el.id === 'inv-add') {
      const kwh = val('inv-kwh');
      const inv = validInvoice({
        from: val('inv-from'),
        to: val('inv-to'),
        amount: Number(val('inv-amount').replace(',', '.')),
        kwh: kwh === '' ? null : Number(kwh.replace(',', '.')),
        subscription: checked('inv-sub'),
        estimated: checked('inv-est'),
      });
      if (!inv || !val('inv-amount')) {
        document.getElementById('inv-msg')!.textContent = 'Indiquez les deux dates (la fin après le début) et le montant.';
        return true;
      }
      const key = (selected = invoiceKey(inv));
      void save((now) => [...now.filter((i) => invoiceKey(i) !== key), inv].sort((x, y) => (x.from < y.from ? -1 : 1)));
      return true;
    }
    if (el.dataset.invShow !== undefined) {
      const i = invoices?.[Number(el.dataset.invShow)];
      if (i) selected = invoiceKey(i);
      draw();
      return true;
    }
    if (el.dataset.invDel !== undefined) {
      const gone = invoices?.[Number(el.dataset.invDel)];
      if (gone) void save((now) => now.filter((i) => invoiceKey(i) !== invoiceKey(gone)));
      return true;
    }
    return false;
  },
});
