// S-8.15 (#1198): « Fiche de reprise », two A4 pages to print for whoever takes over the home without
// knowing GitHub: what runs, where, what costs, what expires, what to do when it stops, how to stop it
// all. No secret can be on it: the sheet reads the address, the repository and the state of the sources
// only, and the passphrase is a blank line filled by hand (the owner's choice of 29/12/2026). Loaded on demand.
import { ds } from '../app';
import { onCard } from '../events';
import { localDay } from '../glossary';
import { INSTALL_HASH, inviteUrl } from '../invite';
import { plugConfigured } from '../plug-sources';
import { type SourceStatus, expiryInfo, repoFromLocation } from '../settings';
import { html } from '../trusted';
import { esc, longDate, table } from '../ui';

interface HandoverMeta {
  weather_source?: string | null;
  has_station?: boolean;
  has_linky?: boolean;
  has_meross?: boolean;
  has_shelly?: boolean;
  sources?: Record<string, SourceStatus>;
}

export interface Handover {
  /** The address the app is open at: only its public part is written (inviteUrl). */
  href: string;
  /** Null when the address does not name it (not on github.io): a line to fill. */
  repo: string | null;
  today: string;
  meta: HandoverMeta;
  /** An analysis by the AI is in the data. */
  ai: boolean;
}

interface Account {
  /** Its key in meta.sources; null: GitHub, which has no state there. */
  key: string | null;
  name: string;
  use: string;
  cost: string;
  /** What to know of its expiry when the collection knows no date. */
  expiry: string;
  /** How to take the access back. */
  stop: string;
  on: (o: Handover) => boolean;
}

const PASSWORD = 'Pas de date. Mot de passe changé : le ressaisir dans l’appli';
const FREE = 'Gratuit';

const ACCOUNTS: Account[] = [
  { key: null, name: 'GitHub', use: 'Fait tourner le programme, garde les relevés et affiche le site', cost: 'Gratuit tant que le dépôt reste public', expiry: 'Rien, tant que le compte reste ouvert', stop: '', on: () => true },
  { key: 'intuis', name: 'Intuis (Muller)', use: 'Radiateurs et chauffe-eau', cost: FREE, expiry: PASSWORD, stop: '', on: () => true }, // the app of the radiators: kept
  { key: 'netatmo', name: 'Netatmo', use: 'Station météo de la maison', cost: FREE, expiry: 'Se renouvelle seul, sauf si l’accès est retiré', stop: 'Netatmo : retirer l’accès donné à l’application', on: ({ meta }) => !!meta.has_station || meta.weather_source === 'netatmo' || !!meta.sources?.netatmo },
  { key: 'linky', name: 'Enedis, par le service Conso API', use: 'Compteur Linky', cost: FREE, expiry: 'L’accord est à redonner un jour : date inconnue', stop: 'Enedis : dans l’espace client, arrêter le « partage des données avec des tiers »', on: ({ meta }) => !!meta.has_linky || !!meta.sources?.linky },
  { key: 'meross', name: 'Meross', use: 'Prises connectées', cost: FREE, expiry: PASSWORD, stop: 'Meross : changer le mot de passe', on: ({ meta }) => plugConfigured(meta, 'meross') },
  { key: 'shelly', name: 'Shelly', use: 'Prises connectées', cost: FREE, expiry: 'Pas de date connue', stop: 'Shelly : changer le mot de passe', on: ({ meta }) => plugConfigured(meta, 'shelly') },
  { key: 'ia', name: 'Anthropic (Claude)', use: 'Textes rédigés par l’IA. Sans lui, le reste continue', cost: '<strong>Payant</strong> : quelques centimes par analyse', expiry: 'Pas de date connue', stop: 'Anthropic : supprimer la clé, puis le moyen de paiement', on: ({ meta, ai }) => ai || !!meta.sources?.ia },
];

function expiry(a: Account, o: Handover): string {
  const e = a.key ? expiryInfo(o.meta.sources?.[a.key], o.today) : null;
  if (a.key && o.meta.sources?.[a.key]?.auth_expired) return '<strong>Refusé en ce moment : à renouveler</strong>';
  return e?.date ? `<strong>${e.daysLeft! < 0 ? 'Expiré depuis le' : 'Expire le'} ${longDate(e.date)}</strong>${e.estimated ? ' (date estimée)' : ''}` : a.expiry;
}

/** The other scheduled workflows, by their name on GitHub (a test reads .github/workflows). */
export const OTHER_SCHEDULED = ['Veille de la collecte', 'Relevé horaire des pièces', 'Fusion Dependabot', 'Balayage E2E complet'];

const blank = (label: string) => `<span class="handwrite"><span class="sr-only">${label}, emplacement vide à remplir à la main</span></span>`;

/** The sheet (HTML). */
export function handoverHtml(o: Handover): string {
  const site = inviteUrl(o.href)?.slice(0, -INSTALL_HASH.length);
  const accounts = ACCOUNTS.filter((a) => a.on(o));
  const paid = accounts.some((a) => a.cost.includes('Payant'));
  const stops = accounts.map((a) => a.stop).filter(Boolean);
  return `<section class="card no-print"><p>Deux pages à donner à un proche qui reprendrait la maison. Elles ne contiennent aucun mot de passe : la phrase de passe s’écrit à la main, sur le papier.</p>
    <button type="button" class="primary small" id="handover-print">Imprimer / PDF</button></section>
  <div id="handover">
  <h2 class="report-title handover-title">Fiche de reprise de la maison</h2>
  <section class="card"><h2>Ce qui tourne, et où</h2>
    <p>Une application garde l’historique du chauffage et de l’électricité de cette maison. Chaque nuit, un programme lit les relevés et les range, chiffrés, sur GitHub, un service en ligne. Aucun ordinateur de la maison n’a besoin de rester allumé. L’application lit les radiateurs, elle ne les commande pas : sans elle, ils chauffent comme avant.</p>
    <ul>
      <li><strong>Le site, pour voir les relevés</strong> : ${site ? `<span class="handover-address">${esc(site)}</span>` : blank('Adresse du site')}</li>
      <li><strong>Le dépôt, le dossier en ligne du programme et des relevés</strong> : ${o.repo ? `<span class="handover-address">https://github.com/${esc(o.repo)}</span>` : blank('Adresse du dépôt')}</li>
    </ul></section>
  <section class="card" id="handover-phrase"><h2>La phrase de passe</h2>
    <p>Le site la demande à l’ouverture. Sans elle, les relevés sont perdus : personne ne peut la retrouver, pas même GitHub.</p>
    <p>À écrire à la main :</p>
    ${blank('Phrase de passe')}
    <p>Une fois remplie, cette feuille ouvre tous les relevés. Rangez-la à part, avec les papiers importants. Ne la photographiez pas, ne l’envoyez pas.</p></section>
  <section class="card" id="handover-accounts"><h2>Les comptes, ce qu’ils coûtent, ce qui expire</h2>
    <p>${paid ? 'Un seul service est payant : Anthropic.' : 'Aucun de ces services n’est payant.'} Les mots de passe de ces comptes ne sont pas sur cette fiche.</p>
    ${table(['Compte', 'À quoi il sert', 'Coût', 'Ce qui expire'], accounts.map((a) => [a.name, a.use, a.cost, expiry(a, o)]), 99, { stack: true })}</section>
  <section class="card" id="handover-broken"><h2>Si les relevés s’arrêtent</h2>
    <p>Rien n’est perdu : les anciens relevés restent lisibles. GitHub prévient par e-mail, à l’adresse de son compte.</p>
    <ol>
      <li>Ouvrir le site et toucher la date des données, en haut : la page « État des données » dit quel service ne répond plus.</li>
      <li>Si un accès est à renouveler : Paramètres, puis « Sources de données ». La page guide pas à pas ; il faut le compte GitHub.</li>
      <li>Pour relancer : sur la page du dépôt, « Actions », « Collecte quotidienne », puis « Run workflow ». Si GitHub a mis le programme en pause, toucher d’abord « Enable workflow », puis vérifier de même ${OTHER_SCHEDULED.map((n) => `« <span translate="no">${n}</span> »`).join(', ')}.</li>
    </ol></section>
  <section class="card" id="handover-stop"><h2>Pour tout arrêter</h2>
    <ol>
      <li><strong>Garder une copie</strong> : sur le site, Outils, « Exporter mes données », « Export long (CSV) ». Ce fichier s’ouvre dans un tableur, sans phrase de passe. Sans onglet Outils (vue simple) : d’abord « Voir plus de détails », en bas de l’Accueil.</li>
      <li><strong>Arrêter le programme</strong> : sur la page du dépôt, « Settings », « Actions », « General », « Disable actions », puis « Save ». Le site reste lisible.</li>
      ${stops.length ? `<li><strong>Retirer les accès</strong> :<ul>${stops.map((s) => `<li>${s}.</li>`).join('')}</ul></li>` : ''}
      <li><strong>Tout effacer</strong>, sans retour possible : sur la page du dépôt, « Settings », tout en bas, « Delete this repository ». Le site et le dépôt disparaissent ; les copies d’un dépôt public faites par d’autres (« forks ») restent, relevés chiffrés compris.</li>
    </ol>
    <p>Le compte Intuis sert aussi à l’application des radiateurs : gardez-le.</p>
    <p class="hint muted">Fiche préparée le ${longDate(o.today)}. À réimprimer si un compte change.</p></section>
  </div>`;
}

export function mountHandover(el: HTMLElement) {
  // never the repository of origin (a copy elsewhere is not it), nor the one typed in ⚙ Sources de données: a token pasted in the wrong field would be printed
  el.innerHTML = html(handoverHtml({ href: location.href, repo: repoFromLocation(), today: localDay(), meta: ds!.meta as HandoverMeta, ai: !!ds!.insights }));
}

onCard({
  click(el) {
    if (el.id !== 'handover-print') return false;
    window.print();
    return true;
  },
});
