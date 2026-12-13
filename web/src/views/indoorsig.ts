// S-3.7: energy signature on the indoor − outdoor difference, with 95 % intervals, next to
// the outdoor-only signature. Lazily loaded under the "Signature énergétique" card.
import type { DayRecord } from '../aggregate';
import { ds, state } from '../app';
import { scatterChart, replaceHtml } from '../charts';
import { effectiveMapping } from '../comfort';
import { MIN_DAYS, indoorModule, seasonSignatures, signatureDays } from '../indoorsig';
import { seasonOf } from '../aggregate';
import { signatureTable } from './analyse';
import { activeRooms, chartValues, esc, fmt1, lastDay, measureColor } from '../ui';
import { judgedOut } from './quality';
import { html } from '../trusted';
import { dayLong, seasonLabel } from '../glossary';
import { alertHtml } from '../components';
import { countedHtml } from './counted';


export function renderIndoorSignature(card: HTMLElement, records: DayRecord[]) {
  const st = ds!.station;
  if (!st) return card.remove();
  const heating = activeRooms().filter((r) => r.category === 'heating');
  const mapping = effectiveMapping(heating, st.modules, state.roomModuleMap);
  const indoor = indoorModule(st, mapping, records);
  if (!indoor) return card.remove();
  const exclude = judgedOut(ds!.records, '0000-01-01', lastDay()); // #394: cut days too
  const sigs = seasonSignatures(signatureDays(records, ds!.weather, st, indoor, exclude)).slice(-3);
  const withDelta = sigs.filter((s) => s.delta);
  const latest = withDelta[withDelta.length - 1];
  const name = esc(st.modules[indoor].name);
  card.hidden = false;
  replaceHtml(card, `<div class="card-head"><h2>Chauffage selon l'écart dedans − dehors <small class="muted">${name} − dehors</small></h2><span class="card-period">${esc(seasonLabel(Number(latest?.season.slice(0, 4) ?? seasonOf(lastDay()).slice(0, 4))))}</span></div>
    <p class="hint muted">Les mêmes jours, mais selon l'<strong>écart</strong> de température entre ${name} (station Netatmo) et dehors.
    Les kWh de plus pour chaque degré d'écart disent ce que le logement perd (isolation, air renouvelé), quel que soit le réglage des radiateurs ;
    l'écart à partir duquel on chauffe est celui que couvrent la chaleur gratuite (soleil, occupants, appareils) : en dessous, pas de chauffage.
    Les valeurs sont dans le tableau de la carte ci-dessus.</p>
    ${
      latest
        ? `<div class="chart tall" id="indoor-sig-chart" role="img" aria-label="Chauffage selon l'écart intérieur − extérieur"></div>`
        : alertHtml('info', `Données insuffisantes : il faut au moins ${MIN_DAYS} jours de chauffage avec la température de ${name} et de l'extérieur dans une saison.`)
    }
    ${countedHtml(true)}`);
  // #303: one table for both signatures (same days, same fit), under the outdoor chart
  const tbl = document.getElementById('sig-table');
  if (tbl) tbl.innerHTML = html(signatureTable(sigs, Number(seasonOf(lastDay()).slice(0, 4)), true));
  if (!latest) return;
  const days = signatureDays(records, ds!.weather, st, indoor, exclude)
    .get(latest.season)!
    .filter((p) => p.tIn !== null);
  const pts = days.map((p) => [Math.round((p.tIn! - p.tOut) * 10) / 10, Math.round(p.kwh * 10) / 10, dayLong(p.day)] as [number, number, string]);
  const xs = pts.map((p) => p[0]);
  const f = latest.delta!;
  scatterChart(document.getElementById('indoor-sig-chart')!, {
    xName: `Écart ${st.modules[indoor].name} − extérieur (°C)`,
    yName: 'kWh / jour',
    slopeUnit: "kWh de plus par °C d'écart",
    series: [
      {
        name: seasonLabel(Number(latest.season.slice(0, 4))),
        color: measureColor(),
        points: pts,
        fit: { slope: f.slope, intercept: f.intercept, from: Math.max(Math.min(...xs), f.threshold ?? Math.min(...xs)), to: Math.max(...xs) },
      },
    ],
  });
  // #743: the points drawn, day by day (the fit is in the table of the card above)
  chartValues(
    document.getElementById('indoor-sig-chart')!,
    ['Jour', 'Écart (°C)', 'kWh'],
    days.map((p, i) => [esc(dayLong(p.day)), fmt1(pts[i][0]), fmt1(pts[i][1])]),
  );
}
