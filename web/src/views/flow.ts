// #807 « Où va l'électricité » (Usages): the meter on the left, one row per destination on the
// right, joined by ribbons as thick as their share. Every row leads to the screen that details it.
// The drawing is an SVG of its own, hidden from assistive technology: the rows carry every figure,
// so there is no table to unfold and no chart library to load. Loaded on demand.
import { ds } from '../app';
import { color, countedNote, list, waiting } from '../components';
import { type Flow, type FlowKind, ROW, flowChart, flowSentence, measuredDetail, measuredNote, overText, pct, ribbons } from '../flow';
import type { HomeRange } from '../home';
import { coverage, coveredText, periodShort } from '../meter';
import { html } from '../trusted';
import { activeRooms, esc, fmtKwh, nf0 } from '../ui';
import { noSplit, periodSplit, plugRules } from './breakdown';

const COLOR: Record<FlowKind, string> = {
  heating: '--usage-heating',
  water: '--usage-water',
  appliance: '--series-measure',
  standby: '--usage-standby',
  other: '--usage-other',
};

function href(f: Flow): string | undefined {
  if (f.kind === 'heating') return f.merged || f.key === 'gone' ? '#pieces' : `#piece-${encodeURIComponent(f.key)}`;
  if (f.kind === 'water') return '#chauffe-eau';
  if (f.kind === 'standby') return '#usages-veille';
  return f.kind === 'appliance' && f.parts?.every((p) => p.brand === 'meross') ? '#usages-electromenager' : '#usages-autres';
}

export function renderFlow(card: HTMLElement, r: HomeRange) {
  if (!ds || !card.isConnected) return;
  const head = `<div class="card-head"><h2 id="flow-title">Du compteur aux usages</h2><span class="card-period">${esc(periodShort(r.period, r.to))}</span></div>`;
  const split = periodSplit({ from: r.from, to: r.to }, () => renderFlow(card, r));
  if (split === 'loading') {
    card.innerHTML = html(`${head}${waiting()}`);
    return;
  }
  card.removeAttribute('aria-busy');
  if (typeof split === 'string') {
    card.innerHTML = html(`${head}<p class="hint muted">${noSplit(split)}</p>${split === 'short' && r.period !== '12m' ? '<button type="button" class="btn" data-set="meter" data-value="12m">Voir 12 mois</button>' : ''}`);
    return;
  }
  const { b, plugs } = split;
  if (b.linky <= 0) {
    card.innerHTML = html(`${head}<p class="hint muted">Pas de relevé du compteur sur la période.</p>`);
    return;
  }
  const days = new Set(b.days);
  const heat = new Map<string, number>();
  for (const x of ds.records) if (x.cat === 'heating' && days.has(x.day)) heat.set(x.room, (heat.get(x.room) ?? 0) + x.kwh);
  const rooms = activeRooms()
    .filter((x) => x.category === 'heating')
    .map((x) => ({ id: x.id, name: x.name, kwh: heat.get(x.id) ?? 0 }));
  const c = flowChart(b, rooms);
  const { bar, paths } = ribbons(c.flows);
  const height = c.flows.length * ROW;
  const cov = coverage(b.days, r.from, r.to);
  // the standby is a row only for what the permanent appliances do not already count: said when there is none
  const standby =
    b.talonWatts === null
      ? ''
      : c.flows.some((f) => f.kind === 'standby')
        ? ' ; veille : ce qui reste du niveau bas des nuits une fois les appareils permanents retirés'
        : b.talonWatts > 0
          ? ` ; veille : ${nf0.format(b.talonWatts)} W la nuit, déjà comptés dans les appareils permanents`
          : ' ; veille : aucune consommation continue la nuit';
  const over = c.over > 0.05 ? overText(c.flows, c.total, fmtKwh(c.over)) : null;
  const detail = measuredDetail(c.flows, b.days.length);
  card.innerHTML = html(`${head}
    <p class="meter-total" id="flow-total"><strong class="num">${esc(fmtKwh(c.total))}</strong> relevés par le compteur.</p>
    ${over ? `<p class="hint" id="flow-over"><strong>Écart</strong> : ${esc(over.text)}${over.check ? ' Vérifiez les postes saisis et les prises estimées dans <a class="link" href="#usages-autres">Autres usages en détail</a>.' : ''}</p>` : ''}
    <p class="hint" id="flow-say">${esc(flowSentence(c.flows, b.talonWatts !== null))}</p>
    <div class="flow">
      <svg viewBox="-8 0 108 ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${paths
        .map((d, i) => `<path d="${d}" style="fill:${color(COLOR[c.flows[i].kind])}"/>`)
        .join('')}<rect class="flow-meter" x="-8" y="${bar.y}" width="6" height="${bar.h}"/></svg>
      ${list(
        c.flows.map((f) => ({ title: f.name, sub: [f.kind === 'heating' ? 'Chauffage' : '', fmtKwh(f.kwh), pct(f.share), measuredNote(f, b.days.length)].filter(Boolean).join(' · '), href: href(f) })),
        'Où va l’électricité du compteur',
      )}
    </div>
    ${countedNote(`tout le logement${cov ? `, ${esc(coveredText(cov))}` : ''}. Chauffage et eau chaude : relevés Intuis ; appareils : prises et postes saisis${plugRules(plugs)}${detail ? ` (${esc(detail)})` : ''}${standby}.`)}`);
}
