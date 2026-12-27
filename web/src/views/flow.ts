// #807 « Où va l'électricité » (Usages): the meter on the left, one row per destination on the
// right, joined by ribbons as thick as their share. Every row leads to the screen that details it.
// The drawing is an SVG of its own, hidden from assistive technology: the rows carry every figure,
// so there is no table to unfold and no chart library to load. Loaded on demand.
import { ds } from '../app';
import { color, countedNote, list, waiting } from '../components';
import { type Flow, type FlowKind, ROW, flowChart, ribbons } from '../flow';
import type { HomeRange } from '../home';
import { coverage, coveredText, periodShort } from '../meter';
import { html } from '../trusted';
import { activeRooms, esc, fmtKwh, nf0 } from '../ui';
import { noSplit, periodSplit } from './breakdown';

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
  return f.part?.brand === 'meross' ? '#usages-electromenager' : '#usages-autres';
}

const pct = (v: number) => (v > 0 && v < 1 ? 'moins de 1\u00a0%' : `${nf0.format(v)}\u00a0%`);

function sentence(flows: Flow[]): string {
  const of = (...k: FlowKind[]) => flows.filter((f) => k.includes(f.kind)).reduce((s, f) => s + f.pct, 0);
  const known: [string, number][] = [
    ['au chauffage', of('heating')],
    ['à l’eau chaude', of('water')],
    ['aux appareils suivis', of('appliance')],
    ['à la veille', of('standby')],
  ];
  const said = known.filter(([, v]) => v > 0).map(([n, v]) => `${pct(v)} ${n}`);
  const other = of('other');
  return `${said.join(', ')}.${other > 0 ? ` Le reste, ${pct(other)}, n’est attribué à aucun appareil : cuisson, éclairage, petits usages.` : ''}`;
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
    card.innerHTML = html(`${head}<p class="hint muted">${noSplit(split)}</p>`);
    return;
  }
  const { b } = split;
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
  card.innerHTML = html(`${head}
    <p class="meter-total" id="flow-total"><strong class="num">${esc(fmtKwh(c.total))}</strong> relevés par le compteur.</p>
    <p class="hint" id="flow-say">${esc(sentence(c.flows))}</p>
    <div class="flow">
      <svg viewBox="0 0 100 ${height}" preserveAspectRatio="none" aria-hidden="true" focusable="false">${paths
        .map((d, i) => `<path d="${d}" style="fill:${color(COLOR[c.flows[i].kind])}"/>`)
        .join('')}<rect class="flow-meter" x="0" y="${bar.y}" width="5" height="${bar.h}"/></svg>
      ${list(
        c.flows.map((f) => ({ title: f.name, sub: `${fmtKwh(f.kwh)} · ${pct(f.pct)}`, href: href(f) })),
        'Où va l’électricité du compteur',
      )}
    </div>
    ${c.over > 0.05 ? `<p class="hint" id="flow-over"><strong>Écart</strong> : les relevés des appareils dépassent le compteur de ${esc(fmtKwh(c.over))}. Les parts sont calculées sur leur somme.</p>` : ''}
    ${countedNote(`tout le logement${cov ? `, ${esc(coveredText(cov))}` : ''}. Chauffage et eau chaude : relevés Intuis ; appareils : prises mesurées et postes saisis ; veille : ce qui reste du niveau bas des nuits une fois les appareils permanents retirés.`)}`);
}
