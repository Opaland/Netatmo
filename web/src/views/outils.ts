// #314: the Outils tab (maquette outils.html). #754 (D117, option A): simulators (« et si… »),
// checks and reports only, each row with a figure that helps decide to open it; the journals
// (absences, shutters) live in Historique, the works in ⚙ Mon logement, the off-peak hours in Usages.
// The invoices' figure is kept encrypted on this device: it is filled once read.
import { ds } from '../app';
import { alert, list } from '../components';
import { type Tool, TOOLS, routeKey } from '../router';
import { tenant } from '../tenant';
import { html } from '../trusted';
import { dayShort, ofMonth } from '../glossary';
import { lazyCard } from '../lazy';
import { loadNote } from '../local-store';
import { offersLine } from './offer-comparison';
import type { Freshness } from '../freshness';
import { firstSentence } from '../insight';

const href = (tool: Tool) => `#${routeKey({ page: 'outil', tool })}`;
const row = (tool: Tool, sub: string) => ({ title: TOOLS[tool], sub, href: href(tool) });

export function renderOutils(view: HTMLElement, status: Freshness & { label: string }, activeSources: number) {
  const t = tenant().on;
  const d = ds!;
  const offers = t ? '' : offersLine();
  const last = d.meta.last_day;
  const etatSub = [
    status.stale ? `arrêtées au ${last ? dayShort(last) : '—'}` : `${status.level === 'ok' ? 'à jour' : status.text}${last ? ` (${dayShort(last)})` : ''}`,
    `${activeSources} source${activeSources > 1 ? 's' : ''} active${activeSources > 1 ? 's' : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const ins = d.insights;
  view.innerHTML = html`<h1 class="page-title" id="page-title" tabindex="-1">Outils</h1>
  ${t ? alert('info', 'Mode locataire', 'L’onglet Usages est masqué : la part du logement, la puissance et la courbe de charge supposent le compteur Linky et le contrat du titulaire.') : ''}
  <p class="section-title">Par où commencer</p>
  ${list([row('economies', 'les gains déjà calculés par l’appli, classés par euros par an'), row('gestes', 'ce que vous avez changé, et ce que l’appli a mesuré ensuite')], 'Par où commencer')}
  <p class="section-title">Simulateurs <span class="tag">et si&nbsp;?</span></p>
  ${list(
    [
      ...(t ? [] : [row('offres', offers || 'Base, heures creuses ou Tempo, sur votre consommation réelle')]),
      row('consigne', '≈ −7 % de chauffage par degré, recalculé sur votre saison'),
      ...(t ? [] : [row('voiture', 'recharge, offre, dépassement de puissance')]),
      row('pac', 'économie estimée selon le COP'),
      row('depart', 'ce que rapportent le chauffage baissé et le chauffe-eau coupé, et quoi faire avant'),
      row('teletravail', 'coût d’une journée au bureau chauffé'),
      ...(t ? [] : [row('solaire', 'production, autoconsommation, pilotage ou batterie, sur votre courbe Linky')]),
      row('thermodynamique', 'face à une consigne plus basse ou une chauffe en heures creuses, sur votre eau chaude réelle'),
    ],
    'Simulateurs',
  )}
  <p class="section-title">Vérifier</p>
  ${list(
    [
      // #802: the whole bill needs the meter and the contract of the holder
      row('facture', t ? 'recouper le coût avec une facture' : 'prévision, mensualités, budget, vérification d’une facture reçue'),
      row('plannings', 'la pièce monte-t-elle vraiment, et chauffe-t-elle en heures creuses ?'),
      { title: 'État des données', sub: etatSub, href: '#etat', color: status.level === 'ok' ? '--state-good' : status.level === 'warn' ? '--state-warn' : '--state-bad', value: status.level === 'ok' ? '' : status.stale ? 'en retard' : 'à vérifier', state: true },
    ],
    'Vérifier',
  )}
  <p class="section-title">Rapports et exports</p>
  ${list(
    [
      // #337: why a month cost more or less than a year earlier (calculated, no AI)
      row('expliquer', 'pourquoi un mois a coûté plus ou moins que l’an dernier : météo, pièces, températures demandées, pièces hors ligne'),
      ins ? { title: /^\d{4}-\d{2}$/.test(ins.period) ? `Analyse IA ${ofMonth(ins.period)}` : TOOLS.analyse, sub: firstSentence(ins.markdown) || 'rédigée par l’IA, avec ce qui a été envoyé', value: 'IA', href: href('analyse') } : row('analyse', 'à activer (Paramètres → Sources de données, clé Anthropic)'),
      { title: 'Rapport annuel', sub: 'à imprimer ou en PDF, version anonymisée', href: '#rapport' },
      row('questions', 'réponses calculées, sans IA'),
      row('exports', 'CSV, export long, export recherche'),
      { title: 'Sauvegarde chiffrée', sub: 'un fichier, toujours chiffré', href: '#parametres-securite' },
    ],
    'Rapports et exports',
  )}`;
  void fillLocal(view);
  // the largest gain in the row's subtitle, once computed (on demand: Outils keeps its first screen)
  const eco = view.querySelector<HTMLElement>(`a[href="${href('economies')}"] .s`);
  if (eco)
    void lazyCard(
      () => import('./gestes'),
      (m) => {
        const line = m.gestesLine();
        if (line && eco.isConnected) eco.textContent = line;
      },
      { zone: null, what: 'Où sont les économies ?' },
    );
}

/** Invoices are encrypted on this device: their figure comes once decrypted. */
async function fillLocal(view: HTMLElement) {
  const d = ds!;
  if (!tenant().on) return; // the row says more than the invoices kept
  const invoices = (await loadNote<unknown[]>('invoices', d.source, d.key, (v) => (Array.isArray(v) ? v : []), [])).length;
  if (ds !== d || !view.isConnected) return;
  const set = (sel: string, text: string) => {
    const s = view.querySelector(`a[href="${sel}"] .s`);
    if (s) s.textContent = text;
  };
  if (invoices) set(href('facture'), `${invoices > 1 ? `${invoices} factures saisies` : '1 facture saisie'} · rouvrir, recouper`);
}
