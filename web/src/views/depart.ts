// Outils → « Je pars quelques jours », loaded on demand: what an absence to come saves (heating
// lowered, water heater cut) and what to do before the door closes. The dates stay on the screen:
// never kept nor sent, an empty home is nobody's business.
import { addDays } from '../aggregate';
import { signaturePoints } from '../analysis';
import { activeRooms, ds } from '../app';
import { referenceSeason } from '../checks';
import { alertHtml } from '../components';
import { DEFAULT_LEFT, DEFAULT_USUAL, LEFT_TEMPS, LOST_DAYS, MAX_AWAY, heatSaved, nightsAway, pastWeather, usualSetpoint, waterSaved } from '../depart';
import { dayShort, fmt1, localDay } from '../glossary';
import '../simulators.css';
import { html } from '../trusted';
import { avgPrice, esc, fmtEur, filtered, fmtKwh, lastDay } from '../ui';
import { offlineNow } from './offline-rooms';
import { heatingPrice } from './setpoint';
import { currentHcHp } from './waterheater';

const LEFT_LABEL: Record<number, string> = { 7: '7 °C, hors-gel', 12: '12 °C', 14: '14 °C', 16: '16 °C', 17: '17 °C' };

const line = (what: string, value: string, note: string) => `<div><dt>${what}<small class="muted">${note}</small></dt><dd class="num">${value}</dd></div>`;
const range = (a: number, b: number, f: (v: number) => string) => (f(a) === f(b) ? `≈ ${f(a)}` : `${f(a)} à ${f(b)}`);

export function mountDepart(zone: HTMLElement | null) {
  if (!zone?.isConnected) return;
  const d = ds!;
  const records = filtered();
  const last = lastDay();
  const ref = d.weather ? referenceSeason(signaturePoints(records, d.weather), last) : null;
  const heating = new Set(activeRooms().filter((r) => r.category === 'heating').map((r) => r.id));
  const usual = (ref && usualSetpoint(d.temps, heating, ref.from, ref.to)) ?? null;
  const water = new Map<string, number>();
  for (const r of records) if (r.cat === 'water_heater') water.set(r.day, (water.get(r.day) ?? 0) + r.kwh);
  const today = localDay();
  const start = addDays(today, 1);
  const off = offlineNow();
  zone.removeAttribute('aria-busy');
  zone.innerHTML = html(`<section class="card" id="depart-card" aria-labelledby="depart-title">
    <div class="card-head"><h2 id="depart-title">Je pars quelques jours</h2></div>
    <div class="sim-form">
      <label>Départ<input type="date" id="dep-from" min="${today}" value="${start}"></label>
      <label>Retour<input type="date" id="dep-to" min="${start}" value="${addDays(start, 7)}"></label>
      <label>Température laissée<select id="dep-left">${LEFT_TEMPS.map((t) => `<option value="${t}"${t === DEFAULT_LEFT ? ' selected' : ''}>${LEFT_LABEL[t]}</option>`).join('')}</select></label>
    </div>
    <div id="dep-result" aria-live="polite"></div>
    <h3 class="money-h">Avant de fermer la porte</h3>
    <ol class="dep-steps">
      <li>Passer les radiateurs en mode absence dans l’application du fabricant, avec la date du retour si elle la demande. Sinon, compter quelques heures pour que les pièces remontent.</li>
      ${off.length ? `<li><strong>À régler sur place</strong>, hors ligne : ${esc(off.map((o) => o.name).join(', '))}. L’ordre donné à distance n’y arrivera pas.</li>` : ''}
      ${water.size ? '<li>Couper le chauffe-eau au tableau électrique. Au retour, le laisser chauffer un cycle complet avant la première douche.</li>' : ''}
      <li>Par temps de gel, garder au moins le hors-gel dans les pièces où passe l’eau.</li>
    </ol>
    <p class="hint muted">Ces dates restent sur cet écran : elles ne sont ni enregistrées ni envoyées.</p>
    <details class="table-details"><summary>Comment c'est calculé</summary>
      <p class="hint"><strong>Chauffage</strong> : la signature énergétique de la dernière saison donne les kWh de plus par degré de froid. Elle est appliquée à la météo des mêmes dates les années passées, avec la température habituelle${usual === null ? `, supposée de ${DEFAULT_USUAL} °C faute de relevé` : ` (${fmt1(usual)} °C demandés en moyenne)`}, puis avec celle que vous laissez. La fourchette va de l’année la plus douce à la plus froide.</p>
      <p class="hint"><strong>Chauffe-eau</strong> : sa journée médiane des 60 derniers jours.</p>
      <p class="hint muted">Dans les deux cas, ${LOST_DAYS} jour est retiré : les murs mettent du temps à refroidir, puis il faut les réchauffer, comme le ballon. Le soleil, le vent et un poêle ne sont pas comptés.</p>
    </details>
  </section>`);
  const from = zone.querySelector<HTMLInputElement>('#dep-from')!;
  const to = zone.querySelector<HTMLInputElement>('#dep-to')!;
  const left = zone.querySelector<HTMLSelectElement>('#dep-left')!;
  const result = zone.querySelector<HTMLElement>('#dep-result')!;
  const heatPrice = heatingPrice() ?? avgPrice();
  const waterPrice = currentHcHp()?.hc ?? avgPrice();
  const show = () => {
    const nights = nightsAway(from.value, to.value);
    if (nights === null) {
      result.innerHTML = html(alertHtml('info', `Choisissez un retour après le départ, dans les ${MAX_AWAY} jours.`));
      return;
    }
    const heat = ref ? heatSaved(pastWeather(d.weather!, from.value, nights), ref.fit, usual ?? DEFAULT_USUAL, Number(left.value), nights) : null;
    const tank = water.size ? waterSaved(water, last, nights) : null;
    const eur = (kwh: number, price: number | null) => (price === null ? null : kwh * price);
    const sum = (h: number) => ({ kwh: h + (tank ?? 0), eur: heatPrice === null || (tank !== null && waterPrice === null) ? null : h * heatPrice + (tank ?? 0) * (waterPrice ?? 0) });
    const low = sum(heat?.low ?? 0);
    const high = sum(heat?.high ?? 0);
    const worth = high.kwh >= 1;
    const total = low.eur !== null && high.eur !== null ? range(low.eur, high.eur, fmtEur) : range(low.kwh, high.kwh, fmtKwh);
    const money = (kwh: number, price: number | null) => {
      const e = eur(kwh, price);
      return `≈ ${fmtKwh(Math.round(kwh))}${e === null ? '' : `, ${e < 1 ? 'moins de 1 €' : fmtEur(e)}`}`;
    };
    result.innerHTML = html(`<p class="bill-lead">${
      worth ? `<b class="num" id="dep-total">${total}</b> d’économie` : '<b id="dep-total">Presque rien à gagner</b>'
    } du ${esc(dayShort(from.value))} au ${esc(dayShort(to.value))} (${nights} nuit${nights > 1 ? 's' : ''}).</p>
      <dl class="bill-lines">${
        heat
          ? line(
              `Chauffage laissé à ${esc(left.value)} °C`,
              money(heat.kwh, heatPrice),
              `${heat.years > 1 ? `météo de ces dates sur ${heat.years} ans` : 'météo de ces dates l’an dernier'}, ${fmt1(heat.temp)} °C dehors en moyenne`,
            )
          : line('Chauffage', '—', 'non estimé : il faut la météo de ces dates et une saison de chauffe')
      }${tank === null ? '' : line('Chauffe-eau coupé', money(tank, waterPrice), 'moins la remise en chauffe du ballon')}</dl>`);
  };
  // the return follows a departure pushed after it: the dates never cross under the finger
  from.addEventListener('change', () => {
    if (from.value && to.value <= from.value) to.value = addDays(from.value, 7);
    if (from.value) to.min = addDays(from.value, 1);
    show();
  });
  to.addEventListener('change', show);
  left.addEventListener('change', show);
  show();
}
