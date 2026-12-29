// #702 (D105 b): the « Électroménager » page of the Usages tab (#usages-electromenager), the
// usage that adds up the Meross plugs (meross.enc.json, #701), with the detail by appliance, over
// the tab's period. Loaded on demand (import(), AGENTS.md § 8): no weight on the first screen, and
// meross.enc.json is fetched only here, in « Autres usages en détail » and in ⚙ Sources, and only
// when the collector wrote the flag `has_meross`.
// A day a plug did not report (offline, unplugged, before it was added) is absent: never a 0,
// never an estimate (A22); a total that misses one says « incomplet ». The figures are pure and
// tested (breakdown.ts `plugsFrom`, `appliances`, shared with the Shelly plugs, AGENTS.md § 5).
import { bucketLabel } from '../aggregate';
import { datasetDoc, ds } from '../app';
import { type Appliances, type Plug, appliances, plugsFrom } from '../breakdown';
import { readShellyPrefs } from '../shelly-prefs';
import { barChart, cssVar, replaceHtml } from '../charts';
import { countedNote, list } from '../components';
import { applianceNoteHtml } from '../appliance-note';
import { type Dataset, loadApplianceNote, loadMeross } from '../data';
import { coverage, coveredText, periodShort } from '../meter';
import { INCOMPLETE, missingText, shortDate } from '../periods';
import type { HomeRange } from '../home';
import { html } from '../trusted';
import { avgPrice, esc, fmtEur, fmtKwh, table, tableToggle } from '../ui';
import { GEAR } from '../icons';
import { MACHINE_ZONE, mountMachine } from './machine';

const doc = datasetDoc((d: Dataset) => loadMeross(d));
// #721: the comment of the last month by the AI (electromenager.enc.json), only with the meta's flag
const noteDoc = datasetDoc((d: Dataset) => loadApplianceNote(d));
const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const gran = (r: HomeRange): 'day' | 'month' => (r.period === 'month' ? 'day' : 'month');
const SETTINGS_LINK = `<a class="link" href="#parametres-sources">${GEAR}Sources de données</a>`;

/** The usage over the period, or a reason it cannot be shown. */
interface Figures {
  a: Appliances;
  /** Days measured by any plug (for the coverage of the period). */
  measured: string[];
  /** The plugs with their days, for « Quand lancer une machine » (#1200). */
  plugs: Plug[];
  /** Plugs named by the collector without any day (offline since added, no history). */
  silent: string[];
  /** The total misses a day of a plug, or a whole plug: « incomplet ». */
  incomplete: boolean;
}

/** The usage over the period, or a reason it cannot be shown. */
function figures(r: HomeRange): Figures | 'loading' | 'failed' | 'none' {
  if (!ds!.meta.has_meross) return 'none';
  const v = doc.get(ds);
  if (v === undefined) return doc.status(ds) === 'failed' ? 'failed' : 'loading';
  const { plugs, silent } = plugsFrom({ meross: v }, readShellyPrefs(ds!.source));
  if (!plugs.length && !silent.length) return 'none';
  const a = appliances(plugs, r.from, r.to, gran(r));
  return { a, plugs, measured: plugs.flatMap((p) => [...p.daily.keys()]), silent, incomplete: a.incomplete || silent.length > 0 };
}

/** « 2 jours manquants pour Appareil 2, aucun relevé pour Appareil 3 »: what the total misses, said once. */
function missingLine(f: Figures): string {
  const off = f.a.parts.filter((p) => p.missing.length).map((p) => `${missingText(p.missing.length)} pour ${p.name}`);
  return [...off, ...f.silent.map((n) => `aucun relevé pour ${n}`)].join(', ');
}

/** #702: the « Électroménager » row of the Usages tab's list, filled once the plugs are read. */
export function applianceRow(el: HTMLElement, r: HomeRange) {
  const f = figures(r);
  if (f === 'loading') {
    doc.get(ds, () => el.isConnected && applianceRow(el, r));
    return;
  }
  if (typeof f === 'string' || !f.a.days) return;
  const n = f.a.parts.length + f.silent.length;
  el.textContent = `${fmtKwh(f.a.kwh)} sur la période${f.incomplete ? `, ${INCOMPLETE}` : ''} · ${n} appareil${n > 1 ? 's' : ''}`;
}

/** The « Électroménager » detail page. */
export function renderAppliances(zone: HTMLElement, r: HomeRange) {
  const head = `<div class="card-head"><h2 id="appl-title">Électroménager</h2><span class="card-period">${esc(periodShort(r.period, r.to))}</span></div>`;
  const f = figures(r);
  if (f === 'loading') {
    doc.get(ds, () => zone.isConnected && renderAppliances(zone, r));
    return;
  }
  if (typeof f === 'string') {
    const why =
      f === 'failed'
        ? navigator.onLine
          ? 'Prises Meross indisponibles : le fichier n’a pas pu être lu.'
          : 'Prises Meross : disponibles au prochain accès réseau.'
        : 'Aucune prise Meross dans les données : cette page additionne les appareils branchés sur des prises Meross, une fois relevés par la collecte.';
    replaceHtml(zone, `${MACHINE_ZONE}<section class="card" id="appl-card" aria-labelledby="appl-title">${head}<p class="hint muted">${esc(why)}</p></section>${noteZone()}`);
    mountMachine([]);
    mountNote();
    return;
  }
  const { a, measured } = f;
  const n = a.parts.length + f.silent.length;
  const cov = coverage(measured, r.from, r.to);
  const price = avgPrice();
  // under 1 €, « ≈ 0 € » would say nothing: left out
  const eur = price && a.kwh * price >= 1 ? ` <span class="muted">≈ ${esc(fmtEur(a.kwh * price))}</span>` : '';
  const total = cov
    ? `<p class="meter-total"><strong class="num">${esc(fmtKwh(a.kwh))}</strong>${eur}</p>
    <p id="appl-total">Électroménager, ${n} appareil${n > 1 ? 's' : ''} sur prise${
      f.incomplete ? ` : total <strong>${INCOMPLETE}</strong>, ${esc(missingLine(f))} (non comptés, ni à zéro ni estimés).` : ', tous les jours de la période relevés.'
    }</p>`
    : '<p class="hint muted" id="appl-total">Aucun jour relevé par les prises Meross sur la période : choisissez une période plus longue.</p>';
  replaceHtml(zone, `${MACHINE_ZONE}<section class="card" id="appl-card" aria-labelledby="appl-title">${head}${total}
    ${cov ? partsList(a) : ''}
    ${cov ? `<div class="chart" id="appl-chart" role="img" aria-label="Électroménager par ${gran(r) === 'day' ? 'jour' : 'mois'}, jours sans relevé laissés vides"></div>` : ''}
    ${cov ? tableToggle(partsTable(a, price)) : ''}
    <p class="hint muted">Nom des appareils : ${SETTINGS_LINK}, gardé sur cet appareil seulement.</p>
    ${countedNote(
      `les prises Meross, un relevé par jour terminé et par prise${cov ? `, ${esc(coveredText(cov))}` : ''} ; un jour sans relevé n’est compté ni à zéro ni estimé. Un jour à 0 Wh n’est pas gardé non plus : Meross rend aussi 0 pour une prise débranchée ou hors ligne. Ces kWh font déjà partie des autres usages du compteur : ils ne s’y ajoutent pas.`,
    )}
  </section>${noteZone()}`);
  mountMachine(f.plugs);
  if (cov) drawChart(a, r, price);
  mountNote();
}

/** #721: where « Électroménager commenté » goes, under the usage; nothing without the meta's flag. */
function noteZone(): string {
  return ds!.meta.has_appliance_note ? '<div id="appl-note-zone"></div>' : '';
}

/** Fill the zone once the note is read; a failed read says so (A2), the usage above stays. */
function mountNote() {
  const zone = document.getElementById('appl-note-zone');
  if (!zone) return;
  const note = noteDoc.get(ds, () => zone.isConnected && mountNote());
  if (note) zone.innerHTML = html(applianceNoteHtml(note));
  else if (noteDoc.status(ds) === 'failed')
    zone.innerHTML = html(
      `<p class="hint muted" id="appl-note-failed">${esc(navigator.onLine ? 'Électroménager commenté : le commentaire n’a pas pu être lu.' : 'Électroménager commenté : disponible au prochain accès réseau.')}</p>`,
    );
}

function partsList(a: Appliances): string {
  return list(
    a.parts.map((p) => ({
      title: p.name,
      sub: p.missing.length ? `mesuré ${p.measured} jour${p.measured > 1 ? 's' : ''} sur ${a.days}` : 'tous les jours mesurés',
      value: fmtKwh(p.kwh),
      color: '--series-measure',
      share: a.kwh > 0 ? Math.min(100, (p.kwh / a.kwh) * 100) : 0,
    })),
    `Électroménager par appareil, ${a.days} jours`,
  );
}

function partsTable(a: Appliances, price: number | null): string {
  const days = (list: string[]) => (list.length <= 6 ? list.map((d) => shortDate(d)).join(', ') : `${list.length} jours, du ${shortDate(list[0])} au ${shortDate(list.at(-1)!)}`);
  return table(
    ['Appareil', 'Jours mesurés', 'Énergie', 'Par jour mesuré', ...(price ? ['Coût'] : []), 'Sans relevé'],
    a.parts.map((p) => [
      esc(p.name),
      `${p.measured} / ${a.days}`,
      esc(fmtKwh(p.kwh)),
      p.measured ? `${nf1.format(p.kwh / p.measured)} kWh` : '—',
      ...(price ? [p.kwh * price >= 1 ? esc(fmtEur(p.kwh * price)) : 'moins de 1 €'] : []),
      p.missing.length ? esc(days(p.missing)) : '—',
    ]),
    1,
  );
}

function drawChart(a: Appliances, r: HomeRange, price: number | null) {
  const el = document.getElementById('appl-chart');
  if (!el) return;
  const g = gran(r);
  barChart(el, {
    labels: a.buckets.map((b) => bucketLabel(b.key, g)),
    series: [
      {
        name: 'Électroménager',
        color: cssVar('--series-measure'),
        data: a.buckets.map((b) => (b.kwh === null ? null : Math.round(b.kwh * 10) / 10)),
        marks: a.buckets.map((b) => b.missing > 0),
        notes: a.buckets.map((b) => (b.missing ? `${b.missing} relevé${b.missing > 1 ? 's' : ''} de prise manquant${b.missing > 1 ? 's' : ''}, non compté${b.missing > 1 ? 's' : ''}` : null)),
      },
    ],
    stacked: false,
    price,
  });
}
