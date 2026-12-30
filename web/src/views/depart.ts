// Outils → « Je pars quelques jours », loaded on demand: what an absence to come saves (heating
// lowered, water heater cut) and what to do before the door closes. The dates stay on the screen:
// never kept nor sent, an empty home is nobody's business.
import { addDays } from '../aggregate';
import { signaturePoints } from '../analysis';
import { ds } from '../app';
import { referenceSeason } from '../checks';
import { alertHtml } from '../components';
import { DEFAULT_LEFT, DEFAULT_USUAL, LEFT_TEMPS, LOST_DAYS, MAX_AWAY, TANK_LOSS_DAY, heatSaved, nightsAway, pastWeather, tankSaved, usualSetpoint } from '../depart';
import { dayShort, fmt1, localDay } from '../glossary';
import '../simulators.css';
import { html } from '../trusted';
import { avgPrice, esc, fmtEur, fmtKwh, lastDay } from '../ui';
import { offlineNow, stoppedIn, stoppedShown } from './offline-rooms';
import { heatingPrice } from './setpoint';
import { currentHcHp } from './waterheater';

/** Below this outdoor mean (°C), the home is heated: its setpoints are the ones one lives with. */
const COLD_DAY = 12;
const LEFT_LABEL: Record<number, string> = { 7: '7 °C, hors-gel', 12: '12 °C', 14: '14 °C', 16: '16 °C', 17: '17 °C' };

const line = (what: string, value: string, note: string) => `<div><dt>${what}<small class="muted">${note}</small></dt><dd class="num">${value}</dd></div>`;
const range = (a: number, b: number, f: (v: number) => string) => (f(a) === f(b) ? `≈ ${f(a)}` : `${f(a)} à ${f(b)}`);

export function mountDepart(zone: HTMLElement | null) {
  if (!zone?.isConnected) return;
  const d = ds!;
  // the whole home leaves, whatever the filter of the other screens
  const records = d.records;
  const last = lastDay();
  const ref = d.weather ? referenceSeason(signaturePoints(records, d.weather), last) : null;
  const still = stoppedShown();
  const heating = new Set(records.filter((r) => r.cat === 'heating' && !still.has(r.room)).map((r) => r.room));
  const usual = (ref && usualSetpoint(d.temps, heating, ref.from, ref.to, (day) => (d.weather!.get(day)?.[2] ?? 99) < COLD_DAY)) ?? null;
  const tank = records.some((r) => r.cat === 'water_heater');
  const today = localDay();
  const start = addDays(today, 1);
  const off = offlineNow();
  const stopped = [...new Set(stoppedIn(last, last).map((o) => o.name))];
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
      ${stopped.length ? `<li id="dep-frost"><strong>Radiateur arrêté</strong> : ${esc(stopped.join(', '))}. Rien n’y protège du gel en votre absence : le remettre en hors-gel ou, s’il risque de geler, couper l’eau et purger.</li>` : ''}
      <li>Par temps de gel, garder au moins le hors-gel dans toutes les pièces où passe l’eau.</li>
      ${tank ? '<li id="dep-tank">Couper le chauffe-eau au tableau électrique, sauf s’il est dans un local qui peut geler. Au retour, le laisser chauffer un cycle complet (au moins 55 °C) avant la première douche.</li>' : ''}
    </ol>
    <p class="hint muted">Ces dates restent sur cet écran : elles ne sont ni enregistrées ni envoyées.</p>
    <details class="table-details"><summary>Comment c’est calculé</summary>
      <p class="hint"><strong>Chauffage</strong> : la signature énergétique de la dernière saison donne les kWh de plus par degré de froid. Elle est appliquée à la météo des mêmes dates les années passées, avec la température habituelle${usual === null ? `, supposée de ${DEFAULT_USUAL} °C faute de relevé` : ` (${fmt1(usual)} °C demandés en moyenne)`}, puis avec celle que vous laissez. La fourchette va de l’année la plus douce à la plus froide.</p>
      <p class="hint"><strong>Chauffe-eau</strong> : personne ne tire d’eau chaude, le couper n’évite donc que les pertes du ballon. Hypothèse : 200 litres, ${fmt1(TANK_LOSS_DAY)} kWh perdus par jour, moins ce qu’il faut pour le réchauffer au retour. L’eau chaude que vous n’utilisez pas pendant l’absence n’est pas comptée comme une économie.</p>
      <p class="hint muted">Pour le chauffage, ${LOST_DAYS} jour est retiré : les murs mettent du temps à refroidir, puis il faut les réchauffer. Le soleil, le vent et un poêle ne sont pas comptés.</p>
    </details>
  </section>`);
  const from = zone.querySelector<HTMLInputElement>('#dep-from')!;
  const to = zone.querySelector<HTMLInputElement>('#dep-to')!;
  const left = zone.querySelector<HTMLSelectElement>('#dep-left')!;
  const result = zone.querySelector<HTMLElement>('#dep-result')!;
  const tankStep = zone.querySelector<HTMLElement>('#dep-tank');
  // under half a kWh there is nothing to gain: the amount reads « ≈ 0 kWh », and cutting is not advised
  const few = (kwh: number) => kwh < 0.5;
  const heatPrice = heatingPrice() ?? avgPrice();
  const waterPrice = currentHcHp(localDay())?.hc ?? avgPrice();
  const show = () => {
    const nights = nightsAway(from.value, to.value);
    const cut = tank && nights !== null ? tankSaved(nights) : null;
    if (tankStep) tankStep.hidden = cut === null || few(cut);
    if (nights === null || from.value < today) {
      result.innerHTML = html(alertHtml('info', from.value < today ? 'Choisissez un départ à venir.' : `Choisissez un retour après le départ, dans les ${MAX_AWAY} jours.`));
      return;
    }
    const heat = ref ? heatSaved(pastWeather(d.weather!, from.value, nights), ref.fit, usual ?? DEFAULT_USUAL, Number(left.value), nights) : null;
    const eur = (kwh: number, price: number | null) => (price === null ? null : kwh * price);
    const sum = (h: number) => ({ kwh: h + (cut ?? 0), eur: heatPrice === null || (cut !== null && waterPrice === null) ? null : h * heatPrice + (cut ?? 0) * (waterPrice ?? 0) });
    const low = sum(heat?.low ?? 0);
    const high = sum(heat?.high ?? 0);
    const worth = high.eur === null ? high.kwh >= 1 : high.eur >= 1;
    const total = low.eur !== null && high.eur !== null ? range(low.eur, high.eur, fmtEur) : range(low.kwh, high.kwh, fmtKwh);
    // the amount alone on the right: « ≈ 4 kWh, moins de 1 € » did not fit a phone with the text at 200 %
    const saving = (what: string, kwh: number, price: number | null, note: string) => {
      const e = eur(kwh, price);
      const value = few(kwh) ? '≈ 0 kWh' : e === null ? `≈ ${fmtKwh(Math.round(kwh))}` : e < 1 ? '< 1 €' : `≈ ${fmtEur(e)}`;
      return line(what, value, `${few(kwh) || e === null ? '' : `≈ ${fmtKwh(Math.round(kwh))} ; `}${note}`);
    };
    result.innerHTML = html(`<p class="bill-lead">${
      worth
        ? `<b class="num" id="dep-total">${total}</b> d’économie${heat ? '' : ', chauffage non compté,'}`
        : // the heating unknown, « presque rien » would be said of the hot water alone
          `<b id="dep-total">${heat ? 'Presque rien à gagner' : 'Économie pas encore connue'}</b>`
    } du ${esc(dayShort(from.value))} au ${esc(dayShort(to.value))} (${nights} nuit${nights > 1 ? 's' : ''}).</p>
      <dl class="bill-lines">${
        heat
          ? saving(
              `Chauffage laissé à ${esc(left.value)} °C`,
              heat.kwh,
              heatPrice,
              `${heat.years > 1 ? `météo de ces dates sur ${heat.years} ans` : 'météo de ces dates sur une seule année passée'}, ${fmt1(heat.temp)} °C dehors en moyenne`,
            )
          : line('Chauffage', '—', 'non estimé : il faut la météo de ces dates et une saison de chauffe')
      }${cut === null ? '' : saving('Chauffe-eau coupé', cut, waterPrice, 'pertes d’un ballon de 200 litres, moins sa remise en chauffe')}</dl>`);
  };
  // the return follows a departure pushed after it: the dates never cross under the finger
  from.addEventListener('change', () => {
    // a year being typed (« 20261 ») is not a date yet
    if (/^\d{4}-/.test(from.value)) {
      if (to.value <= from.value) to.value = addDays(from.value, 7);
      to.min = addDays(from.value, 1);
    }
    show();
  });
  to.addEventListener('change', show);
  left.addEventListener('change', show);
  show();
}
