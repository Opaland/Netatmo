// #309: settings pages « Sources de données », « Contrat et prix » (shared contract), « Foyer et partage »,
// « Objectifs et alertes » (cold alert), « À propos » and the sources of « État des données ».
// The GitHub API logic lives in ../settings.ts; this module only renders and handles the forms.
import { ds, rerender, setState } from '../app';
import { contractJson } from '../contract';
import { OFFERS } from '../offers';
import {
  GROUPS,
  GitHubError,
  type SourceStatus,
  TOKEN_HELP_URL,
  expiryInfo,
  hasToken,
  noSaveAttrs,
  listSecrets,
  putSecret,
  repoFromLocation,
  runCollect,
  setToken,
  invalidFields,
} from '../settings';
import { ghRefused } from '../gh-call';
import { cardTable, contractInfo, esc, longDate, table } from '../ui';
import { breakAtDots } from '../host-break';
import { agreePlurals, localDateTime, localDay } from '../glossary';
import { html } from '../trusted';
import { SOURCE_REPO } from '../source-repo';
import { lazyAction, lazyCard } from '../lazy';
import { showBuild } from '../build';
import { versionCard } from '../version';
import { track } from '../ready';
import { handleAppClick, mountAppCard } from './app-card';
import { iaBudgetLine, iaBudgetState, loadVotes, usefulRate, votable } from '../insight';
import { tenant, tenantNote } from '../tenant';
import { intuisContractLine } from './devices-quality';
import { alertHtml, formMsg, switchField } from '../components';
import { checkPlain, migrateText, plainOffer, saveSecretText } from './household-secret';
import { goToField, renewAlert } from './renew';
import { NO_PLUG_FIELD, plugLines } from '../plug-sources';
import { icon } from '../icons';

/** #497: the shared contract is a household secret, sealed in this browser. */
const CONTRACT_SECRET = 'CONTRACT_JSON';

let settingsRepo = repoFromLocation() ?? SOURCE_REPO; // #533: a copy proposes itself
/** The repository the settings write to (#346: radiators switched off, ⚙ Mon logement). */
export const currentRepo = () => settingsRepo;
/** #40: the repository typed in the first-launch assistant is the one of the other cards too. */
export const setCurrentRepo = (repo: string) => {
  if (repo !== settingsRepo) configured = null;
  settingsRepo = repo;
};

/** The token to create (one text: Sources de données and the first-launch assistant, #40). */
export const tokenAdvice = (repo: string) => `Créez un <a href="${TOKEN_HELP_URL}" target="_blank" rel="noopener">jeton GitHub « fine-grained »</a> :
      accès au seul dépôt <strong>${esc(repo)}</strong>, permissions <strong>Secrets : lecture et écriture</strong>,
      <strong>Variables : lecture et écriture</strong> (contrat partagé) et
      <strong>Actions : lecture et écriture</strong>, <strong>rien d'autre</strong> (surtout pas « Contents »), expiration courte (7 jours). Le jeton reste en mémoire le temps de la visite :
      l'application ne l'enregistre jamais, ni sur l'appareil, ni ailleurs. Les champs du jeton et des identifiants sont marqués pour que
      le navigateur ne propose pas de les mémoriser ; si votre navigateur ou votre gestionnaire de mots de passe le propose quand même, refusez.`;
let configured: Set<string> | null = null;
/** #751: the field to reach once ⚙ Sources de données is drawn (from « Ajouter des prises »). */
let pendingField: string | null = null;

/** « 2 en échec » / « toutes répondent »: the count of « État des sources » (one text, #751). */
export function sourcesSummary(src: Record<string, SourceStatus>): string {
  const failing = Object.values(src).filter((x) => x?.error && (!x.ok || x.error > x.ok)).length;
  return failing ? `${failing} en échec` : 'toutes répondent';
}
let settingsMsg: { ok: boolean; text: string } | null = null;
/** #463: the action that failed last (tried again by « Réessayer »), and its failures in a row. */
let failed: { run: () => Promise<string>; at: number; tries: number; refused: boolean } | null = null;

/** #309: the settings pages that come from this module (État des données reuses the sources). */
export type SettingsSection = 'sources' | 'etat' | 'contrat' | 'foyer' | 'objectifs' | 'apropos';

/** « foyer » (written in the repository, every device) or « ce téléphone » (this device only). */
export function scopeTag(kind: 'foyer' | 'appareil'): string {
  return kind === 'foyer'
    ? '<span class="tag" title="Tout le foyer : enregistré dans le dépôt, valable sur tous les appareils">foyer</span>'
    : '<span class="tag" title="Cet appareil : gardé dans ce navigateur seulement">ce téléphone</span>';
}

export function renderSettings(view: HTMLElement, section: SettingsSection) {
  const m = ds!.meta;
  const src = ((m as { sources?: Record<string, SourceStatus> }).sources ?? {}) as Record<string, SourceStatus>;
  const today = localDay(); // #299: the local day (UTC is the day before until 1 or 2 am)
  /** S-1.12: expiry of the token, or "expiration inconnue" (never a made-up date). */
  const expiry = (s?: SourceStatus) => {
    const e = expiryInfo(s, today);
    if (!e) return '';
    const when = e.date ? `expiration ${e.estimated ? 'estimée ' : ''}le ${longDate(e.date)}` : 'expiration inconnue';
    return ` <span class="${e.renew ? 'ko-red' : 'muted'}">· ${when}${e.renew ? ' — <strong>à renouveler</strong>' : ''}</span>`;
  };
  const when = (iso?: string) => (iso ? localDateTime(iso) : '');
  const status = (on: boolean, label: string, key?: string, withExpiry = true, after = '') => {
    const s = key ? src[key] : undefined;
    const failing = s?.error && (!s.ok || s.error > s.ok);
    const detail = failing
      ? `<span class="ko-red">échec le ${when(s!.error)}${s!.message ? ` : ${esc(s!.message)}` : ''}</span>`
      : s?.ok
        ? `<span class="muted">dernier succès le ${when(s.ok)}</span>`
        : `<span class="muted">${on ? 'actif' : 'non configuré'}</span>`;
    return `<li><span class="${failing ? 'ko-red' : on ? 'tag tag-good' : 'muted'}" aria-hidden="true">${icon(failing ? 'bang' : on ? 'check' : 'todo', 'inline')}</span> ${label} ${detail}${withExpiry ? expiry(s) : ''}${after}</li>`;
  };
  // #751: one line per group (its <summary>), the fields folded under it, so that the assistant
  // and the identifiers fit in the first screen; « Aller au champ » opens the group (renew.ts).
  const groups = GROUPS.map((g) => {
    const saved = configured ? g.fields.filter((f) => configured!.has(f.name)).length : null;
    const state = saved === null ? '' : `<span class="fold-sub">${saved ? `${saved} sur ${g.fields.length} enregistré${saved > 1 ? 's' : ''}` : 'non enregistré'}</span>`;
    return `<details class="fold secrets-fold" data-fold-group="${g.id}"><summary><span class="secrets-title">${esc(g.title)}</span> ${state}</summary>
    <fieldset class="secrets" data-group="${g.id}"><legend class="sr-only">${esc(g.title)}</legend>
      <p class="hint muted">${esc(g.help).replace(/(\p{L})\.(?=\p{L})/gu, '$1.<wbr>') /* #716: a host name breaks at its dots, never inside a word */}</p>
      ${g.fields
        .map(
          (f) => `<label>${esc(f.label)} ${
            configured ? (configured.has(f.name) ? `<span class="tag tag-good">${icon('check', 'inline')} enregistré</span>` : '<span class="muted">non enregistré</span>') : ''
          }
          <input name="${f.name}" ${noSaveAttrs(f.secret)} placeholder="${esc(
            f.placeholder ?? (configured?.has(f.name) ? 'laisser vide pour garder la valeur actuelle' : ''),
          )}" ${hasToken() ? '' : 'disabled'}></label>`,
        )
        .join('')}
    </fieldset></details>`;
  }).join('');
  const demo = ds!.source === 'demo';
  // #750: a token to renew comes first, with the way to its field (shown in the demo too, fields disabled)
  const renew = renewAlert(src, today, 'sources', hasToken());
  const withSecrets = !(demo && !renew); // the identifiers card (card 2) is on the page
  // #770, #752: one line per configured plug brand; a home without any plug sees one generic line
  // that leads to the identifiers (#751: to the field itself, on ⚙ Sources de données).
  const plugs = () =>
    plugLines(m as { has_meross?: boolean; has_shelly?: boolean }, src, { shelly: ds!.shelly })
      .map((p) =>
        p.key
          ? `${status(p.on, p.label, p.key)}${noteLine(src[p.key])}`
          : status(false, p.label, undefined, false, ` <a href="#parametres-sources" data-view="parametres-sources" data-go-field="${NO_PLUG_FIELD}">Ajouter des prises</a>`),
      )
      .join('');
  // #751: « État des sources » is drawn once, in État des données (AGENTS.md §5); ⚙ Sources de
  // données, the page of the configuration, links to it with the same count (sourcesSummary).
  const statusList = () => `<ul class="status-list" data-sources="etat">
      ${status(true, 'Radiateurs et chauffe-eau Intuis', 'intuis')}
      ${status(!!m.weather_source, `Météo (${m.weather_source === 'netatmo' ? 'station Netatmo' : 'Open-Meteo'})`, m.weather_source === 'netatmo' ? 'netatmo' : 'open-meteo', false)}
      ${status(!!(m as { has_station?: boolean }).has_station, 'Station Netatmo, tous les modules', 'netatmo')}${noteLine(src.netatmo)}
      ${status(!!m.has_linky || !!src.linky, 'Compteur Linky', 'linky')}
      ${plugs()}
      ${src['home-assistant'] ? status(true, 'Home Assistant (import manuel)', 'home-assistant', false) : ''}
      ${status(!!ds!.insights, 'Analyse IA mensuelle', 'ia')}${iaBudgetItems((m as { ia_budget?: unknown }).ia_budget)}
      ${src.appareils ? status(true, `État des appareils Intuis${src.appareils.note ? ` (${esc(agreePlurals(src.appareils.note))})` : ''}`, 'appareils', false) : ''}
      ${status(!!m.has_roomstate, `Relevé horaire de l'état des pièces${src['releve-horaire']?.note ? ` (${esc(agreePlurals(src['releve-horaire'].note))})` : ''}`, 'releve-horaire', false)}
    </ul>
    ${iaRateLine()}
    <p class="hint muted">Dernière collecte : ${m.updated ? esc(localDateTime(m.updated)) : '—'}.</p>`;
  // #387: État des données is a reading page: the sources and the devices are folded under one
  // line each, and the forms (names of the plugs and clamps) stay in ⚙ Sources de données.
  const statusFold = `<details class="card fold" id="sources-fold"><summary><h2>État des sources</h2> <span class="fold-sub">${sourcesSummary(src)}</span></summary>${statusList()}</details>`;
  // #751: ⚙ Sources de données no longer repeats it, it links to it
  const statusLink = `<section class="card" id="sources-state"><p><a class="link" href="#etat" data-view="etat">État des sources et des appareils</a> <span class="fold-sub">${sourcesSummary(src)}</span></p>
    <p class="hint muted">Le diagnostic (dernier succès de chaque source, piles, passerelle, anticipation et abaissement) est dans État des données.</p></section>`;
  // #751: the token to create, folded (the assistant opens it: said once on the page, #533)
  const loginCard = `<section class="card">
    <div class="card-head"><h2>1. Se connecter à GitHub</h2>${scopeTag('foyer')}</div>
    <details class="fold" id="token-advice"><summary>Quel jeton créer ?</summary><p class="hint muted">${tokenAdvice(settingsRepo)}</p></details>
    <div id="gh-login" class="inline-form" role="group" aria-label="Connexion à GitHub">
      <label>Dépôt<input name="repo" value="${esc(settingsRepo)}" ${noSaveAttrs(false)}${demo ? ' disabled' : ''}></label>
      <label>Jeton GitHub<input name="token" ${noSaveAttrs(true)} placeholder="github_pat_…" ${hasToken() ? 'value="••••••••" disabled' : demo ? 'disabled' : ''}></label>
      ${hasToken() ? '<button type="button" id="gh-logout" class="link">Oublier le jeton</button>' : `<button class="primary small" type="button" id="gh-login-btn"${demo ? ' disabled' : ''}>Se connecter</button>`}
    </div>
  </section>`;
  const secretsCard = `<section class="card" id="secrets-form" aria-labelledby="secrets-title">
    <h2 id="secrets-title">2. Vos identifiants</h2>
    ${groups}
    <button class="primary" type="button" id="secrets-save" ${hasToken() ? '' : 'disabled'}>Chiffrer et enregistrer dans GitHub</button>
    ${formMsg('', { id: 'secrets-msg' })}
    <p class="hint muted">Chaque valeur est <strong>chiffrée dans votre navigateur</strong> avec la clé publique du dépôt avant l'envoi :
      seul GitHub peut la déchiffrer, pour la collecte. Seuls les champs remplis sont envoyés ; GitHub ne permet pas de relire une valeur.
      La phrase de passe des données ne se change pas ici (voir « rekey » dans le README).</p>
  </section>`;
  // #40: the first-launch assistant, loaded on demand (./setup); #751: one line, at the top
  const setupCard = `<section class="card" id="setup-zone">
    <div class="card-head setup-line"><h2>Premier lancement</h2><button type="button" class="btn secondary small" id="setup-open">Ouvrir l’assistant pas à pas</button></div>
  </section>`;
  const collectCard = `<section class="card">
    <h2>3. Lancer la collecte</h2>
    <p class="hint muted">Utile après avoir ajouté une connexion. La collecte prend quelques minutes, puis le site se met à jour.</p>
    <div class="controls">
      <button type="button" class="primary small" id="run-collect" ${hasToken() ? '' : 'disabled'}>Collecter maintenant</button>
      ${switchField("Tout l'historique", false, { id: 'run-backfill' })}
    </div>
  </section>`;
  const publicCard = `
  <section class="card" id="public-card" data-whole>
    <div class="card-head"><h2>Ce qui est public, ce qui part chez des tiers</h2></div>
    ${cardTable(
      ['Donnée', 'Où', 'Qui peut la lire'],
      [
        ['Consommation, météo, station, Linky, analyse IA', 'Dépôt GitHub public (dossier data/)', 'Personne sans votre phrase de passe : fichiers chiffrés AES-256'],
        ['Identifiants et jetons', 'Secrets GitHub', 'Uniquement la collecte automatique ; illisibles même pour vous'],
        ['Code de l\'application', 'Dépôt public', 'Tout le monde (aucune donnée personnelle)'],
        ['Journaux de collecte', 'GitHub Actions (public)', 'Tout le monde : uniquement des comptes et des codes, jamais de valeur'],
        ['Prix saisis ici, contrat non partagé', 'Votre appareil (stockage du navigateur)', 'Vous seul'],
        ['Contrat partagé (dates, offre, puissance)', 'Secret GitHub CONTRACT_JSON, scellé dans ce navigateur, puis données chiffrées', 'Uniquement la collecte automatique ; chiffré dans data/'],
        ['Heures creuses envoyées à la collecte (plages, saisons, dates)', 'Secret GitHub OFFPEAK_JSON, scellé dans ce navigateur, puis données chiffrées', 'Uniquement la collecte automatique ; chiffré dans data/'],
        ['Achats de bois du poêle (dates, stères, prix)', 'Secret GitHub WOOD_JSON, scellé dans ce navigateur, puis données chiffrées ; brouillon chiffré sur cet appareil', 'Uniquement la collecte automatique ; chiffré dans data/'],
        ['Radiateurs arrêtés volontairement (pièces, dates, motif)', 'Secret GitHub STOPPED_ROOMS_JSON, scellé dans ce navigateur, puis données chiffrées', 'Uniquement la collecte automatique ; chiffré dans data/'],
        ['Tableau électrique (circuits, pièces alimentées, coupés)', 'Secret GitHub ELECTRIC_PANEL_JSON, scellé dans ce navigateur, puis données chiffrées ; brouillon chiffré sur cet appareil', 'Uniquement la collecte automatique ; chiffré dans data/'],
        ['Alerte froid prolongé (pièces suivies, seuil)', 'Secret GitHub COLD_ALERT_JSON, scellé dans ce navigateur, puis données chiffrées ; issue publique', 'Secret : uniquement la collecte automatique ; issue : tout le monde, avec un pseudonyme et la date du premier jour froid seulement (ni nom ni température)'],
        ['Notifications sur un appareil (adresse chez le service de son navigateur, clés, alertes choisies, plage calme)', 'Secret GitHub PUSH_SUBSCRIPTION_1 à 6, un par appareil, scellé dans son navigateur ; sur l\'appareil, son numéro et son choix seulement', 'Uniquement la collecte automatique ; illisible même pour vous'],
        [
          'Clé « Rester connecté », notes chiffrées, réglages, cache hors ligne',
          'Ce navigateur, sur l\'origine de l\'appli',
          'Vous, et tout script de la même origine : sur &lt;compte&gt;.github.io, c\'est aussi chaque autre site GitHub Pages du compte',
        ],
      ],
      'Données : où elles sont, qui peut les lire',
    )}
    ${sharedOriginWarning(location.hostname)}
    <h3 class="money-h">Services tiers contactés par la collecte</h3>
    ${cardTable(
      ['Service', 'Pour quoi', 'Ce qui lui est envoyé'],
      [
        ['Intuis (Muller)', 'Consommation des radiateurs et du chauffe-eau', 'Vos identifiants Intuis'],
        ['Netatmo', 'Station météo (si activée)', 'Votre jeton Netatmo'],
        ['Conso API (conso.<wbr>boris.<wbr>sh) → Enedis', 'Linky (si activé)', 'Votre jeton et votre PDL'],
        ['Meross (iotx-*.<wbr>meross.<wbr>com)', 'Historique par jour des prises Meross (si activé)', 'Votre e-mail, votre mot de passe Meross (haché) et le système de la machine de collecte ; aucune donnée du projet'],
        ['Shelly Cloud (*.shelly.<wbr>cloud)', 'Compteurs des prises Shelly (si activé)', 'Votre clé cloud Shelly'],
        ['Open-Meteo', 'Météo de la commune', 'Coordonnées arrondies à ~1 km'],
        ['PVGIS (Commission européenne)', 'Production solaire de vos toits (si localisation saisie)', 'Coordonnées arrondies à ~1 km, orientation et pente des toits'],
        ['Anthropic (Claude)', 'Analyse du mois, « Pourquoi ce jour-là ? », électroménager commenté, bilan d’hiver ou d’année, questions du mois, mot de la semaine, réglages proposés et nouveau tarif expliqué (si activée)', 'Totaux du mois et au plus cinq jours inhabituels ; la nuit qui suit un jour inhabituel, les faits de ce jour-là (au plus huit par mois) ; une fois par mois, les chiffres de l\'électroménager (chaque appareil par son type, jamais son nom) ; une fois par hiver (d’octobre à avril) et par année, les totaux du bilan ; une fois par mois, les faits des questions toutes faites ; une fois par semaine, les totaux des sept derniers jours et ce que « Le mot de la semaine » demande pour les comprendre (kWh par pièce, température de chaque jour, les jours d’absence du logement sur ces deux semaines, jours inhabituels, un jour en détail, prises et compteur) ; une fois par mois de chauffe, les pistes de réglage (consigne, température et kWh de chaque pièce la nuit et en journée, nombre de jours d’absence) ; à chaque changement de tarif, les totaux des douze derniers mois d’avant le changement, avec l’ancien et le nouveau tarif (jour du changement, offre, puissance souscrite et maximale relevée, coût, kWh en heures creuses, chauffe-eau, appareils à recaler ; jamais l’heure des plages) ; pièces et prises sous pseudonyme (fenêtres ouvertes et boost : chambres regroupées)'],
        ['Service de notification du navigateur (Google, Apple, Mozilla ou Microsoft)', 'Notifications sur les appareils abonnés (si activées)', 'Un message chiffré pour l\'appareil, sans valeur ni nom : le service ne peut pas le lire, il en voit l\'heure et la taille, toujours la même'],
        ['CRE, api-couleur-tempo.fr', 'Tarifs et couleurs Tempo publics', 'Rien de personnel'],
      ],
      'Services tiers : pour quoi, ce qui leur est envoyé',
    )}
  </section>`;
  const inviteCard = `
  <section class="card" id="invite-card">
    <div class="card-head"><h2>Inviter un membre du foyer</h2>${scopeTag('foyer')}</div>
    <p class="hint muted">Un QR code de l'adresse de l'appli et un mode d'emploi en 3 étapes, pour l'installer sur le téléphone d'un proche. Il ne contient ni phrase de passe ni jeton : la phrase se dit de vive voix.</p>
    <button type="button" class="primary small" id="invite-open">Inviter</button>
  </section>`;
  const legalCard = `
  <section class="card" id="legal-card">
    <div class="card-head"><h2>Cadre juridique</h2></div>
    <p class="hint muted">Conditions d'utilisation de chaque service (Intuis, Netatmo, Conso API…), date de lecture et risque d'arrêt ; usage domestique et vie privée du foyer.</p>
    <button type="button" class="primary small" id="legal-open">Ouvrir « Cadre juridique »</button>
  </section>`;
  const msg = `<div id="settings-msg">${messageHtml()}</div>`;
  const body: Record<SettingsSection, string> = {
    // #751: the configuration first (assistant, token, identifiers), the diagnostic in État des données
    sources: `${renew}${setupCard}${loginCard}${withSecrets ? secretsCard : ''}${demo ? '' : collectCard}${msg}
  <section class="card" id="plug-names-card" hidden></section>
  ${statusLink}
  <section class="card"><div class="card-head"><h2>Home Assistant, liaison des pièces</h2></div>
    <p class="hint muted">L'état des capteurs Home Assistant importés et l'accord fenêtre / radiateur se lisent dans <a href="#confort-capteurs">Pièces → Air et confort → Capteurs Home Assistant</a> ; la liaison entre pièces et modules de la station, dans <a href="#confort-sondes">Radiateur et station</a>.</p></section>`,
    etat: `${statusFold}<details class="card fold" id="devices-fold"><summary><h2>État des appareils</h2> <span class="fold-sub">modules, piles, passerelle</span></summary><div id="devices-card" data-reading hidden></div></details>`,
    contrat: `${tenant().on ? tenantNote('Le contrat partagé est masqué') : contractSection()}${demo || hasToken() ? '' : '<p class="hint muted">Pour partager le contrat, connectez-vous à GitHub dans <a href="#parametres-sources">Sources de données</a>.</p>'}${msg}`,
    foyer: `${inviteCard}
  <section class="card" id="tenant-card" hidden></section>${msg}`,
    // #800: the notifications of this device first (every alert), then the one alert that is set here
    objectifs: '<section class="card" id="cold-card" hidden></section><section class="card" id="push-card" hidden></section>',
    apropos: `<section class="card app-card" id="app-card" aria-labelledby="app-card-title"></section>
  ${versionCard()}
  ${publicCard}
  <section class="card" id="build-info" aria-live="polite"></section>
  ${legalCard}`,
  };
  view.innerHTML = html(body[section]);
  const has = (id: string) => !!document.getElementById(id);
  // the card fills from build.json: the view is not ready before (the sweep saw it empty under load)
  // #497: an old plaintext CONTRACT_JSON variable left: offer to migrate it
  if (has('contract-share') && ds!.source !== 'demo' && hasToken()) checkPlain(settingsRepo, CONTRACT_SECRET, rerender);
  if (has('build-info')) void track(showBuild(document.getElementById('build-info')));
  if (has('app-card')) void mountAppCard(document.getElementById('app-card')); // #357
  // S-12.6 tenant mode, S-12.5 prolonged cold alert: lazy modules
  if (has('tenant-card')) void lazyCard(() => import('./tenant-card'), (x) => x.mountTenant(document.getElementById('tenant-card')), { zone: 'tenant-card', what: 'Mode locataire' });
  if (has('devices-card')) void lazyCard(() => import('./devices-card'), (x) => x.mountDevices(document.getElementById('devices-card')), { zone: 'devices-card', what: 'État des appareils' });
  if (has('plug-names-card')) void lazyCard(() => import('./devices-card'), (x) => x.mountPlugNames(document.getElementById('plug-names-card')), { zone: 'plug-names-card', what: 'Noms des prises' });
  // #751: « Ajouter des prises » of État des données leads to the field itself. The link (a page
  // change) is handled by the shell, which then gives the focus to the page title: the field is
  // reached after that, on the next frame.
  for (const a of view.querySelectorAll<HTMLAnchorElement>('a[data-go-field]')) a.addEventListener('click', () => (pendingField = a.dataset.goField ?? null));
  if (section === 'sources' && pendingField) {
    const name = pendingField;
    pendingField = null;
    requestAnimationFrame(() => goToField(name));
  }
  if (has('push-card')) void lazyCard(() => import('./push'), (x) => x.mountPush(document.getElementById('push-card'), () => settingsRepo), { zone: 'push-card', what: 'Notifications sur cet appareil' });
  if (has('cold-card')) void lazyCard(() => import('./coldalert'), (x) => x.mountColdSettings(document.getElementById('cold-card'), () => settingsRepo), { zone: 'cold-card', what: 'Alerte froid prolongé' });
}


/** Informative note of a source (counts only, written by the collector), e.g. plugs without a counter. */
function noteLine(s?: SourceStatus) {
  return s?.note && !(s.error && (!s.ok || s.error > s.ok)) ? `<li class="hint muted">${esc(agreePlurals(s.note))}</li>` : '';
}

/** S-12.1: the contract used on this device, and the button that shares it with the others. */
function contractSection() {
  const info = contractInfo();
  const offer = (id: string) => OFFERS.find((o) => o.id === id);
  const rows = info.periods.map((c) => [longDate(c.from), esc(`${offer(c.offer)?.supplier ?? ''} ${offer(c.offer)?.label ?? c.offer}`), `${c.kva} kVA`]);
  const n = info.periods.length;
  const state =
    info.source === 'shared'
      ? `<p><span class="tag tag-info">partagé</span> Ce contrat (${n} période${n > 1 ? 's' : ''}) s'applique sur tous les appareils.${
          info.differs ? ' Le contrat saisi sur cet appareil en diffère : il est ignoré (voir « Mon contrat » ci-dessus).' : ''
        }</p>`
      : info.shared
        ? alertHtml('info', '<strong>Modifié sur cet appareil, non partagé</strong> : les autres appareils utilisent encore le contrat partagé.')
        : alertHtml('info', `${info.source === 'default' ? 'Aucun contrat saisi : 9 kVA, heures pleines / creuses par défaut.' : 'Ce contrat est enregistré sur cet appareil seulement.'} Les autres appareils ne le connaissent pas.`);
  return `<section class="card" id="contract-share">
    <div class="card-head"><h2>Contrat partagé</h2>${scopeTag('foyer')}</div>
    <p class="hint muted">Le contrat (dates de changement, offre avec ou sans heures creuses, puissance souscrite en kVA) sert au calcul des coûts. Partagé, il est enregistré
      dans le <strong>secret</strong> GitHub <code>CONTRACT_JSON</code>, scellé dans ce navigateur (personne ne peut le relire, pas même cette appli), puis recopié chiffré par la collecte :
      tous les appareils affichent alors le même coût. Il n'apparaît jamais dans les journaux publics.</p>
    ${state}
    ${table(['Depuis le', 'Offre', 'Puissance'], rows, 99, { stack: true })}
    ${intuisContractLine()}
    <button type="button" class="primary small" id="contract-share-btn" ${hasToken() && info.source !== 'shared' ? '' : 'disabled'}>Partager ce contrat</button>
    <p class="hint muted">Modifiable ci-dessus (« Mon contrat »). Le partage s'applique sur les autres appareils après la prochaine collecte. Bouton actif une fois connecté à GitHub (Sources de données).</p>
    ${plainOffer(settingsRepo, CONTRACT_SECRET, ds!.source !== 'demo' && hasToken())}
  </section>`;
}

/**
 * The message of the last action. #463: a failure says when it happened and, from the second one
 * in a row, which attempt it was (the same words at each try left no way to tell a new failure),
 * with « Réessayer »: permissions changed at GitHub may take a minute to apply.
 */
function messageHtml(): string {
  if (!settingsMsg) return '';
  if (settingsMsg.ok || !failed) return alertHtml(settingsMsg.ok ? 'info' : 'bad', esc(settingsMsg.text), { role: 'status' });
  const at = new Date(failed.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return alertHtml(
    'bad',
    `<p>${esc(settingsMsg.text)}</p>
    <p class="hint">Échec à ${esc(at)}${failed.tries > 1 ? ` (essai ${failed.tries})` : ''}.${failed.refused ? ' Des droits du jeton modifiés chez GitHub peuvent mettre une minute à s’appliquer.' : ''}</p>
    <div class="controls"><button type="button" class="btn secondary small" id="settings-retry">Réessayer</button></div>`,
    { role: 'status' },
  );
}

async function settingsAction(fn: () => Promise<string>) {
  // #463: the previous message goes at once, before the new attempt
  settingsMsg = { ok: true, text: 'En cours…' };
  rerender();
  try {
    settingsMsg = { ok: true, text: await fn() };
    failed = null;
  } catch (err) {
    settingsMsg = { ok: false, text: (err as Error).message };
    failed = { run: fn, at: Date.now(), tries: failed?.run === fn ? failed.tries + 1 : 1, refused: err instanceof GitHubError && ghRefused(err.status) };
  }
  rerender();
}

/** Forget the GitHub token and what it revealed (on lock). */
/**
 * #229: on <compte>.github.io the origin (storage, IndexedDB, caches) is shared by every Pages
 * site of the account. Exported for the unit tests.
 */
export function sharedOriginWarning(host: string): string {
  if (!host.endsWith('.github.io')) return '';
  return alertHtml(
    'warn',
    `<strong>« Rester connecté » sur ${breakAtDots(esc(host))} :</strong> cette adresse est partagée par tous les sites GitHub Pages du compte
      ${esc(host.replace(/\.github\.io$/, ''))}. La clé gardée sur cet appareil ne peut pas être copiée, mais un script d'un autre site
      Pages de ce compte, ouvert dans ce navigateur, pourrait s'en servir pour déchiffrer vos données et vos notes.
      Ne publiez aucun autre site Pages sur ce compte, ou désactivez « Rester connecté » (la phrase de passe est alors demandée
      à chaque ouverture). Une adresse à l'appli seule (organisation GitHub ou domaine dédiés) supprime ce risque (README, section Sécurité).`,
    { id: 'shared-origin' },
  );
}

export function forgetToken() {
  setToken(null);
  configured = null;
  failed = null; // what it would try again (secrets typed included) goes with it
}

// ------------------------------------------------------------------ events
/**
 * #233: the values of the inputs of a group (no <form>, so no FormData and no submission that
 * would make the browser offer to save a password); the inputs are emptied right away.
 */
function takeValues(group: Element): [string, string][] {
  return [...group.querySelectorAll<HTMLInputElement>('input[name]')].map((i) => {
    const v: [string, string] = [i.name, i.disabled ? '' : i.value.trim()];
    i.value = '';
    return v;
  });
}

/** GitHub login. */
function login(group: Element) {
  const data = Object.fromEntries(takeValues(group));
  settingsRepo = data.repo ?? '';
  setToken(data.token ?? '');
  void settingsAction(async () => {
    configured = await listSecrets(settingsRepo);
    return `Connecté à ${settingsRepo} : ${configured.size > 1 ? `${configured.size} secrets déjà enregistrés` : `${configured.size} secret déjà enregistré`}.`;
  });
}

/** Seal and store the filled secrets. */
function saveSecrets(group: Element) {
  // #259: checked field by field BEFORE anything is emptied or redrawn: on an error the
  // message sits next to the button, the faulty fields are marked and every value stays.
  const inputs = [...group.querySelectorAll<HTMLInputElement>('input[name]')].filter((i) => !i.disabled);
  const msg = group.querySelector<HTMLElement>('#secrets-msg');
  const bad = invalidFields(inputs.map((i) => [i.name, i.value.trim()]));
  for (const i of inputs) {
    const wrong = bad.some((b) => b.name === i.name);
    if (wrong) {
      i.setAttribute('aria-invalid', 'true');
      i.setAttribute('aria-describedby', 'secrets-msg');
    } else {
      i.removeAttribute('aria-invalid');
      i.removeAttribute('aria-describedby');
    }
  }
  if (bad.length || !inputs.some((i) => i.value.trim())) {
    if (msg) msg.textContent = bad.length ? bad.map((b) => `${b.label} : ${b.error}`).join(' ') : 'Aucun champ rempli.';
    // #751: a faulty field may sit in a folded group: every such group is opened
    for (const i of inputs) if (bad.some((b) => b.name === i.name)) i.closest('details')?.setAttribute('open', '');
    inputs.find((i) => bad.some((b) => b.name === i.name))?.focus();
    return;
  }
  if (msg) msg.textContent = '';
  const entries = takeValues(group).filter(([, v]) => v);
  void settingsAction(async () => {
    for (const [k, v] of entries) await putSecret(settingsRepo, k, v);
    configured = await listSecrets(settingsRepo);
    return `${entries.length > 1 ? `${entries.length} secrets chiffrés et enregistrés` : `${entries.length} secret chiffré et enregistré`} : ${entries.map(([k]) => k).join(', ')}.`;
  });
}

/** Enter in a field of the GitHub login or of the secrets acts like its button (no <form> any more). */
export function handleKeydown(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.key !== 'Enter' || !(t instanceof HTMLInputElement)) return;
  const btn = t.closest('#gh-login, #secrets-form')?.querySelector<HTMLButtonElement>('#gh-login-btn, #secrets-save');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  btn.click();
}

/** Forget the token, run the collection. Returns true when the click belonged to this view. */
export function handleClick(btn: HTMLElement): boolean {
  if (handleAppClick(btn)) return true; // #357: install, « Recharger l'application »
  if (btn.id === 'gh-login-btn') {
    login(btn.closest('#gh-login')!);
    return true;
  }
  if (btn.id === 'settings-retry') {
    if (failed) void settingsAction(failed.run);
    return true;
  }
  if (btn.dataset.renewField) {
    goToField(btn.dataset.renewField); // #750: from the alert to the field to fill
    return true;
  }
  if (btn.id === 'secrets-save') {
    saveSecrets(btn.closest('#secrets-form')!);
    return true;
  }
  if (btn.id === 'gh-logout') {
    forgetToken();
    settingsMsg = { ok: true, text: 'Jeton oublié.' };
    rerender();
    return true;
  }
  if (btn.id === 'contract-share-btn' || btn.dataset.shareContract !== undefined) {
    const periods = contractInfo().periods;
    void settingsAction(async () => {
      const text = await saveSecretText(
        settingsRepo,
        CONTRACT_SECRET,
        contractJson(periods),
        `contrat de ${periods.length} période${periods.length > 1 ? 's' : ''}, lancez la collecte pour l'appliquer sur tous les appareils`,
      );
      // Keep using this device's contract until the collection copies the shared one.
      if (contractInfo().source === 'default') setState({ contracts: periods.map((c) => ({ ...c })) });
      return text;
    });
    return true;
  }
  if (btn.dataset.migratePlain === CONTRACT_SECRET) {
    void settingsAction(() => migrateText(settingsRepo, CONTRACT_SECRET));
    return true;
  }
  if (btn.id === 'setup-open') {
    // #533, #751: the assistant tells the token to create by the folded card 1: shown with it
    document.getElementById('token-advice')?.setAttribute('open', '');
    void lazyAction(btn, () => import('./setup'), (m) => m.mountSetup(document.getElementById('setup-zone'), ds!.source === 'demo', true), 'Assistant de premier lancement');
    return true;
  }
  if (btn.id === 'legal-open') {
    // S-8.14: lazy module, only for whoever opens it
    void lazyAction(btn, () => import('../legal'), (m) => {
      const card = document.getElementById('legal-card');
      if (!card) return;
      card.innerHTML = html(`<div class="card-head"><h2 tabindex="-1">Cadre juridique</h2></div>${m.legalHtml()}`);
      card.querySelector('h2')?.focus();
    }, 'Cadre juridique');
    return true;
  }
  if (btn.id === 'invite-open') {
    // S-12.3: lazy module (QR encoder), only for whoever opens it
    void lazyAction(btn, () => import('./invite'), (m) => {
      const card = document.getElementById('invite-card');
      if (!card) return;
      card.innerHTML = html(m.inviteHtml());
      m.bindInvite(card);
      card.querySelector<HTMLElement>('h2')?.setAttribute('tabindex', '-1');
      card.querySelector<HTMLElement>('h2')?.focus();
    }, 'Invitation');
    return true;
  }
  if (btn.id === 'run-collect') {
    const backfill = (document.getElementById('run-backfill') as HTMLInputElement | null)?.checked ?? false;
    void settingsAction(async () => {
      await runCollect(settingsRepo, backfill);
      return `Collecte lancée${backfill ? ' (tout l\'historique)' : ''}. Revenez dans quelques minutes.`;
    });
    return true;
  }
  return false;
}

/** S-5.8 / ADR-5: share of the last 3 monthly analyses judged useful on this device. */
/** #729: the spending of the month against its cap, the breaker, and how to rearm it (the lines of the
 * alert issue, written by the collector: one text). Nothing until a collection kept a ledger. */
function iaBudgetItems(raw: unknown, now = new Date()) {
  const s = iaBudgetState(raw, now);
  if (!s) return '';
  const blocked = s.alerts.map((a) => `<li class="ko-red ia-blocked">${esc(a)}</li>`).join('');
  return `<li class="hint muted" id="ia-budget">IA : ${esc(iaBudgetLine(s))}.</li>${blocked}`;
}

function iaRateLine() {
  // #753: no invitation to rate an analysis that has no vote (the demo's example, D134); this line is in
  // « État des sources », État des données (#751)
  if (!ds!.insights || !votable(ds!.insights.period)) return '';
  const r = usefulRate(loadVotes(), localDay());
  return `<p class="hint muted">Analyse IA jugée utile sur cet appareil : ${
    r.rated ? `<strong>${r.useful} sur ${r.rated}</strong> analyse${r.rated > 1 ? 's' : ''} notée${r.rated > 1 ? 's' : ''} des 3 derniers mois` : 'aucune analyse notée sur les 3 derniers mois'
  } (elle est gardée si elle est utile au moins 2 mois sur 3 ; notez-la dans Outils → Analyse IA du mois).</p>`;
}
