// S-2.15: "Et avec une pompe à chaleur air-air ?" — estimate from the energy signature of the
// last complete heating season (lazy module, placed in Analyse under the setpoint simulation).
import type { DayRecord } from '../aggregate';
import { offPeakShares, signaturePoints, noSimulationText } from '../analysis';
import { activeRooms, ds } from '../app';
import { referenceSeason, roomShares } from '../checks';
import { displayId } from '../household';
import { COP_CURVE, type CopMode, HP_DEFAULT, HP_SHARES, type HeatPumpInputs, parseHeatPumpInputs, simulateHeatPump } from '../heatpump';
import { esc, fmtEur, fmtKwh, lastDay, nf0, offCol, table } from '../ui';
import { currentHcHp } from './waterheater';
import { html } from '../trusted';
import '../simulators.css';
import { lsKey, sourceKey } from '../scope';
import { dayShort, fmt1 as num1, localDay } from '../glossary';
import { GEAR, icon } from '../icons';
import { wattsPerDegree } from '../isolation';
import { stoveName, woodOver } from './wood-state';

const key = () => sourceKey(lsKey('heatpump'), ds!.source); // #1163
const FRANCE_RENOV = 'https://france-renov.gouv.fr/';
type Inputs = HeatPumpInputs;
const SHARES: [(typeof HP_SHARES)[number], string][] = [
  [1, 'tout le chauffage'],
  [0.75, 'les trois quarts'],
  [0.5, 'la moitié'],
];

function load(): Inputs {
  try {
    return parseHeatPumpInputs(JSON.parse(localStorage.getItem(key()) ?? '{}'), HP_SHARES);
  } catch {
    return { ...HP_DEFAULT };
  }
}
function save(v: Inputs) {
  try {
    localStorage.setItem(key(), JSON.stringify(v));
  } catch {
    /* kept for this visit */
  }
}


/** Price of a heating kWh: current HP/HC prices mixed with the heating's own off-peak share. */
function heatingPrice(): { price: number; source: string } | null {
  const p = currentHcHp(localDay());
  if (!p) return null;
  const heating = new Set(activeRooms().filter((r) => r.category === 'heating').map((r) => r.id));
  const shares = offPeakShares(new Map([...ds!.tariffs].filter(([room]) => heating.has(displayId(ds!, room)))), offCol());
  return { price: shares.overall * p.hc + (1 - shares.overall) * p.hp, source: p.source };
}

/** Entry point: fills the placeholder section of Analyse, or removes it without a signature. */
export function mountHeatPump(card: HTMLElement | null, records: DayRecord[]) {
  if (!card || !ds || !card.isConnected) return;
  const ref = ds.weather ? referenceSeason(signaturePoints(records, ds.weather), lastDay()) : null;
  if (!ref) {
    card.innerHTML = html(`<p class="hint muted">${noSimulationText(records)}</p>`);
    card.hidden = false;
    return;
  }
  const input = load();
  /** What an installer asks first, each figure with where it comes from. */
  const installerBlock = () => {
    const w = wattsPerDegree(ref.fit.slope);
    const cold = -7;
    const need = (w * Math.max(0, (ref.fit.balance ?? 0) - cold)) / 1000;
    return `<h3 class="money-h">À montrer à l’installateur</h3>
    <dl class="bill-lines">${[
        ['Chauffage électrique de la saison', fmtKwh(measured), 'mesuré'],
        ...(top[1] > 0 ? [[`Jour le plus gourmand, ${esc(dayShort(top[0], true))}`, fmtKwh(top[1]), 'mesuré']] : []),
        ...(stove ? [[esc(stoveName()), `≈ ${fmtKwh(stove.kwh)}`, 'chaleur estimée d’après les achats de bois']] : []),
        ['Pertes couvertes par les radiateurs', `≈ ${nf0.format(Math.round(w / 5) * 5)} W/°C`, 'estimé, signature de la saison'],
        ['Température extérieure où le chauffage s’arrête', `≈ ${num1(ref.fit.balance ?? 0)} °C`, 'estimé, signature de la saison'],
        [`Puissance moyenne à −${-cold} °C dehors`, `≈ ${num1(need)} kW`, 'hypothèse : la droite prolongée jusque-là'],
    ]
      .map(([what, value, from]) => `<div><dt>${what}<small class="muted">${from}</small></dt><dd class="num">${value}</dd></div>`)
      .join('')}</dl>
    <p class="hint muted">Une moyenne sur la journée${stove ? ', sans la chaleur du poêle' : ''} : la puissance à installer se calcule pièce par pièce, avec une marge pour la remontée du matin.</p>`;
  };
  const measured = records.filter((r) => r.cat === 'heating' && r.day >= ref.from && r.day <= ref.to).reduce((s, r) => s + r.kwh, 0);
  const season = esc(ref.season.replace('-', '–'));
  const rooms = roomShares(records, ref.from, ref.to);
  const shares = activeRooms()
    .filter((r) => (rooms.get(r.id) ?? 0) >= 0.01)
    .sort((a, b) => rooms.get(b.id)! - rooms.get(a.id)!)
    .map((r) => `${r.name} ${nf0.format(rooms.get(r.id)! * 100)} %`)
    .join(', ');
  // the signature only knows the radiators: the heat of the stove is not in it, and it is said
  const wood = woodOver(ref.from, ref.to);
  const stove = wood && wood.kwh >= 1 ? wood : null;
  const coldest = records.reduce((m, r) => (r.cat === 'heating' && r.day >= ref.from && r.day <= ref.to ? m.set(r.day, (m.get(r.day) ?? 0) + r.kwh) : m), new Map<string, number>());
  const top = [...coldest].reduce<[string, number]>((m, x) => (x[1] > m[1] ? x : m), ['', 0]);
  card.hidden = false;
  card.innerHTML = html`<div class="card-head"><h2>Et avec une pompe à chaleur ? <small class="muted">estimation, air-air</small></h2></div>
    <p class="hint muted">Ce qu'aurait consommé le chauffage de la saison ${season}${ref.complete ? '' : ' (en cours)'} avec une pompe à chaleur air-air, à partir de votre signature énergétique. <strong>C'est une estimation, pas une étude thermique.</strong> Le SCOP est le COP moyen sur une saison.</p>
    <div class="sim-form">
      <label>Rendement<select id="hp-mode">
        <option value="scop" ${input.mode === 'scop' ? 'selected' : ''}>SCOP saisi</option>
        <option value="curve" ${input.mode === 'curve' ? 'selected' : ''}>Selon la température</option>
      </select></label>
      <label>SCOP bas<input id="hp-low" type="number" inputmode="decimal" min="1" max="8" step="0.1" value="${input.low}" ${input.mode === 'curve' ? 'disabled' : ''}></label>
      <label>SCOP haut<input id="hp-high" type="number" inputmode="decimal" min="1" max="8" step="0.1" value="${input.high}" ${input.mode === 'curve' ? 'disabled' : ''}></label>
      <label>Part chauffée par la PAC<select id="hp-share">${SHARES.map(([v, l]) => `<option value="${v}" ${v === input.share ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    ${shares ? `<p class="hint muted">Part de chaque pièce dans les radiateurs, mesurée sur la saison : ${esc(shares)}.</p>` : ''}
    <div id="hp-result" class="sim-result" aria-live="polite"></div>
    ${installerBlock()}
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint">Un radiateur électrique transforme 1 kWh d'électricité en 1 kWh de chaleur : la signature de la saison (pente ${num1(-ref.fit.slope)} kWh par °C, plus de chauffage au-dessus de ${num1(ref.fit.balance ?? 0)} °C) donne donc la chaleur ${stove ? 'que les radiateurs ont fournie' : 'dont le logement a besoin'} chaque jour, chaleur = pente × max(0, seuil − T<sub>ext</sub>), avec la température extérieure réelle du jour. Une pompe à chaleur fournit cette chaleur avec chaleur ÷ COP kWh d'électricité ; la part non couverte reste chauffée par les radiateurs.</p>
      <p class="hint">COP saisonnier : la fourchette saisie (le SCOP de l'étiquette énergie est mesuré en laboratoire, souvent plus haut qu'en usage réel). COP selon la température : courbe indicative d'une PAC air-air (${COP_CURVE.map(([t, c]) => `${t} °C → ${num1(c)}`).join(', ')}), interpolée chaque jour ; le bas de la fourchette retire 15 % (dégivrage, dimensionnement). <strong>Valeurs à vérifier</strong> sur la fiche du modèle proposé.</p>
      <p class="hint muted">Hypothèses : même confort (mêmes consignes), même isolation, apports inchangés ; ni le prix de l'installation, ni l'entretien, ni le changement d'abonnement, ni la climatisation d'été ne sont comptés. Le prix du kWh est celui d'aujourd'hui, avec la répartition heures pleines / creuses de votre chauffage.</p>
    </details>
    <p class="hint">Avant un devis, un conseiller <a href="${FRANCE_RENOV}" target="_blank" rel="noopener">France Rénov'</a> (service public, gratuit) peut vérifier le projet et les aides.</p>`;
  const modeEl = card.querySelector<HTMLSelectElement>('#hp-mode')!;
  const lowEl = card.querySelector<HTMLInputElement>('#hp-low')!;
  const highEl = card.querySelector<HTMLInputElement>('#hp-high')!;
  const shareEl = card.querySelector<HTMLSelectElement>('#hp-share')!;
  const price = heatingPrice();
  const show = () => {
    const v: Inputs = {
      mode: modeEl.value === 'curve' ? 'curve' : 'scop',
      low: Number(lowEl.value.replace(',', '.')),
      high: Number(highEl.value.replace(',', '.')),
      share: Number(shareEl.value),
    };
    lowEl.disabled = highEl.disabled = v.mode === 'curve';
    const zone = card.querySelector<HTMLElement>('#hp-result')!;
    if (v.mode === 'scop' && !(v.low >= 1 && v.high >= 1 && v.low <= 8 && v.high <= 8)) {
      zone.innerHTML = html('<p class="hint">Saisissez un SCOP entre 1 et 8 (une PAC air-air récente : souvent 3 à 4,5 en usage réel).</p>');
      return;
    }
    save(v);
    const mode: CopMode = v.mode === 'scop' ? { kind: 'scop', low: v.low, high: v.high } : { kind: 'curve' };
    const sim = simulateHeatPump(ds!.weather!, ref.from, ref.to, ref.fit, mode, v.share);
    if (!sim) {
      zone.innerHTML = html('<p class="hint muted">Signature insuffisante pour estimer.</p>');
      return;
    }
    const eur = (k: number) => (price ? fmtEur(k * price.price) : '—');
    const range = (a: number, b: number, f: (x: number) => string) => (Math.round(a) === Math.round(b) ? f(a) : `${f(a)} à ${f(b)}`);
    zone.innerHTML = html`<div class="verdict verdict-low">
      <span class="verdict-icon" aria-hidden="true">${icon('down', 'inline')}</span>
      <div><p class="verdict-title">Économie estimée : ${range(sim.savedLow, sim.savedHigh, fmtKwh)}${price ? ` · ${range(sim.savedLow * price.price, sim.savedHigh * price.price, fmtEur)}` : ''} sur la saison</p>
      <p class="verdict-sub">Saison ${season} : ${fmtKwh(sim.heatKwh)} de chauffage selon la signature (${fmtKwh(measured)} mesurés) → ${range(sim.lowKwh, sim.highKwh, fmtKwh)} d'électricité avec la PAC, COP saisonnier ${num1(sim.copLow)} à ${num1(sim.copHigh)}${sim.share < 1 ? `, ${nf0.format(sim.share * 100)} % du chauffage par la PAC` : ''}.</p></div>
    </div>
    ${table(
      ['Chauffage', 'kWh', '€', 'Économie'],
      [
        ['Radiateurs (modèle)', fmtKwh(sim.heatKwh), eur(sim.heatKwh), '—'],
        [`PAC favorable (COP ${num1(sim.copHigh)})`, fmtKwh(sim.lowKwh), eur(sim.lowKwh), `−${eur(sim.savedHigh)}`],
        [`PAC prudente (COP ${num1(sim.copLow)})`, fmtKwh(sim.highKwh), eur(sim.highKwh), `−${eur(sim.savedLow)}`],
      ],
      1,
      { stack: true },
    )}
    ${
      stove
        ? `<p id="hp-wood">Poêle gardé : ses ≈ ${fmtKwh(stove.kwh)} de chaleur s’ajoutent, hors de ce calcul. Remplacé lui aussi par la PAC : ${range(stove.kwh / sim.copHigh, stove.kwh / sim.copLow, fmtKwh)} d’électricité en plus${price ? ` (${range((stove.kwh / sim.copHigh) * price.price, (stove.kwh / sim.copLow) * price.price, fmtEur)})` : ''}, au lieu de ${fmtEur(stove.eur)} de bois.</p>`
        : ''
    }
    <p class="hint muted">Montants aux prix actuels. ${price ? `Prix du kWh de chauffage : ${num1(price.price * 100)} c€ (${esc(price.source)}).` : `Ajoutez vos prix (${GEAR}Paramètres → Contrat et prix) pour voir les montants en euros.`} ${sim.days} jours avec météo.</p>`;
  };
  card.dataset.live = ''; // unsaved.ts
  modeEl.addEventListener('change', show);
  lowEl.addEventListener('input', show);
  highEl.addEventListener('input', show);
  shareEl.addEventListener('change', show);
  show();
}
