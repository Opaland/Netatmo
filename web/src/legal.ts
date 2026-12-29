// S-8.14: « Cadre juridique » (Paramètres). Each service, its terms as read, the date they
// were read and the risk that access stops. Keep in step with docs/juridique.md; re-read at
// each version review (a reading older than a year is flagged « à relire »).
// Lazy module: loaded when the page is opened.

import { alertHtml } from './components';
import { localDay } from './glossary';
import { repoDoc } from './source-repo';
import { GEAR } from './icons';

export type Risk = 'faible' | 'moyen' | 'élevé';

export interface LegalService {
  name: string;
  frame: string; // how the project uses it
  terms: string; // what was read, in short
  url: string; // where to read it
  read: string | null; // YYYY-MM-DD; null: not read by the project, the owner's to read (#704)
  risk: Risk;
}

export const LEGAL_REVIEW = '2026-11-10';

export const SERVICES: LegalService[] = [
  {
    name: 'Intuis / Muller Intuitiv',
    frame: 'API non officielle : le serveur de l\'application mobile, en lecture seule, une collecte par nuit avec plafond d\'appels.',
    terms:
      'CGU de l\'application non publiées sur intuis.fr (seules CGV, mentions légales et politique de confidentialité y sont) : acceptées dans l\'application à la création du compte, à y relire. Accès ni autorisé ni interdit explicitement à notre connaissance ; il peut être coupé à tout moment.',
    url: 'https://www.intuis.fr/politique-de-confidentialite',
    read: '2026-11-09',
    risk: 'élevé',
  },
  {
    name: 'Netatmo Connect (station)',
    frame: 'API officielle, application créée par le foyer sur dev.netatmo.com.',
    terms: 'Guidelines et page Legal de Netatmo Connect ; l\'usage commercial demande un accord de Netatmo. Pages dynamiques : texte complet à relire en ligne.',
    url: 'https://dev.netatmo.com/guideline',
    read: '2026-11-09',
    risk: 'faible',
  },
  {
    name: 'Conso API (conso.boris.sh) → Enedis',
    frame: 'Service gratuit et open source qui relaie l\'API Enedis ; accord donné par le titulaire du contrat, révocable dans l\'espace Enedis.',
    terms:
      'Pas de CGU publiées. Quotas Enedis partagés (5 requêtes/s, 10 000/h), blocage possible sans préavis en cas d\'abus, rien n\'est stocké, serveurs européens. Arrêt des anciennes API Enedis annoncé vers mi-octobre 2026.',
    url: 'https://conso.boris.sh',
    read: '2026-11-09',
    risk: 'moyen',
  },
  {
    name: 'Open-Meteo',
    frame: 'Météo de la commune, API gratuite sans compte.',
    terms: 'Usage non commercial uniquement (domotique personnelle admise), moins de 10 000 appels par jour. Données sous licence CC BY 4.0 : « Météo : Open-Meteo.com ».',
    url: 'https://open-meteo.com/en/terms',
    read: '2026-11-09',
    risk: 'faible',
  },
  {
    name: 'PVGIS (Commission européenne)',
    frame: 'Production solaire heure par heure (simulateur Panneaux solaires, facultatif), API gratuite sans compte, appelée par la collecte quand la localisation change.',
    terms: 'Usage libre ; réutilisation autorisée avec mention de la source : « PVGIS © Union européenne ». Coordonnées envoyées arrondies à environ 1 km.',
    url: 'https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/getting-started-pvgis/api-non-interactive-service_en',
    read: '2026-11-10',
    risk: 'faible',
  },
  {
    name: 'CRE (data.gouv.fr)',
    frame: 'Historique des tarifs réglementés, données publiques ouvertes.',
    terms: 'Licence indiquée sur la fiche du jeu de données (Licence Ouverte Etalab pour la plupart des jeux publics, à confirmer).',
    url: 'https://www.data.gouv.fr/datasets/historique-des-tarifs-reglementes-de-vente-delectricite-pour-les-consommateurs-residentiels',
    read: '2026-11-09',
    risk: 'faible',
  },
  {
    name: 'api-couleur-tempo.fr',
    frame: 'Couleur Tempo de chaque jour, API gratuite sans compte.',
    terms: 'Pas de conditions trouvées. Sans elle, seul le comparateur Tempo est touché.',
    url: 'https://www.api-couleur-tempo.fr',
    read: '2026-11-09',
    risk: 'moyen',
  },
  {
    name: 'Shelly Cloud (prises, facultatif)',
    frame: 'API officielle « Cloud Control » avec la clé cloud du foyer, en lecture seule, une collecte par nuit (2 appels pour 10 prises).',
    terms:
      'Ouverte à tout utilisateur enregistré pour ses propres appareils, 1 appel par seconde, clé à ne pas partager. La liste des appareils passe par deux points d\'accès non documentés (le second en repli) : s\'ils disparaissent, la source Shelly est marquée en échec, sans autre essai, et l\'historique gardé reste lisible. Conditions du compte Shelly acceptées dans l\'application.',
    url: 'https://shelly-api-docs.shelly.cloud/cloud-control-api/',
    read: '2026-11-09',
    risk: 'moyen',
  },
  {
    // #704: no official API; the account terms are the owner's to read (gesture G2 of the v3.1 scoping),
    // never claimed read here (docs/juridique.md says the same, legal.test.ts holds both).
    name: 'Meross (prises, facultatif)',
    frame: 'API non officielle : le cloud de l\'application Meross, par la bibliothèque communautaire meross_iot (licence MIT), avec l\'e-mail et le mot de passe de votre compte ; en lecture seule, une connexion par nuit, l\'historique par jour de chaque prise.',
    terms:
      'Meross ne publie aucune API pour ses comptes et a déjà changé son protocole sans préavis : la source Meross tombe alors en échec, les autres continuent. Conditions du compte Meross non lues par le projet : à vérifier par le propriétaire (tolèrent-elles un client non officiel pour ses propres appareils ?).',
    url: 'https://github.com/albertogeniola/MerossIot',
    read: null,
    risk: 'élevé',
  },
  {
    name: 'Home Assistant (import manuel, facultatif)',
    frame: 'Logiciel libre installé chez le foyer ; export local, puis import par le collecteur sur votre ordinateur. Aucun service tiers, aucun jeton HA chez GitHub.',
    terms: 'Licence Apache 2.0 du logiciel ; pas de conditions de service. Seuls des agrégats quotidiens par capteur sont gardés, chiffrés ; le fichier d\'export, en clair, est à supprimer après l\'import.',
    url: 'https://www.home-assistant.io/docs/authentication/',
    read: '2026-11-09',
    risk: 'faible',
  },
  {
    name: 'Anthropic (analyse IA, facultative)',
    frame: 'API payante, clé du foyer ; seuls les totaux du mois et au plus cinq jours inhabituels sont envoyés, et, la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus huit par mois), et une fois par mois, les chiffres de l\'électroménager (chaque appareil par son type, jamais son nom), et une fois par hiver (d’octobre à avril) et par année, les totaux du bilan (pièces, chauffe-eau, prises, compteur Linky, degrés-jours, comparaison à la même période un an avant, coût, pistes d\'économie), et une fois par mois, les faits des questions toutes faites (coût, froid, pièce, chauffe-eau, autres usages, premier geste), et une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande pour les comprendre (kWh par pièce, température de chaque jour, les jours d’absence du logement sur ces deux semaines, jours inhabituels, un jour en détail, prises et compteur), et une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et en journée, nombre de jours d’absence), et à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, chauffe-eau, appareils à recaler ; jamais l’heure des plages), et, avec ces comparaisons, la date d\'arrêt d\'un radiateur arrêté volontairement (jamais le motif), les pièces, capteurs et prises sous pseudonyme (« Pièce A », « Capteur B », « prise 1 »), jamais leurs noms.',
    terms: 'Conditions commerciales d\'Anthropic, acceptées à la création de la clé ; non relues en détail pour cette page.',
    url: 'https://www.anthropic.com/legal/commercial-terms',
    read: '2026-11-09',
    risk: 'faible',
  },
  {
    name: 'Notifications du navigateur (Web Push, facultatif)',
    frame: 'Service de push du navigateur de chaque appareil abonné (Google, Apple, Mozilla ou Microsoft), sans compte ni clé du projet ; la collecte lui remet un message chiffré de bout en bout pour l\'appareil.',
    terms: 'Conditions du navigateur et du système de l\'appareil, déjà acceptées par son utilisateur. Le service voit l\'heure et une taille toujours la même, jamais le texte ; sans lui, les issues et leurs e-mails continuent.',
    url: 'https://www.rfc-editor.org/rfc/rfc8291',
    read: null,
    risk: 'faible',
  },
];

/** Days since `read`, as of `today` (both YYYY-MM-DD). */
export const ageDays = (read: string, today: string) => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${read}T00:00:00Z`)) / 86_400_000);
/** A reading older than a year must be done again at the next version review. */
export const stale = (read: string, today: string) => ageDays(read, today) > 365;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Content of the « Cadre juridique » card. */
export function legalHtml(today = localDay()): string {
  const docUrl = repoDoc('docs/juridique.md');
  return `${alertHtml('info', "<strong>Ceci n'est pas un avis juridique.</strong> Résumé de ce que le projet a lu des conditions des services qu'il appelle, à la date indiquée.")}
    <p class="hint">Cadre : un <strong>usage domestique</strong> de vos propres données (radiateurs, station, compteur), chiffrées, dans votre propre dépôt ; rien n'est vendu ni partagé.
      Le RGPD exempte en principe l'usage strictement personnel ou domestique (article 2.2.c, à vérifier si l'usage change). Pour les membres du foyer : vue foyer (chambres regroupées), verrouillage automatique. Station : la pression est gardée par jour ; le <strong>bruit</strong> du séjour, qui trahit l'occupation, n'est lu qu'avec l'accord du foyer (variable <code>STATION_NOISE</code>), et seulement en heures bruyantes par jour, jamais l'heure, jamais envoyé à l'IA.</p>
    <ul class="legal-list" style="list-style:none;padding:0;margin:var(--space-3) 0">${SERVICES.map(
      (s) => `<li style="padding:var(--space-2) 0;border-top:1px solid var(--border)">
        <h3 style="font-size:var(--font-md)">${esc(s.name)}</h3>
        <p class="hint muted" style="margin:0">${esc(s.frame)}</p>
        <p style="margin:var(--space-1) 0">${esc(s.terms)} <a href="${esc(s.url)}" target="_blank" rel="noopener">Source</a></p>
        <p class="hint" style="margin:0">${s.read === null ? 'Conditions non lues par le projet : à vérifier par le propriétaire' : `Lu le ${fmt(s.read)}${stale(s.read, today) ? ' <strong class="ko-red">à relire</strong>' : ''}`} · risque d'arrêt <strong${s.risk === 'élevé' ? ' class="ko-red"' : ''}>${s.risk}</strong></p></li>`,
    ).join('')}</ul>
    <p class="hint muted">Si l'accès Intuis est coupé, l'historique déjà collecté reste dans le dépôt et dans vos sauvegardes chiffrées (Outils → Exporter mes données, ou ${GEAR}Sécurité). Accord Enedis révocable depuis l'espace Enedis, « partage des données avec des tiers ».
      Détails, RGPD, licences : <a href="${docUrl}" target="_blank" rel="noopener">docs/juridique.md</a> (revue du ${fmt(LEGAL_REVIEW)}).</p>`;
}
