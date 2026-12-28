// #349: « Couverture de mesure », folded in the « Tableau électrique » card (loaded with it): the
// circuits an Intuis reading measures, the others by rating, and the measured share of the meter
// (panel-coverage.ts).
import { ds, rawDataset } from '../app';
import { plural } from '../glossary';
import { type Panel, USES } from '../panel';
import { type Circuit, type Coverage, coverageOf } from '../panel-coverage';
import { tenant } from '../tenant';
import { esc, fmtKwh, longDate } from '../ui';

const name = (c: Pick<Circuit, 'label' | 'use'>) => c.label || USES[c.use];
const rating = (c: Pick<Circuit, 'amps' | 'off'>) => `${c.amps ? `${c.amps} A` : 'calibre non renseigné'}${c.off ? ' · coupé' : ''}`;
const item = (c: Omit<Circuit, 'room'>, more: string) => `<li><b>${esc(name(c))}</b> · ${esc(rating(c))}${esc(more)}<br><span class="muted">${esc(c.where)}</span></li>`;

const WHY = {
  'no-meter': 'sans relevé du compteur Linky.',
  nothing: 'aucun circuit noté n’est mesuré.',
  short: 'moins de la moitié des 12 derniers mois ont un relevé du compteur et de chaque pièce mesurée.',
  incoherent: 'les relevés des pièces et du compteur ne concordent pas sur ces jours.',
};

function shareHtml(s: Coverage['share']): string {
  if (tenant().on) return '';
  if (typeof s === 'string') return `<p class="hint" id="panel-share">Part de la consommation du compteur : non calculée, ${WHY[s]}</p>`;
  return `<p class="hint" id="panel-share">Les pièces mesurées font <b>${Math.round((100 * s.kwh) / s.linky)} %</b> de la consommation du compteur : ${esc(fmtKwh(s.kwh))} sur ${esc(fmtKwh(s.linky))}.</p>
    <p class="hint muted">Jours comptés : ${s.days} sur les ${s.total} du ${esc(longDate(s.from))} au ${esc(longDate(s.to))}, ceux où le compteur et chaque pièce mesurée ont un relevé. Aucun jour n’est estimé.</p>`;
}

export function coverageHtml(panel: Panel | null, isOpen: boolean): string {
  const d = (rawDataset() ?? ds)!;
  const c = coverageOf({ panel, rooms: d.meta.rooms, records: d.records, linky: d.linky, estimated: d.estimated });
  if (!c) return '';
  const total = c.measured.length + c.unmeasured.length;
  return `<details class="plan-fold" id="panel-coverage"${isOpen ? ' open' : ''}><summary>Couverture de mesure : ${plural(c.measured.length, 'circuit mesuré', 'circuits mesurés')} sur ${total}</summary>
    ${shareHtml(c.share)}
    <h3>Mesurés</h3>
    ${c.measured.length ? `<ul class="pn-list">${c.measured.map((m) => item(m, ` · Intuis, ${m.room}`)).join('')}</ul>` : '<p class="hint">Aucun. Indiquez la pièce alimentée par chaque circuit de radiateur ou de chauffe-eau.</p>'}
    <h3>Non mesurés, du plus gros calibre au plus petit</h3>
    ${c.unmeasured.length ? `<ul class="pn-list">${c.unmeasured.map((m) => item(m, m.silent ? ` · aucun relevé de ${m.silent} sur 12 mois` : '')).join('')}</ul>` : '<p class="hint">Aucun.</p>'}
    <p class="hint muted">Intuis mesure les radiateurs d’une pièce et le chauffe-eau, pas le disjoncteur. Une prise connectée mesure un appareil : aucune n’est rattachée ici à un circuit.</p>
  </details>`;
}
